-- ============================================================================
-- Migration 08 — UNIFIED CUSTOMER LEDGER, STOCK RESERVATIONS & MANUAL DELIVERIES
-- Final owner-authorised business rules (authoritative):
--
--   1. Unified ledger: every ACTUAL delivered transaction — online orders,
--      recurring milk deliveries and admin-entered manual deliveries — posts
--      exactly one set of ledger lines. Columns are renamed/extended to the
--      mandated field set:
--        customer_id, delivery_date, product_id, variant_id,
--        product_name_snapshot, unit_snapshot, actual_quantity,
--        unit_price_snapshot, total_amount, payment_status,
--        source_type ('online_order' | 'recurring' | 'manual'),
--        source_reference_id, delivery_record_id, created_by, created_at
--      Uniqueness per source line prevents double counting.
--   2. Online orders: placement RESERVES stock (no physical deduction yet);
--      actual delivery converts reservations to physical deduction or BLOCKS
--      with an admin-facing flag when stock was reduced below the reservation
--      after acceptance. Recurring and manual deliveries deduct physical
--      stock at completion.
--   3. STRICT insufficient-stock policy — never delivered, never clamped,
--      never overridden. Availability = stock_quantity - reserved_quantity.
--      An override parameter does not exist anywhere.
--   4. Transactional, idempotent server-side enforcement. Admin corrections
--      go through admin_adjust_inventory which now REQUIRES a reason note.
--   5. Regression tests live in test_db.sql (+ test-concurrency.sh).
--
-- Idempotent: safe on a fresh chain (01..08) and on databases that already
-- applied 01..07. No data is destroyed; existing ledger rows are migrated.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Inventory reservations column
-- ----------------------------------------------------------------------------
alter table public.inventory
  add column if not exists reserved_quantity integer not null default 0;

alter table public.inventory
  drop constraint if exists inventory_reserved_quantity_check;
alter table public.inventory
  add constraint inventory_reserved_quantity_check check (reserved_quantity >= 0);

-- ----------------------------------------------------------------------------
-- 2. Ledger: rename columns to the mandated field names (guarded)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'customer_ledger_entries'
                and column_name = 'entry_date') then
    alter table public.customer_ledger_entries rename column entry_date to delivery_date;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'customer_ledger_entries'
                and column_name = 'quantity') then
    alter table public.customer_ledger_entries rename column quantity to actual_quantity;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'customer_ledger_entries'
                and column_name = 'unit') then
    alter table public.customer_ledger_entries rename column unit to unit_snapshot;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'customer_ledger_entries'
                and column_name = 'price_per_unit') then
    alter table public.customer_ledger_entries rename column price_per_unit to unit_price_snapshot;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'customer_ledger_entries'
                and column_name = 'source') then
    alter table public.customer_ledger_entries rename column source to source_type;
  end if;
end $$;

-- Migrate the legacy 'order' value to the mandated 'online_order'
update public.customer_ledger_entries set source_type = 'online_order' where source_type = 'order';

-- Replace the legacy unnamed check constraint on the old source column
alter table public.customer_ledger_entries
  drop constraint if exists customer_ledger_entries_source_check;
alter table public.customer_ledger_entries
  drop constraint if exists customer_ledger_entries_source_type_check;
alter table public.customer_ledger_entries
  add constraint customer_ledger_entries_source_type_check
  check (source_type in ('online_order', 'recurring', 'manual'));

-- ----------------------------------------------------------------------------
-- 3. Ledger: add product_name_snapshot and source_reference_id
-- ----------------------------------------------------------------------------
alter table public.customer_ledger_entries
  add column if not exists product_name_snapshot text;
alter table public.customer_ledger_entries
  add column if not exists source_reference_id uuid;

update public.customer_ledger_entries
   set product_name_snapshot = description
 where product_name_snapshot is null;

update public.customer_ledger_entries
   set source_reference_id = order_id
 where source_reference_id is null and source_type = 'online_order';

update public.customer_ledger_entries
   set source_reference_id = delivery_record_id
 where source_reference_id is null and delivery_record_id is not null;

alter table public.customer_ledger_entries
  alter column product_name_snapshot set not null;

create index if not exists idx_ledger_source_reference
  on public.customer_ledger_entries(source_type, source_reference_id);

-- ----------------------------------------------------------------------------
-- 4. Unified idempotency: one line per (source, reference, variant)
-- ----------------------------------------------------------------------------
drop index if exists public.ux_ledger_order_line;
drop index if exists public.ux_ledger_recurring_delivery;

create unique index if not exists ux_ledger_order_line
  on public.customer_ledger_entries(order_id, variant_id)
  where source_type = 'online_order';

create unique index if not exists ux_ledger_delivery
  on public.customer_ledger_entries(delivery_record_id)
  where source_type in ('recurring', 'manual');

-- Cosmetic: reflect the renamed column in index names
alter index if exists public.idx_ledger_entry_date rename to idx_ledger_delivery_date;

-- ----------------------------------------------------------------------------
-- 5. Movement types for reservation conversion & manual deliveries
-- ----------------------------------------------------------------------------
alter type public.inventory_movement_type add value if not exists 'order_delivered';
alter type public.inventory_movement_type add value if not exists 'manual_delivery';

-- ----------------------------------------------------------------------------
-- 6. place_order(): reserve stock at acceptance (physical deduction deferred
--    to delivery). Availability = stock_quantity - reserved_quantity.
-- ----------------------------------------------------------------------------
create or replace function public.place_order(
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_fulfillment_method public.fulfillment_method,
  p_delivery_address jsonb,
  p_order_notes text,
  p_payment_method public.payment_method,
  p_items jsonb,
  p_preferred_delivery_date date default null,
  p_delivery_slot text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_settings public.business_settings%rowtype;
  v_subtotal numeric(12, 2) := 0;
  v_tax numeric(12, 2) := 0;
  v_delivery_charge numeric(10, 2) := 0;
  v_total numeric(12, 2) := 0;
  v_order_id uuid;
  v_order_number text;
  v_item record;
  v_elem jsonb;
  v_variant record;
  v_reserved integer;
  v_available integer;
  v_reserved_new integer;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_delivery_date date;
  v_delivery_slot text;
  v_isodow integer;
  v_name text := trim(coalesce(p_customer_name, ''));
  v_phone text := trim(coalesce(p_customer_phone, ''));
  v_email text := nullif(trim(coalesce(p_customer_email, '')), '');
  v_notes text := nullif(trim(coalesce(p_order_notes, '')), '');
  v_line_count integer := 0;
  v_address jsonb;
  v_pincode text;
begin
  if v_user_id is null then
    raise exception 'You must be signed in to place an order.';
  end if;

  if length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'Please enter a valid customer name.';
  end if;

  if v_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Please enter a valid 10-digit Indian mobile number.';
  end if;

  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then
    raise exception 'Please enter a valid email address or leave it blank.';
  end if;

  if v_notes is not null and length(v_notes) > 1000 then
    raise exception 'Order notes cannot exceed 1000 characters.';
  end if;

  select * into v_settings from public.business_settings where id = 1;

  if not found then
    raise exception 'Store settings are not configured. Please try again later.';
  end if;

  if p_fulfillment_method = 'home_delivery' and not coalesce(v_settings.is_delivery_enabled, false) then
    raise exception 'Home delivery is currently disabled.';
  end if;

  if p_fulfillment_method = 'shop_pickup' and not coalesce(v_settings.is_pickup_enabled, false) then
    raise exception 'Shop pickup is currently disabled.';
  end if;

  if p_payment_method = 'cod' and not coalesce(v_settings.is_cod_enabled, true) then
    raise exception 'Cash on delivery is currently disabled.';
  end if;

  if p_payment_method = 'pay_at_pickup' and not coalesce(v_settings.is_pay_at_pickup_enabled, true) then
    raise exception 'Pay at pickup is currently disabled.';
  end if;

  if p_payment_method = 'razorpay' and not coalesce(v_settings.is_razorpay_enabled, false) then
    raise exception 'Online payment is currently disabled.';
  end if;

  if p_fulfillment_method = 'shop_pickup' and p_payment_method = 'cod' then
    raise exception 'Cash on delivery is not valid for shop pickup.';
  end if;

  if p_fulfillment_method = 'home_delivery' and p_payment_method = 'pay_at_pickup' then
    raise exception 'Pay at pickup is not valid for home delivery.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.';
  end if;

  if jsonb_array_length(p_items) > 100 then
    raise exception 'Too many items in one order.';
  end if;

  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'Invalid item payload.';
    end if;
    if nullif(v_elem ->> 'variant_id', '') is null
       or (v_elem ->> 'variant_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid product variant in cart.';
    end if;
    if coalesce((v_elem ->> 'quantity'), '') !~ '^[0-9]{1,3}$'
       or (v_elem ->> 'quantity')::integer < 1 then
      raise exception 'Each item quantity must be a whole number between 1 and 999.';
    end if;
  end loop;

  -- Validate and sanitise the delivery address; never store the raw payload
  if p_fulfillment_method = 'home_delivery' then
    if p_delivery_address is null or jsonb_typeof(p_delivery_address) <> 'object' then
      raise exception 'A delivery address is required for home delivery.';
    end if;

    v_pincode := trim(coalesce(p_delivery_address ->> 'pincode', ''));
    if v_pincode !~ '^[1-9][0-9]{5}$' then
      raise exception 'Please enter a valid 6-digit pincode.';
    end if;

    if coalesce(cardinality(v_settings.serviceable_pincodes), 0) > 0
       and not (v_pincode = any(v_settings.serviceable_pincodes)) then
      raise exception 'Sorry, we do not deliver to pincode % yet. Shop pickup is available.', v_pincode;
    end if;

    if length(trim(coalesce(p_delivery_address ->> 'address_line1', ''))) < 4 then
      raise exception 'Please enter a complete street address.';
    end if;

    v_address := jsonb_strip_nulls(jsonb_build_object(
      'address_line1', left(trim(coalesce(p_delivery_address ->> 'address_line1', '')), 200),
      'address_line2', nullif(left(trim(coalesce(p_delivery_address ->> 'address_line2', '')), 200), ''),
      'landmark', nullif(left(trim(coalesce(p_delivery_address ->> 'landmark', '')), 120), ''),
      'city', left(trim(coalesce(nullif(p_delivery_address ->> 'city', ''), v_settings.city, 'Pune')), 80),
      'state', left(trim(coalesce(nullif(p_delivery_address ->> 'state', ''), v_settings.state, 'Maharashtra')), 80),
      'pincode', v_pincode
    ));
  else
    v_address := null;
  end if;

  -- Delivery date / slot validation
  if p_fulfillment_method = 'home_delivery' then
    v_delivery_date := coalesce(p_preferred_delivery_date, v_today);
    if v_delivery_date < v_today then
      raise exception 'Delivery date cannot be in the past.';
    end if;
    if v_delivery_date > v_today + 30 then
      raise exception 'Delivery date cannot be more than 30 days in advance.';
    end if;
    v_isodow := extract(isodow from v_delivery_date)::integer;
    if v_isodow not in (select unnest(v_settings.operating_days_of_week)) then
      raise exception 'We do not deliver on that date. Please choose an operating day.';
    end if;
    v_delivery_slot := coalesce(nullif(trim(p_delivery_slot), ''), v_settings.delivery_slots[1]);
    if v_delivery_slot is null or not (v_delivery_slot = any(v_settings.delivery_slots)) then
      raise exception 'Please choose a valid delivery slot.';
    end if;
  else
    v_delivery_date := null;
    v_delivery_slot := null;
  end if;

  -- First pass (sorted by variant_id to avoid deadlocks): lock inventory, validate
  for v_item in
    select
      (elem ->> 'variant_id')::uuid as variant_id,
      sum((elem ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as elem
    group by (elem ->> 'variant_id')::uuid
    order by (elem ->> 'variant_id')::uuid
  loop
    v_line_count := v_line_count + 1;
    if v_line_count > 100 then
      raise exception 'Too many items in one order.';
    end if;

    select
      pv.id as variant_id,
      pv.label as variant_label,
      pv.price_inr,
      pv.is_active as variant_active,
      p.id as product_id,
      p.name as product_name,
      p.is_active as product_active,
      p.allow_delivery,
      p.allow_pickup,
      inv.stock_quantity,
      inv.reserved_quantity
    into v_variant
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    join public.inventory inv on inv.variant_id = pv.id
    where pv.id = v_item.variant_id
    for update of inv;

    if not found then
      raise exception 'One of the selected product variants no longer exists.';
    end if;

    if not v_variant.product_active or not v_variant.variant_active then
      raise exception '% (%) is currently unavailable.', v_variant.product_name, v_variant.variant_label;
    end if;

    if p_fulfillment_method = 'home_delivery' and not v_variant.allow_delivery then
      raise exception '% is only available for shop pickup.', v_variant.product_name;
    end if;

    if p_fulfillment_method = 'shop_pickup' and not v_variant.allow_pickup then
      raise exception '% is only available for home delivery.', v_variant.product_name;
    end if;

    if v_variant.price_inr is null then
      raise exception 'Price for % (%) has not been published by administration yet.', v_variant.product_name, v_variant.variant_label;
    end if;

    if v_item.quantity < 1 or v_item.quantity > 999 then
      raise exception 'Quantity must be between 1 and 999.';
    end if;

    -- Availability = physical stock minus units reserved for other orders
    v_reserved := coalesce(v_variant.reserved_quantity, 0);
    v_available := v_variant.stock_quantity - v_reserved;

    if v_available < v_item.quantity then
      raise exception 'Insufficient stock for % (%). Available: %, requested: %. (Physical count may include units reserved for other orders.)',
        v_variant.product_name, v_variant.variant_label, greatest(v_available, 0), v_item.quantity;
    end if;

    v_subtotal := v_subtotal + round(v_variant.price_inr * v_item.quantity, 2);
  end loop;

  -- Server-side minimum order enforcement
  if coalesce(v_settings.minimum_order_amount_inr, 0) > 0
     and v_subtotal < v_settings.minimum_order_amount_inr then
    raise exception 'Minimum order amount is ₹%. Please add more items before placing the order.',
      v_settings.minimum_order_amount_inr;
  end if;

  -- Server-side tax (0% by default; fresh dairy is tax-exempt unless configured)
  if coalesce(v_settings.tax_percent, 0) > 0 then
    v_tax := round(v_subtotal * v_settings.tax_percent / 100, 2);
  end if;

  -- Server-side delivery charge
  if p_fulfillment_method = 'home_delivery' then
    v_delivery_charge := coalesce(v_settings.delivery_charge_inr, 0);
    if v_settings.free_delivery_threshold_inr is not null
       and v_subtotal >= v_settings.free_delivery_threshold_inr then
      v_delivery_charge := 0;
    end if;
  end if;

  v_total := round(v_subtotal + v_tax + v_delivery_charge, 2);

  v_order_number := v_settings.order_prefix
    || '-' || to_char(v_today, 'YYYYMMDD')
    || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.orders (
    order_number, user_id, customer_name, customer_phone, customer_email,
    fulfillment_method, delivery_address, order_notes,
    subtotal_inr, tax_inr, delivery_charge_inr, total_inr,
    status, payment_status, payment_method,
    preferred_delivery_date, delivery_slot
  )
  values (
    v_order_number,
    v_user_id,
    v_name,
    v_phone,
    v_email,
    p_fulfillment_method,
    v_address,
    v_notes,
    v_subtotal,
    v_tax,
    v_delivery_charge,
    v_total,
    'pending',
    'pending',
    p_payment_method,
    v_delivery_date,
    v_delivery_slot
  )
  returning id into v_order_id;

  -- Second pass: insert order items & RESERVE stock (physical deduction happens at delivery)
  for v_item in
    select
      (elem ->> 'variant_id')::uuid as variant_id,
      sum((elem ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as elem
    group by (elem ->> 'variant_id')::uuid
    order by (elem ->> 'variant_id')::uuid
  loop
    select
      pv.id as variant_id,
      pv.label as variant_label,
      pv.price_inr,
      pv.unit_name,
      p.id as product_id,
      p.name as product_name,
      inv.stock_quantity,
      inv.reserved_quantity
    into v_variant
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    join public.inventory inv on inv.variant_id = pv.id
    where pv.id = v_item.variant_id;

    insert into public.order_items (
      order_id,
      product_id,
      variant_id,
      product_name,
      variant_label,
      unit_price_inr,
      quantity,
      line_total_inr
    )
    values (
      v_order_id,
      v_variant.product_id,
      v_variant.variant_id,
      v_variant.product_name,
      v_variant.variant_label,
      v_variant.price_inr,
      v_item.quantity,
      round(v_variant.price_inr * v_item.quantity, 2)
    );

    v_reserved := coalesce(v_variant.reserved_quantity, 0);
    v_reserved_new := v_reserved + v_item.quantity;

    update public.inventory
       set reserved_quantity = v_reserved_new
     where variant_id = v_variant.variant_id;

    insert into public.inventory_movements (
      variant_id,
      movement_type,
      quantity_delta,
      previous_quantity,
      new_quantity,
      reference_order_id,
      note,
      actor_id
    )
    values (
      v_variant.variant_id,
      'order_reserved',
      -v_item.quantity,
      v_variant.stock_quantity,
      v_variant.stock_quantity,
      v_order_id,
      'Stock reserved for order ' || v_order_number || ' (deducted on delivery)',
      v_user_id
    );
  end loop;

  -- Schedule the home delivery on the admin calendar (scheduled, NOT delivered)
  if p_fulfillment_method = 'home_delivery' then
    insert into public.delivery_records (
      order_id, customer_id, variant_id,
      scheduled_for, slot, status, quantity, created_by
    )
    values (
      v_order_id, v_user_id, null,
      coalesce(v_delivery_date, v_today), v_delivery_slot, 'scheduled', null, v_user_id
    )
    on conflict do nothing;
  end if;

  -- Record initial status history & pending payment record
  insert into public.order_status_history (order_id, status, note, changed_by)
  values (v_order_id, 'pending', 'Order placed via online storefront', v_user_id);

  insert into public.payments (order_id, provider, amount_inr, currency, status)
  values (v_order_id, p_payment_method::text, v_total, 'INR', 'pending');

  -- Clear the authenticated user's persisted cart
  delete from public.cart_items
   where cart_id in (select id from public.carts where user_id = v_user_id);

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_inr', v_total
  );
end;
$$;

revoke execute on function public.place_order(
  text, text, text, public.fulfillment_method, jsonb, text, public.payment_method, jsonb, date, text
) from public, anon;
grant execute on function public.place_order(
  text, text, text, public.fulfillment_method, jsonb, text, public.payment_method, jsonb, date, text
) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. post_order_ledger_entries(): reservation -> physical stock conversion,
--    then one idempotent ledger line per order line (source_type online_order).
--    If stock was reduced below the reservation after acceptance, the WHOLE
--    delivery completion is blocked and flagged for the administrator.
-- ----------------------------------------------------------------------------
create or replace function public.post_order_ledger_entries(
  p_order_id uuid,
  p_actor uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_pay_status text;
  v_inserted integer := 0;
  v_delivery_record_id uuid;
  v_converted boolean;
  v_prev_stock integer;
  v_new_stock integer;
  v_prev_reserved integer;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return 0;
  end if;

  -- Orders of deleted accounts (user_id null) cannot post to a customer ledger
  if v_order.user_id is null then
    return 0;
  end if;

  -- Only delivered orders belong in the customer delivery/payment ledger
  if v_order.status::text <> 'delivered' then
    return 0;
  end if;

  -- --------------------------------------------------------------------------
  -- Reservation -> physical conversion (idempotent via movements ledger).
  -- Blocks completion when stock was reduced below the reserved quantity
  -- after the order was accepted.
  -- --------------------------------------------------------------------------
  select exists(
    select 1 from public.inventory_movements
     where reference_order_id = p_order_id
       and movement_type = 'order_delivered'
  ) into v_converted;

  if not v_converted then
    for v_item in
      select variant_id, quantity, product_name, variant_label
        from public.order_items
       where order_id = p_order_id
         and variant_id is not null
       order by variant_id
    loop
      select stock_quantity, reserved_quantity
        into v_prev_stock, v_prev_reserved
        from public.inventory
       where variant_id = v_item.variant_id
       for update;

      if not found then
        raise exception 'No inventory record exists for % — delivery cannot be completed.', v_item.product_name;
      end if;

      if coalesce(v_prev_reserved, 0) < v_item.quantity then
        raise exception 'Insufficient stock to complete delivery for % (%). The reserved quantity is no longer on hand (reserved %, needed %). This order is flagged for attention — correct the count via Admin → Inventory (mandatory reason), then mark delivered.',
          v_item.product_name, coalesce(v_item.variant_label, ''),
          coalesce(v_prev_reserved, 0), v_item.quantity;
      end if;

      v_new_stock := v_prev_stock - v_item.quantity;

      update public.inventory
         set stock_quantity = v_new_stock,
             reserved_quantity = reserved_quantity - v_item.quantity
       where variant_id = v_item.variant_id;

      insert into public.inventory_movements (
        variant_id, movement_type, quantity_delta, previous_quantity, new_quantity,
        reference_order_id, note, actor_id
      )
      values (
        v_item.variant_id, 'order_delivered', -v_item.quantity, v_prev_stock, v_new_stock,
        p_order_id,
        'Stock deducted on delivery: order ' || v_order.order_number,
        p_actor
      );
    end loop;
  end if;

  select id into v_delivery_record_id
    from public.delivery_records
   where order_id = p_order_id
   limit 1;

  v_pay_status := case when v_order.payment_status::text = 'paid' then 'paid' else 'unpaid' end;

  for v_item in
    select
      oi.product_id,
      oi.variant_id,
      oi.product_name,
      oi.variant_label,
      oi.unit_price_inr,
      oi.quantity,
      oi.line_total_inr,
      coalesce(pv.unit_name, 'unit') as unit_name
    from public.order_items oi
    left join public.product_variants pv on pv.id = oi.variant_id
    where oi.order_id = p_order_id
  loop
    insert into public.customer_ledger_entries (
      customer_id, delivery_date, product_id, variant_id, description,
      product_name_snapshot, actual_quantity, unit_snapshot,
      unit_price_snapshot, total_amount,
      payment_status, amount_paid, source_type, source_reference_id,
      order_id, delivery_record_id,
      notes, created_by, updated_by
    )
    values (
      v_order.user_id,
      (now() at time zone 'Asia/Kolkata')::date,
      v_item.product_id,
      v_item.variant_id,
      v_item.product_name || case when v_item.variant_label is not null then ' (' || v_item.variant_label || ')' else '' end,
      v_item.product_name || case when v_item.variant_label is not null then ' (' || v_item.variant_label || ')' else '' end,
      v_item.quantity,
      v_item.unit_name,
      v_item.unit_price_inr,
      v_item.line_total_inr,
      v_pay_status,
      case when v_pay_status = 'paid' then v_item.line_total_inr else 0 end,
      'online_order',
      p_order_id,
      p_order_id,
      v_delivery_record_id,
      'Order ' || v_order.order_number || ' delivered',
      p_actor,
      p_actor
    )
    on conflict (order_id, variant_id) where source_type = 'online_order'
    do nothing;

    if found then
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return v_inserted;
end;
$$;

revoke execute on function public.post_order_ledger_entries(uuid, uuid) from public, anon, authenticated;

-- Sync online-order ledger lines to the order's payment status
create or replace function public.sync_order_ledger_payment(
  p_order_id uuid,
  p_actor uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pay_status text;
begin
  select payment_status::text into v_pay_status from public.orders where id = p_order_id;
  if v_pay_status is null then
    return;
  end if;

  if v_pay_status = 'paid' then
    update public.customer_ledger_entries
       set payment_status = 'paid',
           amount_paid = total_amount,
           updated_by = p_actor
     where order_id = p_order_id
       and source_type = 'online_order'
       and payment_status <> 'paid';
  elsif v_pay_status = 'unpaid' then
    update public.customer_ledger_entries
       set payment_status = 'unpaid',
           amount_paid = 0,
           updated_by = p_actor
     where order_id = p_order_id
       and source_type = 'online_order'
       and payment_status = 'paid';
  end if;
end;
$$;

revoke execute on function public.sync_order_ledger_payment(uuid, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. admin_update_order_status(): same strict state machine as migration 07;
--    cancellation now RELEASES the reservation (physical untouched); entering
--    delivered converts reservations to a physical deduction or blocks
--    completion (see post_order_ledger_entries).
-- ----------------------------------------------------------------------------
create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_new_status public.order_status,
  p_note text default null,
  p_payment_status public.payment_status default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_line record;
  v_prev_stock integer;
  v_new_stock integer;
  v_reserved integer;
  v_release integer;
  v_allowed text[];
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  select * into v_order
    from public.orders
   where id = p_order_id
   for update;

  if not found then
    raise exception 'Order not found.';
  end if;

  -- Enforce legal lifecycle transitions (same-status saves allowed for payment edits)
  if p_new_status::text <> v_order.status::text then
    v_allowed := case v_order.status::text
      when 'pending' then array['confirmed', 'cancelled']
      when 'confirmed' then array['processing', 'cancelled']
      when 'processing' then
        case v_order.fulfillment_method::text
          when 'shop_pickup' then array['ready_for_pickup', 'cancelled']
          else array['out_for_delivery', 'cancelled']
        end
      when 'ready_for_pickup' then array['delivered', 'cancelled']
      when 'out_for_delivery' then array['delivered', 'cancelled']
      else array[]::text[] -- delivered / cancelled are terminal
    end;

    if not (p_new_status::text = any(v_allowed)) then
      raise exception 'Invalid status transition: % → %. Allowed next: %',
        v_order.status, p_new_status, coalesce(array_to_string(v_allowed, ', '), 'none (terminal state)');
    end if;
  end if;

  -- Release the stock reservation when cancelling (physical stock was never
  -- deducted at placement; the reserved units become available again)
  if p_new_status = 'cancelled' and v_order.status <> 'cancelled' then
    for v_line in
      select variant_id, quantity
        from public.order_items
       where order_id = p_order_id
         and variant_id is not null
       order by variant_id
    loop
      select stock_quantity, reserved_quantity into v_prev_stock, v_reserved
        from public.inventory
       where variant_id = v_line.variant_id
       for update;

      if found then
        v_release := least(coalesce(v_reserved, 0), v_line.quantity);
        update public.inventory
           set reserved_quantity = reserved_quantity - v_release
         where variant_id = v_line.variant_id;

        insert into public.inventory_movements (
          variant_id,
          movement_type,
          quantity_delta,
          previous_quantity,
          new_quantity,
          reference_order_id,
          note,
          actor_id
        )
        values (
          v_line.variant_id,
          'order_cancelled',
          v_release,
          v_prev_stock,
          v_prev_stock,
          p_order_id,
          coalesce('Reservation released upon cancellation: ' || p_note, 'Reservation released upon order cancellation'),
          auth.uid()
        );
      end if;
    end loop;

    -- Finalize any open delivery record for the cancelled order
    update public.delivery_records
       set status = 'cancelled',
           delivery_notes = coalesce(delivery_notes || ' | ', '') || 'Order cancelled'
     where order_id = p_order_id
       and status not in ('delivered', 'cancelled');
  end if;

  -- Keep the delivery calendar in sync with fulfillment-related transitions
  if p_new_status = 'out_for_delivery' then
    update public.delivery_records
       set status = 'out_for_delivery',
           out_for_delivery_at = coalesce(out_for_delivery_at, now())
     where order_id = p_order_id
       and status not in ('delivered', 'cancelled');
  elsif p_new_status = 'delivered' then
    update public.delivery_records
       set status = 'delivered',
           delivered_at = coalesce(delivered_at, now()),
           actual_quantity = coalesce(actual_quantity, quantity)
     where order_id = p_order_id
       and status not in ('delivered', 'cancelled');
  end if;

  update public.orders
     set status = p_new_status,
         cancellation_reason = case
           when p_new_status = 'cancelled' then coalesce(nullif(trim(p_note), ''), cancellation_reason)
           else cancellation_reason
         end,
         payment_status = coalesce(p_payment_status, payment_status)
   where id = p_order_id;

  if p_payment_status is not null then
    update public.payments
       set status = p_payment_status,
           verified_at = case when p_payment_status = 'paid' then coalesce(verified_at, now()) else verified_at end
     where order_id = p_order_id;
  end if;

  insert into public.order_status_history (order_id, status, note, changed_by)
  values (
    p_order_id,
    p_new_status,
    coalesce(nullif(trim(p_note), ''), 'Status updated to ' || p_new_status::text),
    auth.uid()
  );

  -- Ledger: entering delivered posts lines; staying delivered with payment
  -- flip syncs them. Both operations are idempotent.
  perform public.post_order_ledger_entries(p_order_id, auth.uid());
  perform public.sync_order_ledger_payment(p_order_id, auth.uid());
end;
$$;

revoke execute on function public.admin_update_order_status(
  uuid, public.order_status, text, public.payment_status
) from public, anon;
grant execute on function public.admin_update_order_status(
  uuid, public.order_status, text, public.payment_status
) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. admin_update_delivery_status(): strict order-lifecycle delegation for
--    order-linked records; available-stock enforcement (physical - reserved)
--    for recurring AND manual records; exactly one ledger line per delivery;
--    insufficient stock ALWAYS blocks finalisation. No override exists.
-- ----------------------------------------------------------------------------
drop function if exists public.admin_update_delivery_status(uuid, text, text, numeric, text);

create or replace function public.admin_update_delivery_status(
  p_delivery_id uuid,
  p_status text,
  p_driver_name text default null,
  p_actual_quantity numeric default null,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rec public.delivery_records%rowtype;
  v_variant record;
  v_order public.orders%rowtype;
  v_stock integer;
  v_reserved integer;
  v_available integer;
  v_new_stock integer;
  v_actual numeric(10, 3);
  v_need integer;
  v_price numeric(12, 2);
  v_total numeric(12, 2);
  v_description text;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  if p_status not in ('scheduled', 'prepared', 'out_for_delivery', 'delivered', 'failed', 'cancelled', 'skipped') then
    raise exception 'Invalid delivery status: %', p_status;
  end if;

  select * into v_rec
    from public.delivery_records
   where id = p_delivery_id
   for update;

  if not found then
    raise exception 'Delivery record not found.';
  end if;

  -- Enforce a sane lifecycle; terminal states cannot be reopened by accident
  if v_rec.status in ('delivered', 'failed', 'cancelled', 'skipped')
     and p_status <> v_rec.status then
    raise exception 'Delivery is already finalized as %. Create a correction entry instead.', v_rec.status;
  end if;

  -- Repeating the same terminal action must be a true no-op. In particular,
  -- never deduct recurring/manual stock a second time on a retry/double-click.
  if v_rec.status in ('delivered', 'failed', 'cancelled', 'skipped')
     and p_status = v_rec.status then
    return;
  end if;

  if p_actual_quantity is not null and p_actual_quantity < 0 then
    raise exception 'Actual quantity cannot be negative.';
  end if;

  v_actual := coalesce(p_actual_quantity, v_rec.quantity, v_rec.actual_quantity);

  -- --------------------------------------------------------------------------
  -- ORDER-LINKED RECORDS: never bypass the order state machine.
  -- --------------------------------------------------------------------------
  if v_rec.order_id is not null and p_status in ('out_for_delivery', 'delivered') then
    select * into v_order
      from public.orders
     where id = v_rec.order_id
     for update;

    if not found then
      raise exception 'Linked order not found.';
    end if;

    if p_status = 'out_for_delivery' then
      if v_order.fulfillment_method::text = 'shop_pickup' then
        raise exception 'Pickup orders cannot go out for delivery. Use /admin/orders to mark them ready for pickup.';
      end if;
      if v_order.status::text <> 'processing' then
        raise exception 'Cannot mark out for delivery: order is %. Advance it to Processing first in /admin/orders.', v_order.status;
      end if;

      update public.orders
         set status = 'out_for_delivery'
       where id = v_rec.order_id;

      insert into public.order_status_history (order_id, status, note, changed_by)
      values (v_rec.order_id, 'out_for_delivery', 'Delivery calendar: marked out for delivery', auth.uid());
    else -- delivered
      if v_order.status::text = 'delivered' then
        null; -- already delivered; fall through to sync the records
      elsif (v_order.fulfillment_method::text = 'home_delivery' and v_order.status::text = 'out_for_delivery')
         or (v_order.fulfillment_method::text = 'shop_pickup' and v_order.status::text = 'ready_for_pickup') then
        update public.orders
           set status = 'delivered'
         where id = v_rec.order_id;

        insert into public.order_status_history (order_id, status, note, changed_by)
        values (v_rec.order_id, 'delivered',
                'Delivery calendar: marked delivered' || coalesce(' — ' || nullif(trim(p_notes), ''), ''),
                auth.uid());
      else
        raise exception 'Cannot mark delivered: order is %. Move it through the proper order lifecycle first.', v_order.status;
      end if;
    end if;
  end if;

  update public.delivery_records
     set status = p_status,
         actual_quantity = case when p_status = 'delivered' then v_actual else actual_quantity end,
         driver_name = coalesce(nullif(trim(p_driver_name), ''), driver_name),
         delivery_notes = coalesce(nullif(trim(p_notes), ''), delivery_notes),
         prepared_at = case when p_status = 'prepared' then coalesce(prepared_at, now()) else prepared_at end,
         out_for_delivery_at = case when p_status = 'out_for_delivery' then coalesce(out_for_delivery_at, now()) else out_for_delivery_at end,
         delivered_at = case when p_status = 'delivered' then coalesce(delivered_at, now()) else delivered_at end
   where id = p_delivery_id;

  -- Order delivered: post / sync order ledger lines (idempotent)
  if v_rec.order_id is not null and p_status = 'delivered' then
    perform public.post_order_ledger_entries(v_rec.order_id, auth.uid());
    perform public.sync_order_ledger_payment(v_rec.order_id, auth.uid());
  end if;

  -- --------------------------------------------------------------------------
  -- RECURRING / MANUAL RECORDS: post ledger & deduct REAL stock on delivery
  -- --------------------------------------------------------------------------
  if v_rec.order_id is null and v_rec.customer_id is not null and p_status = 'delivered' and v_rec.variant_id is not null then
    select pv.price_inr as price, pv.unit_name, pv.label, p.name as product_name, p.id as product_id, pv.id as variant_id
      into v_variant
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
     where pv.id = v_rec.variant_id;

    v_price := v_variant.price;
    v_total := case when v_price is null then 0 else round(coalesce(v_actual, 1) * v_price, 2) end;
    v_description := coalesce(v_variant.product_name, 'Milk delivery')
      || case when v_variant.label is not null then ' (' || v_variant.label || ')' else '' end;

    -- Whole-stock policy: physical partial units consume whole stock units
    v_need := greatest(1, ceil(coalesce(v_actual, 1))::integer);

    insert into public.customer_ledger_entries (
      customer_id, delivery_date, product_id, variant_id, description,
      product_name_snapshot, actual_quantity, unit_snapshot,
      unit_price_snapshot, total_amount,
      payment_status, source_type, source_reference_id,
      delivery_record_id, notes, created_by, updated_by
    )
    values (
      v_rec.customer_id,
      (now() at time zone 'Asia/Kolkata')::date,
      v_variant.product_id,
      v_variant.variant_id,
      v_description,
      v_description,
      coalesce(v_actual, 1),
      v_variant.unit_name,
      v_price,
      v_total,
      'unpaid',
      case when v_rec.recurring_schedule_id is not null then 'recurring' else 'manual' end,
      p_delivery_id,
      p_delivery_id,
      coalesce(nullif(trim(p_notes), ''), v_rec.delivery_notes),
      auth.uid(),
      auth.uid()
    )
    on conflict (delivery_record_id) where source_type in ('recurring', 'manual')
    do nothing;

    -- Stock reconciliation: deduct ceil(actual) against AVAILABLE stock
    -- (physical minus units reserved for pending online orders).
    select stock_quantity, reserved_quantity into v_stock, v_reserved
      from public.inventory
     where variant_id = v_rec.variant_id
     for update;

    if not found then
      raise exception 'No inventory record exists for variant %.', v_rec.variant_id;
    end if;

    v_available := v_stock - coalesce(v_reserved, 0);

    if v_available < v_need then
      raise exception 'Insufficient stock for the delivered quantity (available %, required %). Correct the count via Admin → Inventory (audited adjustment with a mandatory reason), then mark delivered.',
        greatest(v_available, 0), v_need;
    end if;

    v_new_stock := v_stock - v_need;
    update public.inventory set stock_quantity = v_new_stock where variant_id = v_rec.variant_id;

    insert into public.inventory_movements (
      variant_id, movement_type, quantity_delta, previous_quantity, new_quantity,
      reference_order_id, note, actor_id
    )
    values (
      v_rec.variant_id,
      case when v_rec.recurring_schedule_id is not null then 'recurring_delivery'::public.inventory_movement_type
           else 'manual_delivery'::public.inventory_movement_type end,
      -v_need, v_stock, v_new_stock,
      null,
      case when v_rec.recurring_schedule_id is not null then 'Recurring delivery marked delivered'
           else 'Manual delivery marked delivered' end,
      auth.uid()
    );
  end if;
end;
$$;

revoke execute on function public.admin_update_delivery_status(uuid, text, text, numeric, text) from public, anon;
grant execute on function public.admin_update_delivery_status(uuid, text, text, numeric, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 10. admin_save_ledger_entry(): correction path rewritten for the unified
--     ledger columns. Every correction stays audited (customer_ledger_audit).
-- ----------------------------------------------------------------------------
create or replace function public.admin_save_ledger_entry(
  p_entry_id uuid default null,
  p_customer_id uuid default null,
  p_entry_date date default null,
  p_variant_id uuid default null,
  p_description text default null,
  p_quantity numeric default 1,
  p_unit text default null,
  p_price_per_unit numeric default null,
  p_payment_status text default 'unpaid',
  p_amount_paid numeric default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_variant record;
  v_description text;
  v_unit text;
  v_price numeric(12, 2);
  v_total numeric(12, 2);
  v_status text := coalesce(p_payment_status, 'unpaid');
  v_paid numeric(12, 2);
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  -- New manual deliveries must use admin_create_manual_delivery(), which
  -- validates stock, creates a delivery record, deducts inventory and posts
  -- the ledger line atomically. This editor is correction-only.
  if p_entry_id is null then
    raise exception 'New ledger entries cannot be created directly. Use Admin → Deliveries → Record Manual Delivery so stock is validated.';
  end if;

  -- Facts generated by an actual delivery are immutable in the ledger editor.
  -- Correct stock/delivery facts through an audited operational correction,
  -- not by editing accounting quantities independently of inventory.
  if exists (
    select 1 from public.customer_ledger_entries e
     where e.id = p_entry_id
       and (e.order_id is not null or e.delivery_record_id is not null or e.source_reference_id is not null)
       and (
         (p_entry_date is not null and p_entry_date <> e.delivery_date)
         or (p_variant_id is not null and p_variant_id <> e.variant_id)
         or (p_description is not null and p_description <> e.description)
         or (p_quantity is not null and p_quantity <> e.actual_quantity)
         or (p_unit is not null and p_unit <> e.unit_snapshot)
         or (p_price_per_unit is not null and p_price_per_unit <> e.unit_price_snapshot)
       )
  ) then
    raise exception 'Delivered product, date, quantity and price are linked to inventory history and cannot be edited here. Use the operational correction workflow.';
  end if;

  if p_quantity is null or p_quantity < 0 then
    raise exception 'Quantity cannot be negative.';
  end if;

  if v_status not in ('unpaid', 'partial', 'paid') then
    raise exception 'Invalid payment status: %', v_status;
  end if;

  if p_variant_id is not null then
    select pv.id, pv.label, pv.unit_name, pv.price_inr, p.id as product_id, p.name as product_name
      into v_variant
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
     where pv.id = p_variant_id;

    if not found then
      raise exception 'Selected product variant no longer exists.';
    end if;
  end if;

  v_description := coalesce(
    nullif(trim(p_description), ''),
    case when v_variant.product_name is not null
         then v_variant.product_name || coalesce(' (' || v_variant.label || ')', '')
         else 'Ledger entry' end
  );
  v_unit := coalesce(nullif(trim(p_unit), ''), v_variant.unit_name);
  v_price := coalesce(p_price_per_unit, v_variant.price_inr);
  v_total := case when v_price is null then 0 else round(p_quantity * v_price, 2) end;

  if v_status = 'paid' then
    v_paid := v_total;
  elsif v_status = 'unpaid' then
    v_paid := 0;
  else
    v_paid := greatest(0, least(coalesce(p_amount_paid, 0), v_total));
  end if;

  if p_entry_id is null then
    if p_customer_id is null then
      raise exception 'Customer is required for a ledger entry.';
    end if;

    insert into public.customer_ledger_entries (
      customer_id, delivery_date, product_id, variant_id, description,
      product_name_snapshot, actual_quantity, unit_snapshot,
      unit_price_snapshot, total_amount,
      payment_status, amount_paid, source_type, source_reference_id,
      notes, created_by, updated_by
    )
    values (
      p_customer_id,
      coalesce(p_entry_date, (now() at time zone 'Asia/Kolkata')::date),
      v_variant.product_id,
      p_variant_id,
      v_description,
      v_description,
      p_quantity,
      v_unit,
      v_price,
      v_total,
      v_status,
      v_paid,
      'manual',
      null,
      nullif(trim(p_notes), ''),
      auth.uid(),
      auth.uid()
    )
    returning id into v_id;
  else
    update public.customer_ledger_entries
       set delivery_date = coalesce(p_entry_date, delivery_date),
           variant_id = coalesce(p_variant_id, variant_id),
           product_id = coalesce(v_variant.product_id, product_id),
           description = v_description,
           product_name_snapshot = v_description,
           actual_quantity = p_quantity,
           unit_snapshot = v_unit,
           unit_price_snapshot = v_price,
           total_amount = v_total,
           payment_status = v_status,
           amount_paid = v_paid,
           notes = coalesce(nullif(trim(p_notes), ''), notes),
           updated_by = auth.uid()
     where id = p_entry_id
     returning id into v_id;

    if v_id is null then
      raise exception 'Ledger entry not found.';
    end if;
  end if;

  return v_id;
end;
$$;

grant execute on function public.admin_save_ledger_entry(uuid, uuid, date, uuid, text, numeric, text, numeric, text, numeric, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 11. admin_adjust_inventory(): now REQUIRES a non-trivial reason note.
--     Separate, explicit, audited adjustments are the ONLY way to correct
--     stock — there is deliberately no delivery-time override.
-- ----------------------------------------------------------------------------
create or replace function public.admin_adjust_inventory(
  p_variant_id uuid,
  p_new_quantity integer,
  p_low_stock_threshold integer default null,
  p_movement_type public.inventory_movement_type default 'adjustment',
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev integer;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  -- A mandatory reason is required for every adjustment (owner rule: corrections
  -- always carry an audit note; deliveries blocked on stock can then be retried).
  if p_note is null or length(trim(p_note)) < 3 then
    raise exception 'An inventory adjustment requires a reason note (min 3 characters).';
  end if;

  if p_new_quantity < 0 then
    raise exception 'Stock quantity cannot be negative.';
  end if;

  select stock_quantity into v_prev
    from public.inventory
   where variant_id = p_variant_id
   for update;

  if not found then
    insert into public.inventory (variant_id, stock_quantity, low_stock_threshold)
    values (p_variant_id, p_new_quantity, coalesce(p_low_stock_threshold, 10));
    v_prev := 0;
  else
    update public.inventory
       set stock_quantity = p_new_quantity,
           low_stock_threshold = coalesce(p_low_stock_threshold, low_stock_threshold)
     where variant_id = p_variant_id;
  end if;

  if p_new_quantity <> v_prev then
    insert into public.inventory_movements (
      variant_id,
      movement_type,
      quantity_delta,
      previous_quantity,
      new_quantity,
      note,
      actor_id
    )
    values (
      p_variant_id,
      p_movement_type,
      p_new_quantity - v_prev,
      v_prev,
      p_new_quantity,
      coalesce(nullif(trim(p_note), ''), 'Admin inventory update'),
      auth.uid()
    );
  end if;
end;
$$;

grant execute on function public.admin_adjust_inventory(uuid, integer, integer, public.inventory_movement_type, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 12. admin_create_manual_delivery(): admin records an actual (walk-in /
--     phone / B2B) delivery against an existing customer. Validates the
--     variant, locks inventory, blocks on insufficient AVAILABLE stock,
--     creates the delivered delivery_records row, deducts physical stock and
--     posts exactly one ledger line — atomically. No override exists.
-- ----------------------------------------------------------------------------
create or replace function public.admin_create_manual_delivery(
  p_customer_id uuid,
  p_variant_id uuid,
  p_quantity numeric,
  p_delivery_date date default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer public.profiles%rowtype;
  v_variant record;
  v_stock integer;
  v_reserved integer;
  v_available integer;
  v_need integer;
  v_new_stock integer;
  v_delivery_id uuid;
  v_ledger_id uuid;
  v_price numeric(12, 2);
  v_total numeric(12, 2);
  v_description text;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_date date := coalesce(p_delivery_date, v_today);
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Delivered quantity must be greater than zero.';
  end if;

  if v_date > v_today then
    raise exception 'A manual delivery is an actual delivery that already happened — the date cannot be in the future.';
  end if;

  select * into v_customer from public.profiles where id = p_customer_id;
  if not found then
    raise exception 'Customer not found.';
  end if;
  if not v_customer.is_active then
    raise exception 'This customer is inactive.';
  end if;

  select
    pv.id as variant_id,
    pv.label,
    pv.unit_name,
    pv.price_inr,
    pv.is_active as variant_active,
    p.id as product_id,
    p.name as product_name,
    p.is_active as product_active
    into v_variant
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
   where pv.id = p_variant_id;

  if not found then
    raise exception 'Selected product variant no longer exists.';
  end if;

  if not v_variant.product_active or not v_variant.variant_active then
    raise exception '% (%) is currently inactive.', v_variant.product_name, v_variant.label;
  end if;

  if v_variant.price_inr is null then
    raise exception 'Price for % (%) has not been published yet.', v_variant.product_name, v_variant.label;
  end if;

  v_need := greatest(1, ceil(p_quantity)::integer);

  -- Atomic availability check under a row lock (physical minus reserved)
  select stock_quantity, reserved_quantity
    into v_stock, v_reserved
    from public.inventory
   where variant_id = p_variant_id
   for update;

  if not found then
    raise exception 'No inventory record exists for variant %.', p_variant_id;
  end if;

  v_available := v_stock - coalesce(v_reserved, 0);

  if v_available < v_need then
    raise exception 'Insufficient stock for the delivered quantity (available %, required %). Correct the count via Admin → Inventory (audited adjustment with a mandatory reason), then record the delivery.',
      greatest(v_available, 0), v_need;
  end if;

  v_price := v_variant.price_inr;
  v_total := round(p_quantity * v_price, 2);
  v_description := v_variant.product_name || case when v_variant.label is not null then ' (' || v_variant.label || ')' else '' end;

  -- The delivery record starts life as DELIVERED (it already happened)
  insert into public.delivery_records (
    order_id, recurring_schedule_id, customer_id, variant_id,
    scheduled_for, slot, status, quantity, actual_quantity,
    delivered_at, delivery_notes, created_by
  )
  values (
    null, null, p_customer_id, p_variant_id,
    v_date, null, 'delivered', p_quantity, p_quantity,
    now(), nullif(trim(p_notes), ''), auth.uid()
  )
  returning id into v_delivery_id;

  -- Physical deduction (available stock was locked above)
  v_new_stock := v_stock - v_need;
  update public.inventory set stock_quantity = v_new_stock where variant_id = p_variant_id;

  insert into public.inventory_movements (
    variant_id, movement_type, quantity_delta, previous_quantity, new_quantity,
    reference_order_id, note, actor_id
  )
  values (
    p_variant_id, 'manual_delivery', -v_need, v_stock, v_new_stock,
    null,
    format('Manual delivery of %s to %s%s', p_quantity, v_customer.full_name,
           coalesce(' — ' || nullif(trim(p_notes), ''), '')),
    auth.uid()
  );

  -- Exactly one ledger entry for this manual delivery
  insert into public.customer_ledger_entries (
    customer_id, delivery_date, product_id, variant_id, description,
    product_name_snapshot, actual_quantity, unit_snapshot,
    unit_price_snapshot, total_amount,
    payment_status, source_type, source_reference_id, delivery_record_id,
    notes, created_by, updated_by
  )
  values (
    p_customer_id, v_date,
    v_variant.product_id, p_variant_id,
    v_description, v_description, p_quantity, v_variant.unit_name,
    v_price, v_total,
    'unpaid', 'manual', v_delivery_id, v_delivery_id,
    nullif(trim(p_notes), ''), auth.uid(), auth.uid()
  )
  on conflict (delivery_record_id) where source_type in ('recurring', 'manual')
  do nothing
  returning id into v_ledger_id;

  return jsonb_build_object(
    'delivery_id', v_delivery_id,
    'ledger_entry_id', v_ledger_id,
    'total_amount', v_total
  );
end;
$$;

revoke execute on function public.admin_create_manual_delivery(uuid, uuid, numeric, date, text) from public, anon;
grant execute on function public.admin_create_manual_delivery(uuid, uuid, numeric, date, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 13. record_razorpay_payment_verified(): same atomic routine as migration 07
--     with the renamed ledger columns (online_order).
-- ----------------------------------------------------------------------------
create or replace function public.record_razorpay_payment_verified(
  p_order_id uuid,
  p_caller_id uuid,
  p_provider_order_id text,
  p_provider_payment_id text,
  p_signature text,
  p_signature_valid boolean,
  p_razorpay_status text,
  p_amount_inr numeric,
  p_currency text,
  p_raw jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_order_pay numeric(12, 2);
  v_new_order_status public.order_status;
  v_updated integer;
begin
  if p_order_id is null or p_caller_id is null then
    raise exception 'Missing order or caller context.';
  end if;

  select * into v_order
    from public.orders
   where id = p_order_id
   for update;

  if not found then
    raise exception 'Order not found.';
  end if;

  -- Caller must own the order or be an administrator
  if v_order.user_id is distinct from p_caller_id and not public.is_admin_uid(p_caller_id) then
    raise exception 'You are not allowed to verify payment for this order.';
  end if;

  select * into v_payment
    from public.payments
   where order_id = p_order_id
   for update;

  if not found then
    raise exception 'No payment record exists for this order.';
  end if;

  -- The provider order id must match the record created for THIS order
  if v_payment.provider_order_id is null or v_payment.provider_order_id <> trim(p_provider_order_id) then
    raise exception 'Razorpay order does not match the payment initiated for this order.';
  end if;

  if p_signature_valid is not true then
    raise exception 'Invalid payment signature.';
  end if;

  if v_order.status::text = 'cancelled' then
    raise exception 'This order has been cancelled; payment cannot be captured.';
  end if;

  if upper(coalesce(trim(p_currency), '')) <> 'INR' then
    raise exception 'Unsupported currency: %', p_currency;
  end if;

  v_order_pay := round(v_order.total_inr, 2);
  if round(coalesce(p_amount_inr, -1), 2) <> v_order_pay then
    raise exception 'Amount mismatch: provider reported %, order expects %.', p_amount_inr, v_order_pay;
  end if;

  -- Duplicate callback for an already-finalised payment: acknowledge safely
  if v_payment.status::text = 'paid' then
    if v_payment.provider_payment_id is not null and v_payment.provider_payment_id = trim(p_provider_payment_id) then
      return jsonb_build_object('ok', true, 'verified', true, 'duplicate', true, 'order_status', v_order.status);
    end if;
    raise exception 'This order was already paid with a different payment reference.';
  end if;

  if v_order.status::text = 'delivered' then
    raise exception 'This order is already delivered.';
  end if;

  -- Provider status gates
  if lower(coalesce(trim(p_razorpay_status), '')) = 'authorized' then
    -- Money authorised but NOT captured: never mark paid
    update public.payments
       set provider_payment_id = trim(p_provider_payment_id),
           provider_signature = nullif(trim(p_signature), ''),
           status = 'pending',
           amount_inr = v_order.total_inr,
           currency = 'INR',
           raw_response = coalesce(p_raw, '{}'::jsonb)
     where id = v_payment.id;

    return jsonb_build_object(
      'ok', true,
      'verified', false,
      'duplicate', false,
      'reason', 'authorized_not_captured',
      'message', 'Payment is authorised but not captured yet. Capture it from the Razorpay dashboard, then retry verification.'
    );
  end if;

  if lower(coalesce(trim(p_razorpay_status), '')) in ('failed', 'refunded') then
    update public.payments
       set provider_payment_id = trim(p_provider_payment_id),
           provider_signature = nullif(trim(p_signature), ''),
           status = 'failed',
           raw_response = coalesce(p_raw, '{}'::jsonb)
     where id = v_payment.id;

    return jsonb_build_object(
      'ok', true,
      'verified', false,
      'duplicate', false,
      'reason', lower(trim(p_razorpay_status)),
      'message', 'The payment was reported as ' || lower(trim(p_razorpay_status)) || ' by Razorpay.'
    );
  end if;

  if lower(coalesce(trim(p_razorpay_status), '')) <> 'captured' then
    raise exception 'Unsupported Razorpay payment status: %', p_razorpay_status;
  end if;

  -- CAPTURED: finalise payment, advance pending orders, sync ledger — atomically
  update public.payments
     set provider_payment_id = trim(p_provider_payment_id),
         provider_signature = nullif(trim(p_signature), ''),
         status = 'paid',
         verified_at = now(),
         amount_inr = v_order.total_inr,
         currency = 'INR',
         raw_response = coalesce(p_raw, '{}'::jsonb)
   where id = v_payment.id
     and status <> 'paid';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    -- Lost a race against another callback; treat as duplicate
    return jsonb_build_object('ok', true, 'verified', true, 'duplicate', true, 'order_status', 'confirmed');
  end if;

  update public.orders
     set payment_status = 'paid',
         status = case when status::text = 'pending' then 'confirmed'::public.order_status else status end
   where id = p_order_id
     and payment_status::text <> 'paid';

  select status into v_new_order_status from public.orders where id = p_order_id;

  insert into public.order_status_history (order_id, status, note, changed_by)
  values (
    p_order_id,
    v_new_order_status,
    'Online payment captured & verified via Razorpay (' || trim(p_provider_payment_id) || ')',
    p_caller_id
  );

  -- Flip any ledger lines for this order to paid (order may already have been delivered)
  update public.customer_ledger_entries
     set payment_status = 'paid',
         amount_paid = total_amount,
         updated_by = p_caller_id
   where order_id = p_order_id
     and source_type = 'online_order'
     and payment_status <> 'paid';

  return jsonb_build_object(
    'ok', true,
    'verified', true,
    'duplicate', false,
    'reason', 'captured',
    'order_status', v_new_order_status
  );
end;
$$;

revoke execute on function public.record_razorpay_payment_verified(
  uuid, uuid, text, text, text, boolean, text, numeric, text, jsonb
) from public, anon, authenticated;
grant execute on function public.record_razorpay_payment_verified(
  uuid, uuid, text, text, text, boolean, text, numeric, text, jsonb
) to service_role;

-- Delivery-linked ledger lines are the financial record of actual delivered
-- goods. They may be corrected through the audited editor but not deleted.
create or replace function public.admin_delete_ledger_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry public.customer_ledger_entries%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  select * into v_entry
    from public.customer_ledger_entries
   where id = p_entry_id
   for update;

  if not found then
    raise exception 'Ledger entry not found.';
  end if;

  if v_entry.order_id is not null
     or v_entry.delivery_record_id is not null
     or v_entry.source_reference_id is not null then
    raise exception 'Delivery-linked ledger entries cannot be deleted. Use an audited correction instead.';
  end if;

  delete from public.customer_ledger_entries where id = p_entry_id;
end;
$$;

revoke execute on function public.admin_delete_ledger_entry(uuid) from public, anon;
grant execute on function public.admin_delete_ledger_entry(uuid) to authenticated;


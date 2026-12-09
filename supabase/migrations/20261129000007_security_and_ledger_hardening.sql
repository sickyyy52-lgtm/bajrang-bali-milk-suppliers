-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — MIGRATION 07: SECURITY & LEDGER HARDENING
-- ============================================================================
-- 1.  place_order(): rejects anonymous callers (auth.uid() must be present),
--     validates every input server-side, sanitises the delivery address,
--     enforces the configurable serviceable-pincode list, and can never be
--     executed by PUBLIC/anon roles.
-- 2.  admin_update_order_status(): when an order reaches 'delivered' its
--     order lines are posted to the customer ledger (idempotent); COD/cash
--     collections flip the order's ledger lines to paid.
-- 3.  admin_update_delivery_status(): order-linked records defer to the
--     strict order state machine (no more pending → delivered from the
--     calendar); marking delivered posts the order ledger lines; recurring
--     deliveries deduct stock using ceil(actual) against REAL stock — the
--     silent greatest(0, …) clamp is removed; insufficient stock ALWAYS
--     blocks finalisation (correct stock via the audited adjustment path).
-- 4.  post_order_ledger_entries(): shared idempotent posting routine
--     (internal RPC — no direct client access).
-- 5.  record_razorpay_payment_verified(): single atomic, guarded routine used
--     by the verify-razorpay-payment Edge Function. Enforces caller
--     ownership/admin, provider order-id match, INR currency, amount equals
--     the order total, captured-status only, idempotent duplicate handling.
-- 6.  business_settings: configurable serviceable_pincodes; pincode default
--     removed (was an invented '411001').
-- 7.  Idempotency indexes: one payments row per order; one order-sourced
--     ledger line per (order, variant); one recurring ledger line per
--     delivery record.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Shared admin helper (caller-uid aware; safe for service role contexts)
-- ----------------------------------------------------------------------------
create or replace function public.is_admin_uid(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.user_roles ur
      join public.profiles p on p.id = ur.user_id
     where ur.user_id = p_uid
       and ur.role = 'admin'
       and p.is_active = true
  );
$$;

revoke execute on function public.is_admin_uid(uuid) from public, anon, authenticated;
grant execute on function public.is_admin_uid(uuid) to service_role;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin_uid(auth.uid());
$$;

-- ----------------------------------------------------------------------------
-- 1. business_settings: serviceable pincodes; drop invented pincode default
-- ----------------------------------------------------------------------------
alter table public.business_settings
  add column if not exists serviceable_pincodes text[] not null default '{}';

alter table public.business_settings alter column pincode drop default;
update public.business_settings set pincode = '' where id = 1 and pincode = '411001';

-- ----------------------------------------------------------------------------
-- 2. Idempotency indexes (dedupe payments keeping the newest row per order)
-- ----------------------------------------------------------------------------
delete from public.payments a
  using public.payments b
 where a.order_id = b.order_id
   and a.created_at < b.created_at;

create unique index if not exists ux_payments_order on public.payments(order_id);

create unique index if not exists ux_ledger_order_line
  on public.customer_ledger_entries(order_id, variant_id)
  where source = 'order';

create unique index if not exists ux_ledger_recurring_delivery
  on public.customer_ledger_entries(delivery_record_id)
  where source = 'recurring';

-- ----------------------------------------------------------------------------
-- 3. place_order(): authenticated-only, fully server-validated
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
  v_variant record;
  v_prev_stock integer;
  v_new_stock integer;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_delivery_date date;
  v_delivery_slot text;
  v_isodow integer;
  v_name text := trim(coalesce(p_customer_name, ''));
  v_phone text := trim(coalesce(p_customer_phone, ''));
  v_email text := nullif(trim(coalesce(p_customer_email, '')), '');
  v_notes text := nullif(trim(coalesce(p_order_notes, '')), '');
  v_pincode text;
  v_address_line1 text;
  v_city text;
  v_state text;
  v_landmark text;
  v_clean_address jsonb;
  v_line_count integer := 0;
  v_elem jsonb;
begin
  -- Authentication is mandatory; the RPC is also revoked from anon roles,
  -- this check defends against service-key misuse and misconfigured grants.
  if v_user_id is null then
    raise exception 'Please sign in to place an order.';
  end if;

  if length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'Please provide a valid customer name (2–120 characters).';
  end if;

  if v_phone !~ '^[0-9+\-\s()]{10,17}$' or length(regexp_replace(v_phone, '\D', '', 'g')) not between 10 and 15 then
    raise exception 'Please provide a valid phone number (10–15 digits).';
  end if;

  if v_email is not null and v_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Please provide a valid email address.';
  end if;

  if v_notes is not null and length(v_notes) > 500 then
    raise exception 'Order notes are limited to 500 characters.';
  end if;

  -- Validate the items payload shape BEFORE touching the database
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.';
  end if;

  if jsonb_array_length(p_items) > 100 then
    raise exception 'Too many distinct items in one order (maximum 100).';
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

  select * into v_settings from public.business_settings where id = 1;

  if p_fulfillment_method = 'home_delivery' then
    if not coalesce(v_settings.is_delivery_enabled, true) then
      raise exception 'Home delivery is currently disabled by store administration.';
    end if;
    if p_delivery_address is null or jsonb_typeof(p_delivery_address) <> 'object' then
      raise exception 'Delivery address is required for home delivery.';
    end if;

    v_address_line1 := trim(coalesce(p_delivery_address ->> 'address_line1', ''));
    v_city := nullif(trim(coalesce(p_delivery_address ->> 'city', '')), '');
    v_state := nullif(trim(coalesce(p_delivery_address ->> 'state', '')), '');
    v_landmark := nullif(trim(coalesce(p_delivery_address ->> 'landmark', '')), '');
    v_pincode := nullif(trim(coalesce(p_delivery_address ->> 'pincode', '')), '');

    if length(v_address_line1) < 5 or length(v_address_line1) > 200 then
      raise exception 'Please enter a complete delivery street / flat address.';
    end if;
    if length(coalesce(v_city, '')) > 80 or length(coalesce(v_state, '')) > 60 then
      raise exception 'City / state values are too long.';
    end if;
    if length(coalesce(v_landmark, '')) > 120 then
      raise exception 'Landmark is limited to 120 characters.';
    end if;
    if v_pincode is null or v_pincode !~ '^[1-9][0-9]{5}$' then
      raise exception 'Please enter a valid 6-digit pincode.';
    end if;
    if coalesce(cardinality(v_settings.serviceable_pincodes), 0) > 0
       and not (v_pincode = any(v_settings.serviceable_pincodes)) then
      raise exception 'Sorry, we do not deliver to pincode % yet.', v_pincode;
    end if;

    -- Store a sanitised address, never the raw client payload
    v_clean_address := jsonb_build_object(
      'label', left(coalesce(p_delivery_address ->> 'label', ''), 40),
      'address_line1', v_address_line1,
      'address_line2', left(coalesce(p_delivery_address ->> 'address_line2', ''), 200),
      'landmark', coalesce(v_landmark, ''),
      'city', coalesce(v_city, ''),
      'state', coalesce(v_state, ''),
      'pincode', v_pincode,
      'phone', left(coalesce(p_delivery_address ->> 'phone', v_phone), 17)
    );
  elsif p_fulfillment_method = 'shop_pickup' then
    if not coalesce(v_settings.is_pickup_enabled, true) then
      raise exception 'Shop pickup is currently disabled by store administration.';
    end if;
    -- Pickup must never carry a delivery address or slot
    v_clean_address := null;
    v_delivery_date := null;
    v_delivery_slot := null;
  else
    raise exception 'Unsupported fulfillment method.';
  end if;

  if p_payment_method = 'cod' and not coalesce(v_settings.is_cod_enabled, true) then
    raise exception 'Cash on Delivery is currently disabled.';
  elsif p_payment_method = 'pay_at_pickup' and not coalesce(v_settings.is_pay_at_pickup_enabled, true) then
    raise exception 'Pay at Pickup is currently disabled.';
  elsif p_payment_method = 'razorpay' and not coalesce(v_settings.is_razorpay_enabled, false) then
    raise exception 'Online payment gateway is not yet enabled by administration.';
  end if;

  -- Resolve and validate the delivery date / slot (home delivery only)
  if p_fulfillment_method = 'home_delivery' then
    if p_preferred_delivery_date is not null then
      if p_preferred_delivery_date < v_today then
        raise exception 'Delivery date cannot be in the past.';
      end if;
      v_isodow := extract(isodow from p_preferred_delivery_date)::integer;
      if coalesce(cardinality(v_settings.operating_days_of_week), 0) > 0
         and not (v_isodow = any(v_settings.operating_days_of_week)) then
        raise exception 'The store does not deliver on that day. Please choose a configured operating day.';
      end if;
      if p_preferred_delivery_date > v_today + 30 then
        raise exception 'Delivery date cannot be more than 30 days in advance.';
      end if;
      v_delivery_date := p_preferred_delivery_date;
    else
      for i in 0..13 loop
        if coalesce(cardinality(v_settings.operating_days_of_week), 0) = 0
           or extract(isodow from (v_today + i))::integer = any(v_settings.operating_days_of_week) then
          v_delivery_date := v_today + i;
          exit;
        end if;
      end loop;
    end if;

    if coalesce(cardinality(v_settings.delivery_slots), 0) > 0 then
      if p_delivery_slot is not null and p_delivery_slot <> '' then
        if not (p_delivery_slot = any(v_settings.delivery_slots)) then
          raise exception 'Selected delivery slot is not offered by the store.';
        end if;
        v_delivery_slot := p_delivery_slot;
      else
        v_delivery_slot := v_settings.delivery_slots[1];
      end if;
    else
      v_delivery_slot := nullif(trim(coalesce(p_delivery_slot, '')), '');
      if v_delivery_slot is not null and length(v_delivery_slot) > 60 then
        raise exception 'Delivery slot is limited to 60 characters.';
      end if;
    end if;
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
      inv.stock_quantity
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

    if v_variant.stock_quantity < v_item.quantity then
      raise exception 'Insufficient stock for % (%). Available: %, requested: %.',
        v_variant.product_name, v_variant.variant_label, v_variant.stock_quantity, v_item.quantity;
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

  -- Server-side delivery fee calculation
  if p_fulfillment_method = 'home_delivery' then
    if v_settings.free_delivery_threshold_inr is not null and v_subtotal >= v_settings.free_delivery_threshold_inr then
      v_delivery_charge := 0;
    else
      v_delivery_charge := coalesce(v_settings.delivery_charge_inr, 0);
    end if;
  else
    v_delivery_charge := 0;
  end if;

  v_total := v_subtotal + v_tax + v_delivery_charge;

  -- Generate collision-safe order number: BBMS-YYYYMMDD-XXXX
  v_order_number := coalesce(v_settings.order_prefix, 'BBMS')
    || '-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD')
    || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 5));

  insert into public.orders (
    order_number,
    user_id,
    customer_name,
    customer_email,
    customer_phone,
    fulfillment_method,
    delivery_address,
    order_notes,
    subtotal_inr,
    delivery_charge_inr,
    tax_inr,
    total_inr,
    payment_method,
    payment_status,
    status,
    preferred_delivery_date,
    delivery_slot
  )
  values (
    v_order_number,
    v_user_id,
    v_name,
    v_email,
    v_phone,
    p_fulfillment_method,
    v_clean_address,
    v_notes,
    v_subtotal,
    v_delivery_charge,
    v_tax,
    v_total,
    p_payment_method,
    'pending',
    'pending',
    v_delivery_date,
    v_delivery_slot
  )
  returning id into v_order_id;

  -- Second pass: insert order items & decrement inventory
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
      inv.stock_quantity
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

    v_prev_stock := v_variant.stock_quantity;
    v_new_stock := v_prev_stock - v_item.quantity;

    update public.inventory
       set stock_quantity = v_new_stock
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
      v_prev_stock,
      v_new_stock,
      v_order_id,
      'Stock reserved for order ' || v_order_number,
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
    'subtotal_inr', v_subtotal,
    'tax_inr', v_tax,
    'delivery_charge_inr', v_delivery_charge,
    'total_inr', v_total,
    'preferred_delivery_date', v_delivery_date,
    'delivery_slot', v_delivery_slot,
    'status', 'pending',
    'payment_status', 'pending'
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
-- 4. post_order_ledger_entries(): one ledger line per order item, idempotent.
--    Internal helper — callable only from trusted security-definer routines.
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
      customer_id, entry_date, product_id, variant_id, description,
      quantity, unit, price_per_unit, total_amount,
      payment_status, amount_paid, source, order_id, delivery_record_id,
      notes, created_by, updated_by
    )
    values (
      v_order.user_id,
      (now() at time zone 'Asia/Kolkata')::date,
      v_item.product_id,
      v_item.variant_id,
      v_item.product_name || case when v_item.variant_label is not null then ' (' || v_item.variant_label || ')' else '' end,
      v_item.quantity,
      v_item.unit_name,
      v_item.unit_price_inr,
      v_item.line_total_inr,
      v_pay_status,
      case when v_pay_status = 'paid' then v_item.line_total_inr else 0 end,
      'order',
      p_order_id,
      v_delivery_record_id,
      'Order ' || v_order.order_number || ' delivered',
      p_actor,
      p_actor
    )
    on conflict (order_id, variant_id) where source = 'order'
    do nothing;

    if found then
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return v_inserted;
end;
$$;

revoke execute on function public.post_order_ledger_entries(uuid, uuid) from public, anon, authenticated;

-- Sync "order" ledger lines to the order's payment status (cash collection flow)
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
       and source = 'order'
       and payment_status <> 'paid';
  elsif v_pay_status = 'unpaid' then
    update public.customer_ledger_entries
       set payment_status = 'unpaid',
           amount_paid = 0,
           updated_by = p_actor
     where order_id = p_order_id
       and source = 'order'
       and payment_status = 'paid';
  end if;
end;
$$;

revoke execute on function public.sync_order_ledger_payment(uuid, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. admin_update_order_status(): superset of migration 05 — delivered orders
--    post to the ledger automatically; payment flips sync ledger lines.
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

  -- Restore stock if transitioning into 'cancelled' from a non-cancelled state
  if p_new_status = 'cancelled' and v_order.status <> 'cancelled' then
    for v_line in
      select variant_id, quantity
        from public.order_items
       where order_id = p_order_id
         and variant_id is not null
       order by variant_id
    loop
      select stock_quantity into v_prev_stock
        from public.inventory
       where variant_id = v_line.variant_id
       for update;

      if found then
        v_new_stock := v_prev_stock + v_line.quantity;
        update public.inventory
           set stock_quantity = v_new_stock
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
          v_line.quantity,
          v_prev_stock,
          v_new_stock,
          p_order_id,
          coalesce('Stock restored upon cancellation: ' || p_note, 'Stock restored upon order cancellation'),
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
-- 6. admin_update_delivery_status(): strict order-lifecycle delegation for
--    order-linked records, ceil(actual) stock handling for recurring routes,
--    no silent zero-clamp; insufficient stock ALWAYS blocks finalisation.
--    The 5-argument signature from migration 04 (which defaulted to a silent
--    clamp and no lifecycle delegation) is dropped first.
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
      customer_id, entry_date, product_id, variant_id, description,
      quantity, unit, price_per_unit, total_amount,
      payment_status, source, delivery_record_id, notes, created_by, updated_by
    )
    values (
      v_rec.customer_id,
      (now() at time zone 'Asia/Kolkata')::date,
      v_variant.product_id,
      v_variant.variant_id,
      v_description,
      coalesce(v_actual, 1),
      v_variant.unit_name,
      v_price,
      v_total,
      'unpaid',
      'recurring',
      p_delivery_id,
      coalesce(nullif(trim(p_notes), ''), v_rec.delivery_notes),
      auth.uid(),
      auth.uid()
    )
    on conflict (delivery_record_id) where source = 'recurring'
    do nothing;

    -- Stock reconciliation: deduct ceil(actual); block finalisation when short
    select stock_quantity into v_stock
      from public.inventory
     where variant_id = v_rec.variant_id
     for update;

    if not found then
      raise exception 'No inventory record exists for variant %.', v_rec.variant_id;
    end if;

    if v_stock < v_need then
      raise exception 'Insufficient stock for the delivered quantity (available %, required %). Correct the count via Admin → Inventory (audited adjustment), then mark delivered.',
        v_stock, v_need;
    end if;

    v_new_stock := v_stock - v_need;
    update public.inventory set stock_quantity = v_new_stock where variant_id = v_rec.variant_id;

    insert into public.inventory_movements (
      variant_id, movement_type, quantity_delta, previous_quantity, new_quantity,
      reference_order_id, note, actor_id
    )
    values (
      v_rec.variant_id, 'recurring_delivery', -v_need, v_stock, v_new_stock,
      null,
      'Recurring delivery marked delivered',
      auth.uid()
    );
  end if;
end;
$$;

revoke execute on function public.admin_update_delivery_status(uuid, text, text, numeric, text) from public, anon;
grant execute on function public.admin_update_delivery_status(uuid, text, text, numeric, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. record_razorpay_payment_verified(): atomic, guarded payment capture.
--    Invoked ONLY by the verify-razorpay-payment Edge Function (service
--    role). The Edge Function authenticates the caller, fetches the payment
--    from Razorpay server-side and verifies the HMAC-SHA256 signature; this
--    routine then performs the local bookkeeping atomically.
--
--    Returns jsonb describing the outcome; raises on every rejection so the
--    Edge Function can map it to a client error and nothing is half-applied.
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
     and source = 'order'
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

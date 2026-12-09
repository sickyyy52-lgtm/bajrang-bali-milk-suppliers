-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — MIGRATION 05: ORDER FLOW HARDENING
-- ============================================================================
-- 1. place_order() recreated with:
--    - server-side minimum order amount enforcement
--    - optional server-side tax (business_settings.tax_percent)
--    - validated preferred delivery date (operating days only) & delivery slot
--    - preferred_delivery_date / delivery_slot / tax_inr persisted on the order
--    - automatic delivery_records row for home delivery orders
-- 2. admin_update_order_status() recreated with STRICT transition enforcement:
--      pending -> confirmed | cancelled
--      confirmed -> processing | cancelled
--      processing -> ready_for_pickup (pickup only) | out_for_delivery (delivery only) | cancelled
--      ready_for_pickup -> delivered | cancelled
--      out_for_delivery -> delivered | cancelled
--      delivered / cancelled -> terminal
-- ============================================================================

drop function if exists public.place_order(
  text, text, text, public.fulfillment_method, jsonb, text, public.payment_method, jsonb
);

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
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.';
  end if;

  if trim(coalesce(p_customer_name, '')) = '' or trim(coalesce(p_customer_phone, '')) = '' then
    raise exception 'Customer name and phone number are required.';
  end if;

  select * into v_settings from public.business_settings where id = 1;

  if p_fulfillment_method = 'home_delivery' then
    if not coalesce(v_settings.is_delivery_enabled, true) then
      raise exception 'Home delivery is currently disabled by store administration.';
    end if;
    if p_delivery_address is null or trim(coalesce(p_delivery_address ->> 'address_line1', '')) = '' then
      raise exception 'Delivery address is required for home delivery.';
    end if;
  elsif p_fulfillment_method = 'shop_pickup' then
    if not coalesce(v_settings.is_pickup_enabled, true) then
      raise exception 'Shop pickup is currently disabled by store administration.';
    end if;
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
      v_delivery_date := p_preferred_delivery_date;
    else
      -- Default to the next configured operating day so every delivery order is schedulable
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
    end if;
  end if;

  -- First pass (sorted by variant_id to avoid deadlocks): lock inventory, validate active status, price & stock
  for v_item in
    select
      (elem ->> 'variant_id')::uuid as variant_id,
      sum((elem ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as elem
    group by (elem ->> 'variant_id')::uuid
    order by (elem ->> 'variant_id')::uuid
  loop
    if v_item.quantity is null or v_item.quantity <= 0 then
      raise exception 'Invalid item quantity in order.';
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

  -- Server-side minimum order amount enforcement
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
    trim(p_customer_name),
    nullif(trim(coalesce(p_customer_email, '')), ''),
    trim(p_customer_phone),
    p_fulfillment_method,
    case when p_fulfillment_method = 'home_delivery' then p_delivery_address else null end,
    nullif(trim(coalesce(p_order_notes, '')), ''),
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

  -- Second pass: insert order items & decrement locked inventory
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

  -- Clear authenticated user's persisted cart
  if v_user_id is not null then
    delete from public.cart_items
     where cart_id in (select id from public.carts where user_id = v_user_id);
  end if;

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

-- ---------------------------------------------------------------------------
-- Strict order status transition enforcement
-- ---------------------------------------------------------------------------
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

  -- Keep the delivery calendar in sync with fulfillment-related order transitions
  if p_new_status = 'out_for_delivery' then
    update public.delivery_records
       set status = 'out_for_delivery',
           out_for_delivery_at = coalesce(out_for_delivery_at, now())
     where order_id = p_order_id
       and status not in ('delivered', 'cancelled');
  elsif p_new_status = 'ready_for_pickup' then
    null; -- pickup flow: no delivery record involved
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
end;
$$;

grant execute on function public.admin_update_order_status(
  uuid, public.order_status, text, public.payment_status
) to authenticated;

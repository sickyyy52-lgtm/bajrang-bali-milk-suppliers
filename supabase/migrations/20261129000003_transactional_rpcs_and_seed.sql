-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — MIGRATION 03: ATOMIC TRANSACTIONAL RPCS & SEED
-- ============================================================================

-- 1. Atomic Server-Verified Order Placement RPC
-- Never trusts client unit prices, subtotals, or delivery charges.
-- Locks inventory rows FOR UPDATE, verifies stock & pricing, creates order,
-- decrements inventory, records audit history, and clears user cart.
create or replace function public.place_order(
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_fulfillment_method public.fulfillment_method,
  p_delivery_address jsonb,
  p_order_notes text,
  p_payment_method public.payment_method,
  p_items jsonb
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
  v_delivery_charge numeric(10, 2) := 0;
  v_total numeric(12, 2) := 0;
  v_order_id uuid;
  v_order_number text;
  v_item record;
  v_variant record;
  v_prev_stock integer;
  v_new_stock integer;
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

  v_total := v_subtotal + v_delivery_charge;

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
    total_inr,
    payment_method,
    payment_status,
    status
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
    v_total,
    p_payment_method,
    'pending',
    'pending'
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
    'delivery_charge_inr', v_delivery_charge,
    'total_inr', v_total,
    'status', 'pending',
    'payment_status', 'pending'
  );
end;
$$;

revoke execute on function public.place_order(
  text, text, text, public.fulfillment_method, jsonb, text, public.payment_method, jsonb
) from public, anon;
grant execute on function public.place_order(
  text, text, text, public.fulfillment_method, jsonb, text, public.payment_method, jsonb
) to authenticated;

-- 2. Admin Order Status Transition & Automatic Cancellation Stock Restoration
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

-- 3. Admin Atomic Inventory Adjustment RPC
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

grant execute on function public.admin_adjust_inventory(
  uuid, integer, integer, public.inventory_movement_type, text
) to authenticated;

-- 4. Public Order Tracking Lookup (Requires Order Number + Matching 10-digit Phone)
create or replace function public.track_order_public(
  p_order_number text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_input_phone text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  v_order public.orders%rowtype;
  v_items jsonb;
  v_history jsonb;
begin
  if length(v_clean_input_phone) < 10 then
    raise exception 'Please enter a valid 10-digit phone number used on the order.';
  end if;

  select * into v_order
    from public.orders
   where upper(order_number) = upper(trim(coalesce(p_order_number, '')))
     and right(regexp_replace(customer_phone, '\D', '', 'g'), 10) = v_clean_input_phone;

  if not found then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', oi.id,
    'product_name', oi.product_name,
    'variant_label', oi.variant_label,
    'unit_price_inr', oi.unit_price_inr,
    'quantity', oi.quantity,
    'line_total_inr', oi.line_total_inr
  )), '[]'::jsonb)
  into v_items
  from public.order_items oi
  where oi.order_id = v_order.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id,
    'status', h.status,
    'note', h.note,
    'created_at', h.created_at
  ) order by h.created_at asc), '[]'::jsonb)
  into v_history
  from public.order_status_history h
  where h.order_id = v_order.id;

  return jsonb_build_object(
    'id', v_order.id,
    'order_number', v_order.order_number,
    'customer_name', v_order.customer_name,
    'fulfillment_method', v_order.fulfillment_method,
    'subtotal_inr', v_order.subtotal_inr,
    'delivery_charge_inr', v_order.delivery_charge_inr,
    'total_inr', v_order.total_inr,
    'payment_method', v_order.payment_method,
    'payment_status', v_order.payment_status,
    'status', v_order.status,
    'cancellation_reason', v_order.cancellation_reason,
    'placed_at', v_order.placed_at,
    'items', v_items,
    'history', v_history
  );
end;
$$;

grant execute on function public.track_order_public(text, text) to anon, authenticated;

-- ============================================================================
-- 5. INITIAL CATALOGUE SEED (8 CONFIRMED PRODUCTS — PRICES EXPLICITLY NULL)
-- Owner enters actual prices & stock via /admin dashboard. Zero invented prices.
-- ============================================================================

insert into public.business_settings (
  id, business_name, support_phone, whatsapp_number, store_address, city, state, pincode,
  delivery_charge_inr, is_delivery_enabled, is_pickup_enabled, is_cod_enabled, is_pay_at_pickup_enabled, is_razorpay_enabled
)
values (
  1, 'Bajrang Bali Milk Suppliers', '+91 95953 87878', '919595387878',
  'Pune, Maharashtra, India', 'Pune', 'Maharashtra', '',
  0, true, true, true, true, false
)
on conflict (id) do nothing;

insert into public.categories (slug, name, subtitle, description, sort_order)
values
  ('fresh-milk', 'Fresh Daily Milks', 'Distinct Gir Cow & Buffalo supply lines', 'Handled fresh for everyday household boiling, morning beverages, curd setting, and culinary preparation across Pune.', 1),
  ('clarified-ghee', 'Clarified Ghees', 'Rich aromatic Gir Cow & Buffalo ghees', 'Slow-clarified pure dairy ghees suited for everyday rotis, festive sweets, tempering, and traditional household kitchens.', 2),
  ('cultured-dairy', 'Cultured & Fermented', 'Thick set curd & refreshing buttermilk', 'Clean-tasting fermented staples prepared for daily meals, cooling accompaniments, and wholesome family dining.', 3),
  ('dairy-solids', 'Fresh Dairy Solids', 'Soft Malai Paneer & rich Khoya (Mawa)', 'Dense, fresh milk solids crafted for home curries, festive mithai preparation, and discerning culinary kitchens.', 4)
on conflict (slug) do nothing;

-- Seed the 8 initial products
with cat as (select id, slug from public.categories)
insert into public.products (
  category_id, slug, name, dairy_source, short_description, description, culinary_notes, is_featured, sort_order
)
values
  (
    (select id from cat where slug = 'fresh-milk'),
    'gir-cow-milk',
    'Gir Cow Milk',
    'Gir Cow',
    'Light, naturally wholesome daily milk for family households.',
    'Fresh Gir Cow Milk supplied daily in Pune for households seeking gentle digestibility, clean natural sweetness, and dependable morning freshness.',
    array['Daily drinking & boiling', 'Home curd & ghee starter', 'Morning beverages'],
    true, 1
  ),
  (
    (select id from cat where slug = 'clarified-ghee'),
    'gir-cow-ghee',
    'Gir Cow Ghee',
    'Gir Cow',
    'Warm amber clarified ghee with rich aroma and smooth finish.',
    'Pure Gir Cow Ghee prepared with care to preserve its characteristic golden hue and aromatic depth for everyday meals and traditional recipes.',
    array['Steamed rice & warm rotis', 'Traditional sweets', 'Aromatic tadka'],
    true, 2
  ),
  (
    (select id from cat where slug = 'fresh-milk'),
    'buffalo-milk',
    'Buffalo Milk',
    'Buffalo',
    'Full-bodied, creamy milk ideal for rich tea, coffee, and thick malai.',
    'Naturally dense Buffalo Milk prized in Pune kitchens for yielding thick malai, firm homemade curd, and rich everyday beverages.',
    array['Masala chai & filter coffee', 'Thick malai formation', 'Rich desserts & kheer'],
    true, 3
  ),
  (
    (select id from cat where slug = 'clarified-ghee'),
    'buffalo-ghee',
    'Buffalo Ghee',
    'Buffalo',
    'Ivory-toned granular ghee valued for high-heat cooking and festive richness.',
    'Traditional granular Buffalo Ghee offering deep culinary body, balanced aroma, and reliable performance across everyday cooking and sweet-making.',
    array['Parathas & puran poli', 'Halwa & festive laddoos', 'Everyday culinary roasting'],
    false, 4
  ),
  (
    (select id from cat where slug = 'cultured-dairy'),
    'buttermilk',
    'Buttermilk',
    'Traditional Dairy',
    'Light, refreshing churned buttermilk for midday balance.',
    'Clean, gently tangy churned Buttermilk prepared fresh for effortless hydration and pairing alongside everyday Maharashtrian and Indian meals.',
    array['Chilled accompaniment', 'Spiced mattha / taak', 'Kadhi preparation'],
    false, 5
  ),
  (
    (select id from cat where slug = 'dairy-solids'),
    'malai-paneer',
    'Malai Paneer',
    'Traditional Dairy',
    'Moist, tender milk-fat paneer that holds clean cubes without rubberiness.',
    'Freshly pressed Malai Paneer with a delicate milky sweetness and supple bite, ready for rich gravies, tikkas, and wholesome home meals.',
    array['Rich gravies & bhurji', 'Pan-seared starters', 'Stuffed parathas'],
    true, 6
  ),
  (
    (select id from cat where slug = 'dairy-solids'),
    'khoya-mawa',
    'Khoya (Mawa)',
    'Traditional Dairy',
    'Slow-reduced milk solids for authentic mithai and celebratory kitchens.',
    'Dense, velvety Khoya (Mawa) reduced patiently from pure milk for homemade pedhas, barfis, gulab jamun, and rich festive garnishes.',
    array['Festive mithai & barfi', 'Gulab jamun & gujiya', 'Gajar halwa enrichment'],
    false, 7
  ),
  (
    (select id from cat where slug = 'cultured-dairy'),
    'buffalo-curd',
    'Buffalo Curd',
    'Buffalo',
    'Thick, spoon-standing curd with a clean creamy palate.',
    'Richly set Buffalo Curd with a naturally creamy top layer and balanced mild tang, ideal for daily thalis, raita, shrikhand, and lassi.',
    array['Daily meal accompaniment', 'Creamy raita & lassi', 'Homemade shrikhand base'],
    true, 8
  )
on conflict (slug) do nothing;

-- Seed initial unit variants with price_inr = NULL (owner configures exact prices in /admin)
with prod as (select id, slug from public.products)
insert into public.product_variants (product_id, sku, label, unit_name, unit_value, price_inr, is_default, sort_order)
values
  ((select id from prod where slug = 'gir-cow-milk'), 'GCM-500ML', '500 ml', 'ml', 500, null, false, 1),
  ((select id from prod where slug = 'gir-cow-milk'), 'GCM-1L', '1 Litre', 'L', 1, null, true, 2),
  ((select id from prod where slug = 'gir-cow-ghee'), 'GCG-250ML', '250 ml Jar', 'ml', 250, null, false, 1),
  ((select id from prod where slug = 'gir-cow-ghee'), 'GCG-500ML', '500 ml Jar', 'ml', 500, null, true, 2),
  ((select id from prod where slug = 'gir-cow-ghee'), 'GCG-1L', '1 Litre Jar', 'L', 1, null, false, 3),
  ((select id from prod where slug = 'buffalo-milk'), 'BM-500ML', '500 ml', 'ml', 500, null, false, 1),
  ((select id from prod where slug = 'buffalo-milk'), 'BM-1L', '1 Litre', 'L', 1, null, true, 2),
  ((select id from prod where slug = 'buffalo-ghee'), 'BG-500ML', '500 ml Jar', 'ml', 500, null, true, 1),
  ((select id from prod where slug = 'buffalo-ghee'), 'BG-1L', '1 Litre Jar', 'L', 1, null, false, 2),
  ((select id from prod where slug = 'buttermilk'), 'BTM-500ML', '500 ml Pouch', 'ml', 500, null, true, 1),
  ((select id from prod where slug = 'buttermilk'), 'BTM-1L', '1 Litre Pack', 'L', 1, null, false, 2),
  ((select id from prod where slug = 'malai-paneer'), 'MP-200G', '200 g Pack', 'g', 200, null, true, 1),
  ((select id from prod where slug = 'malai-paneer'), 'MP-500G', '500 g Pack', 'g', 500, null, false, 2),
  ((select id from prod where slug = 'malai-paneer'), 'MP-1KG', '1 kg Bulk Block', 'kg', 1, null, false, 3),
  ((select id from prod where slug = 'khoya-mawa'), 'KM-250G', '250 g Pack', 'g', 250, null, true, 1),
  ((select id from prod where slug = 'khoya-mawa'), 'KM-500G', '500 g Pack', 'g', 500, null, false, 2),
  ((select id from prod where slug = 'khoya-mawa'), 'KM-1KG', '1 kg Pack', 'kg', 1, null, false, 3),
  ((select id from prod where slug = 'buffalo-curd'), 'BC-250G', '250 g Cup', 'g', 250, null, false, 1),
  ((select id from prod where slug = 'buffalo-curd'), 'BC-500G', '500 g Pack', 'g', 500, null, true, 2),
  ((select id from prod where slug = 'buffalo-curd'), 'BC-1KG', '1 kg Family Tub', 'kg', 1, null, false, 3)
on conflict (sku) do nothing;

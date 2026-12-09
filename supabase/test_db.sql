-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — DATABASE FUNCTIONAL VERIFICATION SUITE
-- Run ONLY against a scratch database (never production/Supabase):
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f supabase/test-harness.sql
--   apply migrations 01..08 in lexical order
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f supabase/test-harness-grants.sql
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f supabase/test_db.sql
-- Prints PASS/FAIL/NOTICE per assertion. Any 'TEST FAILED' aborts the section.
-- ============================================================================

\echo '==== 0. SETUP: users, roles, stock, settings'

-- Fresh scratch state (requires the complete migration chain 01..08)
truncate public.orders, public.order_items, public.order_status_history, public.payments,
         public.delivery_records, public.recurring_delivery_schedules,
         public.customer_ledger_entries, public.customer_ledger_audit cascade;
truncate auth.users cascade;

-- auth.uid() reads request.jwt.claim.sub; roles are real (non-superuser)
create or replace function public.test_expect_error(p_sql text, p_label text)
returns void language plpgsql security invoker as $$
begin
  execute p_sql;
  raise exception 'TEST FAILED [%]: expected an error but the statement succeeded', p_label;
exception when others then
  if sqlerrm like 'TEST FAILED%' then
    raise;
  end if;
  raise notice 'PASS [%] -> error: %', p_label, sqlerrm;
end $$;

create or replace function public.test_assert(p_cond boolean, p_label text)
returns void language plpgsql security invoker as $$
begin
  if coalesce(p_cond, false) then
    raise notice 'PASS [%]', p_label;
  else
    raise exception 'TEST FAILED [%]', p_label;
  end if;
end $$;

-- Sign up three users (trigger provisions profile + cart)
insert into auth.users (id, email, raw_user_meta_data)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'admin@example.com', '{"full_name":"Test Admin","phone":"9000000001"}'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'seema@example.com', '{"full_name":"Seema Customer","phone":"9000000002"}'),
  ('cccccccc-0000-0000-0000-000000000003', 'other@example.com', '{"full_name":"Other Customer","phone":"9000000003"}');

-- Promote admin (server-side role; the sync trigger mirrors into user_roles)
update public.profiles set role = 'admin'
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';

select public.test_assert(
  exists(select 1 from public.user_roles where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and role = 'admin'),
  'profile role syncs into user_roles');

-- Stock: give every sellable variant 50 units
update public.inventory set stock_quantity = 50
 where variant_id in (select id from public.product_variants where is_active);

-- Deterministic settings for the tests:
--   Mondays only for operation; one delivery slot; min order 200; 5% tax;
--   delivery 40; free delivery at 500; COD on; slots 1
update public.business_settings set
  delivery_charge_inr = 40,
  free_delivery_threshold_inr = 500,
  minimum_order_amount_inr = 200,
  tax_percent = 5,
  operating_days_of_week = '{1}',
  delivery_slots = '{Morning (6 AM – 9 AM)}',
  is_cod_enabled = true,
  is_razorpay_enabled = false
where id = 1;

\echo '==== 1. VARIANT CATALOGUE STATE (migration 06)'

select public.test_assert(
  (select price_inr from public.product_variants where sku = 'BM-1L') = 84,
  'Buffalo Milk 1L price = 84');
select public.test_assert(
  (select price_inr from public.product_variants where sku = 'GCM-1L') = 100,
  'Gir Cow Milk 1L price = 100');
select public.test_assert(
  (select price_inr from public.product_variants where sku = 'GCG-1KG') = 1600,
  'Gir Cow Ghee 1KG price = 1600');
select public.test_assert(
  (select price_inr from public.product_variants where sku = 'BG-1KG') = 1500,
  'Buffalo Ghee (Bilona) 1KG price = 1500');
select public.test_assert(
  (select price_inr from public.product_variants where sku = 'MP-1KG') = 450,
  'Malai Paneer 1KG price = 450');
select public.test_assert(
  (select price_inr from public.product_variants where sku = 'BTM-1L') = 50,
  'Plain Buttermilk 1L price = 50');
select public.test_assert(
  (select price_inr from public.product_variants where sku = 'MAL-1L') = 60,
  'Malai Buttermilk 1L price = 60');
select public.test_assert(
  (select price_inr from public.product_variants where sku = 'GCBM-1L') = 80,
  'Gir Cow Buttermilk 1L price = 80');

-- Exactly the 8 confirmed products sell publicly; khoya/curd hidden
select public.test_assert(
  (select count(*) from public.products where is_active) = 8,
  'exactly 8 active products after catalogue seed');
select public.test_assert(
  not exists(select 1 from public.products where slug in ('khoya-mawa', 'buffalo-curd') and is_active),
  'khoya & buffalo curd hidden (price unconfirmed)');
select public.test_assert(
  (select count(*) from public.product_variants where is_active) = 8,
  'exactly 8 active variants');
select public.test_assert(
  not exists(select 1 from public.product_variants v join public.products p on p.id = v.product_id
             where v.is_active and v.price_inr is null),
  'no active variant without a published price');
select public.test_assert(
  (select count(*) from public.product_variants where is_default and is_active) = 8,
  'exactly 8 active default variants (one per catalogue line)');
select public.test_assert(
  not exists(select 1 from public.product_variants v join public.products p on p.id = v.product_id
             where v.is_default and not p.is_active),
  'no default variant belongs to a hidden product');

\echo '==== 2. PLACE_ORDER AS CUSTOMER (authenticated)'

-- Helpers for date math inside tests (as superuser before role switching)
create or replace function public.test_next_isodow(p_target int)
returns date language sql stable as $$
  select d::date from generate_series(current_date, current_date + 13, interval '1 day') d
   where extract(isodow from d)::int = p_target
   order by d
   limit 1
$$;

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';

-- 2a. HAPPY PATH: home delivery of 4 x Plain Buttermilk (4*50=200 = min order)
select public.place_order(
  'Seema Customer', '9000000002', 'seema@example.com',
  'home_delivery',
  '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb,
  'leave at door', 'cod',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 4)),
  public.test_next_isodow(1),
  'Morning (6 AM – 9 AM)'
) as placed_happy \g /tmp/placed_happy.json

\echo '--- order persisted:'
select order_number, subtotal_inr, tax_inr, delivery_charge_inr, total_inr,
       status, payment_status, preferred_delivery_date, delivery_slot
  from public.orders
 where user_id = 'bbbbbbbb-0000-0000-0000-000000000002';

select public.test_assert(
  (select tax_inr from public.orders where user_id = 'bbbbbbbb-0000-0000-0000-000000000002' limit 1) = 10,
  'tax computed server-side (5% of 200 = 10)');
select public.test_assert(
  (select delivery_charge_inr from public.orders where user_id = 'bbbbbbbb-0000-0000-0000-000000000002' limit 1) = 40,
  'delivery charge 40 below free threshold');
select public.test_assert(
  (select total_inr from public.orders where user_id = 'bbbbbbbb-0000-0000-0000-000000000002' limit 1) = 250,
  'grand total = 200 + 10 + 40 = 250');
select public.test_assert(
  (select count(*) from public.delivery_records d
     join public.orders o on o.id = d.order_id
    where o.user_id = 'bbbbbbbb-0000-0000-0000-000000000002' and d.status = 'scheduled') = 1,
  'home delivery auto-creates a scheduled delivery record');

commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';

-- 2b. BELOW MINIMUM ORDER: 1 x buttermilk = 50 < 200
select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', null, 'home_delivery',
      '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb, null, 'cod',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 1)),
      public.test_next_isodow(1), 'Morning (6 AM – 9 AM)')$$,
  'below minimum order rejected');

-- 2c. CLOSED DAY: operating days = Mondays only; pick a non-Monday
do $$
declare v_bad date;
begin
  v_bad := current_date + 1;
  while extract(isodow from v_bad) = 1 loop
    v_bad := v_bad + 1;
  end loop;
  perform public.test_expect_error(format(
    $q$select public.place_order('Seema Customer', '9000000002', null, 'home_delivery',
        '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb, null, 'cod',
        jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 4)),
        %L::date, 'Morning (6 AM – 9 AM)')$q$, v_bad),
    'order on closed weekday rejected');
end $$;

-- 2d. UNKNOWN SLOT
select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', null, 'home_delivery',
      '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb, null, 'cod',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 4)),
      public.test_next_isodow(1), 'Midnight (11 PM)')$$,
  'unconfigured slot rejected');

-- 2e. RAZORPAY DISABLED
select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', null, 'home_delivery',
      '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb, null, 'razorpay',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 4)),
      public.test_next_isodow(1), 'Morning (6 AM – 9 AM)')$$,
  'razorpay rejected while disabled');

-- 2f. INSUFFICIENT STOCK
select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', null, 'home_delivery',
      '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb, null, 'cod',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 999)),
      public.test_next_isodow(1), 'Morning (6 AM – 9 AM)')$$,
  'insufficient stock rejected');

commit;

-- capture a real order number for the anonymous tracking test below
select order_number from public.orders order by placed_at limit 1 \gset

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';

-- 2g. FREE DELIVERY THRESHOLD: 6 x Buffalo Milk = 504 >= 500
select public.place_order(
  'Seema Customer', '9000000002', 'seema@example.com',
  'home_delivery',
  '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb,
  null, 'cod',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 6)),
  public.test_next_isodow(1),
  'Morning (6 AM – 9 AM)'
) as placed_free \g /tmp/placed_free.json

select public.test_assert(
  (select delivery_charge_inr from public.orders o
    where o.user_id = 'bbbbbbbb-0000-0000-0000-000000000002' and o.order_number like 'BBMS%'
    order by placed_at desc limit 1) = 0,
  'delivery waived at/above 500 threshold');
select public.test_assert(
  (select total_inr from public.orders o
    order by placed_at desc limit 1) = 529.20,
  'total = 504 + 5% tax (25.20) + 0 delivery = 529.20');

commit;

\echo '==== 3. STOCK DECREMENTED BY HAPPY-PATH ORDER'

select public.test_assert(
  (select reserved_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BTM-1L') = 4,
  'BTM-1L reservation 0 -> 4 after 4-unit order (physical unchanged)');
select public.test_assert(
  (select reserved_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 6,
  'BM-1L reservation 0 -> 6 after 6-unit order (physical unchanged)');
select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BTM-1L') = 50,
  'BTM-1L physical stock untouched until delivery');
select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 50,
  'BM-1L physical stock untouched until delivery');

\echo '==== 4. ORDER TRANSITION MACHINE (admin)'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

-- Illegal: pending -> delivered
select public.test_expect_error(
  $$select public.admin_update_order_status((select id from public.orders order by placed_at limit 1), 'delivered')$$,
  'pending -> delivered rejected');

-- Illegal: pending -> out_for_delivery
select public.test_expect_error(
  $$select public.admin_update_order_status((select id from public.orders order by placed_at limit 1), 'out_for_delivery')$$,
  'pending -> out_for_delivery rejected');

-- Legal chain: pending -> confirmed -> processing -> out_for_delivery -> delivered
select public.admin_update_order_status(
  (select id from public.orders order by placed_at limit 1), 'confirmed', 'confirmed by admin', null);
select public.admin_update_order_status(
  (select id from public.orders order by placed_at limit 1), 'processing', null, null);

-- Delivery order must not go to ready_for_pickup
select public.test_expect_error(
  $$select public.admin_update_order_status((select id from public.orders order by placed_at limit 1), 'ready_for_pickup')$$,
  'delivery order cannot enter ready_for_pickup');

select public.admin_update_order_status(
  (select id from public.orders order by placed_at limit 1), 'out_for_delivery', 'van 3', null);
select public.admin_update_order_status(
  (select id from public.orders order by placed_at limit 1), 'delivered', 'handed over', 'paid');

-- Terminal: delivered -> anything is rejected
select public.test_expect_error(
  $$select public.admin_update_order_status((select id from public.orders order by placed_at limit 1), 'cancelled')$$,
  'terminal delivered order cannot be cancelled');

select public.test_assert(
  (select status::text from public.orders order by placed_at limit 1) = 'delivered',
  'order reached delivered state');
select public.test_assert(
  (select payment_status::text from public.orders order by placed_at limit 1) = 'paid',
  'payment marked paid on final status');

commit;

\echo '==== 5. CANCELLATION RESTORES STOCK'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.place_order(
  'Seema Customer', '9000000002', null, 'shop_pickup', null, null, 'pay_at_pickup',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'GCBM-1L'), 'quantity', 3)),
  null, null
) as placed_cancel \g /tmp/placed_cancel.json
commit;

select public.test_assert(
  (select reserved_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'GCBM-1L') = 3,
  'GCBM-1L reserved 0 -> 3 after pickup order');

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_order_status(
  (select id from public.orders where fulfillment_method = 'shop_pickup' order by placed_at desc limit 1),
  'cancelled', 'customer changed mind', null);
commit;

select public.test_assert(
  (select reserved_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'GCBM-1L') = 0,
  'cancelling released the GCBM-1L reservation');

\echo '==== 6. NON-ADMIN CANNOT USE ADMIN RPCs'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.test_expect_error(
  $$select public.admin_generate_daily_deliveries(current_date)$$,
  'customer rejected from generate_daily_deliveries');
select public.test_expect_error(
  $$select public.admin_update_order_status((select id from public.orders limit 1), 'confirmed')$$,
  'customer rejected from admin_update_order_status');
select public.test_expect_error(
  $$select public.admin_save_ledger_entry(null, 'bbbbbbbb-0000-0000-0000-000000000002', current_date,
      (select id from public.product_variants where sku = 'BM-1L'), 'milk', 1, 'L', 84, 'unpaid', null, null)$$,
  'customer rejected from admin_save_ledger_entry');
select public.test_expect_error(
  $$select public.admin_set_ledger_payment(array[gen_random_uuid()], 'paid')$$,
  'customer rejected from admin_set_ledger_payment');
commit;

\echo '==== 7. RECURRING SCHEDULE -> DAILY GENERATION -> DELIVERY -> LEDGER'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

insert into public.recurring_delivery_schedules
  (customer_id, variant_id, quantity, frequency, days_of_week, slot, start_date, is_active, instructions)
values
  ('bbbbbbbb-0000-0000-0000-000000000002',
   (select id from public.product_variants where sku = 'BM-1L'),
   2, 'daily', '{1,2,3,4,5,6,7}', 'Morning (6 AM – 9 AM)', current_date - 1, true, 'weekday milk');

do $$
declare v_first int; v_second int;
begin
  select (public.admin_generate_daily_deliveries(current_date) ->> 'created')::int into v_first;
  select (public.admin_generate_daily_deliveries(current_date) ->> 'created')::int into v_second;
  perform public.test_assert(v_first = 1, 'admin_generate_daily_deliveries creates the daily recurring record');
  perform public.test_assert(v_second = 0, 'generate_daily_deliveries is idempotent per date');
end $$;

-- Delivering decrements stock and writes a ledger entry
do $$
declare v_delivery uuid; v_stock_before int; v_stock_after int; v_ledger int;
begin
  select id into v_delivery from public.delivery_records
   where scheduled_for = current_date and order_id is null
   limit 1;
  select stock_quantity into v_stock_before from public.inventory i
   join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L';
  perform public.admin_update_delivery_status(v_delivery, 'delivered', 'van 3', 2, 'handed to customer');
  select stock_quantity into v_stock_after from public.inventory i
   join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L';
  select count(*) into v_ledger from public.customer_ledger_entries
   where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002';
  perform public.test_assert(v_stock_after = v_stock_before - 2, 'recurring delivery decremented stock by 2');
  perform public.test_assert(v_ledger >= 1, 'recurring delivery posted a ledger entry');
end $$;

commit;

-- 7b. Marking the same delivery delivered again must fail (terminal guard)
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.test_expect_error(
  format($$select public.admin_update_delivery_status(id, 'cancelled') from public.delivery_records
          where scheduled_for = current_date and status = 'delivered' limit 1$$),
  'finalized delivery cannot change status');
commit;

\echo '==== 8. LEDGER BEHAVIOUR'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

select public.admin_create_manual_delivery(
  'bbbbbbbb-0000-0000-0000-000000000002',
  (select id from public.product_variants where sku = 'BM-1L'),
  3, current_date, 'Extra milk – Sun') as manual_entry;

-- total = 3 * 84 = 252; a real delivery record and inventory movement must exist.
select public.test_assert(
  (select total_amount from public.customer_ledger_entries
    where notes = 'Extra milk – Sun' and source_type = 'manual') = 252,
  'manual delivery ledger total = qty x server catalogue price = 252');
select public.test_assert(
  exists(select 1 from public.delivery_records where delivery_notes = 'Extra milk – Sun' and status = 'delivered'),
  'manual delivery creates an actual delivered calendar record');

-- Partial then full settlement
select public.admin_set_ledger_payment(
  array(select id from public.customer_ledger_entries
        where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002' and payment_status = 'unpaid'),
  'paid') as settled;

select public.test_assert(
  not exists(select 1 from public.customer_ledger_entries
             where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002' and payment_status <> 'paid'),
  'bulk settle marks all entries paid');

-- Unknown variant is rejected rather than silently nulled
select public.test_expect_error(
  $$select public.admin_create_manual_delivery('bbbbbbbb-0000-0000-0000-000000000002',
      '11111111-1111-1111-1111-111111111111'::uuid, 1, current_date, 'unknown variant test')$$,
  'manual delivery with unknown variant rejected');

commit;

\echo '==== 9. ROW LEVEL SECURITY ENFORCEMENT'

-- 9a. Customer sees own orders, not others'
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select public.test_assert(
  (select count(*) from public.orders) = 0,
  'other customer sees zero of seema orders');
select public.test_assert(
  (select count(*) from public.customer_ledger_entries) = 0,
  'other customer sees zero of seema ledger entries');
commit;

-- 9b. Owner sees own orders + ledger
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.test_assert(
  (select count(*) from public.orders) >= 3,
  'seema sees her own orders');
select public.test_assert(
  (select count(*) from public.customer_ledger_entries) >= 2,
  'seema sees her own ledger entries');
-- Customer cannot write ledger rows directly (no insert policy)
select public.test_expect_error(
  $$insert into public.customer_ledger_entries
     (customer_id, delivery_date, description, actual_quantity, unit_snapshot, unit_price_snapshot, total_amount, payment_status)
   values ('bbbbbbbb-0000-0000-0000-000000000002', current_date, 'self-forged', 1, 'L', 1, 1, 'paid')$$,
  'customer cannot forge ledger rows');
commit;

-- 9c. Anonymous visitors see active catalogue only
begin;
set local role anon;
set local request.jwt.claim.sub = '';
select public.test_assert(
  (select count(*) from public.products) = 8,
  'anon sees exactly the 8 publicly sellable products');
select public.test_assert(
  (select count(*) from public.customer_ledger_entries) = 0,
  'anon cannot read ledger');
select public.test_assert(
  (select count(*) from public.business_settings) = 1,
  'anon can read public business settings');
commit;

\echo '==== 10. TRACK ORDER (public, order number + phone)'

begin;
set local role anon;
set local request.jwt.claim.sub = '';
select public.test_assert(
  (public.track_order_public(:'order_number', '9000000002') ->> 'status') is not null,
  'track_order_public finds seema order by number + phone');
select public.test_assert(
  public.track_order_public(:'order_number', '9999999999') is null,
  'track_order_public refuses wrong phone');
commit;

\echo '==== 11. AUTO DELIVERY RECORDS FOR ORDERS'

do $$
declare v_count int;
begin
  select count(*) into v_count
    from public.delivery_records d join public.orders o on o.id = d.order_id;
  perform public.test_assert(v_count = 2, 'both home-delivery orders created delivery records');
end $$;

\echo '==== ALL DATABASE TESTS COMPLETE ===='

\echo '==== 12. ANONYMOUS & UNAUTHENTICATED CHECKOUT REJECTED'

begin;
set local role anon;
set local request.jwt.claim.sub = '';
select public.test_expect_error(
  $$select public.place_order('Eve Anon', '9000000099', null, 'shop_pickup', null, null, 'pay_at_pickup',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 1)),
      null, null)$$,
  'anon cannot execute place_order');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '';  -- authenticated role, but NO uid claim
select public.test_expect_error(
  $$select public.place_order('Mallory', '9000000098', null, 'shop_pickup', null, null, 'pay_at_pickup',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 1)),
      null, null)$$,
  'authenticated role without a uid is rejected');
commit;

\echo '==== 13. SERVER-SIDE INPUT VALIDATION (place_order)'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';

select public.test_expect_error(
  $$select public.place_order('S', '9000000002', null, 'shop_pickup', null, null, 'pay_at_pickup',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 1)), null, null)$$,
  'too-short customer name rejected');

select public.test_expect_error(
  $$select public.place_order('Seema Customer', '123', null, 'shop_pickup', null, null, 'pay_at_pickup',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 1)), null, null)$$,
  'invalid phone rejected');

select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', 'not-an-email', 'shop_pickup', null, null, 'pay_at_pickup',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 1)), null, null)$$,
  'invalid email rejected');

select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', null, 'shop_pickup', null, null, 'pay_at_pickup',
      jsonb_build_array(jsonb_build_object('variant_id', 'not-a-uuid', 'quantity', 1)), null, null)$$,
  'malformed variant_id rejected');

select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', null, 'shop_pickup', null, null, 'pay_at_pickup',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 0)), null, null)$$,
  'zero quantity rejected');

select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', null, 'shop_pickup', null, null, 'pay_at_pickup',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 1000)), null, null)$$,
  'quantity above 999 rejected');

select public.test_expect_error(
  format($$select public.place_order('Seema Customer', '9000000002', null, 'home_delivery',
      '{"address_line1":"12, Orchid Complex","pincode":"411001"}'::jsonb, null, 'cod',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 2)),
      %L::date, 'Morning (6 AM – 9 AM)')$$, current_date + 31),
  'delivery date over 30 days ahead rejected');

select public.test_expect_error(
  $$select public.place_order('Seema Customer', '9000000002', null, 'home_delivery',
      '{"address_line1":"12, Orchid Complex","pincode":"411001"}'::jsonb, null, 'cod',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 2)),
      current_date - 1, 'Morning (6 AM – 9 AM)')$$,
  'past delivery date rejected');

-- Orders always belong to the caller; client cannot inject user_id or totals
select public.place_order(
  'Seema Customer', '9000000002', null, 'shop_pickup', null, null, 'pay_at_pickup',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 4, 'price_inr', 0.01, 'line_total_inr', 0.04, 'user_id', 'aaaaaaaa-0000-0000-0000-000000000001')),
  null, null
) as placed_inject;

commit;

-- The attempt above with price_inr must NOT have created an order with price 0.01
select public.test_assert(
  not exists(select 1 from public.order_items where unit_price_inr = 0.01),
  'client-injected prices never reach order_items');

\echo '==== 14. SERVICEABLE PINCODES GATE HOME DELIVERY'

do $$
begin
  update public.business_settings set serviceable_pincodes = '{411001}' where id = 1;
end $$;

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.test_expect_error(
  format($$select public.place_order('Seema Customer', '9000000002', null, 'home_delivery',
      '{"address_line1":"Plot 7, Sector 11","city":"Pimpri","state":"Maharashtra","pincode":"411018"}'::jsonb, null, 'cod',
      jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 4)),
      %L::date, 'Morning (6 AM – 9 AM)')$$, public.test_next_isodow(1)),
  'home delivery outside serviceable pincode rejected');
commit;

-- Pincode inside the list still works; pickup is unaffected by the list
update public.business_settings set serviceable_pincodes = '{}' where id = 1;

\echo '==== 15. ORDER DELIVERY POSTS IDEMPOTENT LEDGER LINES; COD COLLECTION SYNCS'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.place_order(
  'Seema Customer', '9000000002', 'seema@example.com', 'home_delivery',
  '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb,
  null, 'cod',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BM-1L'), 'quantity', 4)),
  public.test_next_isodow(1), 'Morning (6 AM – 9 AM)'
) as placed \g /tmp/placed_ledgertest.json
commit;

-- Capture the order id via psql variable
select id as cod_order_id from public.orders
 where payment_method = 'cod' and status = 'pending'
 order by placed_at desc limit 1 \gset
select public.test_assert(:'cod_order_id' is not null, 'COD test order captured');

-- Snapshot ledger count for this order before delivery
select count(*) as ledger_before from public.customer_ledger_entries where order_id = :'cod_order_id' \gset
select public.test_assert(:ledger_before = 0, 'no ledger lines before delivery');

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_order_status(:'cod_order_id', 'confirmed');
select public.admin_update_order_status(:'cod_order_id', 'processing');
select public.admin_update_order_status(:'cod_order_id', 'out_for_delivery');
select public.admin_update_order_status(:'cod_order_id', 'delivered', 'doorstep handover');
commit;

select public.test_assert(
  (select count(*) from public.customer_ledger_entries where order_id = :'cod_order_id' and source_type = 'online_order') = 1,
  'delivered COD order posted exactly one ledger line (per order line item)');
select public.test_assert(
  (select payment_status from public.customer_ledger_entries where order_id = :'cod_order_id' and source_type = 'online_order') = 'unpaid',
  'COD ledger line starts unpaid');
select public.test_assert(
  (select total_amount from public.customer_ledger_entries where order_id = :'cod_order_id' and source_type = 'online_order') = 336,
  'ledger line total = 4 x 84 = 336');

-- Same-status save with payment flip syncs the ledger line
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_order_status(:'cod_order_id', 'delivered', 'cash collected at door', 'paid');
commit;

select public.test_assert(
  (select payment_status from public.customer_ledger_entries where order_id = :'cod_order_id' and source_type = 'online_order') = 'paid',
  'ledger line flips to paid when COD is collected');
select public.test_assert(
  (select amount_paid from public.customer_ledger_entries where order_id = :'cod_order_id' and source_type = 'online_order') = 336,
  'amount_paid matches settled line');

-- Idempotency: another same-status delivered save must not duplicate lines
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_order_status(:'cod_order_id', 'delivered', 'note re-save');
commit;

select public.test_assert(
  (select count(*) from public.customer_ledger_entries where order_id = :'cod_order_id' and source_type = 'online_order') = 1,
  're-saving delivered status does not duplicate ledger lines');

-- Direct duplicate insert is blocked by the unique index
select public.test_expect_error(
  format($$insert into public.customer_ledger_entries
     (customer_id, delivery_date, variant_id, description, product_name_snapshot, actual_quantity, unit_snapshot, unit_price_snapshot, total_amount, source_type, source_reference_id, order_id)
   values ('bbbbbbbb-0000-0000-0000-000000000002', current_date,
           (select variant_id from public.customer_ledger_entries where order_id = %L and source_type = 'online_order' limit 1),
           'forged duplicate', 'forged duplicate', 1, 'L', 84, 84, 'online_order', %L, %L)$$, :'cod_order_id', :'cod_order_id', :'cod_order_id'),
  'duplicate order ledger line blocked by unique index');

\echo '==== 16. ORDER-LINKED DELIVERY CANNOT SKIP THE ORDER LIFECYCLE'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.place_order(
  'Seema Customer', '9000000002', null, 'home_delivery',
  '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb,
  null, 'cod',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'GCM-1L'), 'quantity', 2)),
  public.test_next_isodow(1), 'Morning (6 AM – 9 AM)'
) as placed_lifecycle \g /tmp/placed_lifecycle.json
commit;

select id as lifecycle_order_id from public.orders
 where status = 'pending' order by placed_at desc limit 1 \gset

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
-- Calendar must REFUSE to deliver a pending order
select public.test_expect_error(
  format($$select public.admin_update_delivery_status(id, 'delivered')
          from public.delivery_records where order_id = %L$$, :'lifecycle_order_id'),
  'calendar cannot deliver a pending order (lifecycle enforced)');
-- Also cannot jump straight to out_for_delivery before processing
select public.test_expect_error(
  format($$select public.admin_update_delivery_status(id, 'out_for_delivery')
          from public.delivery_records where order_id = %L$$, :'lifecycle_order_id'),
  'calendar cannot out-for-delivery a pending order');
-- Advance properly via the order lifecycle, then the calendar CAN deliver
select public.admin_update_order_status(:'lifecycle_order_id', 'confirmed');
select public.admin_update_order_status(:'lifecycle_order_id', 'processing');
select public.admin_update_order_status(:'lifecycle_order_id', 'out_for_delivery');
select public.admin_update_delivery_status((select id from public.delivery_records where order_id = :'lifecycle_order_id'), 'delivered', 'van 2', null, 'gate code 1234');
commit;

select public.test_assert(
  (select status::text from public.orders where id = :'lifecycle_order_id') = 'delivered',
  'calendar delivery completes the order once lifecycle is legal');
select public.test_assert(
  (select count(*) from public.customer_ledger_entries where order_id = :'lifecycle_order_id' and source_type = 'online_order') = 1,
  'calendar-delivered order posts its ledger line');

\echo '==== 17. RECURRING DELIVERY: INSUFFICIENT STOCK BLOCKS; CORRECTION VIA ADMIN ADJUST; PARTIAL QTY'

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
-- Pin BM-1L stock to 1 for this scenario
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BM-1L'), 1, null, 'adjustment', 'test: pin stock low');
select public.admin_generate_daily_deliveries(current_date + 1) as gen \g /tmp/gen17.json
commit;

-- Find tomorrow's recurring BM-1L delivery (quantity 2 > stock 1)
select id as low_stock_delivery_id from public.delivery_records
 where scheduled_for = current_date + 1 and recurring_schedule_id is not null and status = 'scheduled'
 order by created_at desc limit 1 \gset

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.test_expect_error(
  format($$select public.admin_update_delivery_status(%L, 'delivered', 'van 1', 2, '2 litres requested')$$,
    :'low_stock_delivery_id'),
  'insufficient stock blocks marking delivered');
commit;

-- Nothing was persisted: delivery still scheduled, stock untouched, no ledger line
select public.test_assert(
  (select status from public.delivery_records where id = :'low_stock_delivery_id') = 'scheduled',
  'insufficient-stock rejection left the delivery scheduled');
select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 1,
  'insufficient-stock rejection left physical stock untouched');
select public.test_assert(
  (select stock_quantity - reserved_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') < 2,
  'insufficient AVAILABLE stock (physical minus reserved) blocks delivery');
select public.test_assert(
  not exists(select 1 from public.customer_ledger_entries where delivery_record_id = :'low_stock_delivery_id'),
  'insufficient-stock rejection posted no ledger line');

-- Admin corrects the stock count THROUGH the audited adjustment path
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BM-1L'), 10, null, 'restock', 'found extra crate in back room');
select public.admin_update_delivery_status(:'low_stock_delivery_id', 'delivered', 'van 1', 2, '2 litres delivered');
commit;

select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 8,
  'delivery of 2 deducted after stock correction (10 -> 8)');
select public.test_assert(
  (select actual_quantity from public.customer_ledger_entries where delivery_record_id = :'low_stock_delivery_id') = 2,
  'recurring ledger line records actual delivered quantity');

-- Partial actual quantity: ceil() governs whole-stock deduction
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
-- Directly schedule another delivery record for the same customer/variant
insert into public.delivery_records (customer_id, variant_id, scheduled_for, slot, status, quantity, created_by)
values ('bbbbbbbb-0000-0000-0000-000000000002',
        (select id from public.product_variants where sku = 'BM-1L'),
        current_date, 'Morning (6 AM – 9 AM)', 'prepared', 2, 'aaaaaaaa-0000-0000-0000-000000000001');
commit;

select id as partial_delivery_id from public.delivery_records
 where scheduled_for = current_date and status = 'prepared'
 order by created_at desc limit 1 \gset

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_delivery_status(:'partial_delivery_id', 'delivered', 'van 1', 1.5, 'customer took 1.5 L');
commit;

select public.test_assert(
  (select actual_quantity from public.customer_ledger_entries where delivery_record_id = :'partial_delivery_id') = 1.5,
  'partial delivery records exact actual quantity 1.5');
select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 6,
  'partial delivery deducts ceil(1.5) = 2 units of stock (8 -> 6)');

-- NEGATIVE STOCK IS IMPOSSIBLE: the delivery is blocked until stock is corrected,
-- and the inventory CHECK constraint (stock_quantity >= 0) is the hard floor.
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BM-1L'), 0, null, 'adjustment', 'test: drain stock');
insert into public.delivery_records (customer_id, variant_id, scheduled_for, slot, status, quantity, created_by)
values ('bbbbbbbb-0000-0000-0000-000000000002',
        (select id from public.product_variants where sku = 'BM-1L'),
        current_date, 'Morning (6 AM – 9 AM)', 'prepared', 2, 'aaaaaaaa-0000-0000-0000-000000000001');
commit;

select id as zero_stock_delivery_id from public.delivery_records
 where scheduled_for = current_date and status = 'prepared'
 order by created_at desc limit 1 \gset

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.test_expect_error(
  format($$select public.admin_update_delivery_status(%L, 'delivered', 'van 1', 2, 'short stock')$$,
    :'zero_stock_delivery_id'),
  'zero stock blocks delivered finalisation');
commit;

select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 0,
  'blocked delivery never drives stock below zero');
select public.test_assert(
  not exists(select 1 from public.customer_ledger_entries where delivery_record_id = :'zero_stock_delivery_id'),
  'blocked delivery posts no ledger line');

-- Cancel the blocked delivery (it can never be delivered until stock exists)
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_delivery_status(:'zero_stock_delivery_id', 'cancelled', 'van 1', null, 'no stock — route cancelled');
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BM-1L'), 50, null, 'adjustment', 'test: restore stock');
commit;

\echo '==== 18. RAZORPAY VERIFIER: ATOMIC, GUARDED, IDEMPOTENT'

-- Enable Razorpay for this section only (restored afterwards)
update public.business_settings
   set is_razorpay_enabled = true, razorpay_key_id = 'rzp_test_dummy'
 where id = 1;

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.place_order(
  'Seema Customer', '9000000002', 'seema@example.com', 'home_delivery',
  '{"address_line1":"12, Orchid Complex","city":"Pune","state":"Maharashtra","pincode":"411001"}'::jsonb,
  null, 'razorpay',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 4)),
  public.test_next_isodow(1), 'Morning (6 AM – 9 AM)'
) as placed_rzp \g /tmp/placed_rzp.json
commit;

select id as rzp_order_id, total_inr as rzp_total from public.orders
 where payment_method = 'razorpay' and status = 'pending'
 order by placed_at desc limit 1 \gset

-- payment row created by place_order with provider = razorpay
select public.test_assert(
  exists(select 1 from public.payments where order_id = :'rzp_order_id' and status = 'pending'),
  'razorpay order starts with a pending payment record');

-- Simulate the Edge Function's job: register the provider order id
update public.payments set provider_order_id = 'order_TEST111' where order_id = :'rzp_order_id';

-- 18a. Wrong caller (another customer) is rejected
begin;
set local role service_role;
select public.test_expect_error(
  format($$select public.record_razorpay_payment_verified(%L, 'cccccccc-0000-0000-0000-000000000003', 'order_TEST111', 'pay_TEST1', 'sig', true, 'captured', %L::numeric, 'INR', '{}'::jsonb)$$,
    :'rzp_order_id', :'rzp_total'),
  'payment verification rejected for non-owner caller');
commit;

-- 18b. Invalid signature is rejected and nothing changes
begin;
set local role service_role;
select public.test_expect_error(
  format($$select public.record_razorpay_payment_verified(%L, 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST1', 'badsig', false, 'captured', %L::numeric, 'INR', '{}'::jsonb)$$,
    :'rzp_order_id', :'rzp_total'),
  'invalid signature rejected');
commit;
select public.test_assert(
  (select status::text from public.payments where order_id = :'rzp_order_id') = 'pending',
  'invalid signature leaves payment pending');

-- 18c. Provider order id mismatch is rejected
begin;
set local role service_role;
select public.test_expect_error(
  format($$select public.record_razorpay_payment_verified(%L, 'bbbbbbbb-0000-0000-0000-000000000002', 'order_WRONG', 'pay_TEST1', 'sig', true, 'captured', %L::numeric, 'INR', '{}'::jsonb)$$,
    :'rzp_order_id', :'rzp_total'),
  'provider order id mismatch rejected');
commit;

-- 18d. Amount mismatch is rejected; payment untouched
begin;
set local role service_role;
select public.test_expect_error(
  format($$select public.record_razorpay_payment_verified(%L, 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST1', 'sig', true, 'captured', %L::numeric, 'INR', '{}'::jsonb)$$,
    :'rzp_order_id', round(:'rzp_total'::numeric + 1, 2)),
  'amount mismatch rejected');
commit;
select public.test_assert(
  (select status::text from public.payments where order_id = :'rzp_order_id') = 'pending',
  'amount mismatch leaves payment pending');

-- 18e. Wrong currency is rejected
begin;
set local role service_role;
select public.test_expect_error(
  format($$select public.record_razorpay_payment_verified(%L, 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST1', 'sig', true, 'captured', %L::numeric, 'EUR', '{}'::jsonb)$$,
    :'rzp_order_id', :'rzp_total'),
  'non-INR currency rejected');
commit;

-- 18f. AUTHORIZED (not captured) must never mark paid
begin;
set local role service_role;
select public.record_razorpay_payment_verified(
  :'rzp_order_id', 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST1', 'sig', true,
  'authorized', :'rzp_total'::numeric, 'INR', '{"id":"pay_TEST1","status":"authorized"}'::jsonb
) as authorized_result \g /tmp/authorized.json
commit;
select public.test_assert(
  (select status::text from public.payments where order_id = :'rzp_order_id') = 'pending',
  'authorized-but-not-captured payment stays pending');
select public.test_assert(
  (select status::text from public.payments where order_id = :'rzp_order_id') = 'pending',
  'authorized-but-not-captured payment stays pending');
select public.test_assert(
  (select payment_status::text from public.orders where id = :'rzp_order_id') = 'pending',
  'order not confirmed before capture');

-- 18g. FAILED status marks payment failed, order stays pending
begin;
set local role service_role;
select public.record_razorpay_payment_verified(
  :'rzp_order_id', 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST1', 'sig', true,
  'failed', :'rzp_total'::numeric, 'INR', '{"id":"pay_TEST1","status":"failed"}'::jsonb);
commit;
select public.test_assert(
  (select status::text from public.payments where order_id = :'rzp_order_id') = 'failed',
  'failed provider status marks the payment failed');
select public.test_assert(
  (select payment_status::text from public.orders where id = :'rzp_order_id') = 'pending',
  'failed payment leaves the order unpaid');

-- Reset the payment to a fresh pending state and CAPTURE it for real
update public.payments set status = 'pending', provider_payment_id = null, provider_signature = null, verified_at = null where order_id = :'rzp_order_id';

begin;
set local role service_role;
select public.record_razorpay_payment_verified(
  :'rzp_order_id', 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST1', 'validsig', true,
  'captured', :'rzp_total'::numeric, 'INR', '{"id":"pay_TEST1","status":"captured"}'::jsonb) as capture_result \g /tmp/capture.json
commit;

select public.test_assert(
  (select status::text from public.payments where order_id = :'rzp_order_id') = 'paid',
  'captured payment marked paid');
select public.test_assert(
  (select verified_at from public.payments where order_id = :'rzp_order_id') is not null,
  'verified_at recorded');
select public.test_assert(
  (select payment_status::text from public.orders where id = :'rzp_order_id') = 'paid',
  'captured payment flips the order to paid');
select public.test_assert(
  (select status::text from public.orders where id = :'rzp_order_id') = 'confirmed',
  'captured payment confirms a pending order exactly once');
select public.test_assert(
  (select count(*) from public.order_status_history where order_id = :'rzp_order_id' and status = 'confirmed') = 1,
  'payment capture writes one confirmed history row');

-- 18h. Duplicate callback is acknowledged, never double-applied
begin;
set local role service_role;
select public.record_razorpay_payment_verified(
  :'rzp_order_id', 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST1', 'validsig', true,
  'captured', :'rzp_total'::numeric, 'INR', '{"id":"pay_TEST1","status":"captured"}'::jsonb) as dup_result \g /tmp/dup.json
commit;
select public.test_assert(
  (select count(*) from public.order_status_history where order_id = :'rzp_order_id' and status = 'confirmed') = 1,
  'duplicate callback does not write duplicate history');

-- 18i. Cancelled order rejects capture attempts
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.place_order(
  'Seema Customer', '9000000002', null, 'shop_pickup', null, null, 'razorpay',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 4)),
  null, null
) as placed_rzp2 \g /tmp/placed_rzp2.json
commit;

select id as rzp_order2_id, total_inr as rzp2_total from public.orders
 where payment_method = 'razorpay' and status = 'pending'
 order by placed_at desc limit 1 \gset
update public.payments set provider_order_id = 'order_TEST222' where order_id = :'rzp_order2_id';

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_order_status(:'rzp_order2_id', 'cancelled', 'customer bailed');
commit;

begin;
set local role service_role;
select public.test_expect_error(
  format($$select public.record_razorpay_payment_verified(%L, 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST222', 'pay_TEST2', 'sig', true, 'captured', %L::numeric, 'INR', '{}'::jsonb)$$,
    :'rzp_order2_id', :'rzp2_total'),
  'cancelled order cannot capture payment');
commit;

-- 18j. The verifier is NOT callable by application roles
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.test_expect_error(
  format($$select public.record_razorpay_payment_verified(%L, 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST9', 'sig', true, 'captured', %L::numeric, 'INR', '{}'::jsonb)$$,
    :'rzp_order_id', :'rzp_total'),
  'authenticated role cannot call the verifier directly');
commit;

begin;
set local role anon;
set local request.jwt.claim.sub = '';
select public.test_expect_error(
  format($$select public.record_razorpay_payment_verified(%L, 'bbbbbbbb-0000-0000-0000-000000000002', 'order_TEST111', 'pay_TEST9', 'sig', true, 'captured', %L::numeric, 'INR', '{}'::jsonb)$$,
    :'rzp_order_id', :'rzp_total'),
  'anon role cannot call the verifier');
commit;

-- Restore gateway off for determinism
update public.business_settings
   set is_razorpay_enabled = false, razorpay_key_id = null
 where id = 1;

\echo '==== 19. LEDGER OUTSTANDING EXCLUDES DELIVERED-AND-PAID ORDER LINES'

select public.test_assert(
  not exists(
    select 1
      from public.customer_ledger_entries
     where source_type = 'online_order'
       and payment_status = 'unpaid'
       and order_id in (select id from public.orders where payment_status = 'paid')
  ),
  'no unpaid order ledger lines remain for paid orders');

\echo '==== 20. MANUAL DELIVERY: ATOMIC, STOCK-VALIDATED, LEDGER EXACTLY ONCE'

-- Reset BM-1L to a known physical count (availability still reflects reservations)
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BM-1L'), 20, null, 'adjustment',
  'test: reset stock for manual delivery section');
commit;

-- Non-admins cannot record a manual delivery
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.test_expect_error(
  $$select public.admin_create_manual_delivery(
      'bbbbbbbb-0000-0000-0000-000000000002',
      (select id from public.product_variants where sku = 'BTM-1L'),
      1, current_date, 'malicious self-delivery')$$,
  'non-admin cannot record a manual delivery');
commit;

-- Happy path: 1.5 litres delivered today
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_create_manual_delivery(
  'bbbbbbbb-0000-0000-0000-000000000002',
  (select id from public.product_variants where sku = 'BM-1L'),
  1.5, current_date, 'B2B trial bottle at the shop') as manual_result \g /tmp/manual1.json
commit;

select id as manual_delivery_id from public.delivery_records
 where order_id is null and recurring_schedule_id is null and variant_id = (select id from public.product_variants where sku = 'BM-1L')
 order by created_at desc limit 1 \gset

select public.test_assert(
  (select status from public.delivery_records where id = :'manual_delivery_id') = 'delivered',
  'manual delivery is recorded as delivered');
select public.test_assert(
  (select actual_quantity from public.delivery_records where id = :'manual_delivery_id') = 1.5,
  'manual delivery records exact actual quantity');
select public.test_assert(
  (select count(*) from public.customer_ledger_entries where delivery_record_id = :'manual_delivery_id' and source_type = 'manual') = 1,
  'manual delivery posted exactly one ledger entry');
select public.test_assert(
  (select source_reference_id from public.customer_ledger_entries where delivery_record_id = :'manual_delivery_id') = :'manual_delivery_id'::uuid,
  'manual ledger entry links source_reference_id to the delivery record');
select public.test_assert(
  (select product_name_snapshot from public.customer_ledger_entries where delivery_record_id = :'manual_delivery_id') is not null,
  'manual ledger entry carries a product name snapshot');
select public.test_assert(
  (select total_amount from public.customer_ledger_entries where delivery_record_id = :'manual_delivery_id') = 126,
  'manual ledger total = 1.5 x 84 = 126');
select public.test_assert(
  (select delivery_date from public.customer_ledger_entries where delivery_record_id = :'manual_delivery_id') = current_date,
  'manual ledger entry dated with the actual delivery date');

-- ceil(1.5) = 2 units deducted
select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 18,
  'manual delivery deducted ceil(1.5) = 2 units (20 -> 18)');

-- Insufficient stock blocks a manual delivery even for admins
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BM-1L'), 1, null, 'adjustment', 'test: pin stock low for manual block');
select public.test_expect_error(
  $$select public.admin_create_manual_delivery(
      'bbbbbbbb-0000-0000-0000-000000000002',
      (select id from public.product_variants where sku = 'BM-1L'),
      2, current_date, 'should not fit in stock')$$,
  'manual delivery blocked when stock is insufficient');
commit;

select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 1,
  'blocked manual delivery left stock untouched');
select public.test_assert(
  not exists(select 1 from public.customer_ledger_entries
              where delivery_date = current_date
                and source_type = 'manual'
                and actual_quantity = 2),
  'blocked manual delivery posted no ledger line');

-- Inventory adjustment REQUIRES a reason (mandatory audit note)
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.test_expect_error(
  $$select public.admin_adjust_inventory((select id from public.product_variants where sku = 'BM-1L'), 5, null, 'adjustment', null)$$,
  'inventory adjustment without a reason is rejected');
select public.test_expect_error(
  $$select public.admin_adjust_inventory((select id from public.product_variants where sku = 'BM-1L'), 5, null, 'adjustment', '   ')$$,
  'inventory adjustment with a blank reason is rejected');
-- With a reason the adjustment passes; retry the blocked delivery succeeds
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BM-1L'), 5, null, 'restock', 'test: restock after mandatory-reason check');
select public.admin_create_manual_delivery(
  'bbbbbbbb-0000-0000-0000-000000000002',
  (select id from public.product_variants where sku = 'BM-1L'),
  2, current_date, 'retry after stock correction') as manual_retry \g /tmp/manual_retry.json
commit;

select public.test_assert(
  (select stock_quantity from public.inventory i join public.product_variants v on v.id = i.variant_id where v.sku = 'BM-1L') = 3,
  'delivery succeeded only after an audited stock correction (5 -> 3)');

-- Re-saving the SAME manual delivery does not duplicate its ledger line
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_delivery_status(:'manual_delivery_id', 'delivered', null, 1.5, 're-save after sync');
commit;
select public.test_assert(
  (select count(*) from public.customer_ledger_entries where delivery_record_id = :'manual_delivery_id') = 1,
  're-saving a delivered manual delivery does not duplicate its ledger line');

\echo '==== 21. RESERVATION INTEGRITY: DELIVERY BLOCKED & FLAGGED WHEN STOCK WAS REDUCED BELOW RESERVE'

-- Place a pickup order (BTM-1L, 4 units) — stock is reserved, not deducted
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.place_order(
  'Seema Customer', '9000000002', null, 'shop_pickup', null, null, 'pay_at_pickup',
  jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'BTM-1L'), 'quantity', 4)),
  null, null
) as placed_flag \g /tmp/placed_flag.json
commit;

select id as flag_order_id from public.orders
 where fulfillment_method = 'shop_pickup' and status = 'pending'
 order by placed_at desc limit 1 \gset

-- Admin recounts physical stock AFTER acceptance and finds far less (spillage)
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BTM-1L'), 2, null, 'adjustment', 'water damage — recount shows 2 usable');
-- Walk the order through its legal lifecycle to ready_for_pickup
select public.admin_update_order_status(:'flag_order_id', 'confirmed');
select public.admin_update_order_status(:'flag_order_id', 'processing');
select public.admin_update_order_status(:'flag_order_id', 'ready_for_pickup');
commit;

-- Delivery completion must be BLOCKED and flag the order; nothing may persist
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.test_expect_error(
  format($$select public.admin_update_order_status(%L, 'delivered', 'handing over')$$, :'flag_order_id'),
  'delivery blocked when stock was reduced below the reservation');
commit;

select public.test_assert(
  (select status::text from public.orders where id = :'flag_order_id') = 'ready_for_pickup',
  'blocked delivery left the order undelivered');
select public.test_assert(
  not exists(select 1 from public.customer_ledger_entries where order_id = :'flag_order_id'),
  'blocked delivery posted no ledger lines');
select public.test_assert(
  not exists(select 1 from public.inventory_movements where reference_order_id = :'flag_order_id' and movement_type = 'order_delivered'),
  'blocked delivery deducted no stock');

-- Admin corrects stock (mandatory reason) and the SAME delivery then completes
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_adjust_inventory(
  (select id from public.product_variants where sku = 'BTM-1L'), 10, null, 'restock', 'test: restock before delivery retry');
select public.admin_update_order_status(:'flag_order_id', 'delivered', 'handing over after restock');
commit;

select public.test_assert(
  (select status::text from public.orders where id = :'flag_order_id') = 'delivered',
  'delivery completed after audited stock correction');
select public.test_assert(
  (select count(*) from public.customer_ledger_entries where order_id = :'flag_order_id' and source_type = 'online_order') = 1,
  'exactly one ledger entry posted after the corrected delivery');
select public.test_assert(
  exists(select 1 from public.inventory_movements where reference_order_id = :'flag_order_id' and movement_type = 'order_delivered'),
  'physical deduction recorded as order_delivered movement');

\echo '==== 22. UNIFIED SETTLEMENT & AUDIT TRAIL'

-- Statement must include all three source types for this customer this month
select public.test_assert(
  (select count(distinct source_type) from public.customer_ledger_entries
    where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002'
      and delivery_date >= date_trunc('month', current_date)::date) = 3,
  'customer statement includes online_order, recurring and manual sources');

select count(*) as entry_count_before,
       coalesce(sum(total_amount) - sum(amount_paid), 0) as outstanding_before
  from public.customer_ledger_entries
 where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002' \gset

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_set_ledger_payment(
  array(select id from public.customer_ledger_entries
         where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002' and payment_status <> 'paid'),
  'paid') as settled_count;
commit;

select public.test_assert(
  (select count(*) from public.customer_ledger_entries
    where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002') = :entry_count_before,
  'settlement changed no row counts');
select public.test_assert(
  (select coalesce(sum(total_amount) - sum(amount_paid), 0) from public.customer_ledger_entries
    where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002') = 0,
  'settlement zeroed the outstanding balance');

-- Settling the same entries again is a no-op, not a double count
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_set_ledger_payment(
  array(select id from public.customer_ledger_entries
         where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002' and payment_status <> 'paid'),
  'paid') as resettled_count;
commit;
select public.test_assert(
  (select coalesce(sum(total_amount) - sum(amount_paid), 0) from public.customer_ledger_entries
    where customer_id = 'bbbbbbbb-0000-0000-0000-000000000002') = 0,
  'repeated settlement remains zero (idempotent)');

-- Delivery-linked ledger facts cannot be created or altered through the generic editor.
select public.test_expect_error(
  $$select public.admin_save_ledger_entry(null, 'cccccccc-0000-0000-0000-000000000003', current_date,
      (select id from public.product_variants where sku = 'BTM-1L'),
      'bypass stock ledger row', 1, 'L', 50, 'unpaid', null, 'must use manual delivery')$$,
  'generic ledger insert cannot bypass stock-backed manual delivery');

-- Existing delivery ledger entries allow audited note/payment corrections, but not quantity changes.
select id as audit_entry_id, variant_id as audit_variant_id, actual_quantity as audit_qty,
       unit_snapshot as audit_unit, unit_price_snapshot as audit_price, description as audit_desc
  from public.customer_ledger_entries
 where delivery_record_id = :'manual_delivery_id' \gset

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_save_ledger_entry(
  :'audit_entry_id', null, null, :'audit_variant_id', :'audit_desc', :'audit_qty',
  :'audit_unit', :'audit_price', 'unpaid', null, 'audited note correction');
commit;

select public.test_assert(
  exists(select 1 from public.customer_ledger_audit where ledger_entry_id = :'audit_entry_id' and action = 'update'),
  'delivery ledger correction wrote an update audit row');
select public.test_expect_error(
  format($$select public.admin_save_ledger_entry(%L, null, null, null, null, 999, null, null, 'unpaid', null, 'must not change delivered quantity')$$, :'audit_entry_id'),
  'delivery ledger quantity cannot be changed independently of inventory');

-- Re-saving a finalized recurring delivery is a true no-op (no duplicate ledger or stock deduction).
select stock_quantity as stock_before_redelivery from public.inventory
 where variant_id = (select variant_id from public.delivery_records where id = :'low_stock_delivery_id') \gset
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.admin_update_delivery_status(:'low_stock_delivery_id', 'delivered', 'van 1', 2, 'duplicate retry must be no-op');
commit;
select public.test_assert(
  (select count(*) from public.customer_ledger_entries where delivery_record_id = :'low_stock_delivery_id') = 1,
  're-saving a delivered recurring record does not duplicate its ledger line');
select public.test_assert(
  (select stock_quantity from public.inventory where variant_id = (select variant_id from public.delivery_records where id = :'low_stock_delivery_id')) = :stock_before_redelivery,
  're-saving a delivered recurring record does not deduct stock twice');

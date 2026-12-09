-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — MIGRATION 04:
--   DELIVERY CALENDAR, RECURRING ROUTES, CUSTOMER LEDGER & ADMIN HARDENING
-- ============================================================================
-- Adds:
--   1. business_settings: minimum order amount, tax percent, operating days,
--      delivery slots
--   2. orders: preferred_delivery_date, delivery_slot, tax_inr
--   3. user_roles (server-side role assignment; customer signups can never
--      self-assign admin) + hardened is_admin()
--   4. recurring_delivery_schedules, delivery_records
--   5. customer_ledger_entries + customer_ledger_audit (full audit trail)
--   6. Transactional RPCs: generate daily deliveries, advance delivery status,
--      save/delete ledger entries, mark ledger payments
--
-- NOTE: place_order() and admin_update_order_status() are re-created in
-- migration 05, which makes the database the enforcement authority for
-- minimum order, tax, operating-day/slot validation and the order state
-- machine.
-- ============================================================================

alter type public.inventory_movement_type add value if not exists 'recurring_delivery';

-- ----------------------------------------------------------------------------
-- 1. Settings & Orders Columns
-- ----------------------------------------------------------------------------
alter table public.business_settings
  add column if not exists minimum_order_amount_inr numeric(10, 2) not null default 0
    check (minimum_order_amount_inr >= 0);

alter table public.business_settings
  add column if not exists tax_percent numeric(5, 2) not null default 0
    check (tax_percent >= 0 and tax_percent <= 100);

alter table public.business_settings
  add column if not exists operating_days_of_week integer[] not null default '{1,2,3,4,5,6,7}';

alter table public.business_settings
  add column if not exists delivery_slots text[] not null default '{Morning (6 AM – 9 AM),Evening (5 PM – 8 PM)}';

alter table public.orders add column if not exists preferred_delivery_date date;
alter table public.orders add column if not exists delivery_slot text;
alter table public.orders add column if not exists tax_inr numeric(12, 2) not null default 0;

create index if not exists idx_orders_preferred_delivery_date on public.orders(preferred_delivery_date);

-- ----------------------------------------------------------------------------
-- 2. user_roles — Server-Side Role Assignment (never publicly writable)
-- ----------------------------------------------------------------------------
create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null default 'customer',
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_roles_role on public.user_roles(role);

drop trigger if exists trg_user_roles_updated_at on public.user_roles;
create trigger trg_user_roles_updated_at
before update on public.user_roles
for each row execute function public.set_updated_at();

-- Keep user_roles in sync with profiles.role for any trusted server-side SQL
insert into public.user_roles (user_id, role, assigned_by)
select id, role, null from public.profiles
on conflict (user_id) do update set role = excluded.role;

create or replace function public.sync_profile_role_to_user_roles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_roles (user_id, role, assigned_by)
  values (new.id, new.role, auth.uid())
  on conflict (user_id) do update set role = excluded.role;
  return new;
end;
$$;

drop trigger if exists trg_sync_profile_role on public.profiles;
create trigger trg_sync_profile_role
after insert or update of role on public.profiles
for each row execute function public.sync_profile_role_to_user_roles();

-- Admin check now reads the server-assigned user_roles table (with profile active check)
create or replace function public.is_admin()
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
     where ur.user_id = auth.uid()
       and ur.role = 'admin'
       and p.is_active = true
  );
$$;

alter table public.user_roles enable row level security;

create policy "Users view own role; admins view all"
  on public.user_roles for select
  using (auth.uid() = user_id or public.is_admin());

-- NOTE: No insert/update/delete policies for anon/authenticated roles.
-- Role assignment happens only via postgres/service_role (see supabase/bootstrap_admin.sql)
-- or via trusted SECURITY DEFINER functions. Public signups can never self-assign admin.

-- ----------------------------------------------------------------------------
-- 3. Recurring Delivery Schedules (e.g. 1 L Buffalo Milk every morning)
-- ----------------------------------------------------------------------------
create table if not exists public.recurring_delivery_schedules (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  quantity numeric(10, 3) not null check (quantity > 0),
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly')),
  -- ISO day numbers 1 (Monday) .. 7 (Sunday) for weekly schedules
  days_of_week integer[] check (
    days_of_week is null
    or (cardinality(days_of_week) > 0 and days_of_week <@ '{1,2,3,4,5,6,7}'::integer[])
  ),
  slot text,
  address_id uuid references public.addresses(id) on delete set null,
  instructions text,
  start_date date not null default current_date,
  end_date date,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check (frequency = 'daily' or days_of_week is not null)
);

create index if not exists idx_recurring_customer on public.recurring_delivery_schedules(customer_id);
create index if not exists idx_recurring_active on public.recurring_delivery_schedules(is_active, start_date, end_date);
create index if not exists idx_recurring_variant on public.recurring_delivery_schedules(variant_id);

drop trigger if exists trg_recurring_updated_at on public.recurring_delivery_schedules;
create trigger trg_recurring_updated_at
before update on public.recurring_delivery_schedules
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Delivery Records (scheduled vs ACTUAL delivery — kept strictly separate)
-- ----------------------------------------------------------------------------
create table if not exists public.delivery_records (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  recurring_schedule_id uuid references public.recurring_delivery_schedules(id) on delete set null,
  customer_id uuid references public.profiles(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete set null,
  scheduled_for date not null,
  slot text,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'prepared', 'out_for_delivery', 'delivered', 'failed', 'cancelled', 'skipped')),
  quantity numeric(10, 3) check (quantity is null or quantity > 0),
  actual_quantity numeric(10, 3) check (actual_quantity is null or actual_quantity >= 0),
  driver_name text,
  delivery_notes text,
  prepared_at timestamptz,
  out_for_delivery_at timestamptz,
  delivered_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (order_id is not null or customer_id is not null)
);

-- One fulfilment record per order; one record per schedule per date
create unique index if not exists ux_delivery_records_order on public.delivery_records(order_id) where order_id is not null;
create unique index if not exists ux_delivery_records_schedule_date
  on public.delivery_records(recurring_schedule_id, scheduled_for)
  where recurring_schedule_id is not null;
create index if not exists idx_delivery_records_date on public.delivery_records(scheduled_for, status);
create index if not exists idx_delivery_records_customer on public.delivery_records(customer_id, scheduled_for desc);

drop trigger if exists trg_delivery_records_updated_at on public.delivery_records;
create trigger trg_delivery_records_updated_at
before update on public.delivery_records
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Customer Ledger Entries & Full Audit Trail
-- ----------------------------------------------------------------------------
create table if not exists public.customer_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  entry_date date not null default current_date,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  description text not null,
  quantity numeric(12, 3) not null default 1 check (quantity >= 0),
  unit text,
  price_per_unit numeric(12, 2) check (price_per_unit is null or price_per_unit >= 0),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid')),
  amount_paid numeric(12, 2) not null default 0 check (amount_paid >= 0),
  source text not null default 'manual' check (source in ('manual', 'order', 'recurring')),
  order_id uuid references public.orders(id) on delete set null,
  delivery_record_id uuid references public.delivery_records(id) on delete set null,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ledger_customer_date on public.customer_ledger_entries(customer_id, entry_date desc);
create index if not exists idx_ledger_entry_date on public.customer_ledger_entries(entry_date);
create index if not exists idx_ledger_payment_status on public.customer_ledger_entries(payment_status, entry_date desc);
create index if not exists idx_ledger_delivery_record on public.customer_ledger_entries(delivery_record_id);

drop trigger if exists trg_ledger_updated_at on public.customer_ledger_entries;
create trigger trg_ledger_updated_at
before update on public.customer_ledger_entries
for each row execute function public.set_updated_at();

create table if not exists public.customer_ledger_audit (
  id uuid primary key default gen_random_uuid(),
  ledger_entry_id uuid references public.customer_ledger_entries(id) on delete cascade,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_values jsonb,
  new_values jsonb,
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ledger_audit_entry on public.customer_ledger_audit(ledger_entry_id, created_at desc);

create or replace function public.log_ledger_entry_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.customer_ledger_audit (ledger_entry_id, action, old_values, new_values, changed_by)
    values (new.id, 'insert', null, to_jsonb(new), auth.uid());
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.customer_ledger_audit (ledger_entry_id, action, old_values, new_values, changed_by)
    values (new.id, 'update', to_jsonb(old), to_jsonb(new), auth.uid());
    return new;
  else
    insert into public.customer_ledger_audit (ledger_entry_id, action, old_values, new_values, changed_by)
    values (old.id, 'delete', to_jsonb(old), null, auth.uid());
    return old;
  end if;
end;
$$;

drop trigger if exists trg_ledger_audit on public.customer_ledger_entries;
create trigger trg_ledger_audit
after insert or update or delete on public.customer_ledger_entries
for each row execute function public.log_ledger_entry_change();

-- ----------------------------------------------------------------------------
-- 6. Row Level Security for New Tables
-- ----------------------------------------------------------------------------
alter table public.recurring_delivery_schedules enable row level security;
alter table public.delivery_records enable row level security;
alter table public.customer_ledger_entries enable row level security;
alter table public.customer_ledger_audit enable row level security;

create policy "Customers view own recurring schedules; admins view all"
  on public.recurring_delivery_schedules for select
  using (auth.uid() = customer_id or public.is_admin());

create policy "Admins manage recurring schedules"
  on public.recurring_delivery_schedules for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Customers view own deliveries; admins view all"
  on public.delivery_records for select
  using (auth.uid() = customer_id or public.is_admin());

create policy "Admins insert manual deliveries"
  on public.delivery_records for insert
  with check (public.is_admin());

create policy "Admins manage deliveries"
  on public.delivery_records for update
  using (public.is_admin())
  with check (public.is_admin());

create policy "Customers view own ledger; admins view all"
  on public.customer_ledger_entries for select
  using (auth.uid() = customer_id or public.is_admin());

-- NOTE: No direct customer writes. All ledger writes go through admin RPCs below
-- (server-side validation + automatic audit trail).

create policy "Admins view ledger audit trail"
  on public.customer_ledger_audit for select
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- 7. Transactional RPCs for Delivery & Ledger Operations
-- ----------------------------------------------------------------------------

-- 7a. Generate scheduled delivery records for all due recurring customers on a date.
-- Scheduled is NOT the same as delivered — the calendar requires an explicit
-- Mark Delivered action which writes the actual record.
create or replace function public.admin_generate_daily_deliveries(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_isodow integer := extract(isodow from p_date)::integer;
  v_created integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  insert into public.delivery_records (
    recurring_schedule_id, customer_id, variant_id,
    scheduled_for, slot, status, quantity, created_by
  )
  select
    s.id,
    s.customer_id,
    s.variant_id,
    p_date,
    s.slot,
    'scheduled',
    s.quantity,
    auth.uid()
  from public.recurring_delivery_schedules s
  where s.is_active = true
    and s.start_date <= p_date
    and (s.end_date is null or s.end_date >= p_date)
    and (
      s.frequency = 'daily'
      or (s.frequency = 'weekly' and v_isodow = any(s.days_of_week))
    )
    and not exists (
      select 1 from public.delivery_records d
       where d.recurring_schedule_id = s.id
         and d.scheduled_for = p_date
    );

  get diagnostics v_created = row_count;

  return jsonb_build_object('date', p_date, 'created', v_created);
end;
$$;

grant execute on function public.admin_generate_daily_deliveries(date) to authenticated;

-- 7b. Advance a delivery record through its lifecycle.
-- Order-linked records also stamp order status history.
-- Recurring (non-order) records post to the customer ledger and deduct stock
-- ONLY when actually delivered.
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
  v_stock integer;
  v_new_stock integer;
  v_actual numeric(10, 3);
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

  v_actual := coalesce(p_actual_quantity, v_rec.quantity, v_rec.actual_quantity);

  update public.delivery_records
     set status = p_status,
         actual_quantity = case when p_status = 'delivered' then v_actual else actual_quantity end,
         driver_name = coalesce(nullif(trim(p_driver_name), ''), driver_name),
         delivery_notes = coalesce(nullif(trim(p_notes), ''), delivery_notes),
         prepared_at = case when p_status = 'prepared' then coalesce(prepared_at, now()) else prepared_at end,
         out_for_delivery_at = case when p_status = 'out_for_delivery' then coalesce(out_for_delivery_at, now()) else out_for_delivery_at end,
         delivered_at = case when p_status = 'delivered' then coalesce(delivered_at, now()) else delivered_at end
   where id = p_delivery_id;

  -- Sync linked ORDER status for real orders (without bypassing stock rules)
  if v_rec.order_id is not null and p_status in ('out_for_delivery', 'delivered') then
    update public.orders
       set status = p_status::public.order_status
     where id = v_rec.order_id
       and status not in ('delivered', 'cancelled');

    insert into public.order_status_history (order_id, status, note, changed_by)
    select v_rec.order_id, p_status::public.order_status,
           'Delivery calendar: marked ' || p_status,
           auth.uid()
     where exists (select 1 from public.orders o where o.id = v_rec.order_id and o.status = p_status::public.order_status);
  end if;

  -- Recurring milk deliveries: post ACTUAL delivery into the customer ledger & inventory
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
    );

    -- Deduct stock for the recurring delivery (clamped at zero; movement still recorded)
    select stock_quantity into v_stock
      from public.inventory
     where variant_id = v_rec.variant_id
     for update;

    if found then
      v_new_stock := greatest(0, v_stock - round(coalesce(v_actual, 1))::integer);
      update public.inventory set stock_quantity = v_new_stock where variant_id = v_rec.variant_id;

      insert into public.inventory_movements (
        variant_id, movement_type, quantity_delta, previous_quantity, new_quantity,
        reference_order_id, note, actor_id
      )
      values (
        v_rec.variant_id, 'recurring_delivery', v_new_stock - v_stock, v_stock, v_new_stock,
        null, 'Recurring delivery marked delivered', auth.uid()
      );
    end if;
  end if;
end;
$$;

grant execute on function public.admin_update_delivery_status(uuid, text, text, numeric, text) to authenticated;

-- 7c. Create or correct a ledger entry (validated server-side; audited by trigger)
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
      customer_id, entry_date, product_id, variant_id, description,
      quantity, unit, price_per_unit, total_amount,
      payment_status, amount_paid, source, notes, created_by, updated_by
    )
    values (
      p_customer_id,
      coalesce(p_entry_date, (now() at time zone 'Asia/Kolkata')::date),
      v_variant.product_id,
      p_variant_id,
      v_description,
      p_quantity,
      v_unit,
      v_price,
      v_total,
      v_status,
      v_paid,
      'manual',
      nullif(trim(p_notes), ''),
      auth.uid(),
      auth.uid()
    )
    returning id into v_id;
  else
    update public.customer_ledger_entries
       set entry_date = coalesce(p_entry_date, entry_date),
           variant_id = coalesce(p_variant_id, variant_id),
           product_id = coalesce(v_variant.product_id, product_id),
           description = v_description,
           quantity = p_quantity,
           unit = v_unit,
           price_per_unit = v_price,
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

-- 7d. Delete a ledger entry (audited by trigger before removal)
create or replace function public.admin_delete_ledger_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  delete from public.customer_ledger_entries where id = p_entry_id;

  if not found then
    raise exception 'Ledger entry not found.';
  end if;
end;
$$;

grant execute on function public.admin_delete_ledger_entry(uuid) to authenticated;

-- 7e. Bulk settle ledger entries (e.g. collect the day's dues from a customer)
create or replace function public.admin_set_ledger_payment(
  p_entry_ids uuid[],
  p_payment_status text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := lower(trim(coalesce(p_payment_status, '')));
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized: administrator privileges required.';
  end if;

  if v_status not in ('unpaid', 'partial', 'paid') then
    raise exception 'Invalid payment status: %', v_status;
  end if;

  update public.customer_ledger_entries
     set payment_status = v_status,
         amount_paid = case
           when v_status = 'paid' then total_amount
           when v_status = 'unpaid' then 0
           else amount_paid
         end,
         updated_by = auth.uid()
   where id = any(p_entry_ids);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.admin_set_ledger_payment(uuid[], text) to authenticated;

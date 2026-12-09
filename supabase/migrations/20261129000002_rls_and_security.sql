-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — MIGRATION 02: AUTH SYNC, ROLE SECURITY & RLS
-- ============================================================================

-- 1. Server-Side Admin Role Helper (SECURITY DEFINER, safe search_path)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.profiles
     where id = auth.uid()
       and role = 'admin'
       and is_active = true
  );
$$;

-- 2. Block Any Non-Admin / Non-Service-Role Attempt to Change `role` on Profiles
create or replace function public.prevent_role_self_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if new.role is distinct from old.role then
    -- Allow postgres superuser / service_role SQL editor or verified admins only
    if current_user not in ('postgres', 'supabase_admin')
       and jwt_role <> 'service_role'
       and not public.is_admin() then
      raise exception 'Forbidden: users cannot modify account roles.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_role_self_escalation on public.profiles;
create trigger trg_prevent_role_self_escalation
before update on public.profiles
for each row execute function public.prevent_role_self_escalation();

-- 3. Automatic Profile & Cart Provisioning on Supabase Auth Registration
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    'customer'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case when public.profiles.full_name = '' then excluded.full_name else public.profiles.full_name end,
        phone = case when public.profiles.phone = '' then excluded.phone else public.profiles.phone end;

  insert into public.carts (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- 4. Enable Row Level Security on ALL Domain Tables
alter table public.profiles enable row level security;
alter table public.addresses enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.price_history enable row level security;
alter table public.inventory enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_history enable row level security;
alter table public.payments enable row level security;
alter table public.business_settings enable row level security;
alter table public.contact_messages enable row level security;

-- 5. RLS Policies: PROFILES
create policy "Customers view own profile; admins view all"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

create policy "Customers update own profile; admins update all"
  on public.profiles for update
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

create policy "Users can insert own profile fallback"
  on public.profiles for insert
  with check (auth.uid() = id and role = 'customer');

-- 6. RLS Policies: ADDRESSES
create policy "Customers view own addresses; admins view all"
  on public.addresses for select
  using (auth.uid() = user_id or public.is_admin());

create policy "Customers insert own addresses"
  on public.addresses for insert
  with check (auth.uid() = user_id);

create policy "Customers update own addresses"
  on public.addresses for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Customers delete own addresses"
  on public.addresses for delete
  using (auth.uid() = user_id);

-- 7. RLS Policies: CATALOGUE (Categories, Products, Variants, Inventory)
create policy "Public view active categories; admins view all"
  on public.categories for select
  using (is_active = true or public.is_admin());

create policy "Admins manage categories"
  on public.categories for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Public view active products; admins view all"
  on public.products for select
  using (is_active = true or public.is_admin());

create policy "Admins manage products"
  on public.products for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Public view active variants; admins view all"
  on public.product_variants for select
  using (is_active = true or public.is_admin());

create policy "Admins manage variants"
  on public.product_variants for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Public view inventory; admins manage"
  on public.inventory for select
  using (true);

create policy "Admins manage inventory"
  on public.inventory for all
  using (public.is_admin())
  with check (public.is_admin());

-- 8. RLS Policies: AUDIT TABLES (Price History & Inventory Movements)
create policy "Admins view price history"
  on public.price_history for select
  using (public.is_admin());

create policy "Admins view inventory movements"
  on public.inventory_movements for select
  using (public.is_admin());

create policy "Admins insert inventory movements"
  on public.inventory_movements for insert
  with check (public.is_admin());

-- 9. RLS Policies: CARTS & CART ITEMS
create policy "Users manage own cart"
  on public.carts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage own cart items"
  on public.cart_items for all
  using (
    exists (
      select 1 from public.carts c
       where c.id = cart_items.cart_id
         and c.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.carts c
       where c.id = cart_items.cart_id
         and c.user_id = auth.uid()
    )
  );

-- 10. RLS Policies: ORDERS, ORDER ITEMS, HISTORY, PAYMENTS
-- Orders are created atomically via `public.place_order` RPC (preventing client price tampering).
create policy "Customers view own orders; admins view all"
  on public.orders for select
  using ((auth.uid() is not null and auth.uid() = user_id) or public.is_admin());

create policy "Admins update orders"
  on public.orders for update
  using (public.is_admin())
  with check (public.is_admin());

create policy "Customers view own order items; admins view all"
  on public.order_items for select
  using (
    public.is_admin()
    or exists (
      select 1 from public.orders o
       where o.id = order_items.order_id
         and o.user_id = auth.uid()
    )
  );

create policy "Customers view own order history; admins view all"
  on public.order_status_history for select
  using (
    public.is_admin()
    or exists (
      select 1 from public.orders o
       where o.id = order_status_history.order_id
         and o.user_id = auth.uid()
    )
  );

create policy "Customers view own payments; admins view all"
  on public.payments for select
  using (
    public.is_admin()
    or exists (
      select 1 from public.orders o
       where o.id = payments.order_id
         and o.user_id = auth.uid()
    )
  );

-- 11. RLS Policies: BUSINESS SETTINGS & CONTACT MESSAGES
create policy "Public read business settings"
  on public.business_settings for select
  using (true);

create policy "Admins update business settings"
  on public.business_settings for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Anyone can submit contact messages"
  on public.contact_messages for insert
  with check (true);

create policy "Admins manage contact messages"
  on public.contact_messages for select
  using (public.is_admin());

create policy "Admins update contact messages"
  on public.contact_messages for update
  using (public.is_admin())
  with check (public.is_admin());

-- 12. Supabase Storage Bucket for Product Images
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

create policy "Public read product images"
  on storage.objects for select
  using (bucket_id = 'product-images');

create policy "Admins upload product images"
  on storage.objects for insert
  with check (bucket_id = 'product-images' and public.is_admin());

create policy "Admins update product images"
  on storage.objects for update
  using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());

create policy "Admins delete product images"
  on storage.objects for delete
  using (bucket_id = 'product-images' and public.is_admin());

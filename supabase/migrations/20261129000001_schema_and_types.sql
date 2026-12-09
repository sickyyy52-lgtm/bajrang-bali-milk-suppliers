-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — MIGRATION 01: CORE E-COMMERCE SCHEMA & TYPES
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Domain Enums
do $$ begin
  create type public.user_role as enum ('customer', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.fulfillment_method as enum ('home_delivery', 'shop_pickup');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_status as enum (
    'pending',
    'confirmed',
    'processing',
    'ready_for_pickup',
    'out_for_delivery',
    'delivered',
    'cancelled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_method as enum ('cod', 'pay_at_pickup', 'razorpay');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_status as enum ('pending', 'authorized', 'paid', 'failed', 'refunded');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.inventory_movement_type as enum (
    'initial',
    'restock',
    'adjustment',
    'order_reserved',
    'order_cancelled'
  );
exception when duplicate_object then null; end $$;

-- 2. Timestamp Helper Trigger Function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 3. Profiles (1-to-1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null,
  phone text not null default '',
  role public.user_role not null default 'customer',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_role on public.profiles(role);
create index if not exists idx_profiles_email on public.profiles(email);
create index if not exists idx_profiles_phone on public.profiles(phone);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- 4. Customer Saved Addresses
create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null default 'Home',
  recipient_name text not null,
  phone text not null,
  address_line1 text not null,
  address_line2 text,
  landmark text,
  city text not null default 'Pune',
  state text not null default 'Maharashtra',
  pincode text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_addresses_user_id on public.addresses(user_id);

drop trigger if exists trg_addresses_updated_at on public.addresses;
create trigger trg_addresses_updated_at
before update on public.addresses
for each row execute function public.set_updated_at();

-- Ensure at most one default address per customer
create or replace function public.ensure_single_default_address()
returns trigger
language plpgsql
as $$
begin
  if new.is_default then
    update public.addresses
       set is_default = false
     where user_id = new.user_id
       and id <> new.id
       and is_default = true;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_addresses_single_default on public.addresses;
create trigger trg_addresses_single_default
before insert or update on public.addresses
for each row execute function public.ensure_single_default_address();

-- 5. Product Categories
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  subtitle text,
  description text,
  image_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_categories_sort on public.categories(sort_order);

drop trigger if exists trg_categories_updated_at on public.categories;
create trigger trg_categories_updated_at
before update on public.categories
for each row execute function public.set_updated_at();

-- 6. Products
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  slug text not null unique,
  name text not null,
  dairy_source text not null default 'Traditional Dairy',
  short_description text not null default '',
  description text not null default '',
  culinary_notes text[] not null default '{}',
  primary_image_url text,
  gallery_urls text[] not null default '{}',
  is_featured boolean not null default false,
  is_active boolean not null default true,
  allow_delivery boolean not null default true,
  allow_pickup boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_category_id on public.products(category_id);
create index if not exists idx_products_featured on public.products(is_featured) where is_active = true;
create index if not exists idx_products_slug on public.products(slug);

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
before update on public.products
for each row execute function public.set_updated_at();

-- 7. Product Variants (Admin-Defined Units & Nullable Prices — Zero Hardcoded Prices)
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  sku text unique,
  label text not null,
  unit_name text not null default 'unit',
  unit_value numeric(10, 3) not null default 1 check (unit_value > 0),
  price_inr numeric(10, 2) check (price_inr is null or price_inr >= 0),
  compare_at_price_inr numeric(10, 2) check (compare_at_price_inr is null or compare_at_price_inr >= 0),
  is_default boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_variants_product_id on public.product_variants(product_id);

drop trigger if exists trg_variants_updated_at on public.product_variants;
create trigger trg_variants_updated_at
before update on public.product_variants
for each row execute function public.set_updated_at();

-- 8. Variant Price Audit History
create table if not exists public.price_history (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  old_price_inr numeric(10, 2),
  new_price_inr numeric(10, 2),
  changed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_price_history_variant_id on public.price_history(variant_id, created_at desc);

create or replace function public.log_variant_price_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.price_inr is distinct from new.price_inr then
    insert into public.price_history (variant_id, old_price_inr, new_price_inr, changed_by)
    values (new.id, old.price_inr, new.price_inr, auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_variant_price_history on public.product_variants;
create trigger trg_variant_price_history
after update on public.product_variants
for each row execute function public.log_variant_price_change();

-- 9. Inventory & Inventory Movement Audit Trail
create table if not exists public.inventory (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null unique references public.product_variants(id) on delete cascade,
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  low_stock_threshold integer not null default 10 check (low_stock_threshold >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists idx_inventory_variant_id on public.inventory(variant_id);

drop trigger if exists trg_inventory_updated_at on public.inventory;
create trigger trg_inventory_updated_at
before update on public.inventory
for each row execute function public.set_updated_at();

-- Auto-create inventory record when a variant is created
create or replace function public.create_inventory_for_new_variant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.inventory (variant_id, stock_quantity, low_stock_threshold)
  values (new.id, 0, 10)
  on conflict (variant_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_create_variant_inventory on public.product_variants;
create trigger trg_create_variant_inventory
after insert on public.product_variants
for each row execute function public.create_inventory_for_new_variant();

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  movement_type public.inventory_movement_type not null,
  quantity_delta integer not null,
  previous_quantity integer not null,
  new_quantity integer not null,
  reference_order_id uuid,
  note text,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_inventory_movements_variant on public.inventory_movements(variant_id, created_at desc);

-- 10. Authenticated Customer Carts & Cart Items
create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_carts_updated_at on public.carts;
create trigger trg_carts_updated_at
before update on public.carts
for each row execute function public.set_updated_at();

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cart_id, variant_id)
);

create index if not exists idx_cart_items_cart_id on public.cart_items(cart_id);

drop trigger if exists trg_cart_items_updated_at on public.cart_items;
create trigger trg_cart_items_updated_at
before update on public.cart_items
for each row execute function public.set_updated_at();

-- 11. Orders, Order Items & Status History
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  user_id uuid references public.profiles(id) on delete set null,
  customer_name text not null,
  customer_email text,
  customer_phone text not null,
  fulfillment_method public.fulfillment_method not null,
  delivery_address jsonb,
  order_notes text,
  subtotal_inr numeric(12, 2) not null check (subtotal_inr >= 0),
  delivery_charge_inr numeric(10, 2) not null default 0 check (delivery_charge_inr >= 0),
  total_inr numeric(12, 2) not null check (total_inr >= 0),
  payment_method public.payment_method not null,
  payment_status public.payment_status not null default 'pending',
  status public.order_status not null default 'pending',
  cancellation_reason text,
  placed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_user_id on public.orders(user_id, placed_at desc);
create index if not exists idx_orders_status on public.orders(status, placed_at desc);
create index if not exists idx_orders_placed_at on public.orders(placed_at desc);
create index if not exists idx_orders_order_number on public.orders(order_number);

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_name text not null,
  variant_label text not null,
  unit_price_inr numeric(10, 2) not null check (unit_price_inr >= 0),
  quantity integer not null check (quantity > 0),
  line_total_inr numeric(12, 2) not null check (line_total_inr >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_order_items_order_id on public.order_items(order_id);
create index if not exists idx_order_items_product_id on public.order_items(product_id);

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status public.order_status not null,
  note text,
  changed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_order_history_order_id on public.order_status_history(order_id, created_at asc);

-- 12. Payments
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  provider text not null,
  provider_order_id text,
  provider_payment_id text,
  provider_signature text,
  amount_inr numeric(12, 2) not null check (amount_inr >= 0),
  currency text not null default 'INR',
  status public.payment_status not null default 'pending',
  verified_at timestamptz,
  raw_response jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payments_order_id on public.payments(order_id);

drop trigger if exists trg_payments_updated_at on public.payments;
create trigger trg_payments_updated_at
before update on public.payments
for each row execute function public.set_updated_at();

-- 13. Singleton Business Settings (Public-safe configuration; secrets stay in Edge Function env)
create table if not exists public.business_settings (
  id integer primary key default 1 check (id = 1),
  business_name text not null default 'Bajrang Bali Milk Suppliers',
  support_phone text not null default '+91 95953 87878',
  whatsapp_number text not null default '919595387878',
  support_email text not null default '',
  store_address text not null default 'Pune, Maharashtra, India',
  city text not null default 'Pune',
  state text not null default 'Maharashtra',
  pincode text not null default '',
  delivery_charge_inr numeric(10, 2) not null default 0 check (delivery_charge_inr >= 0),
  free_delivery_threshold_inr numeric(10, 2) check (free_delivery_threshold_inr is null or free_delivery_threshold_inr >= 0),
  is_delivery_enabled boolean not null default true,
  is_pickup_enabled boolean not null default true,
  is_cod_enabled boolean not null default true,
  is_pay_at_pickup_enabled boolean not null default true,
  is_razorpay_enabled boolean not null default false,
  razorpay_key_id text,
  order_prefix text not null default 'BBMS',
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_business_settings_updated_at on public.business_settings;
create trigger trg_business_settings_updated_at
before update on public.business_settings
for each row execute function public.set_updated_at();

-- 14. Contact / Enquiry Messages
create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  full_name text not null,
  email text,
  phone text not null,
  subject text not null,
  message text not null,
  is_resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_contact_messages_created on public.contact_messages(created_at desc);

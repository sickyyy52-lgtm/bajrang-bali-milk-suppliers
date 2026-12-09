-- ============================================================================
-- TEST-ONLY harness: minimal stand-ins for the Supabase `auth` and `storage`
-- schemas so the migrations can be applied and exercised on a plain PostgreSQL
-- instance. NEVER apply this file to a real Supabase project — Supabase already
-- provides all of these objects.
-- ============================================================================

create schema if not exists auth;
create schema if not exists storage;

-- Supabase Realtime publication stand-in used by migration 09.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;

-- auth.users stand-in (only the columns the migrations/triggers touch)
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- auth.uid() reads the JWT sub claim from the request GUC, exactly like Supabase
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

-- storage.buckets / storage.objects stand-ins (policies reference bucket_id)
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  created_at timestamptz not null default now()
);

alter table storage.objects enable row level security;

-- Roles that mirror Supabase's anon / authenticated request roles
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant select on auth.users to anon, authenticated;
grant execute on all functions in schema public, auth to anon, authenticated;

grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

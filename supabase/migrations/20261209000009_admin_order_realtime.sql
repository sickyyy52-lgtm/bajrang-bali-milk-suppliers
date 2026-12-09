-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — MIGRATION 09: ADMIN ORDER REALTIME ALERTS
-- Enables Supabase Realtime INSERT events for the authenticated admin console.
-- Admins still need the existing orders SELECT policy from migration 02.
-- ============================================================================

do $$
begin
  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end;
$$;

-- ============================================================================
-- SECURE SERVER-SIDE ADMIN BOOTSTRAP SCRIPT
-- Run ONLY in the Supabase Dashboard SQL Editor (executes as `postgres`).
-- Customers can NEVER promote themselves from the browser due to RLS, the
-- profiles role-escalation trigger, and the locked-down `user_roles` table.
--
-- `user_roles` is the authoritative server-side role table checked by
-- public.is_admin(). A trigger on public.profiles keeps it in sync when an
-- admin role is granted/revoked through trusted SQL.
-- ============================================================================

-- 1. First, register the owner's email normally via /signup (or Supabase Auth Users UI).
-- 2. Replace the email below with the owner's verified email and execute in SQL Editor:

update public.profiles
   set role = 'admin',
       is_active = true
 where lower(email) = lower('owner@example.com');

-- Belt-and-braces: make sure the server-side role table reflects the promotion.
insert into public.user_roles (user_id, role, assigned_by)
select id, 'admin', null
  from public.profiles
 where lower(email) = lower('owner@example.com')
on conflict (user_id) do update set role = 'admin';

-- Verify (should return one row with role = 'admin'):
select p.email, p.role as profile_role, ur.role as user_roles_role
  from public.profiles p
  join public.user_roles ur on ur.user_id = p.id
 where lower(p.email) = lower('owner@example.com');

-- To revoke admin access later:
--   update public.profiles set role = 'customer' where lower(email) = lower('owner@example.com');
--   (the sync trigger updates public.user_roles automatically)

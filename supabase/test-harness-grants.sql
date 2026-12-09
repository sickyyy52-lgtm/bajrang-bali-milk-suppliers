-- ============================================================================
-- TEST-ONLY, applied AFTER migrations: re-grant table privileges to the
-- request roles for tables created by the migrations (Supabase does this
-- automatically via default privileges; our scratch harness must re-apply).
-- ============================================================================
grant usage on schema public, auth, storage to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;

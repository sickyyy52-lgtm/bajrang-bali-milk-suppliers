# Bajrang Bali Milk Suppliers — Supabase Backend Setup Guide

## 1. Required Frontend Environment Variables (`.env`)
Copy `.env.example` to `.env` and set your public Supabase project credentials:
```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-public-anon-key>
```
> **Security Rule**: Never place `SUPABASE_SERVICE_ROLE_KEY` or `RAZORPAY_KEY_SECRET` in `.env` or frontend code. They belong only in Edge Function secrets (`supabase secrets set ...`).

## 2. Apply Database Migrations

There are **nine** migrations in `supabase/migrations/`, applied strictly in filename order:

| # | File | Purpose |
|---|------|---------|
| 01 | `20261129000001_schema_and_types.sql` | Tables, enums, triggers, indexes |
| 02 | `20261129000002_rls_and_security.sql` | RLS on every table; non-escalatable roles; Storage bucket policies |
| 03 | `20261129000003_transactional_rpcs_and_seed.sql` | `place_order`, `admin_update_order_status`, `admin_adjust_inventory`, `track_order_public`; catalogue seed (prices NULL until the owner sets them) |
| 04 | `20261129000004_delivery_calendar_and_ledger.sql` | `user_roles` + `is_admin()`; `recurring_delivery_schedules`; `delivery_records`; `customer_ledger_entries` + audit; min-order/tax/operating-days/slots settings; delivery RPCs |
| 05 | `20261129000005_order_flow_hardening.sql` | `place_order` rewrite (server-side minimum order, tax, operating-day & slot validation, auto delivery records) + strict `admin_update_order_status` state machine |
| 06 | `20261129000006_owner_catalogue_seed.sql` | Owner-confirmed prices/units; Khoya & Buffalo Curd hidden; unpriced pack sizes inactive |
| 07 | `20261129000007_security_and_ledger_hardening.sql` | `is_admin_uid()`; configurable `serviceable_pincodes` (empty = serve all); idempotency indexes; full `place_order` rewrite (authenticated-only, validated name/phone/email/notes, sanitised address snapshot, serviceable-pincode gate, server-side min-order/tax/delivery fee, 30-day delivery horizon); order→ledger posting (`post_order_ledger_entries`, `sync_order_ledger_payment`) wired into both delivered paths; `record_razorpay_payment_verified` (service-role-only); insufficient-stock recurring deliveries now **block** instead of clamping to zero |
| 08 | `20261129000008_unified_ledger_and_reservations.sql` | Unified ledger schema, stock reservations, inventory-backed manual deliveries, immutable delivery facts, duplicate-delivery protection |
| 09 | `20261209000009_admin_order_realtime.sql` | Enables Supabase Realtime INSERT events for admin order alerts |

### Admin order alerts
Migration 09 adds `public.orders` to the `supabase_realtime` publication. The admin console then shows an in-app alert and refreshes order/customer data when a new order is inserted. Desktop notifications are optional and require the admin to enable browser permission while signed in. These alerts work while the admin console is open; email/WhatsApp alerts while the browser is closed require a separately configured notification provider.

### 2a. Fresh installation (new Supabase project)
With the Supabase CLI linked to your project:
```bash
supabase link --project-ref <your-project-ref>
supabase db push
```
Or paste all nine files, **in order**, into the Dashboard SQL Editor. Then continue with §3 (admin bootstrap). The seed data is catalogue/settings only — no fake orders, no fake stock counts.

### 2b. Upgrading an existing database (01–07 already applied)
> Take a database snapshot/backup first.

Apply migration **08** and then migration **09**, in filename order:
```bash
supabase db push
```
or paste `20261129000008_unified_ledger_and_reservations.sql` followed by `20261209000009_admin_order_realtime.sql` into the SQL Editor. Migration 08 is written to be safe on live data:
- `place_order` is replaced; EXECUTE is revoked from `public`/`anon` and re-granted to `authenticated` only.
- Existing duplicate `payments`/ledger rows (if any) are de-duplicated before the new unique indexes are created (`ux_payments_order`, `ux_ledger_order_line`, `ux_ledger_delivery`).
- `business_settings.pincode` default is dropped; the old invented `'411001'` row value is reset to `''`. Configure your real city/state/pincode and `serviceable_pincodes` in `/admin/settings`.
- The delivery-status RPC is replaced with strict order-state, reservation, stock and ledger checks; the frontend uses the new signature.
- Recurring and manual deliveries reject when available stock (physical stock less outstanding online reservations) is insufficient. Actual delivered quantity is recorded, while the inventory table currently stores whole-number stock units and deducts `ceil(actual)` units; confirm that this unit model matches the way the business counts stock before go-live.
- Existing delivered orders are not automatically backfilled into the unified ledger. Review historical data and use a separately reviewed, backed-up reconciliation procedure before importing historical deliveries.

### 2c. Upgrading an existing database (01–08 already applied)
Apply migration **09** only:
```bash
supabase db push
```
or paste `20261209000009_admin_order_realtime.sql` into the SQL Editor. It adds `public.orders` to the `supabase_realtime` publication if it is not already present.

### 2d. Verify the Storage bucket
Migration 02 creates the `product-images` Storage bucket policies. In the Dashboard → Storage, confirm a **public `product-images` bucket** exists; if it does not, create it (public read, authenticated admin write) before uploading product photos.

## 3. Bootstrap the Initial Administrator Account
1. Register the store owner's account via `/signup` in the web app.
2. Open the Supabase Dashboard SQL Editor and run `supabase/bootstrap_admin.sql` with the owner's email address to grant `role = 'admin'` (it syncs `profiles.role` and the server-side `user_roles` table; customers cannot self-promote from the browser).
3. Sign in via `/admin/login`, then configure prices, opening stock, delivery charges and serviceable pincodes in `/admin/settings` and `/admin/inventory`.

## 4. Optional Razorpay Online Payments (off by default)
Online orders are marked paid **only** after a server-side chain of custody:

1. `create-razorpay-order` (Edge Function) — requires a valid user JWT; checks the caller owns the order or is an admin; rejects cancelled/already-paid orders; **idempotently reuses** an existing `payments.provider_order_id` instead of creating duplicate Razorpay orders; returns only the publishable key id.
2. The browser completes checkout against Razorpay's hosted SDK.
3. `verify-razorpay-payment` (Edge Function) — re-authenticates the caller; verifies the HMAC-SHA256 signature (`order_id|payment_id`); **fetches the payment from Razorpay's API server-side** and checks status, `amount` (must equal the order total) and `currency` (INR only); `authorized`-but-not-captured payments never mark the order paid; then calls the service-role-only `record_razorpay_payment_verified()` database routine, which re-checks ownership/provider-ids/amount/currency, is idempotent for duplicate callbacks, and advances `pending → confirmed` exactly once through the same state machine used elsewhere.

To enable it:
```bash
supabase link --project-ref <your-project-ref>
supabase secrets set RAZORPAY_KEY_ID=rzp_live_xxx RAZORPAY_KEY_SECRET=xxx
supabase functions deploy create-razorpay-order
supabase functions deploy verify-razorpay-payment
```
`supabase/config.toml` pins `verify_jwt = true` for both functions, so the gateway itself rejects unauthenticated calls before your code runs. Then toggle **Enable Razorpay** in `/admin/settings` and enter the public Key ID. Do this only after a real test-mode payment round-trip succeeds.

> The `RAZORPAY_KEY_SECRET` never appears in the browser, in `VITE_*` variables, or in the database. `record_razorpay_payment_verified` is executable only by `service_role`. Migration 08 also requires manual deliveries to use the stock-checked `admin_create_manual_delivery()` RPC; generic ledger entry creation is blocked, and delivery-linked ledger entries cannot be deleted.

If either secret is missing, the functions return `503` and the UI surfaces a clear "gateway not configured" message; COD / Pay-at-Pickup orders are unaffected.

## 5. Scratch Database Verification (test-only, never Supabase)

`test-harness.sql` stubs the Supabase-specific `auth` / `storage` schemas so the full
migration chain can be applied and exercised on a plain local PostgreSQL ≥ 15:

```bash
createdb bbms_test
psql -d bbms_test -v ON_ERROR_STOP=1 -f supabase/test-harness.sql
for f in supabase/migrations/*.sql; do psql -d bbms_test -v ON_ERROR_STOP=1 -f "$f"; done
psql -d bbms_test -v ON_ERROR_STOP=1 -f supabase/test-harness-grants.sql   # re-apply grants for tables created by migrations
psql -d bbms_test -v ON_ERROR_STOP=0 -f supabase/test_db.sql              # prints PASS lines; nonzero failures otherwise
```

> **Never run the harness files on a real Supabase project.** They create `auth.users` /
> `storage.*` stand-ins and grant broad table privileges to scratch roles.

`test_db.sql` verifies the full 01–09 schema and transactional workflows, including: catalogue seed & hidden products, minimum-order/operating-day/slot/stock/gateway enforcement inside `place_order`, server-computed tax and totals, free-delivery threshold, the full order state machine (including illegal-transition rejection), stock restore on cancellation, idempotent daily delivery generation, delivery→stock reservation→delivery-time deduction→ledger posting, ledger totals & bulk settlement, RLS cross-customer isolation, anonymous catalogue visibility, public order tracking, **anonymous & unauthenticated checkout rejection**, **server-side input validation** (name/phone/email/pincode/UUID/quantity bounds/delivery-date horizon), client-injected prices/`user_id` being ignored, the serviceable-pincode gate, idempotent order→ledger posting on delivery for both the order-status and calendar paths, COD ledger paid-sync, **order-linked deliveries being unable to skip the order lifecycle**, insufficient-stock deliveries blocking without persisting anything, exact partial-quantity ledger lines with `ceil(actual)` stock deduction, negative stock being impossible, and the atomic/idempotent Razorpay verification path (ownership, signature, provider-id, amount, currency, authorized-vs-captured, duplicate callback, cancelled orders, service-role-only execution).

## 6. Repository Layout
- `migrations/` — the nine ordered SQL migrations (source of truth for the schema).
- `functions/` — Edge Functions (`create-razorpay-order`, `verify-razorpay-payment`).
- `config.toml` — CLI config (function JWT enforcement); no secrets.
- `bootstrap_admin.sql` — one-time admin promotion for the owner.
- `test-harness.sql`, `test-harness-grants.sql`, `test_db.sql` — scratch-only verification suite.

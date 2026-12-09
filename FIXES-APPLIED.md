# Bajrang Bali Milk Suppliers — Review and Fixes

This ZIP review includes source-level changes. It does **not** claim that the live Supabase project, email delivery, Realtime, payment gateway or production deployment has been tested.

## Changes in this pass

1. **Admin order alerts:** Added an admin-only Supabase Realtime subscription for new `orders` rows. New orders show an in-app alert, refresh admin order/customer/delivery data, and can trigger a browser desktop notification after the admin enables permission.
2. **Realtime database setup:** Added migration 09 to include `public.orders` in the `supabase_realtime` publication. Added the publication stand-in to the scratch PostgreSQL test harness.
3. **Polling fallback:** The admin Orders page refreshes every 30 seconds while the page is visible, as a fallback if the live channel disconnects.
4. **Catalogue error visibility:** The storefront now shows an actionable retry state if the catalogue or category query fails, instead of silently looking like an empty catalogue.
5. **Navigation/data performance:** Increased shared React Query freshness to two minutes and cache retention to ten minutes to reduce repeated fetches during section navigation.
6. **Test procedure:** Added `TESTING-CHECKLIST.md` covering the seeded menu/prices, owner admin, customer signup, checkout, admin alerts, inventory, cancellation/delivery and ledger.
7. **Documentation:** Updated the migration chain and Windows run instructions for migration 09.

## Catalogue values confirmed in source

- Buffalo Milk — ₹84 / 1 L
- Gir Cow Milk — ₹100 / 1 L
- Gir Cow Ghee — ₹1,600 / kg
- Buffalo Ghee (Bilona) — ₹1,500 / kg
- Malai Paneer — ₹450 / kg
- Malai Buttermilk — ₹60 / 1 L
- Plain Buttermilk — ₹50 / 1 L
- Gir Cow Buttermilk — ₹80 / 1 L

Khoya (Mawa) and Buffalo Curd remain hidden until their prices are confirmed. Opening stock intentionally starts at zero; enter real opening stock in Admin → Inventory before customer checkout can succeed.

## Checks completed

- `npm run typecheck`: **PASS** after the changes.
- SQL migration `$$` delimiter check: **PASS** across all nine migrations.
- Static inspection confirms the product seed contains the eight owner-confirmed prices above.

## Checks not completed

- `npm test` could not start in this Linux review environment because the uploaded `node_modules` is Windows-oriented and the Vitest executable is not runnable here.
- `npm run build` could not complete because the Linux Rollup native optional dependency `@rollup/rollup-linux-x64-gnu` is absent from the uploaded Windows dependency tree. Reinstall cleanly on Windows with `npm ci`, then run `npm run verify`.
- No PostgreSQL server/`psql` executable was available, so migrations 01–09 and `test_db.sql` were not executed against a database.
- No authenticated session was available for the live Supabase project. Admin bootstrap, live catalogue visibility, Auth email delivery, Realtime event delivery, Storage, order placement, inventory effects, ledger posting and Razorpay remain unverified live integration tests.

## Notification scope

In-app and desktop alerts work while the admin console is open. Desktop alerts require browser permission. Email/WhatsApp notifications while the browser is closed are not configured and require a separate provider integration.

## First run on Windows

See `RUN-WINDOWS.md` and `TESTING-CHECKLIST.md`:

```powershell
npm ci
npm run verify
npm run dev
```

Apply migrations 01–09, create/promote the owner account using `supabase/bootstrap_admin.sql`, enter actual opening inventory and business settings, then complete the end-to-end checklist before deploying. Keep Razorpay disabled until its test-mode round-trip passes.

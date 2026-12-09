# Bajrang Bali Milk Suppliers — Full-Stack E-Commerce Platform

Luxury dairy retail and household/B2B ordering platform for **Bajrang Bali Milk Suppliers** (Pune, Maharashtra, India), built with **React 19, Vite 6, TypeScript, Tailwind CSS v4, React Router DOM, Framer Motion, GSAP, TanStack Query, Recharts, Sonner, and Supabase**.

---

## Key Capabilities

### 1. Direct Storefront & E-Commerce Journey
- **Primary Journey**: Browse Catalogue (`/products`) → Category Pills, Search, Price & Availability Filters → Select Pack Variant (`500 ml`, `1 L`, `250 g`, `500 g`, `1 kg`, etc.) → Add to Cart → Review Cart Drawer / `/cart` → Checkout (`/checkout`) → Printable Order Confirmation (`/order-confirmation/:orderNumber`) → Live Order Tracking (`/track-order` or `/account/orders`).
- **WhatsApp Policy**: WhatsApp (`+91 95953 87878`) is strictly an optional secondary support/enquiry link on `/contact` and the footer—never a substitute for online cart checkout.
- **Owner-Confirmed Catalogue (migration 06)**: Buffalo Milk ₹84/1 L · Gir Cow Milk ₹100/1 L · Gir Cow Ghee ₹1,600/kg · Buffalo Ghee (Bilona) ₹1,500/kg · Malai Paneer ₹450/kg · Malai Buttermilk ₹60/1 L · Plain Buttermilk ₹50/1 L · Gir Cow Buttermilk ₹80/1 L. Khoya (Mawa) and Buffalo Curd remain hidden until the owner publishes prices; all other pack sizes stay inactive until confirmed in `/admin/variants`. Displayed prices are always read from the database.

### 2. Customer Authentication & Dashboard (`/account`)
- Real **Supabase Auth** flows: `/signup`, `/login`, `/forgot-password`, `/reset-password`, email verification handling, persistent sessions, and `RequireCustomerAuth` route protection.
- **7-Section Customer Portal (`/account/*`)**:
  1. **Overview** (`/account`) — Live DB stats (total spent, total/active/delivered orders, recent orders).
  2. **My Orders** (`/account/orders`) — Searchable & status-filterable order history.
  3. **Order Detail & Receipt** (`/account/orders/:orderNumber`) — Itemized breakdown, status timeline, address, printable invoice/receipt.
  4. **My Statement** (`/account/statement`) — Printable account ledger with date range, running balance, billed/paid/outstanding totals.
  5. **Quick Reorder** (`/account/reorder`) — One-click reorder from past purchases with live price & stock verification.
  6. **Saved Addresses** (`/account/addresses`) — Full CRUD + default delivery address selection.
  7. **My Profile** (`/account/profile`) & **Account Settings** (`/account/settings`) — Profile sync and password updates.

### 3. Dedicated 11-Section Admin Console (`/admin`)
- Separate `/admin/login` and server-verified `RequireAdminAuth` guard (`user_roles.role = 'admin'` + active profile, enforced via PostgreSQL RLS + `public.is_admin()`).
- **All 11 Admin Modules**:
  1. **Overview** (`/admin`) — Real DB KPIs (total/today/monthly revenue, total/pending/processing/delivered orders, customers, low-stock variants), Recharts 14-day revenue & order charts, best-sellers, recent orders & customers.
  2. **Products** (`/admin/products`) — Create/edit/delete products, upload product photography to Supabase Storage (`product-images`), toggle active/featured/delivery/pickup.
  3. **Categories** (`/admin/categories`) — Create/edit/delete categories, sort order, enable/disable.
  4. **Variants & Pricing** (`/admin/variants`) — Add/edit pack sizes, units, SKUs, inline quick INR price setter, and automatic `price_history` audit trail. Opening stock starts at 0; the owner enters real counts in `/admin/inventory`.
  5. **Orders** (`/admin/orders`) — Search & filter by status/fulfillment, inspect full order details with subtotal/tax/delivery/total breakdown, scheduled delivery date & slot, transition statuses along the enforced lifecycle (`Pending → Confirmed → Processing → Ready for Pickup | Out for Delivery → Delivered`, or cancel anytime before delivery) with mandatory cancellation reason & automatic stock restoration. Illegal transitions are hidden in the UI **and** rejected by the database.
  6. **Customers** (`/admin/customers`) — Search customers, inspect profile, saved addresses, total spend, outstanding ledger dues, and order history.
  7. **Delivery Calendar** (`/admin/deliveries`) — Month/week/day-style board of scheduled deliveries from (a) home-delivery orders and (b) recurring household subscriptions (e.g. 1 L Buffalo Milk every morning). Generate any day's route with one click, mark records prepared / out-for-delivery / delivered, capture actual vs planned quantity. Order-linked records follow the order lifecycle (the calendar cannot deliver an order that has not reached Processing → Out for Delivery); recurring deliveries deduct `ceil(actual)` whole units of stock and **block finalisation when stock is insufficient** — correct the count via Admin → Inventory and mark delivered again; nothing is silently clamped or lost. Delivered subscriptions and orders post idempotent ledger entries automatically.
  8. **Customer Ledger** (`/admin/ledger`) — Khata-style notebook: per-customer entries with qty × unit price, payment status (unpaid/partial/paid), bulk settle, full audit trail (`customer_ledger_audit`), and outstanding-dues rollup.
  9. **Inventory** (`/admin/inventory`) — Variant stock levels, low-stock/out-of-stock filters, manual restock/adjustments, and `inventory_movements` ledger.
  10. **Sales & Reports** (`/admin/reports`) — Six tabbed reports with CSV export: Sales (7/30/90/365-day revenue & AOV), Product-wise, Customer-wise, Deliveries, Pending Payments (orders + ledger dues), Inventory on-hand.
  11. **Business Settings** (`/admin/settings`) — Store contact info, Pune pickup address, delivery charge & free-delivery threshold, minimum order amount, tax percent, operating days of week, delivery slots, fulfillment & payment toggles (COD, Pay at Pickup, Razorpay), and `/contact` enquiry inbox.

### 4. Scheduled Home Delivery & Customer Ledger
- **Sign-in required at checkout** — orders are always linked to the authenticated account; anonymous checkout is not possible (the server rejects unauthenticated `place_order` calls). The checkout page redirects guests to sign in/up and then returns them to `/checkout`.
- **Checkout** captures the preferred delivery date (operating days only, up to 30 days ahead) and delivery slot; `place_order` validates both server-side and auto-creates a `delivery_records` row for every home-delivery order. Home delivery is accepted only for serviceable pincodes (configurable in `/admin/settings`; leave empty to serve all); shop pickup is always available. Prices, stock, delivery charges, minimum order and tax are computed atomically on the server — client-submitted amounts are ignored.
- **Operating days & slots** are configurable in `/admin/settings`; the storefront hides closed days automatically.
- **Delivery tax**: optional, configured via `tax_percent` (defaults to 0); fresh dairy is served tax-free unless the owner enables it.
- **Ledger**: every delivered recurring subscription posts an exact unpaid entry (actual delivered quantity, incl. partial litres); every delivered order posts one entry per order line — COD collection or Razorpay capture flips those lines to paid automatically. Staff settle dues in `/admin/ledger`; customers can view and print their own running statement at `/account/statement`.

---

## Required Credentials & Setup

### Step 1 — Frontend `.env`
Copy `.env.example` to `.env` and set your public Supabase credentials:

```bash
cp .env.example .env
```

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLIC_ANON_KEY
```

> **Security**: Never place `SUPABASE_SERVICE_ROLE_KEY` or `RAZORPAY_KEY_SECRET` in `.env` or any `VITE_*` variable.

### Step 2 — Database Schema, RLS, RPCs & Seed Data
Execute the SQL migrations in `/supabase/migrations/` in exact order inside the **Supabase SQL Editor** (or via `supabase db push`):
1. `supabase/migrations/20261129000001_schema_and_types.sql` — Tables, enums, triggers (`handle_new_user`, `price_history` audit), and indexes.
2. `supabase/migrations/20261129000002_rls_and_security.sql` — Row Level Security policies across every table, non-escalatable `profiles.role` trigger, and `product-images` Storage bucket policies.
3. `supabase/migrations/20261129000003_transactional_rpcs_and_seed.sql` — Atomic PostgreSQL RPCs (`place_order`, `admin_update_order_status`, `admin_adjust_inventory`, `track_order_public`) and initial catalog seed.
4. `supabase/migrations/20261129000004_delivery_calendar_and_ledger.sql` — `user_roles` (server-side admin role with sync trigger + hardened `is_admin()`), `recurring_delivery_schedules`, `delivery_records`, `customer_ledger_entries` + `customer_ledger_audit`, minimum-order/tax/operating-days/slots settings columns, and RPCs (`admin_generate_daily_deliveries`, `admin_update_delivery_status`, `admin_save_ledger_entry`, `admin_delete_ledger_entry`, `admin_set_ledger_payment`).
5. `supabase/migrations/20261129000005_order_flow_hardening.sql` — Recreated `place_order` enforcing minimum order server-side, computing tax, validating delivery date (operating days) & slot, and auto-creating delivery records; recreated `admin_update_order_status` with a strict enforced state machine (cancellation still restores stock).
6. `supabase/migrations/20261129000006_owner_catalogue_seed.sql` — Owner-confirmed catalogue: prices, kg/litre units, hidden unpriced products (Khoya, Buffalo Curd), inactive unpriced pack sizes, and active 8-variant storefront.
7. `supabase/migrations/20261129000007_security_and_ledger_hardening.sql` — Security & ledger hardening (must be applied to live projects): `place_order` is authenticated-only with server-side validation of name/phone/email/notes, sanitised address snapshots, the serviceable-pincode gate, and server-computed totals; order delivery (via `/admin/orders` **or** the delivery calendar) posts idempotent ledger entries and flips them to paid on COD collection/Razorpay capture; `record_razorpay_payment_verified` service-role-only atomic payment capture; recurring deliveries block (never clamp) on insufficient stock; configurable `serviceable_pincodes`; idempotency indexes for payments and ledger lines. See `supabase/README.md` for fresh-install vs upgrade instructions.
8. `supabase/migrations/20261129000008_unified_ledger_and_reservations.sql` — Unified online/recurring/manual delivery ledger, stock reservations, strict no-override stock checks, inventory-backed manual delivery RPC and delivery-linked ledger protection.
9. `supabase/migrations/20261209000009_admin_order_realtime.sql` — Enables live order-created events for the admin console; in-app and optional desktop alerts appear while the admin panel is open.

### Step 3 — Bootstrap the Initial Admin Account
Users cannot self-assign the `admin` role from the browser. After signing up your owner account on `/signup`:
1. Open `supabase/bootstrap_admin.sql` in the Supabase SQL Editor.
2. Replace `'owner@example.com'` with your registered email and run the statement.
3. Sign in at `/admin/login` to set variant prices and stock.

### Step 4 — Optional Online Payments (Razorpay Edge Functions)
Cash on Delivery and Pay at Pickup work immediately once Supabase is connected. To enable verified Razorpay online payments:
```bash
supabase secrets set RAZORPAY_KEY_ID=rzp_live_xxx RAZORPAY_KEY_SECRET=xxx
supabase functions deploy create-razorpay-order
supabase functions deploy verify-razorpay-payment
```
`supabase/config.toml` enforces `verify_jwt = true` on both functions. Then enable Razorpay and enter your public `rzp_live_xxx` / `rzp_test_xxx` Key ID in `/admin/settings`. Online orders are marked `paid` **only** after: a valid user JWT, ownership/admin check, HMAC-SHA256 signature verification, a server-side fetch of the payment from Razorpay's API (status, amount, currency must match the order; `authorized`-but-not-captured is rejected), and the atomic `record_razorpay_payment_verified` database routine. Duplicate callbacks are acknowledged without double-counting; cancelled orders can never capture payment.

---

## Scripts

```bash
npm install          # Install dependencies
npm run dev          # Start Vite dev server
npm run typecheck    # Run strict TypeScript project build check (tsc -b)
npm test             # Run vitest unit suite (cart math, order transitions, schedule, csv)
npm run build        # Build production bundle to dist/
npm run verify       # typecheck + unit tests + production build
```

## Database Verification (no live Supabase required)

`supabase/test_db.sql` + `supabase/test-harness.sql` verify the entire migration chain on any scratch PostgreSQL 17 instance (the database regression suite): all nine migrations apply cleanly in order, anonymous & unauthenticated checkout is rejected, `place_order` enforces minimum order / operating-day / slot / stock / razorpay rules / serviceable pincodes / 30-day horizon with server-computed totals and client-injected prices ignored, the order state machine rejects illegal transitions, cancellations restore stock, order-linked calendar deliveries cannot skip the order lifecycle, recurring schedules generate idempotent delivery records with insufficient-stock blocking (no zero-clamp), partial delivered quantities post exact ledger lines with `ceil(actual)` stock deduction, delivered orders post idempotent ledger lines via both paths with COD paid-sync, the Razorpay verification routine is atomic/idempotent/service-role-only, RLS isolates customers, and public order tracking works. See `supabase/README.md` → "Scratch Database Verification".

## Admin order alerts

The admin console subscribes to new order events through Supabase Realtime, refreshes order/customer data, and shows an in-app alert. Admins can optionally enable browser desktop notifications. This works while the admin console is open; email/WhatsApp alerts when the browser is closed require a separately configured provider. Apply migration 09 before expecting live alerts.

## Latest source fixes

See [`FIXES-APPLIED.md`](./FIXES-APPLIED.md) for the latest ledger-schema compatibility, inventory-backed manual delivery, duplicate-delivery idempotency, reservation-aware storefront availability, Razorpay provider binding, and verification limitations. See [`RUN-WINDOWS.md`](./RUN-WINDOWS.md) for the Windows setup and [`TESTING-CHECKLIST.md`](./TESTING-CHECKLIST.md) for the end-to-end customer/admin test sequence.

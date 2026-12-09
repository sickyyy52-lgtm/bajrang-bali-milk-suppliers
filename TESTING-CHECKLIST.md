# Bajrang Bali Milk Suppliers — End-to-End Test Checklist

Use a test customer account and small, known stock quantities. Do not use Razorpay until test-mode credentials and both Edge Functions are configured.

## 1. Database and catalogue
- [ ] Apply migrations 01–09 in filename order in the intended Supabase project.
- [ ] Confirm `categories`, `products`, `product_variants`, and `inventory` contain the seeded catalogue.
- [ ] Confirm the eight published prices:
  - Buffalo Milk — ₹84 / 1 L
  - Gir Cow Milk — ₹100 / 1 L
  - Gir Cow Ghee — ₹1,600 / kg
  - Buffalo Ghee (Bilona) — ₹1,500 / kg
  - Malai Paneer — ₹450 / kg
  - Malai Buttermilk — ₹60 / 1 L
  - Plain Buttermilk — ₹50 / 1 L
  - Gir Cow Buttermilk — ₹80 / 1 L
- [ ] Confirm Khoya (Mawa) and Buffalo Curd remain hidden until their prices are confirmed.
- [ ] Enter actual opening stock for the eight active sellable variants. Stock intentionally starts at zero; checkout must block an order when stock is unavailable.

## 2. Owner admin
- [ ] Create/confirm the owner account in Supabase Auth using the intended owner email.
- [ ] Confirm the email is verified so password login is allowed.
- [ ] Run `supabase/bootstrap_admin.sql` in Supabase SQL Editor.
- [ ] Confirm the SQL verification query returns `admin` for both `profile_role` and `user_roles_role`.
- [ ] Sign in at `/admin/login`; confirm `/admin` and all 11 admin sections open.
- [ ] Sign in with a normal customer account and confirm `/admin` is denied.

## 3. Storefront and customer account
- [ ] Open `/products`; confirm all eight priced products and exact prices are visible.
- [ ] Confirm search, category filters, price filters, product detail, pack/unit and stock states work.
- [ ] Confirm out-of-stock or unpriced variants cannot be added/ordered.
- [ ] Create a test customer, verify email, sign in and confirm the customer dashboard loads.
- [ ] Add one in-stock item to cart, refresh, and confirm the cart remains consistent.

## 4. Test order and admin alert
- [ ] Keep the admin console open in one browser window at `/admin/orders`.
- [ ] Enable desktop alerts in the admin alert bar if desired.
- [ ] In a separate browser/incognito session, sign in as the test customer and place a COD or Pay-at-Pickup order.
- [ ] Confirm the customer sees the order confirmation and the order appears in the admin list.
- [ ] Confirm the admin receives an in-app new-order alert; if browser permission was granted, confirm a desktop notification appears too.
- [ ] Confirm order number, customer, items, quantities, unit prices and total match the customer checkout.
- [ ] Confirm inventory is reduced/reserved exactly once.

## 5. Admin processing, cancellation and ledger
- [ ] Move a test order through only valid status transitions for its fulfillment method.
- [ ] For a cancellation test, cancel a pending/eligible order with a reason and confirm stock is restored exactly once.
- [ ] For a delivery test, complete the valid delivery lifecycle and confirm one ledger entry per order line appears after delivery.
- [ ] Confirm the customer can see their order status and statement, and another customer cannot see that order.
- [ ] Confirm the admin order list updates without manually refreshing while the admin console is open.

## 6. Boundaries and release checks
- [ ] Confirm insufficient stock blocks checkout and delivery; do not bypass the stock check.
- [ ] Confirm COD and Pay-at-Pickup work. Keep Razorpay disabled until server secrets, Edge Functions and a successful test-mode payment round-trip are verified.
- [ ] Test mobile navigation, cart drawer, checkout validation, loading/error states and all admin routes.
- [ ] Run `npm ci`, `npm run typecheck`, `npm test`, and `npm run build` on the Windows development machine.
- [ ] Only deploy after the live Supabase checks above pass.

**Notification scope:** in-app and browser desktop alerts require the admin console to be open. Email/WhatsApp alerts while the browser is closed are not configured by this project yet and require a separate provider/integration.

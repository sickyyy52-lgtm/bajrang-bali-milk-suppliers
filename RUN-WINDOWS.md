# Run Bajrang Bali Milk Suppliers on Windows

## Requirements
- Node.js 20 or newer (`node -v`)
- npm (bundled with Node.js)
- A Supabase project for real registration, login, catalogue, orders and admin data

## 1. Install dependencies
Open PowerShell in the project folder (the folder containing `package.json`):

```powershell
npm ci
```

If npm reports a network or registry timeout, retry when the connection is stable. Do not delete `package-lock.json` or switch to `npm install` just to bypass a reproducible lockfile install.

## 2. Configure Supabase
Copy `.env.example` to `.env` and set:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
```

These are public browser credentials. Never put the Supabase service-role key or Razorpay secret in `.env`, any `VITE_*` variable, or the browser.

## 3. Apply the database migrations
For a new Supabase project, link the project and apply migrations 01 through 09 in filename order:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Take a database backup before applying migrations to an existing project. Never run `supabase/test-harness.sql`, `supabase/test-harness-grants.sql`, or `supabase/test_db.sql` against production Supabase; those are scratch-database test files only.

## 4. Create the owner admin
1. Start the app and register the owner's account at `/signup`.
2. In Supabase SQL Editor, open `supabase/bootstrap_admin.sql`, replace the example email with the owner's registered email, and run it.
3. Sign in through `/admin/login`.

## 5. Admin order alerts
Migration 09 enables live order events. While signed in to the admin console, new orders trigger an in-app alert and refresh the order list. You can enable desktop notifications from the admin alert bar. Alerts only arrive while the admin console is open; email/WhatsApp notifications require a separately configured provider.

## 6. Configure the business before taking orders
In the admin panel:
- Configure the real business address and serviceable pincodes.
- Configure delivery charges, minimum order, operating days and delivery slots.
- Confirm tax settings with the owner/accountant; the initial tax setting is 0%.
- Enter actual opening stock for every sellable variant. Stock starts at zero, so checkout is intentionally blocked until stock is entered.
- Upload actual product photos; current bundled visuals are temporary placeholders.

## 7. Verify locally and run

```powershell
npm run verify
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). `npm run verify` runs strict TypeScript checking, Vitest and the production build.

## 8. Production integrations
- COD and Pay-at-Pickup are the initial payment methods.
- Razorpay stays disabled until its Edge Function secrets are configured, both functions are deployed, and a Razorpay test-mode payment is successfully verified.
- Apply migrations 01–09 before expecting the unified ledger, stock reservations and manual-delivery workflow to work against Supabase.

A successful local build does not prove that a live Supabase project, email delivery, Storage policies, or payment provider is configured. Verify those integrations with a real test customer before publishing the production domain.

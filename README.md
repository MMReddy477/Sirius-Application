# My Abode The Sirius

Responsive Next.js prototype for a smart apartment management and community website.

## Run locally

```powershell
npm install
npm run dev
```

Open `http://127.0.0.1:3000`.

## Interfaces

- Public community homepage
- Admin dashboard with 20-flat overview

The public Admin Login button opens the credential page directly. Admin data is hidden until Supabase confirms an authenticated account with an active `admin` or `super_admin` membership. There are no built-in credentials; create the user in Supabase Auth and grant the membership in `public.apartment_memberships`.

## Deploy on Vercel

Import `MMReddy477/Sirius-Application` in Vercel and deploy the `main` branch. The included `vercel.json` identifies this as a Next.js project; Vercel builds it with the repository's `npm run build` script. Pushes to the connected branch deploy automatically.

The public sample homepage works without environment variables; Admin sign-in requires Supabase. To connect Supabase locally, copy `.env.example` to `.env.local`, then set `NEXT_PUBLIC_SUPABASE_URL` and the project's publishable key from Supabase Project Settings → API. For older Supabase projects, the legacy anon key is also supported through `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Restart the dev server after changing environment variables. Set the same public values in Vercel and redeploy, then apply every unapplied SQL migration in `supabase/migrations` in timestamp order before using live admin workflows. Persistent Settings and maintenance-rate synchronization require `20261208140000_persistent_apartment_settings.sql`, `20261208160000_apply_default_maintenance_rate_to_all_flats.sql`, `20261208170000_save_resident_without_changing_bills.sql`, and `20261208180000_add_combined_digital_payment_mode.sql`. Settings applies the shared monthly rate to every flat from its effective month, clears per-flat rate overrides, and leaves existing bills and payments unchanged. Maintenance deletion and one-admin payment verification require `20261208190000_maintenance_record_deletion.sql`; it permits deleting only unverified payments and unpaid bills, preserves verified receipts, audits the action, removes associated proof files, permits a single authorized admin to verify payments, and pauses automatic bill creation during a bulk cleanup. After applying migrations, reload Settings or use its Retry button.

Settings invitations require the server-only `SUPABASE_SERVICE_ROLE_KEY` and a configured Supabase Auth email provider. Live backup status requires a Supabase Management API token with `backups_read` permission and `SUPABASE_PROJECT_REF`. The WhatsApp test uses Twilio; configure its server-only account SID/token, approved Content Template SID, WhatsApp sender, and opted-in test recipient. Never expose service-role keys, access tokens, or Twilio credentials to client code, and never commit real values or `.env.local`.

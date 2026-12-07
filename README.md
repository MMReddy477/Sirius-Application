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
- Resident dashboard
- Admin dashboard with 20-flat overview
- Security visitor dashboard

The current role previews use demonstration data. Supabase, real authentication, and live financial records are not connected.

## Deploy on Vercel

Import `MMReddy477/Sirius-Application` in Vercel and deploy the `main` branch. The included `vercel.json` identifies this as a Next.js project; Vercel builds it with the repository's `npm run build` script. Pushes to the connected branch deploy automatically.

The sample dashboard works without environment variables. To show real published financial records, configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel and apply the Supabase migrations. The current public routes do not use `SUPABASE_SERVICE_ROLE_KEY`; never expose a service-role key to client code.

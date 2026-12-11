# Known Issues

- Resident/admin/security preview values are demonstration data. Public cards temporarily show labelled June–November 2026 sample statements when the latest statement is empty, as requested for design review. Published records take precedence; failures and months outside the sample range show safe empty states. Remove the design preview fallback before switching to a live-only launch.
- Login creates a local interface preview only; no authentication backend is connected.
- Real apartment photographs and address information are not available.
- Supabase credentials are not configured. The new accounting migration has not been applied or run against PostgreSQL; its RLS, triggers, tenant isolation, and private storage rules are unverified until staging integration tests are run.
- The public financial snapshot migration is created but is not applied until Supabase credentials and apartment configuration are available.
- Telugu covers public dashboard UI, standard financial categories, messages, login form and expenditure report labels. Custom published descriptions retain their source text; separate resident/admin/security prototype screens remain in English.
- Building artwork is the illustration from the supplied design reference; an approved real photograph can replace it later.
- The complete desktop layout is verified on screens at least 1280px wide and 720px high. Shorter desktop windows can scroll; tablet and phone layouts intentionally retain normal scrolling for readability.
- `/admin` is a frontend preview, not an authenticated administrative portal. The route is not role-protected yet, but it only requests the same sanitized approved financial endpoint used for public data and does not load resident/private operational records. Do not deploy it as a live admin system until Supabase authentication, role checks and RLS are implemented.
- Administrative shortcuts and module pages are explicitly non-persistent setup states. Cash/bank balances, occupancy, flat-specific payment status, complaints and operational data are not present in the current schema; daily/weekly/custom financial filters are unavailable because the approved source provides monthly snapshots only.
- The new operational schema is not connected to the `/admin` UI or public API. The public endpoints still read the existing snapshot tables, and no authenticated admin reads/writes, receipt PDFs, WhatsApp actions, reminders, or document publication flow are available yet.
- Initial apartment/member provisioning is not implemented in the app; do not insert residents, rates, staff pay, contract amounts, or other real records until an authorized setup workflow and database verification are in place.

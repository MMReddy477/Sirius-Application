# Known Issues

- The simplified login fits the seven verified portrait phone sizes (320×568 through 430×932) in both languages with the keyboard closed. Zoom, an open keyboard or additional error/help text can require normal scrolling so fields remain accessible.

- The requested Admin Bank Interest Received label displays approved other income and expense refunds from the protected summary; a dedicated bank-interest accounting field is not implemented. Carried balances include saved accounting cash flows and do not invent an initial bank balance.

- Mobile Dashboard Pay Watchman and AMC Payment shortcuts open the existing staff/AMC forms, which remain preview-only and do not persist payments or contracts.

- Public Expenditure Details and public PDF downloads are intentionally disabled until an authenticated authorized-administrator report workflow is implemented.
- The configured local public-financial endpoint currently returns no approved statement rows. The monthly report opens and clearly reports that no statement has been published for the selected period; real values require approved snapshot data.
- Resident/admin/security preview values are demonstration data. Public cards temporarily show labelled June–November 2026 sample statements when the latest statement is empty, as requested for design review. Published records take precedence; failures and months outside the sample range show safe empty states. Remove the design preview fallback before switching to a live-only launch.
- Admin sign-in requires a configured Supabase project and an authorized administrator membership. Successful live sign-in with a provisioned admin account has not been verified in this workspace.
- Real apartment photographs and address information are not available.
- The new accounting migration has not been applied or run against PostgreSQL; its RLS, triggers, tenant isolation, and private storage rules are unverified until staging integration tests are run.
- The public financial snapshot migration is created but is not applied until Supabase credentials and apartment configuration are available.
- Telugu covers public dashboard UI, standard financial categories, messages, login form and expenditure report labels. Custom published descriptions retain their source text; separate resident/admin/security prototype screens remain in English.
- Login animations are recreated from the supplied videos with Sirius branding and an emerald/mint default. The combined form opens directly as a dialog; only the optional wave reference retains its full-screen intro. Native login controls tolerate injected `fdprocessedid` attributes, but other extension DOM rewrites can still cause hydration warnings. The blurred backdrop reads only public community data and is inert; it does not expose the protected workspace. Optional social-provider controls remain disabled and live successful admin sign-in remains unverified.
- The complete desktop layout is verified on screens at least 1280px wide and 720px high. Shorter desktop windows can scroll; tablet and phone layouts intentionally retain normal scrolling for readability.
- `/admin` renders administrative pages only after the protected maintenance API confirms an authorized admin session. Supabase must be configured and an administrator membership provisioned; if access cannot be verified, the page stays on sign-in. Public financial data remains limited to the approved summary endpoint.
- Administrative shortcuts and module pages are explicitly non-persistent setup states. Cash/bank balances, occupancy, flat-specific payment status, complaints and operational data are not present in the current schema; daily/weekly/custom financial filters are unavailable because the approved source provides monthly snapshots only.
- The new operational schema is not connected to the `/admin` UI or public API. The public endpoints still read the existing snapshot tables, and no authenticated admin reads/writes, receipt PDFs, WhatsApp actions, reminders, or document publication flow are available yet.
- Initial apartment/member provisioning is not implemented in the app; do not insert residents, rates, staff pay, contract amounts, or other real records until an authorized setup workflow and database verification are in place.

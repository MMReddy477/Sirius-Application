# Known Issues

- Resident/admin/security preview values are demonstration data. Public cards temporarily show labelled June–November 2026 sample statements when the latest statement is empty, as requested for design review. Published records take precedence; failures and months outside the sample range show safe empty states. Remove the design preview fallback before switching to a live-only launch.
- Login creates a local interface preview only; no authentication backend is connected.
- Real apartment photographs and address information are not available.
- Supabase storage, RLS, payments, and PWA behavior remain to be implemented.
- The public financial snapshot migration is created but is not applied until Supabase credentials and apartment configuration are available.
- Telugu covers public dashboard UI, standard financial categories, messages, login form and expenditure report labels. Custom published descriptions retain their source text; separate resident/admin/security prototype screens remain in English.
- Building artwork is the illustration from the supplied design reference; an approved real photograph can replace it later.
- The complete desktop layout is verified on screens at least 1280px wide and 720px high. Shorter desktop windows can scroll; tablet and phone layouts intentionally retain normal scrolling for readability.

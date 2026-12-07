# Project Requirements

Application: My Abode The Sirius.  
Tagline: Connected Living. Transparent Management.  
Telugu tagline: మన నివాసం • మన బాధ్యత • మన సమాజం

The application provides public, resident, admin, and security interfaces. The building has 5 floors and 20 flats, with flat numbers 101-104 through 501-504.

Current implementation is a responsive Next.js prototype with interactive role previews. Supabase credentials and real apartment content are intentionally not included.

## Public financial transparency

The public homepage includes an approved financial statement dashboard, maintenance collection summary, sanitized expenditure breakdown, reporting-period filters and print-friendly expenditure reports.

Financial values must only come from published Supabase snapshots. The public API reads dedicated approved views and must not expose private financial tables. Monetary calculations use integer paise.

Temporary user-authorized design preview (2026-12-07): when the latest published statement is empty, show explicitly labelled sample data and dates to review the populated design. The month dropdown supports six sample statements from June through November 2026. This is UI-only; published records take precedence, API failures remain errors, and months without published or sample statements remain empty.

The public facts must show 20 Flats, 5 Floors | 4 Flats per Floor, and One Community. Do not show 4 Blocks. Keep the complete desktop dashboard on one screen at common laptop sizes, while allowing normal scrolling on phones.

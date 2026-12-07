# Changelog

## 2026-12-07
- Compacted the desktop dashboard to fit one screen at common laptop sizes in English and Telugu. Replaced 4 Blocks with 5 Floors | 4 Flats per Floor.
- Replaced the reporting-period popup with a visible month dropdown that requests published month-specific statements and supports distinct sample statements for June–November 2026. Sample categories, collections and balances reconcile across months. Verified five unit tests and eight browser tests.
- Defaulted the public dashboard to the latest approved statement, falling back to the newest eligible sample month only when no statement is published.
- Added a user-requested temporary populated design preview: November 2026 sample finances, sample date 03 December 2026, six-month chart and dated sample updates. Labelled in English/Telugu; published data still takes precedence. Production build and all six browser tests pass.
- Rebuilt the public homepage to match the supplied green/gold community dashboard with a curved header, reference building illustration, financial cards, collection summary, expense donut, six-month chart, report buttons and footer.
- Kept public financial values tied to approved API snapshots with loading, unpublished and unavailable states.
- Replaced the language placeholder with English/Telugu selection that translates public dashboard labels, dates, categories, notices, dialogs, login form and expenditure reports, and persists across reloads and navigation.
- Verified desktop/mobile screenshots, production build, four unit tests, five browser tests and targeted ESLint.

## 2026-12-06
- Initialized Next.js application
- Added public community homepage
- Added resident, admin, and security dashboard previews
- Added responsive layout and flat maintenance status view
- Verified successful production build
- Updated the resident dashboard with monthly maintenance due, bilingual label, concise quick actions, community update and mobile bottom navigation
- Added public financial transparency dashboard foundation
- Added sanitized Supabase publication snapshot migration and public approved views
- Added public expenditure details route and exact-paise calculation helpers
- Added Vitest and Playwright test setup
- Added annual financial history, water status, print-friendly expenditure reporting and responsive layout refinements
- Verified production build and transparency browser/unit tests
- Updated the public hero to a reference-style building photograph with four community status cards
- Updated the complete public homepage to a one-page reference-style dashboard composition

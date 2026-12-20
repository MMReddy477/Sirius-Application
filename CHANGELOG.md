# Changelog

## 2026-12-20
- Reduced Admin startup waiting by separating server-side role verification from maintenance record loading. Verified admins can see the dashboard shell while records load; the auth-only response includes no financial records.
- Added Supabase Auth password recovery emails from Admin login with a visible, branded reset action across phone, tablet and desktop layouts; the recovery form requires matching passwords, and Settings lets each signed-in user change their own password. Reset confirmations do not reveal whether an email is registered. Supabase must allow the `/admin?recovery=1` redirect and have email delivery configured.
- Added shadcn/ui with the Radix Nova style and the requested Button, Card, Input, Table, Dialog, Sheet, Sidebar, Tabs, Select, Badge, Dropdown Menu, Tooltip, Skeleton and Switch primitives, plus Separator and the mobile breakpoint hook.
- Connected shadcn semantic CSS tokens to the existing emerald/gold admin theme and dark-mode variables, and wrapped the application in the Tooltip provider without changing public routes or financial/authentication behavior.
- Integrated the shadcn Sidebar shell for desktop and an accessible Sheet drawer for mobile admin navigation, preserving the existing seven permissions-aware navigation items, focus return and keyboard behavior. Enabled the desktop collapse control.
- Matched the mobile Admin sign-in button to the desktop compact pill size and added native touch-start/move handling across its track, while preserving vertical scrolling and taps. It recenters when credentials are ready and respects reduced-motion settings. Added a real touch-emulation regression check.
- Updated compatible same-major packages (Next.js 16.5.3, Tailwind CSS/Turbopack 4.3.5 and corresponding Next ESLint config); added the shadcn CLI and its runtime dependencies.
- Verified `npm run lint`, `npx tsc --noEmit`, `npm test` (33 tests), `npm run build`, and 8 focused mobile/tablet/login Playwright tests.
- Production audit still reports 8 ExcelJS transitive vulnerabilities (6 moderate, 2 high); the suggested forced remediation downgrades ExcelJS to 1.7.0 and was not applied. The pre-existing full Playwright baseline had 14 failures out of 78; the 8 targeted responsive checks pass.

## 2026-12-20
- Applied Theme 1 (**Sirius Emerald & Gold**: `#063b31`, `#108568`, `#0f6a50 → #04352a`, Champagne Gold `#e8c44e`/`#f3cf5c`, dark `#05140f`/`#0d241c`/`#1f4235`) across all 7 Admin screens (`Dashboard`, `Maintenance`, `Corpus Fund`, `Expenses & Bills`, `Water Tankers`, `Reports`, `Settings`) in Light & Dark modes across mobile (`390px`), tablet (`768px`) and desktop.
- Added the custom two-stack coin cylinder `CorpusFundIcon` (`components/icons/CorpusFundIcon.tsx`) and replaced Lucide `Coins` in Admin sidebar, mobile bottom dock, Corpus Fund header, summary cards, and entry modal. Upgraded Quick Actions and financial summary cards to name-matched icons (`CalendarClock`, `BadgeIndianRupee`, `Landmark`, `ReceiptText`, `Wallet`, `Droplets`, `ShieldCheck`, `Wrench`, `CloudUpload`, `FileSpreadsheet`) and clean tinted icon-square tiles.
- Unified flat payment status colors/icons on Dashboard and Maintenance (`paid` → emerald + `CircleCheck`, `partial` → amber + `Clock3`, `unpaid` → rose + `CircleX`, `not_billed` → slate + `Minus`). Updated Corpus Fund flat tiles so pending flats display in a calm neutral surface (slate legend dot, no red card or `X` mark), partial flats stay amber with `Clock3`, and fully received flats turn emerald green with a `CheckCircle2` tick mark. Added dark-mode styling for Corpus Fund flat tiles/filter pills, balanced odd `Other Expenses` summary card on mobile, and expanded Settings cards at `761px–960px` tablet width to prevent label truncation.
- Verified `tsc --noEmit`, ESLint, 33 unit tests, 7 focused responsive Playwright tests, and zero horizontal overflow on all 7 Admin screens at both `390px` (Light & Dark) and `768px`. Fixed remaining hardcoded light surfaces across Corpus Fund, Maintenance (`Monthly Maintenance` dark rate badge, spaced Month/Year divider), Water Tankers, Settings (flat chips, apartment banner, inputs, backup tiles), and added global `tabular-nums` currency alignment and `color-scheme: dark` for native form controls.
- Rebuilt the mobile Public Page (`<= 650px`) in an obsidian-emerald floating-glass style aligned with the combined Admin login screen, keeping desktop (`> 650px`) and all live public API/security boundaries unchanged. Added sticky translucent header with pill language toggle, frosted glass navigation sheet, rounded architectural hero showcase, 2×2 community fact tiles, full-width Overall Available Balance hero card above a 2×2 metric bento grid, glowing maintenance progress bar and status pills, larger expenditure donut, 3×2 quick-reports grid, warm gold Community Updates card, floor-grouped 2×2 Corpus Fund flat cards, full-width Admin Login pill, floating glass bottom dock with active-tab state, and reduced-motion support.
- Verified TypeScript, ESLint, 33 unit tests, 5 focused Playwright checks, zero horizontal overflow and zero header overlap at 320, 360, 390 and 430px in English and Telugu. Visual preview approved by the user.
- Removed login contact, keyboard/readiness hints, tagline, module labels and society footer at the user's request. Adapted spacing and decorative waves to phone height so the actual fresh-login route fits one screen at seven portrait phone sizes in English and Telugu, keeping Back at the top. Verified thirteen focused browser checks, TypeScript and lint; rechecked the full phone matrix after tightening the smallest heading layout.
- Refined the combined login to emerald, mint and soft lime, with larger phone controls and a full-width mobile sign-in action. Replaced the full-screen combined intro with an immediately usable dialog over the blurred public dashboard; kept Back to public page at the top and added Close, Escape and keyboard focus trapping.
- Scoped hydration tolerance to native login controls for browser-extension `fdprocessedid` attributes. Verified twelve focused Playwright checks, including simulated extension injection, actual public-to-admin mobile launch, top Back navigation, phone fit, password errors, reduced motion and authorization; TypeScript and lint pass.
- Rebuilt the Admin login from three supplied video references and combined their dark card, blue wave introduction, green moving button and falling password dots into one default screen, with mobile layouts and reduced-motion support.
- Preserved Supabase password authentication, remembered email, password visibility, reset guidance, language selection, public navigation and protected administrator access. Only invalid credentials clear the password and trigger dots; service failures retain it.
- Added a comparison page at `/login-designs` with the combined mobile preview first and retained the three individual reference designs. Optional social-provider controls in the wave reference remain disabled.
- Verified nine focused Playwright checks covering phone layouts, login controls, invalid credentials, service errors, moving-button behavior, reduced motion and existing authorization/fresh-login regressions; TypeScript and lint pass.

## 2026-12-19
- Fixed Admin month selection: phone cards now name the previous balance month and selected maintenance/expense month, including December-to-January year changes.
- Added an apartment-scoped, authenticated financial-summary endpoint using verified receipts, posted/approved expenses, approved income and ledger reversals. Balances carry all earlier saved cash flows forward using exact paise and Asia/Kolkata receipt dates; all database pages are read. Successfully loaded empty totals show zero; read failures show a retry action.
- Admin totals refresh after maintenance updates, returning from modules, window focus and every 30 seconds while visible. Month changes cancel older requests so stale responses cannot overwrite the current selection. Verified 29 unit/API tests and focused browser coverage for month changes, errors/retry, stale responses and responsive navigation.
- Renamed the Admin dashboard's Other Income card to Bank Interest Received, with a Telugu translation, retaining the existing published income amount and balance calculations.
- Fixed overlapping mobile module headers on Expenses & Bills and Corpus Fund by separating branding/account controls from the page title, keeping the full brand legible on narrow phones and moving the theme toggle into the account menu. Added geometry checks and screenshots at 320, 362, 390 and 760px in English and Telugu.
- Refined the mobile Admin dashboard against the supplied reference: building logo, green balance card, two-column totals, roomier quick actions, flat search/status grid, recent expenses, and fixed bottom navigation. Kept Pay Watchman and AMC Payment in the second quick-action row and verified both open their existing forms.
- Verified six focused dashboard/mobile/payment-navigation browser checks, including the 362px layout, tablet layout, financial calculations, and Telugu navigation. Disabled motion in layout assertions to avoid measuring the entrance animation.
- Fixed the public Monthly Statement shortcut to open a selected-period financial statement with approved balance, income, expense-category and collection totals, plus print/PDF.
- Added the local `127.0.0.1` Next.js development origin so browser hydration and client-side controls work when using the documented address.
- Disabled public Expenditure Details and PDF download shortcuts so sensitive/complete expenditure details remain administrator-only.
- Added a current-snapshot fallback for Annual Accounts and made the report month label available even when history is temporarily empty.

## 2026-12-08
- Flat cards now open a compact, scrollable maintenance editor with a permanently visible save action and Payment received / Yet to receive choices. Payment uses the protected maintenance API; live Supabase persistence remains unverified because project credentials and migrations are not configured.
- Maintenance month/year filters and flat dialogs default to the current local month/year; earlier sample months remain selectable. Added regression coverage for current-period defaults, in-session updates, and mobile dialog controls.
- Added mobile-responsive English/Telugu accounting previews for maintenance collection, staff salary/festival history, AMC services, category-aware expense entry, public expenditure rows and searchable/date-filtered documents.
- Added sample-only interactions for resident autofill, remaining-dues calculation, staff/AMC payment fields, local attachment selection and safe document-preview notices. No action persists data, uploads files, generates receipts or sends WhatsApp messages.
- Updated admin browser coverage for the new modules; verified 15 unit tests, 22 Playwright tests, lint, TypeScript and production build.
- Added integer-paise maintenance bill generation/allocation rules with idempotent flat-month billing, oldest-due payment allocation, advance handling, and focused unit tests.
- Added a Supabase accounting schema foundation for apartment-scoped flats/residents, maintenance receipts, staff commitments/payments, AMC contracts, expenses, documents, approvals, audit history, reversals, a unique financial ledger, and draft/review/approved/published statements.
- Added tenant-scoped RLS policies, private Storage bucket setup, immutable verified/approved postings, second-person approval checks, and aggregate-only published accounting functions. Migration is not yet applied or integration-tested against a Supabase project.
- Grouped admin navigation and renamed quick actions to match the requested daily-work layout; kept the workspace explicitly non-persistent and preserved the public homepage.
- Added a Playwright option to reuse an already-running local development server; deterministic admin empty-state coverage now selects an unsupported sample month.
- Added an opt-in, session-only randomized demo mode across dashboard, maintenance, reports, staff, AMC, expenses, documents, public expenditure and placeholder modules. The banner clearly marks mock values; payment writes and verification are blocked, while Excel downloads use a separate `PREVIEW` filename and workbook warning.
- Matched the monthly accounts workbook to the supplied two-sheet Excel reference (`Monthly Accounts`, `Water Tanker Details`), including its six maintenance columns and summary sections. Only authorized maintenance records and approved statements are exported; disconnected tanker records are not fabricated.
- Enabled a separate randomized demo workbook download so users can inspect the Excel layout without live data; generated dates/amounts are labeled as preview-only and are never presented as actual accounts.
- Made the spreadsheet icon invoke the same export handler as the main download button, gave it the same emerald color, and added a clear no-records response. Matched the flat status grid's paid, partial and pending colors and floor/flat tile styling to the supplied reference.
- Verified TypeScript, targeted ESLint, all 17 unit tests, and all 13 admin Playwright tests. Production build was not rerun after these final changes.

## 2026-12-07
- Added a standalone responsive `/admin` workspace, linked from the existing Admin preview entry while preserving the public homepage. Added grouped module navigation, mobile bottom navigation, bilingual labels, theme toggle, date-range controls and searchable 20-flat layout.
- Admin finance reads only approved published snapshots, sums annual totals in integer paise and draws its chart from approved history. Missing private/operational records remain unavailable; admin quick actions do not claim to save or publish.
- Removed the legacy static admin dashboard’s fabricated balances and resident payment statuses from the homepage preview. Authentication, role authorization, operational schemas and write workflows remain future work.
- Added admin unit/browser coverage and a configurable Playwright test port for local port conflicts.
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

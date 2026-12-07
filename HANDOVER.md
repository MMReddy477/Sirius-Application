# Handover

- Current development phase: Frontend prototype
- Last completed task: Compact desktop dashboard into one screen, add month dropdown with distinct monthly data, replace block count with floor/flat facts
- Current task: Completed local UI work; live Supabase setup remains unconfigured
- Relevant source: `app/CommunityDashboard.tsx`, `app/community-dashboard.module.css`, `src/lib/language.ts`, `app/page.tsx`, `app/api/public/`, `app/financial/`, `src/lib/finance/`, `supabase/migrations/`
- Database migration status: Migration `20261206190000_financial_transparency.sql` created; not applied
- Resume commands: `npm run dev`; `npm run build`
- Tests passed: `npm run build`; `npm test` (5 tests); `npm run test:e2e` (8 tests); targeted ESLint
- Tests failed: None
- Known blockers: Supabase credentials and real apartment configuration
- Next recommended task: Add Supabase schema and authentication
- Public APIs remain approved-snapshot-only. When the latest statement is empty, a labelled UI-only sample preview appears. The dropdown supports distinct June–November 2026 sample statements in `src/lib/finance/design-preview.ts`; published records take precedence. API failures never use samples. Missing months outside that sample range remain empty. Preview report details explain that reports require published records.
- Desktop (1672px) and mobile (390px) screenshots were visually inspected in both languages. Browser-test screenshots are under `test-results/`.
- One-screen bounds verified at 1280×720, 1366×768, and 1440×900 in English and Telugu. Compact desktop styles apply from 1001px wide through 950px screen height; phones retain scrolling. The desktop layout needs at least 704px height.

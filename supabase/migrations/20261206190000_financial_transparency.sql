create table if not exists public.public_financial_snapshots (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null,
  billing_month date not null,
  financial_year text not null,
  statement_status text not null check (statement_status in ('draft','provisional','finalized','corrected')),
  publication_status text not null default 'unpublished'
    check (publication_status in ('unpublished','published')),
  opening_available_paise bigint not null default 0,
  reserve_fund_paise bigint not null default 0,
  maintenance_per_flat_paise bigint,
  net_collectible_maintenance_paise bigint not null default 0,
  maintenance_received_paise bigint not null default 0,
  previous_dues_collected_paise bigint not null default 0,
  advance_payments_paise bigint not null default 0,
  other_income_paise bigint not null default 0,
  total_income_paise bigint not null default 0,
  total_expenditure_paise bigint not null default 0,
  monthly_surplus_paise bigint not null default 0,
  closing_available_paise bigint not null default 0,
  fully_paid_flats integer not null default 0,
  partially_paid_flats integer not null default 0,
  unpaid_flats integer not null default 0,
  collection_percentage_basis_points integer not null default 0
    check (collection_percentage_basis_points between 0 and 10000),
  expenditure_categories jsonb not null default '{}'::jsonb,
  published_at timestamptz,
  published_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (apartment_id, billing_month)
);

create table if not exists public.public_expenditure_details (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.public_financial_snapshots(id) on delete cascade,
  transaction_date date not null,
  category text not null,
  description text not null,
  amount_paise bigint not null check (amount_paise >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.public_financial_publication_history (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.public_financial_snapshots(id) on delete cascade,
  action text not null check (action in ('approved','published','corrected','unpublished')),
  action_by uuid,
  action_at timestamptz not null default now(),
  reason text,
  snapshot jsonb not null
);

alter table public.public_financial_snapshots enable row level security;
alter table public.public_expenditure_details enable row level security;
alter table public.public_financial_publication_history enable row level security;

create or replace view public.approved_public_financial_summaries as
select
  id,
  apartment_id,
  billing_month,
  financial_year,
  statement_status,
  opening_available_paise,
  reserve_fund_paise,
  maintenance_per_flat_paise,
  net_collectible_maintenance_paise,
  maintenance_received_paise,
  previous_dues_collected_paise,
  advance_payments_paise,
  other_income_paise,
  total_income_paise,
  total_expenditure_paise,
  monthly_surplus_paise,
  closing_available_paise,
  fully_paid_flats,
  partially_paid_flats,
  unpaid_flats,
  collection_percentage_basis_points,
  expenditure_categories,
  published_at
from public.public_financial_snapshots
where publication_status = 'published';

create or replace view public.approved_public_expenditure_details as
select
  d.id,
  d.snapshot_id,
  d.transaction_date,
  d.category,
  d.description,
  d.amount_paise
from public.public_expenditure_details d
join public.public_financial_snapshots s on s.id = d.snapshot_id
where s.publication_status = 'published';

grant select on public.approved_public_financial_summaries to anon, authenticated;
grant select on public.approved_public_expenditure_details to anon, authenticated;

comment on view public.approved_public_financial_summaries is
  'Anonymous-safe aggregate view; no resident, bank, UPI or private transaction data.';
comment on view public.approved_public_expenditure_details is
  'Anonymous-safe approved expenditure rows with no vendor or employee identifiers.';

create table public.apartments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  maintenance_rate_paise bigint check (maintenance_rate_paise >= 0),
  created_at timestamptz not null default now()
);

create table public.apartment_memberships (
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('super_admin','admin','treasurer','committee','viewer')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (apartment_id, user_id)
);

create or replace function public.has_apartment_role(
  target_apartment_id uuid,
  allowed_roles text[]
) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.apartment_memberships membership
    where membership.apartment_id = target_apartment_id
      and membership.user_id = (select auth.uid())
      and membership.is_active
      and membership.role = any(allowed_roles)
  );
$$;

create table public.apartment_flats (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  flat_number text not null,
  floor_number smallint not null check (floor_number between 1 and 5),
  monthly_rate_paise bigint check (monthly_rate_paise >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (apartment_id, flat_number),
  unique (apartment_id, id)
);

create table public.flat_residents (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  flat_id uuid not null,
  resident_name text not null,
  phone text,
  email text,
  starts_on date not null,
  ends_on date,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (apartment_id, flat_id) references public.apartment_flats(apartment_id, id) on delete restrict
);

create unique index flat_residents_one_current_resident
  on public.flat_residents(flat_id) where ends_on is null;

create table public.maintenance_bills (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  flat_id uuid not null,
  billing_month date not null check (extract(day from billing_month) = 1),
  billed_amount_paise bigint not null check (billed_amount_paise >= 0),
  previous_dues_paise bigint not null default 0 check (previous_dues_paise >= 0),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (flat_id, billing_month),
  unique (apartment_id, id),
  foreign key (apartment_id, flat_id) references public.apartment_flats(apartment_id, id) on delete restrict
);

create table public.maintenance_payments (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  flat_id uuid not null,
  received_amount_paise bigint not null check (received_amount_paise > 0),
  received_at timestamptz not null,
  payment_mode text not null check (payment_mode in ('cash','upi','bank_transfer','cheque','other')),
  transaction_reference text,
  receipt_number text not null,
  status text not null default 'pending_verification'
    check (status in ('pending_verification','verified','rejected')),
  payment_proof_document_id uuid,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (apartment_id, receipt_number),
  unique (apartment_id, id),
  foreign key (apartment_id, flat_id) references public.apartment_flats(apartment_id, id) on delete restrict
);

create table public.maintenance_payment_allocations (
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  payment_id uuid not null references public.maintenance_payments(id) on delete restrict,
  bill_id uuid not null references public.maintenance_bills(id) on delete restrict,
  amount_paise bigint not null check (amount_paise > 0),
  created_at timestamptz not null default now(),
  primary key (payment_id, bill_id),
  foreign key (apartment_id, payment_id) references public.maintenance_payments(apartment_id, id) on delete restrict,
  foreign key (apartment_id, bill_id) references public.maintenance_bills(apartment_id, id) on delete restrict
);

create index maintenance_bills_flat_month_idx
  on public.maintenance_bills(flat_id, billing_month);
create index maintenance_payments_flat_received_idx
  on public.maintenance_payments(flat_id, received_at);

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  full_name text not null,
  role_title text not null,
  contact_information text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (apartment_id, id)
);

create table public.staff_monthly_commitments (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  staff_id uuid not null,
  salary_month date not null check (extract(day from salary_month) = 1),
  committed_amount_paise bigint not null check (committed_amount_paise >= 0),
  advance_deduction_paise bigint not null default 0 check (advance_deduction_paise >= 0),
  created_at timestamptz not null default now(),
  unique (staff_id, salary_month),
  unique (apartment_id, id),
  check (advance_deduction_paise <= committed_amount_paise),
  foreign key (apartment_id, staff_id) references public.staff(apartment_id, id) on delete restrict
);

create table public.assets_and_contracts (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  asset_name text not null,
  service_provider text,
  provider_contact text,
  contract_amount_paise bigint check (contract_amount_paise >= 0),
  starts_on date,
  expires_on date,
  service_schedule text,
  renewal_reminders_days integer[] not null default array[30,15,7],
  status text not null default 'active' check (status in ('active','expired','cancelled')),
  created_at timestamptz not null default now(),
  check (expires_on is null or starts_on is null or expires_on >= starts_on),
  unique (apartment_id, id)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  category text not null,
  expense_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  recipient text not null,
  payment_mode text not null check (payment_mode in ('cash','upi','bank_transfer','cheque','other')),
  account_reference text,
  description text not null,
  bill_available boolean not null,
  bill_number text,
  bill_date date,
  no_bill_reason text,
  approval_status text not null default 'draft'
    check (approval_status in ('draft','review','approved','rejected')),
  public_visibility text not null default 'private'
    check (public_visibility in ('private','approved_for_publication')),
  staff_id uuid,
  staff_payment_type text check (
    staff_payment_type is null
    or staff_payment_type in ('salary','festival_mamulu','festival_bonus','advance_salary','overtime','other_allowance')
  ),
  salary_month date,
  festival_name text,
  contract_id uuid,
  tanker_quantity numeric(10,2) check (tanker_quantity is null or tanker_quantity > 0),
  tanker_count integer check (tanker_count is null or tanker_count > 0),
  tanker_supplier text,
  recipient_acknowledged_at timestamptz,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (apartment_id, id),
  check (bill_available or nullif(trim(no_bill_reason), '') is not null),
  check (
    category <> 'water_tanker'
    or (tanker_quantity is not null and tanker_count is not null and nullif(trim(tanker_supplier), '') is not null)
  ),
  check (
    category not in ('staff_salary','salary_advance','overtime','staff_allowance')
    or (staff_id is not null and salary_month is not null)
  ),
  check (salary_month is null or extract(day from salary_month) = 1),
  check (
    category not in ('staff_salary','salary_advance','overtime','staff_allowance','festival_mamulu')
    or staff_payment_type is not null
  ),
  check (
    category <> 'festival_mamulu'
    or (nullif(trim(festival_name), '') is not null and nullif(trim(recipient), '') is not null)
  ),
  check (
    staff_payment_type not in ('festival_mamulu','festival_bonus')
    or nullif(trim(festival_name), '') is not null
  ),
  check (category <> 'amc' or contract_id is not null),
  foreign key (apartment_id, staff_id) references public.staff(apartment_id, id) on delete restrict,
  foreign key (apartment_id, contract_id) references public.assets_and_contracts(apartment_id, id) on delete restrict
);

create table public.other_income (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  received_at timestamptz not null,
  amount_paise bigint not null check (amount_paise > 0),
  source_description text not null,
  approval_status text not null default 'review'
    check (approval_status in ('review','approved','rejected')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.financial_ledger (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  source_type text not null check (source_type in ('maintenance_payment','expense','other_income','reversal')),
  source_id uuid not null,
  transaction_date date not null,
  direction text not null check (direction in ('credit','debit')),
  category text not null,
  amount_paise bigint not null check (amount_paise > 0),
  reversal_of uuid,
  created_at timestamptz not null default now(),
  unique (source_type, source_id),
  unique (apartment_id, id),
  foreign key (apartment_id, reversal_of) references public.financial_ledger(apartment_id, id) on delete restrict,
  check ((source_type = 'reversal') = (reversal_of is not null))
);

create index financial_ledger_apartment_date_idx
  on public.financial_ledger(apartment_id, transaction_date);

create table public.financial_reversals (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  ledger_entry_id uuid not null,
  reason text not null check (nullif(trim(reason), '') is not null),
  approval_status text not null default 'review'
    check (approval_status in ('review','approved','rejected')),
  requested_by uuid not null default auth.uid() references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (ledger_entry_id),
  foreign key (apartment_id, ledger_entry_id) references public.financial_ledger(apartment_id, id) on delete restrict
);

create table public.apartment_documents (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  storage_path text not null unique,
  public_storage_path text,
  document_type text not null,
  expense_id uuid,
  payment_id uuid,
  contract_id uuid,
  is_sanitized_public_copy boolean not null default false,
  uploaded_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (not is_sanitized_public_copy or public_storage_path is not null),
  unique (apartment_id, id),
  foreign key (apartment_id, expense_id) references public.expenses(apartment_id, id) on delete cascade,
  foreign key (apartment_id, payment_id) references public.maintenance_payments(apartment_id, id) on delete cascade,
  foreign key (apartment_id, contract_id) references public.assets_and_contracts(apartment_id, id) on delete cascade
);

alter table public.maintenance_payments
  add constraint maintenance_payment_proof_document_fk
  foreign key (apartment_id, payment_proof_document_id)
  references public.apartment_documents(apartment_id, id) on delete restrict;

create table public.apartment_audit_log (
  id bigint generated always as identity primary key,
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  table_name text not null,
  record_id uuid,
  action text not null,
  actor_id uuid default auth.uid() references auth.users(id),
  changed_at timestamptz not null default now(),
  old_record jsonb,
  new_record jsonb
);

create table public.financial_publications (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  billing_month date not null check (extract(day from billing_month) = 1),
  workflow_status text not null default 'draft'
    check (workflow_status in ('draft','review','approved','published')),
  version integer not null default 1 check (version > 0),
  opening_balance_paise bigint not null default 0,
  reserve_fund_paise bigint not null default 0,
  correction_reason text,
  created_by uuid not null default auth.uid() references auth.users(id),
  approved_by uuid references auth.users(id),
  published_by uuid references auth.users(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (apartment_id, billing_month, version),
  unique (apartment_id, id),
  check (opening_balance_paise >= 0 and reserve_fund_paise >= 0),
  check (version = 1 or nullif(trim(correction_reason), '') is not null)
);

create table public.public_expense_disclosures (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  publication_id uuid not null,
  expense_id uuid not null,
  public_description text not null check (nullif(trim(public_description), '') is not null),
  approval_status text not null default 'review'
    check (approval_status in ('review','approved','rejected')),
  created_by uuid not null default auth.uid() references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (publication_id, expense_id),
  foreign key (apartment_id, publication_id) references public.financial_publications(apartment_id, id) on delete cascade,
  foreign key (apartment_id, expense_id) references public.expenses(apartment_id, id) on delete restrict
);

create table public.financial_publication_history (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.financial_publications(id) on delete restrict,
  action text not null check (action in ('draft','review','approved','published','corrected','unpublished')),
  reason text,
  actor_id uuid default auth.uid() references auth.users(id),
  action_at timestamptz not null default now(),
  snapshot jsonb not null
);

create or replace function public.validate_publication_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.created_by is distinct from (select auth.uid()) then
      raise exception 'Statement creator must be the authenticated user.';
    end if;
    if new.workflow_status <> 'draft' then
      raise exception 'A financial statement must start as a draft.';
    end if;
    return new;
  end if;
  if new.created_by is distinct from old.created_by then
    raise exception 'Statement creator cannot be changed.';
  end if;
  if old.workflow_status = 'published' then
    raise exception 'Published statements are immutable. Publish a new correction version.';
  end if;
  if old.workflow_status = new.workflow_status then
    if old.workflow_status = 'approved'
      and (to_jsonb(new) - array['updated_at']) is distinct from (to_jsonb(old) - array['updated_at']) then
      raise exception 'Approved statement values are immutable until publication.';
    end if;
    return new;
  end if;
  if old.workflow_status = 'draft' and new.workflow_status = 'review' then
    return new;
  end if;
  if old.workflow_status = 'review' and new.workflow_status = 'approved' then
    if new.approved_by is distinct from (select auth.uid())
      or new.approved_by = new.created_by then
      raise exception 'Approval must be performed by a different authorized user.';
    end if;
    new.approved_at := coalesce(new.approved_at, now());
    return new;
  end if;
  if old.workflow_status = 'approved' and new.workflow_status = 'published' then
    if (to_jsonb(new) - array['workflow_status','published_by','published_at','updated_at'])
      is distinct from (to_jsonb(old) - array['workflow_status','published_by','published_at','updated_at']) then
      raise exception 'Approved statement values cannot change during publication.';
    end if;
    if new.published_by is distinct from (select auth.uid())
      or new.published_by = new.approved_by then
      raise exception 'Publication must be performed by a different authorized user.';
    end if;
    new.published_at := coalesce(new.published_at, now());
    return new;
  end if;
  raise exception 'Invalid financial publication workflow transition.';
end;
$$;

create trigger financial_publication_transition_guard
before insert or update on public.financial_publications
for each row execute function public.validate_publication_transition();

create or replace function public.record_publication_history()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.financial_publication_history (publication_id, action, actor_id, snapshot)
  values (
    new.id,
    case when tg_op = 'INSERT' then 'draft' else new.workflow_status end,
    auth.uid(),
    to_jsonb(new)
  );
  return new;
end;
$$;

create trigger financial_publication_history_entry
after insert or update of workflow_status on public.financial_publications
for each row execute function public.record_publication_history();

create or replace function public.post_maintenance_payment_to_ledger()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  bill_record record;
  remaining_paise bigint;
  allocation_paise bigint;
begin
  if new.status = 'verified' and (tg_op = 'INSERT' or old.status <> 'verified') then
    if tg_op = 'INSERT' then
      raise exception 'Maintenance payments must be verified by a second authorized user.';
    end if;
    if new.verified_by is distinct from (select auth.uid())
      or new.created_by = new.verified_by then
      raise exception 'The verifying user must be authorized and different from the recorder.';
    end if;
    insert into public.financial_ledger (
      apartment_id, source_type, source_id, transaction_date, direction, category, amount_paise
    ) values (
      new.apartment_id, 'maintenance_payment', new.id, new.received_at::date,
      'credit', 'maintenance', new.received_amount_paise
    ) on conflict (source_type, source_id) do nothing;

    remaining_paise := new.received_amount_paise;
    for bill_record in
      select bill.id,
        bill.billed_amount_paise - coalesce((
          select sum(allocation.amount_paise)
          from public.maintenance_payment_allocations allocation
          join public.maintenance_payments payment on payment.id = allocation.payment_id
          where allocation.bill_id = bill.id and payment.status = 'verified'
        ), 0) as due_paise
      from public.maintenance_bills bill
      where bill.flat_id = new.flat_id and bill.apartment_id = new.apartment_id
        and bill.billed_amount_paise > coalesce((
          select sum(allocation.amount_paise)
          from public.maintenance_payment_allocations allocation
          join public.maintenance_payments payment on payment.id = allocation.payment_id
          where allocation.bill_id = bill.id and payment.status = 'verified'
        ), 0)
      order by bill.billing_month, bill.id
      for update of bill
    loop
      exit when remaining_paise = 0;
      allocation_paise := least(remaining_paise, bill_record.due_paise);
      insert into public.maintenance_payment_allocations (apartment_id, payment_id, bill_id, amount_paise)
      values (new.apartment_id, new.id, bill_record.id, allocation_paise)
      on conflict (payment_id, bill_id) do nothing;
      remaining_paise := remaining_paise - allocation_paise;
    end loop;
  end if;
  return new;
end;
$$;

create or replace function public.prevent_verified_payment_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.created_by is distinct from (select auth.uid()) then
      raise exception 'Payment recorder must be the authenticated user.';
    end if;
    return new;
  end if;
  if old.status = 'verified' then
    raise exception 'Verified receipts are immutable. Record an approved reversal instead.';
  end if;
  if tg_op = 'UPDATE' and new.created_by is distinct from old.created_by then
    raise exception 'Payment recorder cannot be changed.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger verified_payment_immutable
before insert or update or delete on public.maintenance_payments
for each row execute function public.prevent_verified_payment_mutation();

create trigger maintenance_payment_ledger_posting
after insert or update of status on public.maintenance_payments
for each row execute function public.post_maintenance_payment_to_ledger();

create or replace function public.post_approved_financial_record_to_ledger()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  record_category text;
  record_amount bigint;
  record_date date;
  record_apartment_id uuid;
begin
  if new.approval_status <> 'approved'
    or (tg_op = 'UPDATE' and old.approval_status = 'approved') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'Financial records require independent approval.';
  end if;
  if new.approved_by is distinct from (select auth.uid())
    or new.created_by = new.approved_by then
    raise exception 'The approving user must be authorized and different from the recorder.';
  end if;
  if tg_table_name = 'expenses' then
    if not new.bill_available
      and (new.recipient_acknowledged_at is null
        or not public.has_apartment_role(new.apartment_id, array['super_admin','admin','committee'])) then
      raise exception 'No-bill vouchers require recipient acknowledgement and committee approval.';
    end if;
    if not public.has_apartment_role(new.apartment_id, array['super_admin','admin','treasurer','committee']) then
      raise exception 'Not authorized to approve expenses.';
    end if;
  end if;

  if tg_table_name = 'expenses' then
    record_category := new.category;
    record_amount := new.amount_paise;
    record_date := new.expense_date;
  else
    record_category := 'other_income';
    record_amount := new.amount_paise;
    record_date := new.received_at::date;
  end if;
  record_apartment_id := new.apartment_id;

  insert into public.financial_ledger (
    apartment_id, source_type, source_id, transaction_date, direction, category, amount_paise
  ) values (
    record_apartment_id,
    case when tg_table_name = 'expenses' then 'expense' else 'other_income' end,
    new.id,
    record_date,
    case when tg_table_name = 'expenses' then 'debit' else 'credit' end,
    record_category,
    record_amount
  ) on conflict (source_type, source_id) do nothing;

  return new;
end;
$$;

create trigger expense_ledger_posting
after insert or update of approval_status on public.expenses
for each row execute function public.post_approved_financial_record_to_ledger();
create trigger other_income_ledger_posting
after insert or update of approval_status on public.other_income
for each row execute function public.post_approved_financial_record_to_ledger();

create or replace function public.prevent_approved_record_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.created_by is distinct from (select auth.uid()) then
      raise exception 'Record creator must be the authenticated user.';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.approval_status = 'approved' then
      raise exception 'Approved accounting records are immutable. Record an approved reversal instead.';
    end if;
    return old;
  end if;
  if old.approval_status = 'approved' then
    raise exception 'Approved accounting records are immutable. Record an approved reversal instead.';
  end if;
  if tg_op = 'UPDATE' and new.created_by is distinct from old.created_by then
    raise exception 'Record creator cannot be changed.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger approved_expense_immutable
before insert or update or delete on public.expenses
for each row execute function public.prevent_approved_record_mutation();
create trigger approved_other_income_immutable
before insert or update or delete on public.other_income
for each row execute function public.prevent_approved_record_mutation();

create or replace function public.post_approved_reversal_to_ledger()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  original_entry public.financial_ledger%rowtype;
begin
  if new.approval_status <> 'approved'
    or (tg_op = 'UPDATE' and old.approval_status = 'approved') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'Reversals require independent approval.';
  end if;
  if new.approved_by is distinct from (select auth.uid())
    or new.requested_by = new.approved_by then
    raise exception 'The approving user must be authorized and different from the requester.';
  end if;

  select * into strict original_entry
  from public.financial_ledger
  where id = new.ledger_entry_id and apartment_id = new.apartment_id;

  insert into public.financial_ledger (
    apartment_id, source_type, source_id, transaction_date, direction,
    category, amount_paise, reversal_of
  ) values (
    original_entry.apartment_id, 'reversal', new.id, current_date,
    case when original_entry.direction = 'credit' then 'debit' else 'credit' end,
    original_entry.category, original_entry.amount_paise, original_entry.id
  ) on conflict (source_type, source_id) do nothing;

  return new;
end;
$$;

create trigger reversal_ledger_posting
after insert or update of approval_status on public.financial_reversals
for each row execute function public.post_approved_reversal_to_ledger();

create or replace function public.prevent_reversal_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.requested_by is distinct from (select auth.uid()) then
      raise exception 'Reversal requester must be the authenticated user.';
    end if;
    return new;
  end if;
  if old.approval_status = 'approved' then
    raise exception 'Approved reversals are immutable.';
  end if;
  if new.requested_by is distinct from old.requested_by then
    raise exception 'Reversal requester cannot be changed.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger reversal_request_immutable
before insert or update or delete on public.financial_reversals
for each row execute function public.prevent_reversal_mutation();

create or replace function public.validate_public_expense_disclosure()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.created_by is distinct from (select auth.uid())
      or new.approval_status <> 'review' then
      raise exception 'Public expense disclosures must be submitted for independent review.';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.approval_status = 'approved' then
      raise exception 'Approved public descriptions are immutable.';
    end if;
    return old;
  end if;
  if old.approval_status = 'approved' then
    raise exception 'Approved public descriptions are immutable.';
  end if;
  if new.created_by is distinct from old.created_by then
    raise exception 'Disclosure creator cannot be changed.';
  end if;
  if new.approval_status = 'approved' and old.approval_status <> 'approved' then
    if new.approved_by is distinct from (select auth.uid())
      or new.approved_by = new.created_by
      or not public.has_apartment_role(new.apartment_id, array['super_admin','admin','committee']) then
      raise exception 'Public disclosure approval requires an independent committee reviewer.';
    end if;
  end if;
  return new;
end;
$$;

create trigger public_expense_disclosure_review
before insert or update or delete on public.public_expense_disclosures
for each row execute function public.validate_public_expense_disclosure();

create or replace function public.generate_monthly_maintenance_bills(
  target_apartment_id uuid,
  target_month date
) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  created_count integer;
  bill_record record;
  advance_record record;
  remaining_bill_paise bigint;
  allocation_paise bigint;
begin
  if extract(day from target_month) <> 1 then
    raise exception 'Billing month must be the first day of a month.';
  end if;
  if not public.has_apartment_role(target_apartment_id, array['super_admin','admin','treasurer']) then
    raise exception 'Not authorized to generate maintenance bills.';
  end if;

  insert into public.maintenance_bills (
    apartment_id, flat_id, billing_month, billed_amount_paise, previous_dues_paise, created_by
  )
  select
    flat.apartment_id,
    flat.id,
    target_month,
    coalesce(flat.monthly_rate_paise, apartment.maintenance_rate_paise),
    coalesce((
      select sum(greatest(bill.billed_amount_paise - coalesce((
        select sum(allocation.amount_paise)
        from public.maintenance_payment_allocations allocation
        join public.maintenance_payments payment on payment.id = allocation.payment_id
        where allocation.bill_id = bill.id and payment.status = 'verified'
      ), 0), 0))
      from public.maintenance_bills bill
      where bill.flat_id = flat.id and bill.billing_month < target_month
    ), 0),
    auth.uid()
  from public.apartment_flats flat
  join public.apartments apartment on apartment.id = flat.apartment_id
  where flat.apartment_id = target_apartment_id
    and flat.is_active
    and coalesce(flat.monthly_rate_paise, apartment.maintenance_rate_paise) is not null
  on conflict (flat_id, billing_month) do nothing;

  get diagnostics created_count = row_count;

  for bill_record in
    select bill.id, bill.flat_id,
      bill.billed_amount_paise - coalesce((
        select sum(allocation.amount_paise)
        from public.maintenance_payment_allocations allocation
        join public.maintenance_payments payment on payment.id = allocation.payment_id
        where allocation.bill_id = bill.id and payment.status = 'verified'
      ), 0) as due_paise
    from public.maintenance_bills bill
    where bill.apartment_id = target_apartment_id and bill.billing_month = target_month
    order by bill.flat_id, bill.id
    for update of bill
  loop
    remaining_bill_paise := bill_record.due_paise;
    for advance_record in
      select payment.id,
        payment.received_amount_paise - coalesce(sum(allocation.amount_paise), 0) as advance_paise
      from public.maintenance_payments payment
      left join public.maintenance_payment_allocations allocation on allocation.payment_id = payment.id
      where payment.apartment_id = target_apartment_id
        and payment.flat_id = bill_record.flat_id
        and payment.status = 'verified'
      group by payment.id, payment.received_amount_paise, payment.received_at
      having payment.received_amount_paise > coalesce(sum(allocation.amount_paise), 0)
      order by payment.received_at, payment.id
    loop
      exit when remaining_bill_paise = 0;
      allocation_paise := least(remaining_bill_paise, advance_record.advance_paise);
      insert into public.maintenance_payment_allocations (apartment_id, payment_id, bill_id, amount_paise)
      values (target_apartment_id, advance_record.id, bill_record.id, allocation_paise)
      on conflict (payment_id, bill_id) do nothing;
      remaining_bill_paise := remaining_bill_paise - allocation_paise;
    end loop;
  end loop;

  return created_count;
end;
$$;

create or replace function public.approved_public_accounting_summaries()
returns table (
  apartment_id uuid,
  billing_month date,
  opening_available_paise bigint,
  maintenance_received_paise bigint,
  other_income_paise bigint,
  total_income_paise bigint,
  total_expenditure_paise bigint,
  monthly_surplus_paise bigint,
  closing_available_paise bigint,
  reserve_fund_paise bigint,
  expenditure_categories jsonb,
  published_at timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  select
    publication.apartment_id,
    publication.billing_month,
    publication.opening_balance_paise,
    coalesce(sum(ledger.amount_paise) filter (
      where ledger.direction = 'credit' and ledger.category = 'maintenance'
    ), 0)::bigint,
    coalesce(sum(ledger.amount_paise) filter (
      where ledger.direction = 'credit' and ledger.category <> 'maintenance'
    ), 0)::bigint,
    coalesce(sum(ledger.amount_paise) filter (where ledger.direction = 'credit'), 0)::bigint,
    coalesce(sum(ledger.amount_paise) filter (where ledger.direction = 'debit'), 0)::bigint,
    (coalesce(sum(ledger.amount_paise) filter (where ledger.direction = 'credit'), 0)
      - coalesce(sum(ledger.amount_paise) filter (where ledger.direction = 'debit'), 0))::bigint,
    (publication.opening_balance_paise
      + coalesce(sum(ledger.amount_paise) filter (where ledger.direction = 'credit'), 0)
      - coalesce(sum(ledger.amount_paise) filter (where ledger.direction = 'debit'), 0))::bigint,
    publication.reserve_fund_paise,
    coalesce((
      select jsonb_object_agg(category_totals.category, category_totals.amount_paise)
      from (
        select category, sum(amount_paise)::bigint as amount_paise
        from public.financial_ledger
        where apartment_id = publication.apartment_id
          and date_trunc('month', transaction_date)::date = publication.billing_month
          and direction = 'debit'
        group by category
      ) category_totals
    ), '{}'::jsonb),
    publication.published_at
  from public.financial_publications publication
  left join public.financial_ledger ledger
    on ledger.apartment_id = publication.apartment_id
    and date_trunc('month', ledger.transaction_date)::date = publication.billing_month
  where publication.workflow_status = 'published'
    and publication.version = (
      select max(current_publication.version)
      from public.financial_publications current_publication
      where current_publication.apartment_id = publication.apartment_id
        and current_publication.billing_month = publication.billing_month
        and current_publication.workflow_status = 'published'
    )
  group by publication.id
$$;

create or replace function public.approved_public_accounting_expenditure()
returns table (
  apartment_id uuid,
  billing_month date,
  transaction_date date,
  category text,
  description text,
  amount_paise bigint
)
language sql stable security definer
set search_path = ''
as $$
  select
    ledger.apartment_id,
    date_trunc('month', ledger.transaction_date)::date,
    ledger.transaction_date,
    ledger.category,
    coalesce(disclosure.public_description, 'Approved apartment expenditure'),
    ledger.amount_paise
  from public.financial_ledger ledger
  join public.financial_publications publication
    on publication.apartment_id = ledger.apartment_id
    and publication.billing_month = date_trunc('month', ledger.transaction_date)::date
    and publication.workflow_status = 'published'
    and publication.version = (
      select max(current_publication.version)
      from public.financial_publications current_publication
      where current_publication.apartment_id = ledger.apartment_id
        and current_publication.billing_month = date_trunc('month', ledger.transaction_date)::date
        and current_publication.workflow_status = 'published'
    )
  left join public.expenses expense
    on ledger.source_type = 'expense' and expense.id = ledger.source_id
  left join public.public_expense_disclosures disclosure
    on disclosure.expense_id = expense.id
    and disclosure.publication_id = publication.id
    and disclosure.approval_status = 'approved'
  where ledger.direction = 'debit'
$$;

create view public.admin_flat_residents
with (security_invoker = true)
as
select
  flat.apartment_id,
  flat.id as flat_id,
  flat.flat_number,
  flat.floor_number,
  coalesce(flat.monthly_rate_paise, apartment.maintenance_rate_paise) as monthly_rate_paise,
  flat.is_active,
  resident.resident_name,
  resident.phone,
  resident.email
from public.apartment_flats flat
join public.apartments apartment on apartment.id = flat.apartment_id
left join public.flat_residents resident
  on resident.flat_id = flat.id and resident.ends_on is null;

create view public.admin_maintenance_register
with (security_invoker = true)
as
select
  bill.apartment_id,
  bill.id as bill_id,
  bill.flat_id,
  flat.flat_number,
  resident.resident_name,
  bill.billing_month,
  bill.billed_amount_paise as expected_amount_paise,
  coalesce(previous_dues.amount_paise, 0)::bigint as previous_dues_paise,
  coalesce(payment_totals.amount_received_paise, 0)::bigint as amount_received_paise,
  payment_totals.last_received_at,
  payment_totals.payment_modes,
  payment_totals.transaction_references,
  payment_totals.receipt_numbers,
  payment_totals.payment_proof_document_ids,
  bill.billed_amount_paise + coalesce(previous_dues.amount_paise, 0)::bigint
    - coalesce(payment_totals.amount_received_paise, 0)::bigint as displayed_outstanding_paise,
  greatest(total_due.total_outstanding_paise, 0)::bigint as total_outstanding_paise,
  case
    when coalesce(payment_totals.amount_received_paise, 0) > bill.billed_amount_paise then 'advance'
    when coalesce(payment_totals.amount_received_paise, 0) = bill.billed_amount_paise then 'fully_paid'
    when coalesce(payment_totals.amount_received_paise, 0) > 0 then 'partially_paid'
    else 'unpaid'
  end as received_status
from public.maintenance_bills bill
join public.apartment_flats flat on flat.id = bill.flat_id
left join public.flat_residents resident
  on resident.flat_id = flat.id
  and resident.starts_on <= bill.billing_month + interval '1 month' - interval '1 day'
  and (resident.ends_on is null or resident.ends_on >= bill.billing_month)
left join lateral (
  select sum(greatest(prior_bill.billed_amount_paise - coalesce((
    select sum(allocation.amount_paise)
    from public.maintenance_payment_allocations allocation
    join public.maintenance_payments payment
      on payment.id = allocation.payment_id and payment.status = 'verified'
    where allocation.bill_id = prior_bill.id
  ), 0), 0)) as amount_paise
  from public.maintenance_bills prior_bill
  where prior_bill.flat_id = bill.flat_id and prior_bill.billing_month < bill.billing_month
) previous_dues on true
left join lateral (
  select
    sum(allocation.amount_paise)::bigint as amount_received_paise,
    max(payment.received_at) as last_received_at,
    string_agg(distinct payment.payment_mode, ', ' order by payment.payment_mode) as payment_modes,
    string_agg(distinct payment.transaction_reference, ', ') as transaction_references,
    string_agg(distinct payment.receipt_number, ', ') as receipt_numbers,
    string_agg(distinct payment.payment_proof_document_id::text, ', ') as payment_proof_document_ids
  from public.maintenance_payment_allocations allocation
  join public.maintenance_payments payment
    on payment.id = allocation.payment_id and payment.status = 'verified'
  where allocation.bill_id = bill.id
) payment_totals on true
left join lateral (
  select sum(greatest(current_bill.billed_amount_paise - coalesce((
    select sum(allocation.amount_paise)
    from public.maintenance_payment_allocations allocation
    join public.maintenance_payments payment
      on payment.id = allocation.payment_id and payment.status = 'verified'
    where allocation.bill_id = current_bill.id
  ), 0), 0)) as total_outstanding_paise
  from public.maintenance_bills current_bill
  where current_bill.flat_id = bill.flat_id
) total_due on true;

create or replace function public.write_apartment_audit_entry()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  old_data jsonb;
  new_data jsonb;
  apartment_key uuid;
begin
  old_data := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  new_data := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  apartment_key := coalesce(
    nullif(new_data ->> 'apartment_id', '')::uuid,
    nullif(old_data ->> 'apartment_id', '')::uuid
  );
  insert into public.apartment_audit_log (
    apartment_id, table_name, record_id, action, actor_id, old_record, new_record
  ) values (
    apartment_key,
    tg_table_name,
    coalesce(
      nullif(new_data ->> 'id', '')::uuid,
      nullif(new_data ->> 'payment_id', '')::uuid,
      nullif(old_data ->> 'id', '')::uuid,
      nullif(old_data ->> 'payment_id', '')::uuid
    ),
    lower(tg_op),
    auth.uid(),
    old_data,
    new_data
  );
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'apartment_flats','flat_residents','maintenance_bills','maintenance_payments',
    'maintenance_payment_allocations','staff','staff_monthly_commitments',
    'assets_and_contracts','expenses','other_income','financial_ledger','apartment_documents',
    'financial_reversals','financial_publications','public_expense_disclosures'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.write_apartment_audit_entry()',
      table_name || '_audit',
      table_name
    );
  end loop;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'apartments','apartment_memberships','apartment_flats','flat_residents',
    'maintenance_bills','maintenance_payments','maintenance_payment_allocations',
    'staff','staff_monthly_commitments','assets_and_contracts','expenses','other_income','financial_ledger',
    'financial_reversals','apartment_documents','public_expense_disclosures','apartment_audit_log',
    'financial_publications','financial_publication_history'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
  end loop;
end;
$$;

create policy "Apartment members read apartment" on public.apartments
  for select to authenticated using (public.has_apartment_role(id, array['super_admin','admin','treasurer','committee','viewer']));
create policy "Apartment administrators manage memberships" on public.apartment_memberships
  for select to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin']));
create policy "Apartment members manage flats" on public.apartment_flats
  for all to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']))
  with check (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']));
create policy "Apartment administrators access residents" on public.flat_residents
  for all to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']))
  with check (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']));
create policy "Apartment administrators access bills" on public.maintenance_bills
  for select to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer','committee']));
create policy "Apartment finance staff access payments" on public.maintenance_payments
  for all to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']))
  with check (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']));
create policy "Apartment finance staff access allocations" on public.maintenance_payment_allocations
  for select to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']));

create policy "Apartment finance staff manage salary commitments" on public.staff_monthly_commitments
  for all to authenticated
  using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']))
  with check (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']));
create policy "Committee reviews no-bill expenses" on public.expenses
  for update to authenticated
  using (public.has_apartment_role(apartment_id, array['super_admin','admin','committee']))
  with check (public.has_apartment_role(apartment_id, array['super_admin','admin','committee']));

do $$
declare
  table_name text;
begin
  foreach table_name in array array['staff','assets_and_contracts','expenses','other_income','financial_reversals','apartment_documents','public_expense_disclosures'] loop
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.has_apartment_role(apartment_id, array[''super_admin'',''admin'',''treasurer''])) with check (public.has_apartment_role(apartment_id, array[''super_admin'',''admin'',''treasurer'']))',
      'Apartment finance staff manage ' || table_name,
      table_name
    );
  end loop;
end;
$$;

create policy "Finance team reads ledger" on public.financial_ledger
  for select to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer','committee']));
create policy "Apartment administrators read audit log" on public.apartment_audit_log
  for select to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin']));
create policy "Finance team manages publications" on public.financial_publications
  for all to authenticated using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']))
  with check (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']));
create policy "Finance team reads publication history" on public.financial_publication_history
  for select to authenticated using (exists (
    select 1 from public.financial_publications publication
    where publication.id = publication_id
      and public.has_apartment_role(publication.apartment_id, array['super_admin','admin','treasurer','committee'])
  ));

grant select on public.admin_flat_residents, public.admin_maintenance_register to authenticated;
grant select on public.apartments, public.apartment_memberships, public.apartment_flats,
  public.flat_residents, public.maintenance_bills, public.maintenance_payments,
  public.maintenance_payment_allocations, public.staff, public.staff_monthly_commitments,
  public.assets_and_contracts, public.expenses, public.other_income,
  public.financial_ledger, public.financial_reversals, public.apartment_documents,
  public.apartment_audit_log, public.financial_publications,
  public.financial_publication_history, public.public_expense_disclosures to authenticated;
grant insert, update, delete on public.apartment_flats, public.flat_residents,
  public.maintenance_payments, public.staff, public.staff_monthly_commitments,
  public.assets_and_contracts, public.expenses, public.other_income,
  public.financial_reversals, public.apartment_documents, public.financial_publications,
  public.public_expense_disclosures to authenticated;
revoke insert, update, delete on public.financial_ledger, public.apartment_audit_log,
  public.financial_publication_history, public.maintenance_bills,
  public.maintenance_payment_allocations from anon, authenticated;

revoke all on function public.has_apartment_role(uuid, text[]) from public, anon;
grant execute on function public.has_apartment_role(uuid, text[]) to authenticated;
revoke all on public.financial_ledger from anon, authenticated;
grant select on public.financial_ledger to authenticated;
revoke all on function public.generate_monthly_maintenance_bills(uuid, date) from public, anon;
grant execute on function public.generate_monthly_maintenance_bills(uuid, date) to authenticated;
revoke all on function public.approved_public_accounting_summaries() from public, anon, authenticated;
revoke all on function public.approved_public_accounting_expenditure() from public, anon, authenticated;
grant execute on function public.approved_public_accounting_summaries() to anon, authenticated;
grant execute on function public.approved_public_accounting_expenditure() to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'apartment-private-documents',
  'apartment-private-documents',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Apartment admins access private documents"
  on storage.objects for all to authenticated
  using (
    bucket_id = 'apartment-private-documents'
    and public.has_apartment_role(((storage.foldername(name))[1])::uuid, array['super_admin','admin','treasurer'])
  )
  with check (
    bucket_id = 'apartment-private-documents'
    and public.has_apartment_role(((storage.foldername(name))[1])::uuid, array['super_admin','admin','treasurer'])
  );

comment on table public.financial_ledger is
  'Append-only source-of-truth postings. Approved source rows post once by unique source identity; carried dues are not income.';
comment on function public.generate_monthly_maintenance_bills(uuid, date) is
  'Idempotently bills active flats with configured rates; historical dues are displayed separately from current charges.';
comment on table public.apartment_documents is
  'Private storage metadata. Public documents must be separately sanitized copies, never the originals.';

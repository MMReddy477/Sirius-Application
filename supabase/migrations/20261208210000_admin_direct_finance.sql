alter table public.expenses
  drop constraint if exists expenses_approval_status_check,
  add constraint expenses_approval_status_check
    check (approval_status in ('draft','review','approved','rejected','posted'));

create or replace function public.post_approved_financial_record_to_ledger()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  record_category text;
  record_amount bigint;
  record_date date;
begin
  if tg_table_name = 'expenses' then
    if new.approval_status <> 'posted'
      or (tg_op = 'UPDATE' and old.approval_status = 'posted') then
      return new;
    end if;
    if tg_op <> 'UPDATE'
      or old.approval_status not in ('draft','review','rejected')
      or new.created_by is distinct from (select auth.uid())
      or not public.has_apartment_role(new.apartment_id, array['super_admin','admin']) then
      raise exception 'Expenses must be posted directly by an authorized Admin.';
    end if;
    if not new.bill_available and new.recipient_acknowledged_at is null then
      raise exception 'No-bill vouchers require recipient acknowledgement.';
    end if;

    insert into public.financial_ledger (
      apartment_id, source_type, source_id, transaction_date, direction, category, amount_paise
    ) values (
      new.apartment_id, 'expense', new.id, new.expense_date, 'debit', new.category, new.amount_paise
    ) on conflict (source_type, source_id) do nothing;
    return new;
  end if;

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
  record_category := 'other_income';
  record_amount := new.amount_paise;
  record_date := new.received_at::date;
  insert into public.financial_ledger (
    apartment_id, source_type, source_id, transaction_date, direction, category, amount_paise
  ) values (
    new.apartment_id, 'other_income', new.id, record_date, 'credit', record_category, record_amount
  ) on conflict (source_type, source_id) do nothing;
  return new;
end;
$$;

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

  if tg_table_name = 'expenses' then
    if not public.has_apartment_role(old.apartment_id, array['super_admin','admin']) then
      raise exception 'Only an authorized Admin can edit or delete expenses.';
    end if;
    if tg_op = 'DELETE' then
      return old;
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception 'Record creator cannot be changed.';
    end if;
    if new.approval_status is distinct from old.approval_status
      and not (old.approval_status in ('draft','review','rejected') and new.approval_status = 'posted') then
      raise exception 'Expense posting status cannot be changed directly.';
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
  if new.created_by is distinct from old.created_by then
    raise exception 'Record creator cannot be changed.';
  end if;
  return new;
end;
$$;

create or replace function public.sync_expense_ledger_entry()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.financial_ledger
  set transaction_date = new.expense_date,
      category = new.category,
      amount_paise = new.amount_paise
  where apartment_id = new.apartment_id
    and source_type = 'expense'
    and source_id = new.id;
  return new;
end;
$$;

create trigger expense_ledger_sync
after update of category, expense_date, amount_paise on public.expenses
for each row execute function public.sync_expense_ledger_entry();

create or replace function public.delete_admin_expense(target_expense_id uuid)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  expense_record public.expenses%rowtype;
  ledger_entry_id uuid;
begin
  select * into expense_record
  from public.expenses
  where id = target_expense_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Expense not found.';
  end if;
  if not public.has_apartment_role(expense_record.apartment_id, array['super_admin','admin']) then
    raise exception using errcode = '42501', message = 'Only an authorized Admin can delete expenses.';
  end if;
  if exists (
    select 1 from public.public_expense_disclosures
    where apartment_id = expense_record.apartment_id and expense_id = expense_record.id
  ) then
    raise exception using errcode = '55000', message = 'An expense linked to a public statement must be corrected in a new statement version.';
  end if;

  select id into ledger_entry_id
  from public.financial_ledger
  where apartment_id = expense_record.apartment_id
    and source_type = 'expense'
    and source_id = expense_record.id;
  if ledger_entry_id is not null and exists (
    select 1 from public.financial_ledger where reversal_of = ledger_entry_id
  ) then
    raise exception using errcode = '55000', message = 'An expense with a financial correction cannot be deleted.';
  end if;

  delete from public.financial_ledger
  where apartment_id = expense_record.apartment_id
    and source_type = 'expense'
    and source_id = expense_record.id;
  delete from public.expenses
  where apartment_id = expense_record.apartment_id and id = expense_record.id;
  return found;
end;
$$;

revoke all on function public.delete_admin_expense(uuid) from public, anon;
grant execute on function public.delete_admin_expense(uuid) to authenticated;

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
    if new.workflow_status = 'draft' then
      return new;
    end if;
    if new.workflow_status = 'published'
      and public.has_apartment_role(new.apartment_id, array['super_admin','admin']) then
      new.published_by := (select auth.uid());
      new.published_at := coalesce(new.published_at, now());
      return new;
    end if;
    raise exception 'An authorized Admin may publish a statement directly.';
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'Statement creator cannot be changed.';
  end if;
  if old.workflow_status = 'published' then
    raise exception 'Published statements are immutable. Publish a new correction version.';
  end if;
  if new.workflow_status = old.workflow_status then
    return new;
  end if;
  if new.workflow_status = 'published'
    and old.workflow_status in ('draft','review','approved')
    and public.has_apartment_role(new.apartment_id, array['super_admin','admin']) then
    new.published_by := (select auth.uid());
    new.published_at := coalesce(new.published_at, now());
    return new;
  end if;
  raise exception 'An authorized Admin may publish a statement directly.';
end;
$$;

create or replace function public.record_publication_history()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.financial_publication_history (publication_id, action, actor_id, snapshot)
  values (
    new.id,
    new.workflow_status,
    auth.uid(),
    to_jsonb(new)
  );
  return new;
end;
$$;

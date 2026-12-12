alter table public.corpus_fund_collections
  drop constraint if exists corpus_fund_collections_flat_id_billing_month_key;

alter table public.corpus_fund_collections
  add column if not exists remarks text;

create index if not exists corpus_fund_collections_flat_month_idx
  on public.corpus_fund_collections(apartment_id, flat_id, billing_month, received_date desc);

alter table public.corpus_fund_expenses
  add column if not exists expense_category text not null default 'others';

alter table public.corpus_fund_expenses
  drop constraint if exists corpus_fund_expenses_expense_category_check;

alter table public.corpus_fund_expenses
  add constraint corpus_fund_expenses_expense_category_check
  check (expense_category in ('maintenance', 'lift_amc', 'security', 'others'));

drop function if exists public.record_corpus_fund_collection(uuid, uuid, date, date, text);

create function public.record_corpus_fund_collection(
  p_apartment_id uuid,
  p_flat_id uuid,
  p_billing_month date,
  p_received_date date,
  p_amount_paise bigint,
  p_payment_mode text,
  p_remarks text
) returns table(collection_id uuid, amount_paise bigint)
language plpgsql security definer
set search_path = ''
as $$
declare
  flat_area integer;
  rate_paise bigint;
  contribution_paise bigint;
  received_paise numeric;
  created_collection_id uuid;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception 'Only an apartment admin can record Corpus Fund collections.';
  end if;
  if p_billing_month is null
    or extract(day from p_billing_month) <> 1
    or p_received_date is null
    or p_amount_paise is null
    or p_amount_paise <= 0
    or p_payment_mode is null
    or p_payment_mode not in ('upi','bank_transfer','cash')
    or p_remarks is not null and length(btrim(p_remarks)) > 500 then
    raise exception 'Enter a valid Corpus Fund collection amount, date, payment mode, and remarks.';
  end if;

  select flat.area_sq_ft, settings.corpus_rate_paise_per_sq_ft
  into flat_area, rate_paise
  from public.apartment_flats flat
  join public.apartment_settings settings on settings.apartment_id = flat.apartment_id
  where flat.apartment_id = p_apartment_id
    and flat.id = p_flat_id
    and flat.is_active
  for update of flat, settings;
  if not found or flat_area is null or rate_paise is null or rate_paise <= 0 then
    raise exception 'Configure this flat area and a positive Corpus Fund rate in Settings first.';
  end if;

  if rate_paise::numeric * flat_area > 9223372036854775807 then
    raise exception 'The calculated Corpus Fund contribution exceeds the supported amount.';
  end if;
  contribution_paise := rate_paise * flat_area;

  select coalesce(sum(collection.amount_paise), 0)
  into received_paise
  from public.corpus_fund_collections collection
  where collection.apartment_id = p_apartment_id
    and collection.flat_id = p_flat_id
    and collection.billing_month = p_billing_month;

  if received_paise + p_amount_paise::numeric > contribution_paise::numeric then
    raise exception 'The payment exceeds the remaining Corpus Fund contribution for this flat.';
  end if;

  insert into public.corpus_fund_collections (
    apartment_id, flat_id, billing_month, received_date, amount_paise, payment_mode, remarks
  ) values (
    p_apartment_id, p_flat_id, p_billing_month, p_received_date, p_amount_paise, p_payment_mode, nullif(btrim(p_remarks), '')
  )
  returning id into created_collection_id;
  return query select created_collection_id, p_amount_paise;
end;
$$;

drop function if exists public.record_corpus_fund_expense(uuid, date, text, bigint, text);

create function public.record_corpus_fund_expense(
  p_apartment_id uuid,
  p_expense_date date,
  p_description text,
  p_expense_category text,
  p_amount_paise bigint,
  p_payment_mode text
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  created_expense_id uuid;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception 'Only an apartment admin can record Corpus Fund expenses.';
  end if;
  if p_expense_date is null
    or p_description is null
    or length(btrim(p_description)) not between 1 and 200
    or p_expense_category is null
    or p_expense_category not in ('maintenance', 'lift_amc', 'security', 'others')
    or p_amount_paise is null
    or p_amount_paise <= 0
    or p_payment_mode is null
    or p_payment_mode not in ('upi','bank_transfer','cash') then
    raise exception 'Enter a valid Corpus Fund expense category, date, description, amount, and payment mode.';
  end if;

  insert into public.corpus_fund_expenses (
    apartment_id, expense_date, description, expense_category, amount_paise, payment_mode
  ) values (
    p_apartment_id, p_expense_date, btrim(p_description), p_expense_category, p_amount_paise, p_payment_mode
  )
  returning id into created_expense_id;
  return created_expense_id;
end;
$$;

revoke all on function public.record_corpus_fund_collection(uuid, uuid, date, date, bigint, text, text) from public, anon;
grant execute on function public.record_corpus_fund_collection(uuid, uuid, date, date, bigint, text, text) to authenticated;

revoke all on function public.record_corpus_fund_expense(uuid, date, text, text, bigint, text) from public, anon;
grant execute on function public.record_corpus_fund_expense(uuid, date, text, text, bigint, text) to authenticated;

notify pgrst, 'reload schema';

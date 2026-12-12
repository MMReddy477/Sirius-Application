create or replace function public.update_corpus_fund_collection(
  p_apartment_id uuid,
  p_collection_id uuid,
  p_flat_id uuid,
  p_received_date date,
  p_amount_paise bigint,
  p_payment_mode text,
  p_remarks text
) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  existing_collection public.corpus_fund_collections%rowtype;
  flat_area integer;
  rate_paise bigint;
  contribution_paise numeric;
  received_paise numeric;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception using errcode = '42501', message = 'Only an apartment admin can edit Corpus Fund collections.';
  end if;

  select * into existing_collection
  from public.corpus_fund_collections
  where apartment_id = p_apartment_id and id = p_collection_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Corpus Fund collection not found.';
  end if;

  if p_received_date is null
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

  contribution_paise := rate_paise::numeric * flat_area;
  select coalesce(sum(collection.amount_paise), 0)
  into received_paise
  from public.corpus_fund_collections collection
  where collection.apartment_id = p_apartment_id
    and collection.flat_id = p_flat_id
    and collection.billing_month = existing_collection.billing_month
    and collection.id <> p_collection_id;

  if received_paise + p_amount_paise::numeric > contribution_paise then
    raise exception 'The payment exceeds the remaining Corpus Fund contribution for this flat.';
  end if;

  update public.corpus_fund_collections
  set flat_id = p_flat_id,
      received_date = p_received_date,
      amount_paise = p_amount_paise,
      payment_mode = p_payment_mode,
      remarks = nullif(btrim(p_remarks), '')
  where apartment_id = p_apartment_id and id = p_collection_id;
  return found;
end;
$$;

create or replace function public.delete_corpus_fund_collection(
  p_apartment_id uuid,
  p_collection_id uuid
) returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception using errcode = '42501', message = 'Only an apartment admin can delete Corpus Fund collections.';
  end if;

  delete from public.corpus_fund_collections
  where apartment_id = p_apartment_id and id = p_collection_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Corpus Fund collection not found.';
  end if;
  return true;
end;
$$;

create or replace function public.update_corpus_fund_expense(
  p_apartment_id uuid,
  p_expense_id uuid,
  p_expense_date date,
  p_description text,
  p_expense_category text,
  p_amount_paise bigint,
  p_payment_mode text
) returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception using errcode = '42501', message = 'Only an apartment admin can edit Corpus Fund expenses.';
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

  update public.corpus_fund_expenses
  set expense_date = p_expense_date,
      description = btrim(p_description),
      expense_category = p_expense_category,
      amount_paise = p_amount_paise,
      payment_mode = p_payment_mode
  where apartment_id = p_apartment_id and id = p_expense_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Corpus Fund expense not found.';
  end if;
  return true;
end;
$$;

create or replace function public.delete_corpus_fund_expense(
  p_apartment_id uuid,
  p_expense_id uuid
) returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception using errcode = '42501', message = 'Only an apartment admin can delete Corpus Fund expenses.';
  end if;

  delete from public.corpus_fund_expenses
  where apartment_id = p_apartment_id and id = p_expense_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Corpus Fund expense not found.';
  end if;
  return true;
end;
$$;

revoke all on function public.update_corpus_fund_collection(uuid, uuid, uuid, date, bigint, text, text) from public, anon;
revoke all on function public.delete_corpus_fund_collection(uuid, uuid) from public, anon;
revoke all on function public.update_corpus_fund_expense(uuid, uuid, date, text, text, bigint, text) from public, anon;
revoke all on function public.delete_corpus_fund_expense(uuid, uuid) from public, anon;
grant execute on function public.update_corpus_fund_collection(uuid, uuid, uuid, date, bigint, text, text) to authenticated;
grant execute on function public.delete_corpus_fund_collection(uuid, uuid) to authenticated;
grant execute on function public.update_corpus_fund_expense(uuid, uuid, date, text, text, bigint, text) to authenticated;
grant execute on function public.delete_corpus_fund_expense(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

create table public.corpus_fund_expenses (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  expense_date date not null,
  description text not null check (length(btrim(description)) between 1 and 200),
  amount_paise bigint not null check (amount_paise > 0),
  payment_mode text not null check (payment_mode in ('upi','bank_transfer','cash')),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create index corpus_fund_expenses_date_idx
  on public.corpus_fund_expenses(apartment_id, expense_date desc);

alter table public.corpus_fund_expenses enable row level security;

create policy "Apartment admins read Corpus Fund expenses"
  on public.corpus_fund_expenses for select to authenticated
  using (public.has_apartment_role(apartment_id, array['super_admin','admin']));

grant select on public.corpus_fund_expenses to authenticated;

create or replace function public.record_corpus_fund_expense(
  p_apartment_id uuid,
  p_expense_date date,
  p_description text,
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
    or p_amount_paise is null
    or p_amount_paise <= 0
    or p_payment_mode is null
    or p_payment_mode not in ('upi','bank_transfer','cash') then
    raise exception 'Enter a valid Corpus Fund expense date, description, amount, and payment mode.';
  end if;

  insert into public.corpus_fund_expenses (
    apartment_id, expense_date, description, amount_paise, payment_mode
  ) values (
    p_apartment_id, p_expense_date, btrim(p_description), p_amount_paise, p_payment_mode
  )
  returning id into created_expense_id;
  return created_expense_id;
end;
$$;

revoke all on function public.record_corpus_fund_expense(uuid, date, text, bigint, text) from public, anon;
grant execute on function public.record_corpus_fund_expense(uuid, date, text, bigint, text) to authenticated;

notify pgrst, 'reload schema';

alter table public.expenses
  add column if not exists tanker_rate_paise bigint
    check (tanker_rate_paise is null or tanker_rate_paise > 0);

notify pgrst, 'reload schema';

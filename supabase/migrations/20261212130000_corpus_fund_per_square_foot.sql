alter table public.apartment_settings
  add column if not exists corpus_rate_paise_per_sq_ft bigint not null default 0
    check (corpus_rate_paise_per_sq_ft >= 0);

alter table public.apartment_flats
  add column if not exists area_sq_ft integer
    check (area_sq_ft is null or area_sq_ft between 1 and 100000);

update public.apartment_flats
set area_sq_ft = case right(flat_number, 2)
  when '01' then 1200
  when '02' then 1440
  when '03' then 1500
  when '04' then 1200
end
where area_sq_ft is null and right(flat_number, 2) in ('01', '02', '03', '04');

create table public.corpus_fund_collections (
  id uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  flat_id uuid not null,
  billing_month date not null check (extract(day from billing_month) = 1),
  received_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  payment_mode text not null check (payment_mode in ('upi','bank_transfer','cash')),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (flat_id, billing_month),
  foreign key (apartment_id, flat_id)
    references public.apartment_flats(apartment_id, id) on delete restrict
);

create index corpus_fund_collections_month_idx
  on public.corpus_fund_collections(apartment_id, billing_month, received_date);

alter table public.corpus_fund_collections enable row level security;

create policy "Apartment admins read corpus fund collections"
  on public.corpus_fund_collections for select to authenticated
  using (public.has_apartment_role(apartment_id, array['super_admin','admin']));

grant select on public.corpus_fund_collections to authenticated;

create or replace function public.save_apartment_corpus_settings(
  p_apartment_id uuid,
  p_rate_paise_per_sq_ft bigint,
  p_flat_areas jsonb
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  requested_count integer;
  distinct_count integer;
  active_flat_count integer;
  updated_count integer;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception 'Only an apartment admin can update Corpus Fund settings.';
  end if;
  if p_rate_paise_per_sq_ft is null
    or p_rate_paise_per_sq_ft < 0
    or p_flat_areas is null
    or jsonb_typeof(p_flat_areas) <> 'array' then
    raise exception 'Invalid Corpus Fund settings.';
  end if;

  select count(*), count(distinct flat_id)
  into requested_count, distinct_count
  from jsonb_to_recordset(p_flat_areas) as area(flat_id uuid, area_sq_ft integer);
  select count(*) into active_flat_count
  from public.apartment_flats
  where apartment_id = p_apartment_id and is_active;

  if requested_count <> jsonb_array_length(p_flat_areas)
    or distinct_count <> requested_count
    or requested_count <> active_flat_count then
    raise exception 'Refresh the flat list before saving Corpus Fund settings.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_flat_areas) as area(flat_id uuid, area_sq_ft integer)
    left join public.apartment_flats flat
      on flat.apartment_id = p_apartment_id
      and flat.id = area.flat_id
      and flat.is_active
    where flat.id is null
      or area.area_sq_ft is not null and area.area_sq_ft not between 1 and 100000
      or area.area_sq_ft is not null
        and p_rate_paise_per_sq_ft::numeric * area.area_sq_ft > 9223372036854775807
  ) then
    raise exception 'Enter valid areas for the apartment flats.';
  end if;

  update public.apartment_flats flat
  set area_sq_ft = area.area_sq_ft
  from jsonb_to_recordset(p_flat_areas) as area(flat_id uuid, area_sq_ft integer)
  where flat.apartment_id = p_apartment_id
    and flat.id = area.flat_id
    and flat.is_active;
  get diagnostics updated_count = row_count;
  if updated_count <> requested_count then
    raise exception 'Flat areas could not be saved for every active apartment flat.';
  end if;

  insert into public.apartment_settings (apartment_id, corpus_rate_paise_per_sq_ft, updated_by, updated_at)
  values (p_apartment_id, p_rate_paise_per_sq_ft, (select auth.uid()), now())
  on conflict (apartment_id) do update set
    corpus_rate_paise_per_sq_ft = excluded.corpus_rate_paise_per_sq_ft,
    updated_by = excluded.updated_by,
    updated_at = now();
end;
$$;

revoke all on function public.save_apartment_corpus_settings(uuid, bigint, jsonb) from public, anon;
grant execute on function public.save_apartment_corpus_settings(uuid, bigint, jsonb) to authenticated;

create or replace function public.record_corpus_fund_collection(
  p_apartment_id uuid,
  p_flat_id uuid,
  p_billing_month date,
  p_received_date date,
  p_payment_mode text
) returns table(collection_id uuid, amount_paise bigint)
language plpgsql security definer
set search_path = ''
as $$
declare
  flat_area integer;
  rate_paise bigint;
  contribution_paise bigint;
  created_collection_id uuid;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception 'Only an apartment admin can record Corpus Fund collections.';
  end if;
  if p_billing_month is null
    or extract(day from p_billing_month) <> 1
    or p_received_date is null
    or p_payment_mode not in ('upi','bank_transfer','cash') then
    raise exception 'Enter a valid Corpus Fund collection date and payment mode.';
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

  insert into public.corpus_fund_collections (
    apartment_id, flat_id, billing_month, received_date, amount_paise, payment_mode
  ) values (
    p_apartment_id, p_flat_id, p_billing_month, p_received_date, contribution_paise, p_payment_mode
  )
  returning id into created_collection_id;
  return query select created_collection_id, contribution_paise;
end;
$$;

revoke all on function public.record_corpus_fund_collection(uuid, uuid, date, date, text) from public, anon;
grant execute on function public.record_corpus_fund_collection(uuid, uuid, date, date, text) to authenticated;

notify pgrst, 'reload schema';

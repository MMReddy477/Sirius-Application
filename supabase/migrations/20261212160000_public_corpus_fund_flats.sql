create or replace view public.live_public_corpus_fund_flats as
with target_apartment as (
  select id
  from public.apartments
  where name = 'MY ABODE THE SIRIUS'
  order by created_at, id
  limit 1
)
select
  flat.flat_number,
  flat.floor_number,
  flat.area_sq_ft,
  coalesce(settings.corpus_rate_paise_per_sq_ft, 0)::bigint as rate_paise_per_sq_ft,
  case
    when flat.area_sq_ft is null then null
    else (
      coalesce(settings.corpus_rate_paise_per_sq_ft, 0)::numeric * flat.area_sq_ft
    )::bigint
  end as contribution_paise
from target_apartment apartment
join public.apartment_flats flat on flat.apartment_id = apartment.id
left join public.apartment_settings settings on settings.apartment_id = apartment.id
where flat.is_active
  and flat.flat_number ~ '^[1-5]0[1-4]$';

revoke all on public.live_public_corpus_fund_flats from public, anon, authenticated;
grant select on public.live_public_corpus_fund_flats to anon, authenticated;

comment on view public.live_public_corpus_fund_flats is
  'Public flat-wise Corpus Fund area and calculated contribution for MY ABODE THE SIRIUS; excludes resident and payment details.';

notify pgrst, 'reload schema';

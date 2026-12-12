insert into public.apartment_flats (
  apartment_id,
  flat_number,
  floor_number,
  monthly_rate_paise,
  area_sq_ft
)
select
  apartment.id,
  floors.floor_number::text || '0' || series.series_number::text,
  floors.floor_number,
  apartment.maintenance_rate_paise,
  case series.series_number
    when 1 then 1200
    when 2 then 1440
    when 3 then 1500
    when 4 then 1200
  end
from public.apartments apartment
cross join generate_series(1, 5) as floors(floor_number)
cross join generate_series(1, 4) as series(series_number)
on conflict (apartment_id, flat_number) do update
set floor_number = excluded.floor_number,
    monthly_rate_paise = coalesce(apartment_flats.monthly_rate_paise, excluded.monthly_rate_paise),
    area_sq_ft = coalesce(apartment_flats.area_sq_ft, excluded.area_sq_ft),
    is_active = true;

update public.apartment_flats
set area_sq_ft = case right(flat_number, 2)
  when '01' then 1200
  when '02' then 1440
  when '03' then 1500
  when '04' then 1200
end
where area_sq_ft is null
  and right(flat_number, 2) in ('01', '02', '03', '04');

insert into public.apartment_flat_maintenance_rate_history (
  apartment_id,
  flat_id,
  effective_month,
  monthly_rate_paise
)
select
  flat.apartment_id,
  flat.id,
  date '0001-01-01',
  coalesce(flat.monthly_rate_paise, apartment.maintenance_rate_paise)
from public.apartment_flats flat
join public.apartments apartment on apartment.id = flat.apartment_id
where flat.flat_number ~ '^[1-5]0[1-4]$'
  and coalesce(flat.monthly_rate_paise, apartment.maintenance_rate_paise) is not null
on conflict (flat_id, effective_month) do nothing;

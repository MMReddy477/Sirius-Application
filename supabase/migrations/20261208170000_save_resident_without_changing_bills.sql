create or replace function public.save_maintenance_flat_resident_name(
  p_apartment_id uuid,
  p_flat_number text,
  p_floor_number smallint,
  p_billing_month date,
  p_resident_name text
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  target_flat_id uuid;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin','treasurer']) then
    raise exception 'Not authorized to edit apartment flat residents.';
  end if;
  if p_flat_number is null
    or p_floor_number is null
    or p_flat_number !~ '^[1-5]0[1-4]$'
    or p_floor_number not between 1 and 5
    or substring(p_flat_number, 1, 1)::smallint <> p_floor_number
    or p_billing_month is null
    or extract(day from p_billing_month) <> 1
    or p_resident_name is null
    or length(btrim(p_resident_name)) not between 1 and 120 then
    raise exception 'Invalid flat resident details.';
  end if;

  insert into public.apartment_flats (
    apartment_id, flat_number, floor_number, is_active
  ) values (
    p_apartment_id, p_flat_number, p_floor_number, true
  )
  on conflict (apartment_id, flat_number) do update set
    floor_number = excluded.floor_number,
    is_active = true
  returning id into target_flat_id;

  update public.flat_residents
  set resident_name = btrim(p_resident_name)
  where flat_id = target_flat_id
    and apartment_id = p_apartment_id
    and ends_on is null;

  if not found then
    insert into public.flat_residents (
      apartment_id, flat_id, resident_name, starts_on
    ) values (
      p_apartment_id, target_flat_id, btrim(p_resident_name), p_billing_month
    );
  end if;
end;
$$;

revoke all on function public.save_maintenance_flat_resident_name(uuid, text, smallint, date, text) from public, anon;
grant execute on function public.save_maintenance_flat_resident_name(uuid, text, smallint, date, text) to authenticated;

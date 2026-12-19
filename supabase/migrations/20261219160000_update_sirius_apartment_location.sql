do $$
declare
  sirius_apartment_count integer;
begin
  select count(*)
    into sirius_apartment_count
    from public.apartments
    where lower(name) = lower('MY ABODE THE SIRIUS');

  if sirius_apartment_count > 1 then
    raise exception 'More than one MY ABODE THE SIRIUS apartment exists; resolve duplicates before updating its location.';
  end if;

  if sirius_apartment_count = 1 then
    update public.apartments
      set location = 'Suryodhaya colony,Bandlaguda Jagir Hyderabad'
      where lower(name) = lower('MY ABODE THE SIRIUS');
  end if;
end;
$$;

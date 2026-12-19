-- Run once in Supabase SQL Editor after creating the admin in Authentication > Users.
-- Replace the email below. This script grants admin access only to that Auth user.
do $$
declare
  v_admin_email text := lower(trim('siriusapplication@gmail.com'));
  v_auth_user_id uuid;
  v_auth_user_count integer;
  v_apartment_id uuid;
  v_apartment_count integer;
begin
  if v_admin_email = 'replace_with_auth_email' then
    raise exception 'Replace REPLACE_WITH_AUTH_EMAIL with the signed-in Supabase Auth email.';
  end if;

  select count(*)
    into v_auth_user_count
    from auth.users
    where lower(email) = v_admin_email;

  if v_auth_user_count <> 1 then
    raise exception 'Expected exactly one Supabase Auth user for %, found %.', v_admin_email, v_auth_user_count;
  end if;

  select id
    into v_auth_user_id
    from auth.users
    where lower(email) = v_admin_email;

  select count(*)
    into v_apartment_count
    from public.apartments
    where lower(name) = lower('MY ABODE THE SIRIUS');

  if v_apartment_count = 0 then
    insert into public.apartments (name)
      values ('MY ABODE THE SIRIUS')
      returning id into v_apartment_id;
  elsif v_apartment_count = 1 then
    select id
      into v_apartment_id
      from public.apartments
      where lower(name) = lower('MY ABODE THE SIRIUS');
  else
    raise exception 'More than one MY ABODE THE SIRIUS apartment exists; resolve duplicates before provisioning.';
  end if;

  update public.apartments
    set location = 'Suryodhaya colony,Bandlaguda Jagir Hyderabad'
    where id = v_apartment_id;

  insert into public.apartment_memberships (apartment_id, user_id, role, is_active)
    values (v_apartment_id, v_auth_user_id, 'admin', true)
    on conflict (apartment_id, user_id)
    do update set role = 'admin', is_active = true;
end;
$$;

alter table public.apartments
  add column location text not null default '';

create table public.apartment_settings (
  apartment_id uuid primary key references public.apartments(id) on delete cascade,
  effective_from date not null default date_trunc('month', current_date)::date
    check (extract(day from effective_from) = 1),
  auto_create_monthly_bills boolean not null default true,
  financial_year_start date not null default (
    case
      when extract(month from current_date) >= 4
        then (date_trunc('year', current_date)::date + interval '3 months')::date
      else (date_trunc('year', current_date)::date - interval '9 months')::date
    end
  ) check (extract(day from financial_year_start) = 1),
  notification_preferences jsonb not null default
    '{"maintenanceDue":true,"expenseApproval":true,"amcRenewal":true,"monthlyAccount":true,"generalNotices":true}'::jsonb,
  whatsapp_reminders_enabled boolean not null default false,
  whatsapp_reminder_days smallint not null default 3 check (whatsapp_reminder_days between 1 and 30),
  whatsapp_include_pending_flats boolean not null default true,
  approval_workflow_enabled boolean not null default true,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

insert into public.apartment_settings (apartment_id)
select id from public.apartments
on conflict (apartment_id) do nothing;

create or replace function public.ensure_apartment_settings(p_apartment_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception 'Only an apartment admin can initialize settings.';
  end if;
  insert into public.apartment_settings (apartment_id)
  values (p_apartment_id)
  on conflict (apartment_id) do nothing;
end;
$$;

revoke all on function public.ensure_apartment_settings(uuid) from public, anon;
grant execute on function public.ensure_apartment_settings(uuid) to authenticated;

create table public.apartment_flat_maintenance_rate_history (
  apartment_id uuid not null,
  flat_id uuid not null,
  effective_month date not null check (extract(day from effective_month) = 1),
  monthly_rate_paise bigint not null check (monthly_rate_paise >= 0),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (flat_id, effective_month),
  foreign key (apartment_id, flat_id)
    references public.apartment_flats(apartment_id, id) on delete cascade
);

insert into public.apartment_flat_maintenance_rate_history (
  apartment_id, flat_id, effective_month, monthly_rate_paise
)
select flat.apartment_id, flat.id, date '0001-01-01',
  coalesce(flat.monthly_rate_paise, apartment.maintenance_rate_paise)
from public.apartment_flats flat
join public.apartments apartment on apartment.id = flat.apartment_id
where coalesce(flat.monthly_rate_paise, apartment.maintenance_rate_paise) is not null
on conflict (flat_id, effective_month) do nothing;

alter table public.apartment_settings enable row level security;
alter table public.apartment_flat_maintenance_rate_history enable row level security;

create policy "Apartment administrators read settings" on public.apartment_settings
  for select to authenticated
  using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']));

create policy "Apartment administrators read maintenance rate history"
  on public.apartment_flat_maintenance_rate_history
  for select to authenticated
  using (public.has_apartment_role(apartment_id, array['super_admin','admin','treasurer']));

grant select on public.apartment_settings, public.apartment_flat_maintenance_rate_history to authenticated;

create or replace function public.save_apartment_settings(
  p_apartment_id uuid,
  p_name text,
  p_location text,
  p_monthly_rate_paise bigint,
  p_effective_from date,
  p_auto_create_monthly_bills boolean,
  p_financial_year_start date,
  p_notification_preferences jsonb,
  p_whatsapp_reminders_enabled boolean,
  p_whatsapp_reminder_days smallint,
  p_whatsapp_include_pending_flats boolean,
  p_approval_workflow_enabled boolean
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  previous_rate bigint;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin','treasurer']) then
    raise exception 'Not authorized to update apartment settings.';
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 120
    or p_location is null or length(p_location) > 240
    or p_monthly_rate_paise is null or p_monthly_rate_paise < 0
    or p_effective_from is null or extract(day from p_effective_from) <> 1
    or p_financial_year_start is null or extract(day from p_financial_year_start) <> 1
    or p_auto_create_monthly_bills is null
    or p_whatsapp_reminders_enabled is null
    or p_whatsapp_reminder_days is null or p_whatsapp_reminder_days not between 1 and 30
    or p_whatsapp_include_pending_flats is null
    or p_approval_workflow_enabled is null
    or p_notification_preferences is null
    or jsonb_typeof(p_notification_preferences) <> 'object'
    or coalesce(p_notification_preferences ->> 'maintenanceDue' not in ('true','false'), true)
    or coalesce(p_notification_preferences ->> 'expenseApproval' not in ('true','false'), true)
    or coalesce(p_notification_preferences ->> 'amcRenewal' not in ('true','false'), true)
    or coalesce(p_notification_preferences ->> 'monthlyAccount' not in ('true','false'), true)
    or coalesce(p_notification_preferences ->> 'generalNotices' not in ('true','false'), true) then
    raise exception 'Invalid apartment settings.';
  end if;

  select maintenance_rate_paise into previous_rate
  from public.apartments
  where id = p_apartment_id
  for update;

  if not found then
    raise exception 'Apartment not found.';
  end if;

  update public.apartments
  set name = btrim(p_name),
      location = btrim(p_location),
      maintenance_rate_paise = p_monthly_rate_paise
  where id = p_apartment_id;

  insert into public.apartment_settings (
    apartment_id, effective_from, auto_create_monthly_bills, financial_year_start,
    notification_preferences, whatsapp_reminders_enabled, whatsapp_reminder_days,
    whatsapp_include_pending_flats, approval_workflow_enabled, updated_by, updated_at
  ) values (
    p_apartment_id, p_effective_from, p_auto_create_monthly_bills, p_financial_year_start,
    p_notification_preferences, p_whatsapp_reminders_enabled, p_whatsapp_reminder_days,
    p_whatsapp_include_pending_flats, p_approval_workflow_enabled, (select auth.uid()), now()
  )
  on conflict (apartment_id) do update set
    effective_from = excluded.effective_from,
    auto_create_monthly_bills = excluded.auto_create_monthly_bills,
    financial_year_start = excluded.financial_year_start,
    notification_preferences = excluded.notification_preferences,
    whatsapp_reminders_enabled = excluded.whatsapp_reminders_enabled,
    whatsapp_reminder_days = excluded.whatsapp_reminder_days,
    whatsapp_include_pending_flats = excluded.whatsapp_include_pending_flats,
    approval_workflow_enabled = excluded.approval_workflow_enabled,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;

  insert into public.apartment_flat_maintenance_rate_history (
    apartment_id, flat_id, effective_month, monthly_rate_paise, created_by
  )
  select flat.apartment_id, flat.id, p_effective_from, p_monthly_rate_paise, (select auth.uid())
  from public.apartment_flats flat
  where flat.apartment_id = p_apartment_id and flat.is_active
    and (flat.monthly_rate_paise is null or flat.monthly_rate_paise = previous_rate)
  on conflict (flat_id, effective_month) do update set
    monthly_rate_paise = excluded.monthly_rate_paise,
    created_by = excluded.created_by,
    created_at = now();
end;
$$;

revoke all on function public.save_apartment_settings(
  uuid, text, text, bigint, date, boolean, date, jsonb, boolean, smallint, boolean, boolean
) from public, anon;
grant execute on function public.save_apartment_settings(
  uuid, text, text, bigint, date, boolean, date, jsonb, boolean, smallint, boolean, boolean
) to authenticated;

create or replace function public.generate_monthly_maintenance_bills(
  target_apartment_id uuid,
  target_month date
) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  created_count integer;
  bill_record record;
  advance_record record;
  remaining_bill_paise bigint;
  allocation_paise bigint;
begin
  if extract(day from target_month) <> 1 then
    raise exception 'Billing month must be the first day of a month.';
  end if;
  if not public.has_apartment_role(target_apartment_id, array['super_admin','admin','treasurer']) then
    raise exception 'Not authorized to generate maintenance bills.';
  end if;

  insert into public.maintenance_bills (
    apartment_id, flat_id, billing_month, billed_amount_paise, previous_dues_paise, created_by
  )
  select
    flat.apartment_id,
    flat.id,
    target_month,
    coalesce(rate.monthly_rate_paise, flat.monthly_rate_paise, apartment.maintenance_rate_paise),
    coalesce((
      select sum(greatest(bill.billed_amount_paise - coalesce((
        select sum(allocation.amount_paise)
        from public.maintenance_payment_allocations allocation
        join public.maintenance_payments payment on payment.id = allocation.payment_id
        where allocation.bill_id = bill.id and payment.status = 'verified'
      ), 0), 0))
      from public.maintenance_bills bill
      where bill.flat_id = flat.id and bill.billing_month < target_month
    ), 0),
    auth.uid()
  from public.apartment_flats flat
  join public.apartments apartment on apartment.id = flat.apartment_id
  left join lateral (
    select history.monthly_rate_paise
    from public.apartment_flat_maintenance_rate_history history
    where history.apartment_id = flat.apartment_id
      and history.flat_id = flat.id
      and history.effective_month <= target_month
    order by history.effective_month desc
    limit 1
  ) rate on true
  where flat.apartment_id = target_apartment_id
    and flat.is_active
    and coalesce(rate.monthly_rate_paise, flat.monthly_rate_paise, apartment.maintenance_rate_paise) is not null
  on conflict (flat_id, billing_month) do nothing;

  get diagnostics created_count = row_count;

  for bill_record in
    select bill.id, bill.flat_id,
      bill.billed_amount_paise - coalesce((
        select sum(allocation.amount_paise)
        from public.maintenance_payment_allocations allocation
        join public.maintenance_payments payment on payment.id = allocation.payment_id
        where allocation.bill_id = bill.id and payment.status = 'verified'
      ), 0) as due_paise
    from public.maintenance_bills bill
    where bill.apartment_id = target_apartment_id and bill.billing_month = target_month
    order by bill.flat_id, bill.id
    for update of bill
  loop
    remaining_bill_paise := bill_record.due_paise;
    for advance_record in
      select payment.id,
        payment.received_amount_paise - coalesce(sum(allocation.amount_paise), 0) as advance_paise
      from public.maintenance_payments payment
      left join public.maintenance_payment_allocations allocation on allocation.payment_id = payment.id
      where payment.apartment_id = target_apartment_id
        and payment.flat_id = bill_record.flat_id
        and payment.status = 'verified'
      group by payment.id, payment.received_amount_paise, payment.received_at
      having payment.received_amount_paise > coalesce(sum(allocation.amount_paise), 0)
      order by payment.received_at, payment.id
    loop
      exit when remaining_bill_paise = 0;
      allocation_paise := least(remaining_bill_paise, advance_record.advance_paise);
      insert into public.maintenance_payment_allocations (apartment_id, payment_id, bill_id, amount_paise)
      values (target_apartment_id, advance_record.id, bill_record.id, allocation_paise)
      on conflict (payment_id, bill_id) do nothing;
      remaining_bill_paise := remaining_bill_paise - allocation_paise;
    end loop;
  end loop;

  return created_count;
end;
$$;

create or replace function public.save_maintenance_flat_details(
  p_apartment_id uuid,
  p_flat_number text,
  p_floor_number smallint,
  p_billing_month date,
  p_resident_name text,
  p_monthly_rate_paise bigint
) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  target_flat_id uuid;
  inserted_bill_count integer;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin','treasurer']) then
    raise exception 'Not authorized to update flat maintenance details.';
  end if;
  if p_flat_number !~ '^[1-5]0[1-4]$'
    or p_floor_number not between 1 and 5
    or p_floor_number <> substring(p_flat_number from 1 for 1)::smallint
    or p_billing_month is null or extract(day from p_billing_month) <> 1
    or p_resident_name is null or length(btrim(p_resident_name)) not between 1 and 120
    or p_monthly_rate_paise is null or p_monthly_rate_paise < 0 then
    raise exception 'Invalid flat maintenance details.';
  end if;

  insert into public.apartment_flats (
    apartment_id, flat_number, floor_number, monthly_rate_paise, is_active
  ) values (
    p_apartment_id, p_flat_number, p_floor_number, p_monthly_rate_paise, true
  )
  on conflict (apartment_id, flat_number) do update set
    floor_number = excluded.floor_number,
    monthly_rate_paise = excluded.monthly_rate_paise,
    is_active = true
  returning id into target_flat_id;

  insert into public.apartment_flat_maintenance_rate_history (
    apartment_id, flat_id, effective_month, monthly_rate_paise, created_by
  ) values (
    p_apartment_id, target_flat_id, p_billing_month, p_monthly_rate_paise, (select auth.uid())
  )
  on conflict (flat_id, effective_month) do update set
    monthly_rate_paise = excluded.monthly_rate_paise,
    created_by = excluded.created_by,
    created_at = now();

  update public.flat_residents
  set resident_name = btrim(p_resident_name)
  where flat_id = target_flat_id and apartment_id = p_apartment_id and ends_on is null;

  if not found then
    insert into public.flat_residents (
      apartment_id, flat_id, resident_name, starts_on
    ) values (
      p_apartment_id, target_flat_id, btrim(p_resident_name), p_billing_month
    );
  end if;

  insert into public.maintenance_bills (
    apartment_id, flat_id, billing_month, billed_amount_paise, previous_dues_paise, created_by
  ) values (
    p_apartment_id,
    target_flat_id,
    p_billing_month,
    p_monthly_rate_paise,
    coalesce((
      select sum(greatest(bill.billed_amount_paise - coalesce((
        select sum(allocation.amount_paise)
        from public.maintenance_payment_allocations allocation
        join public.maintenance_payments payment on payment.id = allocation.payment_id
        where allocation.bill_id = bill.id and payment.status = 'verified'
      ), 0), 0))
      from public.maintenance_bills bill
      where bill.flat_id = target_flat_id and bill.billing_month < p_billing_month
    ), 0),
    (select auth.uid())
  )
  on conflict (flat_id, billing_month) do nothing;
  get diagnostics inserted_bill_count = row_count;

  return inserted_bill_count > 0
    or exists (
      select 1 from public.maintenance_bills bill
      where bill.flat_id = target_flat_id and bill.billing_month = p_billing_month
    );
end;
$$;

revoke all on function public.save_maintenance_flat_details(uuid, text, smallint, date, text, bigint)
  from public, anon;
grant execute on function public.save_maintenance_flat_details(uuid, text, smallint, date, text, bigint)
  to authenticated;

create or replace function public.update_apartment_membership(
  p_apartment_id uuid,
  p_user_id uuid,
  p_role text,
  p_is_active boolean
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  current_role text;
  current_active boolean;
  active_super_admins integer;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin']) then
    raise exception 'Only a Super Admin can change apartment access.';
  end if;
  if p_user_id is null or p_user_id = (select auth.uid())
    or p_role is null or p_role not in ('super_admin','admin','treasurer','committee','viewer')
    or p_is_active is null then
    raise exception 'Invalid apartment membership change.';
  end if;

  perform 1 from public.apartments where id = p_apartment_id for update;
  if not found then
    raise exception 'Apartment not found.';
  end if;
  select membership.role, membership.is_active
  into current_role, current_active
  from public.apartment_memberships membership
  where membership.apartment_id = p_apartment_id and membership.user_id = p_user_id
  for update;
  if not found then
    raise exception 'Apartment member not found.';
  end if;

  if current_role = 'super_admin' and current_active
    and (p_role <> 'super_admin' or not p_is_active) then
    select count(*) into active_super_admins
    from public.apartment_memberships membership
    where membership.apartment_id = p_apartment_id
      and membership.role = 'super_admin'
      and membership.is_active
      and membership.user_id <> p_user_id;
    if active_super_admins = 0 then
      raise exception 'At least one active Super Admin must remain.';
    end if;
  end if;

  update public.apartment_memberships
  set role = p_role, is_active = p_is_active
  where apartment_id = p_apartment_id and user_id = p_user_id;
end;
$$;

revoke all on function public.update_apartment_membership(uuid, uuid, text, boolean)
  from public, anon;
grant execute on function public.update_apartment_membership(uuid, uuid, text, boolean)
  to authenticated;

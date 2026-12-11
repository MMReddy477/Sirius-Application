alter table public.maintenance_bills
  add column resident_name text;

update public.maintenance_bills bill
set resident_name = (
  select resident.resident_name
  from public.flat_residents resident
  where resident.apartment_id = bill.apartment_id
    and resident.flat_id = bill.flat_id
    and resident.starts_on <= bill.billing_month + interval '1 month' - interval '1 day'
    and (resident.ends_on is null or resident.ends_on >= bill.billing_month)
  order by resident.starts_on desc
  limit 1
)
where bill.resident_name is null;

create or replace view public.admin_maintenance_register
with (security_invoker = true)
as
select
  bill.apartment_id,
  bill.id as bill_id,
  bill.flat_id,
  flat.flat_number,
  coalesce(bill.resident_name, resident.resident_name) as resident_name,
  bill.billing_month,
  bill.billed_amount_paise as expected_amount_paise,
  coalesce(previous_dues.amount_paise, 0)::bigint as previous_dues_paise,
  coalesce(payment_totals.amount_received_paise, 0)::bigint as amount_received_paise,
  payment_totals.last_received_at,
  payment_totals.payment_modes,
  payment_totals.transaction_references,
  payment_totals.receipt_numbers,
  payment_totals.payment_proof_document_ids,
  bill.billed_amount_paise + coalesce(previous_dues.amount_paise, 0)::bigint
    - coalesce(payment_totals.amount_received_paise, 0)::bigint as displayed_outstanding_paise,
  greatest(total_due.total_outstanding_paise, 0)::bigint as total_outstanding_paise,
  case
    when coalesce(payment_totals.amount_received_paise, 0) > bill.billed_amount_paise then 'advance'
    when coalesce(payment_totals.amount_received_paise, 0) = bill.billed_amount_paise then 'fully_paid'
    when coalesce(payment_totals.amount_received_paise, 0) > 0 then 'partially_paid'
    else 'unpaid'
  end as received_status
from public.maintenance_bills bill
join public.apartment_flats flat on flat.id = bill.flat_id
left join public.flat_residents resident
  on resident.flat_id = flat.id
  and resident.starts_on <= bill.billing_month + interval '1 month' - interval '1 day'
  and (resident.ends_on is null or resident.ends_on >= bill.billing_month)
left join lateral (
  select sum(greatest(prior_bill.billed_amount_paise - coalesce((
    select sum(allocation.amount_paise)
    from public.maintenance_payment_allocations allocation
    join public.maintenance_payments payment
      on payment.id = allocation.payment_id and payment.status = 'verified'
    where allocation.bill_id = prior_bill.id
  ), 0), 0)) as amount_paise
  from public.maintenance_bills prior_bill
  where prior_bill.flat_id = bill.flat_id and prior_bill.billing_month < bill.billing_month
) previous_dues on true
left join lateral (
  select
    sum(allocation.amount_paise)::bigint as amount_received_paise,
    max(payment.received_at) as last_received_at,
    string_agg(distinct payment.payment_mode, ', ' order by payment.payment_mode) as payment_modes,
    string_agg(distinct payment.transaction_reference, ', ') as transaction_references,
    string_agg(distinct payment.receipt_number, ', ') as receipt_numbers,
    string_agg(distinct payment.payment_proof_document_id::text, ', ') as payment_proof_document_ids
  from public.maintenance_payment_allocations allocation
  join public.maintenance_payments payment
    on payment.id = allocation.payment_id and payment.status = 'verified'
  where allocation.bill_id = bill.id
) payment_totals on true
left join lateral (
  select sum(greatest(current_bill.billed_amount_paise - coalesce((
    select sum(allocation.amount_paise)
    from public.maintenance_payment_allocations allocation
    join public.maintenance_payments payment
      on payment.id = allocation.payment_id and payment.status = 'verified'
    where allocation.bill_id = current_bill.id
  ), 0), 0)) as total_outstanding_paise
  from public.maintenance_bills current_bill
  where current_bill.flat_id = bill.flat_id
) total_due on true;

create or replace function public.capture_maintenance_bill_resident()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.resident_name is null then
    select resident.resident_name
    into new.resident_name
    from public.flat_residents resident
    where resident.apartment_id = new.apartment_id
      and resident.flat_id = new.flat_id
      and resident.starts_on <= new.billing_month + interval '1 month' - interval '1 day'
      and (resident.ends_on is null or resident.ends_on >= new.billing_month)
    order by resident.starts_on desc
    limit 1;
  end if;
  return new;
end;
$$;

create trigger maintenance_bill_resident_snapshot
before insert on public.maintenance_bills
for each row execute function public.capture_maintenance_bill_resident();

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
  updated_bills integer;
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin','treasurer']) then
    raise exception 'Not authorized to edit apartment flat details.';
  end if;
  if p_flat_number is null
    or p_floor_number is null
    or p_flat_number !~ '^[1-5]0[1-4]$'
    or p_floor_number not between 1 and 5
    or substring(p_flat_number, 1, 1)::smallint <> p_floor_number then
    raise exception 'The flat number or floor is invalid.';
  end if;
  if p_billing_month is null or extract(day from p_billing_month) <> 1 then
    raise exception 'Billing month must be the first day of a month.';
  end if;
  if p_resident_name is null or length(btrim(p_resident_name)) not between 1 and 120 then
    raise exception 'Enter a resident name up to 120 characters.';
  end if;
  if p_monthly_rate_paise is null or p_monthly_rate_paise < 0 then
    raise exception 'The monthly amount must be zero or more.';
  end if;

  insert into public.apartment_flats (
    apartment_id, flat_number, floor_number, monthly_rate_paise
  ) values (
    p_apartment_id, p_flat_number, p_floor_number, p_monthly_rate_paise
  )
  on conflict (apartment_id, flat_number)
  do update set monthly_rate_paise = excluded.monthly_rate_paise
  returning id into target_flat_id;

  insert into public.flat_residents (apartment_id, flat_id, resident_name, starts_on)
  values (p_apartment_id, target_flat_id, btrim(p_resident_name), current_date)
  on conflict (flat_id) where ends_on is null
  do update set resident_name = excluded.resident_name;

  update public.maintenance_bills
  set billed_amount_paise = p_monthly_rate_paise,
      resident_name = btrim(p_resident_name)
  where apartment_id = p_apartment_id
    and flat_id = target_flat_id
    and billing_month = p_billing_month;
  get diagnostics updated_bills = row_count;

  return updated_bills > 0;
end;
$$;

revoke all on function public.capture_maintenance_bill_resident() from public, anon, authenticated;
revoke all on function public.save_maintenance_flat_details(uuid, text, smallint, date, text, bigint) from public, anon;
grant execute on function public.save_maintenance_flat_details(uuid, text, smallint, date, text, bigint) to authenticated;

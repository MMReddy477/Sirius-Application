create or replace function public.post_maintenance_payment_to_ledger()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  bill_record record;
  remaining_paise bigint;
  allocation_paise bigint;
begin
  if new.status = 'verified' and (tg_op = 'INSERT' or old.status <> 'verified') then
    if tg_op = 'INSERT' then
      if new.verified_by is distinct from (select auth.uid())
        or new.created_by is distinct from (select auth.uid())
        or new.verified_at is null
        or not public.has_apartment_role(new.apartment_id, array['super_admin','admin','treasurer']) then
        raise exception 'Immediate payment receipts require an authorized recorder.';
      end if;
    elsif new.verified_by is distinct from (select auth.uid())
      or new.created_by = new.verified_by
      or not public.has_apartment_role(new.apartment_id, array['super_admin','admin','treasurer']) then
      raise exception 'The verifying user must be authorized and different from the recorder.';
    end if;

    insert into public.financial_ledger (
      apartment_id, source_type, source_id, transaction_date, direction, category, amount_paise
    ) values (
      new.apartment_id, 'maintenance_payment', new.id, new.received_at::date,
      'credit', 'maintenance', new.received_amount_paise
    ) on conflict (source_type, source_id) do nothing;

    remaining_paise := new.received_amount_paise;
    for bill_record in
      select bill.id,
        bill.billed_amount_paise - coalesce((
          select sum(allocation.amount_paise)
          from public.maintenance_payment_allocations allocation
          join public.maintenance_payments payment on payment.id = allocation.payment_id
          where allocation.bill_id = bill.id and payment.status = 'verified'
        ), 0) as due_paise
      from public.maintenance_bills bill
      where bill.flat_id = new.flat_id and bill.apartment_id = new.apartment_id
        and bill.billed_amount_paise > coalesce((
          select sum(allocation.amount_paise)
          from public.maintenance_payment_allocations allocation
          join public.maintenance_payments payment on payment.id = allocation.payment_id
          where allocation.bill_id = bill.id and payment.status = 'verified'
        ), 0)
      order by bill.billing_month, bill.id
      for update of bill
    loop
      exit when remaining_paise = 0;
      allocation_paise := least(remaining_paise, bill_record.due_paise);
      insert into public.maintenance_payment_allocations (apartment_id, payment_id, bill_id, amount_paise)
      values (new.apartment_id, new.id, bill_record.id, allocation_paise)
      on conflict (payment_id, bill_id) do nothing;
      remaining_paise := remaining_paise - allocation_paise;
    end loop;
  end if;
  return new;
end;
$$;

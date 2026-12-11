create or replace function public.remove_unverified_maintenance_data(
  p_apartment_id uuid,
  p_actor_id uuid,
  p_action text,
  p_payment_id uuid default null,
  p_flat_number text default null,
  p_billing_month date default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_payment record;
  v_bill record;
  v_future_bill record;
  v_settings record;
  v_updated_previous_due bigint;
  v_payment_count integer := 0;
  v_bill_count integer := 0;
  v_proof_paths text[] := array[]::text[];
  v_automatic_billing_paused boolean := false;
begin
  v_actor_id := auth.uid();
  if v_actor_id is null or p_actor_id is distinct from v_actor_id then
    raise exception 'Maintenance removal requires the authenticated actor.' using errcode = '42501';
  end if;
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin']) then
    raise exception 'Not authorized to remove maintenance records.' using errcode = '42501';
  end if;
  if p_action not in ('delete_unverified_payment','delete_unpaid_bill','clear_unverified') then
    raise exception 'Unsupported maintenance removal action.' using errcode = '22023';
  end if;

  if p_action = 'delete_unverified_payment' then
    if p_payment_id is null then
      raise exception 'Select a payment to delete.' using errcode = '22023';
    end if;

    select payment.*, document.storage_path
    into v_payment
    from public.maintenance_payments payment
    left join public.apartment_documents document
      on document.apartment_id = payment.apartment_id
      and document.id = payment.payment_proof_document_id
    where payment.apartment_id = p_apartment_id
      and payment.id = p_payment_id
    for update of payment;

    if not found then
      raise exception 'The maintenance payment was not found.' using errcode = 'P0002';
    end if;
    if v_payment.status not in ('pending_verification','rejected') then
      raise exception 'Verified receipts cannot be deleted.' using errcode = '55000';
    end if;
    if exists (
      select 1
      from public.maintenance_payment_allocations allocation
      where allocation.apartment_id = p_apartment_id
        and allocation.payment_id = p_payment_id
    ) then
      raise exception 'A payment with bill allocations cannot be deleted.' using errcode = '55000';
    end if;

    insert into public.apartment_audit_log (
      apartment_id, table_name, record_id, action, actor_id, old_record
    ) values (
      p_apartment_id, 'maintenance_payments', p_payment_id, 'delete_unverified', v_actor_id,
      to_jsonb(v_payment) - 'storage_path'
    );
    if v_payment.storage_path is not null then
      v_proof_paths := array_append(v_proof_paths, v_payment.storage_path);
    end if;
    update public.maintenance_payments
    set payment_proof_document_id = null
    where apartment_id = p_apartment_id and id = p_payment_id;
    delete from public.maintenance_payments
    where apartment_id = p_apartment_id and id = p_payment_id;
    if v_payment.payment_proof_document_id is not null then
      delete from public.apartment_documents
      where apartment_id = p_apartment_id
        and id = v_payment.payment_proof_document_id
        and document_type = 'maintenance_payment_proof';
    end if;
    v_payment_count := 1;
  elsif p_action = 'delete_unpaid_bill' then
    if p_flat_number is null
      or p_billing_month is null
      or extract(day from p_billing_month) <> 1 then
      raise exception 'Select a valid flat and billing month.' using errcode = '22023';
    end if;

    select bill.*
    into v_bill
    from public.maintenance_bills bill
    join public.apartment_flats flat
      on flat.apartment_id = bill.apartment_id and flat.id = bill.flat_id
    where bill.apartment_id = p_apartment_id
      and flat.flat_number = p_flat_number
      and bill.billing_month = p_billing_month
    for update of bill;

    if not found then
      raise exception 'The maintenance bill was not found.' using errcode = 'P0002';
    end if;
    if exists (
      select 1
      from public.maintenance_payment_allocations allocation
      where allocation.apartment_id = p_apartment_id
        and allocation.bill_id = v_bill.id
    ) then
      raise exception 'A bill with verified payment allocations cannot be deleted.' using errcode = '55000';
    end if;

    insert into public.apartment_audit_log (
      apartment_id, table_name, record_id, action, actor_id, old_record
    ) values (
      p_apartment_id, 'maintenance_bills', v_bill.id, 'delete_unpaid', v_actor_id, to_jsonb(v_bill)
    );
    for v_future_bill in
      select future_bill.*
      from public.maintenance_bills future_bill
      where future_bill.apartment_id = p_apartment_id
        and future_bill.flat_id = v_bill.flat_id
        and future_bill.billing_month > v_bill.billing_month
        and future_bill.previous_dues_paise > 0
      order by future_bill.billing_month, future_bill.id
      for update of future_bill
    loop
      v_updated_previous_due := greatest(v_future_bill.previous_dues_paise - v_bill.billed_amount_paise, 0);
      insert into public.apartment_audit_log (
        apartment_id, table_name, record_id, action, actor_id, old_record, new_record
      ) values (
        p_apartment_id, 'maintenance_bills', v_future_bill.id, 'remove_deleted_bill_from_dues', v_actor_id,
        to_jsonb(v_future_bill),
        to_jsonb(v_future_bill) || jsonb_build_object('previous_dues_paise', v_updated_previous_due)
      );
      update public.maintenance_bills
      set previous_dues_paise = v_updated_previous_due
      where apartment_id = p_apartment_id and id = v_future_bill.id;
    end loop;
    delete from public.maintenance_bills
    where apartment_id = p_apartment_id and id = v_bill.id;
    v_bill_count := 1;
  else
    select settings.*
    into v_settings
    from public.apartment_settings settings
    where settings.apartment_id = p_apartment_id
    for update;
    if found and v_settings.auto_create_monthly_bills then
      update public.apartment_settings
      set auto_create_monthly_bills = false, updated_by = v_actor_id, updated_at = now()
      where apartment_id = p_apartment_id;
      insert into public.apartment_audit_log (
        apartment_id, table_name, record_id, action, actor_id, old_record, new_record
      ) values (
        p_apartment_id, 'apartment_settings', p_apartment_id, 'pause_automatic_billing_for_cleanup', v_actor_id,
        to_jsonb(v_settings),
        to_jsonb(v_settings) || jsonb_build_object(
          'auto_create_monthly_bills', false,
          'updated_by', v_actor_id,
          'updated_at', now()
        )
      );
      v_automatic_billing_paused := true;
    end if;

    for v_payment in
      select payment.*, document.storage_path
      from public.maintenance_payments payment
      left join public.apartment_documents document
        on document.apartment_id = payment.apartment_id
        and document.id = payment.payment_proof_document_id
      where payment.apartment_id = p_apartment_id
        and payment.status in ('pending_verification','rejected')
      order by payment.created_at, payment.id
      for update of payment
    loop
      if exists (
        select 1
        from public.maintenance_payment_allocations allocation
        where allocation.apartment_id = p_apartment_id
          and allocation.payment_id = v_payment.id
      ) then
        raise exception 'An unverified payment has bill allocations and cannot be removed.' using errcode = '55000';
      end if;

      insert into public.apartment_audit_log (
        apartment_id, table_name, record_id, action, actor_id, old_record
      ) values (
        p_apartment_id, 'maintenance_payments', v_payment.id, 'delete_unverified', v_actor_id,
        to_jsonb(v_payment) - 'storage_path'
      );
      if v_payment.storage_path is not null then
        v_proof_paths := array_append(v_proof_paths, v_payment.storage_path);
      end if;
      update public.maintenance_payments
      set payment_proof_document_id = null
      where apartment_id = p_apartment_id and id = v_payment.id;
      delete from public.maintenance_payments
      where apartment_id = p_apartment_id and id = v_payment.id;
      if v_payment.payment_proof_document_id is not null then
        delete from public.apartment_documents
        where apartment_id = p_apartment_id
          and id = v_payment.payment_proof_document_id
          and document_type = 'maintenance_payment_proof';
      end if;
      v_payment_count := v_payment_count + 1;
    end loop;

    for v_bill in
      select bill.*
      from public.maintenance_bills bill
      where bill.apartment_id = p_apartment_id
        and not exists (
          select 1
          from public.maintenance_payment_allocations allocation
          where allocation.apartment_id = bill.apartment_id
            and allocation.bill_id = bill.id
        )
      order by bill.flat_id, bill.billing_month, bill.id
      for update of bill
    loop
      insert into public.apartment_audit_log (
        apartment_id, table_name, record_id, action, actor_id, old_record
      ) values (
        p_apartment_id, 'maintenance_bills', v_bill.id, 'delete_unpaid', v_actor_id, to_jsonb(v_bill)
      );
      for v_future_bill in
        select future_bill.*
        from public.maintenance_bills future_bill
        where future_bill.apartment_id = p_apartment_id
          and future_bill.flat_id = v_bill.flat_id
          and future_bill.billing_month > v_bill.billing_month
          and future_bill.previous_dues_paise > 0
        order by future_bill.billing_month, future_bill.id
        for update of future_bill
      loop
        v_updated_previous_due := greatest(v_future_bill.previous_dues_paise - v_bill.billed_amount_paise, 0);
        insert into public.apartment_audit_log (
          apartment_id, table_name, record_id, action, actor_id, old_record, new_record
        ) values (
          p_apartment_id, 'maintenance_bills', v_future_bill.id, 'remove_deleted_bill_from_dues', v_actor_id,
          to_jsonb(v_future_bill),
          to_jsonb(v_future_bill) || jsonb_build_object('previous_dues_paise', v_updated_previous_due)
        );
        update public.maintenance_bills
        set previous_dues_paise = v_updated_previous_due
        where apartment_id = p_apartment_id and id = v_future_bill.id;
      end loop;
      delete from public.maintenance_bills
      where apartment_id = p_apartment_id and id = v_bill.id;
      v_bill_count := v_bill_count + 1;
    end loop;
  end if;

  return jsonb_build_object(
    'deletedPayments', v_payment_count,
    'deletedBills', v_bill_count,
    'proofPaths', to_jsonb(v_proof_paths),
    'automaticBillingPaused', v_automatic_billing_paused
  );
end;
$$;

revoke all on function public.remove_unverified_maintenance_data(uuid, uuid, text, uuid, text, date) from public, anon;
grant execute on function public.remove_unverified_maintenance_data(uuid, uuid, text, uuid, text, date) to authenticated;

create or replace function public.post_maintenance_payment_to_ledger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bill_record record;
  remaining_paise bigint;
  allocation_paise bigint;
begin
  if new.status = 'verified' and (tg_op = 'INSERT' or old.status <> 'verified') then
    if new.verified_by is distinct from (select auth.uid())
      or not public.has_apartment_role(new.apartment_id, array['super_admin','admin','treasurer']) then
      raise exception 'The verifying user must be an authorized apartment admin.';
    end if;
    if tg_op = 'INSERT' and (
      new.created_by is distinct from (select auth.uid())
      or new.verified_at is null
    ) then
      raise exception 'Immediate payment receipts require the authorized recorder.';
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
      where bill.flat_id = new.flat_id
        and bill.apartment_id = new.apartment_id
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
      insert into public.maintenance_payment_allocations (
        apartment_id, payment_id, bill_id, amount_paise
      ) values (
        new.apartment_id, new.id, bill_record.id, allocation_paise
      ) on conflict (payment_id, bill_id) do nothing;
      remaining_paise := remaining_paise - allocation_paise;
    end loop;
  end if;
  return new;
end;
$$;

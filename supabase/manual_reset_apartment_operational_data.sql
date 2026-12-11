-- One-time reset for the MY ABODE THE SIRIUS apartment.
-- Run in the Supabase SQL Editor as a project administrator.
-- Preserves the apartment, admin memberships, flat layout, and maintenance rates.
-- Other settings are preserved, but automatic monthly bill creation is disabled to keep the reset clean.
-- Removes operational records, resident names, financial history, audit history, and document metadata.
-- Storage objects must be removed through the Supabase Storage API, not SQL.

begin;

do $$
declare
  target_apartment_id uuid;
  matching_apartments integer;
begin
  select count(*)
  into matching_apartments
  from public.apartments
  where name = 'MY ABODE THE SIRIUS';

  if matching_apartments <> 1 then
    raise exception
      'Expected exactly one apartment named MY ABODE THE SIRIUS; found %.',
      matching_apartments;
  end if;

  select id
  into target_apartment_id
  from public.apartments
  where name = 'MY ABODE THE SIRIUS';

  update public.apartment_settings
  set auto_create_monthly_bills = false, updated_by = null, updated_at = now()
  where apartment_id = target_apartment_id;

  delete from public.financial_publication_history
  where publication_id in (
    select id
    from public.financial_publications
    where apartment_id = target_apartment_id
  );

  delete from public.public_expense_disclosures
  where apartment_id = target_apartment_id;

  delete from public.financial_publications
  where apartment_id = target_apartment_id;

  delete from public.public_financial_snapshots
  where apartment_id = target_apartment_id;

  delete from public.financial_reversals
  where apartment_id = target_apartment_id;

  delete from public.financial_ledger
  where apartment_id = target_apartment_id
    and source_type = 'reversal';

  delete from public.financial_ledger
  where apartment_id = target_apartment_id;

  delete from public.maintenance_payment_allocations
  where apartment_id = target_apartment_id;

  execute 'alter table public.maintenance_payments disable trigger verified_payment_immutable';

  update public.maintenance_payments
  set payment_proof_document_id = null
  where apartment_id = target_apartment_id;

  delete from public.apartment_documents
  where apartment_id = target_apartment_id;

  delete from public.maintenance_payments
  where apartment_id = target_apartment_id;

  execute 'alter table public.maintenance_payments enable trigger verified_payment_immutable';

  delete from public.maintenance_bills
  where apartment_id = target_apartment_id;

  delete from public.flat_residents
  where apartment_id = target_apartment_id;

  delete from public.staff_monthly_commitments
  where apartment_id = target_apartment_id;

  delete from public.expenses
  where apartment_id = target_apartment_id;

  delete from public.other_income
  where apartment_id = target_apartment_id;

  delete from public.staff
  where apartment_id = target_apartment_id;

  delete from public.assets_and_contracts
  where apartment_id = target_apartment_id;

  delete from public.apartment_audit_log
  where apartment_id = target_apartment_id;

  raise notice
    'Operational data reset completed for apartment % (id %). Apartment settings except automatic monthly bill creation, flats, memberships, and maintenance rates were preserved.',
    'MY ABODE THE SIRIUS',
    target_apartment_id;
end;
$$;

commit;

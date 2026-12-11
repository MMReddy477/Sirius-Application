alter table public.maintenance_payments
  drop constraint if exists maintenance_payments_payment_mode_check;

alter table public.maintenance_payments
  add constraint maintenance_payments_payment_mode_check
  check (payment_mode in ('cash','upi','bank_transfer','digital_transfer','cheque','other'));

alter table public.maintenance_payments
  add column if not exists idempotency_key uuid,
  add column if not exists remarks text;

create unique index if not exists maintenance_payments_idempotency_key_unique
  on public.maintenance_payments (apartment_id, idempotency_key)
  where idempotency_key is not null;

create unique index if not exists maintenance_payments_reference_unique
  on public.maintenance_payments (apartment_id, flat_id, lower(btrim(transaction_reference)))
  where nullif(btrim(transaction_reference), '') is not null;

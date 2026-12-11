alter table public.expenses
  add column if not exists idempotency_key uuid,
  add column if not exists public_visibility_requested boolean not null default false,
  add column if not exists transaction_reference text;

create unique index if not exists expenses_apartment_idempotency_key_idx
  on public.expenses (apartment_id, idempotency_key)
  where idempotency_key is not null;

create unique index if not exists expenses_invoice_identity_idx
  on public.expenses (apartment_id, category, lower(trim(recipient)), trim(bill_number))
  where bill_number is not null and nullif(trim(bill_number), '') is not null;

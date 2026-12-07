# Security

Public financial transparency is limited to dedicated Supabase views that expose aggregate figures and approved sanitized expenditure descriptions only.

- Private financial tables must retain Row Level Security and explicit authorized policies.
- Anonymous users must not receive grants to private tables.
- Published snapshots contain integer paise values and publication status.
- Public APIs read only `approved_public_financial_summaries` and `approved_public_expenditure_details`.
- Draft, provisional, unverified, and unpublished records must not be readable anonymously.
- Public pages must not include residents, flat statuses, bank details, UPI references, staff details, invoices, payment proofs, or visitor records.
- Privileged publication actions require server-side authorization and append-only audit history.

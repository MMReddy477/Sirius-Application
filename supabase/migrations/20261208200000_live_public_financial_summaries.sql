create or replace view public.live_public_financial_summaries as
with target_apartment as (
  select id
  from public.apartments
  where name = 'MY ABODE THE SIRIUS'
  order by created_at, id
  limit 1
),
source_months as (
  select bill.apartment_id, bill.billing_month
  from public.maintenance_bills bill
  join target_apartment apartment on apartment.id = bill.apartment_id

  union all

  select payment.apartment_id,
    date_trunc('month', payment.received_at at time zone 'Asia/Kolkata')::date
  from public.maintenance_payments payment
  join target_apartment apartment on apartment.id = payment.apartment_id
  where payment.status <> 'rejected'

  union all

  select income.apartment_id,
    date_trunc('month', income.received_at at time zone 'Asia/Kolkata')::date
  from public.other_income income
  join target_apartment apartment on apartment.id = income.apartment_id
  where income.approval_status <> 'rejected'

  union all

  select expense.apartment_id, date_trunc('month', expense.expense_date)::date
  from public.expenses expense
  join target_apartment apartment on apartment.id = expense.apartment_id
  where expense.approval_status <> 'rejected'

  union all

  select reversal.apartment_id, date_trunc('month', reversal.transaction_date)::date
  from public.financial_ledger reversal
  join target_apartment apartment on apartment.id = reversal.apartment_id
  where reversal.source_type = 'reversal'
),
month_bounds as (
  select apartment_id, min(billing_month) as first_month, max(billing_month) as last_month
  from source_months
  group by apartment_id
),
report_months as (
  select bounds.apartment_id, generated.billing_month::date as billing_month
  from month_bounds bounds
  cross join lateral generate_series(
    bounds.first_month::timestamp,
    bounds.last_month::timestamp,
    interval '1 month'
  ) as generated(billing_month)
),
monthly_bills as (
  select bill.apartment_id, bill.billing_month,
    sum(bill.billed_amount_paise)::bigint as expected_maintenance_paise
  from public.maintenance_bills bill
  join target_apartment apartment on apartment.id = bill.apartment_id
  group by bill.apartment_id, bill.billing_month
),
monthly_payments as (
  select payment.apartment_id,
    date_trunc('month', payment.received_at at time zone 'Asia/Kolkata')::date as billing_month,
    sum(payment.received_amount_paise)::bigint as maintenance_received_paise
  from public.maintenance_payments payment
  join target_apartment apartment on apartment.id = payment.apartment_id
  where payment.status <> 'rejected'
  group by payment.apartment_id,
    date_trunc('month', payment.received_at at time zone 'Asia/Kolkata')::date
),
monthly_other_income as (
  select income.apartment_id,
    date_trunc('month', income.received_at at time zone 'Asia/Kolkata')::date as billing_month,
    sum(income.amount_paise)::bigint as other_income_paise
  from public.other_income income
  join target_apartment apartment on apartment.id = income.apartment_id
  where income.approval_status <> 'rejected'
  group by income.apartment_id,
    date_trunc('month', income.received_at at time zone 'Asia/Kolkata')::date
),
monthly_expenses as (
  select expense.apartment_id, date_trunc('month', expense.expense_date)::date as billing_month,
    expense.category, sum(expense.amount_paise)::bigint as amount_paise
  from public.expenses expense
  join target_apartment apartment on apartment.id = expense.apartment_id
  where expense.approval_status <> 'rejected'
  group by expense.apartment_id, date_trunc('month', expense.expense_date)::date, expense.category
),
monthly_reversals as (
  select reversal.apartment_id, date_trunc('month', reversal.transaction_date)::date as billing_month,
    (sum(reversal.amount_paise) filter (
      where original.direction = 'debit' and reversal.direction = 'credit'
    ))::bigint as refunded_expenses_paise,
    (sum(reversal.amount_paise) filter (
      where original.direction = 'credit' and reversal.direction = 'debit'
    ))::bigint as reversed_income_paise
  from public.financial_ledger reversal
  join public.financial_ledger original on original.id = reversal.reversal_of
  join target_apartment apartment on apartment.id = reversal.apartment_id
  where reversal.source_type = 'reversal'
  group by reversal.apartment_id, date_trunc('month', reversal.transaction_date)::date
),
monthly_expenditure_categories as (
  select category_totals.apartment_id, category_totals.billing_month,
    jsonb_object_agg(category_totals.category, category_totals.amount_paise::text order by category_totals.category)
      as expenditure_categories
  from (
    select category_rows.apartment_id, category_rows.billing_month, category_rows.category,
      sum(category_rows.amount_paise)::bigint as amount_paise
    from (
      select apartment_id, billing_month, category, amount_paise
      from monthly_expenses

      union all

      select apartment_id, billing_month, 'income_reversal', reversed_income_paise
      from monthly_reversals
      where coalesce(reversed_income_paise, 0) > 0
    ) category_rows
    group by category_rows.apartment_id, category_rows.billing_month, category_rows.category
  ) category_totals
  group by category_totals.apartment_id, category_totals.billing_month
),
maintenance_balances as (
  select report_month.apartment_id, report_month.billing_month,
    coalesce(sum(billed_by_flat.billed_paise), 0)::bigint as billed_to_date_paise,
    coalesce(sum(greatest(
      billed_by_flat.billed_paise - coalesce(paid_by_flat.paid_paise, 0),
      0
    )), 0)::bigint as pending_maintenance_paise,
    (count(billed_by_flat.flat_id) filter (
      where coalesce(paid_by_flat.paid_paise, 0) >= billed_by_flat.billed_paise
    ))::integer as fully_paid_flats,
    (count(billed_by_flat.flat_id) filter (
      where coalesce(paid_by_flat.paid_paise, 0) > 0
        and paid_by_flat.paid_paise < billed_by_flat.billed_paise
    ))::integer as partially_paid_flats,
    (count(billed_by_flat.flat_id) filter (
      where coalesce(paid_by_flat.paid_paise, 0) = 0
        and billed_by_flat.billed_paise > 0
    ))::integer as unpaid_flats
  from report_months report_month
  left join lateral (
    select bill.flat_id, sum(bill.billed_amount_paise)::bigint as billed_paise
    from public.maintenance_bills bill
    where bill.apartment_id = report_month.apartment_id
      and bill.billing_month <= report_month.billing_month
    group by bill.flat_id
  ) billed_by_flat on true
  left join lateral (
    select sum(greatest(
      payment.received_amount_paise - coalesce(payment_reversals.amount_paise, 0),
      0
    ))::bigint as paid_paise
    from public.maintenance_payments payment
    left join lateral (
      select sum(reversal.amount_paise)::bigint as amount_paise
      from public.financial_ledger original
      join public.financial_ledger reversal on reversal.reversal_of = original.id
      where original.source_type = 'maintenance_payment'
        and original.source_id = payment.id
        and reversal.source_type = 'reversal'
        and reversal.direction = 'debit'
        and reversal.transaction_date < (report_month.billing_month + interval '1 month')::date
    ) payment_reversals on true
    where payment.apartment_id = report_month.apartment_id
      and payment.flat_id = billed_by_flat.flat_id
      and payment.status <> 'rejected'
      and payment.received_at < (
        (report_month.billing_month + interval '1 month')::timestamp at time zone 'Asia/Kolkata'
      )
  ) paid_by_flat on true
  group by report_month.apartment_id, report_month.billing_month
),
monthly_flows as (
  select report_month.apartment_id, report_month.billing_month,
    coalesce(monthly_bill.expected_maintenance_paise, 0)::bigint as net_collectible_maintenance_paise,
    coalesce(monthly_payment.maintenance_received_paise, 0)::bigint as maintenance_received_paise,
    (
      coalesce(monthly_income.other_income_paise, 0)
      + coalesce(reversal.refunded_expenses_paise, 0)
    )::bigint as other_income_paise,
    coalesce((
      select sum(category.value::bigint)
      from jsonb_each_text(coalesce(categories.expenditure_categories, '{}'::jsonb)) category
    ), 0)::bigint as total_expenditure_paise,
    coalesce(categories.expenditure_categories, '{}'::jsonb) as expenditure_categories,
    coalesce(balance.pending_maintenance_paise, 0)::bigint as pending_maintenance_paise,
    coalesce(balance.billed_to_date_paise, 0)::bigint as billed_to_date_paise,
    coalesce(balance.fully_paid_flats, 0)::integer as fully_paid_flats,
    coalesce(balance.partially_paid_flats, 0)::integer as partially_paid_flats,
    coalesce(balance.unpaid_flats, 0)::integer as unpaid_flats,
    (
      coalesce(monthly_payment.maintenance_received_paise, 0)
      + coalesce(monthly_income.other_income_paise, 0)
      + coalesce(reversal.refunded_expenses_paise, 0)
    )::bigint as total_income_paise,
    coalesce(reversal.reversed_income_paise, 0)::bigint as reversed_income_paise
  from report_months report_month
  left join monthly_bills monthly_bill
    on monthly_bill.apartment_id = report_month.apartment_id
    and monthly_bill.billing_month = report_month.billing_month
  left join monthly_payments monthly_payment
    on monthly_payment.apartment_id = report_month.apartment_id
    and monthly_payment.billing_month = report_month.billing_month
  left join monthly_other_income monthly_income
    on monthly_income.apartment_id = report_month.apartment_id
    and monthly_income.billing_month = report_month.billing_month
  left join monthly_reversals reversal
    on reversal.apartment_id = report_month.apartment_id
    and reversal.billing_month = report_month.billing_month
  left join monthly_expenditure_categories categories
    on categories.apartment_id = report_month.apartment_id
    and categories.billing_month = report_month.billing_month
  left join maintenance_balances balance
    on balance.apartment_id = report_month.apartment_id
    and balance.billing_month = report_month.billing_month
),
balances as (
  select monthly_flow.*,
    (monthly_flow.total_income_paise - monthly_flow.total_expenditure_paise)::bigint as monthly_surplus_paise,
    coalesce(sum(monthly_flow.total_income_paise - monthly_flow.total_expenditure_paise)
      over (
        partition by monthly_flow.apartment_id
        order by monthly_flow.billing_month
        rows between unbounded preceding and 1 preceding
      ), 0)::bigint as opening_available_paise
  from monthly_flows monthly_flow
)
select
  billing_month,
  opening_available_paise,
  net_collectible_maintenance_paise,
  maintenance_received_paise,
  pending_maintenance_paise,
  other_income_paise,
  total_income_paise,
  total_expenditure_paise,
  monthly_surplus_paise,
  (opening_available_paise + monthly_surplus_paise)::bigint as closing_available_paise,
  fully_paid_flats,
  partially_paid_flats,
  unpaid_flats,
  case
    when billed_to_date_paise <= 0 then 0
    else least(
      10000,
      greatest(0, (
        (billed_to_date_paise - pending_maintenance_paise)::numeric * 10000 / billed_to_date_paise
      )::integer)
    )
  end as collection_percentage_basis_points,
  expenditure_categories
from balances;

create or replace view public.live_public_expenditure_categories as
with target_apartment as (
  select id
  from public.apartments
  where name = 'MY ABODE THE SIRIUS'
  order by created_at, id
  limit 1
),
category_rows as (
  select expense.apartment_id, date_trunc('month', expense.expense_date)::date as billing_month,
    expense.category, sum(expense.amount_paise)::bigint as amount_paise
  from public.expenses expense
  join target_apartment apartment on apartment.id = expense.apartment_id
  where expense.approval_status <> 'rejected'
  group by expense.apartment_id, date_trunc('month', expense.expense_date)::date, expense.category

  union all

  select reversal.apartment_id, date_trunc('month', reversal.transaction_date)::date,
    'income_reversal', sum(reversal.amount_paise)::bigint
  from public.financial_ledger reversal
  join public.financial_ledger original on original.id = reversal.reversal_of
  join target_apartment apartment on apartment.id = reversal.apartment_id
  where reversal.source_type = 'reversal'
    and original.direction = 'credit'
    and reversal.direction = 'debit'
  group by reversal.apartment_id, date_trunc('month', reversal.transaction_date)::date
)
select billing_month, category, sum(amount_paise)::bigint as amount_paise
from category_rows
group by billing_month, category;

revoke all on public.live_public_financial_summaries, public.live_public_expenditure_categories
  from public, anon, authenticated;
grant select on public.live_public_financial_summaries, public.live_public_expenditure_categories
  to anon, authenticated;

comment on view public.live_public_financial_summaries is
  'Live monthly monetary aggregates for MY ABODE THE SIRIUS. Includes all non-rejected saved entries regardless of approval status; exposes no personal or transaction details.';
comment on view public.live_public_expenditure_categories is
  'Live anonymous expenditure totals grouped by month and category; exposes no dates, descriptions, recipients, or payment identifiers.';

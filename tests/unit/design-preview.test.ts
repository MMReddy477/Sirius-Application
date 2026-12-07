import { expect, it } from "vitest";
import { designPreviewStatements } from "../../src/lib/finance/design-preview";
import { paise } from "../../src/lib/finance/public-transparency";

it("keeps every sample month's categories, collection and carried balance consistent", () => {
  expect(designPreviewStatements).toHaveLength(7);
  designPreviewStatements.forEach((statement, index) => {
    const income = paise(statement.total_income_paise);
    const expenditure = paise(statement.total_expenditure_paise);
    const opening = paise(statement.opening_available_paise);
    expect(paise(statement.maintenance_received_paise) + paise(statement.other_income_paise)).toBe(income);
    expect(Object.values(statement.expenditure_categories).reduce<bigint>((sum, amount) => sum + paise(amount), 0n)).toBe(expenditure);
    expect(paise(statement.monthly_surplus_paise)).toBe(income - expenditure);
    expect(paise(statement.closing_available_paise)).toBe(opening + income - expenditure);
    expect(statement.fully_paid_flats + statement.partially_paid_flats + statement.unpaid_flats).toBe(20);
    if (index) expect(opening).toBe(paise(designPreviewStatements[index - 1].closing_available_paise));
  });
  const december = designPreviewStatements[6];
  expect(december.billing_month).toBe("2026-12-01");
  expect(paise(december.maintenance_per_flat_paise)).toBe(400000n);
  expect(paise(december.net_collectible_maintenance_paise)).toBe(8000000n);
  expect(paise(december.maintenance_received_paise)).toBe(7200000n);
});

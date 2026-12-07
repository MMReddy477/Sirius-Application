import type { FinancialSnapshot } from "./public-transparency";

// Temporary visual preview requested by the user. Never written to the database or returned by public APIs.
export const designPreviewSnapshot: FinancialSnapshot = {
  id: "design-preview",
  billing_month: "2026-11-01",
  financial_year: "2026-27",
  statement_status: "provisional",
  opening_available_paise: "5000000",
  reserve_fund_paise: "0",
  maintenance_per_flat_paise: "200000",
  net_collectible_maintenance_paise: "4000000",
  maintenance_received_paise: "3600000",
  previous_dues_collected_paise: "0",
  advance_payments_paise: "0",
  other_income_paise: "500000",
  total_income_paise: "4100000",
  total_expenditure_paise: "2850000",
  monthly_surplus_paise: "1250000",
  closing_available_paise: "6250000",
  fully_paid_flats: 18,
  partially_paid_flats: 0,
  unpaid_flats: 2,
  collection_percentage_basis_points: 9000,
  expenditure_categories: {
    water_tankers: "900000", security: "800000", "Electricity (Common)": "400000",
    housekeeping: "300000", lift_maintenance: "250000", other: "200000",
  },
  published_at: "2026-12-03T05:00:00Z",
};

export const designPreviewHistory = [6, 7, 8, 9, 10, 11, 12].map((month, index) => ({
  billing_month: `2026-${String(month).padStart(2, "0")}-01`,
  total_income_paise: [4000000, 3600000, 3800000, 4000000, 3800000, 4100000, 7700000][index],
  total_expenditure_paise: [3000000, 2600000, 2900000, 3300000, 3000000, 2850000, 2850000][index],
}));

// Each sample month has its own statement and a balance carried forward from the previous month.
let openingBalance = 600000n;
export const designPreviewStatements: FinancialSnapshot[] = designPreviewHistory.map(row => {
  const income = BigInt(row.total_income_paise);
  const expenditure = BigInt(row.total_expenditure_paise);
  const maintenance = income - 500000n;
  const maintenancePerFlat = row.billing_month === "2026-12-01" ? 400000n : 200000n;
  const netCollectibleMaintenance = maintenancePerFlat * 20n;
  const closing = openingBalance + income - expenditure;
  const categories = Object.entries(designPreviewSnapshot.expenditure_categories);
  let allocated = 0n;
  const expenditureCategories = Object.fromEntries(categories.map(([category, amount], index) => {
    const scaled = index === categories.length - 1 ? expenditure - allocated : BigInt(amount) * expenditure / 2850000n;
    allocated += scaled;
    return [category, scaled.toString()];
  }));
  const statement: FinancialSnapshot = {
    ...designPreviewSnapshot,
    id: `design-preview-${row.billing_month.slice(0, 7)}`,
    billing_month: row.billing_month,
    maintenance_per_flat_paise: maintenancePerFlat.toString(),
    net_collectible_maintenance_paise: netCollectibleMaintenance.toString(),
    opening_available_paise: openingBalance.toString(),
    maintenance_received_paise: maintenance.toString(),
    total_income_paise: income.toString(),
    total_expenditure_paise: expenditure.toString(),
    monthly_surplus_paise: (income - expenditure).toString(),
    closing_available_paise: closing.toString(),
    fully_paid_flats: Number(maintenance / maintenancePerFlat),
    partially_paid_flats: maintenance % maintenancePerFlat ? 1 : 0,
    unpaid_flats: 20 - Number(maintenance / maintenancePerFlat) - (maintenance % maintenancePerFlat ? 1 : 0),
    collection_percentage_basis_points: Number(maintenance * 10000n / netCollectibleMaintenance),
    expenditure_categories: expenditureCategories,
    published_at: row.billing_month === "2026-12-01"
      ? "2026-12-07T05:00:00Z"
      : new Date(Date.UTC(2026, Number(row.billing_month.slice(5, 7)), 3, 5)).toISOString(),
  };
  openingBalance = closing;
  return statement;
});

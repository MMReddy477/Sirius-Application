export type FinancialSnapshot = {
  id: string;
  billing_month: string;
  financial_year: string;
  statement_status: "draft" | "provisional" | "finalized" | "corrected";
  opening_available_paise: string | number;
  reserve_fund_paise: string | number;
  maintenance_per_flat_paise: string | number | null;
  net_collectible_maintenance_paise: string | number;
  maintenance_received_paise: string | number;
  previous_dues_collected_paise: string | number;
  advance_payments_paise: string | number;
  other_income_paise: string | number;
  total_income_paise: string | number;
  total_expenditure_paise: string | number;
  monthly_surplus_paise: string | number;
  closing_available_paise: string | number;
  fully_paid_flats: number;
  partially_paid_flats: number;
  unpaid_flats: number;
  collection_percentage_basis_points: number;
  expenditure_categories: Record<string, string | number>;
  published_at: string;
};

export type FinancialSummary = {
  billing_month: string;
  opening_available_paise: string | number;
  net_collectible_maintenance_paise: string | number;
  maintenance_received_paise: string | number;
  pending_maintenance_paise: string | number;
  other_income_paise: string | number;
  total_income_paise: string | number;
  total_expenditure_paise: string | number;
  monthly_surplus_paise: string | number;
  closing_available_paise: string | number;
  fully_paid_flats: number;
  partially_paid_flats: number;
  unpaid_flats: number;
  collection_percentage_basis_points: number;
  expenditure_categories: Record<string, string | number>;
};

export function paise(value: string | number | bigint | null | undefined): bigint {
  if (value === null || value === undefined || value === "") return 0n;
  if (typeof value === "bigint") return value;
  return BigInt(String(value).split(".")[0]);
}

export function availableBalancePaise(
  openingBalance: string | number | bigint | null | undefined,
  maintenanceReceived: string | number | bigint | null | undefined,
  otherIncome: string | number | bigint | null | undefined,
  expenses: string | number | bigint | null | undefined,
): bigint {
  return paise(openingBalance) + paise(maintenanceReceived) + paise(otherIncome) - paise(expenses);
}

export function formatInr(value: string | number | bigint | null | undefined): string {
  const amount = paise(value);
  const sign = amount < 0n ? "-" : "";
  const absolute = amount < 0n ? -amount : amount;
  const rupees = absolute / 100n;
  const fractions = (absolute % 100n).toString().padStart(2, "0");
  return `${sign}₹${rupees.toLocaleString("en-IN")}.${fractions}`;
}

export function outstandingMaintenance(
  billedPaise: bigint,
  validPaymentsPaise: bigint,
  approvedAdjustmentsPaise: bigint,
): bigint {
  return billedPaise - validPaymentsPaise - approvedAdjustmentsPaise;
}

export function collectionPercentage(
  verifiedAllocationsPaise: bigint,
  netCollectibleBillsPaise: bigint,
): number {
  if (netCollectibleBillsPaise === 0n) return 0;
  return Number((verifiedAllocationsPaise * 10000n) / netCollectibleBillsPaise);
}

import type { FinancialSnapshot } from "./public-transparency";
import { paise } from "./public-transparency";

export type PublishedHistoryRow = {
  billing_month: string;
  total_income_paise: string | number;
  total_expenditure_paise: string | number;
  monthly_surplus_paise: string | number;
};

export type AdminDataStatus = "loading" | "ready" | "error";
export type AdminDataSource = "published" | "empty";

export function selectAdminDashboardData(
  snapshot: FinancialSnapshot | null,
  history: PublishedHistoryRow[],
  status: AdminDataStatus,
) {
  if (status !== "ready") return { snapshot: null, history: [], source: "empty" as const };
  if (snapshot || history.length > 0) return { snapshot, history, source: "published" as const };
  return { snapshot: null, history: [], source: "empty" as const };
}

export function sumPublishedHistory(rows: PublishedHistoryRow[]) {
  return rows.reduce(
    (totals, row) => ({
      incomePaise: totals.incomePaise + paise(row.total_income_paise),
      expenditurePaise: totals.expenditurePaise + paise(row.total_expenditure_paise),
      surplusPaise: totals.surplusPaise + paise(row.monthly_surplus_paise),
    }),
    { incomePaise: 0n, expenditurePaise: 0n, surplusPaise: 0n },
  );
}

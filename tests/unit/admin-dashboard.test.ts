import { describe, expect, it } from "vitest";
import {
  selectAdminDashboardData,
  sumPublishedHistory,
} from "../../src/lib/finance/admin-dashboard";
import { designPreviewStatements } from "../../src/lib/finance/design-preview";

describe("approved dashboard history totals", () => {
  it("adds published statements using exact integer paise", () => {
    expect(sumPublishedHistory([
      { billing_month: "2026-01-01", total_income_paise: "10001", total_expenditure_paise: 4000, monthly_surplus_paise: 6001 },
      { billing_month: "2026-02-01", total_income_paise: 2999, total_expenditure_paise: "1000", monthly_surplus_paise: "1999" },
    ])).toEqual({ incomePaise: 13000n, expenditurePaise: 5000n, surplusPaise: 8000n });
  });

  it("returns zero totals when no approved statements exist", () => {
    expect(sumPublishedHistory([])).toEqual({ incomePaise: 0n, expenditurePaise: 0n, surplusPaise: 0n });
  });

  it("does not substitute sample statements when no approved data exists", () => {
    expect(selectAdminDashboardData(null, [], "ready")).toEqual({
      snapshot: null,
      history: [],
      source: "empty",
    });
  });

  it("prefers published records and never substitutes samples after a fetch error", () => {
    const approvedSnapshot = { ...designPreviewStatements[6], id: "approved-december" };
    expect(selectAdminDashboardData(approvedSnapshot, [], "ready").source).toBe("published");
    expect(selectAdminDashboardData(null, [], "error").source).toBe("empty");
  });

  it("uses published history without adding sample rows", () => {
    const history = [{
      billing_month: "2026-12-01",
      total_income_paise: "50000",
      total_expenditure_paise: "20000",
      monthly_surplus_paise: "30000",
    }];
    expect(selectAdminDashboardData(null, history, "ready")).toEqual({
      snapshot: null,
      history,
      source: "published",
    });
  });
});

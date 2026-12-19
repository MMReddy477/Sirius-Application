import { describe, expect, it } from "vitest";
import { summarizeAdminCashFlows, nextReportingMonth, isAdminFinancialSummary } from "../../src/lib/finance/admin-summary";

describe("saved Admin monthly account totals", () => {
  const flows = [
    { date: "2026-10-01", amount: "100000", kind: "maintenance" as const },
    { date: "2026-11-05", amount: "60000", kind: "maintenance" as const },
    { date: "2026-11-20", amount: "20000", kind: "expense" as const },
    { date: "2026-12-05", amount: "80000", kind: "maintenance" as const },
    { date: "2026-12-10", amount: "500", kind: "income" as const },
    { date: "2026-12-20", amount: "25000", kind: "expense" as const },
    { date: "2027-01-02", amount: "999999", kind: "maintenance" as const },
  ];

  it("carries the previous closing balance into each selected month", () => {
    const november = summarizeAdminCashFlows("2026-11", flows);
    const december = summarizeAdminCashFlows("2026-12", flows);
    expect(november).toEqual({ month: "2026-11", openingPaise: "100000", maintenanceReceivedPaise: "60000",
      otherIncomePaise: "0", expensesPaise: "20000", closingPaise: "140000" });
    expect(december).toEqual({ month: "2026-12", openingPaise: "140000", maintenanceReceivedPaise: "80000",
      otherIncomePaise: "500", expensesPaise: "25000", closingPaise: "195500" });
    expect(december.openingPaise).toBe(november.closingPaise);
  });

  it("uses India time for receipts at the month boundary", () => {
    expect(summarizeAdminCashFlows("2026-12", [
      { date: "2026-11-30T18:29:59.000Z", amount: "100", kind: "maintenance" },
      { date: "2026-11-30T18:30:00.000Z", amount: "200", kind: "maintenance" },
      { date: "2026-12-31T18:30:00.000Z", amount: "400", kind: "maintenance" },
    ])).toMatchObject({ openingPaise: "100", maintenanceReceivedPaise: "200", closingPaise: "300" });
  });

  it("preserves negative balances, refunds, reversals and exact large amounts", () => {
    expect(summarizeAdminCashFlows("2026-12", [
      { date: "2026-11-01", amount: "900719925474099301", kind: "expense" },
      { date: "2026-12-01", amount: "11", kind: "refund" },
      { date: "2026-12-01", amount: "9", kind: "income_reversal" },
    ])).toMatchObject({ openingPaise: "-900719925474099301", otherIncomePaise: "11", expensesPaise: "9", closingPaise: "-900719925474099299" });
  });

  it("returns zero for a successfully loaded empty month and carries balances through gaps", () => {
    expect(summarizeAdminCashFlows("2026-09", [])).toMatchObject({ openingPaise: "0", maintenanceReceivedPaise: "0", closingPaise: "0" });
    expect(summarizeAdminCashFlows("2027-03", flows).openingPaise).toBe("1195499");
    expect(nextReportingMonth("2026-12")).toBe("2027-01");
  });

  it("rejects malformed amounts and mismatched response periods", () => {
    expect(() => summarizeAdminCashFlows("2026-12", [{ date: "2026-12-01", amount: Number.MAX_SAFE_INTEGER + 1, kind: "income" }])).toThrow();
    expect(() => summarizeAdminCashFlows("2026-13", [])).toThrow();
    expect(isAdminFinancialSummary(summarizeAdminCashFlows("2026-11", []), "2026-12")).toBe(false);
  });
});

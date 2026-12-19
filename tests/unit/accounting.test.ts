import { describe, expect, it } from "vitest";
import {
  allocateMaintenancePayment,
  generateMonthlyBills,
  maintenanceBillStatus,
  outstandingMaintenancePaise,
} from "../../src/lib/finance/accounting";
import { calculateMaintenanceCollectionTotal, calculateMaintenanceTotals } from "../../src/lib/finance/maintenance";

describe("maintenance accounting rules", () => {
  it("calculates all-flat maintenance from the configured rate until monthly bills exist", () => {
    expect(calculateMaintenanceCollectionTotal([], 200000n, 20)).toBe(4000000n);
    expect(calculateMaintenanceCollectionTotal([], null, 20)).toBeNull();
    expect(calculateMaintenanceCollectionTotal([
      { billed: true, expectedPaise: 200000n, receivedPaise: 0n, previousPendingPaise: 5000n },
      { billed: false, expectedPaise: null, receivedPaise: 0n, previousPendingPaise: 0n },
    ], 200000n, 20)).toBe(205000n);
  });

  it("keeps previous dues out of received income and excludes unbilled rates from totals", () => {
    expect(calculateMaintenanceTotals([
      {
        billed: true,
        expectedPaise: 2000n,
        receivedPaise: 500n,
        paidToDatePaise: 1500n,
        previousPendingPaise: 300n,
      },
      {
        billed: false,
        expectedPaise: 4000n,
        receivedPaise: 0n,
        paidToDatePaise: 0n,
        previousPendingPaise: 0n,
      },
    ])).toEqual({
      expectedPaise: 2000n,
      receivedPaise: 500n,
      pendingPaise: 800n,
    });
  });

  it("generates eligible bills once and keeps carried dues separate from this month's charge", () => {
    const candidates = [
      { flatId: "flat-101", monthlyRatePaise: 250000n, previousDuesPaise: 100000n, eligible: true },
      { flatId: "flat-102", monthlyRatePaise: 250000n, previousDuesPaise: 0n, eligible: true },
      { flatId: "flat-103", monthlyRatePaise: null, previousDuesPaise: 0n, eligible: true },
      { flatId: "flat-104", monthlyRatePaise: 250000n, previousDuesPaise: 0n, eligible: false },
    ];

    const bills = generateMonthlyBills(candidates, "2026-12", new Set(["flat-102:2026-12"]));
    expect(bills).toEqual([{
      flatId: "flat-101",
      billingMonth: "2026-12",
      billedAmountPaise: 250000n,
      previousDuesPaise: 100000n,
    }]);
    expect(generateMonthlyBills(candidates, "2026-12", new Set(["flat-101:2026-12"]))).toHaveLength(1);
    expect(generateMonthlyBills([
      candidates[0],
      candidates[0],
    ], "2026-12", new Set())).toHaveLength(1);
    expect(generateMonthlyBills(candidates, "2026-12", new Set([
      "flat-101:2026-12",
      "flat-102:2026-12",
    ]))).toHaveLength(0);
    expect(bills[0].billedAmountPaise).toBe(250000n);
  });

  it("allocates verified receipts oldest-first and records any remainder as advance", () => {
    const result = allocateMaintenancePayment(35000n, [
      { billId: "new", billingMonth: "2026-12", billedAmountPaise: 20000n, allocatedAmountPaise: 0n },
      { billId: "old", billingMonth: "2026-11", billedAmountPaise: 30000n, allocatedAmountPaise: 10000n },
    ]);

    expect(result).toEqual({
      allocations: [
        { billId: "old", amountPaise: 20000n },
        { billId: "new", amountPaise: 15000n },
      ],
      advancePaise: 0n,
    });
  });

  it("does not turn carried dues into income and leaves overpayments as advance", () => {
    const result = allocateMaintenancePayment(50000n, [
      { billId: "bill", billingMonth: "2026-12", billedAmountPaise: 30000n, allocatedAmountPaise: 0n },
    ]);

    expect(result.allocations).toEqual([{ billId: "bill", amountPaise: 30000n }]);
    expect(result.advancePaise).toBe(20000n);
    expect(outstandingMaintenancePaise([
      { billId: "bill", billingMonth: "2026-12", billedAmountPaise: 30000n, allocatedAmountPaise: 30000n },
    ])).toBe(0n);
    expect(maintenanceBillStatus(30000n, 30000n, result.advancePaise)).toBe("advance");
  });

  it("identifies unpaid, partially paid, fully paid, and not-billed flats", () => {
    expect(maintenanceBillStatus(null, 0n)).toBe("not_billed");
    expect(maintenanceBillStatus(10000n, 0n)).toBe("unpaid");
    expect(maintenanceBillStatus(10000n, 4000n)).toBe("partially_paid");
    expect(maintenanceBillStatus(10000n, 10000n)).toBe("fully_paid");
  });

  it("rejects malformed months and invalid or over-allocated amounts", () => {
    expect(() => generateMonthlyBills([], "2026-13", new Set())).toThrow("YYYY-MM");
    expect(() => allocateMaintenancePayment(0n, [])).toThrow("greater than zero");
    expect(() => outstandingMaintenancePaise([
      { billId: "bill", billingMonth: "2026-12", billedAmountPaise: 100n, allocatedAmountPaise: 101n },
    ])).toThrow("over-allocated");
  });
});

export type BillCandidate = {
  flatId: string;
  monthlyRatePaise: bigint | null;
  previousDuesPaise: bigint;
  eligible: boolean;
};

export type MonthlyBill = {
  flatId: string;
  billingMonth: string;
  billedAmountPaise: bigint;
  previousDuesPaise: bigint;
};

export type PaymentAllocationBill = {
  billId: string;
  billingMonth: string;
  billedAmountPaise: bigint;
  allocatedAmountPaise: bigint;
};

export type PaymentAllocation = {
  billId: string;
  amountPaise: bigint;
};

export function generateMonthlyBills(
  candidates: BillCandidate[],
  billingMonth: string,
  existingBillKeys: ReadonlySet<string>,
): MonthlyBill[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)) {
    throw new Error("Billing month must use YYYY-MM format.");
  }

  const generatedKeys = new Set(existingBillKeys);
  return candidates.flatMap(candidate => {
    if (!candidate.eligible || candidate.monthlyRatePaise === null) return [];
    if (candidate.monthlyRatePaise < 0n || candidate.previousDuesPaise < 0n) {
      throw new Error("Bill amounts cannot be negative.");
    }

    const key = `${candidate.flatId}:${billingMonth}`;
    if (generatedKeys.has(key)) return [];
    generatedKeys.add(key);

    return [{
      flatId: candidate.flatId,
      billingMonth,
      billedAmountPaise: candidate.monthlyRatePaise,
      previousDuesPaise: candidate.previousDuesPaise,
    }];
  });
}

export function allocateMaintenancePayment(
  amountPaise: bigint,
  bills: PaymentAllocationBill[],
): { allocations: PaymentAllocation[]; advancePaise: bigint } {
  if (amountPaise <= 0n) throw new Error("Payment amount must be greater than zero.");

  let remainingPaise = amountPaise;
  const allocations: PaymentAllocation[] = [];
  const oldestFirst = [...bills].sort((left, right) =>
    left.billingMonth.localeCompare(right.billingMonth) || left.billId.localeCompare(right.billId),
  );

  for (const bill of oldestFirst) {
    const outstandingPaise = bill.billedAmountPaise - bill.allocatedAmountPaise;
    if (outstandingPaise < 0n) throw new Error("A bill cannot have over-allocated payments.");
    const allocatedPaise = remainingPaise < outstandingPaise ? remainingPaise : outstandingPaise;
    if (allocatedPaise > 0n) {
      allocations.push({ billId: bill.billId, amountPaise: allocatedPaise });
      remainingPaise -= allocatedPaise;
    }
    if (remainingPaise === 0n) break;
  }

  return { allocations, advancePaise: remainingPaise };
}

export function maintenanceBillStatus(
  billedAmountPaise: bigint | null,
  allocatedAmountPaise: bigint,
  availableAdvancePaise = 0n,
): "not_billed" | "unpaid" | "partially_paid" | "fully_paid" | "advance" {
  if (billedAmountPaise === null) return "not_billed";
  if (billedAmountPaise < 0n || allocatedAmountPaise < 0n || availableAdvancePaise < 0n) {
    throw new Error("Maintenance amounts cannot be negative.");
  }
  if (allocatedAmountPaise > billedAmountPaise) return "advance";
  if (allocatedAmountPaise === billedAmountPaise && availableAdvancePaise > 0n) return "advance";
  if (allocatedAmountPaise === billedAmountPaise) return "fully_paid";
  if (allocatedAmountPaise > 0n) return "partially_paid";
  return "unpaid";
}

export function outstandingMaintenancePaise(
  bills: PaymentAllocationBill[],
): bigint {
  return bills.reduce((total, bill) => {
    if (bill.billedAmountPaise < 0n || bill.allocatedAmountPaise < 0n) {
      throw new Error("Maintenance amounts cannot be negative.");
    }
    const outstanding = bill.billedAmountPaise - bill.allocatedAmountPaise;
    if (outstanding < 0n) throw new Error("A bill cannot have over-allocated payments.");
    return total + outstanding;
  }, 0n);
}

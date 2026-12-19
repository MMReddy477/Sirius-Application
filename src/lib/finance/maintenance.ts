export type MaintenanceTotalInput = {
  billed: boolean;
  expectedPaise: bigint | null;
  receivedPaise: bigint;
  paidToDatePaise?: bigint;
  previousPendingPaise: bigint;
};

export function calculateMaintenanceCollectionTotal(
  records: MaintenanceTotalInput[],
  monthlyRatePaise: bigint | null,
  flatCount: number,
): bigint | null {
  const billedRecords = records.filter(record => record.billed);
  if (billedRecords.length) {
    return billedRecords.reduce(
      (total, record) => total + (record.expectedPaise ?? 0n) + record.previousPendingPaise,
      0n,
    );
  }
  return monthlyRatePaise === null ? null : monthlyRatePaise * BigInt(flatCount);
}

export function calculateMaintenanceTotals(records: MaintenanceTotalInput[]) {
  return records.reduce((totals, record) => {
    if (!record.billed) return totals;
    const expected = record.expectedPaise ?? 0n;
    const paidToDate = record.paidToDatePaise ?? record.receivedPaise;
    const currentPending = expected > paidToDate
      ? expected - paidToDate
      : 0n;
    return {
      expectedPaise: totals.expectedPaise + expected,
      receivedPaise: totals.receivedPaise + record.receivedPaise,
      pendingPaise: totals.pendingPaise + record.previousPendingPaise + currentPending,
    };
  }, { expectedPaise: 0n, receivedPaise: 0n, pendingPaise: 0n });
}

export function calculateMaintenanceStatus(
  billed: boolean,
  expectedPaise: bigint | null,
  paidToDatePaise: bigint,
): "paid" | "partial" | "unpaid" | "not_billed" {
  if (!billed || expectedPaise === null) return "not_billed";
  if (paidToDatePaise >= expectedPaise) return "paid";
  return paidToDatePaise > 0n ? "partial" : "unpaid";
}

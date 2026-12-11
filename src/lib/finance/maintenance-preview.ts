import { apartmentFlats } from "../apartment/flat-layout";
import type { MaintenanceFlatRecord } from "./maintenance-client";

const paymentModes = ["upi", "bank_transfer", "cash", "cheque"];

export function createMaintenancePreviewRecords(
  month: string,
  seed: number,
  configuredMonthlyRatePaise: bigint | null = null,
): MaintenanceFlatRecord[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error("Maintenance preview requires a valid YYYY-MM month.");
  }

  let state = seed >>> 0 || 1;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const [year, monthNumber] = month.split("-").map(Number);
  const monthlyRatePaise = configuredMonthlyRatePaise ?? 400000n;

  const requiredStatuses: MaintenanceFlatRecord["status"][] = ["paid", "partial", "unpaid", "not_billed"];
  const previewStatuses = Array.from({ length: apartmentFlats.length }, (_, index) => {
    if (index < requiredStatuses.length) return requiredStatuses[index];
    const statusRoll = random();
    return statusRoll < 0.15 ? "not_billed"
      : statusRoll < 0.43 ? "unpaid"
        : statusRoll < 0.68 ? "partial" : "paid";
  });
  for (let index = previewStatuses.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [previewStatuses[index], previewStatuses[swapIndex]] = [previewStatuses[swapIndex], previewStatuses[index]];
  }

  return apartmentFlats.map((flat, index) => {
    const status = previewStatuses[index];
    const billed = status !== "not_billed";
    const expectedPaise = billed ? monthlyRatePaise : null;
    const paidToDatePaise = expectedPaise === null || status === "unpaid"
      ? 0n
      : status === "paid"
        ? expectedPaise
        : expectedPaise - BigInt(100 + Math.floor(random() * Number(expectedPaise / 100n - 100n))) * 100n;
    const previousPendingPaise = Math.floor(random() * 4) === 0 ? BigInt(500 + Math.floor(random() * 16) * 100) * 100n : 0n;
    const receivedDay = paidToDatePaise > 0n ? 1 + Math.floor(random() * 28) : 0;

    return {
      flat: flat.number,
      flatId: null,
      floor: flat.floor,
      resident: `Demo Resident ${flat.number}`,
      phone: null,
      billingMonth: month,
      billed,
      monthlyRatePaise,
      expectedPaise,
      receivedPaise: paidToDatePaise,
      paidToDatePaise,
      previousPendingPaise,
      outstandingPaise: previousPendingPaise + (expectedPaise === null || expectedPaise <= paidToDatePaise ? 0n : expectedPaise - paidToDatePaise),
      receivedDate: receivedDay ? `${year}-${String(monthNumber).padStart(2, "0")}-${String(receivedDay).padStart(2, "0")}T12:00:00.000Z` : null,
      paymentMode: paidToDatePaise > 0n ? paymentModes[Math.floor(random() * paymentModes.length)] : "",
      status,
      pendingPayments: [],
      verifiedPayments: [],
    };
  });
}

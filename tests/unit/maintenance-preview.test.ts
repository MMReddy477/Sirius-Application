import { describe, expect, it } from "vitest";
import { createMaintenancePreviewRecords } from "../../src/lib/finance/maintenance-preview";

describe("maintenance randomized preview data", () => {
  it("covers every maintenance status without assigning real resident or flat IDs", () => {
    const records = createMaintenancePreviewRecords("2026-12", 12345);

    expect(records).toHaveLength(20);
    expect(new Set(records.map(record => record.status))).toEqual(new Set(["paid", "partial", "unpaid", "not_billed"]));
    expect(records.every(record => record.flatId === null && record.phone === null && record.resident?.startsWith("Demo Resident "))).toBe(true);
    expect(records.map(record => record.status)).not.toEqual(
      createMaintenancePreviewRecords("2026-12", 54321).map(record => record.status),
    );
  });

  it("uses the configured shared maintenance rate for every flat", () => {
    const sharedRate = 245050n;
    const records = createMaintenancePreviewRecords("2026-12", 12345, sharedRate);

    expect(records.every(record => record.monthlyRatePaise === sharedRate)).toBe(true);
    expect(records.every(record => !record.billed || record.expectedPaise === sharedRate)).toBe(true);
  });
});

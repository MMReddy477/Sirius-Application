import { describe, expect, it } from "vitest";
import {
  collectionPercentage,
  outstandingMaintenance,
  paise,
  formatInr,
} from "../../src/lib/finance/public-transparency";

describe("public financial calculations", () => {
  it("uses integer paise and handles zero net bills", () => {
    expect(paise("100050")).toBe(100050n);
    expect(formatInr("100050")).toBe("₹1,000.50");
    expect(collectionPercentage(0n, 0n)).toBe(0);
  });

  it("calculates outstanding maintenance with payments and adjustments", () => {
    expect(outstandingMaintenance(100000n, 60000n, 10000n)).toBe(30000n);
  });

  it("calculates collection percentage in basis points", () => {
    expect(collectionPercentage(75000n, 100000n)).toBe(7500);
  });

  it("handles advance and partial allocation without changing collection formula", () => {
    expect(collectionPercentage(25000n, 100000n)).toBe(2500);
  });
});

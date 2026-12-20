import { describe, expect, it } from "vitest";
import { calculateTankerTotal, maxMoneyPaise, parseMoney } from "../../src/lib/forms/validation";
import { signInErrorMessage } from "../../src/lib/forms/auth-errors";

describe("exact money entry and live tanker totals", () => {
  it("accepts paise and Indian/international grouping without rounding", () => {
    expect(parseMoney("0.01")).toBe(1n);
    expect(parseMoney(" 1,23,456.78 ")).toBe(12345678n);
    expect(parseMoney("123,456.78")).toBe(12345678n);
    expect(parseMoney("92233720368547758.07")).toBe(maxMoneyPaise);
    for (const input of ["", "-10", "1.001", "NaN", "Infinity", "1e3", "1,2,3", "12,345,67", "92233720368547758.08", "9".repeat(100)]) expect(parseMoney(input)).toBeNull();
  });
  it("recalculates cents exactly and rejects fractional, excessive and overflowing counts", () => {
    expect(calculateTankerTotal("4500.25", "2")).toBe(900050n);
    expect(calculateTankerTotal("4500.25", "3")).toBe(1350075n);
    expect(calculateTankerTotal("0.01", "10000")).toBe(10000n);
    for (const count of ["", "0", "-1", "1.5", "10001", "1e2"]) expect(calculateTankerTotal("4500", count)).toBeNull();
    expect(calculateTankerTotal("92233720368547758.07", "2")).toBeNull();
    expect(calculateTankerTotal("0", "2")).toBeNull();
    expect(calculateTankerTotal("bad", "2")).toBeNull();
  });
});

describe("sign-in feedback", () => {
  it("distinguishes wrong credentials, throttling, unavailable service and connection failures", () => {
    expect(signInErrorMessage({ code: "invalid_credentials" })).toBe("Incorrect email or password. Please try again.");
    expect(signInErrorMessage({ status: 429 })).toContain("Too many sign-in attempts");
    expect(signInErrorMessage({ status: 503 })).toContain("temporarily unavailable");
    expect(signInErrorMessage(new TypeError("Failed to fetch"))).toContain("internet connection");
    expect(signInErrorMessage({ code: "email_not_confirmed" })).toContain("Confirm your email");
    expect(signInErrorMessage(new Error("private internal error details"))).not.toContain("private");
  });
});

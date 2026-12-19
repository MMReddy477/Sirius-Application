import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GET } from "../../app/api/admin/financial-summary/route";
import { getAdminSettingsContext } from "../../src/lib/admin/settings-server";

vi.mock("../../src/lib/admin/settings-server", () => ({
  getAdminSettingsContext: vi.fn(), privateHeaders: { "Cache-Control": "private, no-store" },
}));

type Row = Record<string, string>;
let tables: Record<string, Row[]>;
let failingTable = "";
const calls: { table: string; filters: [string, string, unknown][]; start: number }[] = [];
const from = vi.fn((table: string) => {
  const filters: [string, string, unknown][] = [];
  const query = {
    select: () => query,
    eq: (column: string, value: unknown) => { filters.push(["eq", column, value]); return query; },
    in: (column: string, value: unknown[]) => { filters.push(["in", column, value]); return query; },
    lt: (column: string, value: string) => { filters.push(["lt", column, value]); return query; },
    order: () => query,
    range: async (start: number, end: number) => {
      calls.push({ table, filters, start });
      if (table === failingTable) return { data: null, error: { message: "Database unavailable" } };
      const rows = (tables[table] ?? []).filter(row => filters.every(([op, key, value]) =>
        op === "eq" ? row[key] === value : op === "in" ? (value as unknown[]).includes(row[key]) : row[key] < String(value)));
      return { data: rows.slice(start, end + 1), error: null };
    },
  };
  return query;
});

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  failingTable = "";
  tables = {
    maintenance_payments: [
      { apartment_id: "apartment-1", status: "verified", received_at: "2026-11-05T00:00:00Z", received_amount_paise: "60000" },
      { apartment_id: "apartment-1", status: "verified", received_at: "2026-12-05T00:00:00Z", received_amount_paise: "80000" },
      { apartment_id: "other-apartment", status: "verified", received_at: "2026-12-05T00:00:00Z", received_amount_paise: "999999" },
      { apartment_id: "apartment-1", status: "pending_verification", received_at: "2026-12-05T00:00:00Z", received_amount_paise: "999999" },
      { apartment_id: "apartment-1", status: "verified", received_at: "2027-01-05T00:00:00Z", received_amount_paise: "999999" },
    ],
    expenses: [{ apartment_id: "apartment-1", approval_status: "posted", expense_date: "2026-12-10", amount_paise: "20000" }],
  };
  vi.mocked(getAdminSettingsContext).mockResolvedValue({ context: {
    supabase: { from } as unknown as SupabaseClient,
    apartmentId: "apartment-1", userId: "admin-1", role: "admin",
  } });
});

describe("protected Admin financial summary endpoint", () => {
  it("uses only the authorized apartment and accepted records before the selected month's end", async () => {
    const response = await GET(new NextRequest("http://localhost/api/admin/financial-summary?month=2026-12"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ summary: { month: "2026-12", openingPaise: "60000",
      maintenanceReceivedPaise: "80000", otherIncomePaise: "0", expensesPaise: "20000", closingPaise: "120000" } });
    expect(calls).toHaveLength(4);
    for (const call of calls) expect(call.filters).toContainEqual(["eq", "apartment_id", "apartment-1"]);
  });

  it("does not read any accounting table when access is denied or the month is invalid", async () => {
    vi.mocked(getAdminSettingsContext).mockResolvedValue({ response: NextResponse.json({ error: "Sign in required" }, { status: 401 }) });
    expect((await GET(new NextRequest("http://localhost/api/admin/financial-summary?month=2026-12"))).status).toBe(401);
    expect((await GET(new NextRequest("http://localhost/api/admin/financial-summary?month=2026-13"))).status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it("reads more than one page of saved records", async () => {
    tables.expenses = [];
    tables.maintenance_payments = Array.from({ length: 1001 }, () => ({
      apartment_id: "apartment-1", status: "verified", received_at: "2026-12-05T00:00:00Z", received_amount_paise: "100",
    }));
    const response = await GET(new NextRequest("http://localhost/api/admin/financial-summary?month=2026-12"));
    expect((await response.json()).summary.maintenanceReceivedPaise).toBe("100100");
    expect(calls.some(call => call.table === "maintenance_payments" && call.start === 1000)).toBe(true);
  });

  it("reports unavailable data instead of returning zero totals on a database failure", async () => {
    failingTable = "other_income";
    const response = await GET(new NextRequest("http://localhost/api/admin/financial-summary?month=2026-12"));
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty("summary");
  });
});

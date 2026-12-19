import { NextRequest, NextResponse } from "next/server";
import { getAdminSettingsContext, privateHeaders } from "@/src/lib/admin/settings-server";
import { isReportingMonth, nextReportingMonth, summarizeAdminCashFlows } from "@/src/lib/finance/admin-summary";

// Supabase caps ordinary reads. Read every page so older records remain in the carried balance.
async function allRows<T>(load: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let start = 0; ; start += 1000) {
    const result = await load(start, start + 999);
    if (result.error || !result.data) throw new Error("Saved account records could not be loaded.");
    rows.push(...result.data);
    if (result.data.length < 1000) return rows;
  }
}

export async function GET(request: NextRequest) {
  const month = request.nextUrl.searchParams.get("month");
  if (!isReportingMonth(month) || month.startsWith("9999")) {
    return NextResponse.json({ error: "Select a valid reporting month and year." }, { status: 400, headers: privateHeaders });
  }
  try {
    const access = await getAdminSettingsContext();
    if ("response" in access) return access.response;
    const { supabase, apartmentId } = access.context;
    const endDate = `${nextReportingMonth(month)}-01`;
    const endTimestamp = `${endDate}T00:00:00+05:30`;
    const [payments, expenses, income, reversals] = await Promise.all([
      allRows<{ received_at: string; received_amount_paise: string | number }>((start, end) => supabase
        .from("maintenance_payments").select("received_at,received_amount_paise")
        .eq("apartment_id", apartmentId).eq("status", "verified").lt("received_at", endTimestamp)
        .order("id").range(start, end)),
      allRows<{ expense_date: string; amount_paise: string | number }>((start, end) => supabase
        .from("expenses").select("expense_date,amount_paise")
        .eq("apartment_id", apartmentId).in("approval_status", ["posted", "approved"]).lt("expense_date", endDate)
        .order("id").range(start, end)),
      allRows<{ received_at: string; amount_paise: string | number }>((start, end) => supabase
        .from("other_income").select("received_at,amount_paise")
        .eq("apartment_id", apartmentId).eq("approval_status", "approved").lt("received_at", endTimestamp)
        .order("id").range(start, end)),
      allRows<{ transaction_date: string; direction: string; amount_paise: string | number }>((start, end) => supabase
        .from("financial_ledger").select("transaction_date,direction,amount_paise")
        .eq("apartment_id", apartmentId).eq("source_type", "reversal").lt("transaction_date", endDate)
        .order("id").range(start, end)),
    ]);
    const summary = summarizeAdminCashFlows(month, [
      ...payments.map(row => ({ date: row.received_at, amount: row.received_amount_paise, kind: "maintenance" as const })),
      ...expenses.map(row => ({ date: row.expense_date, amount: row.amount_paise, kind: "expense" as const })),
      ...income.map(row => ({ date: row.received_at, amount: row.amount_paise, kind: "income" as const })),
      ...reversals.map(row => ({ date: row.transaction_date, amount: row.amount_paise,
        kind: row.direction === "credit" ? "refund" as const : "income_reversal" as const })),
    ]);
    return NextResponse.json({ summary }, { headers: privateHeaders });
  } catch (error) {
    console.error("Admin financial summary lookup failed.", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Dashboard totals could not be loaded. Please retry." }, { status: 503, headers: privateHeaders });
  }
}

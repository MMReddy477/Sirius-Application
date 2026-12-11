import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/src/lib/supabase/config";

export async function GET(request: NextRequest) {
  const config = getSupabasePublicConfig();
  if (!config) return NextResponse.json({ rows: [] });

  const period = request.nextUrl.searchParams.get("period");
  const supabase = createClient(config.url, config.key);
  let snapshotQuery = supabase
    .from("approved_public_financial_summaries")
    .select("id,billing_month,statement_status,published_at")
    .order("billing_month", { ascending: false })
    .limit(1);

  if (period) {
    const [year, month] = period.split("-").map(Number);
    const start = new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
    const end = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    snapshotQuery = supabase
      .from("approved_public_financial_summaries")
      .select("id,billing_month,statement_status,published_at")
      .gte("billing_month", start)
      .lt("billing_month", end)
      .limit(1);
  }

  const { data: snapshots, error: snapshotError } = await snapshotQuery;
  if (snapshotError) {
    return NextResponse.json({ error: "Approved expenditure details are unavailable." }, { status: 503 });
  }
  if (!snapshots?.[0]) {
    return NextResponse.json({ rows: [], snapshot: null });
  }

  const snapshot = snapshots[0];
  const { data, error } = await supabase
    .from("approved_public_expenditure_details")
    .select("transaction_date,category,description,amount_paise")
    .eq("snapshot_id", snapshot.id)
    .order("transaction_date", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Approved expenditure details are unavailable." }, { status: 503 });
  }

  return NextResponse.json({ rows: data ?? [], snapshot });
}

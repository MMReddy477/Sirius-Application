import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/src/lib/supabase/config";

const publicHeaders = { "Cache-Control": "no-store, max-age=0" };

export async function GET(request: NextRequest) {
  const config = getSupabasePublicConfig();
  if (!config) {
    return NextResponse.json({ snapshot: null, history: [], availablePeriods: [] }, { headers: publicHeaders });
  }

  const supabase = createClient(config.url, config.key);
  const month = request.nextUrl.searchParams.get("month");
  const year = request.nextUrl.searchParams.get("year");

  if ((month && !year) || (year && !/^\d{4}$/.test(year)) || (month && (!/^\d{1,2}$/.test(month) || Number(month) < 1 || Number(month) > 12))) {
    return NextResponse.json({ error: "Select a valid reporting month and year." }, { status: 400, headers: publicHeaders });
  }

  let query = supabase
    .from("live_public_financial_summaries")
    .select("*")
    .order("billing_month", { ascending: false })
    .limit(1);

  if (month && year) {
    const start = `${year}-${month.padStart(2, "0")}-01`;
    query = supabase
      .from("live_public_financial_summaries")
      .select("*")
      .eq("billing_month", start)
      .limit(1);
  } else if (year) {
    query = query
      .gte("billing_month", `${year}-01-01`)
      .lte("billing_month", `${year}-12-31`);
  }

  const { data, error } = await query;
  if (error) {
    console.error("Live public financial summary lookup failed.", error);
    return NextResponse.json({ snapshot: null, history: [], error: "Live financial data is unavailable." }, { status: 503, headers: publicHeaders });
  }

  const historyYear = year ?? data?.[0]?.billing_month.slice(0, 4) ?? new Date().getUTCFullYear().toString();
  const [{ data: history, error: historyError }, { data: periods, error: periodsError }] = await Promise.all([
    supabase
      .from("live_public_financial_summaries")
      .select("billing_month,total_income_paise,total_expenditure_paise,monthly_surplus_paise")
      .gte("billing_month", `${historyYear}-01-01`)
      .lte("billing_month", `${historyYear}-12-31`)
      .order("billing_month", { ascending: true }),
    supabase
      .from("live_public_financial_summaries")
      .select("billing_month")
      .order("billing_month", { ascending: false }),
  ]);
  if (historyError || periodsError) {
    console.error("Live public financial history lookup failed.", { historyError, periodsError });
    return NextResponse.json({ snapshot: null, history: [], availablePeriods: [], error: "Live financial data is unavailable." }, { status: 503, headers: publicHeaders });
  }

  return NextResponse.json({
    snapshot: data?.[0] ?? null,
    history: history ?? [],
    availablePeriods: periods?.map(period => period.billing_month) ?? [],
  }, { headers: publicHeaders });
}

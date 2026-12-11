import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/src/lib/supabase/config";

const publicHeaders = { "Cache-Control": "no-store, max-age=0" };

export async function GET(request: NextRequest) {
  const config = getSupabasePublicConfig();
  if (!config) return NextResponse.json({ rows: [] }, { headers: publicHeaders });

  const period = request.nextUrl.searchParams.get("period");
  if (period && !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    return NextResponse.json({ error: "Select a valid reporting month." }, { status: 400, headers: publicHeaders });
  }

  const supabase = createClient(config.url, config.key);
  const [year, month] = (period ?? "").split("-").map(Number);
  const billingMonth = period
    ? `${year}-${String(month).padStart(2, "0")}-01`
    : undefined;
  let query = supabase
    .from("live_public_expenditure_categories")
    .select("billing_month,category,amount_paise")
    .order("amount_paise", { ascending: false });
  if (billingMonth) query = query.eq("billing_month", billingMonth);

  const { data, error } = await query;

  if (error) {
    console.error("Live public expenditure lookup failed.", error);
    return NextResponse.json({ error: "Live expenditure totals are unavailable." }, { status: 503, headers: publicHeaders });
  }

  return NextResponse.json({ rows: data ?? [] }, { headers: publicHeaders });
}

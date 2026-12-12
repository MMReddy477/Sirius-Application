import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { missingStandardApartmentFlats } from "@/src/lib/apartment/flat-layout";
import { getSupabasePublicConfig } from "@/src/lib/supabase/config";

const publicHeaders = { "Cache-Control": "no-store, max-age=0" };
const maxBigint = 9223372036854775807n;

export async function GET() {
  const config = getSupabasePublicConfig();
  if (!config) {
    return NextResponse.json({
      ratePaisePerSqFt: "0",
      flats: missingStandardApartmentFlats([]).map(flat => ({ ...flat, contributionPaise: "0" })),
    }, { headers: publicHeaders });
  }

  const supabase = createClient(config.url, config.key);
  const { data, error } = await supabase
    .from("live_public_corpus_fund_flats")
    .select("flat_number,floor_number,area_sq_ft,rate_paise_per_sq_ft,contribution_paise")
    .order("flat_number");

  if (error) {
    console.error("Public Corpus Fund flat lookup failed.", error);
    return NextResponse.json(
      { error: "Public Corpus Fund details are unavailable." },
      { status: 503, headers: publicHeaders },
    );
  }

  const ratePaisePerSqFt = String(data?.[0]?.rate_paise_per_sq_ft ?? "0");
  const existingFlats = (data ?? []).map(flat => ({
      flatNumber: flat.flat_number,
      floorNumber: flat.floor_number,
      areaSqFt: flat.area_sq_ft,
      contributionPaise: flat.contribution_paise === null ? null : String(flat.contribution_paise),
    }));
  const missingFlats = missingStandardApartmentFlats(existingFlats.map(flat => flat.flatNumber)).map(flat => ({
    ...flat,
    contributionPaise: BigInt(ratePaisePerSqFt) * BigInt(flat.areaSqFt) <= maxBigint
      ? (BigInt(ratePaisePerSqFt) * BigInt(flat.areaSqFt)).toString()
      : null,
  }));
  return NextResponse.json({
    ratePaisePerSqFt,
    flats: [...existingFlats, ...missingFlats]
      .sort((left, right) => left.flatNumber.localeCompare(right.flatNumber, undefined, { numeric: true })),
  }, { headers: publicHeaders });
}

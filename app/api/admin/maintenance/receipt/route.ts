import { PDFDocument, StandardFonts } from "pdf-lib";
import { NextResponse, type NextRequest } from "next/server";
import {
  createAuthenticatedSupabaseClient,
  getVerifiedSupabaseUser,
  SupabaseConfigurationError,
} from "@/src/lib/supabase/server";

const privateHeaders = { "Cache-Control": "private, no-store" };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const paymentId = request.nextUrl.searchParams.get("paymentId") ?? "";
  if (!uuidPattern.test(paymentId)) {
    return NextResponse.json({ error: { code: "invalid_payment", message: "Select a valid verified payment." } }, { status: 400, headers: privateHeaders });
  }

  try {
    const supabase = await createAuthenticatedSupabaseClient();
    const { user, error: userError } = await getVerifiedSupabaseUser(supabase);
    if (userError) {
      console.error("Receipt authentication lookup failed.", userError);
      return NextResponse.json({ error: { code: "authentication_unavailable", message: "Admin authentication could not be checked." } }, { status: 503, headers: privateHeaders });
    }
    if (!user) {
      return NextResponse.json({ error: { code: "sign_in_required", message: "Sign in with an authorized apartment account to download receipts." } }, { status: 401, headers: privateHeaders });
    }

    const { data: apartments, error: apartmentError } = await supabase.from("apartments").select("id,name").limit(2);
    if (apartmentError || !apartments?.length) {
      console.error("Receipt apartment lookup failed.", apartmentError);
      return NextResponse.json({ error: { code: "apartment_access_required", message: "No authorized apartment is available for this account." } }, { status: apartmentError ? 503 : 403, headers: privateHeaders });
    }
    if (apartments.length !== 1) {
      return NextResponse.json({ error: { code: "apartment_selection_required", message: "Select an apartment before downloading a receipt." } }, { status: 409, headers: privateHeaders });
    }
    const apartment = apartments[0];

    const { data: payment, error: paymentError } = await supabase
      .from("maintenance_payments")
      .select("id,flat_id,received_amount_paise,received_at,payment_mode,receipt_number,status")
      .eq("id", paymentId)
      .eq("apartment_id", apartment.id)
      .maybeSingle();
    if (paymentError) {
      console.error("Receipt payment lookup failed.", paymentError);
      return NextResponse.json({ error: { code: "payment_lookup_failed", message: "The payment could not be checked." } }, { status: 503, headers: privateHeaders });
    }
    if (!payment || payment.status !== "verified") {
      return NextResponse.json({ error: { code: "payment_not_verified", message: "Receipts are available only after payment verification." } }, { status: 409, headers: privateHeaders });
    }

    const { data: flat, error: flatError } = await supabase
      .from("apartment_flats")
      .select("flat_number")
      .eq("id", payment.flat_id)
      .eq("apartment_id", apartment.id)
      .maybeSingle();
    if (flatError || !flat) {
      console.error("Receipt flat details lookup failed.", flatError);
      return NextResponse.json({ error: { code: "receipt_details_unavailable", message: "The receipt details could not be loaded." } }, { status: 503, headers: privateHeaders });
    }

    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595, 842]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
    const left = 54;
    const receivedAt = new Date(payment.received_at);
    const receivedDate = receivedAt.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
    const receivedTime = receivedAt.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Kolkata",
    });
    page.drawText("MY ABODE THE SIRIUS", { x: left, y: 770, size: 20, font: boldFont });
    page.drawText("Maintenance payment receipt", { x: left, y: 735, size: 15, font: boldFont });
    page.drawText(`Receipt number: ${payment.receipt_number}`, { x: left, y: 690, size: 12, font });
    page.drawText(`Flat: ${flat.flat_number}`, { x: left, y: 660, size: 12, font });
    page.drawText(`Amount received: INR ${(Number(payment.received_amount_paise) / 100).toFixed(2)}`, { x: left, y: 630, size: 13, font: boldFont });
    page.drawText(`Received date: ${receivedDate}`, { x: left, y: 600, size: 12, font });
    page.drawText(`Received time: ${receivedTime} IST`, { x: left, y: 575, size: 12, font });
    const paymentModeLabel = payment.payment_mode === "digital_transfer"
      ? "UPI / Bank Transfer"
      : payment.payment_mode.replace("_", " ");
    page.drawText(`Payment mode: ${paymentModeLabel}`, { x: left, y: 550, size: 12, font });
    page.drawText("Payment verified", { x: left, y: 515, size: 12, font: boldFont });
    page.drawText("This receipt confirms the verified payment shown above.", { x: left, y: 470, size: 10, font });

    const bytes = await pdf.save();
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    const filename = `${payment.receipt_number.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return NextResponse.json({ error: { code: "supabase_not_configured", message: error.message } }, { status: 503, headers: privateHeaders });
    }
    console.error("Maintenance receipt generation failed.", error);
    return NextResponse.json({ error: { code: "receipt_generation_failed", message: "The verified payment receipt could not be generated." } }, { status: 500, headers: privateHeaders });
  }
}

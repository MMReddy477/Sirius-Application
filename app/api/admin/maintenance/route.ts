import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { apartmentFlats } from "@/src/lib/apartment/flat-layout";
import { calculateMaintenanceStatus } from "@/src/lib/finance/maintenance";
import {
  createAuthenticatedSupabaseClient,
  getVerifiedSupabaseUser,
  SupabaseConfigurationError,
} from "@/src/lib/supabase/server";

const privateHeaders = { "Cache-Control": "private, no-store" };
const paymentModes = new Set(["cash", "upi", "bank_transfer", "digital_transfer", "cheque", "other"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maxBigint = 9223372036854775807n;

type Context = {
  supabase: SupabaseClient;
  userId: string;
  apartmentId: string;
  apartmentName: string;
  monthlyMaintenancePaise: string | null;
};

async function getContext(): Promise<{ context: Context } | { response: NextResponse }> {
  let supabase: SupabaseClient;
  try {
    supabase = await createAuthenticatedSupabaseClient();
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return { response: NextResponse.json({ error: { code: "supabase_not_configured", message: error.message } }, { status: 503, headers: privateHeaders }) };
    }
    throw error;
  }

  const { user, error: userError } = await getVerifiedSupabaseUser(supabase);
  if (userError) {
    console.error("Maintenance authentication lookup failed.", userError);
    return { response: NextResponse.json({ error: { code: "authentication_unavailable", message: "Admin authentication could not be checked." } }, { status: 503, headers: privateHeaders }) };
  }
  if (!user) {
    return { response: NextResponse.json({ error: { code: "sign_in_required", message: "Sign in with an authorized apartment account to view maintenance records." } }, { status: 401, headers: privateHeaders }) };
  }

  const { data: apartments, error: apartmentError } = await supabase
    .from("apartments")
    .select("id,name,maintenance_rate_paise")
    .limit(2);
  if (apartmentError) {
    console.error("Maintenance apartment lookup failed.", apartmentError);
    return { response: NextResponse.json({ error: { code: "apartment_lookup_failed", message: "Authorized apartment records could not be loaded." } }, { status: 503, headers: privateHeaders }) };
  }
  if (!apartments?.length) {
    return { response: NextResponse.json({ error: { code: "apartment_access_required", message: "This signed-in account has no apartment membership. A Supabase project owner must grant it in public.apartment_memberships." } }, { status: 403, headers: privateHeaders }) };
  }
  if (apartments.length !== 1) {
    return { response: NextResponse.json({ error: { code: "apartment_selection_required", message: "This account belongs to more than one apartment; select an apartment before continuing." } }, { status: 409, headers: privateHeaders }) };
  }

  const { data: isAdmin, error: roleError } = await supabase.rpc("has_apartment_role", {
    target_apartment_id: apartments[0].id,
    allowed_roles: ["super_admin", "admin"],
  });
  if (roleError) {
    console.error("Maintenance admin authorization check failed.", roleError);
    return { response: NextResponse.json({ error: { code: "admin_authorization_unavailable", message: "Admin access could not be verified." } }, { status: 503, headers: privateHeaders }) };
  }
  if (isAdmin !== true) {
    return { response: NextResponse.json({ error: { code: "admin_access_required", message: "Sign in with an authorized Admin account to access this dashboard." } }, { status: 403, headers: privateHeaders }) };
  }

  return {
    context: {
      supabase,
      userId: user.id,
      apartmentId: apartments[0].id,
      apartmentName: apartments[0].name,
      monthlyMaintenancePaise: apartments[0].maintenance_rate_paise == null
        ? null
        : String(apartments[0].maintenance_rate_paise),
    },
  };
}

function validMonth(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
  return true;
}

function nextMonthStart(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, monthNumber, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-01T00:00:00.000+05:30`;
}

function needsSingleAdminMigration(error: { code?: string; message?: string }) {
  return error.code === "P0001"
    && /second authorized user|different from recorder/i.test(error.message ?? "");
}

export async function GET(request: NextRequest) {
  const month = request.nextUrl.searchParams.get("month");
  if (!validMonth(month)) {
    return NextResponse.json({ error: { code: "invalid_month", message: "Select a valid maintenance month." } }, { status: 400, headers: privateHeaders });
  }

  try {
    const result = await getContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId, apartmentName, userId, monthlyMaintenancePaise } = result.context;
    const monthStart = `${month}-01`;
    const monthStartAt = `${monthStart}T00:00:00.000+05:30`;
    const monthEndAt = nextMonthStart(month);

    const [
      { data: configuredFlats, error: flatsError },
      { data: bills, error: billsError },
      { data: payments, error: paymentsError },
      { data: rateHistory, error: rateHistoryError },
      { data: apartmentSettings, error: settingsError },
    ] = await Promise.all([
      supabase
        .from("admin_flat_residents")
        .select("flat_id,flat_number,floor_number,monthly_rate_paise,is_active,resident_name,phone")
        .eq("apartment_id", apartmentId)
        .order("flat_number"),
      supabase
        .from("admin_maintenance_register")
        .select("bill_id,flat_id,flat_number,resident_name,billing_month,expected_amount_paise,previous_dues_paise,amount_received_paise,last_received_at,payment_modes,receipt_numbers,received_status")
        .eq("apartment_id", apartmentId)
        .eq("billing_month", monthStart),
      supabase
        .from("maintenance_payments")
        .select("id,flat_id,received_amount_paise,received_at,payment_mode,transaction_reference,receipt_number,status,created_by,remarks")
        .eq("apartment_id", apartmentId)
        .in("status", ["pending_verification", "verified"])
        .gte("received_at", monthStartAt)
        .lt("received_at", monthEndAt)
        .order("received_at", { ascending: false })
        .limit(1000),
      supabase
        .from("apartment_flat_maintenance_rate_history")
        .select("flat_id,effective_month,monthly_rate_paise")
        .eq("apartment_id", apartmentId)
        .lte("effective_month", monthStart)
        .order("effective_month", { ascending: false }),
      supabase
        .from("apartment_settings")
        .select("effective_from")
        .eq("apartment_id", apartmentId)
        .maybeSingle(),
    ]);

    if (flatsError || billsError || paymentsError || rateHistoryError || settingsError) {
      console.error("Maintenance register query failed.", { flatsError, billsError, paymentsError, rateHistoryError, settingsError });
      if (rateHistoryError?.code === "PGRST205" || rateHistoryError?.code === "42P01") {
        return NextResponse.json({ error: { code: "maintenance_rate_migration_missing", message: "Apply the latest maintenance-rate migration before loading flat charges." } }, { status: 503, headers: privateHeaders });
      }
      return NextResponse.json({ error: { code: "maintenance_read_failed", message: "Maintenance records could not be loaded. Check the accounting migration and apartment access." } }, { status: 503, headers: privateHeaders });
    }

    const flatByNumber = new Map((configuredFlats ?? []).map(flat => [flat.flat_number, flat]));
    const billByFlat = new Map((bills ?? []).map(bill => [bill.flat_number, bill]));
    const rateByFlatId = new Map<string, string>();
    for (const rate of rateHistory ?? []) {
      if (!rateByFlatId.has(rate.flat_id)) rateByFlatId.set(rate.flat_id, String(rate.monthly_rate_paise));
    }
    const sharedRateEffectiveFrom = apartmentSettings?.effective_from
      ? String(apartmentSettings.effective_from).slice(0, 10)
      : null;
    const sharedRateApplies = sharedRateEffectiveFrom !== null
      && monthStart >= sharedRateEffectiveFrom;
    const flatNumbers = Array.from(new Set([
      ...apartmentFlats.map(flat => flat.number),
      ...(configuredFlats ?? []).map(flat => flat.flat_number),
    ]));
    const rows = flatNumbers.map(flatNumber => {
      const configured = flatByNumber.get(flatNumber);
      const bill = billByFlat.get(flatNumber);
      const verifiedPayments = (payments ?? []).filter(payment =>
        payment.flat_id === configured?.flat_id && payment.status === "verified",
      );
      const pendingPayments = (payments ?? []).filter(payment =>
        payment.flat_id === configured?.flat_id && payment.status === "pending_verification",
      );
      const periodReceivedPaise = verifiedPayments.reduce(
        (total, payment) => total + BigInt(payment.received_amount_paise),
        0n,
      );
      const currentMonthlyRate = sharedRateApplies
        ? monthlyMaintenancePaise
        : configured
          ? rateByFlatId.get(configured.flat_id) ?? monthlyMaintenancePaise
          : monthlyMaintenancePaise;
      const expectedPaise = bill?.expected_amount_paise == null
        ? currentMonthlyRate == null ? null : BigInt(currentMonthlyRate)
        : BigInt(bill.expected_amount_paise);
      const paidToDatePaise = bill?.amount_received_paise == null ? 0n : BigInt(bill.amount_received_paise);
      const billed = Boolean(bill);
      const latestPayment = (payments ?? []).find(payment => payment.flat_id === configured?.flat_id);
      const flat = apartmentFlats.find(item => item.number === flatNumber);

      return {
        flat: flatNumber,
        flatId: configured?.flat_id ?? null,
        floor: configured?.floor_number ?? flat?.floor ?? null,
        resident: configured?.resident_name ?? bill?.resident_name ?? null,
        phone: configured?.phone ?? null,
        billingMonth: month,
        billed,
        monthlyRatePaise: currentMonthlyRate?.toString() ?? null,
        expectedPaise: expectedPaise?.toString() ?? null,
        receivedPaise: periodReceivedPaise.toString(),
        paidToDatePaise: paidToDatePaise.toString(),
        previousPendingPaise: bill?.previous_dues_paise == null ? "0" : String(bill.previous_dues_paise),
        outstandingPaise: bill
          ? (BigInt(bill.previous_dues_paise ?? 0) + (BigInt(bill.expected_amount_paise) > paidToDatePaise
            ? BigInt(bill.expected_amount_paise) - paidToDatePaise
            : 0n)).toString()
          : "0",
        receivedDate: latestPayment?.received_at ?? null,
        paymentMode: latestPayment?.payment_mode ?? "",
        status: calculateMaintenanceStatus(billed, expectedPaise, paidToDatePaise),
        pendingPayments: pendingPayments.map(payment => ({
          id: payment.id,
          amountPaise: String(payment.received_amount_paise),
          receivedAt: payment.received_at,
          paymentMode: payment.payment_mode,
          receiptNumber: payment.receipt_number,
          createdBy: payment.created_by,
          transactionReference: payment.transaction_reference,
          remarks: payment.remarks,
        })),
        verifiedPayments: verifiedPayments.map(payment => ({
          id: payment.id,
          amountPaise: String(payment.received_amount_paise),
          receivedAt: payment.received_at,
          paymentMode: payment.payment_mode,
          receiptNumber: payment.receipt_number,
          createdBy: payment.created_by,
          transactionReference: payment.transaction_reference,
          remarks: payment.remarks,
        })),
      };
    });

    return NextResponse.json({
      month,
      apartmentName,
      userId,
      monthlyMaintenancePaise,
      flats: rows,
    }, { headers: privateHeaders });
  } catch (error) {
    console.error("Maintenance register request failed.", error);
    return NextResponse.json({ error: { code: "maintenance_request_failed", message: "The maintenance register is temporarily unavailable." } }, { status: 500, headers: privateHeaders });
  }
}

export async function POST(request: NextRequest) {
  try {
    const result = await getContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId, userId } = result.context;
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      return createPayment(request, supabase, apartmentId, userId);
    }

    const body: unknown = await request.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: { code: "invalid_request", message: "A maintenance action is required." } }, { status: 400, headers: privateHeaders });
    }
    const action = "action" in body && typeof body.action === "string" ? body.action : "";
    const month = "month" in body ? body.month : null;

    if (action === "delete_unverified_payment" || action === "delete_unpaid_bill" || action === "clear_unverified") {
      const paymentId = "paymentId" in body && typeof body.paymentId === "string" ? body.paymentId : null;
      const flatNumber = "flatNumber" in body && typeof body.flatNumber === "string" ? body.flatNumber.trim() : null;
      const billingMonth = "billingMonth" in body ? body.billingMonth : null;
      const confirmText = "confirmText" in body && typeof body.confirmText === "string" ? body.confirmText : null;

      if (action === "delete_unverified_payment" && (!paymentId || !uuidPattern.test(paymentId))) {
        return NextResponse.json({ error: { code: "invalid_payment", message: "Select a valid unverified payment to delete." } }, { status: 400, headers: privateHeaders });
      }
      if (action === "delete_unpaid_bill" && (!flatNumber || flatNumber.length > 30 || !validMonth(billingMonth))) {
        return NextResponse.json({ error: { code: "invalid_bill", message: "Select a valid flat and billing month for the unpaid bill." } }, { status: 400, headers: privateHeaders });
      }
      if (action === "clear_unverified" && confirmText !== "CLEAR UNVERIFIED MAINTENANCE") {
        return NextResponse.json({ error: { code: "confirmation_required", message: "Type CLEAR UNVERIFIED MAINTENANCE to confirm this cleanup." } }, { status: 400, headers: privateHeaders });
      }

      const { data, error: removalError } = await supabase.rpc("remove_unverified_maintenance_data", {
        p_apartment_id: apartmentId,
        p_actor_id: userId,
        p_action: action,
        p_payment_id: action === "delete_unverified_payment" ? paymentId : null,
        p_flat_number: action === "delete_unpaid_bill" ? flatNumber : null,
        p_billing_month: action === "delete_unpaid_bill" ? `${billingMonth}-01` : null,
      });
      if (removalError) {
        console.error("Maintenance data removal failed.", removalError);
        if (removalError.code === "PGRST202" || removalError.code === "42883") {
          return NextResponse.json({ error: { code: "maintenance_removal_migration_missing", message: "Apply supabase/migrations/20261208190000_maintenance_record_deletion.sql before deleting maintenance records." } }, { status: 503, headers: privateHeaders });
        }
        const status = removalError.code === "42501" ? 403
          : removalError.code === "P0002" ? 404
            : removalError.code === "55000" ? 409 : 500;
        return NextResponse.json({ error: { code: "maintenance_removal_failed", message: removalError.message || "Maintenance records could not be removed." } }, { status, headers: privateHeaders });
      }

      if (!data || typeof data !== "object" || !("deletedPayments" in data) || !("deletedBills" in data) || !("proofPaths" in data)) {
        console.error("Maintenance removal function returned an invalid result.", data);
        return NextResponse.json({ error: { code: "maintenance_removal_invalid_result", message: "The maintenance removal completed with an invalid result; reload the register before retrying." } }, { status: 500, headers: privateHeaders });
      }
      const removal = data as {
        deletedPayments: unknown;
        deletedBills: unknown;
        proofPaths: unknown;
        automaticBillingPaused?: unknown;
      };
      if (
        !Number.isSafeInteger(removal.deletedPayments)
        || !Number.isSafeInteger(removal.deletedBills)
        || !Array.isArray(removal.proofPaths)
        || !removal.proofPaths.every(path => typeof path === "string")
      ) {
        console.error("Maintenance removal function returned invalid counts or proof paths.", data);
        return NextResponse.json({ error: { code: "maintenance_removal_invalid_result", message: "The maintenance removal completed with an invalid result; reload the register before retrying." } }, { status: 500, headers: privateHeaders });
      }

      const proofPaths = removal.proofPaths as string[];
      const safeProofPaths = proofPaths.filter(path =>
        path.startsWith(`${apartmentId}/maintenance/`) && !path.split("/").includes(".."),
      );
      let storageCleanupWarning: string | undefined;
      if (safeProofPaths.length !== proofPaths.length) {
        console.error("Maintenance proof cleanup returned an out-of-scope storage path.", { apartmentId });
        storageCleanupWarning = "Some payment proof files could not be safely removed. Contact the system administrator.";
      }
      if (safeProofPaths.length > 0) {
        const { error: storageError } = await supabase.storage
          .from("apartment-private-documents")
          .remove(safeProofPaths);
        if (storageError) {
          console.error("Maintenance proof storage cleanup failed.", storageError);
          storageCleanupWarning = "Maintenance records were removed, but some payment proof files could not be deleted.";
        }
      }
      return NextResponse.json({
        deletedPayments: removal.deletedPayments,
        deletedBills: removal.deletedBills,
        ...(removal.automaticBillingPaused === true ? { automaticBillingPaused: true } : {}),
        ...(storageCleanupWarning ? { storageCleanupWarning } : {}),
      }, { headers: privateHeaders });
    }

    if (!validMonth(month)) {
      return NextResponse.json({ error: { code: "invalid_month", message: "Select a valid maintenance month." } }, { status: 400, headers: privateHeaders });
    }

    if (action === "generate_bills") {
      const automatic = "automatic" in body && body.automatic === true;
      if (automatic) {
        const { data: settings, error: settingsError } = await supabase
          .from("apartment_settings")
          .select("auto_create_monthly_bills")
          .eq("apartment_id", apartmentId)
          .maybeSingle();
        if (settingsError || !settings) {
          console.error("Automatic maintenance bill setting lookup failed.", settingsError);
          return NextResponse.json({ error: { code: "settings_lookup_failed", message: "Automatic billing settings could not be checked." } }, { status: 503, headers: privateHeaders });
        }
        if (!settings.auto_create_monthly_bills) {
          return NextResponse.json({ createdCount: 0 }, { headers: privateHeaders });
        }
      }
      const { data, error } = await supabase.rpc("generate_monthly_maintenance_bills", {
        target_apartment_id: apartmentId,
        target_month: `${month}-01`,
      });
      if (error) {
        console.error("Monthly maintenance bill generation failed.", error);
        return NextResponse.json({ error: { code: "bill_generation_failed", message: "Monthly bills could not be generated. Confirm configured rates and database migration status." } }, { status: 409, headers: privateHeaders });
      }
      return NextResponse.json({ createdCount: data }, { headers: privateHeaders });
    }

    if (action === "update_flat_details") {
      const flatNumber = "flat" in body && typeof body.flat === "string" ? body.flat : "";
      const configuredFlat = apartmentFlats.find(flat => flat.number === flatNumber);
      const residentName = "residentName" in body && typeof body.residentName === "string"
        ? body.residentName.trim()
        : "";

      if (
        !configuredFlat
        || !residentName
        || residentName.length > 120
      ) {
        return NextResponse.json({ error: { code: "invalid_flat_details", message: "Enter a resident name for a configured flat." } }, { status: 400, headers: privateHeaders });
      }

      const { error: updateError } = await supabase.rpc("save_maintenance_flat_resident_name", {
        p_apartment_id: apartmentId,
        p_flat_number: flatNumber,
        p_floor_number: configuredFlat.floor,
        p_billing_month: `${month}-01`,
        p_resident_name: residentName,
      });
      if (updateError) {
        console.error("Maintenance flat details update failed.", updateError);
        if (updateError.code === "PGRST202" || updateError.code === "42883") {
          return NextResponse.json({ error: { code: "resident_save_migration_missing", message: "Apply supabase/migrations/20261208170000_save_resident_without_changing_bills.sql before saving resident names." } }, { status: 503, headers: privateHeaders });
        }
        return NextResponse.json({ error: { code: "flat_resident_update_failed", message: "The resident name could not be saved. Check your permissions and database migration status." } }, { status: 409, headers: privateHeaders });
      }
      return NextResponse.json({ saved: true }, { headers: privateHeaders });
    }

    if (action === "verify_payment") {
      const paymentId = "paymentId" in body && typeof body.paymentId === "string" ? body.paymentId : "";
      if (!uuidPattern.test(paymentId)) {
        return NextResponse.json({ error: { code: "invalid_payment", message: "Select a valid payment to verify." } }, { status: 400, headers: privateHeaders });
      }
      const { data: payment, error: paymentError } = await supabase
        .from("maintenance_payments")
        .select("id,status")
        .eq("id", paymentId)
        .eq("apartment_id", apartmentId)
        .maybeSingle();
      if (paymentError) {
        console.error("Maintenance payment verification lookup failed.", paymentError);
        return NextResponse.json({ error: { code: "payment_lookup_failed", message: "The payment could not be checked." } }, { status: 503, headers: privateHeaders });
      }
      if (!payment || payment.status !== "pending_verification") {
        return NextResponse.json({ error: { code: "payment_not_pending", message: "This payment is no longer awaiting verification." } }, { status: 409, headers: privateHeaders });
      }
      const { data: verifiedPayment, error: verifyError } = await supabase
        .from("maintenance_payments")
        .update({ status: "verified", verified_by: userId, verified_at: new Date().toISOString() })
        .eq("id", paymentId)
        .eq("apartment_id", apartmentId)
        .eq("status", "pending_verification")
        .select("id,receipt_number,status")
        .maybeSingle();
      if (verifyError || !verifiedPayment) {
        console.error("Maintenance payment verification failed.", verifyError);
        if (verifyError && needsSingleAdminMigration(verifyError)) {
          return NextResponse.json({ error: { code: "single_admin_payment_migration_missing", message: "Apply supabase/migrations/20261208190000_maintenance_record_deletion.sql to enable single-admin payment verification." } }, { status: 503, headers: privateHeaders });
        }
        return NextResponse.json({ error: { code: "payment_verification_failed", message: "The payment was not verified. Confirm your permissions and that it is still awaiting verification." } }, { status: 409, headers: privateHeaders });
      }
      return NextResponse.json({ payment: verifiedPayment }, { headers: privateHeaders });
    }

    return NextResponse.json({ error: { code: "unsupported_action", message: "That maintenance action is not supported." } }, { status: 400, headers: privateHeaders });
  } catch (error) {
    console.error("Maintenance action request failed.", error);
    return NextResponse.json({ error: { code: "maintenance_action_failed", message: "The maintenance action could not be completed." } }, { status: 500, headers: privateHeaders });
  }
}

async function createPayment(request: NextRequest, supabase: SupabaseClient, apartmentId: string, userId: string) {
  const form = await request.formData();
  const submittedFlatId = form.get("flatId");
  const flatNumberValue = form.get("flatNumber");
  const flatNumber = typeof flatNumberValue === "string" ? flatNumberValue.trim() : "";
  const configuredFlat = apartmentFlats.find(item => item.number === flatNumber);
  const amountValue = form.get("amountPaise");
  const receivedDate = form.get("receivedDate");
  const receivedTime = form.get("receivedTime");
  const paymentMode = form.get("paymentMode");
  const reference = form.get("reference");
  const remarks = form.get("remarks");
  const idempotencyKey = form.get("idempotencyKey");
  const proof = form.get("proof");

  if (
    (!(typeof submittedFlatId === "string" && uuidPattern.test(submittedFlatId)) && !configuredFlat)
    || typeof amountValue !== "string" || !/^[1-9]\d*$/.test(amountValue)
    || typeof receivedDate !== "string" || !validDate(receivedDate)
    || typeof receivedTime !== "string" || !validTime(receivedTime)
    || typeof paymentMode !== "string" || !paymentModes.has(paymentMode)
    || typeof idempotencyKey !== "string" || !uuidPattern.test(idempotencyKey)
    || (reference !== null && typeof reference !== "string")
    || (remarks !== null && typeof remarks !== "string")
  ) {
    return NextResponse.json({ error: { code: "invalid_payment", message: "Enter a valid amount, date, time, and payment mode." } }, { status: 400, headers: privateHeaders });
  }
  const amountPaise = BigInt(amountValue);
  const databaseStatus = "verified";
  const receivedAt = new Date(`${receivedDate}T${receivedTime}:00+05:30`);
  if (amountPaise > maxBigint || reference && reference.length > 120 || remarks && remarks.length > 1000) {
    return NextResponse.json({ error: { code: "invalid_payment", message: "The payment amount or text fields exceed the allowed limits." } }, { status: 400, headers: privateHeaders });
  }

  let proofFile: File | null = null;
  if (proof instanceof File && proof.size > 0) {
    if (proof.size > 10 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(proof.type)) {
      return NextResponse.json({ error: { code: "invalid_proof", message: "Payment proof must be a JPEG, PNG, WebP, or PDF under 10 MB." } }, { status: 400, headers: privateHeaders });
    }
    proofFile = proof;
  }

  let flatLookup = supabase
    .from("apartment_flats")
    .select("id")
    .eq("apartment_id", apartmentId);
  if (typeof submittedFlatId === "string" && uuidPattern.test(submittedFlatId)) {
    flatLookup = flatLookup.eq("id", submittedFlatId);
  } else {
    flatLookup = flatLookup.eq("flat_number", flatNumber);
  }
  const { data: flat, error: flatError } = await flatLookup.maybeSingle();
  if (flatError) {
    console.error("Maintenance flat lookup failed.", flatError);
    return NextResponse.json({ error: { code: "flat_lookup_failed", message: "The configured flat could not be checked." } }, { status: 503, headers: privateHeaders });
  }
  if (!flat) {
    return NextResponse.json({ error: { code: "flat_not_found", message: "Save this flat's resident name before adding a payment." } }, { status: 404, headers: privateHeaders });
  }
  const flatId = flat.id;

  const { data: existingPayment, error: existingError } = await supabase
    .from("maintenance_payments")
    .select("id,flat_id,received_amount_paise,received_at,payment_mode,transaction_reference,receipt_number,status")
    .eq("apartment_id", apartmentId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existingError) {
    console.error("Maintenance idempotency lookup failed.", existingError);
    return NextResponse.json({ error: { code: "payment_lookup_failed", message: "The existing payment could not be checked." } }, { status: 503, headers: privateHeaders });
  }
  if (existingPayment) {
    const samePayment = existingPayment.flat_id === flatId
      && String(existingPayment.received_amount_paise) === amountValue
      && new Date(existingPayment.received_at).getTime() === receivedAt.getTime()
      && existingPayment.payment_mode === paymentMode
      && existingPayment.transaction_reference === (reference?.trim() || null);
    if (!samePayment) {
      return NextResponse.json({ error: { code: "idempotency_conflict", message: "This payment request key has already been used for different payment details." } }, { status: 409, headers: privateHeaders });
    }
    if (existingPayment.status === "pending_verification") {
      const { data: verifiedPayment, error: verifyError } = await supabase
        .from("maintenance_payments")
        .update({ status: "verified", verified_by: userId, verified_at: new Date().toISOString() })
        .eq("id", existingPayment.id)
        .eq("apartment_id", apartmentId)
        .eq("status", "pending_verification")
        .select("id,flat_id,received_amount_paise,received_at,payment_mode,transaction_reference,receipt_number,status,created_by,remarks")
        .maybeSingle();
      if (verifyError || !verifiedPayment) {
        console.error("Maintenance idempotent payment verification failed.", verifyError);
        if (verifyError && needsSingleAdminMigration(verifyError)) {
          return NextResponse.json({ error: { code: "single_admin_payment_migration_missing", message: "Apply supabase/migrations/20261208190000_maintenance_record_deletion.sql to enable single-admin payment verification." } }, { status: 503, headers: privateHeaders });
        }
        return NextResponse.json({ error: { code: "payment_verification_failed", message: "The existing payment could not be verified. Confirm the latest maintenance migration is applied." } }, { status: 409, headers: privateHeaders });
      }
      return NextResponse.json({ payment: verifiedPayment, replayed: true }, { status: 200, headers: privateHeaders });
    }
    if (existingPayment.status === "rejected") {
      return NextResponse.json({ error: { code: "payment_rejected", message: "This payment submission was rejected. Record it again as a new payment." } }, { status: 409, headers: privateHeaders });
    }
    return NextResponse.json({ payment: existingPayment, replayed: true }, { status: 200, headers: privateHeaders });
  }

  const paymentId = crypto.randomUUID();
  const receiptNumber = `SIR-${receivedDate.slice(0, 7).replace("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  let storagePath: string | null = null;
  let documentId: string | null = null;
  if (proofFile) {
    documentId = crypto.randomUUID();
    storagePath = `${apartmentId}/maintenance/${flatId}/${paymentId}/${documentId}`;
    const { error: uploadError } = await supabase.storage
      .from("apartment-private-documents")
      .upload(storagePath, proofFile, { contentType: proofFile.type, upsert: false });
    if (uploadError) {
      console.error("Private maintenance proof upload failed.", uploadError);
      return NextResponse.json({ error: { code: "proof_upload_failed", message: "Payment proof could not be uploaded; no payment was recorded." } }, { status: 503, headers: privateHeaders });
    }
    const { error: documentError } = await supabase.from("apartment_documents").insert({
      id: documentId,
      apartment_id: apartmentId,
      storage_path: storagePath,
      document_type: "maintenance_payment_proof",
    });
    if (documentError) {
      const { error: cleanupError } = await supabase.storage.from("apartment-private-documents").remove([storagePath]);
      if (cleanupError) console.error("Orphaned maintenance proof cleanup failed.", cleanupError);
      console.error("Maintenance proof metadata insert failed.", documentError);
      return NextResponse.json({ error: { code: "proof_metadata_failed", message: "Payment proof could not be registered; no payment was recorded." } }, { status: 503, headers: privateHeaders });
    }
  }

  const { data: payment, error: insertError } = await supabase
    .from("maintenance_payments")
    .insert({
      id: paymentId,
      apartment_id: apartmentId,
      flat_id: flatId,
      received_amount_paise: amountPaise.toString(),
      received_at: receivedAt.toISOString(),
      payment_mode: paymentMode,
      transaction_reference: typeof reference === "string" ? reference.trim() || null : null,
      receipt_number: receiptNumber,
      payment_proof_document_id: documentId,
      idempotency_key: idempotencyKey,
      remarks: typeof remarks === "string" ? remarks.trim() || null : null,
      status: databaseStatus,
      verified_by: userId,
      verified_at: new Date().toISOString(),
    })
    .select("id,flat_id,received_amount_paise,received_at,payment_mode,transaction_reference,receipt_number,status,created_by,remarks")
    .single();

  if (insertError) {
    if (documentId && storagePath) {
      const { error: metadataCleanupError } = await supabase.from("apartment_documents").delete().eq("id", documentId);
      const { error: storageCleanupError } = await supabase.storage.from("apartment-private-documents").remove([storagePath]);
      if (metadataCleanupError) console.error("Maintenance proof metadata cleanup failed.", metadataCleanupError);
      if (storageCleanupError) console.error("Maintenance proof storage cleanup failed.", storageCleanupError);
    }
    if (insertError.code === "23505") {
      return NextResponse.json({ error: { code: "duplicate_payment", message: "This payment or transaction reference has already been recorded." } }, { status: 409, headers: privateHeaders });
    }
    if (needsSingleAdminMigration(insertError)) {
      return NextResponse.json({ error: { code: "single_admin_payment_migration_missing", message: "Apply supabase/migrations/20261208190000_maintenance_record_deletion.sql to enable single-admin payment verification." } }, { status: 503, headers: privateHeaders });
    }
    console.error("Maintenance payment insert failed.", insertError);
    return NextResponse.json({ error: { code: "payment_insert_failed", message: "The payment was not recorded. Check your permissions and database migration status." } }, { status: 503, headers: privateHeaders });
  }

  return NextResponse.json({ payment }, { status: 201, headers: privateHeaders });
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

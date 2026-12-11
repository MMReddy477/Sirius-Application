import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createAuthenticatedSupabaseClient,
  getVerifiedSupabaseUser,
  SupabaseConfigurationError,
} from "@/src/lib/supabase/server";

const privateHeaders = { "Cache-Control": "private, no-store" };
const maxBigint = 9223372036854775807n;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const paymentModes = new Set(["cash", "upi", "bank_transfer", "cheque", "other"]);
const categories: Record<string, string> = {
  "Water Tanker": "water_tanker",
  Electricity: "electricity",
  "Staff Salary": "staff_salary",
  "Festival Mamulu": "festival_mamulu",
  "AMC Payment": "amc",
  Repairs: "repairs",
  Other: "other",
};
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

type ExpenseContext = { supabase: SupabaseClient; apartmentId: string };

async function getContext(): Promise<{ context: ExpenseContext } | { response: NextResponse }> {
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
    console.error("Expense authentication lookup failed.", userError);
    return { response: NextResponse.json({ error: { code: "authentication_unavailable", message: "Admin authentication could not be checked." } }, { status: 503, headers: privateHeaders }) };
  }
  if (!user) {
    return { response: NextResponse.json({ error: { code: "sign_in_required", message: "Sign in with an authorized apartment account to manage expenses." } }, { status: 401, headers: privateHeaders }) };
  }

  const { data: apartments, error: apartmentError } = await supabase
    .from("apartments")
    .select("id")
    .limit(2);
  if (apartmentError) {
    console.error("Expense apartment lookup failed.", apartmentError);
    return { response: NextResponse.json({ error: { code: "apartment_lookup_failed", message: "Authorized apartment records could not be loaded." } }, { status: 503, headers: privateHeaders }) };
  }
  if (!apartments?.length) {
    return { response: NextResponse.json({ error: { code: "apartment_access_required", message: "This signed-in account has no apartment membership. A Supabase project owner must grant it in public.apartment_memberships." } }, { status: 403, headers: privateHeaders }) };
  }
  if (apartments.length !== 1) {
    return { response: NextResponse.json({ error: { code: "apartment_selection_required", message: "Select one apartment before saving an expense." } }, { status: 409, headers: privateHeaders }) };
  }
  const { data: isAdmin, error: roleError } = await supabase.rpc("has_apartment_role", {
    target_apartment_id: apartments[0].id,
    allowed_roles: ["super_admin", "admin"],
  });
  if (roleError) {
    console.error("Expense admin authorization check failed.", roleError);
    return { response: NextResponse.json({ error: { code: "admin_authorization_unavailable", message: "Admin access could not be verified." } }, { status: 503, headers: privateHeaders }) };
  }
  if (isAdmin !== true) {
    return { response: NextResponse.json({ error: { code: "admin_access_required", message: "Sign in with an authorized Admin account to manage expenses." } }, { status: 403, headers: privateHeaders }) };
  }
  return { context: { supabase, apartmentId: apartments[0].id } };
}

export async function GET() {
  try {
    const result = await getContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;
    const { data: expenses, error } = await supabase
      .from("expenses")
      .select("id,category,expense_date,amount_paise,description,bill_available,bill_number,approval_status")
      .eq("apartment_id", apartmentId)
      .order("expense_date", { ascending: false });
    if (error) {
      console.error("Expense register lookup failed.", error);
      return NextResponse.json({ error: { code: "expense_lookup_failed", message: "Saved expenses could not be loaded." } }, { status: 503, headers: privateHeaders });
    }

    const expenseIds = (expenses ?? []).map(expense => expense.id);
    const { data: ledgerEntries, error: ledgerError } = expenseIds.length
      ? await supabase
        .from("financial_ledger")
        .select("source_id")
        .eq("apartment_id", apartmentId)
        .eq("source_type", "expense")
        .in("source_id", expenseIds)
      : { data: [], error: null };
    if (ledgerError) {
      console.error("Expense ledger status lookup failed.", ledgerError);
      return NextResponse.json({ error: { code: "expense_ledger_lookup_failed", message: "Expense deletion eligibility could not be checked." } }, { status: 503, headers: privateHeaders });
    }

    const postedExpenseIds = new Set((ledgerEntries ?? []).map(entry => entry.source_id));
    return NextResponse.json({
      expenses: (expenses ?? []).map(expense => ({
        id: expense.id,
        category: expense.category,
        expenseDate: expense.expense_date,
        amountPaise: String(expense.amount_paise),
        description: expense.description,
        billAvailable: expense.bill_available,
        billNumber: expense.bill_number,
        approvalStatus: expense.approval_status,
        canDelete: ["draft", "review", "rejected"].includes(expense.approval_status)
          && !postedExpenseIds.has(expense.id),
      })),
    }, { headers: privateHeaders });
  } catch (error) {
    console.error("Expense register request failed.", error);
    return NextResponse.json({ error: { code: "expense_lookup_failed", message: "Saved expenses could not be loaded." } }, { status: 500, headers: privateHeaders });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const result = await getContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: { code: "invalid_request", message: "Select an expense to delete." } }, { status: 400, headers: privateHeaders });
    }
    const expenseId = body && typeof body === "object" && "expenseId" in body && typeof body.expenseId === "string"
      ? body.expenseId
      : "";
    if (!uuidPattern.test(expenseId)) {
      return NextResponse.json({ error: { code: "invalid_expense", message: "Select a valid expense to delete." } }, { status: 400, headers: privateHeaders });
    }

    const { data: expense, error: expenseError } = await supabase
      .from("expenses")
      .select("id,approval_status")
      .eq("apartment_id", apartmentId)
      .eq("id", expenseId)
      .maybeSingle();
    if (expenseError) {
      console.error("Expense deletion lookup failed.", expenseError);
      return NextResponse.json({ error: { code: "expense_lookup_failed", message: "The expense could not be checked before deletion." } }, { status: 503, headers: privateHeaders });
    }
    if (!expense) {
      return NextResponse.json({ error: { code: "expense_not_found", message: "The expense was not found." } }, { status: 404, headers: privateHeaders });
    }
    if (!["draft", "review", "rejected"].includes(expense.approval_status)) {
      return NextResponse.json({ error: { code: "expense_not_deletable", message: "Approved expenses cannot be deleted. Record an approved reversal instead." } }, { status: 409, headers: privateHeaders });
    }

    const { data: ledgerEntry, error: ledgerError } = await supabase
      .from("financial_ledger")
      .select("id")
      .eq("apartment_id", apartmentId)
      .eq("source_type", "expense")
      .eq("source_id", expenseId)
      .maybeSingle();
    if (ledgerError) {
      console.error("Expense ledger deletion check failed.", ledgerError);
      return NextResponse.json({ error: { code: "expense_ledger_lookup_failed", message: "The expense could not be checked before deletion." } }, { status: 503, headers: privateHeaders });
    }
    if (ledgerEntry) {
      return NextResponse.json({ error: { code: "expense_already_posted", message: "This expense has been posted to the financial ledger and cannot be deleted." } }, { status: 409, headers: privateHeaders });
    }

    const { count: disclosureCount, error: disclosureError } = await supabase
      .from("public_expense_disclosures")
      .select("id", { count: "exact", head: true })
      .eq("apartment_id", apartmentId)
      .eq("expense_id", expenseId);
    if (disclosureError) {
      console.error("Expense publication deletion check failed.", disclosureError);
      return NextResponse.json({ error: { code: "expense_publication_lookup_failed", message: "The expense publication status could not be checked." } }, { status: 503, headers: privateHeaders });
    }
    if (disclosureCount) {
      return NextResponse.json({ error: { code: "expense_already_published", message: "An expense linked to a public financial record cannot be deleted." } }, { status: 409, headers: privateHeaders });
    }

    const { data: documents, error: documentError } = await supabase
      .from("apartment_documents")
      .select("storage_path")
      .eq("apartment_id", apartmentId)
      .eq("expense_id", expenseId);
    if (documentError) {
      console.error("Expense document lookup failed.", documentError);
      return NextResponse.json({ error: { code: "expense_document_lookup_failed", message: "Expense attachments could not be checked before deletion." } }, { status: 503, headers: privateHeaders });
    }

    const { data: deletedExpense, error: deleteError } = await supabase
      .from("expenses")
      .delete()
      .eq("apartment_id", apartmentId)
      .eq("id", expenseId)
      .in("approval_status", ["draft", "review", "rejected"])
      .select("id")
      .maybeSingle();
    if (deleteError) {
      console.error("Expense deletion failed.", deleteError);
      return NextResponse.json({ error: { code: "expense_delete_failed", message: "The expense could not be deleted." } }, { status: 503, headers: privateHeaders });
    }
    if (!deletedExpense) {
      return NextResponse.json({ error: { code: "expense_not_deletable", message: "The expense changed while it was being deleted. Refresh the register and try again." } }, { status: 409, headers: privateHeaders });
    }

    const storagePaths = (documents ?? []).map(document => document.storage_path);
    let storageCleanupWarning: string | undefined;
    if (storagePaths.length) {
      const { error: storageError } = await supabase.storage
        .from("apartment-private-documents")
        .remove(storagePaths);
      if (storageError) {
        console.error("Deleted expense storage cleanup failed.", storageError);
        storageCleanupWarning = "The expense was deleted, but some private attachment files could not be removed.";
      }
    }
    return NextResponse.json({ deleted: true, storageCleanupWarning }, { headers: privateHeaders });
  } catch (error) {
    console.error("Expense deletion request failed.", error);
    return NextResponse.json({ error: { code: "expense_delete_failed", message: "The expense could not be deleted." } }, { status: 500, headers: privateHeaders });
  }
}

export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    return NextResponse.json({ error: { code: "invalid_request", message: "Submit the expense form with its document attachments." } }, { status: 400, headers: privateHeaders });
  }

  try {
    const result = await getContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;
    const form = await request.formData();
    const categoryLabel = textField(form, "category");
    const category = categories[categoryLabel];
    const expenseDate = textField(form, "expenseDate");
    const amountValue = textField(form, "amountPaise");
    const recipient = textField(form, "recipient").trim();
    const paymentMode = textField(form, "paymentMode");
    const accountReference = textField(form, "accountReference");
    const transactionReference = textField(form, "transactionReference").trim();
    const description = textField(form, "description").trim();
    const billAvailable = textField(form, "billAvailable") === "yes";
    const billNumber = textField(form, "billNumber").trim();
    const billDate = textField(form, "billDate");
    const noBillReason = textField(form, "noBillReason").trim();
    const approvalStatus = textField(form, "approvalStatus");
    const idempotencyKey = textField(form, "idempotencyKey");
    const publicVisibilityRequested = textField(form, "publicVisibilityRequested") === "true";
    const acknowledged = textField(form, "recipientAcknowledged") === "true";
    const files = form.getAll("attachments").filter((file): file is File => file instanceof File && file.size > 0);
    const paymentProofValue = form.get("paymentProof");
    const paymentProof = paymentProofValue instanceof File && paymentProofValue.size > 0 ? paymentProofValue : null;
    const allFiles = [...files, ...(paymentProof ? [paymentProof] : [])];

    if (
      !category
      || !validDate(expenseDate)
      || !/^[1-9]\d*$/.test(amountValue)
      || BigInt(amountValue) > maxBigint
      || !recipient
      || recipient.length > 160
      || !paymentModes.has(paymentMode)
      || !["cash", "bank"].includes(accountReference)
      || !description
      || description.length > 2000
      || transactionReference.length > 120
      || !["draft", "review"].includes(approvalStatus)
      || !uuidPattern.test(idempotencyKey)
      || billDate && !validDate(billDate)
      || !billAvailable && !noBillReason
      || !billAvailable && !acknowledged
      || billAvailable && files.length === 0
      || files.length > 5
      || allFiles.some(file => file.size > 10 * 1024 * 1024 || !allowedTypes.has(file.type))
    ) {
      return NextResponse.json({ error: { code: "invalid_expense", message: "Complete the required expense details and attach valid documents before saving." } }, { status: 400, headers: privateHeaders });
    }

    const duplicate = await supabase
      .from("expenses")
      .select("id,category,expense_date,amount_paise,recipient,bill_number,description,approval_status")
      .eq("apartment_id", apartmentId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (duplicate.error) {
      console.error("Expense idempotency lookup failed.", duplicate.error);
      return NextResponse.json({ error: { code: "expense_lookup_failed", message: "The expense request could not be checked for duplicates." } }, { status: 503, headers: privateHeaders });
    }
    if (duplicate.data) {
      const sameExpense = duplicate.data.category === category
        && duplicate.data.expense_date === expenseDate
        && String(duplicate.data.amount_paise) === amountValue
        && duplicate.data.recipient === recipient
        && duplicate.data.bill_number === (billNumber || null)
        && duplicate.data.description === description
        && duplicate.data.approval_status === approvalStatus;
      if (!sameExpense) {
        return NextResponse.json({ error: { code: "idempotency_conflict", message: "This expense request key was already used for different details." } }, { status: 409, headers: privateHeaders });
      }
      return NextResponse.json({ expenseId: duplicate.data.id, replayed: true }, { headers: privateHeaders });
    }

    let staffId: string | null = null;
    let contractId: string | null = null;
    const staffName = textField(form, "staffName").trim();
    const salaryMonth = textField(form, "salaryMonth");
    const festivalName = textField(form, "festivalName").trim();
    const contractName = textField(form, "contractName").trim();
    let staffPaymentType: string | null = null;

    if (category === "staff_salary") {
      if (!staffName || !validMonth(salaryMonth)) {
        return NextResponse.json({ error: { code: "invalid_staff_expense", message: "Enter the staff member and salary month." } }, { status: 400, headers: privateHeaders });
      }
      const staff = await supabase.from("staff").select("id").eq("apartment_id", apartmentId).eq("full_name", staffName).eq("is_active", true).maybeSingle();
      if (staff.error) {
        console.error("Expense staff lookup failed.", staff.error);
        return NextResponse.json({ error: { code: "staff_lookup_failed", message: "The staff member could not be checked." } }, { status: 503, headers: privateHeaders });
      }
      if (!staff.data) {
        return NextResponse.json({ error: { code: "staff_not_found", message: "Select a staff member configured for this apartment." } }, { status: 400, headers: privateHeaders });
      }
      staffId = staff.data.id;
      staffPaymentType = "salary";
    } else if (category === "festival_mamulu") {
      if (!festivalName || festivalName.length > 80) {
        return NextResponse.json({ error: { code: "invalid_festival_expense", message: "Select a festival for this payment." } }, { status: 400, headers: privateHeaders });
      }
      staffPaymentType = "festival_mamulu";
    } else if (category === "amc") {
      if (!contractName) {
        return NextResponse.json({ error: { code: "invalid_contract_expense", message: "Select the AMC contract for this payment." } }, { status: 400, headers: privateHeaders });
      }
      const contract = await supabase.from("assets_and_contracts").select("id").eq("apartment_id", apartmentId).eq("asset_name", contractName).maybeSingle();
      if (contract.error) {
        console.error("Expense contract lookup failed.", contract.error);
        return NextResponse.json({ error: { code: "contract_lookup_failed", message: "The AMC contract could not be checked." } }, { status: 503, headers: privateHeaders });
      }
      if (!contract.data) {
        return NextResponse.json({ error: { code: "contract_not_found", message: "Select an AMC contract configured for this apartment." } }, { status: 400, headers: privateHeaders });
      }
      contractId = contract.data.id;
    }

    const tankerQuantity = textField(form, "tankerQuantity");
    const tankerCount = textField(form, "tankerCount");
    if (category === "water_tanker" && (
      !/^\d+(?:\.\d{1,2})?$/.test(tankerQuantity)
      || Number(tankerQuantity) <= 0
      || !/^[1-9]\d*$/.test(tankerCount)
      || Number(tankerCount) > 10000
    )) {
      return NextResponse.json({ error: { code: "invalid_tanker_details", message: "Enter a valid tanker quantity and number of tankers." } }, { status: 400, headers: privateHeaders });
    }

    const expenseId = crypto.randomUUID();
    const { error: insertError } = await supabase.from("expenses").insert({
      id: expenseId,
      apartment_id: apartmentId,
      category,
      expense_date: expenseDate,
      amount_paise: amountValue,
      recipient,
      payment_mode: paymentMode,
      account_reference: accountReference,
      description,
      transaction_reference: transactionReference || null,
      bill_available: billAvailable,
      bill_number: billNumber || null,
      bill_date: billDate || null,
      no_bill_reason: billAvailable ? null : noBillReason,
      approval_status: approvalStatus,
      public_visibility: "private",
      public_visibility_requested: publicVisibilityRequested,
      staff_id: staffId,
      staff_payment_type: staffPaymentType,
      salary_month: category === "staff_salary" ? `${salaryMonth}-01` : null,
      festival_name: category === "festival_mamulu" ? festivalName : null,
      contract_id: contractId,
      tanker_quantity: category === "water_tanker" ? tankerQuantity : null,
      tanker_count: category === "water_tanker" ? Number(tankerCount) : null,
      tanker_supplier: category === "water_tanker" ? recipient : null,
      recipient_acknowledged_at: !billAvailable && acknowledged ? new Date().toISOString() : null,
      idempotency_key: idempotencyKey,
    });
    if (insertError) {
      if (insertError.code === "23505") {
        return NextResponse.json({ error: { code: "duplicate_expense", message: "This invoice or expense request has already been recorded." } }, { status: 409, headers: privateHeaders });
      }
      console.error("Expense insert failed.", insertError);
      return NextResponse.json({ error: { code: "expense_insert_failed", message: "The expense was not saved. Check your permissions and database migration status." } }, { status: 503, headers: privateHeaders });
    }

    const uploadedPaths: string[] = [];
    const documents: { id: string; apartment_id: string; storage_path: string; document_type: string; expense_id: string }[] = [];
    for (const [index, file] of allFiles.entries()) {
      const documentId = crypto.randomUUID();
      const storagePath = `${apartmentId}/expenses/${expenseId}/${documentId}`;
      const { error: uploadError } = await supabase.storage
        .from("apartment-private-documents")
        .upload(storagePath, file, { contentType: file.type, upsert: false });
      if (uploadError) {
        console.error("Private expense document upload failed.", uploadError);
        await rollbackExpense(supabase, expenseId, uploadedPaths);
        return NextResponse.json({ error: { code: "expense_upload_failed", message: "An expense document could not be uploaded; no expense was saved." } }, { status: 503, headers: privateHeaders });
      }
      uploadedPaths.push(storagePath);
      documents.push({
        id: documentId,
        apartment_id: apartmentId,
        storage_path: storagePath,
        document_type: paymentProof && index === files.length ? "expense_payment_proof" : "expense_bill",
        expense_id: expenseId,
      });
    }

    const { error: documentError } = await supabase.from("apartment_documents").insert(documents);
    if (documentError) {
      console.error("Expense document metadata insert failed.", documentError);
      await rollbackExpense(supabase, expenseId, uploadedPaths);
      return NextResponse.json({ error: { code: "expense_document_metadata_failed", message: "Expense documents could not be registered; no expense was saved." } }, { status: 503, headers: privateHeaders });
    }

    return NextResponse.json({ expenseId }, { status: 201, headers: privateHeaders });
  } catch (error) {
    console.error("Expense request failed.", error);
    return NextResponse.json({ error: { code: "expense_request_failed", message: "The expense could not be saved." } }, { status: 500, headers: privateHeaders });
  }
}

async function rollbackExpense(supabase: SupabaseClient, expenseId: string, storagePaths: string[]) {
  if (storagePaths.length) {
    const { error } = await supabase.storage.from("apartment-private-documents").remove(storagePaths);
    if (error) console.error("Expense document storage cleanup failed.", error);
  }
  const { error } = await supabase.from("expenses").delete().eq("id", expenseId);
  if (error) console.error("Incomplete expense cleanup failed.", error);
}

function textField(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validMonth(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

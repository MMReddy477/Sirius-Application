import { NextResponse, type NextRequest } from "next/server";
import { getAdminSettingsContext, privateHeaders } from "@/src/lib/admin/settings-server";
import { missingStandardApartmentFlats } from "@/src/lib/apartment/flat-layout";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const paymentModes = new Set(["upi", "bank_transfer", "cash"]);
const maxBigint = 9223372036854775807n;
const corpusFundMigration = "Apply supabase/migrations/20261212130000_corpus_fund_per_square_foot.sql to this Supabase project, then retry.";
const corpusExpensesMigration = "Apply supabase/migrations/20261212150000_corpus_fund_expenses.sql to this Supabase project, then retry.";
const corpusInstallmentsMigration = "Apply supabase/migrations/20261212170000_corpus_fund_installments_and_categories.sql to this Supabase project, then retry.";
const corpusRecordManagementMigration = "Apply supabase/migrations/20261212180000_corpus_fund_record_management.sql to this Supabase project, then retry.";
const expenseCategories = new Set(["maintenance", "lift_amc", "security", "others"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export async function GET(request: NextRequest) {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;
    const month = new URL(request.url).searchParams.get("month");
    if (!validMonth(month)) {
      return NextResponse.json(
        { error: { code: "invalid_month", message: "Select a valid Corpus Fund month." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const [
      { data: settings, error: settingsError },
      { data: flatRows, error: flatsError },
      { data: collectionRows, error: collectionsError },
      { data: expenseRows, error: expensesError },
    ] = await Promise.all([
      supabase
        .from("apartment_settings")
        .select("corpus_rate_paise_per_sq_ft")
        .eq("apartment_id", apartmentId)
        .maybeSingle(),
      supabase
        .from("apartment_flats")
        .select("id,flat_number,floor_number,area_sq_ft")
        .eq("apartment_id", apartmentId)
        .eq("is_active", true)
        .order("flat_number"),
      supabase
        .from("corpus_fund_collections")
        .select("id,flat_id,received_date,amount_paise,payment_mode,remarks")
        .eq("apartment_id", apartmentId)
        .eq("billing_month", `${month}-01`)
        .order("received_date", { ascending: false }),
      supabase
        .from("corpus_fund_expenses")
        .select("id,expense_date,description,expense_category,amount_paise,payment_mode")
        .eq("apartment_id", apartmentId)
        .gte("expense_date", `${month}-01`)
        .lt("expense_date", new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10))
        .order("expense_date", { ascending: false }),
    ]);

    if (settingsError || flatsError || collectionsError || expensesError) {
      console.error("Corpus Fund data lookup failed.", { settingsError, flatsError, collectionsError, expensesError });
      const missingExpensesMigration = expensesError?.code === "42703" || expensesError?.code === "42P01" || expensesError?.code === "PGRST205";
      const missingInstallmentsMigration = expensesError?.message?.includes("expense_category")
        || collectionsError?.message?.includes("remarks")
        || settingsError?.message?.includes("expense_category");
      const missingMigration = [settingsError, flatsError, collectionsError]
        .some(error => error?.code === "42703" || error?.code === "42P01");
      return NextResponse.json(
        { error: { code: "corpus_fund_lookup_failed", message: missingExpensesMigration
          ? missingInstallmentsMigration ? corpusInstallmentsMigration : corpusExpensesMigration
          : missingMigration
            ? corpusFundMigration
          : "Corpus Fund records could not be loaded." } },
        { status: 503, headers: privateHeaders },
      );
    }

    const ratePaise = BigInt(String(settings?.corpus_rate_paise_per_sq_ft ?? "0"));
    const collectionsByFlat = new Map<string, typeof collectionRows>();
    for (const collection of collectionRows ?? []) {
      const current = collectionsByFlat.get(collection.flat_id) ?? [];
      current.push(collection);
      collectionsByFlat.set(collection.flat_id, current);
    }
    const savedFlats = (flatRows ?? []).map(flat => {
      const amount = flat.area_sq_ft === null ? null : ratePaise * BigInt(flat.area_sq_ft);
      if (amount !== null && amount > maxBigint) {
        throw new Error(`The configured Corpus Fund contribution for flat ${flat.flat_number} exceeds the supported amount.`);
      }
      const receivedPaise = (collectionsByFlat.get(flat.id) ?? [])
        .reduce((total, collection) => total + BigInt(collection.amount_paise), 0n);
      return {
        flatId: flat.id,
        flatNumber: flat.flat_number,
        floorNumber: flat.floor_number,
        areaSqFt: flat.area_sq_ft,
        contributionPaise: amount === null ? null : amount.toString(),
        collection: receivedPaise > 0n ? { amountPaise: receivedPaise.toString() } : null,
      };
    });
    const missingFlats = missingStandardApartmentFlats((flatRows ?? []).map(flat => flat.flat_number)).map(flat => {
      const amount = ratePaise * BigInt(flat.areaSqFt);
      if (amount > maxBigint) {
        throw new Error(`The default Corpus Fund contribution for flat ${flat.flatNumber} exceeds the supported amount.`);
      }
      return {
        flatId: null,
        flatNumber: flat.flatNumber,
        floorNumber: flat.floorNumber,
        areaSqFt: flat.areaSqFt,
        contributionPaise: amount.toString(),
        collection: null,
      };
    });
    const flats = [...savedFlats, ...missingFlats]
      .sort((left, right) => left.flatNumber.localeCompare(right.flatNumber, undefined, { numeric: true }));

    return NextResponse.json({
      month,
      ratePaisePerSqFt: ratePaise.toString(),
      flats,
      expenses: (expenseRows ?? []).map(expense => ({
        id: expense.id,
        expenseDate: expense.expense_date,
        category: expense.expense_category,
        description: expense.description,
        amountPaise: String(expense.amount_paise),
        paymentMode: expense.payment_mode,
      })),
      collections: (collectionRows ?? []).map(collection => ({
        id: collection.id,
        flatNumber: flats.find(flat => flat.flatId === collection.flat_id)?.flatNumber ?? "",
        receivedDate: collection.received_date,
        amountPaise: String(collection.amount_paise),
        paymentMode: collection.payment_mode,
        remarks: collection.remarks,
      })),
    }, { headers: privateHeaders });
  } catch (error) {
    console.error("Corpus Fund request failed.", error);
    return NextResponse.json(
      { error: { code: "corpus_fund_lookup_failed", message: error instanceof Error ? error.message : "Corpus Fund records could not be loaded." } },
      { status: 500, headers: privateHeaders },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: { code: "invalid_request", message: "Submit Corpus Fund settings as valid JSON." } },
        { status: 400, headers: privateHeaders },
      );
    }
    if (!isRecord(body) || typeof body.ratePaisePerSqFt !== "string"
      || !/^(0|[1-9]\d*)$/.test(body.ratePaisePerSqFt)
      || BigInt(body.ratePaisePerSqFt) > maxBigint
      || !Array.isArray(body.flatAreas)) {
      return NextResponse.json(
        { error: { code: "invalid_corpus_settings", message: "Enter a valid Corpus Fund rate and flat area list." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const seenFlatIds = new Set<string>();
    const flatAreas: { flat_id: string; area_sq_ft: number | null }[] = [];
    for (const item of body.flatAreas) {
      if (!isRecord(item) || typeof item.flatId !== "string" || !uuidPattern.test(item.flatId)
        || seenFlatIds.has(item.flatId)
        || !(item.areaSqFt === null || Number.isInteger(item.areaSqFt) && Number(item.areaSqFt) >= 1 && Number(item.areaSqFt) <= 100000)) {
        return NextResponse.json(
          { error: { code: "invalid_flat_area", message: "Each flat must have a unique ID and either a blank area or a whole-number area from 1 to 100,000 sq ft." } },
          { status: 400, headers: privateHeaders },
        );
      }
      if (item.areaSqFt !== null
        && BigInt(body.ratePaisePerSqFt) * BigInt(Number(item.areaSqFt)) > maxBigint) {
        return NextResponse.json(
          { error: { code: "contribution_too_large", message: "A calculated Corpus Fund contribution exceeds the supported amount." } },
          { status: 400, headers: privateHeaders },
        );
      }
      seenFlatIds.add(item.flatId);
      flatAreas.push({ flat_id: item.flatId, area_sq_ft: item.areaSqFt as number | null });
    }
    if (!flatAreas.length) {
      return NextResponse.json(
        { error: { code: "no_active_flats", message: "No active apartment flats were supplied. Refresh Settings and try again." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const { error } = await supabase.rpc("save_apartment_corpus_settings", {
      p_apartment_id: apartmentId,
      p_rate_paise_per_sq_ft: body.ratePaisePerSqFt,
      p_flat_areas: flatAreas,
    });
    if (error) {
      console.error("Corpus Fund settings save failed.", error);
      if (error.code === "PGRST202" || error.code === "42883") {
        return NextResponse.json(
          { error: { code: "corpus_fund_migration_missing", message: "Apply supabase/migrations/20261212130000_corpus_fund_per_square_foot.sql to this Supabase project, then retry." } },
          { status: 503, headers: privateHeaders },
        );
      }
      const status = error.code === "42501" ? 403 : error.code === "P0001" ? 400 : 503;
      return NextResponse.json(
        { error: { code: "corpus_fund_save_failed", message: error.message || "Corpus Fund settings could not be saved." } },
        { status, headers: privateHeaders },
      );
    }
    return NextResponse.json({ saved: true }, { headers: privateHeaders });
  } catch (error) {
    console.error("Corpus Fund settings request failed.", error);
    return NextResponse.json(
      { error: { code: "corpus_fund_save_failed", message: error instanceof Error ? error.message : "Corpus Fund settings could not be saved." } },
      { status: 500, headers: privateHeaders },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: { code: "invalid_request", message: "Submit a valid Corpus Fund entry." } },
        { status: 400, headers: privateHeaders },
      );
    }
    if (isRecord(body) && body.kind === "expense") {
      if (!validDate(body.expenseDate)
        || typeof body.description !== "string"
        || body.description.trim().length < 1
        || body.description.trim().length > 200
        || typeof body.category !== "string"
        || !expenseCategories.has(body.category)
        || typeof body.amountPaise !== "string"
        || !/^[1-9]\d*$/.test(body.amountPaise)
        || BigInt(body.amountPaise) > maxBigint
        || typeof body.paymentMode !== "string"
        || !paymentModes.has(body.paymentMode)) {
        return NextResponse.json(
          { error: { code: "invalid_corpus_expense", message: "Enter a valid expense date, description, positive amount, and payment mode." } },
          { status: 400, headers: privateHeaders },
        );
      }

      const { data: expenseId, error } = await supabase.rpc("record_corpus_fund_expense", {
        p_apartment_id: apartmentId,
        p_expense_date: body.expenseDate,
        p_description: body.description.trim(),
        p_expense_category: body.category,
        p_amount_paise: body.amountPaise,
        p_payment_mode: body.paymentMode,
      });
      if (error) {
        console.error("Corpus Fund expense save failed.", error);
        if (error.code === "PGRST202" || error.code === "42883") {
          return NextResponse.json(
            { error: { code: "corpus_installments_migration_missing", message: corpusInstallmentsMigration } },
            { status: 503, headers: privateHeaders },
          );
        }
        const status = error.code === "42501" ? 403 : error.code === "P0001" ? 400 : 503;
        return NextResponse.json(
          { error: { code: "corpus_expense_save_failed", message: error.message || "The Corpus Fund expense could not be recorded." } },
          { status, headers: privateHeaders },
        );
      }
      if (typeof expenseId !== "string" || !uuidPattern.test(expenseId)) {
        console.error("Corpus Fund expense RPC returned an invalid result.", expenseId);
        return NextResponse.json(
          { error: { code: "invalid_corpus_expense_result", message: "The expense could not be confirmed. Refresh this page before trying again." } },
          { status: 500, headers: privateHeaders },
        );
      }
      return NextResponse.json({ saved: true, expenseId }, { headers: privateHeaders });
    }
    const receivedDate = isRecord(body)
      ? typeof body.receivedDate === "string" ? body.receivedDate : body.recordDate
      : undefined;
    if (!isRecord(body) || typeof body.flatId !== "string" || !uuidPattern.test(body.flatId)
      || !validMonth(body.billingMonth)
      || !validDate(receivedDate)
      || typeof body.amountPaise !== "string"
      || !/^[1-9]\d*$/.test(body.amountPaise)
      || BigInt(body.amountPaise) > maxBigint
      || body.remarks !== undefined && body.remarks !== null
        && (typeof body.remarks !== "string" || body.remarks.trim().length > 500)
      || typeof body.paymentMode !== "string" || !paymentModes.has(body.paymentMode)) {
      return NextResponse.json(
        { error: { code: "invalid_collection", message: "Choose a valid flat, month, receipt date, payment amount, and payment mode." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const { data, error } = await supabase.rpc("record_corpus_fund_collection", {
      p_apartment_id: apartmentId,
      p_flat_id: body.flatId,
      p_billing_month: `${body.billingMonth}-01`,
      p_received_date: receivedDate,
      p_amount_paise: body.amountPaise,
      p_payment_mode: body.paymentMode,
      p_remarks: typeof body.remarks === "string" ? body.remarks.trim() || null : null,
    });
    if (error) {
      console.error("Corpus Fund collection save failed.", error);
      if (error.code === "PGRST202" || error.code === "42883") {
        return NextResponse.json(
          { error: { code: "corpus_fund_migration_missing", message: corpusInstallmentsMigration } },
          { status: 503, headers: privateHeaders },
        );
      }
      const status = error.code === "23505" ? 409 : error.code === "42501" ? 403 : error.code === "P0001" ? 400 : 503;
      return NextResponse.json(
        { error: { code: "corpus_collection_save_failed", message: error.message || "The Corpus Fund collection could not be recorded." } },
        { status, headers: privateHeaders },
      );
    }
    const collection = Array.isArray(data) ? data[0] : null;
    if (!collection?.collection_id || !/^[1-9]\d*$/.test(String(collection.amount_paise))) {
      console.error("Corpus Fund collection RPC returned an invalid result.", data);
      return NextResponse.json(
        { error: { code: "invalid_collection_result", message: "The collection could not be confirmed. Refresh this page before trying again." } },
        { status: 500, headers: privateHeaders },
      );
    }
    return NextResponse.json({
      saved: true,
      collectionId: collection.collection_id,
      amountPaise: String(collection.amount_paise),
    }, { headers: privateHeaders });
  } catch (error) {
    console.error("Corpus Fund collection request failed.", error);
    return NextResponse.json(
      { error: { code: "corpus_collection_save_failed", message: error instanceof Error ? error.message : "The Corpus Fund collection could not be recorded." } },
      { status: 500, headers: privateHeaders },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: { code: "invalid_request", message: "Submit corrected Corpus Fund record details." } },
        { status: 400, headers: privateHeaders },
      );
    }
    if (!isRecord(body) || typeof body.recordId !== "string" || !uuidPattern.test(body.recordId)
      || typeof body.amountPaise !== "string" || !/^[1-9]\d*$/.test(body.amountPaise)
      || BigInt(body.amountPaise) > maxBigint
      || typeof body.paymentMode !== "string" || !paymentModes.has(body.paymentMode)) {
      return NextResponse.json(
        { error: { code: "invalid_corpus_record", message: "Enter a valid record, positive amount, and payment mode." } },
        { status: 400, headers: privateHeaders },
      );
    }

    let rpcName: string;
    let rpcArgs: Record<string, string | null>;
    if (body.kind === "collection") {
      if (typeof body.flatId !== "string" || !uuidPattern.test(body.flatId)
        || !validDate(body.recordDate)
        || body.remarks !== undefined && body.remarks !== null
          && (typeof body.remarks !== "string" || body.remarks.trim().length > 500)) {
        return NextResponse.json(
          { error: { code: "invalid_corpus_collection", message: "Choose a valid flat, receipt date, amount, and payment mode." } },
          { status: 400, headers: privateHeaders },
        );
      }
      rpcName = "update_corpus_fund_collection";
      rpcArgs = {
        p_apartment_id: apartmentId,
        p_collection_id: body.recordId,
        p_flat_id: body.flatId,
        p_received_date: body.recordDate,
        p_amount_paise: body.amountPaise,
        p_payment_mode: body.paymentMode,
        p_remarks: typeof body.remarks === "string" ? body.remarks.trim() || null : null,
      };
    } else if (body.kind === "expense") {
      if (!validDate(body.recordDate)
        || typeof body.description !== "string"
        || body.description.trim().length < 1
        || body.description.trim().length > 200
        || typeof body.category !== "string"
        || !expenseCategories.has(body.category)) {
        return NextResponse.json(
          { error: { code: "invalid_corpus_expense", message: "Enter a valid expense category, date, and description." } },
          { status: 400, headers: privateHeaders },
        );
      }
      rpcName = "update_corpus_fund_expense";
      rpcArgs = {
        p_apartment_id: apartmentId,
        p_expense_id: body.recordId,
        p_expense_date: body.recordDate,
        p_description: body.description.trim(),
        p_expense_category: body.category,
        p_amount_paise: body.amountPaise,
        p_payment_mode: body.paymentMode,
      };
    } else {
      return NextResponse.json(
        { error: { code: "invalid_corpus_record_type", message: "Choose a Corpus Fund collection or expense to edit." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const { data, error } = await supabase.rpc(rpcName, rpcArgs);
    if (error) {
      console.error("Corpus Fund record update failed.", { rpcName, error });
      if (error.code === "PGRST202" || error.code === "42883") {
        return NextResponse.json(
          { error: { code: "corpus_record_management_migration_missing", message: corpusRecordManagementMigration } },
          { status: 503, headers: privateHeaders },
        );
      }
      const status = error.code === "P0002" ? 404 : error.code === "42501" ? 403 : error.code === "P0001" ? 400 : 503;
      return NextResponse.json(
        { error: { code: "corpus_record_update_failed", message: error.message || "The Corpus Fund record could not be updated." } },
        { status, headers: privateHeaders },
      );
    }
    if (data !== true) {
      console.error("Corpus Fund record update RPC returned an invalid result.", { rpcName, data });
      return NextResponse.json(
        { error: { code: "invalid_corpus_record_update_result", message: "The update could not be confirmed. Refresh the register before retrying." } },
        { status: 500, headers: privateHeaders },
      );
    }
    return NextResponse.json({ updated: true }, { headers: privateHeaders });
  } catch (error) {
    console.error("Corpus Fund record update request failed.", error);
    return NextResponse.json(
      { error: { code: "corpus_record_update_failed", message: error instanceof Error ? error.message : "The Corpus Fund record could not be updated." } },
      { status: 500, headers: privateHeaders },
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: { code: "invalid_request", message: "Select a Corpus Fund record to delete." } },
        { status: 400, headers: privateHeaders },
      );
    }
    if (!isRecord(body) || typeof body.recordId !== "string" || !uuidPattern.test(body.recordId)
      || body.kind !== "collection" && body.kind !== "expense") {
      return NextResponse.json(
        { error: { code: "invalid_corpus_record", message: "Select a valid Corpus Fund record to delete." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const rpcName = body.kind === "collection" ? "delete_corpus_fund_collection" : "delete_corpus_fund_expense";
    const { data, error } = await supabase.rpc(rpcName, {
      p_apartment_id: apartmentId,
      [body.kind === "collection" ? "p_collection_id" : "p_expense_id"]: body.recordId,
    });
    if (error) {
      console.error("Corpus Fund record deletion failed.", { rpcName, error });
      if (error.code === "PGRST202" || error.code === "42883") {
        return NextResponse.json(
          { error: { code: "corpus_record_management_migration_missing", message: corpusRecordManagementMigration } },
          { status: 503, headers: privateHeaders },
        );
      }
      const status = error.code === "P0002" ? 404 : error.code === "42501" ? 403 : 503;
      return NextResponse.json(
        { error: { code: "corpus_record_delete_failed", message: error.message || "The Corpus Fund record could not be deleted." } },
        { status, headers: privateHeaders },
      );
    }
    if (data !== true) {
      console.error("Corpus Fund record deletion RPC returned an invalid result.", { rpcName, data });
      return NextResponse.json(
        { error: { code: "invalid_corpus_record_delete_result", message: "The deletion could not be confirmed. Refresh the register before retrying." } },
        { status: 500, headers: privateHeaders },
      );
    }
    return NextResponse.json({ deleted: true }, { headers: privateHeaders });
  } catch (error) {
    console.error("Corpus Fund record deletion request failed.", error);
    return NextResponse.json(
      { error: { code: "corpus_record_delete_failed", message: error instanceof Error ? error.message : "The Corpus Fund record could not be deleted." } },
      { status: 500, headers: privateHeaders },
    );
  }
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createAuthenticatedSupabaseBrowserClient } from "@/src/lib/supabase/browser";
import { getSupabasePublicConfig } from "@/src/lib/supabase/config";
import { notifyFinanceUpdated } from "./updates";

export type MaintenancePayment = {
  id: string;
  amountPaise: bigint;
  receivedAt: string;
  paymentMode: string;
  receiptNumber: string;
  createdBy: string;
  transactionReference: string | null;
  remarks: string | null;
};

export type MaintenanceFlatRecord = {
  flat: string;
  flatId: string | null;
  floor: number | null;
  resident: string | null;
  phone: string | null;
  billingMonth: string;
  billed: boolean;
  monthlyRatePaise: bigint | null;
  expectedPaise: bigint | null;
  receivedPaise: bigint;
  paidToDatePaise: bigint;
  previousPendingPaise: bigint;
  outstandingPaise: bigint;
  receivedDate: string | null;
  paymentMode: string;
  status: "paid" | "partial" | "unpaid" | "not_billed";
  pendingPayments: MaintenancePayment[];
  verifiedPayments: MaintenancePayment[];
};

type ApiPayment = Omit<MaintenancePayment, "amountPaise"> & { amountPaise: string };
type ApiFlatRecord = Omit<
  MaintenanceFlatRecord,
  | "expectedPaise"
  | "monthlyRatePaise"
  | "receivedPaise"
  | "paidToDatePaise"
  | "previousPendingPaise"
  | "outstandingPaise"
  | "pendingPayments"
  | "verifiedPayments"
> & {
  expectedPaise: string | null;
  monthlyRatePaise: string | null;
  receivedPaise: string;
  paidToDatePaise: string;
  previousPendingPaise: string;
  outstandingPaise: string;
  pendingPayments: ApiPayment[];
  verifiedPayments: ApiPayment[];
};

type ApiError = { code: string; message: string };
type RegisterResponse = {
  month: string;
  apartmentName: string;
  userId: string;
  monthlyMaintenancePaise?: string | null;
  flats: ApiFlatRecord[];
};
type RegisterError = { status: number; code: string; message: string } | null;

export type PaymentInput = {
  flatId: string | null;
  flatNumber: string;
  amountPaise: string;
  receivedDate: string;
  receivedTime: string;
  paymentMode: string;
  transactionReference?: string;
  remarks?: string;
  proof?: File | null;
  idempotencyKey: string;
};

export type FlatDetailsInput = {
  flat: string;
  billingMonth: string;
  residentName: string;
};

export type MaintenanceRemovalInput =
  | { action: "delete_unverified_payment"; paymentId: string }
  | { action: "delete_unpaid_bill"; flatNumber: string; billingMonth: string }
  | { action: "clear_unverified"; confirmText: string };

export type MaintenanceRemovalResult = {
  deletedPayments: number;
  deletedBills: number;
  storageCleanupWarning?: string;
  refreshWarning?: string;
  automaticBillingPaused?: boolean;
};

async function removeMaintenanceData(input: MaintenanceRemovalInput): Promise<MaintenanceRemovalResult> {
  const response = await fetch("/api/admin/maintenance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const issue = await errorFromResponse(response);
    throw new Error(issue.message);
  }
  return await response.json() as MaintenanceRemovalResult;
}

function decodePayment(payment: ApiPayment): MaintenancePayment {
  return { ...payment, amountPaise: BigInt(payment.amountPaise) };
}

function decodeFlat(record: ApiFlatRecord): MaintenanceFlatRecord {
  return {
    ...record,
    monthlyRatePaise: record.monthlyRatePaise === null ? null : BigInt(record.monthlyRatePaise),
    expectedPaise: record.expectedPaise === null ? null : BigInt(record.expectedPaise),
    receivedPaise: BigInt(record.receivedPaise),
    paidToDatePaise: BigInt(record.paidToDatePaise),
    previousPendingPaise: BigInt(record.previousPendingPaise),
    outstandingPaise: BigInt(record.outstandingPaise),
    pendingPayments: record.pendingPayments.map(decodePayment),
    verifiedPayments: record.verifiedPayments.map(decodePayment),
  };
}

async function errorFromResponse(response: Response) {
  let payload: { error?: ApiError } = {};
  try {
    payload = await response.json() as { error?: ApiError };
  } catch {
    return { status: response.status, code: "invalid_response", message: "The maintenance service returned an invalid response." };
  }
  return {
    status: response.status,
    code: payload.error?.code ?? "request_failed",
    message: payload.error?.message ?? "The maintenance request could not be completed.",
  };
}

export function useMaintenanceRegister(month: string, enabled: boolean, initializeWhenDisabled = false) {
  const [records, setRecords] = useState<MaintenanceFlatRecord[]>([]);
  const [apartmentName, setApartmentName] = useState("");
  const [userId, setUserId] = useState("");
  const [monthlyMaintenancePaise, setMonthlyMaintenancePaise] = useState<bigint | null>(null);
  const [loading, setLoading] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState<RegisterError>(null);
  const supabaseBrowserClient = useRef<ReturnType<typeof createAuthenticatedSupabaseBrowserClient> | null>(null);
  const adminAccessVerified = useRef(false);
  const shouldLoad = enabled || initializeWhenDisabled && !initialized;

  const refresh = useCallback(async () => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
    setLoading(true);
    setError(null);
    try {
      if (getSupabasePublicConfig()) {
        if (!supabaseBrowserClient.current) {
          supabaseBrowserClient.current = createAuthenticatedSupabaseBrowserClient();
        }
        const { error: sessionError } = await supabaseBrowserClient.current.auth.getSession();
        if (sessionError) console.error("Admin session refresh check failed before loading records.", sessionError.message);
      }
      const response = await fetch(`/api/admin/maintenance?month=${encodeURIComponent(month)}`, { cache: "no-store" });
      if (!response.ok) throw await errorFromResponse(response);
      const body = await response.json() as RegisterResponse;
      setRecords(body.flats.map(decodeFlat));
      setApartmentName(body.apartmentName);
      setUserId(body.userId);
      adminAccessVerified.current = true;
      setMonthlyMaintenancePaise(body.monthlyMaintenancePaise == null
        ? null
        : BigInt(body.monthlyMaintenancePaise));
    } catch (caught) {
      const issue = caught && typeof caught === "object" && "status" in caught
        ? caught as { status: number; code: string; message: string }
        : { status: 0, code: "network_error", message: "The maintenance service could not be reached." };
      setRecords([]);
      setApartmentName("");
      setUserId("");
      setMonthlyMaintenancePaise(null);
      setError(issue);
      throw new Error(issue.message);
    } finally {
      setLoading(false);
      setInitialized(true);
    }
  }, [month]);

  const verifyAccess = useCallback(async () => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
    if (!getSupabasePublicConfig()) {
      await refresh().catch(() => undefined);
      return;
    }

    try {
      if (!supabaseBrowserClient.current) {
        supabaseBrowserClient.current = createAuthenticatedSupabaseBrowserClient();
      }
      const { data, error: sessionError } = await supabaseBrowserClient.current.auth.getSession();
      if (sessionError) console.error("Admin session check failed before verifying access.", sessionError.message);
      if (!sessionError && !data.session) {
        setRecords([]);
        setApartmentName("");
        setUserId("");
        setMonthlyMaintenancePaise(null);
        setError({ status: 401, code: "sign_in_required", message: "Sign in required." });
        setLoading(false);
        setInitialized(true);
        return;
      }

      const response = await fetch(`/api/admin/maintenance?month=${encodeURIComponent(month)}&authOnly=1`, { cache: "no-store" });
      if (!response.ok) throw await errorFromResponse(response);
      const body = await response.json() as Pick<RegisterResponse, "userId" | "apartmentName" | "monthlyMaintenancePaise">;
      if (!body.userId) {
        throw { status: 502, code: "invalid_response", message: "The maintenance service returned an invalid response." };
      }
      adminAccessVerified.current = true;
      setApartmentName(body.apartmentName);
      setUserId(body.userId);
      setMonthlyMaintenancePaise(body.monthlyMaintenancePaise == null
        ? null
        : BigInt(body.monthlyMaintenancePaise));
      setError(null);
      setLoading(true);
      setInitialized(true);
    } catch (caught) {
      const issue = caught && typeof caught === "object" && "status" in caught
        ? caught as { status: number; code: string; message: string }
        : { status: 0, code: "network_error", message: "The maintenance service could not be reached." };
      setRecords([]);
      setApartmentName("");
      setUserId("");
      setMonthlyMaintenancePaise(null);
      setError(issue);
      setLoading(false);
      setInitialized(true);
    }
  }, [month, refresh]);

  useEffect(() => {
    if (!shouldLoad || initialized) return;
    const timer = window.setTimeout(() => { void verifyAccess(); }, 0);
    return () => window.clearTimeout(timer);
  }, [shouldLoad, initialized, verifyAccess]);

  useEffect(() => {
    if (!initialized || !enabled || !adminAccessVerified.current) return;
    let refreshTimer: number | undefined;
    const refreshIfVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => refresh().catch(() => undefined), 100);
    };
    refreshIfVisible();
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    };
  }, [enabled, initialized, refresh]);

  const savePayment = useCallback(async (payment: PaymentInput) => {
    const form = new FormData();
    if (payment.flatId) form.set("flatId", payment.flatId);
    form.set("flatNumber", payment.flatNumber);
    form.set("amountPaise", payment.amountPaise);
    form.set("receivedDate", payment.receivedDate);
    form.set("receivedTime", payment.receivedTime);
    form.set("paymentMode", payment.paymentMode);
    if (payment.transactionReference) form.set("reference", payment.transactionReference);
    if (payment.remarks) form.set("remarks", payment.remarks);
    if (payment.proof) form.set("proof", payment.proof);
    form.set("idempotencyKey", payment.idempotencyKey);
    const response = await fetch("/api/admin/maintenance", { method: "POST", body: form });
    if (!response.ok) {
      const issue = await errorFromResponse(response);
      throw new Error(issue.message);
    }
    notifyFinanceUpdated();
    await refresh();
  }, [refresh]);

  const updateFlatDetails = useCallback(async (details: FlatDetailsInput) => {
    const response = await fetch("/api/admin/maintenance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_flat_details",
        month: details.billingMonth,
        flat: details.flat,
        residentName: details.residentName,
      }),
    });
    if (!response.ok) {
      const issue = await errorFromResponse(response);
      throw new Error(issue.message);
    }
    await response.json() as { saved: boolean };
    notifyFinanceUpdated();
    await refresh();
  }, [refresh]);

  const generateBills = useCallback(async (automatic = false) => {
    const response = await fetch("/api/admin/maintenance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "generate_bills", month, automatic }),
    });
    if (!response.ok) {
      const issue = await errorFromResponse(response);
      throw new Error(issue.message);
    }
    const result = await response.json() as { createdCount: number };
    notifyFinanceUpdated();
    await refresh();
    return result.createdCount;
  }, [month, refresh]);

  const generateReceipt = useCallback(async (paymentId: string) => {
    const response = await fetch(`/api/admin/maintenance/receipt?paymentId=${encodeURIComponent(paymentId)}`, { cache: "no-store" });
    if (!response.ok) {
      const issue = await errorFromResponse(response);
      throw new Error(issue.message);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "maintenance-receipt.pdf";
    anchor.click();
    URL.revokeObjectURL(objectUrl);
  }, []);

  const removeRecords = useCallback(async (input: MaintenanceRemovalInput) => {
    const result = await removeMaintenanceData(input);
    notifyFinanceUpdated();
    try {
      await refresh();
      return result;
    } catch (caught) {
      return {
        ...result,
        refreshWarning: caught instanceof Error ? caught.message : "The maintenance list could not be refreshed.",
      };
    }
  }, [refresh]);

  return {
    records,
    apartmentName,
    userId,
    monthlyMaintenancePaise,
    loading,
    initialized,
    error,
    refresh,
    savePayment,
    updateFlatDetails,
    generateBills,
    generateReceipt,
    removeRecords,
  };
}

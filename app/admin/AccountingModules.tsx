"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, Bell, Building2, CalendarDays, Check, CheckCircle2,
  ChevronRight, FileCheck2, FileText, Hourglass, Info, Layers, Plus,
  MessageCircle, ReceiptText, ShieldCheck, Trash2, Upload, Users, Wallet, X,
} from "lucide-react";
import { useLanguage } from "@/src/lib/language";
import { apartmentFlats } from "@/src/lib/apartment/flat-layout";
import { calculateMaintenanceTotals } from "@/src/lib/finance/maintenance";
import {
  deleteExpense,
  ExpenseRequestError,
  getExpenses,
  saveExpense,
  type ExpenseApiRecord,
} from "@/src/lib/finance/expense-client";
import type {
  FlatDetailsInput,
  MaintenanceFlatRecord,
  MaintenanceRemovalResult,
  PaymentInput,
} from "@/src/lib/finance/maintenance-client";
import { createAuthenticatedSupabaseBrowserClient } from "@/src/lib/supabase/browser";
import styles from "./accounting-modules.module.css";

export type AccountingModuleKey = "maintenance" | "staff" | "assets" | "expenditure" | "public" | "documents";
export type MaintenanceRecord = MaintenanceFlatRecord;

type StaffPaymentRecord = { type: string; amount: number; status: string; date: string; acknowledged: boolean };
type AmcItem = { name: string; nextDue: string; amount: number; status: string; frequency: string };
type ExpenseItem = {
  id: string;
  category: string;
  date: string;
  dateIso: string;
  description: string;
  amountPaise: bigint;
  document: string;
  canDelete: boolean;
};

const staffPayments: StaffPaymentRecord[] = [];
const amcItems: AmcItem[] = [];
const expenseItems: ExpenseItem[] = [];
const maintenanceMonthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function inr(amount: number) {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export function parseRupeesToPaise(value: string): bigint | null {
  const match = /^(?:(?:\d+)|(?:\d{1,3}(?:,\d{3})+))(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const [rupees, fraction = ""] = value.trim().replace(/,/g, "").split(".");
  return BigInt(rupees) * 100n + BigInt(fraction.padEnd(2, "0") || "0");
}

function moneyFromPaise(amount: bigint) {
  const rupees = amount / 100n;
  const paise = amount % 100n;
  return paise === 0n ? inr(Number(rupees)) : `₹${rupees.toLocaleString("en-IN")}.${paise.toString().padStart(2, "0")}`;
}

function expenseItemFromApi(expense: ExpenseApiRecord): ExpenseItem {
  const categoryLabel: Record<string, string> = {
    water_tanker: "Water Tanker",
    electricity: "Electricity",
    staff_salary: "Staff Salary",
    festival_mamulu: "Festival Mamulu",
    amc: "AMC Payment",
    repairs: "Repairs",
    other: "Other",
  };
  return {
    id: expense.id,
    category: categoryLabel[expense.category] ?? expense.category,
    dateIso: expense.expenseDate,
    date: new Date(`${expense.expenseDate}T00:00:00`).toLocaleDateString("en-GB"),
    description: expense.description,
    amountPaise: BigInt(expense.amountPaise),
    document: expense.billAvailable ? expense.billNumber || "Bill available" : "Internal voucher",
    canDelete: expense.canDelete,
  };
}

export default function AccountingModules({
  module,
  initialAction,
  previewSeed,
  onBack,
  maintenanceRecords,
  apartmentName,
  maintenanceBillingMonth,
  onMaintenanceBillingMonthChange,
  monthlyMaintenancePaise,
  maintenanceLoading,
  maintenanceError,
  onSaveMaintenancePayment,
  onUpdateMaintenanceFlatDetails,
  onGenerateMaintenanceBills,
  onVerifyMaintenancePayment,
  onGenerateMaintenanceReceipt,
  onDeleteUnverifiedPayment,
  onDeleteUnpaidBill,
  onClearUnverifiedMaintenance,
  onRefreshMaintenance,
}: {
  module: AccountingModuleKey;
  initialAction: string | null;
  previewSeed: number | null;
  onBack: () => void;
  maintenanceRecords: MaintenanceRecord[];
  apartmentName: string;
  maintenanceBillingMonth: string;
  onMaintenanceBillingMonthChange: (billingMonth: string) => void;
  monthlyMaintenancePaise: bigint | null;
  maintenanceLoading: boolean;
  maintenanceError: { status: number; code: string; message: string } | null;
  onSaveMaintenancePayment: (payment: PaymentInput) => Promise<void>;
  onUpdateMaintenanceFlatDetails: (details: FlatDetailsInput) => Promise<void>;
  onGenerateMaintenanceBills: (automatic?: boolean) => Promise<number>;
  onVerifyMaintenancePayment: (paymentId: string) => Promise<void>;
  onGenerateMaintenanceReceipt: (paymentId: string) => Promise<void>;
  onDeleteUnverifiedPayment: (paymentId: string) => Promise<MaintenanceRemovalResult>;
  onDeleteUnpaidBill: (flatNumber: string, billingMonth: string) => Promise<MaintenanceRemovalResult>;
  onClearUnverifiedMaintenance: (confirmText: string) => Promise<MaintenanceRemovalResult>;
  onRefreshMaintenance: () => Promise<void>;
}) {
  const { t } = useLanguage();
  return (
    <section className={styles.modulePage}>
      {module !== "expenditure" && module !== "maintenance" && <button className={styles.backButton} onClick={onBack}>
        <ArrowLeft size={16} />{t("Back to dashboard")}
      </button>}
      {previewSeed !== null ? <div className={styles.previewBanner} role="status">
        <Info size={17} />
        <span>{t("Randomized preview data is temporary and cannot be saved or verified; Excel downloads are clearly marked as preview-only.")}</span>
      </div> : module !== "maintenance" && module !== "expenditure" && <div className={styles.previewBanner} role="status">
        <Info size={17} />
        <span>{t("Illustrative design preview. Entries and selected attachments are not saved or uploaded.")}</span>
      </div>}
      {module === "maintenance" && <MaintenanceModule
        initialAction={initialAction}
        previewOnly={previewSeed !== null}
        records={maintenanceRecords}
        apartmentName={apartmentName}
        billingMonth={maintenanceBillingMonth}
        monthlyMaintenancePaise={monthlyMaintenancePaise}
        onBillingMonthChange={onMaintenanceBillingMonthChange}
        loading={maintenanceLoading}
        error={maintenanceError}
        onSave={onSaveMaintenancePayment}
        onUpdateFlatDetails={onUpdateMaintenanceFlatDetails}
        onGenerateBills={onGenerateMaintenanceBills}
        onVerifyPayment={onVerifyMaintenancePayment}
        onGenerateReceipt={onGenerateMaintenanceReceipt}
        onDeletePendingPayment={onDeleteUnverifiedPayment}
        onDeleteUnpaidBill={onDeleteUnpaidBill}
        onClearUnverifiedMaintenance={onClearUnverifiedMaintenance}
        onRefresh={onRefreshMaintenance}
      />}
      {module === "staff" && <StaffModule initialAction={initialAction} payments={staffPayments} />}
      {module === "assets" && <AmcModule initialAction={initialAction} items={amcItems} />}
      {module === "expenditure" && <ExpenseModule onCancel={onBack} amcItems={amcItems} expenseItems={expenseItems} previewOnly={previewSeed !== null} />}
      {module === "public" && <PublicExpenseModule expenseItems={expenseItems} />}
      {module === "documents" && <DocumentModule expenseItems={expenseItems} />}
    </section>
  );
}

function paymentModeLabel(mode: string) {
  switch (mode) {
    case "digital_transfer": return "UPI / Bank Transfer";
    case "upi": return "UPI";
    case "bank_transfer": return "Bank transfer";
    case "cash": return "Cash";
    case "cheque": return "Cheque";
    case "other": return "Other";
    default: return mode;
  }
}

function PageHeading({ eyebrow, title, description, action }: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className={styles.pageHeading}>
      <div>
        <p className={styles.eyebrow}>{t(eyebrow)}</p>
        <h1>{t(title)}</h1>
        <p className={styles.description}>{t(description)}</p>
      </div>
      {action}
    </div>
  );
}

function SampleMetrics({ items }: { items: { label: string; value: string; note?: string }[] }) {
  const { t } = useLanguage();
  return (
    <div className={styles.metricGrid}>
      {items.map(item => (
        <article className={styles.metricCard} key={item.label}>
          <span>{t(item.label)}</span>
          <strong>{item.value}</strong>
          {item.note && <small>{t(item.note)}</small>}
        </article>
      ))}
    </div>
  );
}

function MaintenanceModule({
  initialAction,
  previewOnly,
  records,
  apartmentName,
  billingMonth,
  monthlyMaintenancePaise,
  onBillingMonthChange,
  loading,
  error,
  onSave,
  onUpdateFlatDetails,
  onGenerateBills,
  onVerifyPayment,
  onGenerateReceipt,
  onDeletePendingPayment,
  onDeleteUnpaidBill,
  onClearUnverifiedMaintenance,
  onRefresh,
}: {
  initialAction: string | null;
  previewOnly: boolean;
  records: MaintenanceRecord[];
  apartmentName: string;
  billingMonth: string;
  monthlyMaintenancePaise: bigint | null;
  onBillingMonthChange: (billingMonth: string) => void;
  loading: boolean;
  error: { status: number; code: string; message: string } | null;
  onSave: (payment: PaymentInput) => Promise<void>;
  onUpdateFlatDetails: (details: FlatDetailsInput) => Promise<void>;
  onGenerateBills: (automatic?: boolean) => Promise<number>;
  onVerifyPayment: (paymentId: string) => Promise<void>;
  onGenerateReceipt: (paymentId: string) => Promise<void>;
  onDeletePendingPayment: (paymentId: string) => Promise<MaintenanceRemovalResult>;
  onDeleteUnpaidBill: (flatNumber: string, billingMonth: string) => Promise<MaintenanceRemovalResult>;
  onClearUnverifiedMaintenance: (confirmText: string) => Promise<MaintenanceRemovalResult>;
  onRefresh: () => Promise<void>;
}) {
  const { t } = useLanguage();
  const [selectedFlat, setSelectedFlat] = useState<string | null>(initialAction === "payment" ? "101" : null);
  const [showPaymentHistory, setShowPaymentHistory] = useState(false);
  const [notice, setNotice] = useState("");
  const [showCleanupConfirmation, setShowCleanupConfirmation] = useState(false);
  const [cleanupConfirmation, setCleanupConfirmation] = useState("");
  const [cleanupError, setCleanupError] = useState("");
  const [clearingMaintenance, setClearingMaintenance] = useState(false);
  const autoGeneratedMonth = useRef<string | null>(null);
  const recordByFlat = new Map(records.map(record => [record.flat, record]));
  const totals = calculateMaintenanceTotals(records);
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const activeBillingMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)
    ? billingMonth
    : currentLocalDate().slice(0, 7);
  const [selectedYear, selectedMonth] = activeBillingMonth.split("-").map(Number);
  const maintenanceYears = Array.from({ length: Math.max(1, currentYear - 2022) }, (_, index) => 2023 + index);
  const displayFlats = [...apartmentFlats, ...records
    .filter(record => !apartmentFlats.some(flat => flat.number === record.flat))
    .map(record => ({ number: record.flat, floor: record.floor ?? 0 }))];
  const counts = records.reduce((result, record) => {
    result[record.status] += 1;
    return result;
  }, { paid: 0, partial: 0, unpaid: 0, not_billed: 0 });
  counts.not_billed += Math.max(0, apartmentFlats.length - records.length);
  const canWrite = !previewOnly && !loading && !error && records.some(record => record.flatId);
  const pendingRecords = records.filter(record => record.pendingPayments.length > 0);
  const latestVerifiedPayment = records
    .flatMap(record => record.verifiedPayments)
    .sort((left, right) => right.receivedAt.localeCompare(left.receivedAt))[0];

  const generateBills = useCallback(async (automatic = false) => {
    setNotice("");
    try {
      const count = await onGenerateBills(automatic);
      if (!automatic) setNotice(t("Monthly bills generated: {count}.", { count }));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The monthly bills could not be generated."));
    }
  }, [onGenerateBills, t]);

  useEffect(() => {
    const currentMonth = currentLocalDate().slice(0, 7);
    if (
      previewOnly
      || loading
      || error
      || !canWrite
      || activeBillingMonth !== currentMonth
      || autoGeneratedMonth.current === activeBillingMonth
    ) return;
    autoGeneratedMonth.current = activeBillingMonth;
    void generateBills(true);
  }, [activeBillingMonth, canWrite, error, generateBills, loading, previewOnly]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "");
    const password = String(formData.get("password") ?? "");
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error: signInError } = await client.auth.signInWithPassword({ email, password });
      if (signInError) {
        setNotice(signInError.message);
        return;
      }
      setNotice("");
      await onRefresh();
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("Sign in could not be completed."));
    }
  }

  function getFlatRecord(flatNumber: string, floor: number): MaintenanceFlatRecord {
    return recordByFlat.get(flatNumber) ?? {
      flat: flatNumber,
      flatId: null,
      floor,
      resident: null,
      phone: null,
      billingMonth,
      billed: false,
      monthlyRatePaise: monthlyMaintenancePaise,
      expectedPaise: null,
      receivedPaise: 0n,
      paidToDatePaise: 0n,
      previousPendingPaise: 0n,
      outstandingPaise: 0n,
      receivedDate: null,
      paymentMode: "",
      status: "not_billed",
      pendingPayments: [],
      verifiedPayments: [],
    };
  }

  const localeMonth = new Date(`${activeBillingMonth}-01T00:00:00.000Z`)
    .toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const previousMonth = new Date(`${activeBillingMonth}-01T00:00:00.000Z`);
  previousMonth.setUTCMonth(previousMonth.getUTCMonth() - 1);
  const previousMonthValue = `${previousMonth.getUTCFullYear()}-${String(previousMonth.getUTCMonth() + 1).padStart(2, "0")}`;
  const billedFlatCount = records.filter(record => record.billed).length;
  const receivedFlatCount = counts.paid + counts.partial;
  const pendingFlatCount = counts.unpaid + counts.partial;

  function showPaymentDialog(flat = pendingRecords[0]?.flat ?? displayFlats[0]?.number ?? "101", reviewPayments = false) {
    setNotice("");
    setSelectedFlat(flat);
    setShowPaymentHistory(reviewPayments);
  }

  function viewPreviousMonth() {
    if (previousMonthValue < "2023-01") {
      setNotice(t("January 2023 is the earliest maintenance month available."));
      return;
    }
    onBillingMonthChange(previousMonthValue);
  }

  async function downloadLatestReceipt() {
    if (!latestVerifiedPayment) return;
    try {
      await onGenerateReceipt(latestVerifiedPayment.id);
      setNotice(t("Latest maintenance receipt downloaded."));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The receipt could not be generated."));
    }
  }

  async function deleteUnpaidBill(row: MaintenanceRecord) {
    if (!window.confirm(t("Delete the unpaid maintenance bill for flat {flat} in {month}? Verified payments cannot be deleted.", {
      flat: row.flat,
      month: row.billingMonth,
    }))) return;
    setNotice("");
    try {
      const result = await onDeleteUnpaidBill(row.flat, row.billingMonth);
      const warnings = [result.storageCleanupWarning, result.refreshWarning].filter(Boolean).join(" ");
      setNotice([t("Unpaid bill deleted for flat {flat}.", { flat: row.flat }), warnings].filter(Boolean).join(" "));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The unpaid bill could not be deleted."));
    }
  }

  function requestMaintenanceCleanup() {
    setNotice("");
    setCleanupConfirmation("");
    setCleanupError("");
    setShowCleanupConfirmation(true);
  }

  async function confirmMaintenanceCleanup() {
    if (cleanupConfirmation !== "CLEAR UNVERIFIED MAINTENANCE" || clearingMaintenance) return;
    setClearingMaintenance(true);
    setCleanupError("");
    try {
      const result = await onClearUnverifiedMaintenance(cleanupConfirmation);
      const warnings = [result.storageCleanupWarning, result.refreshWarning].filter(Boolean).join(" ");
      setNotice([
        t("Cleanup complete: {payments} unverified payments and {bills} unpaid bills removed. Verified receipts, flat names, and maintenance rates were preserved.", {
          payments: result.deletedPayments,
          bills: result.deletedBills,
        }),
        result.automaticBillingPaused ? t("Automatic billing was paused; generate bills manually when ready.") : "",
        warnings,
      ].filter(Boolean).join(" "));
      setShowCleanupConfirmation(false);
      setCleanupConfirmation("");
    } catch (caught) {
      setCleanupError(caught instanceof Error ? caught.message : t("Maintenance cleanup could not be completed."));
    } finally {
      setClearingMaintenance(false);
    }
  }

  return (
    <div className={styles.maintenancePage}>
      <PageHeading
        eyebrow="MAINTENANCE REGISTER"
        title="Monthly Maintenance Register"
        description="Record and track maintenance collection flat-wise"
        action={<div className={styles.maintenanceActions}>
          {monthlyMaintenancePaise !== null && <span className={styles.maintenanceRateBadge}>
            <small>{t("Monthly Maintenance")}</small>
            <strong>{moneyFromPaise(monthlyMaintenancePaise)}</strong>
          </span>}
          <div className={styles.maintenancePeriod}>
            <CalendarDays size={17} aria-hidden="true" />
            <label>
              <span className={styles.visuallyHidden}>{t("Month")}</span>
              <select aria-label={t("Month")} value={selectedMonth} onChange={event => onBillingMonthChange(`${selectedYear}-${event.target.value.padStart(2, "0")}`)}>
                {maintenanceMonthNames.map((name, index) => {
                  const month = index + 1;
                  return <option value={month} key={name} disabled={selectedYear === currentYear && month > currentMonth}>{t(name)}</option>;
                })}
              </select>
            </label>
            <label>
              <span className={styles.visuallyHidden}>{t("Year")}</span>
              <select aria-label={t("Year")} value={selectedYear} onChange={event => {
                const year = Number(event.target.value);
                const month = year === currentYear && selectedMonth > currentMonth ? currentMonth : selectedMonth;
                onBillingMonthChange(`${year}-${String(month).padStart(2, "0")}`);
              }}>
                {maintenanceYears.map(year => <option value={year} key={year}>{year}</option>)}
              </select>
            </label>
          </div>
          <button className={styles.secondaryButton} onClick={() => void generateBills()} disabled={!canWrite}><Check size={16} />{t("Generate Monthly Bills")}</button>
        </div>}
      />
      <section className={styles.maintenanceMetrics} aria-label={t("Maintenance financial summary")}>
        {[
          { label: "Maintenance to Collect", count: billedFlatCount, value: totals.expectedPaise, color: styles.maintenanceCollect, icon: <Layers size={31} /> },
          { label: "Maintenance Received", count: receivedFlatCount, value: totals.receivedPaise, color: styles.maintenanceReceived, icon: <CheckCircle2 size={31} /> },
          { label: "Pending Amount", count: pendingFlatCount, value: totals.pendingPaise, color: styles.maintenancePending, icon: <X size={31} /> },
        ].map(metric => (
          <article className={`${styles.maintenanceMetric} ${metric.color}`} key={metric.label}>
            <span className={styles.maintenanceMetricIcon}>{metric.icon}</span>
            <div className={styles.maintenanceMetricContent}>
              <span>{t(metric.label)}</span>
              <small>({metric.count} {t("Flats")})</small>
              <strong>{moneyFromPaise(metric.value)}</strong>
            </div>
          </article>
        ))}
      </section>

      {error?.status === 401 && (
        <section className={styles.maintenanceNotice}>
          <h2>{t("Admin sign in required")}</h2>
          <p>{t(error.message)}</p>
          <form className={styles.maintenanceSignIn} onSubmit={signIn}>
            <label className={styles.field}><span>{t("Email address")}</span><input name="email" type="email" autoComplete="username" required /></label>
            <label className={styles.field}><span>{t("Password")}</span><input name="password" type="password" autoComplete="current-password" required /></label>
            {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
            <button className={styles.primaryButton} type="submit">{t("Sign in")}</button>
          </form>
        </section>
      )}
      {error && error.status !== 401 && <p className={`${styles.maintenanceNotice} ${styles.maintenanceError}`} role="alert">{t(error.message)}</p>}
      {loading && <p className={styles.maintenanceNotice} role="status">{t("Loading maintenance records…")}</p>}

      <section className={styles.card}>
        <div className={styles.maintenancePanelHeading}>
          <div><Building2 size={20} /><h2>{t("Flat-wise Maintenance Status")} {localeMonth ? `— ${localeMonth}` : ""}</h2></div>
          <div className={styles.maintenanceLegend}>
            <span><i className={styles.legendGreen} />{t("Paid")} ({counts.paid})</span>
            <span><i className={styles.legendOrange} />{t("Partial")} ({counts.partial})</span>
            <span><i className={styles.legendRed} />{t("Pending")} ({counts.unpaid})</span>
            <span><i className={styles.legendGrey} />{t("Not billed")} ({counts.not_billed})</span>
          </div>
        </div>
        <div className={styles.maintenanceFloorGrid}>
          {[5, 4, 3, 2, 1].map(floor => (
            <div className={styles.maintenanceFloorRow} key={floor}>
              <span className={styles.maintenanceFloorLabel}>{t("Floor")} {floor}</span>
              <div className={styles.maintenanceFlatRow}>
                {displayFlats.filter(flat => flat.floor === floor).map(flat => {
                  const record = getFlatRecord(flat.number, floor);
                  const statusLabel = record.status === "paid" ? "Paid"
                    : record.status === "partial" ? "Partial"
                      : record.status === "unpaid" ? "Unpaid" : "Not billed";
                  const received = record.receivedPaise > 0n;
                  const awaitingVerification = !received && record.pendingPayments.length > 0;
                  const receiptLabel = received ? "Received" : awaitingVerification ? "Pending verification" : "Yet to receive";
                  const statusClass = record.status === "paid" ? styles.maintenanceFlatPaid
                    : record.status === "partial" ? styles.maintenanceFlatPartial
                      : awaitingVerification ? styles.maintenanceFlatPartial
                        : record.status === "unpaid" ? styles.maintenanceFlatUnpaid : styles.maintenanceFlatNotBilled;
                  return <button
                    className={`${styles.maintenanceFlat} ${statusClass}`}
                    key={flat.number}
                    onClick={() => { setNotice(""); setSelectedFlat(flat.number); setShowPaymentHistory(false); }}
                    aria-label={`${t("Flat")} ${flat.number}: ${t(statusLabel)}; ${t(receiptLabel)}`}
                    title={t(receiptLabel)}
                  >
                    <strong>{flat.number}</strong>
                    {received ? <Check size={17} /> : awaitingVerification ? <Hourglass size={15} /> : <X size={17} />}
                  </button>;
                })}
              </div>
            </div>
          ))}
        </div>
        <p className={styles.maintenanceFootnote}>{t("Grey flats have no bill for this month. Generate bills to create records using configured rates.")}</p>
      </section>

      <div className={styles.maintenanceBottomGrid}>
      <section className={styles.card}>
        <div className={styles.maintenancePanelHeading}>
          <div><Building2 size={20} /><h2>{t("Maintenance Collection Details")}</h2></div>
          <span className={styles.softBadge}>{t("Showing {count} of 20 flats", { count: apartmentFlats.length })}</span>
        </div>
        <div className={styles.tableScroll}>
          <table className={`${styles.table} ${styles.maintenanceTable}`}>
            <thead><tr>
              {["Flat Number", "Resident Name", "Monthly Maintenance", "Received Amount", "Received Date", "Received Time", "Payment Mode", "Status", "Actions"].map(label => <th key={label}>{t(label)}</th>)}
            </tr></thead>
            <tbody>{displayFlats.map(flat => {
              const row = getFlatRecord(flat.number, flat.floor);
              const receivedDateTime = receivedDateTimeLabels(row.receivedDate);
              const received = row.receivedPaise > 0n;
              const awaitingVerification = !received && row.pendingPayments.length > 0;
              const receiptLabel = received ? "Received" : awaitingVerification ? "Pending verification" : "Yet to receive";
              const canDeleteBill = !previewOnly && row.billed && row.paidToDatePaise === 0n && row.pendingPayments.length === 0;
              return <tr key={row.flat}>
                <td><button type="button" className={styles.maintenanceTableFlat} onClick={() => { setSelectedFlat(row.flat); setShowPaymentHistory(false); }} aria-label={`${t("Flat")} ${row.flat} · ${t("Maintenance details")}`}><strong>{row.flat}</strong></button></td>
                <td>{row.resident || "—"}</td>
                <td>{row.monthlyRatePaise !== null ? moneyFromPaise(row.monthlyRatePaise) : "—"}</td>
                <td>{moneyFromPaise(row.receivedPaise)}</td>
                <td>{receivedDateTime.date}</td>
                <td>{receivedDateTime.time}</td>
                <td>{row.paymentMode ? row.paymentMode.split(", ").map(mode => t(paymentModeLabel(mode))).join(", ") : "—"}</td>
                <td><span
                  className={`${styles.maintenanceStatus} ${row.status === "paid" ? styles.maintenanceStatusPaid : row.status === "partial" ? styles.maintenanceStatusPartial : row.status === "unpaid" ? styles.maintenanceStatusUnpaid : styles.maintenanceStatusNotBilled}`}
                  role="img"
                  aria-label={t(receiptLabel)}
                  title={t(receiptLabel)}
                >{received ? <Check size={14} aria-hidden="true" /> : awaitingVerification ? <Hourglass size={13} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}</span></td>
                <td>{canDeleteBill && <button
                  type="button"
                  className={styles.maintenanceDeleteButton}
                  aria-label={t("Delete unpaid bill for flat {flat}", { flat: row.flat })}
                  title={t("Delete unpaid bill")}
                  disabled={loading}
                  onClick={() => void deleteUnpaidBill(row)}
                ><Trash2 size={15} aria-hidden="true" /></button>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <div className={styles.mobileRecords}>
          {displayFlats.map(flat => {
            const row = getFlatRecord(flat.number, flat.floor);
            const received = row.receivedPaise > 0n;
            const awaitingVerification = !received && row.pendingPayments.length > 0;
            const canDeleteBill = !previewOnly && row.billed && row.paidToDatePaise === 0n && row.pendingPayments.length === 0;
            return <div className={styles.maintenanceMobileRecord} key={row.flat}>
              <button className={styles.maintenanceMobileRow} onClick={() => { setSelectedFlat(row.flat); setShowPaymentHistory(false); }}>
                <span><strong>{row.flat}</strong><small>{row.resident || "—"}</small></span>
                <span>{row.monthlyRatePaise !== null ? moneyFromPaise(row.monthlyRatePaise) : "—"}</span>
                <span
                  className={`${styles.maintenanceStatus} ${row.status === "paid" ? styles.maintenanceStatusPaid : row.status === "partial" ? styles.maintenanceStatusPartial : row.status === "unpaid" ? styles.maintenanceStatusUnpaid : styles.maintenanceStatusNotBilled}`}
                  role="img"
                  aria-label={t(received ? "Received" : awaitingVerification ? "Pending verification" : "Yet to receive")}
                >{received ? <Check size={14} aria-hidden="true" /> : awaitingVerification ? <Hourglass size={13} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}</span>
              </button>
              {canDeleteBill && <button
                type="button"
                className={styles.maintenanceDeleteButton}
                aria-label={t("Delete unpaid bill for flat {flat}", { flat: row.flat })}
                title={t("Delete unpaid bill")}
                disabled={loading}
                onClick={() => void deleteUnpaidBill(row)}
              ><Trash2 size={15} aria-hidden="true" /></button>}
            </div>;
          })}
        </div>
      </section>
      <section className={`${styles.card} ${styles.maintenanceQuickPanel}`}>
        <div className={styles.maintenancePanelHeading}>
          <div><Bell size={20} /><h2>{t("Quick Actions")}</h2></div>
        </div>
        <div className={styles.maintenanceQuickActions}>
          <button type="button" onClick={() => showPaymentDialog()} disabled={previewOnly || loading || Boolean(error)}>
            <Plus size={19} /><span>{t("Record Maintenance Payment")}</span>
          </button>
          <button type="button" onClick={() => showPaymentDialog(pendingRecords[0]?.flat, true)} disabled={pendingRecords.length === 0}>
            <MessageCircle size={19} /><span>{t("Review Pending Payments")}<small>({pendingRecords.length} {t("flats need follow-up")})</small></span>
          </button>
          <button type="button" onClick={downloadLatestReceipt} disabled={!latestVerifiedPayment || loading}>
            <FileText size={19} /><span>{t("Download Receipts")}</span>
          </button>
          <button type="button" onClick={viewPreviousMonth} disabled={previousMonthValue < "2023-01"}>
            <CalendarDays size={19} /><span>{t("View Previous Months")}</span>
          </button>
          <button type="button" className={styles.maintenanceDestructiveAction} onClick={requestMaintenanceCleanup} disabled={previewOnly || loading || Boolean(error)}>
            <Trash2 size={19} /><span>{t("Clear unverified payments and unpaid bills")}<small>{t("All months · verified receipts stay")}</small></span>
          </button>
        </div>
      </section>
      </div>
      {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
      {showCleanupConfirmation && <div className={styles.dialogBackdrop}>
        <section
          className={styles.dialog}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="maintenance-cleanup-title"
          aria-describedby="maintenance-cleanup-description"
        >
          <h2 id="maintenance-cleanup-title">{t("Clear unverified maintenance data?")}</h2>
          <p id="maintenance-cleanup-description">{t("This removes every unverified payment and unpaid maintenance bill across all months. Verified receipts, flat names, and maintenance rates are preserved.")}</p>
          <label className={styles.field}>
            <span>{t("Type CLEAR UNVERIFIED MAINTENANCE to confirm.")}</span>
            <input
              autoComplete="off"
              autoCapitalize="characters"
              value={cleanupConfirmation}
              onChange={event => setCleanupConfirmation(event.target.value)}
            />
          </label>
          {cleanupError && <p role="alert">{cleanupError}</p>}
          <div className={styles.dialogActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={clearingMaintenance}
              onClick={() => {
                setShowCleanupConfirmation(false);
                setCleanupConfirmation("");
                setCleanupError("");
              }}
            >{t("Cancel")}</button>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={clearingMaintenance || cleanupConfirmation !== "CLEAR UNVERIFIED MAINTENANCE"}
              onClick={() => void confirmMaintenanceCleanup()}
            >{clearingMaintenance ? t("Clearing…") : t("Clear records")}</button>
          </div>
        </section>
      </div>}
      {selectedFlat && <FlatMaintenanceDialog
        key={`${selectedFlat}-${billingMonth}`}
        flat={selectedFlat}
        apartmentName={apartmentName}
        billingMonth={billingMonth}
        showPaymentHistory={showPaymentHistory}
        records={records}
        previewOnly={previewOnly}
        loading={loading}
        onSave={onSave}
        onUpdateFlatDetails={onUpdateFlatDetails}
        onRefresh={onRefresh}
        authRequired={error?.status === 401}
        onVerifyPayment={onVerifyPayment}
        onGenerateReceipt={onGenerateReceipt}
        onDeletePendingPayment={onDeletePendingPayment}
        onClose={() => { setSelectedFlat(null); setShowPaymentHistory(false); }}
      />}
    </div>
  );
}

function receivedDateTimeLabels(timestamp: string | null) {
  if (!timestamp) return { date: "—", time: "—" };
  const date = new Date(timestamp);
  if (Number.isNaN(date.valueOf())) return { date: "—", time: "—" };
  return {
    date: date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }),
    time: date.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }),
  };
}

function paiseInputValue(amount: bigint | null | undefined) {
  if (amount === null || amount === undefined) return "";
  const wholeRupees = (amount / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const paise = amount % 100n;
  return paise === 0n ? wholeRupees : `${wholeRupees}.${paise.toString().padStart(2, "0")}`;
}

export function FlatMaintenanceDialog({
  flat,
  apartmentName,
  billingMonth,
  showPaymentHistory = false,
  records,
  previewOnly,
  loading,
  onSave,
  onUpdateFlatDetails,
  onRefresh,
  authRequired,
  onVerifyPayment,
  onGenerateReceipt,
  onDeletePendingPayment,
  onClose,
}: {
  flat: string;
  apartmentName: string;
  billingMonth: string;
  showPaymentHistory?: boolean;
  records: MaintenanceRecord[];
  previewOnly: boolean;
  loading: boolean;
  onSave: (payment: PaymentInput) => Promise<void>;
  onUpdateFlatDetails: (details: FlatDetailsInput) => Promise<void>;
  onRefresh: () => Promise<void>;
  authRequired: boolean;
  onVerifyPayment: (paymentId: string) => Promise<void>;
  onGenerateReceipt: (paymentId: string) => Promise<void>;
  onDeletePendingPayment: (paymentId: string) => Promise<MaintenanceRemovalResult>;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const record = records.find(item => item.flat === flat && item.billingMonth === billingMonth);
  const [drafts, setDrafts] = useState<Record<string, {
    amount: string;
    receivedDate: string;
    paymentMode: string;
    idempotencyKey: string;
    transactionReference: string;
    remarks: string;
    proof: File | null;
  }>>({});
  const [flatDetailsDrafts, setFlatDetailsDrafts] = useState<Record<string, {
    residentName: string;
  }>>({});
  const [notice, setNotice] = useState("");
  const [savingFlatDetails, setSavingFlatDetails] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [deletingPaymentId, setDeletingPaymentId] = useState("");
  const proofInputRef = useRef<HTMLInputElement>(null);
  const draftKey = `${flat}:${billingMonth}`;
  const flatDetailsDraft = flatDetailsDrafts[draftKey] ?? {
    residentName: record?.resident ?? "",
  };
  const pendingVerificationPaise = record?.pendingPayments.reduce(
    (total, payment) => total + payment.amountPaise,
    0n,
  ) ?? 0n;
  const monthlyRatePaise = record?.monthlyRatePaise ?? record?.expectedPaise ?? null;
  const outstandingPaise = record?.billed
    ? record.outstandingPaise
    : monthlyRatePaise ?? record?.outstandingPaise ?? 0n;
  const draft = drafts[draftKey] ?? {
    amount: "",
    receivedDate: "",
    paymentMode: "digital_transfer",
    idempotencyKey: "",
    transactionReference: "",
    remarks: "",
    proof: null,
  };
  const { amount, receivedDate, paymentMode } = draft;
  const receivedAmountPaise = parseRupeesToPaise(amount);
  const enteredPaymentPaise = receivedAmountPaise !== null && receivedAmountPaise > 0n
    ? receivedAmountPaise
    : 0n;
  const expectedPaise = monthlyRatePaise;
  const displayedReceivedPaise = (record?.receivedPaise ?? 0n)
    + pendingVerificationPaise
    + enteredPaymentPaise;
  const amountMovedFromPendingPaise = pendingVerificationPaise + enteredPaymentPaise;
  const displayedPendingPaise = outstandingPaise > amountMovedFromPendingPaise
    ? outstandingPaise - amountMovedFromPendingPaise
    : 0n;

  function updateDraft(patch: Partial<typeof draft>) {
    setDrafts(current => ({ ...current, [draftKey]: { ...draft, ...patch } }));
  }

  function updateFlatDetailsDraft(patch: Partial<typeof flatDetailsDraft>) {
    setFlatDetailsDrafts(current => ({
      ...current,
      [draftKey]: { ...flatDetailsDraft, ...patch },
    }));
  }

  async function saveFlatDetails(): Promise<boolean> {
    if (previewOnly) {
      setNotice(t("Randomized preview data is temporary and cannot be saved or verified; Excel downloads are clearly marked as preview-only."));
      return false;
    }
    if (!flatDetailsDraft.residentName.trim() || flatDetailsDraft.residentName.trim().length > 120) {
      setNotice(t("Enter a resident name up to 120 characters."));
      return false;
    }
    setSavingFlatDetails(true);
    setNotice("");
    try {
      await onUpdateFlatDetails({
        flat,
        billingMonth,
        residentName: flatDetailsDraft.residentName.trim(),
      });
      setNotice(t("Resident name saved. Existing bills and payments were not changed."));
      return true;
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("Flat details could not be saved."));
      return false;
    } finally {
      setSavingFlatDetails(false);
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signingIn) return;
    const formData = new FormData(event.currentTarget);
    setSigningIn(true);
    setNotice("");
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error: signInError } = await client.auth.signInWithPassword({
        email: String(formData.get("email") ?? ""),
        password: String(formData.get("password") ?? ""),
      });
      if (signInError) {
        setNotice(signInError.message);
        return;
      }
      await onRefresh();
      setNotice(t("Signed in. Maintenance records are ready."));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("Sign in could not be completed."));
    } finally {
      setSigningIn(false);
    }
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingPayment || savingFlatDetails) return;
    if (previewOnly) {
      setNotice(t("Randomized preview data is temporary and cannot be saved or verified; Excel downloads are clearly marked as preview-only."));
      return;
    }
    if (receivedAmountPaise === null || receivedAmountPaise <= 0n) {
      setNotice(t("Enter a valid payment amount using up to two decimal places."));
      return;
    }
    setSavingPayment(true);
    setNotice("");
    try {
      if (!record?.flatId) {
        if (!flatDetailsDraft.residentName.trim() || flatDetailsDraft.residentName.trim().length > 120) {
          setNotice(t("Enter a resident name up to 120 characters before saving a payment for this flat."));
          return;
        }
        if (!await saveFlatDetails()) return;
      }
      const idempotencyKey = draft.idempotencyKey || crypto.randomUUID();
      const receivedTime = new Date().toTimeString().slice(0, 5);
      updateDraft({ idempotencyKey });
      await onSave({
        flatId: record?.flatId ?? null,
        flatNumber: flat,
        amountPaise: receivedAmountPaise.toString(),
        receivedDate,
        receivedTime,
        paymentMode,
        transactionReference: draft.transactionReference,
        remarks: draft.remarks,
        proof: draft.proof,
        idempotencyKey,
      });
      updateDraft({
        amount: "",
        receivedDate: "",
        transactionReference: "",
        remarks: "",
        proof: null,
        idempotencyKey: "",
      });
      if (proofInputRef.current) proofInputRef.current.value = "";
      setNotice(t("Payment saved and verified. Maintenance totals, balances, and receipts have been updated."));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The payment could not be saved."));
    } finally {
      setSavingPayment(false);
    }
  }

  async function verifyPayment(paymentId: string) {
    setNotice("");
    try {
      await onVerifyPayment(paymentId);
      setNotice(t("Payment verified. The maintenance totals and flat status have been refreshed."));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The payment could not be verified."));
    }
  }

  async function generateReceipt(paymentId: string) {
    setNotice("");
    try {
      await onGenerateReceipt(paymentId);
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The receipt could not be generated."));
    }
  }

  async function deletePendingPayment(paymentId: string) {
    if (!window.confirm(t("Delete this unverified payment submission? Verified receipts cannot be deleted."))) return;
    setDeletingPaymentId(paymentId);
    setNotice("");
    try {
      const result = await onDeletePendingPayment(paymentId);
      const warnings = [result.storageCleanupWarning, result.refreshWarning].filter(Boolean).join(" ");
      setNotice([t("Unverified payment deleted."), warnings].filter(Boolean).join(" "));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The unverified payment could not be deleted."));
    } finally {
      setDeletingPaymentId("");
    }
  }

  const periodLabel = billingMonth
    ? new Date(`${billingMonth}-01T00:00:00.000Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })
    : "—";
  return <div className={styles.dialogBackdrop} role="presentation" onMouseDown={onClose}>
    <section className={`${styles.dialog} ${styles.maintenanceDialog}`} role="dialog" aria-modal="true" aria-labelledby="flat-maintenance-title" onMouseDown={event => event.stopPropagation()}>
      <header className={styles.maintenanceDialogHeader}>
        <span className={styles.maintenanceDialogHeaderIcon}><Building2 size={26} /></span>
        <div>
          <h2 id="flat-maintenance-title">{t("Flat")} {flat} – {t("Maintenance Payment")}</h2>
          <p>{apartmentName || "MY ABODE THE SIRIUS"}</p>
        </div>
        <button className={styles.maintenanceDialogClose} onClick={onClose} aria-label={t("Close")}>×</button>
      </header>
      <div className={styles.maintenanceDialogBody}>
      {authRequired && <form className={styles.maintenanceDialogSignIn} onSubmit={signIn}>
        <p>{t("Admin sign in required to load and save maintenance records.")}</p>
        <label><span>{t("Email address")}</span><input name="email" type="email" autoComplete="username" required /></label>
        <label><span>{t("Password")}</span><input name="password" type="password" autoComplete="current-password" required /></label>
        {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
        <button type="submit" className={styles.primaryButton} disabled={signingIn}>{signingIn ? t("Signing in…") : t("Sign in")}</button>
      </form>}
      <div className={styles.maintenanceDialogInfoGrid}>
        <label className={styles.maintenanceDialogInfoCard}>
          <span className={styles.maintenanceInfoIcon}><Users size={22} /></span>
          <span className={styles.maintenanceInfoContent}>
            <small>{t("Resident Name")}</small>
            <input aria-label={t("Resident Name")} maxLength={120} value={flatDetailsDraft.residentName} onChange={event => updateFlatDetailsDraft({ residentName: event.target.value })} />
          </span>
        </label>
        <div className={styles.maintenanceDialogInfoCard}>
          <span className={styles.maintenanceInfoIcon}><CalendarDays size={22} /></span>
          <span className={styles.maintenanceInfoContent}><small>{t("Billing Month")}</small><strong>{periodLabel}</strong></span>
        </div>
      </div>
      <div className={styles.maintenanceDialogMetrics}>
        <label className={`${styles.maintenanceDialogMetric} ${styles.maintenanceMetricRate}`}>
          <Layers size={21} />
          <span><small>{t("Monthly Maintenance")}</small><input aria-label={t("Amount")} type="text" value={expectedPaise === null ? "" : moneyFromPaise(expectedPaise)} readOnly /></span>
        </label>
        <article className={`${styles.maintenanceDialogMetric} ${styles.maintenanceMetricReceived}`}>
          <CheckCircle2 size={21} /><span><small>{t("Amount Received")}</small><strong>{moneyFromPaise(displayedReceivedPaise)}</strong></span>
        </article>
        <article className={`${styles.maintenanceDialogMetric} ${styles.maintenanceMetricPending}`}>
          <Hourglass size={21} /><span><small>{t("Pending Amount")}</small><strong>{moneyFromPaise(displayedPendingPaise)}</strong></span>
        </article>
        <article className={`${styles.maintenanceDialogMetric} ${styles.maintenanceMetricDues}`}>
          <CalendarDays size={21} /><span><small>{t("Previous Dues")}</small><strong>{moneyFromPaise(record?.previousPendingPaise ?? 0n)}</strong></span>
        </article>
      </div>
      <form id="flat-maintenance-form" className={`${styles.formGrid} ${styles.dialogForm}`} onSubmit={submitPayment}>
        <label className={styles.field}>
          <span>{t("Amount Received")} *</span>
          <span className={styles.currencyInputGroup}>
            <span aria-hidden="true">₹</span>
            <input aria-label={t("Payment amount (₹)")} type="text" inputMode="decimal" value={amount} onChange={event => updateDraft({ amount: event.target.value })} onBlur={() => {
              const parsed = parseRupeesToPaise(amount);
              if (parsed !== null) updateDraft({ amount: paiseInputValue(parsed) });
            }} required disabled={loading || savingPayment} />
          </span>
        </label>
        <label className={styles.field}>
          <span>{t("Payment Date")} *</span>
          <span className={styles.maintenanceInputWithIcon}>
            <CalendarDays size={20} aria-hidden="true" />
            <input aria-label={t("Payment Date")} type="date" value={receivedDate} onChange={event => updateDraft({ receivedDate: event.target.value })} required disabled={loading || savingPayment} />
          </span>
        </label>
        <fieldset className={`${styles.paymentModeField} ${styles.fullField}`} disabled={loading || savingPayment}>
          <legend>{t("Payment Mode")} *</legend>
          <label><input type="radio" name={`payment-mode-${flat}`} value="digital_transfer" checked={paymentMode === "digital_transfer"} onChange={event => updateDraft({ paymentMode: event.target.value })} />{t("UPI / Bank Transfer")}</label>
          <label><input type="radio" name={`payment-mode-${flat}`} value="cash" checked={paymentMode === "cash"} onChange={event => updateDraft({ paymentMode: event.target.value })} />{t("Cash")}</label>
        </fieldset>
        <label className={`${styles.field} ${styles.fullField}`}>
          <span>{t("Transaction / Reference No. (optional)")}</span>
          <input value={draft.transactionReference} onChange={event => updateDraft({ transactionReference: event.target.value })} maxLength={120} disabled={loading || savingPayment} />
        </label>
        <label className={`${styles.field} ${styles.fullField}`}>
          <span>{t("Remarks (optional)")}</span>
          <textarea value={draft.remarks} onChange={event => updateDraft({ remarks: event.target.value })} maxLength={1000} rows={2} disabled={loading || savingPayment} />
        </label>
        <label className={`${styles.field} ${styles.fullField}`}>
          <span>{t("Payment proof (optional)")}</span>
          <input ref={proofInputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event => updateDraft({ proof: event.target.files?.[0] ?? null })} disabled={loading || savingPayment} />
        </label>
        <p className={`${styles.maintenanceBankNote} ${styles.fullField}`}><Building2 size={21} />{t("Maintenance payments are received directly in the society Bank Account.")}</p>
      </form>
      {showPaymentHistory && <details className={styles.maintenanceDialogActions} open>
          <summary>{t("Payment history")}</summary>
          <div className={styles.maintenancePaymentTableWrap}>
            <table className={styles.maintenancePaymentTable}>
              <thead><tr>
                {["Resident Name", "Date", "Time", "Payment amount (₹)", "Status", "Actions"].map(label => <th key={label}>{t(label)}</th>)}
              </tr></thead>
              <tbody>
                {record?.pendingPayments.map(payment => {
                  const receivedAt = receivedDateTimeLabels(payment.receivedAt);
                  return <tr key={payment.id}>
                    <td>{record.resident || "—"}</td>
                    <td>{receivedAt.date}</td>
                    <td>{receivedAt.time}</td>
                    <td>{moneyFromPaise(payment.amountPaise)}</td>
                    <td><span className={`${styles.maintenanceStatus} ${styles.maintenanceStatusPartial}`}>{t("Pending verification")}</span>
                      <button
                        type="button"
                        className={styles.paymentAction}
                        aria-label={t("Verify payment")}
                        title={t("Verify payment")}
                        disabled={loading}
                        onClick={() => verifyPayment(payment.id)}
                      >{t("Verify")}</button>
                    </td>
                    <td><button
                      type="button"
                      className={styles.maintenanceDeleteButton}
                      aria-label={t("Delete pending payment")}
                      title={t("Delete pending payment")}
                      disabled={previewOnly || loading || deletingPaymentId === payment.id}
                      onClick={() => void deletePendingPayment(payment.id)}
                    ><Trash2 size={15} aria-hidden="true" /></button></td>
                  </tr>;
                })}
                {record?.verifiedPayments.map(payment => {
                  const receivedAt = receivedDateTimeLabels(payment.receivedAt);
                  return <tr key={payment.id}>
                    <td>{record.resident || "—"}</td>
                    <td>{receivedAt.date}</td>
                    <td>{receivedAt.time}</td>
                    <td>{moneyFromPaise(payment.amountPaise)}</td>
                    <td><span className={`${styles.maintenanceStatus} ${styles.maintenanceStatusPaid}`}>{t("Received")}</span>
                      <button type="button" className={styles.paymentAction} onClick={() => generateReceipt(payment.id)}>{t("Generate Receipt")}</button>
                    </td>
                    <td>{t("Protected")}</td>
                  </tr>;
                })}
                {(!record || (record.pendingPayments.length === 0 && record.verifiedPayments.length === 0)) && (
                  <tr><td colSpan={6}>{t("No payments recorded for this month.")}</td></tr>
                )}
              </tbody>
            </table>
          </div>
      </details>}
      {notice && !authRequired && <p className={styles.inlineNotice} role="status">{notice}</p>}
      <div className={styles.dialogActions}>
        <button type="button" className={`${styles.secondaryButton} ${styles.cancelButton}`} onClick={onClose}>{t("Cancel")}</button>
        <button type="button" className={`${styles.secondaryButton} ${styles.saveNameButton}`} onClick={() => void saveFlatDetails()} disabled={previewOnly || loading || !record || savingFlatDetails || savingPayment}>
          {savingFlatDetails ? t("Saving…") : t("Save Name")}
        </button>
        <button form="flat-maintenance-form" className={styles.primaryButton} type="submit" disabled={
          previewOnly
          || loading
          || savingPayment
          || !record
          || (!record.flatId && (!flatDetailsDraft.residentName.trim() || flatDetailsDraft.residentName.trim().length > 120))
          || receivedAmountPaise === null
          || receivedAmountPaise <= 0n
          || !receivedDate
        }>
          {savingPayment ? t("Saving…") : t("Save Payment")}
        </button>
      </div>
      </div>
    </section>
  </div>;
}

function currentLocalDate() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function StaffModule({
  initialAction,
  payments,
}: {
  initialAction: string | null;
  payments: typeof staffPayments;
}) {
  const { t } = useLanguage();
  const [formOpen, setFormOpen] = useState(initialAction === "salary" || initialAction === "festival");
  const [paymentType, setPaymentType] = useState(initialAction === "festival" ? "Diwali Mamulu" : "Monthly salary");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentPeriod, setPaymentPeriod] = useState("");
  const [notice, setNotice] = useState("");
  const monthlySalary = payments.find(item => item.type === "October salary")?.amount ?? null;
  const festivalPaid = payments.filter(item => item.type.includes("Mamulu") && item.status === "Paid").reduce((sum, item) => sum + item.amount, 0);

  function submitStaffPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(t("Preview only: no staff payment was recorded or added to an expenditure ledger."));
  }

  return (
    <>
      <PageHeading
        eyebrow="STAFF PAYMENTS"
        title="Watchman Payment Register"
        description="Record and review staff payments"
        action={<button className={styles.primaryButton} onClick={() => setFormOpen(value => !value)}><Plus size={16} />{t("Record staff payment")}</button>}
      />
      {payments.length > 0 && monthlySalary !== null && <SampleMetrics items={[
        { label: "Monthly salary", value: inr(monthlySalary), note: "Saved record" },
        { label: "Annual salary commitment", value: inr(monthlySalary * 12), note: "Commitment · not expenditure" },
        { label: "Festival Mamulu paid", value: inr(festivalPaid), note: "Saved total" },
      ]} />}
      {formOpen && (
        <section className={styles.card}>
          <div className={styles.cardHeading}><div><p className={styles.eyebrow}>{t("STAFF PAYMENT ENTRY")}</p><h2>{t("Record staff payment")}</h2></div></div>
          <form className={styles.formGrid} onSubmit={submitStaffPayment}>
            <label className={styles.field}><span>{t("Staff member")}</span><input name="staffName" placeholder={t("Enter staff member")} required /></label>
            <label className={styles.field}><span>{t("Payment type")}</span><select value={paymentType} onChange={event => {
              const nextType = event.target.value;
              setPaymentType(nextType);
              const matchingPayment = payments.find(item => item.type === nextType);
              setPaymentAmount(matchingPayment ? String(matchingPayment.amount) : "");
              setPaymentPeriod("");
            }}>
              {["Monthly salary", "Dasara Mamulu", "Diwali Mamulu", "Sankranti Mamulu", "Ugadi Mamulu", "Festival bonus", "Advance salary", "Overtime", "Other allowance"].map(type => <option key={type}>{t(type)}</option>)}
            </select></label>
            <label className={styles.field}><span>{t(paymentType.includes("Mamulu") || paymentType.includes("bonus") ? "Applicable festival" : "Salary month")}</span><input type={paymentType.includes("Mamulu") || paymentType.includes("bonus") ? "text" : "month"} value={paymentPeriod} onChange={event => setPaymentPeriod(event.target.value)} required /></label>
            <label className={styles.field}><span>{t("Amount (₹)")}</span><input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} required /></label>
            <label className={styles.field}><span>{t("Payment date")}</span><input type="date" required /></label>
            <label className={styles.field}><span>{t("Payment mode")}</span><select defaultValue="bank"><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label>
            <label className={styles.field}><span>{t("Recipient acknowledgement")}</span><select defaultValue="pending"><option value="pending">{t("Pending acknowledgement")}</option><option value="received">{t("Acknowledged")}</option></select></label>
            <label className={styles.field}><span>{t("Attach proof / acknowledgement")}</span><input type="file" accept="image/*,application/pdf" capture="environment" /></label>
            <div className={styles.formFooter}>
              <p>{t("Commitments are planned costs; only verified payments count as actual expenditure.")}</p>
              <button className={styles.primaryButton} type="submit"><Check size={16} />{t("Submit for approval")}</button>
            </div>
          </form>
          {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
        </section>
      )}
      <section className={styles.card}>
        <div className={styles.cardHeading}><div><p className={styles.eyebrow}>{t("STAFF PAYMENT REGISTER")}</p><h2>{t("Salary and festival history")}</h2></div></div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr>{["Payment type", "Amount", "Payment date", "Status", "Acknowledgement", "Approval"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
            <tbody>{payments.map(row => <tr key={row.type}>
              <td><strong>{t(row.type)}</strong></td><td>{inr(row.amount)}</td><td>{row.date}</td>
              <td><span className={`${styles.status} ${row.status === "Paid" ? styles.statusPaid : styles.statusPending}`}>{t(row.status)}</span></td>
              <td>{t(row.acknowledged ? "Acknowledged" : "Pending acknowledgement")}</td><td>{t(row.status === "Paid" ? "Approved" : "Awaiting review")}</td>
            </tr>)}
            {payments.length === 0 && <tr><td colSpan={6}>{t("No staff payment records have been saved.")}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className={styles.mobileRecords}>{payments.map(row => <article className={styles.recordCard} key={row.type}>
          <div className={styles.recordHeading}><strong>{t(row.type)}</strong><span className={`${styles.status} ${row.status === "Paid" ? styles.statusPaid : styles.statusPending}`}>{t(row.status)}</span></div>
          <div className={styles.recordGrid}><DataPoint label="Amount" value={inr(row.amount)} /><DataPoint label="Payment date" value={row.date} /><DataPoint label="Acknowledgement" value={t(row.acknowledged ? "Acknowledged" : "Pending acknowledgement")} /></div>
        </article>)}{payments.length === 0 && <p className={styles.emptyState}>{t("No staff payment records have been saved.")}</p>}</div>
        <p className={styles.footnote}>{t("The expenditure register would receive each verified payment automatically; commitments are not posted as paid expenses.")}</p>
      </section>
    </>
  );
}

function AmcModule({ initialAction, items }: { initialAction: string | null; items: typeof amcItems }) {
  const { t } = useLanguage();
  const [formOpen, setFormOpen] = useState(initialAction === "amc");
  const [notice, setNotice] = useState("");
  const [selectedContract, setSelectedContract] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");

  function submitAmcPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(t("Preview only: no AMC payment or contract history was saved."));
  }

  return (
    <>
      <PageHeading
        eyebrow="ASSETS & SERVICE CONTRACTS"
        title="AMC & Service Tracker"
        description="Track service contracts and maintenance schedules"
        action={<button className={styles.primaryButton} onClick={() => setFormOpen(value => !value)}><Plus size={16} />{t("Add AMC Payment")}</button>}
      />
      <div className={styles.noticeCard}><Bell size={17} /><div><strong>{t("Renewal reminder settings")}</strong><p>{t("No renewal schedules have been configured.")}</p></div></div>
      {formOpen && <section className={styles.card}>
        <div className={styles.cardHeading}><div><p className={styles.eyebrow}>{t("CONTRACT PAYMENT")}</p><h2>{t("Record AMC payment")}</h2></div></div>
        <form className={styles.formGrid} onSubmit={submitAmcPayment}>
          <label className={styles.field}><span>{t("Link contract")}</span>{items.length
            ? <select value={selectedContract} onChange={event => setSelectedContract(event.target.value)} required><option value="">{t("Select a contract")}</option>{items.map(item => <option key={item.name} value={item.name}>{t(item.name)}</option>)}</select>
            : <input name="contractName" placeholder={t("Enter contract name")} required />}</label>
          <label className={styles.field}><span>{t("Amount paid (₹)")}</span><input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} required /></label>
          <label className={styles.field}><span>{t("Payment date")}</span><input type="date" required /></label>
          <label className={styles.field}><span>{t("Payment mode")}</span><select defaultValue="bank"><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option></select></label>
          <label className={styles.field}><span>{t("Invoice / payment proof")}</span><input type="file" accept="image/*,application/pdf" capture="environment" /></label>
          <div className={styles.formFooter}><p>{t("Contract commitments and actual payments are tracked separately.")}</p><button className={styles.primaryButton} type="submit"><Wallet size={16} />{t("Submit AMC payment")}</button></div>
        </form>
        {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
      </section>}
      <div className={styles.assetGrid}>{items.map(item => <article className={styles.assetCard} key={item.name}>
        <div className={styles.assetTop}><span className={styles.assetIcon}><FileCheck2 size={19} /></span><span className={`${styles.status} ${item.status === "Upcoming" ? styles.statusUpcoming : styles.statusPaid}`}>{t(item.status)}</span></div>
        <h2>{t(item.name)}</h2><p>{t(item.frequency)}</p>
        <div className={styles.assetAmount}>{inr(item.amount)}<small>{t("Illustrative contract amount")}</small></div>
        <div className={styles.assetDetails}><DataPoint label="Next due" value={t(item.nextDue)} /><DataPoint label="Service provider" value={t("Not configured")} /><DataPoint label="Contact" value={t("Not configured")} /></div>
        <button className={styles.textButton} onClick={() => setNotice(t("Preview only: no contract attachment is available."))}>{t("View contract / service history")}<ArrowRight size={14} /></button>
      </article>)}{items.length === 0 && <p className={styles.emptyState}>{t("No service contracts have been saved.")}</p>}</div>
      {notice && !formOpen && <p className={styles.inlineNotice} role="status">{notice}</p>}
      <p className={styles.footnote}>{t("No provider, contract, invoice, or renewal reminder is configured.")}</p>
    </>
  );
}

function ExpenseModule({
  onCancel,
  amcItems: contracts,
  expenseItems: initialRows,
  previewOnly,
}: {
  onCancel: () => void;
  amcItems: typeof amcItems;
  expenseItems: typeof expenseItems;
  previewOnly: boolean;
}) {
  const { t } = useLanguage();
  const [rows, setRows] = useState(initialRows);
  const [expensesLoading, setExpensesLoading] = useState(!previewOnly);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseItem | null>(null);
  const [deletingExpense, setDeletingExpense] = useState(false);
  const [category, setCategory] = useState("Water Tanker");
  const [billAvailable, setBillAvailable] = useState("yes");
  const [files, setFiles] = useState<File[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [publicVisible, setPublicVisible] = useState(false);
  const [expenseDate, setExpenseDate] = useState("");
  const [billDate, setBillDate] = useState("");
  const [salaryMonth, setSalaryMonth] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [tankerCount, setTankerCount] = useState("1");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [authRequired, setAuthRequired] = useState(false);
  const categoryNeedsStaff = category === "Staff Salary" || category === "Festival Mamulu";
  const categoryNeedsContract = category === "AMC Payment";
  const amountPaise = parseRupeesToPaise(expenseAmount);
  const tankerCountValue = Number(tankerCount);
  const tankerRate = amountPaise !== null && Number.isSafeInteger(tankerCountValue) && tankerCountValue > 0
    ? moneyFromPaise(amountPaise / BigInt(tankerCountValue)).replace(/\.00$/, "")
    : "—";

  const refreshExpenses = useCallback(async () => {
    if (previewOnly) return null;
    setExpensesLoading(true);
    try {
      setRows((await getExpenses()).map(expenseItemFromApi));
      setAuthRequired(false);
      return null;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : t("Saved expenses could not be loaded.");
      if (caught instanceof ExpenseRequestError && caught.status === 401) setAuthRequired(true);
      return message;
    } finally {
      setExpensesLoading(false);
    }
  }, [previewOnly, t]);

  useEffect(() => {
    if (previewOnly) return;
    let active = true;
    void getExpenses().then(expenses => {
      if (!active) return;
      setRows(expenses.map(expenseItemFromApi));
      setAuthRequired(false);
    }).catch(caught => {
      if (!active) return;
      if (caught instanceof ExpenseRequestError && caught.status === 401) setAuthRequired(true);
      setNotice(caught instanceof Error ? caught.message : t("Saved expenses could not be loaded."));
    }).finally(() => {
      if (active) setExpensesLoading(false);
    });
    return () => { active = false; };
  }, [previewOnly, t]);

  async function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (previewOnly) {
      setNotice(t("Preview only: expense was not saved, uploaded, or submitted for approval."));
      return;
    }
    if (amountPaise === null || amountPaise <= 0n) {
      setNotice(t("Enter a valid expense amount using up to two decimal places."));
      return;
    }

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const approvalStatus = submitter instanceof HTMLButtonElement && submitter.value === "draft" ? "draft" : "review";
    const requestKey = idempotencyKey || crypto.randomUUID();
    form.set("category", category);
    form.set("amountPaise", amountPaise.toString());
    form.set("billAvailable", billAvailable);
    form.set("approvalStatus", approvalStatus);
    form.set("publicVisibilityRequested", String(publicVisible));
    form.set("recipientAcknowledged", String(acknowledged));
    form.set("idempotencyKey", requestKey);
    form.delete("attachments");
    files.forEach(file => form.append("attachments", file));
    setIdempotencyKey(requestKey);
    setSaving(true);
    setNotice("");
    try {
      await saveExpense(form);
      formElement.reset();
      setCategory("Water Tanker");
      setBillAvailable("yes");
      setFiles([]);
      setAcknowledged(false);
      setPublicVisible(false);
      setExpenseDate("");
      setBillDate("");
      setSalaryMonth("");
      setExpenseAmount("");
      setTankerCount("1");
      setIdempotencyKey("");
      const refreshError = await refreshExpenses();
      setNotice([
        t(approvalStatus === "draft" ? "Expense draft saved." : "Expense saved and submitted for committee review."),
        refreshError,
      ].filter(Boolean).join(" "));
    } catch (caught) {
      if (caught instanceof ExpenseRequestError && caught.status === 401) setAuthRequired(true);
      setNotice(caught instanceof Error ? caught.message : t("The expense could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error } = await client.auth.signInWithPassword({
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? ""),
      });
      if (error) {
        setNotice(error.message);
        return;
      }
      setAuthRequired(false);
      const refreshError = await refreshExpenses();
      setNotice([t("Signed in. Submit the expense again to save it."), refreshError].filter(Boolean).join(" "));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("Sign in could not be completed."));
    }
  }

  async function confirmExpenseDeletion() {
    if (!deleteTarget || deletingExpense) return;
    setDeletingExpense(true);
    setNotice("");
    try {
      const result = await deleteExpense(deleteTarget.id);
      setDeleteTarget(null);
      const refreshError = await refreshExpenses();
      setNotice([
        t("Expense deleted."),
        result.storageCleanupWarning ? t(result.storageCleanupWarning) : "",
        refreshError,
      ].filter(Boolean).join(" "));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The expense could not be deleted."));
    } finally {
      setDeletingExpense(false);
    }
  }

  return (
    <>
      <div className={styles.expenseBreadcrumb}><button type="button" onClick={onCancel}>{t("Expenses & Bills")}</button><ChevronRight size={14} /><strong>{t("Add New Expense")}</strong></div>
      <div className={styles.expensePageHeading}>
        <span className={styles.expensePageIcon}><Wallet size={24} /></span>
        <div><h1>{t("Add New Expense (with Bill)")}</h1><p>{t("Record any apartment expense and upload the bill for transparency.")}</p></div>
      </div>
      {authRequired && <section className={styles.maintenanceNotice}>
        <h2>{t("Admin sign in required")}</h2>
        <p>{t("Sign in with an authorized apartment account to save expenses.")}</p>
        <form className={styles.maintenanceSignIn} onSubmit={signIn}>
          <label className={styles.field}><span>{t("Email address")}</span><input name="email" type="email" autoComplete="username" required /></label>
          <label className={styles.field}><span>{t("Password")}</span><input name="password" type="password" autoComplete="current-password" required /></label>
          <button className={styles.primaryButton} type="submit">{t("Sign in")}</button>
        </form>
      </section>}
      <form className={styles.expenseForm} onSubmit={submitExpense}>
        <section className={styles.expenseStep}>
          <ExpenseStepHeading number={1} title="Expense Details" />
          <div className={styles.expenseTwoColumns}>
            <label className={styles.field}><span>{t("Expense category")} <b className={styles.required}>*</b></span><select value={category} onChange={event => setCategory(event.target.value)}>
              {["Water Tanker", "Electricity", "Staff Salary", "Festival Mamulu", "AMC Payment", "Repairs", "Other"].map(option => <option value={option} key={option}>{t(option)}</option>)}
            </select></label>
            <label className={styles.field}><span>{t("Expense date")} <b className={styles.required}>*</b></span><input name="expenseDate" type="date" value={expenseDate} onChange={event => setExpenseDate(event.target.value)} required /></label>
            <label className={styles.field}><span>{t("Expense amount (₹)")} <b className={styles.required}>*</b></span><input type="number" min="0.01" step="0.01" value={expenseAmount} onChange={event => setExpenseAmount(event.target.value)} placeholder="0.00" required /></label>
          </div>
        </section>

        <section className={styles.expenseStep}>
          <ExpenseStepHeading number={2} title="Vendor / Payment Details" />
          <div className={styles.expenseTwoColumns}>
            <label className={styles.field}><span>{t("Paid to / Vendor")} <b className={styles.required}>*</b></span><input name="recipient" aria-label={category === "Water Tanker" ? t("Tanker supplier") : t("Paid to / Vendor")} placeholder={t("Enter vendor or recipient")} required /></label>
            <label className={styles.field}><span>{t("Payment mode")} <b className={styles.required}>*</b></span><select name="paymentMode" defaultValue="upi"><option value="upi">UPI</option><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="other">Other</option></select></label>
            <label className={styles.field}><span>{t("Cash or bank account")} <b className={styles.required}>*</b></span><select name="accountReference" defaultValue="bank"><option value="bank">{t("Bank account")}</option><option value="cash">{t("Cash account")}</option></select></label>
            <label className={styles.field}><span>{t("Transaction / Reference No.")}</span><input name="transactionReference" placeholder={t("Optional reference")} /></label>
          </div>
        </section>

        {(category === "Water Tanker" || categoryNeedsStaff || category === "Festival Mamulu" || categoryNeedsContract) && (
          <section className={`${styles.expenseStep} ${styles.expenseStepWide} ${category === "Water Tanker" ? styles.expenseStepWater : ""}`}>
            <ExpenseStepHeading number={3} title="Category-Specific Details" subtitle={category === "Water Tanker" ? "Water Tanker" : category} />
            {category === "Water Tanker" && <div className={styles.expenseThreeColumns}>
              <label className={styles.field}><span>{t("Quantity (litres)")} <b className={styles.required}>*</b></span><input name="tankerQuantity" type="number" min="1" step="1" placeholder={t("Litres")} required /></label>
              <label className={styles.field}><span>{t("Number of tankers")} <b className={styles.required}>*</b></span><input name="tankerCount" type="number" min="1" step="1" value={tankerCount} onChange={event => setTankerCount(event.target.value)} required /></label>
              <label className={styles.field}><span>{t("Rate per tanker (₹)")}</span><input value={tankerRate} readOnly /></label>
            </div>}
            {categoryNeedsStaff && <div className={styles.expenseTwoColumns}>
              <label className={styles.field}><span>{t("Staff member / recipient")} <b className={styles.required}>*</b></span><input name="staffName" placeholder={t("Enter staff member")} required /></label>
              <label className={styles.field}><span>{t(category === "Festival Mamulu" ? "Applicable festival" : "Salary month")} <b className={styles.required}>*</b></span>
                {category === "Festival Mamulu"
                  ? <select name="festivalName" defaultValue="Diwali"><option value="Dasara">Dasara</option><option value="Diwali">Diwali</option><option value="Sankranti">Sankranti</option><option value="Ugadi">Ugadi</option><option value="Other">{t("Other")}</option></select>
                  : <input name="salaryMonth" type="month" value={salaryMonth} onChange={event => setSalaryMonth(event.target.value)} required />}
              </label>
            </div>}
            {categoryNeedsContract && <div className={styles.expenseTwoColumns}><label className={styles.field}><span>{t("Link AMC contract")} <b className={styles.required}>*</b></span>{contracts.length
              ? <select name="contractName" defaultValue="" required><option value="">{t("Select a contract")}</option>{contracts.map(item => <option value={item.name} key={item.name}>{t(item.name)}</option>)}</select>
              : <input name="contractName" placeholder={t("Enter contract name")} required />}</label></div>}
          </section>
        )}

        <section className={`${styles.expenseStep} ${styles.expenseStepWide}`}>
          <ExpenseStepHeading number={4} title="Description" />
          <label className={styles.field}><span>{t("Expense description")} <b className={styles.required}>*</b></span><textarea name="description" rows={2} placeholder={t("Describe the expense")} required /></label>
        </section>

        <section className={`${styles.expenseStep} ${styles.expenseStepWide}`}>
          <ExpenseStepHeading number={5} title="Bill / Document" />
          <fieldset className={styles.expenseBillChoice}><legend>{t("Is a bill available?")} <b className={styles.required}>*</b></legend>
            <label><input type="radio" name="bill-availability" value="yes" checked={billAvailable === "yes"} onChange={() => setBillAvailable("yes")} />{t("Yes")} ({t("Upload Bill")})</label>
            <label><input type="radio" name="bill-availability" value="no" checked={billAvailable === "no"} onChange={() => setBillAvailable("no")} />{t("No")} ({t("Use Payment Voucher")})</label>
          </fieldset>
          {billAvailable === "yes" ? (
            <div className={styles.expenseDocumentGrid}>
              <label className={styles.field}><span>{t("Bill / Invoice number")}</span><input name="billNumber" placeholder={t("Optional bill number")} /></label>
              <label className={styles.field}><span>{t("Bill date")}</span><input name="billDate" type="date" value={billDate} onChange={event => setBillDate(event.target.value)} /></label>
              <label className={styles.uploadDropzone} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); setFiles(Array.from(event.dataTransfer.files)); }}><Upload size={24} /><strong>{t("Upload Bill / Invoice")}</strong><small>{t("Drag & drop or click to select")}</small><small>{t("JPG, PNG or PDF · Max 10 MB")}</small><input name="attachments" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" multiple required onChange={event => setFiles(Array.from(event.target.files ?? []))} /></label>
              <div className={styles.attachmentPreview}>
                {files.length ? files.map((file, index) => <div className={styles.attachmentItem} key={`${file.name}-${index}`}><FileText size={18} /><span><b>{file.name}</b><small>{(file.size / (1024 * 1024)).toFixed(1)} MB · {t("Attached locally")}</small></span><button type="button" aria-label={`${t("Remove attachment")} ${file.name}`} onClick={() => setFiles(current => current.filter((_, fileIndex) => fileIndex !== index))}><Trash2 size={15} /></button></div>)
                  : <p>{t("No file is uploaded or saved in this design preview.")}</p>}
              </div>
            </div>
          ) : (
            <div className={styles.voucherDetails}>
              <label className={styles.field}><span>{t("Reason no formal bill is available")} <b className={styles.required}>*</b></span><textarea name="noBillReason" rows={2} placeholder={t("Required for an internal payment voucher")} required /></label>
              <label className={`${styles.field} ${styles.checkField}`}><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} required /><span>{t("Recipient acknowledgement received")}</span></label>
              <div className={styles.voucherNotice}><FileText size={17} /><p>{t("An internal payment voucher is not an invoice. Approval and recipient acknowledgement are required; no fake bill will be created.")}</p></div>
            </div>
          )}
          <label className={`${styles.field} ${styles.paymentProofField}`}><span>{t("Payment proof")}</span><input name="paymentProof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" /><small>{t("Optional proof · private upload")}</small></label>
        </section>

        <section className={`${styles.expenseStep} ${styles.expenseStepWide}`}>
          <ExpenseStepHeading number={6} title="Approval & Visibility" />
          <div className={styles.expenseApprovalOptions}>
            <label className={styles.checkField}><input type="checkbox" defaultChecked /><span>{t("Submit for committee approval")}</span></label>
            <label className={styles.checkField}><input type="checkbox" checked={publicVisible} onChange={event => setPublicVisible(event.target.checked)} /><span>{t("Request public visibility after approval")}</span></label>
          </div>
          <div className={styles.publicVisibilityNote}><Info size={15} /><span>{t("After approval, this expense and bill can be published on the public page without personal details.")}</span></div>
        </section>

        <div className={styles.expenseFormFooter}>
          <button type="button" className={styles.expenseCancelButton} onClick={onCancel}><ArrowLeft size={15} />{t("Cancel")}</button>
          <div><button type="submit" name="saveAction" value="draft" className={styles.expenseDraftButton} disabled={saving}>{saving ? t("Saving…") : t("Save as Draft")}</button><button type="submit" name="saveAction" value="review" className={styles.expenseSubmitButton} disabled={saving}><CheckCircle2 size={16} />{saving ? t("Saving…") : t("Submit for Approval")}</button></div>
        </div>
        {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
      </form>
      {expensesLoading && <p className={styles.inlineNotice} role="status">{t("Loading saved expenses…")}</p>}
      <ExpenseRows title="Recent expenses" showViewAction={false} items={rows} onDelete={item => setDeleteTarget(item)} />
      {deleteTarget && <div className={styles.dialogBackdrop}>
        <section
          className={styles.dialog}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="expense-delete-title"
          aria-describedby="expense-delete-description"
        >
          <h2 id="expense-delete-title">{t("Delete expense?")}</h2>
          <p id="expense-delete-description">{t("Delete {category} for {date}? This cannot be undone.", {
            category: t(deleteTarget.category),
            date: deleteTarget.date,
          })}</p>
          <div className={styles.dialogActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={deletingExpense}
              onClick={() => setDeleteTarget(null)}
            >{t("Cancel")}</button>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={deletingExpense}
              onClick={() => void confirmExpenseDeletion()}
            >{deletingExpense ? t("Deleting…") : t("Delete expense")}</button>
          </div>
        </section>
      </div>}
    </>
  );
}

function ExpenseStepHeading({ number, title, subtitle }: { number: number; title: string; subtitle?: string }) {
  const { t } = useLanguage();
  return <h2 className={styles.expenseStepHeading}><span>{number}</span><b>{t(title)}</b>{subtitle && <small>{t(subtitle)}</small>}</h2>;
}

function PublicExpenseModule({ expenseItems: rows }: { expenseItems: typeof expenseItems }) {
  const { t } = useLanguage();
  const [preview, setPreview] = useState("");
  return <>
    <PageHeading
      eyebrow="PUBLIC PAGE"
      title="Public Expenditure Register"
      description="Approved, sanitized expense records are shown here."
    />
    <div className={styles.publicNotice}><ShieldCheck size={19} /><p>{t("Original invoices, signatures, bank details, private payment proofs, and resident-level dues remain private.")}</p></div>
    <ExpenseRows title="Published expenses" showViewAction onView={setPreview} items={rows} />
    <div className={styles.featureBar}><span><FileCheck2 size={17} />{t("Public records are displayed after approval.")}</span><span className={styles.statusPending}>{t("No published expenses")}</span></div>
    {preview && <PreviewDialog title={preview} onClose={() => setPreview("")} />}
  </>;
}

function ExpenseRows({
  title,
  showViewAction,
  onView,
  onDelete,
  items,
}: {
  title: string;
  showViewAction: boolean;
  onView?: (title: string) => void;
  onDelete?: (item: ExpenseItem) => void;
  items: typeof expenseItems;
}) {
  const { t } = useLanguage();
  return <section className={styles.card}>
    <div className={styles.cardHeading}><div><p className={styles.eyebrow}>{t("EXPENSE REGISTER")}</p><h2>{t(title)}</h2></div></div>
    <div className={styles.expenseList}>{items.map(item => <article className={styles.expenseRow} key={item.id || `${item.category}-${item.date}`}>
      <span className={styles.expenseIcon}><ReceiptText size={17} /></span>
      <div className={styles.expenseInfo}><strong>{t(item.category)}</strong><span>{t(item.description)} · {item.date}</span></div>
      <div className={styles.expenseDocument}><small>{t(item.document)}</small><strong>{moneyFromPaise(item.amountPaise)}</strong></div>
      {showViewAction && <button className={styles.secondaryButton} onClick={() => onView?.(item.category)}>{t("View document")}<ArrowRight size={14} /></button>}
      {onDelete && item.canDelete && <button
        type="button"
        className={styles.maintenanceDeleteButton}
        aria-label={t("Delete expense {category}", { category: t(item.category) })}
        title={t("Delete expense")}
        onClick={() => onDelete(item)}
      ><Trash2 size={15} aria-hidden="true" /></button>}
    </article>)}
      {items.length === 0 && <p className={styles.emptyState}>{t("No expense records have been saved.")}</p>}
    </div>
  </section>;
}

function DocumentModule({ expenseItems: items }: { expenseItems: typeof expenseItems }) {
  const { t } = useLanguage();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All categories");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [notice, setNotice] = useState("");
  const categoryTerms: Record<string, string[]> = {
    Water: ["water"],
    Salary: ["salary"],
    AMC: ["amc"],
    Festival: ["festival", "mamulu"],
    Electricity: ["electricity"],
  };
  const filteredRows = items.filter(item =>
    (category === "All categories" || (categoryTerms[category] ?? [category.toLowerCase()]).some(term => item.category.toLowerCase().includes(term)))
    && `${item.category} ${item.description}`.toLowerCase().includes(search.toLowerCase())
    && (!dateFrom || item.dateIso >= dateFrom)
    && (!dateTo || item.dateIso <= dateTo),
  );

  return <>
    <PageHeading eyebrow="BILL & DOCUMENT REGISTER" title="Document Register" description="Browse saved expense documents" />
    <div className={styles.alertStrip}><FileText size={18} /><div><strong>{t("Missing document alerts")}</strong><span>{t("Saved invoices and vouchers appear here.")}</span></div></div>
    <section className={styles.card}>
      <div className={styles.filterBar}>
        <label className={styles.field}><span>{t("Search documents")}</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder={t("Search category or description")} /></label>
        <label className={styles.field}><span>{t("Category")}</span><select value={category} onChange={event => setCategory(event.target.value)}>{["All categories", "Water", "Salary", "AMC", "Festival", "Electricity"].map(item => <option key={item}>{t(item)}</option>)}</select></label>
        <label className={styles.field}><span>{t("Date from")}</span><input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} /></label>
        <label className={styles.field}><span>{t("Date to")}</span><input type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} /></label>
      </div>
      <div className={styles.expenseList}>{filteredRows.map(item => <article className={styles.expenseRow} key={`${item.category}-${item.date}`}>
        <span className={styles.expenseIcon}><FileText size={17} /></span>
        <div className={styles.expenseInfo}><strong>{t(item.category)}</strong><span>{item.date} · {t(item.document)}</span></div>
        <div className={styles.expenseDocument}><small>{t("Attachment")}</small><strong>{t(item.document)}</strong></div>
        <button className={styles.secondaryButton} onClick={() => setNotice(t("Preview only: no stored document is available."))}>{t("Preview / download")}<Upload size={14} /></button>
      </article>)}
      {filteredRows.length === 0 && <p className={styles.emptyState}>{t("No documents match these filters.")}</p>}</div>
      {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
    </section>
  </>;
}

function DataPoint({ label, value }: { label: string; value: string }) {
  const { t } = useLanguage();
  return <div className={styles.dataPoint}><span>{t(label)}</span><strong>{value}</strong></div>;
}


function PreviewDialog({ title, onClose }: { title: string; onClose: () => void }) {
  const { t } = useLanguage();
  return <div className={styles.dialogBackdrop} role="presentation" onMouseDown={onClose}>
    <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="sample-document-title" onMouseDown={event => event.stopPropagation()}>
      <button className={styles.dialogClose} onClick={onClose} aria-label={t("Close")}>×</button>
      <span className={styles.expenseIcon}><FileCheck2 size={20} /></span>
      <h2 id="sample-document-title">{t(title)} · {t("sample document")}</h2>
      <p>{t("This is an illustrative preview only. No real bill, voucher, or public document is stored.")}</p>
      <button className={styles.primaryButton} onClick={onClose}>{t("Close")}</button>
    </section>
  </div>;
}

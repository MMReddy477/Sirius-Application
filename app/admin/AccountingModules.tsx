"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, Banknote, Bell, Building2, CalendarDays, ChartNoAxesCombined, ChartPie, Check, CheckCircle2,
  CircleX, Clock3, Coins, ChevronRight, CreditCard, Droplet, FileCheck2, FileText, Gift, Hammer, HandCoins,
  Hourglass, Info, Layers, Landmark, MessageSquare, Minus, MoreHorizontal, Plus, Pencil, ReceiptText, Search, ShieldCheck,
  Smartphone, Sparkles, Target, Trash2, Truck, Upload, Users, Wallet, WalletCards, Wrench, X, Zap, type LucideIcon,
} from "lucide-react";
import { useLanguage } from "@/src/lib/language";
import { apartmentFlats, getFlatSeriesDetails } from "@/src/lib/apartment/flat-layout";
import { calculateMaintenanceTotals } from "@/src/lib/finance/maintenance";
import {
  deleteExpense,
  ExpenseRequestError,
  getExpenses,
  saveExpense,
  updateExpense,
  type ExpenseApiRecord,
} from "@/src/lib/finance/expense-client";
import type {
  FlatDetailsInput,
  MaintenanceFlatRecord,
  MaintenanceRemovalResult,
  PaymentInput,
} from "@/src/lib/finance/maintenance-client";
import { createAuthenticatedSupabaseBrowserClient } from "@/src/lib/supabase/browser";
import { CorpusFundIcon } from "@/components/icons/CorpusFundIcon";
import styles from "./accounting-modules.module.css";
import ValidatedForm from "./ValidatedForm";
import { parseMoney, calculateTankerTotal } from "@/src/lib/forms/validation";
import { signInErrorMessage } from "@/src/lib/forms/auth-errors";

export type AccountingModuleKey = "maintenance" | "staff" | "assets" | "expenditure" | "water" | "public" | "documents" | "corpus";
export type MaintenanceRecord = MaintenanceFlatRecord;

type StaffPaymentRecord = { type: string; amount: number; status: string; date: string; acknowledged: boolean };
type AmcItem = { name: string; nextDue: string; amount: number; status: string; frequency: string };
type CorpusFundCollection = {
  id: string;
  flatNumber: string;
  receivedDate: string;
  amountPaise: string;
  paymentMode: string;
  remarks: string | null;
};
type CorpusFundExpense = {
  id: string;
  expenseDate: string;
  category: "maintenance" | "lift_amc" | "security" | "others";
  description: string;
  amountPaise: string;
  paymentMode: string;
};
type CorpusFundFlat = {
  flatId: string | null;
  flatNumber: string;
  floorNumber: number;
  areaSqFt: number | null;
  contributionPaise: string | null;
  collection: { amountPaise: string } | null;
};
type CorpusFundResponse = {
  month: string;
  ratePaisePerSqFt: string;
  flats: CorpusFundFlat[];
  collections: CorpusFundCollection[];
  expenses: CorpusFundExpense[];
};
type CorpusDeleteTarget = { id: string; kind: "collection" | "expense"; description: string };
const corpusExpenseCategories = [
  { value: "maintenance", label: "Maintenance", Icon: Wrench },
  { value: "lift_amc", label: "Lift / AMC", Icon: Building2 },
  { value: "security", label: "Security", Icon: ShieldCheck },
  { value: "others", label: "Others", Icon: MoreHorizontal },
] as const;
type ExpenseItem = {
  id: string;
  categoryCode: string;
  category: string;
  date: string;
  dateIso: string;
  description: string;
  amountPaise: bigint;
  document: string;
  canEdit: boolean;
  canDelete: boolean;
};

const staffPayments: StaffPaymentRecord[] = [];
const amcItems: AmcItem[] = [];
const expenseItems: ExpenseItem[] = [];
const expenseCategoryChoices: { value: string; label: string; icon: LucideIcon; tone: string }[] = [
  { value: "Water Tanker", label: "Water Tanker", icon: Truck, tone: "Water" },
  { value: "Staff Salary", label: "Salary (Watchman / Staff)", icon: Users, tone: "Staff" },
  { value: "Electricity", label: "Electricity", icon: Zap, tone: "Electricity" },
  { value: "AMC Payment", label: "AMC / Service", icon: Wrench, tone: "Amc" },
  { value: "Repairs", label: "Repair & Maintenance", icon: Hammer, tone: "Repairs" },
  { value: "Other", label: "Other Expense", icon: MoreHorizontal, tone: "Other" },
];
const expensePaymentChoices: { value: string; label: string; icon: LucideIcon }[] = [
  { value: "upi", label: "UPI", icon: Smartphone },
  { value: "bank_transfer", label: "Bank transfer", icon: Landmark },
  { value: "cash", label: "Cash", icon: Banknote },
];
const maintenanceMonthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function inr(amount: number) {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export function parseRupeesToPaise(value: string): bigint | null {
  return parseMoney(value);
}

function moneyFromPaise(amount: bigint) {
  const isNegative = amount < 0n;
  const absoluteAmount = isNegative ? -amount : amount;
  const rupees = absoluteAmount / 100n;
  const paise = absoluteAmount % 100n;
  const formatted = `₹${rupees.toLocaleString("en-IN")}${paise === 0n ? "" : `.${paise.toString().padStart(2, "0")}`}`;
  return isNegative ? `-${formatted}` : formatted;
}

function moneyFromPaiseFixed(amount: bigint) {
  const isNegative = amount < 0n;
  const absoluteAmount = isNegative ? -amount : amount;
  const rupees = absoluteAmount / 100n;
  const paise = absoluteAmount % 100n;
  return `${isNegative ? "-" : ""}₹${rupees.toLocaleString("en-IN")}.${paise.toString().padStart(2, "0")}`;
}

function decimalAmountInputValue(amountPaise: string) {
  const amount = BigInt(amountPaise);
  return `${amount / 100n}.${(amount % 100n).toString().padStart(2, "0")}`;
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
    categoryCode: expense.category,
    category: categoryLabel[expense.category] ?? expense.category,
    dateIso: expense.expenseDate,
    date: new Date(`${expense.expenseDate}T00:00:00`).toLocaleDateString("en-GB"),
    description: expense.description,
    amountPaise: BigInt(expense.amountPaise),
    document: expense.billAvailable ? expense.billNumber || "Bill available" : "Internal voucher",
    canEdit: expense.canEdit,
    canDelete: expense.canDelete,
  };
}

function waterTankerDateLabel(expenseDate: string) {
  return new Date(`${expenseDate}T00:00:00.000Z`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function waterTankerLitresLabel(quantity: string | null | undefined) {
  const litres = Number(quantity);
  return Number.isFinite(litres) && litres > 0
    ? `${litres.toLocaleString("en-IN", { maximumFractionDigits: 2 })} L`
    : "—";
}

function WaterTankerModule({ onAddExpense }: { onAddExpense: () => void }) {
  const { t } = useLanguage();
  const [rows, setRows] = useState<ExpenseApiRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [month, setMonth] = useState(() => currentLocalDate().slice(0, 7));

  useEffect(() => {
    let active = true;
    void getExpenses()
      .then(expenses => {
        if (active) setRows(expenses.filter(expense => expense.category === "water_tanker"));
      })
      .catch(caught => {
        if (active) setError(caught instanceof Error ? caught.message : "Saved expenses could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const monthlyRows = rows.filter(row => row.expenseDate.slice(0, 7) === month);
  const totalTankers = monthlyRows.reduce((total, row) => total + (row.tankerCount ?? 0), 0);
  const totalLitres = monthlyRows.reduce((total, row) => {
    const litres = Number(row.tankerQuantity);
    return Number.isFinite(litres) && litres > 0 ? total + litres : total;
  }, 0);
  const totalAmount = monthlyRows.reduce((total, row) => total + BigInt(row.amountPaise), 0n);
  const summary = [
    { label: "Number of tankers", value: totalTankers.toLocaleString("en-IN"), icon: Truck },
    { label: "Quantity (litres)", value: waterTankerLitresLabel(String(totalLitres)), icon: Droplet },
    { label: "Total Amount (₹)", value: moneyFromPaise(totalAmount), icon: Wallet },
  ];

  return (
    <div className={styles.waterTankerWorkspace}>
      <header className={styles.waterTankerHeader}>
        <div className={styles.waterTankerIdentity}>
          <span><Truck size={23} aria-hidden="true" /></span>
          <div>
            <p className={styles.eyebrow}>{t("WATER TANKER REGISTER")}</p>
            <h2>{t("Water Tanker Deliveries")}</h2>
            <p>{t("Track water tanker deliveries, litres and payments")}</p>
          </div>
        </div>
        <button type="button" className={styles.waterTankerAddButton} onClick={onAddExpense}>
          <Plus size={16} aria-hidden="true" />{t("Add Water Tanker")}
        </button>
      </header>
      <div className={styles.waterTankerToolbar}>
        <label><CalendarDays size={16} aria-hidden="true" /><span>{t("Select Month")}</span>
          <input type="month" aria-label={t("Select Month")} value={month} onChange={event => setMonth(event.target.value)} />
        </label>
      </div>
      {loading && <p className={styles.waterTankerMessage} role="status">{t("Loading saved expenses…")}</p>}
      {error && <p className={styles.waterTankerError} role="alert">{error}</p>}
      {!loading && !error && <>
        <section className={styles.waterTankerSummary} aria-label={t("Water Tanker summary")}>
          {summary.map(({ label, value, icon: Icon }) => (
            <article className={styles.waterTankerSummaryCard} key={label}>
              <Icon size={20} aria-hidden="true" />
              <span>{t(label)}</span>
              <strong>{value}</strong>
            </article>
          ))}
        </section>
        {monthlyRows.length ? <>
          <div className={styles.waterTankerTableWrap}>
            <table className={styles.waterTankerTable}>
              <thead><tr>{["Expense date", "Paid to / Vendor", "Number of tankers", "Quantity (litres)", "Rate per tanker (₹)", "Total Amount (₹)"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
              <tbody>{monthlyRows.map(row => (
                <tr key={row.id}>
                  <td>{waterTankerDateLabel(row.expenseDate)}</td>
                  <td>{row.tankerSupplier || "—"}</td>
                  <td>{row.tankerCount?.toLocaleString("en-IN") ?? "—"}</td>
                  <td>{waterTankerLitresLabel(row.tankerQuantity)}</td>
                  <td>{row.tankerRatePaise ? moneyFromPaise(BigInt(row.tankerRatePaise)) : "—"}</td>
                  <td><strong>{moneyFromPaise(BigInt(row.amountPaise))}</strong></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className={styles.waterTankerMobileRecords}>
            {monthlyRows.map(row => (
              <article className={styles.waterTankerRecordCard} key={row.id}>
                <div><time dateTime={row.expenseDate}>{waterTankerDateLabel(row.expenseDate)}</time><strong>{moneyFromPaise(BigInt(row.amountPaise))}</strong></div>
                <p>{row.tankerSupplier || "—"}</p>
                <dl>
                  <div><dt>{t("Number of tankers")}</dt><dd>{row.tankerCount?.toLocaleString("en-IN") ?? "—"}</dd></div>
                  <div><dt>{t("Quantity (litres)")}</dt><dd>{waterTankerLitresLabel(row.tankerQuantity)}</dd></div>
                  <div><dt>{t("Rate per tanker (₹)")}</dt><dd>{row.tankerRatePaise ? moneyFromPaise(BigInt(row.tankerRatePaise)) : "—"}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        </> : <p className={styles.waterTankerMessage} role="status">{t("No water tanker expenses recorded for this month.")}</p>}
      </>}
    </div>
  );
}

export default function AccountingModules({
  module,
  initialAction,
  previewSeed,
  onBack,
  onOpenWaterTankerExpense,
  onOpenCorpusSettings,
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
  onOpenWaterTankerExpense: () => void;
  onOpenCorpusSettings: () => void;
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
      {module === "corpus" ? null : previewSeed !== null ? <div className={styles.previewBanner} role="status">
        <Info size={17} />
        <span>{t("Randomized preview data is temporary and cannot be saved; Excel downloads are clearly marked as preview-only.")}</span>
      </div> : module !== "maintenance" && module !== "expenditure" && module !== "water" && <div className={styles.previewBanner} role="status">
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
        onGenerateReceipt={onGenerateMaintenanceReceipt}
        onDeletePendingPayment={onDeleteUnverifiedPayment}
        onDeleteUnpaidBill={onDeleteUnpaidBill}
        onClearUnverifiedMaintenance={onClearUnverifiedMaintenance}
        onRefresh={onRefreshMaintenance}
      />}
      {module === "staff" && <StaffModule initialAction={initialAction} payments={staffPayments} />}
      {module === "assets" && <AmcModule initialAction={initialAction} items={amcItems} />}
      {module === "expenditure" && <ExpenseWorkspace initialAction={initialAction} amcItems={amcItems} expenseItems={expenseItems} previewOnly={previewSeed !== null} />}
      {module === "water" && <WaterTankerModule onAddExpense={onOpenWaterTankerExpense} />}
      {module === "public" && <PublicExpenseModule expenseItems={expenseItems} />}
      {module === "documents" && <DocumentModule expenseItems={expenseItems} />}
      {module === "corpus" && <CorpusFundModule onOpenSettings={onOpenCorpusSettings} />}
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

function CorpusFundModule({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { t } = useLanguage();
  const [selectedPeriod, setSelectedPeriod] = useState(currentLocalDate().slice(0, 7));
  const [periodYear, periodMonth] = selectedPeriod.split("-");
  const [data, setData] = useState<CorpusFundResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);
  const [showCorpusSettingsShortcut, setShowCorpusSettingsShortcut] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedFlat, setSelectedFlat] = useState<CorpusFundFlat | null>(null);
  const [receivedDate, setReceivedDate] = useState(currentLocalDate);
  const [collectionAmount, setCollectionAmount] = useState("");
  const [collectionRemarks, setCollectionRemarks] = useState("");
  const [paymentMode, setPaymentMode] = useState("bank_transfer");
  const [savingCollection, setSavingCollection] = useState(false);
  const [editingCollectionId, setEditingCollectionId] = useState<string | null>(null);
  const [corpusEntryOpen, setCorpusEntryOpen] = useState(false);
  const [corpusEntryMode, setCorpusEntryMode] = useState<"collection" | "expense">("collection");
  const saveAndAddAnotherRef = useRef(false);
  const visitedCollectionFlatsRef = useRef(new Set<string>());
  const [flatStatusFilter, setFlatStatusFilter] = useState<"all" | "received" | "partial" | "pending">("all");
  const [floorFilter, setFloorFilter] = useState("all");
  const [showAllTransactions, setShowAllTransactions] = useState(false);
  const [showAllExpenses, setShowAllExpenses] = useState(false);
  const [expenseDate, setExpenseDate] = useState(currentLocalDate);
  const [expenseCategory, setExpenseCategory] = useState<CorpusFundExpense["category"]>("others");
  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expensePaymentMode, setExpensePaymentMode] = useState("bank_transfer");
  const [savingExpense, setSavingExpense] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [deleteCorpusTarget, setDeleteCorpusTarget] = useState<CorpusDeleteTarget | null>(null);
  const [deletingCorpusRecord, setDeletingCorpusRecord] = useState(false);
  const floors = [5, 4, 3, 2, 1];
  const months = maintenanceMonthNames;
  const { flats = [], collections = [], expenses = [], ratePaisePerSqFt = "0" } = data ?? {};
  const editingCollection = editingCollectionId
    ? collections.find(collection => collection.id === editingCollectionId) ?? null
    : null;
  const totalToCollect = flats.reduce((total, flat) => total + (flat.contributionPaise ? BigInt(flat.contributionPaise) : 0n), 0n);
  const amountReceived = collections.reduce((total, collection) => total + BigInt(collection.amountPaise), 0n);
  const corpusExpenseTotal = expenses.reduce((total, expense) => total + BigInt(expense.amountPaise), 0n);
  const receivedAmountForFlat = (flat: CorpusFundFlat) => BigInt(flat.collection?.amountPaise ?? "0");
  const dueAmountForFlat = (flat: CorpusFundFlat) => BigInt(flat.contributionPaise ?? "0");
  const flatStatus = (flat: CorpusFundFlat) => {
    const received = receivedAmountForFlat(flat);
    const due = dueAmountForFlat(flat);
    return received >= due && due > 0n ? "received" : received > 0n ? "partial" : "pending";
  };
  const receivedFlats = flats.filter(flat => flatStatus(flat) === "received");
  const partialFlats = flats.filter(flat => flatStatus(flat) === "partial");
  const pendingFlats = flats.filter(flat => flatStatus(flat) === "pending");
  const selectableFlats = flats.filter(flat =>
    Boolean(flat.flatId) && receivedAmountForFlat(flat) < dueAmountForFlat(flat));
  const collectionFlatOptions = editingCollectionId && selectedFlat
    && !selectableFlats.some(flat => flat.flatId === selectedFlat.flatId)
    ? [selectedFlat, ...selectableFlats]
    : selectableFlats;
  const needsCorpusSettings = BigInt(ratePaisePerSqFt) <= 0n
    || flats.some(flat => flat.flatId && flat.areaSqFt === null);
  const remainingForFlat = (flat: CorpusFundFlat) =>
    dueAmountForFlat(flat) > receivedAmountForFlat(flat)
      ? dueAmountForFlat(flat) - receivedAmountForFlat(flat)
      : 0n;
  const receivedBeforeEditedCollection = selectedFlat
    ? receivedAmountForFlat(selectedFlat)
      - (editingCollection?.flatNumber === selectedFlat.flatNumber ? BigInt(editingCollection.amountPaise) : 0n)
    : 0n;
  const collectionRemaining = selectedFlat && dueAmountForFlat(selectedFlat) > receivedBeforeEditedCollection
    ? dueAmountForFlat(selectedFlat) - receivedBeforeEditedCollection
    : 0n;
  const collectionPreviewAmount = parseRupeesToPaise(collectionAmount) ?? 0n;
  const collectionPreviewReceived = selectedFlat
    ? receivedBeforeEditedCollection + collectionPreviewAmount
    : 0n;
  const collectionPreviewDue = selectedFlat ? dueAmountForFlat(selectedFlat) : 0n;
  const collectionPreviewBalance = collectionPreviewDue > collectionPreviewReceived
    ? collectionPreviewDue - collectionPreviewReceived
    : 0n;
  const collectionPreviewProgress = collectionPreviewDue > 0n
    ? Math.min(Number(collectionPreviewReceived * 1000n / collectionPreviewDue) / 10, 100)
    : 0;
  const configuredStandardFlatCount = flats.filter(flat => flat.flatId && /^[1-5]0[1-4]$/.test(flat.flatNumber)).length;
  const receivedCount = receivedFlats.length;
  const progress = totalToCollect > 0n
    ? Number((amountReceived * 10000n + totalToCollect / 2n) / totalToCollect) / 100
    : 0;
  const filteredFlats = flats.filter(flat => {
    if (floorFilter !== "all" && flat.floorNumber !== Number(floorFilter)) return false;
    return flatStatusFilter === "all" || flatStatus(flat) === flatStatusFilter;
  });
  const visibleFloors = floors.filter(floor => floorFilter === "all" || floor === Number(floorFilter));
  const expenseCategoryTotals = corpusExpenseCategories.map(category => ({
    ...category,
    amount: expenses
      .filter(expense => expense.category === category.value)
      .reduce((total, expense) => total + BigInt(expense.amountPaise), 0n),
  }));
  const recentTransactions = [
    ...collections.map(collection => ({
      id: collection.id,
      date: collection.receivedDate,
      type: "collection" as const,
      flatNumber: collection.flatNumber,
      description: collection.remarks || t("Corpus collection"),
      amount: BigInt(collection.amountPaise),
    })),
    ...expenses.map(expense => ({
      id: expense.id,
      date: expense.expenseDate,
      type: "expense" as const,
      flatNumber: "—",
      description: expense.description,
      amount: BigInt(expense.amountPaise),
    })),
  ].sort((left, right) => right.date.localeCompare(left.date));
  const visibleTransactions = showAllTransactions ? recentTransactions : recentTransactions.slice(0, 5);
  const metrics = [
    { label: "Corpus Amount (Fixed)", value: moneyFromPaise(totalToCollect), icon: CorpusFundIcon, color: styles.corpusSummaryBlue },
    { label: "Total Received", value: moneyFromPaise(amountReceived), icon: HandCoins, color: styles.corpusSummaryGreen },
    { label: "Total Expenses", value: moneyFromPaiseFixed(corpusExpenseTotal), icon: WalletCards, color: styles.corpusSummaryRed },
    { label: "Available Balance", value: moneyFromPaiseFixed(amountReceived - corpusExpenseTotal), icon: CorpusFundIcon, color: styles.corpusSummaryBalance },
  ];

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      void fetch(`/api/admin/settings/corpus-fund?month=${encodeURIComponent(selectedPeriod)}`, { cache: "no-store" })
        .then(async response => {
          let payload: CorpusFundResponse & { error?: { message?: string } };
          try {
            payload = await response.json() as CorpusFundResponse & { error?: { message?: string } };
          } catch {
            throw new Error("The Corpus Fund service returned an invalid response.");
          }
          if (!response.ok) throw new Error(payload.error?.message ?? "Corpus Fund records could not be loaded.");
          if (!Array.isArray(payload.flats) || !Array.isArray(payload.collections) || !Array.isArray(payload.expenses)
            || !/^(0|[1-9]\d*)$/.test(payload.ratePaisePerSqFt)) {
            throw new Error("The Corpus Fund service returned malformed records.");
          }
          if (active) setData(payload);
        })
        .catch(caught => {
          if (active) setError(caught instanceof Error ? caught.message : "Corpus Fund records could not be loaded.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [refreshKey, selectedPeriod]);

  const saveCorpusCollection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const shouldContinue = saveAndAddAnotherRef.current && !editingCollectionId;
    saveAndAddAnotherRef.current = false;
    if (!selectedFlat || !selectedFlat.flatId || savingCollection) return;
    const amountPaise = parseRupeesToPaise(collectionAmount);
    if (amountPaise === null || amountPaise <= 0n || amountPaise > collectionRemaining) {
      setNotice(t("Enter an amount greater than zero and no more than the remaining contribution."));
      setNoticeError(true);
      return;
    }
    const isEditing = Boolean(editingCollectionId);
    setSavingCollection(true);
    setNotice("");
    setNoticeError(false);
    setShowCorpusSettingsShortcut(false);
    try {
      const response = await fetch("/api/admin/settings/corpus-fund", {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "collection",
          ...(editingCollectionId ? { recordId: editingCollectionId } : {}),
          flatId: selectedFlat.flatId,
          ...(!isEditing ? { billingMonth: selectedPeriod } : {}),
          ...(isEditing ? { recordDate: receivedDate } : { receivedDate }),
          paymentMode,
          amountPaise: amountPaise.toString(),
          remarks: collectionRemarks.trim() || null,
        }),
      });
      let payload: { saved?: boolean; updated?: boolean; amountPaise?: string; error?: { message?: string } };
      try {
        payload = await response.json() as typeof payload;
      } catch {
        throw new Error(t("The Corpus Fund service returned an invalid response."));
      }
      if (!response.ok) throw new Error(payload.error?.message ?? t("The contribution could not be recorded."));
      if (isEditing) {
        if (payload.updated !== true) throw new Error(t("The Corpus Fund service did not confirm the update."));
        setNotice(t("Corpus Fund collection updated."));
        setNoticeError(false);
        setEditingCollectionId(null);
        setSelectedFlat(null);
        setCorpusEntryOpen(false);
        setRefreshKey(current => current + 1);
        return;
      }
      if (payload.saved !== true || !payload.amountPaise || !/^[1-9]\d*$/.test(payload.amountPaise)) {
        throw new Error(t("The Corpus Fund service did not confirm the collection."));
      }
      const savedFlat = selectedFlat;
      const currentIndex = selectableFlats.findIndex(flat => flat.flatId === savedFlat.flatId);
      if (savedFlat.flatId) visitedCollectionFlatsRef.current.add(savedFlat.flatId);
      const nextFlat = shouldContinue
        ? [...selectableFlats.slice(currentIndex + 1), ...selectableFlats.slice(0, Math.max(currentIndex, 0))]
          .find(flat => flat.flatId !== null && !visitedCollectionFlatsRef.current.has(flat.flatId))
        : undefined;
      setNotice(shouldContinue
        ? nextFlat
          ? `${moneyFromPaise(BigInt(payload.amountPaise))} ${t("received from flat")} ${savedFlat.flatNumber}. ${t("Continue with the next flat.")}`
          : `${moneyFromPaise(BigInt(payload.amountPaise))} ${t("received from flat")} ${savedFlat.flatNumber}. ${t("No other flats have pending Corpus Fund balances.")}`
        : `${moneyFromPaise(BigInt(payload.amountPaise))} ${t("received from flat")} ${savedFlat.flatNumber}.`);
      setNoticeError(false);
      setCollectionRemarks("");
      if (nextFlat) {
        setSelectedFlat(nextFlat);
        setReceivedDate(currentLocalDate());
        setCollectionAmount("");
        setPaymentMode("bank_transfer");
        setCorpusEntryMode("collection");
      } else {
        setSelectedFlat(null);
        setCorpusEntryOpen(false);
      }
      setRefreshKey(current => current + 1);
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The contribution could not be recorded."));
      setNoticeError(true);
    } finally {
      setSavingCollection(false);
    }
  };

  const saveCorpusExpense = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const shouldContinue = saveAndAddAnotherRef.current && !editingExpenseId;
    saveAndAddAnotherRef.current = false;
    const isEditing = Boolean(editingExpenseId);
    if (savingExpense) return;
    const amountPaise = parseRupeesToPaise(expenseAmount);
    if (amountPaise === null || amountPaise <= 0n) {
      setNotice(t("Enter a positive Corpus Fund expense amount."));
      setNoticeError(true);
      return;
    }
    if (!expenseDescription.trim()) {
      setNotice(t("Enter a description for the Corpus Fund expense."));
      setNoticeError(true);
      return;
    }

    setSavingExpense(true);
    setNotice("");
    setNoticeError(false);
    setShowCorpusSettingsShortcut(false);
    try {
      const response = await fetch("/api/admin/settings/corpus-fund", {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "expense",
          ...(editingExpenseId ? { recordId: editingExpenseId } : {}),
          ...(isEditing ? { recordDate: expenseDate } : { expenseDate }),
          category: expenseCategory,
          description: expenseDescription.trim(),
          amountPaise: amountPaise.toString(),
          paymentMode: expensePaymentMode,
        }),
      });
      let payload: { saved?: boolean; updated?: boolean; expenseId?: string; error?: { message?: string } };
      try {
        payload = await response.json() as typeof payload;
      } catch {
        throw new Error(t("The Corpus Fund service returned an invalid response."));
      }
      if (!response.ok) throw new Error(payload.error?.message ?? t("The Corpus Fund expense could not be recorded."));
      if (isEditing) {
        if (payload.updated !== true) throw new Error(t("The Corpus Fund service did not confirm the update."));
        setEditingExpenseId(null);
        setCorpusEntryOpen(false);
        setNotice(t("Corpus Fund expense updated."));
        setNoticeError(false);
        setRefreshKey(current => current + 1);
        return;
      }
      if (payload.saved !== true || !payload.expenseId) {
        throw new Error(t("The Corpus Fund service did not confirm the expense."));
      }
      setExpenseCategory("others");
      setExpenseDescription("");
      setExpenseAmount("");
      if (!shouldContinue) setCorpusEntryOpen(false);
      setNotice(shouldContinue ? t("Corpus Fund expense recorded. Add another expense.") : t("Corpus Fund expense recorded."));
      setNoticeError(false);
      setRefreshKey(current => current + 1);
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The Corpus Fund expense could not be recorded."));
      setNoticeError(true);
    } finally {
      setSavingExpense(false);
    }
  };

  const openCorpusExpenseDialog = () => {
    setEditingCollectionId(null);
    setEditingExpenseId(null);
    setExpenseDate(currentLocalDate());
    setExpenseCategory("others");
    setExpenseDescription("");
    setExpenseAmount("");
    setExpensePaymentMode("bank_transfer");
    setNotice("");
    setNoticeError(false);
    setShowCorpusSettingsShortcut(false);
    setSelectedFlat(null);
    setCorpusEntryMode("expense");
    setCorpusEntryOpen(true);
  };

  const openCorpusCollectionDialog = (flat: CorpusFundFlat) => {
    setEditingCollectionId(null);
    setEditingExpenseId(null);
    visitedCollectionFlatsRef.current = new Set(flat.flatId ? [flat.flatId] : []);
    setSelectedFlat(flat);
    setCorpusEntryMode("collection");
    setCorpusEntryOpen(true);
    setNotice("");
    setShowCorpusSettingsShortcut(false);
    setReceivedDate(currentLocalDate());
    setCollectionAmount("");
    setCollectionRemarks("");
    setPaymentMode("bank_transfer");
  };

  const openCorpusCollectionEdit = (collection: CorpusFundCollection) => {
    const flat = flats.find(item => item.flatId && item.flatNumber === collection.flatNumber);
    if (!flat) {
      setNotice(t("The flat linked to this collection is unavailable. Refresh the Corpus Fund register and try again."));
      setNoticeError(true);
      return;
    }
    setEditingCollectionId(collection.id);
    setEditingExpenseId(null);
    setSelectedFlat(flat);
    setCorpusEntryMode("collection");
    setCorpusEntryOpen(true);
    setReceivedDate(collection.receivedDate);
    setCollectionAmount(decimalAmountInputValue(collection.amountPaise));
    setCollectionRemarks(collection.remarks ?? "");
    setPaymentMode(collection.paymentMode);
    setNotice("");
    setNoticeError(false);
    setShowCorpusSettingsShortcut(false);
  };

  const openCorpusExpenseEdit = (expense: CorpusFundExpense) => {
    setEditingCollectionId(null);
    setEditingExpenseId(expense.id);
    setExpenseDate(expense.expenseDate);
    setExpenseCategory(expense.category);
    setExpenseDescription(expense.description);
    setExpenseAmount(decimalAmountInputValue(expense.amountPaise));
    setExpensePaymentMode(expense.paymentMode);
    setSelectedFlat(null);
    setCorpusEntryMode("expense");
    setCorpusEntryOpen(true);
    setNotice("");
    setNoticeError(false);
    setShowCorpusSettingsShortcut(false);
  };

  const deleteCorpusRecord = async () => {
    if (!deleteCorpusTarget || deletingCorpusRecord) return;
    setDeletingCorpusRecord(true);
    setNotice("");
    setNoticeError(false);
    try {
      const response = await fetch("/api/admin/settings/corpus-fund", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: deleteCorpusTarget.kind, recordId: deleteCorpusTarget.id }),
      });
      let payload: { deleted?: boolean; error?: { message?: string } };
      try {
        payload = await response.json() as typeof payload;
      } catch {
        throw new Error(t("The Corpus Fund service returned an invalid response."));
      }
      if (!response.ok) throw new Error(payload.error?.message ?? t("The Corpus Fund record could not be deleted."));
      if (payload.deleted !== true) throw new Error(t("The Corpus Fund service did not confirm the deletion."));
      setDeleteCorpusTarget(null);
      setNotice(deleteCorpusTarget.kind === "collection"
        ? t("Corpus Fund collection deleted.")
        : t("Corpus Fund expense deleted."));
      setNoticeError(false);
      setRefreshKey(current => current + 1);
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The Corpus Fund record could not be deleted."));
      setNoticeError(true);
    } finally {
      setDeletingCorpusRecord(false);
    }
  };

  const closeCorpusEntry = () => {
    if (savingCollection || savingExpense) return;
    setCorpusEntryOpen(false);
    setSelectedFlat(null);
    setEditingCollectionId(null);
    setEditingExpenseId(null);
  };

  const handleCorpusFlatClick = (flat: CorpusFundFlat) => {
    if (!flat.flatId) return;
    if (dueAmountForFlat(flat) > 0n && remainingForFlat(flat) === 0n) {
      setNotice(t("This flat has already received its full Corpus Fund contribution for this month."));
      setNoticeError(false);
      setShowCorpusSettingsShortcut(false);
      return;
    }
    if (flat.areaSqFt === null || dueAmountForFlat(flat) <= 0n) {
      setNotice(t("Set a positive Corpus Fund rate and confirm flat areas in Settings before adding a collection."));
      setNoticeError(true);
      setShowCorpusSettingsShortcut(true);
      return;
    }
    openCorpusCollectionDialog(flat);
  };

  return (
    <div className={styles.corpusDashboard}>
      <header className={styles.corpusHeader}>
        <div><span className={styles.corpusHeaderIcon}><CorpusFundIcon size={26} /></span><div>
          <h1>{t("Corpus Fund")}</h1>
          <p>{t("Track corpus fund collections, expenses and balance separately from maintenance.")}</p>
        </div></div>
        <div className={styles.corpusPeriod}>
          <label><span className={styles.srOnly}>{t("Month")}</span><select aria-label={t("Month")} value={periodMonth} onChange={event => setSelectedPeriod(`${periodYear}-${event.target.value}`)}>
            {months.map((month, index) => <option value={String(index + 1).padStart(2, "0")} key={month}>{t(month)}</option>)}
          </select></label>
          <label><span className={styles.srOnly}>{t("Year")}</span><select aria-label={t("Year")} value={periodYear} onChange={event => setSelectedPeriod(`${event.target.value}-${periodMonth}`)}>
            {Array.from({ length: Math.max(1, new Date().getFullYear() - 2022) }, (_, index) => 2023 + index).map(year => <option key={year}>{year}</option>)}
          </select></label>
        </div>
      </header>

      {notice && <div className={noticeError ? styles.corpusErrorState : styles.inlineNotice} role="status">
        <span>{notice}</span>
        {showCorpusSettingsShortcut && <button type="button" className={styles.corpusSettingsShortcut} onClick={onOpenSettings}>{t("Open Settings")}</button>}
      </div>}
      <div className={styles.corpusSummaryGrid} aria-label={t("Corpus Fund summary")}>
        {metrics.map(({ label, value, icon: Icon, color }) => (
          <article className={`${styles.corpusSummaryCard} ${color}`} key={label}>
            <Icon size={30} aria-hidden="true" />
            <div><span>{t(label)}</span><strong>{loading ? "…" : error ? "—" : value}</strong></div>
          </article>
        ))}
      </div>

      <div className={styles.corpusMainGrid}>
        <section className={styles.corpusPanel}>
          <div className={styles.corpusPanelHeading}><Building2 size={22} /><div>
            <h2>{t("Flat-wise Corpus Collection")}</h2>
            <p>{t("Contribution Rate")}: {moneyFromPaiseFixed(BigInt(ratePaisePerSqFt))} / {t("sq ft")} · {t("Total Flats")}: {flats.length}</p>
          </div></div>
          {!loading && !error && configuredStandardFlatCount < 20 && <p className={styles.corpusCoverageWarning} role="status">
            {t("Showing all 20 standard flats. {count} are connected to saved records; apply 20261212140000_seed_default_apartment_flats.sql to enable collections for every flat.", { count: configuredStandardFlatCount })}
          </p>}
          <div className={styles.corpusControls}>
            <div className={styles.corpusFilterGroup} role="group" aria-label={t("Filter Corpus Fund flats")}>
              {([
                ["all", "All", flats.length],
                ["received", "Received", receivedCount],
                ["partial", "Partial", partialFlats.length],
                ["pending", "Pending", pendingFlats.length],
              ] as const).map(([filter, label, count]) => (
                <button type="button" key={filter} aria-pressed={flatStatusFilter === filter}
                  className={flatStatusFilter === filter ? styles.corpusFilterActive : ""}
                  onClick={() => setFlatStatusFilter(filter)}>
                  <i className={filter === "received" ? styles.corpusLegendReceived
                    : filter === "partial" ? styles.corpusLegendPartial
                      : filter === "pending" ? styles.corpusLegendPending : ""} />
                  {t(label)} ({loading ? "…" : count})
                </button>
              ))}
            </div>
            <label className={styles.corpusFloorSelect}>
              <span>{t("Floor View")}</span>
              <select aria-label={t("Floor View")} value={floorFilter} onChange={event => setFloorFilter(event.target.value)}>
                <option value="all">{t("All Floors")}</option>
                {floors.map(floor => <option value={floor} key={floor}>{t("Floor")} {floor}</option>)}
              </select>
            </label>
          </div>
          {loading && <p className={styles.corpusEmptyState} role="status">{t("Loading Corpus Fund records…")}</p>}
          {error && <div className={styles.corpusErrorState} role="alert"><span>{error}</span><button type="button" onClick={() => setRefreshKey(current => current + 1)}>{t("Retry")}</button></div>}
          {!loading && !error && <div className={styles.corpusFloorGrid} id="corpus-flat-grid">
            {!filteredFlats.length && <p className={styles.corpusEmptyState}>{t("No flats match this filter.")}</p>}
            {visibleFloors.map(floor => {
              const floorFlats = filteredFlats.filter(flat => flat.floorNumber === floor);
              if (!floorFlats.length) return null;
              return <div className={styles.corpusFloorRow} key={floor}>
              <span><Building2 size={12} />{t("Floor")} {floor}</span>
              <div>{floorFlats.map(flat => {
                const contributionAmount = flat.contributionPaise === null ? null : BigInt(flat.contributionPaise);
                const status = flatStatus(flat);
                const statusClass = status === "received" ? styles.corpusFlatReceived
                  : status === "partial" ? styles.corpusFlatPartial
                    : flat.areaSqFt === null ? styles.corpusFlatUnknown : styles.corpusFlatPending;
                const seriesDetails = getFlatSeriesDetails(flat.flatNumber);
                const StatusIcon = status === "received" ? CheckCircle2 : status === "partial" ? Clock3 : null;
                const received = receivedAmountForFlat(flat);
                const remaining = remainingForFlat(flat);
                const tileContent = <>
                  <b>{StatusIcon && <StatusIcon size={14} aria-hidden="true" />}{flat.flatNumber}{seriesDetails ? ` · ${seriesDetails.bedroomCount}BHK` : ""}</b>
                  <small>{flat.areaSqFt ? `${flat.areaSqFt.toLocaleString("en-IN")} ${t("sq ft")}` : t("Area not set")}</small>
                  <small className={contributionAmount !== null ? styles.corpusFlatAmount : undefined}>
                    {contributionAmount !== null ? `${t("Total Amount")}: ${moneyFromPaiseFixed(contributionAmount)}` : t("Area not set")}
                  </small>
                  <small>{t("Received")}: {moneyFromPaiseFixed(received)}</small>
                  {remaining > 0n && status !== "pending" && <small>{t("Balance")}: {moneyFromPaiseFixed(remaining)}</small>}
                  {!flat.flatId && <small className={styles.corpusFlatSetupNote}>{t("Needs database setup")}</small>}
                </>;
                return flat.flatId
                  ? <button type="button" className={`${styles.corpusFlatButton} ${statusClass}`} key={flat.flatNumber}
                    onClick={() => handleCorpusFlatClick(flat)} aria-label={`${t("Record Corpus Fund collection for flat")} ${flat.flatNumber}`}>{tileContent}</button>
                  : <span className={`${styles.corpusFlatButton} ${statusClass}`} key={flat.flatNumber}>{tileContent}</span>;
              })}</div>
            </div>;
            })}
            {!flats.length && <p className={styles.corpusEmptyState}>{t("No active flats are configured.")}</p>}
          </div>}
        </section>

        <aside className={styles.corpusRightColumn}>
          <section className={styles.corpusActionCard}>
            <div className={styles.corpusPanelHeading}><Zap size={20} /><h2>{t("Quick Actions")}</h2></div>
            <div className={styles.corpusQuickActions}>
              <button type="button" className={styles.corpusAddButton} disabled={loading || Boolean(error)}
                onClick={() => {
                  if (selectableFlats[0]) {
                    setShowCorpusSettingsShortcut(false);
                    openCorpusCollectionDialog(selectableFlats[0]);
                  } else if (needsCorpusSettings) {
                    setNotice(configuredStandardFlatCount < 20
                      ? t("Set a positive Corpus Fund rate in Settings and apply the apartment-flat seed migration to enable all 20 flats.")
                      : t("Set a positive Corpus Fund rate and confirm flat areas in Settings before adding a collection."));
                    setNoticeError(true);
                    setShowCorpusSettingsShortcut(true);
                  } else if (configuredStandardFlatCount < 20) {
                    setNotice(t("Apply supabase/migrations/20261212140000_seed_default_apartment_flats.sql to enable collections for every flat."));
                    setNoticeError(true);
                    setShowCorpusSettingsShortcut(false);
                  } else {
                    setNotice(t("All flats have received their configured Corpus Fund contribution for this month."));
                    setNoticeError(false);
                    setShowCorpusSettingsShortcut(false);
                  }
                }}>
                <HandCoins size={17} />{t("Add Corpus Collection")}
              </button>
              <button type="button" className={styles.corpusExpenseButton} onClick={openCorpusExpenseDialog}>
                <Wrench size={17} />{t("Add Corpus Expense")}
              </button>
            </div>
          </section>
          <section className={styles.corpusActionCard}>
            <div className={styles.corpusPanelHeading}><ChartNoAxesCombined size={20} /><h2>{t("Corpus Summary")}</h2></div>
            <div className={styles.corpusSummaryDetails}>
              {metrics.map(({ label, value, icon: Icon, color }) => (
                <div className={`${styles.corpusSummaryRow} ${color}`} key={label}>
                  <Icon size={20} aria-hidden="true" />
                  <span>{t(label)}</span>
                  <strong>{loading ? "…" : error ? "—" : value}</strong>
                </div>
              ))}
            </div>
          </section>
          <section className={`${styles.corpusActionCard} ${styles.corpusProgress}`}>
            <div className={styles.corpusPanelHeading}><Target size={20} /><h2>{t("Collection Progress")}</h2></div>
            <div className={styles.corpusProgressLine}>
              <strong>{loading ? "…" : `${progress.toFixed(1)}%`}</strong>
              <span>{loading ? "…" : `(${moneyFromPaise(amountReceived)} ${t("of")} ${moneyFromPaise(totalToCollect)})`}</span>
            </div>
            <div className={styles.corpusProgressTrack}><span style={{ width: `${loading ? 0 : Math.min(progress, 100)}%` }} /></div>
          </section>
        </aside>
      </div>

      <div className={styles.corpusLowerGrid}>
        <section className={styles.corpusPanel}>
          <div className={styles.corpusPanelHeading}><Clock3 size={21} /><h2>{t("Recent Corpus Transactions")}</h2>
            <button type="button" className={styles.corpusViewAll} aria-expanded={showAllTransactions}
              onClick={() => setShowAllTransactions(current => !current)}>{t(showAllTransactions ? "Show Less" : "View All")}</button>
          </div>
          {loading ? <p className={styles.corpusEmptyState}>{t("Loading Corpus Fund records…")}</p> : error
            ? <p className={styles.corpusEmptyState}>{t("Transactions are unavailable.")}</p>
            : <div className={styles.corpusTableWrap}><table className={styles.corpusTable}>
              <thead><tr>{["Date", "Type", "Flat No.", "Details", "Amount", "Actions"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
              <tbody>{visibleTransactions.map(transaction => {
                const collection = transaction.type === "collection"
                  ? collections.find(item => item.id === transaction.id)
                  : undefined;
                const expense = transaction.type === "expense"
                  ? expenses.find(item => item.id === transaction.id)
                  : undefined;
                return <tr key={`${transaction.type}-${transaction.id}`}>
                  <td>{waterTankerDateLabel(transaction.date)}</td>
                  <td><span className={`${styles.corpusTransactionType} ${transaction.type === "collection" ? styles.corpusTransactionIncome : styles.corpusTransactionExpense}`}>
                    {transaction.type === "collection" ? <CheckCircle2 size={13} aria-hidden="true" /> : <ReceiptText size={13} aria-hidden="true" />}
                    {transaction.type === "collection" ? t("Collection") : t("Expense")}
                  </span></td>
                  <td>{transaction.flatNumber}</td><td>{transaction.description}</td>
                  <td className={transaction.type === "collection" ? styles.corpusTransactionIncome : styles.corpusTransactionExpense}>
                    {transaction.type === "collection" ? "+" : "-"}{moneyFromPaise(transaction.amount)}
                  </td>
                  <td><div className={styles.corpusRecordActions}>
                    <button type="button" className={styles.corpusRecordEditButton}
                      aria-label={`${t("Edit Corpus Fund record")} ${transaction.type === "collection" ? transaction.flatNumber : transaction.description}`}
                      onClick={() => {
                        if (collection) openCorpusCollectionEdit(collection);
                        if (expense) openCorpusExpenseEdit(expense);
                      }}><Pencil size={15} aria-hidden="true" /></button>
                    <button type="button" className={styles.corpusRecordDeleteButton}
                      aria-label={`${t("Delete Corpus Fund record")} ${transaction.type === "collection" ? transaction.flatNumber : transaction.description}`}
                      onClick={() => setDeleteCorpusTarget({
                        id: transaction.id,
                        kind: transaction.type,
                        description: transaction.type === "collection"
                          ? `${t("Collection")} · ${transaction.flatNumber} · ${moneyFromPaise(transaction.amount)}`
                          : `${t("Expense")} · ${transaction.description} · ${moneyFromPaise(transaction.amount)}`,
                      })}><Trash2 size={15} aria-hidden="true" /></button>
                  </div></td>
                </tr>;
              })}
                {!recentTransactions.length && <tr><td colSpan={6}>{t("No Corpus Fund transactions recorded for this month.")}</td></tr>}
              </tbody>
            </table></div>}
        </section>
        <section className={styles.corpusPanel}>
          <div className={styles.corpusPanelHeading}><ChartPie size={21} /><h2>{t("Corpus Expense Summary")}</h2>
            <button type="button" className={styles.corpusViewAll} aria-expanded={showAllExpenses}
              onClick={() => setShowAllExpenses(current => !current)}>{t(showAllExpenses ? "Show Less" : "View All")}</button>
          </div>
          {loading ? <p className={styles.corpusEmptyState}>{t("Loading Corpus Fund records…")}</p> : error
            ? <p className={styles.corpusEmptyState}>{t("Corpus expenses are unavailable.")}</p>
            : <>
              <div className={styles.corpusCategoryList}>{expenseCategoryTotals.map(({ value, label, Icon, amount }) => (
                <div className={styles.corpusCategoryRow} key={value}>
                  <span className={styles.corpusCategoryIcon}><Icon size={16} aria-hidden="true" /></span>
                  <span>{t(label)}</span>
                  <strong>{moneyFromPaiseFixed(amount)}</strong>
                </div>
              ))}</div>
              {showAllExpenses && <div className={styles.corpusTableWrap}><table className={styles.corpusTable}>
                  <thead><tr>{["Date", "Category", "Expense Details", "Amount", "Actions"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
                  <tbody>{expenses.map(expense => (
                    <tr key={expense.id}>
                      <td>{waterTankerDateLabel(expense.expenseDate)}</td>
                      <td>{t(corpusExpenseCategories.find(item => item.value === expense.category)?.label ?? "Others")}</td>
                      <td>{expense.description}</td>
                      <td>{moneyFromPaiseFixed(BigInt(expense.amountPaise))}</td>
                      <td><div className={styles.corpusRecordActions}>
                        <button type="button" className={styles.corpusRecordEditButton}
                          aria-label={`${t("Edit Corpus Fund record")} ${expense.description}`}
                          onClick={() => openCorpusExpenseEdit(expense)}><Pencil size={15} aria-hidden="true" /></button>
                        <button type="button" className={styles.corpusRecordDeleteButton}
                          aria-label={`${t("Delete Corpus Fund record")} ${expense.description}`}
                          onClick={() => setDeleteCorpusTarget({
                            id: expense.id,
                            kind: "expense",
                            description: `${t("Expense")} · ${expense.description} · ${moneyFromPaise(BigInt(expense.amountPaise))}`,
                          })}><Trash2 size={15} aria-hidden="true" /></button>
                      </div></td>
                    </tr>
                  ))}
                    {!expenses.length && <tr><td colSpan={5}>{t("No Corpus Fund expenses recorded for this month.")}</td></tr>}
                  </tbody>
                </table></div>}
            </>}
          <div className={styles.corpusTotal}><strong>{t("Total Corpus Expenses")}</strong><b>{loading || error ? "—" : moneyFromPaiseFixed(corpusExpenseTotal)}</b></div>
        </section>
      </div>
      {corpusEntryOpen && <div className={styles.corpusModalBackdrop} role="presentation" onMouseDown={closeCorpusEntry}>
        <section className={styles.corpusModal} role="dialog" aria-modal="true" aria-labelledby="corpus-entry-title" onMouseDown={event => event.stopPropagation()}>
          <header className={styles.corpusModalHeader}>
            <CorpusFundIcon size={38} aria-hidden="true" />
            <div><h2 id="corpus-entry-title">{t(editingCollectionId
              ? "Edit Corpus Collection"
              : editingExpenseId
                ? "Edit Corpus Expense"
                : "Add Corpus Collection / Expense")}</h2>
              <p>{t("Record corpus fund receipt (full or partial) or an expense from corpus fund.")}</p></div>
            <button type="button" onClick={closeCorpusEntry} aria-label={t("Close")} disabled={savingCollection || savingExpense}>×</button>
          </header>
          <div className={styles.corpusEntryTabs} role="tablist" aria-label={t("Corpus Fund entry type")}>
            <button type="button" role="tab" aria-selected={corpusEntryMode === "collection"}
              disabled={Boolean(editingExpenseId)}
              className={corpusEntryMode === "collection" ? styles.corpusEntryTabActive : ""}
              onClick={() => {
                if (editingExpenseId) {
                  setEditingExpenseId(null);
                  setExpenseAmount("");
                  setExpenseDescription("");
                }
                setCorpusEntryMode("collection");
                if (selectableFlats[0]) openCorpusCollectionDialog(selectableFlats[0]);
                else setSelectedFlat(null);
              }}>
              <HandCoins size={18} />{t("Corpus Collection")} <small>({t("Flat Contribution")})</small>
            </button>
            <button type="button" role="tab" aria-selected={corpusEntryMode === "expense"}
              disabled={Boolean(editingCollectionId)}
              className={corpusEntryMode === "expense" ? styles.corpusEntryTabActive : ""}
              onClick={() => {
                setEditingCollectionId(null);
                setSelectedFlat(null);
                setCorpusEntryMode("expense");
              }}>
              <Wrench size={18} />{t("Corpus Expense")} <small>({t("From Corpus Fund")})</small>
            </button>
          </div>
          {corpusEntryMode === "collection" && selectedFlat && <ValidatedForm className={styles.corpusModalBody}
            onInvalidCapture={() => { saveAndAddAnotherRef.current = false; }} onSubmit={event => void saveCorpusCollection(event)}>
            <div className={styles.corpusCollectionGrid}>
              <label className={styles.corpusModalField}><span><Building2 size={15} />{t("Flat / Unit")} *</span>
                <select aria-label={t("Flat / Unit")} value={selectedFlat.flatId ?? ""} onChange={event => {
                  const flat = collectionFlatOptions.find(item => item.flatId === event.target.value);
                  if (flat) {
                    if (editingCollectionId) setSelectedFlat(flat);
                    else openCorpusCollectionDialog(flat);
                  }
                }} required>
                  {collectionFlatOptions.map(flat => {
                    const series = getFlatSeriesDetails(flat.flatNumber);
                    return <option value={flat.flatId ?? ""} key={flat.flatNumber}>
                      {flat.flatNumber}{series ? ` – ${series.bedroomCount}BHK` : ""}
                    </option>;
                  })}
                </select>
              </label>
              <label className={styles.corpusModalField}><span><Layers size={15} />{t("Area (Sq Ft)")} *</span>
                <input value={selectedFlat.areaSqFt?.toLocaleString("en-IN") ?? ""} readOnly aria-label={t("Area (Sq Ft)")} />
              </label>
              <label className={styles.corpusModalField}><span><CorpusFundIcon size={15} />{t("Corpus Amount (₹)")} *</span>
                <input className={styles.corpusFixedAmount} value={moneyFromPaise(dueAmountForFlat(selectedFlat))} readOnly aria-label={t("Corpus Amount (₹)")} />
              </label>
              <label className={styles.corpusModalField}><span><HandCoins size={15} />{t("Payment Received (₹)")} *</span>
                <input type="number" min="0.01" step="0.01" inputMode="decimal"
                  max={`${collectionRemaining / 100n}.${String(collectionRemaining % 100n).padStart(2, "0")}`}
                  value={collectionAmount} onChange={event => setCollectionAmount(event.target.value)} required aria-label={t("Payment Received (₹)")} />
              </label>
              <label className={styles.corpusModalField}><span><CalendarDays size={15} />{t("Transaction Date")} *</span>
                <input type="date" value={receivedDate} onChange={event => setReceivedDate(event.target.value)} required aria-label={t("Transaction Date")} />
              </label>
            </div>
            <div className={styles.corpusCollectionStatus}>
              <span><span><CheckCircle2 size={18} />{t("Total Received")}</span><b>{moneyFromPaise(collectionPreviewReceived)}</b></span>
              <span><span><Hourglass size={18} />{t("Balance Pending")}</span><b>{moneyFromPaise(collectionPreviewBalance)}</b></span>
              <span><span><Target size={18} />{t("Completion")}</span><b>{collectionPreviewProgress.toFixed(1)}%</b>
                <i><i style={{ width: `${collectionPreviewProgress}%` }} /></i></span>
            </div>
            <div className={styles.corpusCollectionGrid}>
              <label className={styles.corpusModalField}><span><CreditCard size={15} />{t("Payment Method")} *</span>
                <select value={paymentMode} onChange={event => setPaymentMode(event.target.value)} aria-label={t("Payment Method")}>
                  <option value="bank_transfer">{t("Bank transfer")}</option><option value="upi">{t("UPI")}</option><option value="cash">{t("Cash")}</option>
                </select>
              </label>
              <label className={`${styles.corpusModalField} ${styles.corpusModalWide}`}><span><MessageSquare size={15} />{t("Remarks (optional)")}</span>
                <input maxLength={500} value={collectionRemarks} onChange={event => setCollectionRemarks(event.target.value)}
                  placeholder={t("e.g. First installment")} aria-label={t("Remarks (optional)")} />
              </label>
            </div>
            {noticeError && notice && <p className={styles.corpusModalError} role="alert">{notice}</p>}
            <footer className={styles.corpusModalActions}>
              <button type="button" className={styles.corpusCancelButton} onClick={closeCorpusEntry} disabled={savingCollection}>
                <CircleX size={16} />{t("Cancel")}
              </button>
              <div className={styles.corpusModalSaveActions}>
                {!editingCollectionId && <button type="submit" className={styles.corpusContinueButton} disabled={savingCollection}
                  onClick={() => { saveAndAddAnotherRef.current = true; }}>
                  <Plus size={16} />{savingCollection ? t("Saving…") : t("Save & Add Another")}
                </button>}
                <button type="submit" className={styles.corpusSaveButton} disabled={savingCollection}
                  onClick={() => { saveAndAddAnotherRef.current = false; }}>
                  <CheckCircle2 size={17} />{savingCollection ? t("Saving…") : t(editingCollectionId ? "Save Changes" : "Save & Close")}
                </button>
              </div>
            </footer>
          </ValidatedForm>}
          {corpusEntryMode === "collection" && !selectedFlat && <div className={styles.corpusNoFlatMessage} role="status">
            <p>{needsCorpusSettings
              ? configuredStandardFlatCount < 20
                ? t("Set a positive Corpus Fund rate in Settings and apply the apartment-flat seed migration to enable all 20 flats.")
                : t("Set a positive Corpus Fund rate and confirm flat areas in Settings before adding a collection.")
              : configuredStandardFlatCount < 20
                ? t("Apply supabase/migrations/20261212140000_seed_default_apartment_flats.sql to enable collections for every flat.")
                : t("All flats have received their configured Corpus Fund contribution for this month.")}</p>
            {needsCorpusSettings && <button type="button" className={styles.corpusSettingsShortcut} onClick={onOpenSettings}>{t("Open Settings")}</button>}
          </div>}
          {corpusEntryMode === "expense" && <ValidatedForm className={styles.corpusModalBody}
            onInvalidCapture={() => { saveAndAddAnotherRef.current = false; }} onSubmit={event => void saveCorpusExpense(event)}>
            <div className={styles.corpusCollectionGrid}>
              <label className={styles.corpusModalField}><span><Building2 size={15} />{t("Expense Category")} *</span>
                <select value={expenseCategory} onChange={event => setExpenseCategory(event.target.value as CorpusFundExpense["category"])} aria-label={t("Expense Category")}>
                  {corpusExpenseCategories.map(category => <option value={category.value} key={category.value}>{t(category.label)}</option>)}
                </select>
              </label>
              <label className={`${styles.corpusModalField} ${styles.corpusModalWide}`}><span><FileText size={15} />{t("Description / Work Details")} *</span>
                <input type="text" maxLength={200} value={expenseDescription}
                  onChange={event => setExpenseDescription(event.target.value)} required aria-label={t("Description / Work Details")} />
              </label>
              <label className={styles.corpusModalField}><span><Coins size={15} />{t("Amount (₹)")} *</span>
                <input type="number" min="0.01" step="0.01" inputMode="decimal" value={expenseAmount}
                  onChange={event => setExpenseAmount(event.target.value)} required aria-label={t("Amount (₹)")} />
              </label>
              <label className={styles.corpusModalField}><span><CalendarDays size={15} />{t("Expense Date")} *</span>
                <input type="date" value={expenseDate} onChange={event => setExpenseDate(event.target.value)} required aria-label={t("Expense Date")} />
              </label>
              <label className={styles.corpusModalField}><span><CreditCard size={15} />{t("Payment Method")} *</span>
                <select value={expensePaymentMode} onChange={event => setExpensePaymentMode(event.target.value)} aria-label={t("Payment Method")}>
                  <option value="bank_transfer">{t("Bank transfer")}</option><option value="upi">{t("UPI")}</option><option value="cash">{t("Cash")}</option>
                </select>
              </label>
            </div>
            <div className={styles.corpusPaymentNote}><Landmark size={17} />{t("This expense will be deducted from the available Corpus Fund balance.")}</div>
            {noticeError && notice && <p className={styles.corpusModalError} role="alert">{notice}</p>}
            <footer className={styles.corpusModalActions}>
              <button type="button" className={styles.corpusCancelButton} onClick={closeCorpusEntry} disabled={savingExpense}>
                <CircleX size={16} />{t("Cancel")}
              </button>
              <div className={styles.corpusModalSaveActions}>
                {!editingExpenseId && <button type="submit" className={styles.corpusContinueButton} disabled={savingExpense}
                  onClick={() => { saveAndAddAnotherRef.current = true; }}>
                  <Plus size={16} />{savingExpense ? t("Saving…") : t("Save & Add Another")}
                </button>}
                <button type="submit" className={styles.corpusSaveButton} disabled={savingExpense}
                  onClick={() => { saveAndAddAnotherRef.current = false; }}>
                  <CheckCircle2 size={17} />{savingExpense ? t("Saving…") : t(editingExpenseId ? "Save Changes" : "Save & Close")}
                </button>
              </div>
            </footer>
          </ValidatedForm>}
        </section>
      </div>}
      {deleteCorpusTarget && <div className={styles.corpusModalBackdrop} role="presentation"
        onMouseDown={event => {
          if (event.target === event.currentTarget && !deletingCorpusRecord) setDeleteCorpusTarget(null);
        }}>
        <section className={`${styles.corpusModal} ${styles.corpusDeleteModal}`} role="dialog" aria-modal="true"
          aria-labelledby="corpus-delete-title" onMouseDown={event => event.stopPropagation()}>
          <header className={styles.corpusModalHeader}>
            <Trash2 size={34} aria-hidden="true" />
            <div><h2 id="corpus-delete-title">{t("Delete Corpus Fund record?")}</h2>
              <p>{t("This record will be permanently removed from the Corpus Fund register.")}</p></div>
            <button type="button" onClick={() => setDeleteCorpusTarget(null)} aria-label={t("Close")} disabled={deletingCorpusRecord}>×</button>
          </header>
          <div className={styles.corpusDeleteBody}>
            <strong>{deleteCorpusTarget.description}</strong>
            {noticeError && notice && <p className={styles.corpusModalError} role="alert">{notice}</p>}
            <footer className={styles.corpusModalActions}>
              <button type="button" className={styles.corpusCancelButton}
                onClick={() => setDeleteCorpusTarget(null)} disabled={deletingCorpusRecord}>
                <CircleX size={16} />{t("Cancel")}
              </button>
              <button type="button" className={styles.corpusDeleteConfirmButton}
                onClick={() => void deleteCorpusRecord()} disabled={deletingCorpusRecord}>
                <Trash2 size={16} />{deletingCorpusRecord ? t("Deleting…") : t("Delete Record")}
              </button>
            </footer>
          </div>
        </section>
      </div>}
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
        setNotice(t(signInErrorMessage(signInError)));
        return;
      }
      setNotice("");
      await onRefresh();
    } catch (caught) {
      setNotice(t(signInErrorMessage(caught)));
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

  function showPaymentDialog(flat = displayFlats[0]?.number ?? "101") {
    setNotice("");
    setSelectedFlat(flat);
    setShowPaymentHistory(false);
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
    if (!window.confirm(t("Delete the unpaid maintenance bill for flat {flat} in {month}? Recorded payments cannot be deleted.", {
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
    if (cleanupConfirmation !== "CLEAR SUBMITTED MAINTENANCE" || clearingMaintenance) return;
    setClearingMaintenance(true);
    setCleanupError("");
    try {
      const result = await onClearUnverifiedMaintenance(cleanupConfirmation);
      const warnings = [result.storageCleanupWarning, result.refreshWarning].filter(Boolean).join(" ");
      setNotice([
        t("Cleanup complete: {payments} submitted payments and {bills} unpaid bills removed. Recorded receipts, flat names, and maintenance rates were preserved.", {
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
          <ValidatedForm className={styles.maintenanceSignIn} onSubmit={signIn}>
            <label className={styles.field}><span>{t("Email address")}</span><input name="email" type="email" autoComplete="username" required /></label>
            <label className={styles.field}><span>{t("Password")}</span><input name="password" type="password" autoComplete="current-password" required /></label>
            {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
            <button className={styles.primaryButton} type="submit">{t("Sign in")}</button>
          </ValidatedForm>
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
                  const hasPendingSubmission = !received && record.pendingPayments.length > 0;
                  const receiptLabel = received ? "Received" : hasPendingSubmission ? "Submitted" : "Yet to receive";
                  const statusClass = record.status === "paid" ? styles.maintenanceFlatPaid
                    : record.status === "partial" ? styles.maintenanceFlatPartial
                      : hasPendingSubmission ? styles.maintenanceFlatPartial
                        : record.status === "unpaid" ? styles.maintenanceFlatUnpaid : styles.maintenanceFlatNotBilled;
                  return <button
                    className={`${styles.maintenanceFlat} ${statusClass}`}
                    key={flat.number}
                    onClick={() => { setNotice(""); setSelectedFlat(flat.number); setShowPaymentHistory(false); }}
                    aria-label={`${t("Flat")} ${flat.number}: ${t(statusLabel)}; ${t(receiptLabel)}`}
                    title={t(receiptLabel)}
                  >
                    <strong>{flat.number}</strong>
                    {record.status === "paid" ? <CheckCircle2 size={15} aria-hidden="true" />
                      : record.status === "partial" ? <Clock3 size={14} aria-hidden="true" />
                        : hasPendingSubmission ? <Hourglass size={14} aria-hidden="true" />
                          : record.status === "unpaid" ? <CircleX size={15} aria-hidden="true" />
                            : <Minus size={13} aria-hidden="true" />}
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
              const hasPendingSubmission = !received && row.pendingPayments.length > 0;
              const receiptLabel = received ? "Received" : hasPendingSubmission ? "Submitted" : "Yet to receive";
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
                >{received ? <Check size={14} aria-hidden="true" /> : hasPendingSubmission ? <Hourglass size={13} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}</span></td>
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
            const hasPendingSubmission = !received && row.pendingPayments.length > 0;
            const canDeleteBill = !previewOnly && row.billed && row.paidToDatePaise === 0n && row.pendingPayments.length === 0;
            return <div className={styles.maintenanceMobileRecord} key={row.flat}>
              <button className={styles.maintenanceMobileRow} onClick={() => { setSelectedFlat(row.flat); setShowPaymentHistory(false); }}>
                <span><strong>{row.flat}</strong><small>{row.resident || "—"}</small></span>
                <span>{row.monthlyRatePaise !== null ? moneyFromPaise(row.monthlyRatePaise) : "—"}</span>
                <span
                  className={`${styles.maintenanceStatus} ${row.status === "paid" ? styles.maintenanceStatusPaid : row.status === "partial" ? styles.maintenanceStatusPartial : row.status === "unpaid" ? styles.maintenanceStatusUnpaid : styles.maintenanceStatusNotBilled}`}
                  role="img"
                  aria-label={t(received ? "Received" : hasPendingSubmission ? "Submitted" : "Yet to receive")}
                >{received ? <Check size={14} aria-hidden="true" /> : hasPendingSubmission ? <Hourglass size={13} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}</span>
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
          <button type="button" onClick={downloadLatestReceipt} disabled={!latestVerifiedPayment || loading}>
            <FileText size={19} /><span>{t("Download Receipts")}</span>
          </button>
          <button type="button" onClick={viewPreviousMonth} disabled={previousMonthValue < "2023-01"}>
            <CalendarDays size={19} /><span>{t("View Previous Months")}</span>
          </button>
          <button type="button" className={styles.maintenanceDestructiveAction} onClick={requestMaintenanceCleanup} disabled={previewOnly || loading || Boolean(error)}>
            <Trash2 size={19} /><span>{t("Clear submitted payments and unpaid bills")}<small>{t("All months · recorded receipts stay")}</small></span>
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
          <h2 id="maintenance-cleanup-title">{t("Clear submitted maintenance data?")}</h2>
          <p id="maintenance-cleanup-description">{t("This removes submitted payments and unpaid maintenance bills across all months. Recorded receipts, flat names, and maintenance rates are preserved.")}</p>
          <label className={styles.field}>
            <span>{t("Type CLEAR SUBMITTED MAINTENANCE to confirm.")}</span>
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
              disabled={clearingMaintenance || cleanupConfirmation !== "CLEAR SUBMITTED MAINTENANCE"}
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
        onTogglePaymentHistory={() => setShowPaymentHistory(value => !value)}
        records={records}
        previewOnly={previewOnly}
        loading={loading}
        onSave={onSave}
        onUpdateFlatDetails={onUpdateFlatDetails}
        onRefresh={onRefresh}
        authRequired={error?.status === 401}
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
  onTogglePaymentHistory,
  records,
  previewOnly,
  loading,
  onSave,
  onUpdateFlatDetails,
  onRefresh,
  authRequired,
  onGenerateReceipt,
  onDeletePendingPayment,
  onClose,
}: {
  flat: string;
  apartmentName: string;
  billingMonth: string;
  showPaymentHistory?: boolean;
  onTogglePaymentHistory: () => void;
  records: MaintenanceRecord[];
  previewOnly: boolean;
  loading: boolean;
  onSave: (payment: PaymentInput) => Promise<void>;
  onUpdateFlatDetails: (details: FlatDetailsInput) => Promise<void>;
  onRefresh: () => Promise<void>;
  authRequired: boolean;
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
  const displayedReceivedPaise = (record?.receivedPaise ?? 0n) + enteredPaymentPaise;
  const amountMovedFromPendingPaise = enteredPaymentPaise;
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
      setNotice(t("Randomized preview data is temporary and cannot be saved; Excel downloads are clearly marked as preview-only."));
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
        setNotice(t(signInErrorMessage(signInError)));
        return;
      }
      await onRefresh();
      setNotice(t("Signed in. Maintenance records are ready."));
    } catch (caught) {
      setNotice(t(signInErrorMessage(caught)));
    } finally {
      setSigningIn(false);
    }
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingPayment || savingFlatDetails) return;
    if (previewOnly) {
      setNotice(t("Randomized preview data is temporary and cannot be saved; Excel downloads are clearly marked as preview-only."));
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
      setNotice(t("Payment recorded. Maintenance totals, balances, and receipts have been updated."));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The payment could not be saved."));
    } finally {
      setSavingPayment(false);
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
    if (!window.confirm(t("Delete this submitted payment? Payments already recorded cannot be deleted here."))) return;
    setDeletingPaymentId(paymentId);
    setNotice("");
    try {
      const result = await onDeletePendingPayment(paymentId);
      const warnings = [result.storageCleanupWarning, result.refreshWarning].filter(Boolean).join(" ");
      setNotice([t("Submitted payment deleted."), warnings].filter(Boolean).join(" "));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The submitted payment could not be deleted."));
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
      {authRequired && <ValidatedForm className={styles.maintenanceDialogSignIn} onSubmit={signIn}>
        <p>{t("Admin sign in required to load and save maintenance records.")}</p>
        <label><span>{t("Email address")}</span><input name="email" type="email" autoComplete="username" required /></label>
        <label><span>{t("Password")}</span><input name="password" type="password" autoComplete="current-password" required /></label>
        {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
        <button type="submit" className={styles.primaryButton} disabled={signingIn}>{signingIn ? t("Signing in…") : t("Sign in")}</button>
      </ValidatedForm>}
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
      <ValidatedForm id="flat-maintenance-form" className={`${styles.formGrid} ${styles.dialogForm}`} onSubmit={submitPayment}>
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
      </ValidatedForm>
      {Boolean(record?.pendingPayments.length || record?.verifiedPayments.length) && <button
        type="button"
        className={styles.secondaryButton}
        aria-expanded={showPaymentHistory}
        aria-controls="maintenance-payment-history"
        onClick={onTogglePaymentHistory}
      >{t(showPaymentHistory ? "Hide payment history" : "View payment history")}</button>}
      {showPaymentHistory && <details id="maintenance-payment-history" className={styles.maintenanceDialogActions} open>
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
                    <td><span className={`${styles.maintenanceStatus} ${styles.maintenanceStatusPartial}`}>{t("Submitted")}</span></td>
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
    setNotice(t("Preview only: this staff payment was not recorded."));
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
          <ValidatedForm className={styles.expenseForm} onSubmit={submitStaffPayment}>
            <section className={styles.expenseStep}>
              <ExpenseStepHeading icon={Users} title="Staff Details" />
              <div className={styles.expenseTwoColumns}>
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
              </div>
            </section>
            <section className={styles.expenseStep}>
              <ExpenseStepHeading icon={CreditCard} title="Payment Details" />
              <div className={styles.expenseTwoColumns}>
                <label className={styles.field}><span>{t("Amount (₹)")}</span><input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} required /></label>
                <label className={styles.field}><span>{t("Payment date")}</span><input type="date" required /></label>
                <label className={styles.field}><span>{t("Payment mode")}</span><select defaultValue="bank"><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label>
                <label className={styles.field}><span>{t("Recipient acknowledgement")}</span><select defaultValue="received"><option value="received">{t("Acknowledged")}</option></select></label>
              </div>
            </section>
            <section className={`${styles.expenseStep} ${styles.expenseStepWide}`}>
              <ExpenseStepHeading icon={ReceiptText} title="Bill / Acknowledgement" />
              <label className={styles.uploadDropzone}><Upload size={24} /><strong>{t("Attach proof / acknowledgement")}</strong><small>{t("Drag & drop or click to select")}</small><small>{t("JPG, PNG or PDF · Max 10 MB")}</small><input type="file" aria-label={t("Attach proof / acknowledgement")} accept="image/*,application/pdf" capture="environment" /></label>
            </section>
            <div className={styles.expenseFormFooter}>
              <p>{t("Preview only: staff payment data is not connected to live storage.")}</p>
              <button className={styles.expenseSubmitButton} type="submit"><Check size={16} />{t("Record payment")}</button>
            </div>
          </ValidatedForm>
          {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
        </section>
      )}
      <section className={styles.card}>
        <div className={styles.cardHeading}><div><p className={styles.eyebrow}>{t("STAFF PAYMENT REGISTER")}</p><h2>{t("Salary and festival history")}</h2></div></div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr>{["Payment type", "Amount", "Payment date", "Payment status", "Acknowledgement"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
            <tbody>{payments.map(row => <tr key={row.type}>
              <td><strong>{t(row.type)}</strong></td><td>{inr(row.amount)}</td><td>{row.date}</td>
              <td><span className={`${styles.status} ${row.status === "Paid" ? styles.statusPaid : styles.statusPending}`}>{t(row.status)}</span></td>
              <td>{t(row.acknowledged ? "Acknowledged" : "Pending acknowledgement")}</td>
            </tr>)}
            {payments.length === 0 && <tr><td colSpan={5}>{t("No staff payment records have been saved.")}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className={styles.mobileRecords}>{payments.map(row => <article className={styles.recordCard} key={row.type}>
          <div className={styles.recordHeading}><strong>{t(row.type)}</strong><span className={`${styles.status} ${row.status === "Paid" ? styles.statusPaid : styles.statusPending}`}>{t(row.status)}</span></div>
          <div className={styles.recordGrid}><DataPoint label="Amount" value={inr(row.amount)} /><DataPoint label="Payment date" value={row.date} /><DataPoint label="Acknowledgement" value={t(row.acknowledged ? "Acknowledged" : "Pending acknowledgement")} /></div>
        </article>)}{payments.length === 0 && <p className={styles.emptyState}>{t("No staff payment records have been saved.")}</p>}</div>
        <p className={styles.footnote}>{t("Staff payment storage is not configured. Commitments are not counted as paid expenses.")}</p>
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
        <ValidatedForm className={styles.expenseForm} onSubmit={submitAmcPayment}>
          <section className={styles.expenseStep}>
            <ExpenseStepHeading icon={Wrench} title="Contract Details" />
            <label className={styles.field}><span>{t("Link contract")}</span>{items.length
              ? <select value={selectedContract} onChange={event => setSelectedContract(event.target.value)} required><option value="">{t("Select a contract")}</option>{items.map(item => <option key={item.name} value={item.name}>{t(item.name)}</option>)}</select>
              : <input name="contractName" placeholder={t("Enter contract name")} required />}</label>
          </section>
          <section className={styles.expenseStep}>
            <ExpenseStepHeading icon={CreditCard} title="Payment Details" />
            <div className={styles.expenseTwoColumns}>
              <label className={styles.field}><span>{t("Amount paid (₹)")}</span><input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} required /></label>
              <label className={styles.field}><span>{t("Payment date")}</span><input type="date" required /></label>
              <label className={styles.field}><span>{t("Payment mode")}</span><select defaultValue="bank"><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option></select></label>
            </div>
          </section>
          <section className={`${styles.expenseStep} ${styles.expenseStepWide}`}>
            <ExpenseStepHeading icon={ReceiptText} title="Bill / Invoice" />
            <label className={styles.uploadDropzone}><Upload size={24} /><strong>{t("Invoice / payment proof")}</strong><small>{t("Drag & drop or click to select")}</small><small>{t("JPG, PNG or PDF · Max 10 MB")}</small><input type="file" aria-label={t("Invoice / payment proof")} accept="image/*,application/pdf" capture="environment" /></label>
          </section>
          <div className={styles.expenseFormFooter}>
            <p>{t("Contract commitments and actual payments are tracked separately.")}</p>
            <button className={styles.expenseSubmitButton} type="submit"><Wallet size={16} />{t("Submit AMC payment")}</button>
          </div>
        </ValidatedForm>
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

function ExpenseWorkspace({
      initialAction,
      amcItems: contracts,
      expenseItems: rows,
      previewOnly,
}: {
      initialAction: string | null;
      amcItems: typeof amcItems;
      expenseItems: typeof expenseItems;
      previewOnly: boolean;
}) {
      const [activeSection, setActiveSection] = useState<ExpenseSection>(() =>
        initialAction === "salary" ? "staff" : initialAction === "amc" ? "amc" : "expenses",
      );
      return (
        <div className={styles.expenseWorkspace}>
          {(activeSection === "staff" || activeSection === "amc") && <ExpenseSectionTabs activeSection={activeSection} onSelect={setActiveSection} />}
          <section className={styles.expenseModulePanel} id="expense-module-panel" role="tabpanel" aria-labelledby={`expense-tab-${activeSection}`}>
            {activeSection === "expenses" || activeSection === "utilities" || activeSection === "other"
              ? <ExpenseModule initialAction={initialAction} amcItems={contracts} expenseItems={rows} previewOnly={previewOnly}
                sectionFilter={activeSection} onSectionChange={setActiveSection} />
              : activeSection === "staff"
                ? <StaffModule initialAction={initialAction === "salary" ? initialAction : null} payments={staffPayments} />
                : <AmcModule initialAction={initialAction === "amc" ? initialAction : null} items={contracts} />}
          </section>
        </div>
      );
}

type ExpenseSection = "expenses" | "staff" | "amc" | "utilities" | "other";
const expenseSectionTabs = [
  { id: "expenses", label: "All Expenses", icon: ReceiptText },
  { id: "staff", label: "Staff Payments", icon: Users },
  { id: "amc", label: "AMC & Services", icon: Wrench },
  { id: "utilities", label: "Utility Bills", icon: Zap },
  { id: "other", label: "Other Expenses", icon: MoreHorizontal },
] as const;

function ExpenseSectionTabs({
  activeSection,
  onSelect,
}: {
  activeSection: ExpenseSection;
  onSelect: (section: ExpenseSection) => void;
}) {
  const { t } = useLanguage();
  return <div className={styles.expenseSectionTabs} role="tablist" aria-label={t("Expenses module sections")}>
    {expenseSectionTabs.map(({ id, label, icon: Icon }) => (
      <button
        type="button"
        role="tab"
        aria-selected={activeSection === id}
        aria-controls="expense-module-panel"
        id={`expense-tab-${id}`}
        className={activeSection === id ? styles.expenseSectionTabActive : ""}
        key={id}
        onClick={() => onSelect(id)}
      >
        <Icon size={16} aria-hidden="true" />{t(label)}
      </button>
    ))}
  </div>;
}

function ExpenseModule({
  initialAction,
  amcItems: contracts,
  expenseItems: initialRows,
  previewOnly,
  sectionFilter,
  onSectionChange,
}: {
  initialAction: string | null;
  amcItems: typeof amcItems;
  expenseItems: typeof expenseItems;
  previewOnly: boolean;
  sectionFilter: ExpenseSection;
  onSectionChange: (section: ExpenseSection) => void;
}) {
  const { t } = useLanguage();
  const [rows, setRows] = useState(initialRows);
  const [expensesLoading, setExpensesLoading] = useState(!previewOnly);
  const [showExpenseForm, setShowExpenseForm] = useState(initialAction === "expense" || initialAction === "missing-bill" || initialAction === "water");
  const [selectedMonth, setSelectedMonth] = useState(currentLocalDate().slice(0, 7));
  const [search, setSearch] = useState("");
  const [editTarget, setEditTarget] = useState<ExpenseItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseItem | null>(null);
  const [editingExpense, setEditingExpense] = useState(false);
  const [deletingExpense, setDeletingExpense] = useState(false);
  const [editCategory, setEditCategory] = useState("Water Tanker");
  const [editDate, setEditDate] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [category, setCategory] = useState("Water Tanker");
  const [billAvailable, setBillAvailable] = useState("yes");
  const [files, setFiles] = useState<File[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [expenseDate, setExpenseDate] = useState(() => currentLocalDate());
  const [billDate, setBillDate] = useState("");
  const [salaryMonth, setSalaryMonth] = useState(() => currentLocalDate().slice(0, 7));
  const [paymentMode, setPaymentMode] = useState("upi");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [tankerCount, setTankerCount] = useState("1");
  const [tankerRateAmount, setTankerRateAmount] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [authRequired, setAuthRequired] = useState(false);
  const categoryNeedsStaff = category === "Staff Salary" || category === "Festival Mamulu";
  const categoryNeedsContract = category === "AMC Payment";
  const tankerTotalPaise = calculateTankerTotal(tankerRateAmount, tankerCount);
  const amountPaise = category === "Water Tanker"
    ? tankerRateAmount.trim() ? tankerTotalPaise : parseRupeesToPaise(expenseAmount)
    : parseRupeesToPaise(expenseAmount);
  const totalAmountValue = category === "Water Tanker" && tankerTotalPaise !== null
    ? paiseInputValue(tankerTotalPaise).replace(/,/g, "")
    : expenseAmount;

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
      setNotice(t("Preview only: expense was not saved or uploaded."));
      return;
    }
    if (amountPaise === null || amountPaise <= 0n) {
      setNotice(t("Enter a valid expense amount using up to two decimal places."));
      return;
    }

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const requestKey = idempotencyKey || crypto.randomUUID();
    form.set("category", category);
    form.set("amountPaise", amountPaise.toString());
    form.set("billAvailable", billAvailable);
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
      setExpenseDate(currentLocalDate());
      setBillDate("");
      setSalaryMonth(currentLocalDate().slice(0, 7));
      setPaymentMode("upi");
      setExpenseAmount("");
      setTankerCount("1");
      setTankerRateAmount("");
      setIdempotencyKey("");
      setShowExpenseForm(false);
      const refreshError = await refreshExpenses();
      setNotice([
        t("Expense saved to records."),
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
        setNotice(t(signInErrorMessage(error)));
        return;
      }
      setAuthRequired(false);
      const refreshError = await refreshExpenses();
      setNotice([t("Signed in. Save the expense again to continue."), refreshError].filter(Boolean).join(" "));
    } catch (caught) {
      setNotice(t(signInErrorMessage(caught)));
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

  function beginExpenseEdit(item: ExpenseItem) {
    setEditTarget(item);
    setEditCategory(item.category);
    setEditDate(item.dateIso);
    setEditAmount(paiseInputValue(item.amountPaise));
    setEditDescription(item.description);
    setNotice("");
  }

  function openExpenseForm(nextCategory?: string) {
    if (nextCategory) setCategory(nextCategory);
    setExpenseDate(currentLocalDate());
    setSalaryMonth(currentLocalDate().slice(0, 7));
    setPaymentMode("upi");
    setShowExpenseForm(true);
  }

  async function submitExpenseEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editTarget || editingExpense) return;
    const updatedAmountPaise = parseRupeesToPaise(editAmount);
    if (updatedAmountPaise === null || updatedAmountPaise <= 0n) {
      setNotice(t("Enter a valid expense amount using up to two decimal places."));
      return;
    }

    setEditingExpense(true);
    setNotice("");
    try {
      await updateExpense({
        expenseId: editTarget.id,
        category: editCategory,
        expenseDate: editDate,
        amountPaise: updatedAmountPaise.toString(),
        description: editDescription,
      });
      setEditTarget(null);
      const refreshError = await refreshExpenses();
      setNotice([t("Expense updated."), refreshError].filter(Boolean).join(" "));
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : t("The expense could not be updated."));
    } finally {
      setEditingExpense(false);
    }
  }

  const monthExpenses = rows.filter(item => item.dateIso.startsWith(selectedMonth));
  const sectionExpenses = sectionFilter === "utilities"
    ? monthExpenses.filter(item => item.categoryCode === "water_tanker" || item.categoryCode === "electricity")
    : sectionFilter === "other"
      ? monthExpenses.filter(item => item.categoryCode === "repairs" || item.categoryCode === "other")
      : monthExpenses;
  const visibleExpenses = sectionExpenses.filter(item =>
    `${item.category} ${item.description}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const monthTotalPaise = monthExpenses.reduce((total, item) => total + item.amountPaise, 0n);
  const sectionTotalPaise = sectionExpenses.reduce((total, item) => total + item.amountPaise, 0n);
  const staffTotalPaise = monthExpenses
    .filter(item => item.categoryCode === "staff_salary" || item.categoryCode === "festival_mamulu")
    .reduce((total, item) => total + item.amountPaise, 0n);
  const amcTotalPaise = monthExpenses
    .filter(item => item.categoryCode === "amc")
    .reduce((total, item) => total + item.amountPaise, 0n);
  const sortedExpenseDates = monthExpenses.map(item => item.dateIso).sort();
  const latestExpenseDate = sortedExpenseDates[sortedExpenseDates.length - 1];

  return (
    <>
      {!showExpenseForm ? <ExpenseDashboard
        expenses={visibleExpenses}
        categoryExpenses={monthExpenses}
        selectedSection={sectionFilter}
        registerTotal={sectionTotalPaise}
        onSectionChange={onSectionChange}
        month={selectedMonth}
        onMonthChange={setSelectedMonth}
        search={search}
        onSearchChange={setSearch}
        loading={expensesLoading}
        monthlyTotal={monthTotalPaise}
        staffTotal={staffTotalPaise}
        amcTotal={amcTotalPaise}
        transactionCount={monthExpenses.length}
        latestExpenseDate={latestExpenseDate ?? null}
        onAdd={() => openExpenseForm()}
        onQuickAdd={openExpenseForm}
        onEdit={beginExpenseEdit}
        onDelete={item => setDeleteTarget(item)}
      /> : <>
      <div className={styles.expenseBreadcrumb}><button type="button" onClick={() => setShowExpenseForm(false)}>{t("All Expenses")}</button><ChevronRight size={14} /><strong>{t("Add New Expense")}</strong></div>
      <div className={styles.expensePageHeading}>
        <span className={styles.expensePageIcon}><ReceiptText size={24} /></span>
        <div><h1>{t("Add New Expense (with Bill)")}</h1><p>{t("Record any apartment expense and upload the bill for transparency.")}</p></div>
      </div>
      {authRequired && <section className={styles.maintenanceNotice}>
        <h2>{t("Admin sign in required")}</h2>
        <p>{t("Sign in with an authorized apartment account to save expenses.")}</p>
        <ValidatedForm className={styles.maintenanceSignIn} onSubmit={signIn}>
          <label className={styles.field}><span>{t("Email address")}</span><input name="email" type="email" autoComplete="username" required /></label>
          <label className={styles.field}><span>{t("Password")}</span><input name="password" type="password" autoComplete="current-password" required /></label>
          <button className={styles.primaryButton} type="submit">{t("Sign in")}</button>
        </ValidatedForm>
      </section>}
      <ValidatedForm className={styles.expenseForm} onSubmit={submitExpense}>
        <fieldset className={`${styles.expenseStep} ${styles.expenseStepWide} ${styles.expenseCategoryPicker}`}>
          <legend>{t("Select Expense Category")}</legend>
          <div className={styles.expenseCategoryGrid}>
            {expenseCategoryChoices.map(({ value, label, icon: Icon, tone }) => (
              <label className={`${styles.expenseCategoryCard} ${styles[`expenseCategory${tone}`]} ${category === value || (category === "Festival Mamulu" && value === "Staff Salary") ? styles.expenseCategorySelected : ""}`} key={value}>
                <input type="radio" name="expenseCategoryChoice" value={value} checked={category === value || (category === "Festival Mamulu" && value === "Staff Salary")} onChange={() => setCategory(value)} required />
                <Icon size={23} aria-hidden="true" />
                <span>{label === "Salary (Watchman / Staff)" ? <>{t("Salary")}<small>{t("Watchman / Staff")}</small></> : label}</span>
                <CheckCircle2 className={styles.expenseCategoryCheck} size={16} aria-hidden="true" />
              </label>
            ))}
          </div>
        </fieldset>

        <section className={styles.expenseStep}>
          <ExpenseStepHeading icon={FileText} title="Expense Details" />
          <div className={styles.expenseTwoColumns}>
            <label className={styles.field}><span className={styles.expenseIconLabel}><ReceiptText size={13} aria-hidden="true" />{t("Expense category")} <b className={styles.required}>*</b></span><select aria-label={t("Expense category")} value={category} onChange={event => setCategory(event.target.value)} required>
              {["Water Tanker", "Electricity", "Staff Salary", "Festival Mamulu", "AMC Payment", "Repairs", "Other"].map(option => <option value={option} key={option}>{t(option)}</option>)}
            </select></label>
            <label className={styles.field}><span className={styles.expenseIconLabel}><CalendarDays size={13} aria-hidden="true" />{t("Expense date")} <b className={styles.required}>*</b></span><input name="expenseDate" type="date" value={expenseDate} onChange={event => setExpenseDate(event.target.value)} required /></label>
          </div>
          {(category === "Water Tanker" || categoryNeedsStaff || categoryNeedsContract) && (
            <div className={`${styles.expenseCategoryDetails} ${category === "Water Tanker" ? styles.expenseTankerDetails : ""}`}>
              {category === "Water Tanker" && <>
                <ExpenseStepHeading icon={Droplet} title="Water Tanker Details" />
                <div className={styles.expenseThreeColumns}>
                <label className={styles.field}><span className={styles.expenseIconLabel}><Droplet size={13} aria-hidden="true" />{t("Quantity (litres)")} <b className={styles.required}>*</b></span><input name="tankerQuantity" type="number" min="1" max="99999999.99" step="1" placeholder={t("Litres")} required /></label>
                <label className={styles.field}><span className={styles.expenseIconLabel}><Truck size={13} aria-hidden="true" />{t("Number of tankers")} <b className={styles.required}>*</b></span><input name="tankerCount" type="number" min="1" max="10000" step="1" value={tankerCount} onChange={event => setTankerCount(event.target.value)} required /></label>
                <label className={styles.field}><span className={styles.expenseIconLabel}><Wallet size={13} aria-hidden="true" />{t("Rate per tanker (₹)")}</span><input name="tankerRate" type="number" min="0.01" step="0.01" value={tankerRateAmount} onChange={event => setTankerRateAmount(event.target.value)} placeholder="0.00" /></label>
                </div>
              </>}
              {categoryNeedsStaff && <div className={styles.expenseTwoColumns}>
                <label className={styles.field}><span className={styles.expenseIconLabel}><Users size={13} aria-hidden="true" />{t("Staff member / recipient")} <b className={styles.required}>*</b></span><input name="staffName" placeholder={t("Enter staff member")} required /></label>
                <label className={styles.field}><span className={styles.expenseIconLabel}>{category === "Festival Mamulu" ? <Gift size={13} aria-hidden="true" /> : <CalendarDays size={13} aria-hidden="true" />}{t(category === "Festival Mamulu" ? "Applicable festival" : "Salary month")} <b className={styles.required}>*</b></span>
                  {category === "Festival Mamulu"
                    ? <select name="festivalName" defaultValue="Diwali"><option value="Dasara">Dasara</option><option value="Diwali">Diwali</option><option value="Sankranti">Sankranti</option><option value="Ugadi">Ugadi</option><option value="Other">{t("Other")}</option></select>
                    : <input name="salaryMonth" type="month" value={salaryMonth} onChange={event => setSalaryMonth(event.target.value)} required />}
                </label>
              </div>}
              {categoryNeedsContract && <div className={styles.expenseTwoColumns}><label className={styles.field}><span>{t("Link AMC contract")} <b className={styles.required}>*</b></span>{contracts.length
                ? <select name="contractName" defaultValue="" required><option value="">{t("Select a contract")}</option>{contracts.map(item => <option value={item.name} key={item.name}>{t(item.name)}</option>)}</select>
                : <input name="contractName" placeholder={t("Enter contract name")} required />}</label></div>}
            </div>
          )}
          <label className={`${styles.field} ${styles.expenseAmountField}`}><span><Wallet size={15} aria-hidden="true" />{t("Total Amount (₹)")} <b className={styles.required}>*</b></span><input type="number" min="0.01" step="0.01" value={totalAmountValue} onChange={event => setExpenseAmount(event.target.value)} placeholder="0.00" readOnly={category === "Water Tanker" && tankerTotalPaise !== null} required /></label>
        </section>

        <section className={styles.expenseStep}>
          <ExpenseStepHeading icon={CreditCard} title="Payment Details" />
          <div className={styles.expenseTwoColumns}>
            <label className={styles.field}><span className={styles.expenseIconLabel}><Users size={13} aria-hidden="true" />{t("Paid to / Vendor")} <b className={styles.required}>*</b></span><input name="recipient" maxLength={160} aria-label={category === "Water Tanker" ? t("Tanker supplier") : t("Paid to / Vendor")} placeholder={t("Enter vendor or recipient")} required /></label>
            <fieldset className={styles.expensePaymentMethod} disabled={saving}>
              <legend><span className={styles.expenseIconLabel}><CreditCard size={13} aria-hidden="true" />{t("Payment mode")} <b className={styles.required}>*</b></span></legend>
              <div className={styles.expensePaymentOptions}>
                {expensePaymentChoices.map(({ value, label, icon: Icon }) => (
                  <label className={`${styles.expensePaymentOption} ${paymentMode === value ? styles.expensePaymentOptionSelected : ""}`} key={value}>
                    <input type="radio" name="paymentMode" value={value} checked={paymentMode === value} onChange={() => setPaymentMode(value)} required />
                    <Icon size={17} aria-hidden="true" />
                    <span>{t(label)}</span>
                    {paymentMode === value && <Check className={styles.expensePaymentOptionCheck} size={10} aria-hidden="true" />}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <input type="hidden" name="accountReference" value={paymentMode === "cash" ? "cash" : "bank"} />
        </section>

        <section className={styles.expenseStep}>
          <ExpenseStepHeading icon={ReceiptText} title="Bill / Invoice" />
          <fieldset className={styles.expenseBillChoice}><legend>{t("Is a bill available?")} <b className={styles.required}>*</b></legend>
            <label><input type="radio" name="bill-availability" value="yes" checked={billAvailable === "yes"} onChange={() => setBillAvailable("yes")} />{t("Yes")} ({t("Upload Bill")})</label>
            <label><input type="radio" name="bill-availability" value="no" checked={billAvailable === "no"} onChange={() => setBillAvailable("no")} />{t("No")} ({t("Use Payment Voucher")})</label>
          </fieldset>
          {billAvailable === "yes" ? (
            <div className={styles.expenseBillContent}>
              <div className={styles.expenseDocumentGrid}>
                <label className={styles.field}><span className={styles.expenseIconLabel}><CalendarDays size={13} aria-hidden="true" />{t("Bill date")}</span><input name="billDate" type="date" value={billDate} onChange={event => setBillDate(event.target.value)} /></label>
              </div>
              <div className={styles.expenseUploadRow}>
                <label className={styles.uploadDropzone} onDragOver={event => event.preventDefault()} onDrop={event => {
                  event.preventDefault();
                  const input = event.currentTarget.querySelector<HTMLInputElement>('input[type="file"]');
                  if (input) {
                    input.files = event.dataTransfer.files;
                    input.dispatchEvent(new Event("input", { bubbles: true }));
                  }
                  setFiles(Array.from(event.dataTransfer.files));
                }}><Upload size={25} /><strong>{t("Upload Bill / Invoice")}</strong><small>{t("Drag & drop or click to select")}</small><small>{t("JPG, PNG or PDF · Max 10 MB")}</small><input name="attachments" type="file" aria-label={t("Upload Bill / Invoice")} accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" multiple required onChange={event => setFiles(Array.from(event.target.files ?? []))} /></label>
                <div className={styles.expenseUploadInfo}>
                  <p><CheckCircle2 size={14} />{t("Upload clear bill (Photo or PDF)")}</p>
                  <p><CheckCircle2 size={14} />{t("Supports JPG, PNG, PDF")}</p>
                  <p><CheckCircle2 size={14} />{t("Max file size: 10 MB")}</p>
                </div>
              </div>
              <div className={styles.attachmentPreview}>
                {files.length ? files.map((file, index) => <div className={styles.attachmentItem} key={`${file.name}-${index}`}><FileText size={18} /><span><b>{file.name}</b><small>{(file.size / (1024 * 1024)).toFixed(1)} MB · {t("Attached locally")}</small></span><button type="button" aria-label={`${t("Remove attachment")} ${file.name}`} onClick={() => setFiles(current => current.filter((_, fileIndex) => fileIndex !== index))}><Trash2 size={15} /></button></div>)
                  : <p>{t("No file is uploaded or saved in this design preview.")}</p>}
              </div>
            </div>
          ) : (
            <div className={styles.voucherDetails}>
              <label className={styles.field}><span>{t("Reason no formal bill is available")} <b className={styles.required}>*</b></span><textarea name="noBillReason" rows={2} placeholder={t("Required for an internal payment voucher")} required /></label>
              <label className={`${styles.field} ${styles.checkField}`}><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} required /><span>{t("Recipient acknowledgement received")}</span></label>
              <div className={styles.voucherNotice}><FileText size={17} /><p>{t("An internal payment voucher is not an invoice. Enter a reason and recipient acknowledgement; no fake bill will be created.")}</p></div>
            </div>
          )}
        </section>

        <div className={styles.expenseFormFooter}>
          <button type="button" className={styles.expenseCancelButton} onClick={() => { setExpenseDate(currentLocalDate()); setShowExpenseForm(false); }}><ArrowLeft size={15} />{t("Cancel")}</button>
          <div><button type="submit" className={styles.expenseSubmitButton} disabled={saving}><CheckCircle2 size={16} />{saving ? t("Saving…") : t("Save Expense")}</button></div>
        </div>
        {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
      </ValidatedForm>
      </>}
      {!showExpenseForm && notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
      {editTarget && <div className={styles.dialogBackdrop}>
        <ValidatedForm className={styles.dialog} onSubmit={submitExpenseEdit} aria-labelledby="expense-edit-title">
          <h2 id="expense-edit-title">{t("Edit expense")}</h2>
          <label className={styles.field}><span>{t("Expense category")}</span><select value={editCategory} onChange={event => setEditCategory(event.target.value)}>
            {["Water Tanker", "Electricity", "Staff Salary", "Festival Mamulu", "AMC Payment", "Repairs", "Other"].map(option => <option value={option} key={option}>{t(option)}</option>)}
          </select></label>
          <label className={styles.field}><span>{t("Expense date")}</span><input type="date" value={editDate} onChange={event => setEditDate(event.target.value)} required /></label>
          <label className={styles.field}><span>{t("Expense amount (₹)")}</span><input type="text" inputMode="decimal" value={editAmount} onChange={event => setEditAmount(event.target.value)} required /></label>
          <label className={styles.field}><span>{t("Expense description")}</span><textarea rows={3} value={editDescription} onChange={event => setEditDescription(event.target.value)} required /></label>
          {notice && <p className={styles.inlineNotice} role="status">{notice}</p>}
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondaryButton} disabled={editingExpense} onClick={() => setEditTarget(null)}>{t("Cancel")}</button>
            <button type="submit" className={styles.primaryButton} disabled={editingExpense}>{editingExpense ? t("Saving…") : t("Save changes")}</button>
          </div>
        </ValidatedForm>
      </div>}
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

function ExpenseDashboard({
  expenses,
  categoryExpenses,
  selectedSection,
  registerTotal,
  onSectionChange,
  month,
  onMonthChange,
  search,
  onSearchChange,
  loading,
  monthlyTotal,
  staffTotal,
  amcTotal,
  transactionCount,
  latestExpenseDate,
  onAdd,
  onQuickAdd,
  onEdit,
  onDelete,
}: {
  expenses: ExpenseItem[];
  categoryExpenses: ExpenseItem[];
  selectedSection: ExpenseSection;
  registerTotal: bigint;
  onSectionChange: (section: ExpenseSection) => void;
  month: string;
  onMonthChange: (month: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  loading: boolean;
  monthlyTotal: bigint;
  staffTotal: bigint;
  amcTotal: bigint;
  transactionCount: number;
  latestExpenseDate: string | null;
  onAdd: () => void;
  onQuickAdd: (category: string) => void;
  onEdit: (item: ExpenseItem) => void;
  onDelete: (item: ExpenseItem) => void;
}) {
  const { t } = useLanguage();
  const quickCategories = [
    { label: "Water Tanker", category: "Water Tanker", icon: Droplet, tone: styles.expenseQuickBlue },
    { label: "Watchman Salary", category: "Staff Salary", icon: Users, tone: styles.expenseQuickPurple },
    { label: "Electricity", category: "Electricity", icon: Zap, tone: styles.expenseQuickGold },
    { label: "AMC / Service", category: "AMC Payment", icon: Wrench, tone: styles.expenseQuickGreen },
    { label: "Housekeeping", category: "Other", icon: Sparkles, tone: styles.expenseQuickGold },
    { label: "Building Works", category: "Other", icon: Building2, tone: styles.expenseQuickSlate },
    { label: "Festival / Events", category: "Festival Mamulu", icon: Gift, tone: styles.expenseQuickRed },
    { label: "Other Expense", category: "Other", icon: MoreHorizontal, tone: styles.expenseQuickSlate },
  ];

  function categoryBadge(item: ExpenseItem) {
    const badgeStyle = item.categoryCode === "water_tanker" ? styles.expenseCategoryWater
      : item.categoryCode === "staff_salary" || item.categoryCode === "festival_mamulu" ? styles.expenseCategoryStaff
        : item.categoryCode === "electricity" ? styles.expenseCategoryElectricity
          : item.categoryCode === "amc" ? styles.expenseCategoryAmc : styles.expenseCategoryOther;
    const Icon = item.categoryCode === "water_tanker" ? Droplet
      : item.categoryCode === "staff_salary" || item.categoryCode === "festival_mamulu" ? Users
        : item.categoryCode === "electricity" ? Zap
          : item.categoryCode === "amc" ? Wrench : FileText;
    return <span className={`${styles.expenseCategoryBadge} ${badgeStyle}`}><Icon size={12} />{t(item.category)}</span>;
  }

  const displayDate = (date: string | null) => date
    ? new Date(`${date}T00:00:00`).toLocaleDateString("en-GB")
    : "—";
  const [selectedYear = "", selectedMonth = ""] = month.split("-");
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: Math.max(1, currentYear - 2022) }, (_, index) => String(2023 + index));
  if (selectedYear && !years.includes(selectedYear)) years.unshift(selectedYear);
  const categoryAmounts = { amc: 0n, staff: 0n, utilities: 0n, maintenance: 0n, others: 0n };
  for (const expense of categoryExpenses) {
    if (expense.categoryCode === "amc") categoryAmounts.amc += expense.amountPaise;
    else if (expense.categoryCode === "staff_salary" || expense.categoryCode === "festival_mamulu") categoryAmounts.staff += expense.amountPaise;
    else if (expense.categoryCode === "water_tanker" || expense.categoryCode === "electricity") categoryAmounts.utilities += expense.amountPaise;
    else if (expense.categoryCode === "repairs") categoryAmounts.maintenance += expense.amountPaise;
    else categoryAmounts.others += expense.amountPaise;
  }
  const categories = [
    { label: "AMC & Services", amount: categoryAmounts.amc, color: "#168bfa" },
    { label: "Staff Payments", amount: categoryAmounts.staff, color: "#21bc32" },
    { label: "Utility Bills", amount: categoryAmounts.utilities, color: "#ffb800" },
    { label: "Maintenance", amount: categoryAmounts.maintenance, color: "#a92cf4" },
    { label: "Others", amount: categoryAmounts.others, color: "#a8b3bf" },
  ];
  const groupedOtherTotal = categoryAmounts.maintenance + categoryAmounts.others;
  let chartPosition = 0;
  const chartStops = categories.map((category, index) => {
    const start = chartPosition / 100;
    chartPosition += monthlyTotal > 0n ? Number(category.amount * 10000n / monthlyTotal) : 0;
    const end = index === categories.length - 1 ? 100 : chartPosition / 100;
    return `${category.color} ${start}% ${end}%`;
  });
  const categoryChartStyle = {
    background: monthlyTotal > 0n
      ? `conic-gradient(${chartStops.join(", ")})`
      : "conic-gradient(#e7edf0 0% 100%)",
  };

  return <div className={styles.expenseDashboard}>
    <header className={styles.expenseDashHeading}>
      <span className={styles.expenseDashIcon}><FileText size={34} aria-hidden="true" /></span>
      <div><h1>{t("Expenses & Bills")}</h1><p>{t("Track all expenses, staff payments and AMC in one place.")}</p></div>
      <div className={styles.expenseDashPeriod}>
        <label><CalendarDays size={16} /><select aria-label={t("Select Month")} value={selectedMonth}
          onChange={event => onMonthChange(`${selectedYear}-${event.target.value}`)}>
          {maintenanceMonthNames.map((name, index) => <option value={String(index + 1).padStart(2, "0")} key={name}>{t(name)}</option>)}
        </select></label>
        <label><select aria-label={t("Select Year")} value={selectedYear}
          onChange={event => onMonthChange(`${event.target.value}-${selectedMonth}`)}>
          {years.map(year => <option value={year} key={year}>{year}</option>)}
        </select></label>
      </div>
    </header>
    <ExpenseSectionTabs activeSection={selectedSection} onSelect={onSectionChange} />
    <div className={styles.expenseSummaryGrid}>
      {[
        { label: "Total Expenses", amount: monthlyTotal, icon: Layers, style: styles.expenseSummaryMonthly },
        { label: "Staff Payments", amount: staffTotal, icon: Users, style: styles.expenseSummaryStaff },
        { label: "Utility Bills", amount: categoryAmounts.utilities, icon: Zap, style: styles.expenseSummaryUtilities },
        { label: "AMC & Services", amount: amcTotal, icon: Wrench, style: styles.expenseSummaryAmc },
        { label: "Other Expenses", amount: groupedOtherTotal, icon: Coins, style: styles.expenseSummaryOther },
      ].map(({ label, amount, icon: Icon, style }) => (
        <article className={`${styles.expenseSummaryCard} ${style}`} key={label}>
          <Icon size={26} aria-hidden="true" />
          <div><span>{t(label)}</span><strong>{loading ? "…" : moneyFromPaise(amount)}</strong></div>
        </article>
      ))}
    </div>

    <div className={styles.expenseDashboardToolbar}>
      <label className={styles.expenseDashboardSearch}><Search size={16} /><input type="search" aria-label={t("Search expense")} placeholder={t("Search expense…")} value={search} onChange={event => onSearchChange(event.target.value)} /></label>
      <button type="button" className={styles.primaryButton} onClick={onAdd}><Plus size={17} />{t("Add Expense")}</button>
    </div>

    <div className={styles.expenseDashboardBottom}>
      <section className={`${styles.card} ${styles.expenseQuickAdd}`}>
        <div className={styles.cardHeading}><div><h2>{t("Expense Categories")} <small>({t("Quick Add")})</small></h2></div></div>
        <div className={styles.expenseQuickGrid}>
          {quickCategories.map(({ label, category, icon: Icon, tone }) => <button type="button" className={`${styles.expenseQuickButton} ${tone}`} key={label} onClick={() => onQuickAdd(category)}>
            <Icon size={17} /><span>{t(label)}</span>
          </button>)}
        </div>
      </section>
      <section className={`${styles.card} ${styles.expenseSummaryDetails}`}>
        <div className={styles.cardHeading}><div><h2>{t("This Month Summary")}</h2></div></div>
        <div className={styles.expenseSummaryLine}><span>{t("Total Expenses")}</span><strong>{loading ? "…" : moneyFromPaise(monthlyTotal)}</strong></div>
        <div className={styles.expenseSummaryLine}><span>{t("No. of Transactions")}</span><strong>{loading ? "…" : transactionCount}</strong></div>
        <div className={styles.expenseSummaryLine}><span>{t("Last Expense Date")}</span><strong>{displayDate(latestExpenseDate)}</strong></div>
      </section>
    </div>

    <section className={`${styles.card} ${styles.expenseCategoryBreakdown}`} aria-labelledby="expense-category-heading">
      <div className={styles.cardHeading}><div><h2 id="expense-category-heading">{t("Expense by Category")}</h2></div></div>
      <div className={styles.expenseCategoryChart}>
        <div className={styles.expenseDonut} style={categoryChartStyle} role="img" aria-label={`${t("Expense by Category")}: ${moneyFromPaise(monthlyTotal)}`}>
          <div><strong>{loading ? "…" : moneyFromPaise(monthlyTotal)}</strong><span>{t("Total")}</span></div>
        </div>
        <ul className={styles.expenseCategoryLegend}>
          {categories.map(category => {
            const percentage = monthlyTotal > 0n
              ? Number((category.amount * 100n + monthlyTotal / 2n) / monthlyTotal)
              : 0;
            return <li key={category.label}>
              <i style={{ backgroundColor: category.color }} />
              <span>{t(category.label)}</span>
              <small>{percentage}%</small>
              <strong>{moneyFromPaise(category.amount)}</strong>
            </li>;
          })}
        </ul>
      </div>
    </section>

    <section className={`${styles.card} ${styles.expenseRegisterPanel}`}>
      <div className={`${styles.cardHeading} ${styles.expenseRegisterHeading}`}>
        <div><h2>{t("Expense Register")} <small>({new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" })})</small></h2></div>
      </div>
      <div className={styles.expenseRegisterTableWrap}>
        <table className={styles.expenseRegisterTable}>
          <thead><tr>{["S.No.", "Date", "Expense Name", "Category", "Amount (₹)", "Bill", "Action"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
          <tbody>
            {expenses.map((item, index) => <tr key={item.id}>
              <td>{index + 1}</td>
              <td className={styles.expenseDateColumn}>{item.date}</td>
              <td>{t(item.description)}</td>
              <td>{categoryBadge(item)}</td>
              <td>{moneyFromPaise(item.amountPaise)}</td>
              <td className={styles.expenseBillColumn}>{t(item.document)}</td>
              <td className={styles.expenseActionColumn}><span className={styles.expenseActionButtons}>
                {item.canEdit && <button type="button" className={styles.maintenanceDeleteButton} aria-label={t("Edit expense {category}", { category: t(item.category) })} title={t("Edit expense")} onClick={() => onEdit(item)}><Pencil size={14} /></button>}
                {item.canDelete && <button type="button" className={styles.maintenanceDeleteButton} aria-label={t("Delete expense {category}", { category: t(item.category) })} title={t("Delete expense")} onClick={() => onDelete(item)}><Trash2 size={14} /></button>}
              </span></td>
            </tr>)}
            {!expenses.length && <tr><td className={styles.expenseTableEmpty} colSpan={7}>{loading ? t("Loading saved expenses…") : t("No expense records have been saved for this month.")}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className={styles.expenseMobileRecords}>
        {expenses.map(item => <article key={item.id} className={styles.expenseMobileRecord}>
          <div className={styles.expenseMobileRecordHeading}><strong>{t(item.description)}</strong><b>{moneyFromPaise(item.amountPaise)}</b></div>
          <div className={styles.expenseMobileRecordMeta}>{categoryBadge(item)}<span>{item.date}</span></div>
          <div className={styles.expenseMobileRecordFooter}><span>{t(item.document)}</span><span className={styles.expenseActionButtons}>
            {item.canEdit && <button type="button" className={styles.maintenanceDeleteButton} aria-label={t("Edit expense {category}", { category: t(item.category) })} title={t("Edit expense")} onClick={() => onEdit(item)}><Pencil size={14} /></button>}
            {item.canDelete && <button type="button" className={styles.maintenanceDeleteButton} aria-label={t("Delete expense {category}", { category: t(item.category) })} title={t("Delete expense")} onClick={() => onDelete(item)}><Trash2 size={14} /></button>}
          </span></div>
        </article>)}
        {!expenses.length && <p className={styles.expenseTableEmpty}>{loading ? t("Loading saved expenses…") : t("No expense records have been saved for this month.")}</p>}
      </div>
      <div className={styles.expenseRegisterFooter}>
        <button type="button" onClick={() => { onSearchChange(""); onSectionChange("expenses"); }}>{t("View All Expenses")}<ArrowRight size={17} /></button>
        <i aria-hidden="true" />
        <strong>{t("Total")}: {loading ? "…" : moneyFromPaise(registerTotal)}</strong>
      </div>
    </section>

  </div>;
}

function ExpenseStepHeading({ icon: Icon, title, subtitle }: { icon: LucideIcon; title: string; subtitle?: string }) {
  const { t } = useLanguage();
  return <h2 className={styles.expenseStepHeading}><Icon size={20} aria-hidden="true" /><b>{t(title)}</b>{subtitle && <small>{t(subtitle)}</small>}</h2>;
}

function PublicExpenseModule({ expenseItems: rows }: { expenseItems: typeof expenseItems }) {
  const { t } = useLanguage();
  const [preview, setPreview] = useState("");
  return <>
    <PageHeading
      eyebrow="PUBLIC PAGE"
      title="Public Expenditure Register"
      description="Published, sanitized expense records are shown here."
    />
    <div className={styles.publicNotice}><ShieldCheck size={19} /><p>{t("Original invoices, signatures, bank details, private payment proofs, and resident-level dues remain private.")}</p></div>
    <ExpenseRows title="Published expenses" showViewAction onView={setPreview} items={rows} />
    <div className={styles.featureBar}><span><FileCheck2 size={17} />{t("Authorized Admins publish public records directly.")}</span><span className={styles.statusPending}>{t("No published expenses")}</span></div>
    {preview && <PreviewDialog title={preview} onClose={() => setPreview("")} />}
  </>;
}

function ExpenseRows({
  title,
  showViewAction,
  onView,
  onEdit,
  onDelete,
  items,
}: {
  title: string;
  showViewAction: boolean;
  onView?: (title: string) => void;
  onEdit?: (item: ExpenseItem) => void;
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
      {onEdit && item.canEdit && <button
        type="button"
        className={styles.maintenanceDeleteButton}
        aria-label={t("Edit expense {category}", { category: t(item.category) })}
        title={t("Edit expense")}
        onClick={() => onEdit(item)}
      ><Pencil size={15} aria-hidden="true" /></button>}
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

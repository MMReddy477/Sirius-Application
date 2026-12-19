"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import {
  ArrowDownLeft, ArrowLeft, ArrowRight, Bell, Building2, Coins, HandCoins,
  CalendarDays, CarFront, ChartNoAxesCombined, Check, ChevronDown, ChevronLeft,
  ChevronRight, CreditCard, Eye, EyeOff, FileText,
  House, Menu, Megaphone, MessageSquareWarning, Minus,
  LockKeyhole, LogIn, Mail, Moon, MoreHorizontal, ReceiptText, Search, Settings, ShieldCheck,
  Sun, UserRound, Users, Wallet, Wrench, X, Truck, CloudUpload, FileSpreadsheet, Droplet, Zap, Landmark,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { FinancialSnapshot } from "@/src/lib/finance/public-transparency";
import { formatInr, paise } from "@/src/lib/finance/public-transparency";
import type { PublishedHistoryRow } from "@/src/lib/finance/admin-dashboard";
import { isAdminFinancialSummary, type AdminFinancialSummary } from "@/src/lib/finance/admin-summary";
import { formatBillingMonth, previousBillingMonth } from "@/src/lib/finance/reporting-period";
import { apartmentFlats } from "@/src/lib/apartment/flat-layout";
import { useMaintenanceRegister } from "@/src/lib/finance/maintenance-client";
import { getExpenses, type ExpenseApiRecord } from "@/src/lib/finance/expense-client";
import { useLanguage } from "@/src/lib/language";
import { createAuthenticatedSupabaseBrowserClient } from "@/src/lib/supabase/browser";
import { getSupabasePublicConfig } from "@/src/lib/supabase/config";
import AdminReports from "./AdminReports";
import SettingsModule from "./SettingsModule";
import AccountingModules, {
  FlatMaintenanceDialog,
  type AccountingModuleKey,
} from "./AccountingModules";
import styles from "./admin-dashboard.module.css";

type ModuleKey =
  | "dashboard" | "flats" | "maintenance" | "income" | "expenditure" | "accounts" | "corpus"
  | "public" | "water" | "complaints" | "announcements" | "visitors" | "parking"
  | "staff" | "assets" | "events" | "reports" | "documents" | "settings";
type NavItem = { key: ModuleKey; label: string; icon: LucideIcon };
type Status = "loading" | "ready" | "error";
type FinancialResponse = {
  query: string;
  status: Exclude<Status, "loading">;
  snapshot: FinancialSnapshot | null;
  history: PublishedHistoryRow[];
};
type Flat = { number: string; floor: number };
const flats: Flat[] = apartmentFlats;
const reportingMonths = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const rememberedAdminEmailKey = "sirius-admin-email";
const rememberedAdminEmailEvent = "sirius-admin-email-change";

function subscribeToRememberedAdminEmail(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(rememberedAdminEmailEvent, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(rememberedAdminEmailEvent, onChange);
  };
}

function getRememberedAdminEmail() {
  return window.localStorage.getItem(rememberedAdminEmailKey) ?? "";
}

function getServerRememberedAdminEmail() {
  return "";
}

const primaryNavigation: NavItem[] = [
  { key: "dashboard", label: "Dashboard", icon: House },
  { key: "maintenance", label: "Maintenance", icon: CreditCard },
  { key: "corpus", label: "Corpus Fund", icon: Wallet },
  { key: "expenditure", label: "Expenses & Bills", icon: ReceiptText },
  { key: "water", label: "Water Tankers", icon: Truck },
  { key: "reports", label: "Reports", icon: ChartNoAxesCombined },
  { key: "settings", label: "Settings", icon: Settings },
];

const additionalNavigation: NavItem[] = [
  { key: "flats", label: "Flats & Residents", icon: Building2 },
  { key: "income", label: "Income", icon: ArrowDownLeft },
  { key: "accounts", label: "Accounts", icon: Wallet },
  { key: "complaints", label: "Complaints", icon: MessageSquareWarning },
  { key: "announcements", label: "Announcements", icon: Megaphone },
  { key: "visitors", label: "Visitors & Security", icon: ShieldCheck },
  { key: "parking", label: "Parking", icon: CarFront },
  { key: "events", label: "Events & Festivals", icon: CalendarDays },
  { key: "public", label: "Public Page Management", icon: House },
  { key: "documents", label: "Documents", icon: FileText },
];
const moduleDescriptions: Partial<Record<ModuleKey, string>> = {
  maintenance: "Track maintenance collection, update payments and download records",
  corpus: "Review corpus fund collections, expenses and balance separately from maintenance",
  expenditure: "Record and track apartment expenses with bills",
  water: "Track water tanker deliveries, litres and payments",
  reports: "View monthly accounts and download reports",
  settings: "Configure apartment, flats, maintenance, users and preferences",
  assets: "Track apartment service contracts and renewals",
  staff: "Track staff salaries and payment records",
  flats: "Manage flats and resident profiles",
  income: "Track society income and receipts",
  accounts: "Review balances and financial records",
  complaints: "Track resident complaints and updates",
  announcements: "Manage apartment notices and updates",
  visitors: "Track visitor entries and security",
  parking: "Manage apartment parking",
  events: "Manage apartment events and festivals",
  public: "Manage public-page information",
  documents: "Manage apartment documents and records",
};

const quickActions: { key: string; label: string; icon: LucideIcon; tone: string; mobile?: boolean }[] = [
  { key: "expense", label: "Add Expense", icon: ReceiptText, tone: "quickActionRed", mobile: true },
  { key: "water", label: "Add Water Tanker", icon: Droplet, tone: "quickActionBlue", mobile: true },
  { key: "income", label: "Add Other Income", icon: HandCoins, tone: "quickActionMint" },
  { key: "salary", label: "Pay Watchman", icon: Users, tone: "quickActionGold", mobile: true },
  { key: "amc", label: "AMC Payment", icon: Wrench, tone: "quickActionPurple", mobile: true },
  { key: "missing-bill", label: "Upload Missing Bill", icon: CloudUpload, tone: "quickActionBlue" },
  { key: "reports", label: "Download Excel", icon: FileSpreadsheet, tone: "quickActionGreen" },
  { key: "publish", label: "Publish Accounts", icon: House, tone: "quickActionMint" },
];

const actionModule: Record<string, ModuleKey> = {
  payment: "maintenance",
  expense: "expenditure",
  "missing-bill": "expenditure",
  water: "expenditure",
  income: "income",
  salary: "expenditure",
  amc: "expenditure",
  reports: "reports",
  publish: "public",
};

function optionalMoney(value: bigint | null | undefined) {
  return value === null || value === undefined ? "—" : formatInr(value);
}

function currentBillingMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function isAccountingModule(module: ModuleKey): module is AccountingModuleKey {
  return accountingModules.has(module);
}

const accountingModules = new Set<string>(["maintenance", "staff", "assets", "expenditure", "water", "public", "documents", "corpus"]);

export default function AdminDashboard({ initialFreshLoginRequired = false }: { initialFreshLoginRequired?: boolean }) {
  const router = useRouter();
  const { language, locale, setLanguage, t } = useLanguage();
  const [activeModule, setActiveModule] = useState<ModuleKey>("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedFlat, setSelectedFlat] = useState<string | null>(null);
  const [showPaymentHistory, setShowPaymentHistory] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [signInError, setSignInError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState<boolean | null>(null);
  const [signInHelp, setSignInHelp] = useState("");
  const [freshLoginRequired, setFreshLoginRequired] = useState(initialFreshLoginRequired);
  const [freshLoginReady, setFreshLoginReady] = useState(!initialFreshLoginRequired);
  const rememberedAdminEmail = useSyncExternalStore(
    subscribeToRememberedAdminEmail,
    getRememberedAdminEmail,
    getServerRememberedAdminEmail,
  );
  const profileRef = useRef<HTMLDivElement>(null);
  const [maintenanceBillingMonth, setMaintenanceBillingMonth] = useState("");
  const [currentMonthValue, setCurrentMonthValue] = useState("");
  const [quickAction, setQuickAction] = useState<string | null>(null);
  const [selectedMonthNumber, setSelectedMonthNumber] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [periodPickerOpen, setPeriodPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [darkMode, setDarkMode] = useState(false);
  const [financialResponse, setFinancialResponse] = useState<FinancialResponse | null>(null);
  const [adminSummaryResponse, setAdminSummaryResponse] = useState<{
    month: string; status: "ready" | "error"; summary: AdminFinancialSummary | null;
  } | null>(null);
  const [summaryRefresh, setSummaryRefresh] = useState(0);
  const [expenseResponse, setExpenseResponse] = useState<{ month: string; records: ExpenseApiRecord[] } | null>(null);
  const [expenseLoadError, setExpenseLoadError] = useState<{ month: string; message: string } | null>(null);
  const selectedMonth = selectedMonthNumber && selectedYear
    ? `${selectedYear}-${selectedMonthNumber.padStart(2, "0")}`
    : "";
  const dashboardMaintenanceMonth = selectedMonth || currentMonthValue;
  const maintenance = useMaintenanceRegister(
    activeModule === "dashboard" ? dashboardMaintenanceMonth : maintenanceBillingMonth,
    activeModule === "dashboard"
      || activeModule === "maintenance"
      || activeModule === "reports"
      || selectedFlat !== null,
    true,
  );
  const maintenanceRecords = maintenance.records;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const currentDate = new Date();
      const monthValue = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, "0")}`;
      setCurrentMonthValue(monthValue);
      setMaintenanceBillingMonth(currentBillingMonth());
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const requestedModule = new URLSearchParams(window.location.search).get("module");
      const restoredModule = [...primaryNavigation, ...additionalNavigation]
        .find(item => item.key === requestedModule)?.key;
      if (restoredModule) setActiveModule(restoredModule);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!freshLoginRequired) return;
    let active = true;
    void (async () => {
      try {
        if (!getSupabasePublicConfig()) return;
        const client = createAuthenticatedSupabaseBrowserClient();
        const { error } = await client.auth.signOut({ scope: "local" });
        if (error) throw error;
      } catch (error) {
        console.error("Previous admin session could not be cleared before fresh sign-in.", error);
        if (active) setSignInError("previous-session-clear-failed");
      } finally {
        if (active) setFreshLoginReady(true);
      }
    })();
    return () => { active = false; };
  }, [freshLoginRequired]);

  useEffect(() => {
    function dismissMenus(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (!profileRef.current?.contains(event.target)) setProfileOpen(false);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setProfileOpen(false);
    }
    document.addEventListener("pointerdown", dismissMenus);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissMenus);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, []);

  const query = useMemo(() => {
    if (!/^\d{4}-\d{2}$/.test(selectedMonth)) return null;
    const [monthYear, month] = selectedMonth.split("-");
    return `?month=${month}&year=${monthYear}`;
  }, [selectedMonth]);

  useEffect(() => {
    if (activeModule !== "dashboard" || !selectedMonth) return;
    let active = true;
    getExpenses()
      .then(records => {
        if (active) {
          setExpenseResponse({ month: selectedMonth, records });
          setExpenseLoadError(null);
        }
      })
      .catch(error => {
        if (!active) return;
        setExpenseLoadError({
          month: selectedMonth,
          message: error instanceof Error ? error.message : t("Saved expenses could not be loaded."),
        });
      });
    return () => { active = false; };
  }, [activeModule, selectedMonth, t]);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    fetch(`/api/public/financial${query}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Published financial data could not be loaded.");
        return response.json() as Promise<{
          snapshot?: FinancialSnapshot | null;
          history?: PublishedHistoryRow[];
        }>;
      })
      .then(body => {
        setFinancialResponse({
          query,
          status: "ready",
          snapshot: body.snapshot ?? null,
          history: body.history ?? [],
        });
      })
      .catch(error => {
        if (error instanceof Error && error.name === "AbortError") return;
        setFinancialResponse({ query, status: "error", snapshot: null, history: [] });
      });
    return () => controller.abort();
  }, [query]);

  useEffect(() => {
    if (activeModule !== "dashboard" || !selectedMonth || !maintenance.userId) return;
    let active = true;
    let controller: AbortController | null = null;
    async function refreshSummary() {
      if (document.visibilityState !== "visible") return;
      controller?.abort();
      controller = new AbortController();
      try {
        const response = await fetch(`/api/admin/financial-summary?month=${selectedMonth}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Dashboard totals could not be loaded.");
        const body = await response.json() as { summary?: unknown };
        if (!isAdminFinancialSummary(body.summary, selectedMonth)) throw new Error("Invalid dashboard totals.");
        if (active) setAdminSummaryResponse({ month: selectedMonth, status: "ready", summary: body.summary });
      } catch (error) {
        if (!active || error instanceof Error && error.name === "AbortError") return;
        setAdminSummaryResponse({ month: selectedMonth, status: "error", summary: null });
      }
    }
    void refreshSummary();
    const refreshTimer = window.setInterval(() => void refreshSummary(), 30000);
    const refreshOnFocus = () => void refreshSummary();
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(refreshTimer);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
    };
  }, [activeModule, selectedMonth, maintenance.userId, maintenance.records, summaryRefresh]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedFlat(null);
        setQuickAction(null);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, []);

  const fetchStatus: Status = query
    ? financialResponse?.query === query ? financialResponse.status : "loading"
    : "ready";
  const publishedSnapshot = query && financialResponse?.query === query ? financialResponse.snapshot : null;
  const adminSummaryStatus = !selectedMonth ? "ready"
    : adminSummaryResponse?.month === selectedMonth ? adminSummaryResponse.status : "loading";
  const summary = adminSummaryResponse?.month === selectedMonth && adminSummaryResponse.status === "ready"
    ? adminSummaryResponse.summary : null;
  const dashboardFigures = summary ? {
    opening: paise(summary.openingPaise),
    received: paise(summary.maintenanceReceivedPaise),
    otherIncome: paise(summary.otherIncomePaise),
    expenditure: paise(summary.expensesPaise),
    closing: paise(summary.closingPaise),
  } : null;

  const visibleFlats = flats.filter(flat => flat.number.includes(search.trim()));
  const currentMaintenanceBillingMonth = activeModule === "dashboard"
    ? dashboardMaintenanceMonth
    : maintenanceBillingMonth || dashboardMaintenanceMonth;
  const selectedMonthLabel = selectedMonth ? formatBillingMonth(selectedMonth, locale) : "";
  const selectedMonthName = selectedMonth ? formatBillingMonth(selectedMonth, locale, { month: "long", year: false }) : "";
  const previousBalanceMonth = selectedMonth ? formatBillingMonth(previousBillingMonth(selectedMonth), locale, { month: "long" }) : "";
  const currentYear = Number(currentMonthValue.slice(0, 4)) || 2023;
  const currentMonth = Number(currentMonthValue.slice(5, 7)) || 1;
  const reportingYears = Array.from({ length: Math.max(1, currentYear - 2022) }, (_, index) => 2023 + index);
  const [maintenanceYearValue, maintenanceMonthValue] = maintenanceBillingMonth.split("-").map(Number);
  const maintenanceYear = maintenanceYearValue || currentYear;
  const maintenanceMonth = maintenanceMonthValue || currentMonth;

  function updateReportingYear(value: string) {
    setSelectedYear(value);
    if (Number(value) === currentYear && Number(selectedMonthNumber) > currentMonth) {
      setSelectedMonthNumber("");
    }
    if (value && selectedMonthNumber) setPeriodPickerOpen(false);
  }
  const maintenanceMonthLabel = selectedMonth ? formatBillingMonth(selectedMonth, locale) : "";
  const dashboardMoney = (value: bigint | null | undefined) =>
    adminSummaryStatus === "loading" ? "…" : optionalMoney(value).replace(/\.00$/, "");
  function flatPaymentStatus(flatNumber: string): "paid" | "partial" | "pending" | "unbilled" {
    if (activeModule === "dashboard" && !selectedMonth) return "unbilled";
    const record = maintenanceRecords.find(item =>
      item.flat === flatNumber && item.billingMonth === currentMaintenanceBillingMonth,
    );
    if (!record || record.status === "not_billed") return "unbilled";
    if (record.status === "paid") return "paid";
    if (record.status === "partial") return "partial";
    return "pending";
  }
  const flatPaymentCounts = flats.reduce((counts, flat) => {
    counts[flatPaymentStatus(flat.number)] += 1;
    return counts;
  }, { paid: 0, partial: 0, pending: 0, unbilled: 0 });
  const selectedMaintenanceRecords = selectedMonth
    ? maintenanceRecords.filter(record => record.billingMonth === selectedMonth)
    : [];
  const billedMaintenanceRecords = selectedMaintenanceRecords.filter(record => record.billed);
  const maintenanceToCollect = billedMaintenanceRecords.length
    ? billedMaintenanceRecords.reduce((total, record) => total + (record.expectedPaise ?? 0n) + record.previousPendingPaise, 0n)
    : null;
  const maintenanceReceived = billedMaintenanceRecords.length
    ? billedMaintenanceRecords.reduce((total, record) => total + record.receivedPaise, 0n)
    : null;
  const maintenanceOutstanding = billedMaintenanceRecords.length
    ? billedMaintenanceRecords.reduce((total, record) => total + record.outstandingPaise, 0n)
    : null;
  const expenses = expenseResponse?.month === selectedMonth ? expenseResponse.records : null;
  const currentExpenseError = expenseLoadError?.month === selectedMonth ? expenseLoadError.message : "";
  const expensesLoading = Boolean(selectedMonth && !expenses && !currentExpenseError);
  const selectedExpenses = (expenses ?? [])
    .filter(expense => expense.expenseDate.startsWith(selectedMonth))
    .slice(0, 5);
  const expensesWithoutBills = (expenses ?? []).filter(expense =>
    expense.expenseDate.startsWith(selectedMonth) && !expense.billAvailable,
  ).length;
  const reminderItems = [
    ...(selectedMonth && flatPaymentCounts.pending + flatPaymentCounts.partial > 0
      ? [{ label: "Maintenance payments pending", detail: "{count} flats need follow-up", count: flatPaymentCounts.pending + flatPaymentCounts.partial, tone: "reminderWarning" }]
      : []),
    ...(selectedMonth && flatPaymentCounts.unbilled > 0
      ? [{ label: "Maintenance bills not generated", detail: "{count} flats are not billed", count: flatPaymentCounts.unbilled, tone: "reminderWarning" }]
      : []),
    ...(selectedMonth && expensesWithoutBills > 0
      ? [{ label: "Expenses without bills", detail: "{count} records need bills", count: expensesWithoutBills, tone: "reminderDanger" }]
      : []),
  ];
  const dashboardMaintenanceRate = selectedMonth
    ? selectedMaintenanceRecords.find(record => record.monthlyRatePaise !== null)?.monthlyRatePaise
      ?? maintenance.monthlyMaintenancePaise
    : null;
  const selectedAction = quickActions.find(action => action.key === quickAction);
  const selectedModuleLabel = activeModule === "expenditure"
    ? "Expenses & Bills"
    : [...primaryNavigation, ...additionalNavigation].find(item => item.key === activeModule)?.label ?? "Dashboard";
  const authenticationError = maintenance.error;
  const requiresAdminAuthentication = freshLoginRequired || authenticationError !== null || !maintenance.userId;

  function activateModule(module: ModuleKey, initialAction: string | null = null) {
    setActiveModule(module);
    const nextUrl = new URL(window.location.href);
    if (module === "dashboard") nextUrl.searchParams.delete("module");
    else nextUrl.searchParams.set("module", module);
    window.history.replaceState(window.history.state, "", nextUrl);
    setMobileMenuOpen(false);
    setSelectedFlat(null);
    setShowPaymentHistory(false);
    setQuickAction(initialAction);
    setProfileOpen(false);
  }

  async function signOut() {
    if (signingOut) return;
    setProfileError("");
    setSigningOut(true);
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error } = await client.auth.signOut();
      if (error) throw error;
      router.replace("/");
    } catch (caught) {
      setProfileError(caught instanceof Error ? caught.message : t("Sign out could not be completed."));
    } finally {
      setSigningOut(false);
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSigningIn(true);
    setSignInError("");
    setSignInHelp("");
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error } = await client.auth.signInWithPassword({
        email,
        password: String(formData.get("password") ?? ""),
      });
      if (error) throw error;
      await maintenance.refresh();
      setFreshLoginRequired(false);
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete("reauth");
      window.history.replaceState(window.history.state, "", nextUrl);
      try {
        if (rememberMe ?? Boolean(rememberedAdminEmail)) {
          window.localStorage.setItem(rememberedAdminEmailKey, email);
        } else {
          window.localStorage.removeItem(rememberedAdminEmailKey);
        }
        window.dispatchEvent(new Event(rememberedAdminEmailEvent));
      } catch {
        setSignInHelp(t("Your sign-in email could not be remembered on this device."));
      }
    } catch (caught) {
      setSignInError(caught instanceof Error ? caught.message : t("Sign in could not be completed."));
    } finally {
      setSigningIn(false);
    }
  }

  function showPasswordResetHelp() {
    setSignInError("");
    setSignInHelp(t("Contact your apartment administrator to reset your password."));
  }

  function renderNavigationItem(item: NavItem) {
    const Icon = item.icon;
    return (
      <button
        aria-current={activeModule === item.key ? "page" : undefined}
        className={`${styles.navItem} ${activeModule === item.key ? styles.navItemActive : ""}`}
        key={item.key}
        onClick={() => activateModule(item.key)}
        title={sidebarCollapsed ? t(item.label) : undefined}
      >
        <Icon size={18} aria-hidden="true" />
        {!sidebarCollapsed && <span>{t(item.label)}</span>}
        {activeModule === item.key && <i aria-hidden="true" />}
      </button>
    );
  }

  if (!maintenance.initialized || !freshLoginReady) {
    const status = maintenance.initialized ? "Preparing secure sign-in…" : "Checking admin access…";
    return <main className={styles.authGate} lang={language}><p role="status">{t(status)}</p></main>;
  }

  if (requiresAdminAuthentication) {
    const supabaseUnavailable = authenticationError?.code === "supabase_not_configured";
    const signInNotice = signInError === "previous-session-clear-failed"
      ? t("The previous session could not be cleared. Enter your password to continue.")
      : signInError;
    const authNotice = signInNotice || (
      freshLoginRequired
        ? t("Enter your password to start a fresh admin session.")
        : !authenticationError
        ? t("Admin access could not be verified.")
        : authenticationError.status === 403
          ? t("This account does not have Admin access.")
          : authenticationError.status === 401 ? "" : authenticationError.message
    );
    return (
      <main className={styles.authGate} lang={language}>
        <section className={styles.authPromo}>
          <svg className={styles.authIllustration} viewBox="0 0 680 600" fill="none" aria-hidden="true">
            <g stroke="#c4a746" strokeWidth="2" fill="#062d27" fillOpacity=".7">
              <path d="M94 506V282l108-61v285Z" />
              <path d="M202 506V144l140-95 139 87v370Z" />
              <path d="M481 506V270l112 63v173Z" />
            </g>
            <g fill="#d9b746" fillOpacity=".34">
              <rect x="119" y="303" width="12" height="27" /><rect x="158" y="280" width="12" height="27" />
              <rect x="229" y="171" width="14" height="27" /><rect x="270" y="142" width="14" height="27" />
              <rect x="311" y="114" width="14" height="27" /><rect x="352" y="142" width="14" height="27" />
              <rect x="393" y="170" width="14" height="27" /><rect x="229" y="224" width="14" height="27" />
              <rect x="270" y="195" width="14" height="27" /><rect x="311" y="167" width="14" height="27" />
              <rect x="352" y="195" width="14" height="27" /><rect x="393" y="223" width="14" height="27" />
              <rect x="229" y="277" width="14" height="27" /><rect x="270" y="248" width="14" height="27" />
              <rect x="311" y="220" width="14" height="27" /><rect x="352" y="248" width="14" height="27" />
              <rect x="393" y="276" width="14" height="27" />
            </g>
            <path d="M44 506h584M94 506V282l108-61v285M202 506V144l140-95 139 87v370M341 51v455M481 506V270l112 63v173" />
            <path d="M124 313v25m0 29v25m0 29v25m0 29v25m116-296v24m0 30v24m0 30v24m0 30v24m0 30v24m0 30v24m101-344v24m0 30v24m0 30v24m0 30v24m0 30v24m0 30v24m0 30v24m101-334v24m0 30v24m0 30v24m0 30v24m0 30v24m0 30v24m84-184v25m0 30v25m0 30v25m0 30v25" />
          </svg>
          <div className={styles.authPromoBrand}>
            <svg width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden="true">
              <path d="M8 84h80M16 84V43l19-11v52M35 84V19l14-10 15 10v65M64 84V46l16 10v28" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
              <path d="M25 49v5m0 9v5m0 9v5m19-51v5m10-5v5m-10 9v5m10-5v5m-10 9v5m10-5v5m-10 9v5m10-5v5m19-16v5m10 1v5m-10 4v5m10 1v5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
            <h2>MY ABODE<br /><strong>THE SIRIUS</strong></h2>
            <p>{t("Apartment Management System")}</p>
          </div>
          <div className={styles.authFeatures} role="list" aria-label={t("Admin features")}>
            <div role="listitem"><Building2 size={24} /><span>{t("Maintenance")}</span></div>
            <div role="listitem"><ReceiptText size={24} /><span>{t("Expenses")}</span></div>
            <div role="listitem"><Users size={24} /><span>{t("Residents")}</span></div>
            <div role="listitem"><ChartNoAxesCombined size={24} /><span>{t("Reports")}</span></div>
          </div>
        </section>
        <section className={styles.authMain}>
          <div className={styles.authCard}>
            <Link className={styles.authBackLink} href="/">
              <ArrowLeft size={16} aria-hidden="true" />
              {t("Back to public page")}
            </Link>
            <p className={styles.authEyebrow}>{t("Authentication")}</p>
            <header className={styles.authHeading}>
              <span><ShieldCheck size={34} aria-hidden="true" /></span>
              <div><h1>{t("Admin Login")}</h1><p>{t("Sign in to manage society operations")}</p></div>
            </header>
            <form className={styles.authForm} onSubmit={signIn}>
              <label className={styles.authInput}>
                <Mail size={21} aria-hidden="true" />
                <input name="email" type="email" aria-label={t("Email address")} placeholder={t("Admin email address")} autoComplete="username" value={adminEmail ?? rememberedAdminEmail} onChange={event => setAdminEmail(event.target.value)} required />
              </label>
              <label className={styles.authInput}>
                <LockKeyhole size={21} aria-hidden="true" />
                <input name="password" type={showPassword ? "text" : "password"} aria-label={t("Password")} placeholder={t("Password")} autoComplete="current-password" required />
                <button type="button" className={styles.authPasswordToggle} aria-label={t(showPassword ? "Hide password" : "Show password")} onClick={() => setShowPassword(value => !value)}>
                  {showPassword ? <Eye size={20} /> : <EyeOff size={20} />}
                </button>
              </label>
              <div className={styles.authOptions}>
                <label className={styles.authRemember}>
                  <input type="checkbox" checked={rememberMe ?? Boolean(rememberedAdminEmail)} onChange={event => setRememberMe(event.target.checked)} />
                  <span>{t("Remember me")}</span>
                </label>
                <button className={styles.authForgot} type="button" onClick={showPasswordResetHelp}>{t("Forgot password?")}</button>
              </div>
              {authNotice && <p className={styles.authError} role="alert">{authNotice}</p>}
              {signInHelp && <p className={styles.authHelp} role="status">{signInHelp}</p>}
              <button className={styles.authSubmit} type="submit" disabled={signingIn || supabaseUnavailable}>
                <LogIn size={19} aria-hidden="true" />{signingIn ? t("Signing in…") : t("Sign In")}
              </button>
            </form>
            <footer className={styles.authFooter}>
              <Building2 size={32} aria-hidden="true" />
              <div><strong>MY ABODE THE SIRIUS</strong><span>{t("Residential Apartment Society")}</span></div>
            </footer>
          </div>
        </section>
      </main>
    );
  }

  return (
    <div className={`${styles.app} ${darkMode ? styles.dark : ""}`} lang={language}>
      <aside className={`${styles.sidebar} ${sidebarCollapsed ? styles.collapsed : ""}`}>
        <div className={styles.brand}>
          <Link className={styles.brandLink} href="/" aria-label={t("My Abode The Sirius home")}>
            <span className={styles.brandMark}><Building2 size={20} /></span>
            {!sidebarCollapsed && <span><b>MY ABODE</b><small>THE SIRIUS</small><em>{t("Admin Dashboard")}</em></span>}
          </Link>
          <button className={styles.collapseButton} onClick={() => setSidebarCollapsed(value => !value)} aria-label={t("Collapse sidebar")}>
            {sidebarCollapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
        </div>
        <div className={styles.navScroll}>
          <nav aria-label={t("Admin navigation")}>{primaryNavigation.map(renderNavigationItem)}</nav>
        </div>
        {!sidebarCollapsed && <div className={styles.sidebarStats}><Building2 size={26} /><div><b>{t("20 Flats")}</b><span>{t("5 Floors")} · {t("4 Flats per Floor")}</span></div></div>}
      </aside>

      {mobileMenuOpen && <button className={styles.mobileScrim} aria-label={t("Close menu")} onClick={() => setMobileMenuOpen(false)} />}
      <div className={styles.main}>
        <header className={`${styles.topbar} ${activeModule === "dashboard" ? styles.dashboardTopbar : activeModule === "maintenance" ? styles.maintenanceTopbar : activeModule === "expenditure" ? styles.expenseTopbar : ""}`}>
          <button className={styles.menuButton} onClick={() => setMobileMenuOpen(true)} aria-label={t("Open navigation")}><Menu size={21} /></button>
          <Link className={styles.mobileBrand} href="/" aria-label={t("My Abode The Sirius home")}>
            <svg viewBox="0 0 80 66" fill="none" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round">
                <path d="M2 62h76M13 61V31l13-7v37M26 61V17L41 6l13 9v46M41 7v54M54 28l13 8v25" />
                <path d="M18 35v5m0 6v5m14-30v5m0 5v5m0 5v5m0 5v5m15-37v6m0 5v5m0 5v5m0 5v5m13-16v5m0 6v5" />
              </g>
            </svg>
            <span><b>MY ABODE</b><strong>THE SIRIUS</strong><small>{t("Residence Management")}</small></span>
          </Link>
          {activeModule === "dashboard" ? (
            <h1 className={styles.topbarTitle}>
              <Building2 size={25} aria-hidden="true" />
              <span><b>{t("Dashboard")}</b><strong>{selectedMonthLabel || t("Select Month")}</strong></span>
            </h1>
          ) : (
            <h1 className={`${styles.topbarTitle} ${styles.moduleTopbarTitle}`}>
              <span><b>{t(selectedModuleLabel)}</b><strong>{t(moduleDescriptions[activeModule] ?? "Apartment administration")}</strong></span>
            </h1>
          )}
          {activeModule === "dashboard" && (
            <div className={`${styles.periodTools} ${styles.reportingPeriodTools}`}>
              <button
                type="button"
                className={styles.mobilePeriodButton}
                aria-label={t("Reporting period")}
                aria-expanded={periodPickerOpen}
                aria-controls="reporting-period-selects"
                onClick={() => setPeriodPickerOpen(open => !open)}
              >
                <CalendarDays size={18} aria-hidden="true" />
                <span>{selectedMonthLabel || t("Select month & year")}</span>
                <ChevronDown size={18} aria-hidden="true" />
              </button>
              <div id="reporting-period-selects" className={`${styles.periodSelects} ${periodPickerOpen ? styles.periodSelectsOpen : ""}`}>
                <select
                  aria-label={t("Reporting month")}
                  value={selectedMonthNumber}
                  onChange={event => {
                    const month = event.target.value;
                    setSelectedMonthNumber(month);
                    if (month && selectedYear) setPeriodPickerOpen(false);
                  }}
                >
                  <option value="">{t("Select Month")}</option>
                  {reportingMonths.map((monthName, index) => {
                    const month = index + 1;
                    return <option value={month} key={monthName} disabled={Number(selectedYear || currentYear) === currentYear && month > currentMonth}>{t(monthName)}</option>;
                  })}
                </select>
                <select aria-label={t("Reporting year")} value={selectedYear} onChange={event => updateReportingYear(event.target.value)}>
                  <option value="">{t("Select Year")}</option>
                  {reportingYears.map(reportingYear => <option value={reportingYear} key={reportingYear}>{reportingYear}</option>)}
                </select>
              </div>
            </div>
          )}
          {activeModule === "maintenance" && (
            <div className={styles.periodTools}>
              <select
                aria-label={t("Maintenance month")}
                value={maintenanceMonth}
                onChange={event => setMaintenanceBillingMonth(`${maintenanceYear}-${event.target.value.padStart(2, "0")}`)}
              >
                {reportingMonths.map((monthName, index) => {
                  const month = index + 1;
                  return <option value={month} key={monthName} disabled={maintenanceYear === currentYear && month > currentMonth}>{t(monthName)}</option>;
                })}
              </select>
              <select
                aria-label={t("Maintenance year")}
                value={maintenanceYear}
                onChange={event => {
                  const year = Number(event.target.value);
                  const month = year === currentYear && maintenanceMonth > currentMonth ? currentMonth : maintenanceMonth;
                  setMaintenanceBillingMonth(`${year}-${String(month).padStart(2, "0")}`);
                }}
              >
                {reportingYears.map(year => <option value={year} key={year}>{year}</option>)}
              </select>
            </div>
          )}
          <div className={styles.topActions}>
            <button className={styles.languageButton} onClick={() => setLanguage(language === "en" ? "te" : "en")} aria-label={t("Switch language")}>
              <span className={styles.desktopLanguageLabel}>{language === "en" ? "తెలుగు" : "English"}</span>
              <span className={styles.mobileLanguageLabel} aria-hidden="true"><b>EN</b><i>|</i><b>తెలుగు</b></span>
            </button>
            <button className={styles.iconButton} onClick={() => setDarkMode(value => !value)} aria-label={darkMode ? t("Switch to light mode") : t("Switch to dark mode")}>
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className={`${styles.topActionMenu} ${styles.profileActionMenu}`} ref={profileRef}>
              <button
                type="button"
                className={styles.profileButton}
                aria-label={t("Admin account")}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setProfileOpen(open => !open);
                  setProfileError("");
                }}
              ><UserRound size={25} /><span>{t("Admin")}</span><ChevronDown size={14} /></button>
              {profileOpen && <section className={styles.profilePopover} role="menu" aria-label={t("Admin account")}>
                <strong className={styles.profilePopoverTitle}>{t("Admin account")}</strong>
                <button type="button" role="menuitem" className={styles.mobileThemeMenuItem} onClick={() => setDarkMode(value => !value)}>
                  {t(darkMode ? "Switch to light mode" : "Switch to dark mode")}
                </button>
                <button type="button" role="menuitem" onClick={() => activateModule("settings")}>{t("Settings")}</button>
                <button type="button" role="menuitem" onClick={() => void signOut()} disabled={signingOut}>
                  {signingOut ? t("Signing out…") : t("Sign out")}
                </button>
                {profileError && <p className={styles.popoverError} role="alert">{profileError}</p>}
              </section>}
            </div>
          </div>
        </header>

        <main key={activeModule} className={`${styles.content} ${styles.pageEnter}`}>
        {activeModule !== "dashboard" && activeModule !== "reports" && activeModule !== "settings" && !isAccountingModule(activeModule) && <div className={styles.previewNotice} role="status">
          <ShieldCheck size={18} />
          <p><strong>{t("Admin workspace")}</strong> {t("No sample records are displayed. Connect an authorized data source to load saved information.")}</p>
          <Link href="/">{t("View public page")}<ArrowRight size={15} /></Link>
        </div>}

          {activeModule === "dashboard" ? (
            <>
              {!query && (
                <p className={styles.periodNotice} role="status">{t("Select a month and year to view dashboard financial data.")}</p>
              )}
              {adminSummaryStatus === "error" && <div className={styles.summaryError} role="alert">
                <span>{t("Dashboard totals could not be loaded. Please retry.")}</span>
                <button type="button" onClick={() => {
                  setAdminSummaryResponse(null);
                  setSummaryRefresh(value => value + 1);
                }}>{t("Retry")}</button>
              </div>}

              <section className={styles.dashboardSummaryGrid} aria-label={t("Financial summary")}>
                <article className={`${styles.summaryCard} ${styles.summaryBalance}`}>
                  <div className={styles.summaryCardHeading}><span><CalendarDays size={25} /></span><div><b>{previousBalanceMonth ? t("{month} Balance", { month: previousBalanceMonth }) : t("Previous Month Balance")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.opening)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryMaintenance}`}>
                  <div className={styles.summaryCardHeading}><span><Coins size={25} /></span><div><b>{selectedMonthName ? t("{month} Maintenance Received", { month: selectedMonthName }) : t("Maintenance Received")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.received)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryOtherIncome}`}>
                  <div className={styles.summaryCardHeading}><span><Landmark size={25} /></span><div><b>{t("Bank Interest Received")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.otherIncome)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryExpenses}`}>
                  <div className={styles.summaryCardHeading}><span><ReceiptText size={25} /></span><div><b>{selectedMonthName ? t("{month} Expenses", { month: selectedMonthName }) : t("Total Expenses")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.expenditure)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryOverall}`}>
                  <div className={styles.summaryCardHeading}><span><Wallet size={25} /></span><div><b>{t("Overall Available Balance")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.closing)}</strong>
                </article>
              </section>

              <div className={styles.dashboardBodyGrid}>
                <section className={styles.panel}>
                  <div className={styles.dashboardPanelHeading}>
                    <div className={styles.dashboardPanelTitle}><Building2 size={21} /><div>
                      <h2>{t("Flat-wise Maintenance Status")}{maintenanceMonthLabel && <span className={styles.inlineHeadingPeriod}> – {maintenanceMonthLabel}</span>}</h2>
                    </div></div>
                    <label className={styles.flatSearch}>
                      <Search size={14} aria-hidden="true" />
                      <input value={search} onChange={event => setSearch(event.target.value)} placeholder={t("Search by flat number (e.g., 302)")} aria-label={t("Search flats")} />
                    </label>
                  </div>
                  <p className={styles.monthlyMaintenanceRate}>{t("Monthly Maintenance")}: <strong>{dashboardMaintenanceRate ? formatInr(dashboardMaintenanceRate) : "—"}</strong> {t("per flat")}</p>
                  <div className={styles.flatLegend} aria-label={t("Maintenance payment status counts")}>
                    <span className={styles.flatCountPaid}><i className={styles.legendGreen} />{t("Paid")}<strong>{flatPaymentCounts.paid}</strong></span>
                    <span className={styles.flatCountPartial}><i className={styles.legendOrange} />{t("Partial")}<strong>{flatPaymentCounts.partial}</strong></span>
                    <span className={styles.flatCountPending}><i className={styles.legendRed} />{t("Pending")}<strong>{flatPaymentCounts.pending}</strong></span>
                    {flatPaymentCounts.unbilled > 0 && <span className={styles.flatCountUnbilled}><i className={styles.legendGrey} />{t("Not Billed")}<strong>{flatPaymentCounts.unbilled}</strong></span>}
                  </div>
                  <div className={styles.floorList}>
                    {[5, 4, 3, 2, 1].map(floor => (
                      <div className={styles.floorRow} key={floor}>
                        <span>{t("Floor")} {floor}</span>
                        <div>{visibleFlats.filter(flat => flat.floor === floor).map(flat => {
                          const paymentStatus = flatPaymentStatus(flat.number);
                          const currentRecord = selectedMaintenanceRecords.find(record => record.flat === flat.number);
                          const received = (currentRecord?.receivedPaise ?? 0n) > 0n;
                          const statusLabel = paymentStatus === "paid" ? "Fully paid"
                            : paymentStatus === "partial" ? "Partially paid"
                              : paymentStatus === "pending" ? "Unpaid" : "Not Billed";
                          return (
                            <button
                              className={`${styles.flatCard} ${paymentStatus === "paid" ? styles.flatCardPaid : ""} ${paymentStatus === "partial" ? styles.flatCardPartial : ""} ${paymentStatus === "pending" ? styles.flatCardUnpaid : ""}`}
                              key={flat.number}
                              onClick={() => { setShowPaymentHistory(false); setSelectedFlat(flat.number); }}
                              disabled={!selectedMonth}
                              aria-label={`${t("Flat")} ${flat.number}: ${t(statusLabel)}; ${selectedMonth ? t(received ? "Received" : "Yet to receive") : t("Select a reporting month first.")}`}
                              title={selectedMonth ? t(received ? "Received" : "Yet to receive") : t("Select a reporting month first.")}
                            >
                              <span className={styles.flatNumber}>
                                <strong>{flat.number}</strong>
                                {paymentStatus === "unbilled" ? <span aria-hidden="true">—</span>
                                  : paymentStatus === "partial" ? <Minus size={13} aria-hidden="true" />
                                    : received ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
                              </span>
                            </button>
                          );
                        })}</div>
                      </div>
                    ))}
                    {visibleFlats.length === 0 && <p className={styles.emptySearch}>{t("No flats match this search.")}</p>}
                  </div>
                  <div className={styles.maintenanceTotals} aria-label={t("Maintenance totals")}>
                    <div><span>{t("Maintenance to Collect")}</span><strong>{selectedMonth ? dashboardMoney(maintenanceToCollect ?? undefined) : "—"}</strong></div>
                    <div><span>{t("Amount Received")}</span><strong className={styles.positiveAmount}>{selectedMonth ? dashboardMoney(maintenanceReceived ?? undefined) : "—"}</strong></div>
                    <div><span>{t("Pending Amount")}</span><strong className={styles.negativeAmount}>{selectedMonth ? dashboardMoney(maintenanceOutstanding ?? undefined) : "—"}</strong></div>
                  </div>
                </section>

                <section className={`${styles.panel} ${styles.quickActionsPanel}`}>
                  <div className={styles.dashboardPanelHeading}>
                    <div className={styles.dashboardPanelTitle}><Zap size={21} /><div><h2>{t("Quick Actions")}</h2></div></div>
                  </div>
                  <div className={styles.quickActionGrid}>
                    {quickActions.map(action => {
                      const Icon = action.icon;
                      return <button
                        key={action.key}
                        className={`${styles.quickAction} ${styles[action.tone as keyof typeof styles]} ${action.mobile ? styles.mobileQuickAction : ""}`}
                        onClick={() => {
                          const targetModule = actionModule[action.key];
                          if (targetModule) activateModule(targetModule, isAccountingModule(targetModule) ? action.key : null);
                        }}
                      >
                        <Icon size={25} aria-hidden="true" />
                        <span>{t(action.label)}</span>
                      </button>;
                    })}
                  </div>
                </section>
              </div>

              <div className={styles.dashboardBottomGrid}>
                <section className={`${styles.panel} ${styles.recentExpenses}`}>
                  <div className={styles.dashboardPanelHeading}>
                    <div className={styles.dashboardPanelTitle}><ReceiptText size={20} /><h2>{t("Recent Expenses")}{selectedMonthLabel && ` — ${selectedMonthLabel}`}</h2></div>
                    <button className={styles.textButton} onClick={() => activateModule("expenditure")}>{t("View All")}<ArrowRight size={15} /></button>
                  </div>
                  {!selectedMonth
                    ? <p className={styles.expenseEmpty}>{t("Select a month to view expenses.")}</p>
                    : expensesLoading
                      ? <p className={styles.expenseEmpty} role="status">{t("Loading saved expenses…")}</p>
                      : currentExpenseError
                        ? <p className={styles.expenseError} role="alert">{t(currentExpenseError)}</p>
                        : selectedExpenses.length === 0
                          ? <p className={styles.expenseEmpty}>{t("No expenses recorded for this month.")}</p>
                          : <div className={styles.expenseTableWrap}>
                            <table className={styles.recentExpenseTable}>
                              <thead><tr><th>{t("Category")}</th><th>{t("Description")}</th><th>{t("Date")}</th><th>{t("Amount")}</th><th>{t("Bill / Voucher")}</th></tr></thead>
                              <tbody>{selectedExpenses.map(expense => (
                                <tr key={expense.id}>
                                  <td>{t(expense.category)}</td>
                                  <td>{expense.description}</td>
                                  <td>{new Date(`${expense.expenseDate}T00:00:00`).toLocaleDateString(locale, { day: "2-digit", month: "short" })}</td>
                                  <td>{formatInr(paise(expense.amountPaise))}</td>
                                  <td>{expense.billAvailable ? t("Bill uploaded") : t("Voucher")}</td>
                                </tr>
                              ))}</tbody>
                            </table>
                          </div>}
                </section>

                <section className={`${styles.panel} ${styles.monthlySummary}`}>
                  <div className={styles.dashboardPanelTitle}><Bell size={20} /><h2>{t("Important Reminders")}</h2></div>
                  {reminderItems.length
                    ? <ul className={styles.reminderList}>{reminderItems.map(item => (
                      <li className={styles[item.tone as keyof typeof styles]} key={item.label}>
                        <span><strong>{t(item.label)}</strong><small>{t(item.detail, { count: item.count })}</small></span>
                        <button type="button" onClick={() => activateModule(item.label.startsWith("Maintenance") ? "maintenance" : "expenditure")}>{t("Review")}<ArrowRight size={14} /></button>
                      </li>
                    ))}</ul>
                    : <p className={styles.expenseEmpty}>{t("No pending reminders.")}</p>}
                </section>
              </div>
            </>
          ) : activeModule === "reports" ? (
            <AdminReports
              maintenanceRecords={maintenanceRecords}
              billingMonth={currentMaintenanceBillingMonth}
              onBillingMonthChange={setMaintenanceBillingMonth}
              maintenanceLoading={maintenance.loading}
              maintenanceError={maintenance.error}
              financialSnapshot={publishedSnapshot}
              financialLoading={fetchStatus === "loading"}
              financialError={fetchStatus === "error"}
              previewSeed={null}
            />
          ) : activeModule === "settings" ? (
            <SettingsModule />
          ) : isAccountingModule(activeModule) ? (
            <AccountingModules
              key={`${activeModule}-${quickAction ?? ""}`}
              module={activeModule}
              initialAction={quickAction}
              previewSeed={null}
              onBack={() => activateModule("dashboard")}
              onOpenWaterTankerExpense={() => activateModule("expenditure", "water")}
              onOpenCorpusSettings={() => activateModule("settings")}
              maintenanceRecords={maintenanceRecords}
              apartmentName={maintenance.apartmentName}
              maintenanceBillingMonth={currentMaintenanceBillingMonth}
              onMaintenanceBillingMonthChange={setMaintenanceBillingMonth}
              monthlyMaintenancePaise={maintenance.monthlyMaintenancePaise}
              maintenanceLoading={maintenance.loading}
              maintenanceError={maintenance.error}
              onSaveMaintenancePayment={maintenance.savePayment}
              onUpdateMaintenanceFlatDetails={maintenance.updateFlatDetails}
              onGenerateMaintenanceBills={maintenance.generateBills}
              onGenerateMaintenanceReceipt={maintenance.generateReceipt}
              onDeleteUnverifiedPayment={paymentId => maintenance.removeRecords({ action: "delete_unverified_payment", paymentId })}
              onDeleteUnpaidBill={(flatNumber, billingMonth) => maintenance.removeRecords({ action: "delete_unpaid_bill", flatNumber, billingMonth })}
              onClearUnverifiedMaintenance={confirmText => maintenance.removeRecords({ action: "clear_unverified", confirmText })}
              onRefreshMaintenance={maintenance.refresh}
            />
          ) : (
            <ModuleView
              label={t(selectedModuleLabel)}
              message={t("This module is ready for its authenticated data workflow. Supabase administration, role permissions, and persistence are not configured yet.")}
              onBack={() => activateModule("dashboard")}
            />
          )}
        </main>

        <nav className={styles.mobileNav} aria-label={t("Mobile admin navigation")}>
          <button className={activeModule === "dashboard" ? styles.mobileNavActive : ""} onClick={() => activateModule("dashboard")}><House size={19} /><span>{t("Dashboard")}</span></button>
          <button className={activeModule === "expenditure" ? styles.mobileNavActive : ""} onClick={() => activateModule("expenditure")}><ReceiptText size={19} /><span>{t("Expenses")}</span></button>
          <button className={activeModule === "corpus" ? styles.mobileNavActive : ""} onClick={() => activateModule("corpus")}><Coins size={19} /><span>{t("Corpus Fund")}</span></button>
          <button className={activeModule === "reports" ? styles.mobileNavActive : ""} onClick={() => activateModule("reports")}><ChartNoAxesCombined size={19} /><span>{t("Reports")}</span></button>
          <button onClick={() => setMobileMenuOpen(true)}><MoreHorizontal size={19} /><span>{t("More")}</span></button>
        </nav>
      </div>

      {selectedFlat && <FlatMaintenanceDialog
        flat={selectedFlat}
        apartmentName={maintenance.apartmentName}
        billingMonth={currentMaintenanceBillingMonth}
        showPaymentHistory={showPaymentHistory}
        onTogglePaymentHistory={() => setShowPaymentHistory(value => !value)}
        records={maintenanceRecords}
        previewOnly={false}
        loading={maintenance.loading}
        authRequired={maintenance.error?.status === 401}
        onSave={maintenance.savePayment}
        onUpdateFlatDetails={maintenance.updateFlatDetails}
        onRefresh={maintenance.refresh}
        onGenerateReceipt={maintenance.generateReceipt}
        onDeletePendingPayment={paymentId => maintenance.removeRecords({ action: "delete_unverified_payment", paymentId })}
        onClose={() => { setSelectedFlat(null); setShowPaymentHistory(false); }}
      />}

      {quickAction && !isAccountingModule(activeModule) && !selectedFlat && (
        <div className={styles.modalBackdrop} onMouseDown={() => { setSelectedFlat(null); setQuickAction(null); }}>
          <section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="admin-dialog-title" onMouseDown={event => event.stopPropagation()}>
            <button className={styles.modalClose} onClick={() => { setSelectedFlat(null); setQuickAction(null); }} aria-label={t("Close")}><X size={19} /></button>
            <span className={styles.modalIcon}><Check size={20} /></span>
            <h2 id="admin-dialog-title">{t(selectedAction?.label ?? "Help centre")}</h2>
            <p>{t("This action is not available yet. No records have been created or changed. Connect Supabase authentication, role policies, and the relevant database workflow before using it.")}</p>
            <button className={styles.modalPrimary} onClick={() => { setQuickAction(null); if (quickAction && actionModule[quickAction]) activateModule(actionModule[quickAction]); }}>{t("View module")}</button>
          </section>
        </div>
      )}
    </div>
  );
}

function ModuleView({ label, message, onBack }: { label: string; message: string; onBack: () => void }) {
  const { t } = useLanguage();
  return (
    <section className={styles.modulePage}>
      <button className={styles.backButton} onClick={onBack}><ArrowLeft size={16} />{t("Back to dashboard")}</button>
      <div className={styles.moduleCard}>
        <span className={styles.moduleIcon}><Settings size={25} /></span>
        <p className={styles.eyebrow}>{t("ADMIN MODULE")}</p>
        <h1>{label}</h1>
        <p>{message}</p>
        <span className={styles.moduleStatus}><Bell size={15} />{t("Backend setup required")}</span>
      </div>
    </section>
  );
}

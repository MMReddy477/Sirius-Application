"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ComponentType, FormEvent, SVGProps } from "react";
import {
  ArrowDownLeft, ArrowLeft, ArrowRight, BadgeIndianRupee, Bell, Building2, CalendarClock,
  CalendarDays, CarFront, ChartNoAxesCombined, Check, ChevronDown, ChevronLeft,
  ChevronRight, CircleCheck, CircleX, Clock3, CreditCard, Droplets, FileSpreadsheet,
  FileText, CloudUpload, House, Landmark, Menu, Megaphone, MessageSquareWarning, Minus,
  Moon, MoreHorizontal, ReceiptText, Search, Settings, ShieldCheck,
  Sun, UserRound, Wallet, Wrench, X, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CorpusFundIcon } from "@/components/icons/CorpusFundIcon";
import type { FinancialSnapshot } from "@/src/lib/finance/public-transparency";
import { formatInr, paise } from "@/src/lib/finance/public-transparency";
import type { PublishedHistoryRow } from "@/src/lib/finance/admin-dashboard";
import { isAdminFinancialSummary, type AdminFinancialSummary } from "@/src/lib/finance/admin-summary";
import { formatBillingMonth, previousBillingMonth } from "@/src/lib/finance/reporting-period";
import { calculateMaintenanceCollectionTotal } from "@/src/lib/finance/maintenance";
import { apartmentFlats } from "@/src/lib/apartment/flat-layout";
import { useMaintenanceRegister } from "@/src/lib/finance/maintenance-client";
import { getExpenses, type ExpenseApiRecord } from "@/src/lib/finance/expense-client";
import { useLanguage } from "@/src/lib/language";
import { createAuthenticatedSupabaseBrowserClient } from "@/src/lib/supabase/browser";
import AdminReports from "./AdminReports";
import SettingsModule from "./SettingsModule";
import AdminLogin, { type LoginResult, type LoginStyle } from "./AdminLogin";
import { signInErrorMessage } from "@/src/lib/forms/auth-errors";
import { financeUpdatedEvent } from "@/src/lib/finance/updates";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Sidebar, SidebarProvider } from "@/components/ui/sidebar";
import AccountingModules, {
  FlatMaintenanceDialog,
  type AccountingModuleKey,
} from "./AccountingModules";
import styles from "./admin-dashboard.module.css";

type ModuleKey =
  | "dashboard" | "flats" | "maintenance" | "income" | "expenditure" | "accounts" | "corpus"
  | "public" | "water" | "complaints" | "announcements" | "visitors" | "parking"
  | "staff" | "assets" | "events" | "reports" | "documents" | "settings";
type NavIcon = LucideIcon | ComponentType<SVGProps<SVGSVGElement> & { size?: number | string; strokeWidth?: number | string }>;
type NavItem = { key: ModuleKey; label: string; icon: NavIcon };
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
  { key: "corpus", label: "Corpus Fund", icon: CorpusFundIcon },
  { key: "expenditure", label: "Expenses & Bills", icon: ReceiptText },
  { key: "water", label: "Water Tankers", icon: Droplets },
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

const quickActions: { key: string; label: string; icon: LucideIcon; tone: string }[] = [
  { key: "expense", label: "Add Expense", icon: ReceiptText, tone: "quickActionRed" },
  { key: "water", label: "Add Water Tanker", icon: Droplets, tone: "quickActionBlue" },
  { key: "salary", label: "Pay Watchman", icon: ShieldCheck, tone: "quickActionGold" },
  { key: "amc", label: "AMC Payment", icon: Wrench, tone: "quickActionPurple" },
  { key: "missing-bill", label: "Upload Missing Bill", icon: CloudUpload, tone: "quickActionMint" },
  { key: "reports", label: "Download Excel", icon: FileSpreadsheet, tone: "quickActionGreen" },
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

export default function AdminDashboard({
  initialFreshLoginRequired = false,
  initialPasswordRecoveryRequired = false,
  loginStyle = "combined",
}: {
  initialFreshLoginRequired?: boolean;
  initialPasswordRecoveryRequired?: boolean;
  loginStyle?: LoginStyle;
}) {
  const router = useRouter();
  const { language, locale, setLanguage, t } = useLanguage();
  const [activeModule, setActiveModule] = useState<ModuleKey>("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuReturnFocusRef = useRef<HTMLElement | null>(null);
  const [selectedFlat, setSelectedFlat] = useState<string | null>(null);
  const [showPaymentHistory, setShowPaymentHistory] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [signInError, setSignInError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState<boolean | null>(null);
  const [signInHelp, setSignInHelp] = useState("");
  const [passwordRecoveryRequired, setPasswordRecoveryRequired] = useState(initialPasswordRecoveryRequired);
  const [freshLoginRequired, setFreshLoginRequired] = useState(initialFreshLoginRequired || initialPasswordRecoveryRequired);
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
  useEffect(() => {
    const refresh = () => setSummaryRefresh(value => value + 1);
    window.addEventListener(financeUpdatedEvent, refresh);
    return () => window.removeEventListener(financeUpdatedEvent, refresh);
  }, []);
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
  }, [activeModule, selectedMonth, summaryRefresh, t]);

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
  }, [query, summaryRefresh]);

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
    if (!mobileMenuOpen) return;
    const navigation = document.getElementById("admin-navigation-drawer");
    const focusableControls = () => Array.from(
      navigation?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)') ?? [],
    ).filter(control => control.getClientRects().length > 0);
    navigation?.querySelector<HTMLElement>("[data-drawer-close]")?.focus();

    const handleMenuKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileMenuOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const controls = focusableControls();
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", handleMenuKeyDown);
    return () => {
      document.removeEventListener("keydown", handleMenuKeyDown);
      if (mobileMenuReturnFocusRef.current?.isConnected) {
        mobileMenuReturnFocusRef.current.focus({ preventScroll: true });
      }
      mobileMenuReturnFocusRef.current = null;
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedFlat(null);
        setQuickAction(null);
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
  const dashboardMaintenanceRate = selectedMaintenanceRecords.find(record => record.monthlyRatePaise !== null)?.monthlyRatePaise
    ?? maintenance.monthlyMaintenancePaise;
  const maintenanceToCollect = calculateMaintenanceCollectionTotal(
    selectedMaintenanceRecords,
    dashboardMaintenanceRate,
    flats.length,
  );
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

  function openMobileMenu() {
    mobileMenuReturnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setMobileMenuOpen(true);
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

  async function signIn(event: FormEvent<HTMLFormElement>): Promise<LoginResult> {
    event.preventDefault();
    if (signingIn) return "error";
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
      return "success";
    } catch (caught) {
      setSignInError(t(signInErrorMessage(caught)));
      const invalidCredentials = caught && typeof caught === "object" && "code" in caught && caught.code === "invalid_credentials"
        || caught instanceof Error && caught.message === "Invalid login credentials";
      return invalidCredentials ? "invalid" : "error";
    } finally {
      setSigningIn(false);
    }
  }

  async function showPasswordResetHelp() {
    if (sendingResetEmail) return;
    const email = (adminEmail ?? rememberedAdminEmail).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setSignInHelp("");
      setSignInError(t("Enter a valid email address before requesting a reset."));
      return;
    }

    setSignInError("");
    setSignInHelp("");
    setSendingResetEmail(true);
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/admin?recovery=1`,
      });
      if (error) throw error;
      setSignInHelp(t("If an account exists for this email, a password reset link has been sent."));
    } catch (caught) {
      setSignInError(t(caught instanceof Error ? caught.message : "Password reset email could not be sent."));
    } finally {
      setSendingResetEmail(false);
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (updatingPassword) return;
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("newPassword") ?? "");
    const confirmation = String(formData.get("confirmPassword") ?? "");
    if (password !== confirmation) {
      setSignInHelp("");
      setSignInError(t("New passwords do not match."));
      return;
    }

    setUpdatingPassword(true);
    setSignInError("");
    setSignInHelp("");
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      setPasswordRecoveryRequired(false);
      setFreshLoginRequired(true);
      setSignInHelp(t("Password updated. Sign in with your new password."));
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete("recovery");
      nextUrl.searchParams.delete("code");
      nextUrl.searchParams.set("reauth", "1");
      nextUrl.hash = "";
      window.history.replaceState(window.history.state, "", nextUrl);
    } catch (caught) {
      setSignInError(t(caught instanceof Error ? caught.message : "Password could not be updated. Check that the reset link is still valid."));
    } finally {
      setUpdatingPassword(false);
    }
  }

  function renderNavigationItem(item: NavItem, forceLabels = false) {
    const Icon = item.icon;
    return (
      <button
        aria-current={activeModule === item.key ? "page" : undefined}
        className={`${styles.navItem} ${activeModule === item.key ? styles.navItemActive : ""}`}
        key={item.key}
        onClick={() => activateModule(item.key)}
        title={sidebarCollapsed && !forceLabels ? t(item.label) : undefined}
      >
        <Icon size={18} aria-hidden="true" />
        {(!sidebarCollapsed || forceLabels) && <span>{t(item.label)}</span>}
        {activeModule === item.key && <i aria-hidden="true" />}
      </button>
    );
  }

  function renderSidebarContents(isMobile = false) {
    return (
      <>
        <div className={styles.brand}>
          <Link className={styles.brandLink} href="/" aria-label={t("My Abode The Sirius home")}>
            <span className={styles.brandMark}><Building2 size={20} /></span>
            {(!sidebarCollapsed || isMobile) && <span><b>MY ABODE</b><small>THE SIRIUS</small><em>{t("Admin Dashboard")}</em></span>}
          </Link>
          {!isMobile && (
            <button className={styles.collapseButton} onClick={() => setSidebarCollapsed(value => !value)} aria-label={t("Collapse sidebar")}>
              {sidebarCollapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            </button>
          )}
          {isMobile && (
            <button
              className={styles.mobileCloseButton}
              data-drawer-close
              type="button"
              aria-label={t("Close menu")}
              onClick={() => setMobileMenuOpen(false)}
            ><X size={20} aria-hidden="true" /></button>
          )}
        </div>
        <div className={styles.navScroll}>
          <nav aria-label={t("Admin navigation")}>{primaryNavigation.map(item => renderNavigationItem(item, isMobile))}</nav>
        </div>
        {(!sidebarCollapsed || isMobile) && <div className={styles.sidebarStats}><Building2 size={26} /><div><b>{t("20 Flats")}</b><span>{t("5 Floors")} · {t("4 Flats per Floor")}</span></div></div>}
      </>
    );
  }

  if (!maintenance.initialized && !freshLoginRequired) {
    return <main className={styles.authGate} lang={language}><p role="status">{t("Checking admin access…")}</p></main>;
  }

  if (requiresAdminAuthentication) {
    const supabaseUnavailable = authenticationError?.code === "supabase_not_configured";
    const authNotice = signInError || (
      !authenticationError
        ? freshLoginRequired ? "" : t("Admin access could not be verified.")
        : authenticationError.status === 403
          ? t("This account does not have Admin access.")
          : authenticationError.status === 401 ? "" : authenticationError.message
    );
    return (
      <AdminLogin
        variant={loginStyle}
        email={adminEmail ?? rememberedAdminEmail}
        onEmailChange={setAdminEmail}
        rememberMe={rememberMe ?? Boolean(rememberedAdminEmail)}
        onRememberChange={setRememberMe}
        signingIn={signingIn}
        unavailable={supabaseUnavailable}
        notice={authNotice}
        onClearNotice={() => { setSignInError(""); setSignInHelp(""); }}
        help={signInHelp}
        onResetHelp={showPasswordResetHelp}
        sendingResetEmail={sendingResetEmail}
        recoveryMode={passwordRecoveryRequired}
        passwordUpdating={updatingPassword}
        onPasswordUpdate={updatePassword}
        onSubmit={signIn}
      />
    );
  }

  return (
    <SidebarProvider
      open={!sidebarCollapsed}
      onOpenChange={open => setSidebarCollapsed(!open)}
      className={`${styles.app} ${darkMode ? `${styles.dark} dark` : ""}`}
      lang={language}
    >
      <Sidebar
        collapsible="none"
        className={`${styles.sidebar} ${sidebarCollapsed ? styles.collapsed : ""}`}
        role="complementary"
        aria-label={t("Admin navigation")}
      >
        {renderSidebarContents()}
      </Sidebar>
      {mobileMenuOpen && (
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetContent
            id="admin-navigation-drawer"
            side="left"
            className={styles.mobileDrawerContent}
            showCloseButton={false}
          >
            <SheetTitle className="sr-only">{t("Admin navigation")}</SheetTitle>
            <aside className={styles.mobileDrawerSidebar} aria-label={t("Admin navigation")}>
              {renderSidebarContents(true)}
            </aside>
          </SheetContent>
        </Sheet>
      )}
      <div className={styles.main} inert={mobileMenuOpen}>
        <header className={`${styles.topbar} ${activeModule === "dashboard" ? styles.dashboardTopbar : activeModule === "maintenance" ? styles.maintenanceTopbar : activeModule === "expenditure" ? styles.expenseTopbar : ""}`}>
          <button
            className={styles.menuButton}
            onClick={openMobileMenu}
            aria-label={t("Open navigation")}
            aria-expanded={mobileMenuOpen}
            aria-controls="admin-navigation-drawer"
          ><Menu size={21} /></button>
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

        <main key={activeModule} className={`${styles.content} ${styles.pageEnter} ${periodPickerOpen ? styles.periodPickerOpenContent : ""}`}>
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
                  <div className={styles.summaryCardHeading}><span><CalendarClock size={24} /></span><div><b>{previousBalanceMonth ? t("{month} Balance", { month: previousBalanceMonth }) : t("Previous Month Balance")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.opening)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryMaintenance}`}>
                  <div className={styles.summaryCardHeading}><span><BadgeIndianRupee size={24} /></span><div><b>{selectedMonthName ? t("{month} Maintenance Received", { month: selectedMonthName }) : t("Maintenance Received")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.received)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryOtherIncome}`}>
                  <div className={styles.summaryCardHeading}><span><Landmark size={24} /></span><div><b>{t("Bank Interest Received")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.otherIncome)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryExpenses}`}>
                  <div className={styles.summaryCardHeading}><span><ReceiptText size={24} /></span><div><b>{selectedMonthName ? t("{month} Expenses", { month: selectedMonthName }) : t("Total Expenses")}</b></div></div>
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
                  <p className={styles.monthlyMaintenanceRate}>{t("Monthly Maintenance")}: <strong>{dashboardMaintenanceRate !== null ? formatInr(dashboardMaintenanceRate) : "—"}</strong> {t("per flat")}</p>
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
                                {paymentStatus === "paid" ? <CircleCheck size={14} aria-hidden="true" />
                                  : paymentStatus === "partial" ? <Clock3 size={13} aria-hidden="true" />
                                    : paymentStatus === "pending" ? <CircleX size={14} aria-hidden="true" />
                                      : <Minus size={12} aria-hidden="true" />}
                              </span>
                            </button>
                          );
                        })}</div>
                      </div>
                    ))}
                    {visibleFlats.length === 0 && <p className={styles.emptySearch}>{t("No flats match this search.")}</p>}
                  </div>
                  <div className={styles.maintenanceTotals} aria-label={t("Maintenance totals")}>
                    <div><span>{t("Maintenance to Collect")}</span><strong>{dashboardMoney(maintenanceToCollect ?? undefined)}</strong></div>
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
                        className={`${styles.quickAction} ${styles[action.tone as keyof typeof styles]}`}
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
          <button className={activeModule === "corpus" ? styles.mobileNavActive : ""} onClick={() => activateModule("corpus")}><CorpusFundIcon size={19} /><span>{t("Corpus Fund")}</span></button>
          <button className={activeModule === "reports" ? styles.mobileNavActive : ""} onClick={() => activateModule("reports")}><ChartNoAxesCombined size={19} /><span>{t("Reports")}</span></button>
          <button onClick={openMobileMenu} aria-expanded={mobileMenuOpen} aria-controls="admin-navigation-drawer"><MoreHorizontal size={19} /><span>{t("More")}</span></button>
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
    </SidebarProvider>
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

"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import {
  ArrowDownLeft, ArrowLeft, ArrowRight, Bell, Building2,
  CalendarDays, CarFront, ChartNoAxesCombined, Check, ChevronDown, ChevronLeft,
  ChevronRight, CircleHelp, ClipboardList, CreditCard, Eye, EyeOff, FileText,
  House, LayoutDashboard, Menu, Megaphone, MessageSquareWarning,
  LockKeyhole, LogIn, Mail, Moon, MoreHorizontal, ReceiptText, Search, Settings, ShieldCheck,
  Sun, Users, Wallet, Wrench, X, Truck,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { FinancialSnapshot } from "@/src/lib/finance/public-transparency";
import { formatInr, paise } from "@/src/lib/finance/public-transparency";
import { selectAdminDashboardData, type PublishedHistoryRow } from "@/src/lib/finance/admin-dashboard";
import { apartmentFlats } from "@/src/lib/apartment/flat-layout";
import { useMaintenanceRegister } from "@/src/lib/finance/maintenance-client";
import { calculateMaintenanceTotals } from "@/src/lib/finance/maintenance";
import { useLanguage } from "@/src/lib/language";
import { createAuthenticatedSupabaseBrowserClient } from "@/src/lib/supabase/browser";
import AdminReports from "./AdminReports";
import SettingsModule from "./SettingsModule";
import AccountingModules, {
  FlatMaintenanceDialog,
  type AccountingModuleKey,
} from "./AccountingModules";
import styles from "./admin-dashboard.module.css";

type ModuleKey =
  | "dashboard" | "flats" | "maintenance" | "income" | "expenditure" | "accounts"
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
  { key: "expenditure", label: "Expenses", icon: ReceiptText },
  { key: "water", label: "Water Tankers", icon: Truck },
  { key: "reports", label: "Reports", icon: ChartNoAxesCombined },
  { key: "settings", label: "Settings", icon: Settings },
];

const additionalNavigation: NavItem[] = [
  { key: "flats", label: "Flats & Residents", icon: Building2 },
  { key: "income", label: "Income", icon: ArrowDownLeft },
  { key: "accounts", label: "Accounts", icon: Wallet },
  { key: "assets", label: "AMC / Services", icon: Wrench },
  { key: "staff", label: "Staff Payments", icon: Users },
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
  expenditure: "Record, verify and track apartment expenses with bills",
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
  public: "Manage public-page information and approvals",
  documents: "Manage apartment documents and records",
};

const quickActions: { key: string; label: string; icon: LucideIcon }[] = [
  { key: "payment", label: "Record Maintenance", icon: CreditCard },
  { key: "bills", label: "Generate Monthly Bills", icon: CalendarDays },
  { key: "expense", label: "Add Expense (Upload Bill)", icon: ReceiptText },
  { key: "amc", label: "AMC / Service", icon: Wrench },
  { key: "salary", label: "Pay Watchman", icon: Users },
  { key: "reports", label: "View Reports", icon: ChartNoAxesCombined },
  { key: "publish", label: "Publish Accounts", icon: House },
];

const actionModule: Record<string, ModuleKey> = {
  payment: "maintenance",
  expense: "expenditure",
  bills: "maintenance",
  salary: "staff",
  amc: "assets",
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

function previousBillingMonth(month: string) {
  const [yearValue, monthValue] = month.split("-").map(Number);
  if (!yearValue || !monthValue) return "";
  const previous = new Date(Date.UTC(yearValue, monthValue - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatBillingMonth(month: string, locale: string) {
  const [yearValue, monthValue] = month.split("-").map(Number);
  if (!yearValue || !monthValue) return "";
  return new Date(Date.UTC(yearValue, monthValue - 1, 1))
    .toLocaleDateString(locale, { month: "short", year: "numeric", timeZone: "UTC" });
}

function isAccountingModule(module: ModuleKey): module is AccountingModuleKey {
  return accountingModules.has(module);
}

const accountingModules = new Set<string>(["maintenance", "staff", "assets", "expenditure", "public", "documents"]);

export default function AdminDashboard() {
  const { language, locale, setLanguage, t } = useLanguage();
  const [activeModule, setActiveModule] = useState<ModuleKey>("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedFlat, setSelectedFlat] = useState<string | null>(null);
  const [showPaymentHistory, setShowPaymentHistory] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [signInError, setSignInError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState<boolean | null>(null);
  const [signInHelp, setSignInHelp] = useState("");
  const rememberedAdminEmail = useSyncExternalStore(
    subscribeToRememberedAdminEmail,
    getRememberedAdminEmail,
    getServerRememberedAdminEmail,
  );
  const notificationsRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const [maintenanceBillingMonth, setMaintenanceBillingMonth] = useState("2026-12");
  const [currentMonthValue, setCurrentMonthValue] = useState("");
  const [quickAction, setQuickAction] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState("2026-12");
  const [search, setSearch] = useState("");
  const [darkMode, setDarkMode] = useState(false);
  const [financialResponse, setFinancialResponse] = useState<FinancialResponse | null>(null);
  const maintenance = useMaintenanceRegister(
    maintenanceBillingMonth,
    activeModule === "dashboard" || activeModule === "maintenance" || activeModule === "reports" || selectedFlat !== null,
  );
  const maintenanceRecords = maintenance.records;
  const pendingMaintenancePayments = maintenanceRecords.flatMap(record =>
    record.pendingPayments.map(payment => ({ flat: record.flat, payment })),
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const currentDate = new Date();
      const monthValue = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, "0")}`;
      setCurrentMonthValue(monthValue);
      setSelectedMonth(monthValue);
      setMaintenanceBillingMonth(currentBillingMonth());
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    function dismissMenus(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (!notificationsRef.current?.contains(event.target)) setNotificationsOpen(false);
      if (!profileRef.current?.contains(event.target)) setProfileOpen(false);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setNotificationsOpen(false);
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
  const publishedHistory = query && financialResponse?.query === query ? financialResponse.history : [];
  const dashboardData = selectAdminDashboardData(
    publishedSnapshot,
    publishedHistory,
    fetchStatus,
  );
  const snapshot = dashboardData.snapshot;
  const monthlyMetrics = snapshot ? {
    opening: paise(snapshot.opening_available_paise),
    closing: paise(snapshot.closing_available_paise),
    received: paise(snapshot.maintenance_received_paise),
    expenditure: paise(snapshot.total_expenditure_paise),
  } : null;
  const dashboardFigures = monthlyMetrics;

  const visibleFlats = flats.filter(flat => flat.number.includes(search.trim()));
  const currentMaintenanceBillingMonth = maintenanceBillingMonth || selectedMonth;
  const selectedMonthLabel = formatBillingMonth(selectedMonth, locale);
  const currentYear = Number(currentMonthValue.slice(0, 4)) || Number(selectedMonth.slice(0, 4)) || 2023;
  const currentMonth = Number(currentMonthValue.slice(5, 7)) || Number(selectedMonth.slice(5, 7)) || 12;
  const reportingYears = Array.from({ length: Math.max(1, currentYear - 2022) }, (_, index) => 2023 + index);
  const selectedMonthNumber = Number(selectedMonth.slice(5, 7)) || currentMonth;
  const [maintenanceYearValue, maintenanceMonthValue] = maintenanceBillingMonth.split("-").map(Number);
  const maintenanceYear = maintenanceYearValue || currentYear;
  const maintenanceMonth = maintenanceMonthValue || currentMonth;

  function updateReportingYear(value: string) {
    const nextYear = Number(value);
    const month = nextYear === currentYear && selectedMonthNumber > currentMonth
      ? currentMonth
      : selectedMonthNumber;
    setSelectedMonth(`${nextYear}-${String(month).padStart(2, "0")}`);
  }
  const maintenanceMonthLabel = formatBillingMonth(currentMaintenanceBillingMonth, locale);
  const lastMonthLabel = formatBillingMonth(previousBillingMonth(selectedMonth), locale);
  const closingDay = selectedMonth
    ? new Date(Date.UTC(Number(selectedMonth.slice(0, 4)), Number(selectedMonth.slice(5, 7)), 0)).getUTCDate()
    : 31;
  const dashboardMoney = (value: bigint | undefined) =>
    fetchStatus === "loading" ? "…" : optionalMoney(value).replace(/\.00$/, "");
  function flatPaymentStatus(flatNumber: string): "paid" | "partial" | "pending" | "unbilled" {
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
  const maintenanceTotals = calculateMaintenanceTotals(maintenanceRecords);
  const maintenanceMoney = (value: bigint) => maintenance.error
    ? "—"
    : maintenance.loading ? "…" : formatInr(value).replace(/\.00$/, "");
  const maintenanceReceiptCount = flatPaymentCounts.paid + flatPaymentCounts.partial;
  const maintenancePendingCount = flatPaymentCounts.pending + flatPaymentCounts.partial;
  const chartRows = dashboardData.history.slice(-5);
  const chartMaximum = chartRows.reduce((maximum, row) => {
    const income = paise(row.total_income_paise);
    const expenditure = paise(row.total_expenditure_paise);
    return income > maximum ? income : expenditure > maximum ? expenditure : maximum;
  }, 1n);
  const selectedAction = quickActions.find(action => action.key === quickAction);
  const selectedModuleLabel = activeModule === "expenditure"
    ? "Expenses & Bills"
    : [...primaryNavigation, ...additionalNavigation].find(item => item.key === activeModule)?.label ?? "Dashboard";
  const authenticationError = maintenance.error;
  const requiresAdminAuthentication = authenticationError !== null && (
    authenticationError.status === 401
    || authenticationError.status === 403
    || ["supabase_not_configured", "authentication_unavailable", "admin_authorization_unavailable"].includes(authenticationError.code)
  );

  function activateModule(module: ModuleKey) {
    setActiveModule(module);
    setMobileMenuOpen(false);
    setSelectedFlat(null);
    setShowPaymentHistory(false);
    setQuickAction(null);
    setNotificationsOpen(false);
    setProfileOpen(false);
  }

  function reviewPendingPayment(flat: string) {
    activateModule("maintenance");
    setShowPaymentHistory(true);
    setSelectedFlat(flat);
  }

  async function signOut() {
    if (signingOut) return;
    setProfileError("");
    setSigningOut(true);
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error } = await client.auth.signOut();
      if (error) throw error;
      window.location.assign("/");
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
      await maintenance.refresh();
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

  if (!maintenance.initialized) {
    return <main className={styles.authGate} lang={language}><p role="status">{t("Checking admin access…")}</p></main>;
  }

  if (requiresAdminAuthentication && authenticationError) {
    const supabaseUnavailable = authenticationError.code === "supabase_not_configured";
    const authNotice = signInError
      || (authenticationError.status === 403
        ? t("This account does not have Admin access.")
        : supabaseUnavailable ? authenticationError.message : "");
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
        <header className={`${styles.topbar} ${activeModule === "dashboard" ? styles.dashboardTopbar : activeModule === "maintenance" ? styles.maintenanceTopbar : ""}`}>
          <button className={styles.menuButton} onClick={() => setMobileMenuOpen(true)} aria-label={t("Open navigation")}><Menu size={21} /></button>
          {activeModule === "dashboard" ? (
            <h1 className={styles.topbarTitle}>
              <Building2 size={25} aria-hidden="true" />
              <span><b>{maintenance.apartmentName || "MY ABODE THE SIRIUS"}</b></span>
            </h1>
          ) : (
            <h1 className={`${styles.topbarTitle} ${styles.moduleTopbarTitle}`}>
              <span><b>{t(selectedModuleLabel)}</b><strong>{t(moduleDescriptions[activeModule] ?? "Apartment administration")}</strong></span>
            </h1>
          )}
          {activeModule === "dashboard" && (
            <div className={styles.periodTools}>
              <select
                aria-label={t("Reporting month")}
                value={String(selectedMonthNumber)}
                onChange={event => setSelectedMonth(`${selectedMonth.slice(0, 4)}-${event.target.value.padStart(2, "0")}`)}
              >
                {reportingMonths.map((monthName, index) => {
                  const month = index + 1;
                  const selectedYear = Number(selectedMonth.slice(0, 4));
                  return <option value={month} key={monthName} disabled={selectedYear === currentYear && month > currentMonth}>{t(monthName)}</option>;
                })}
              </select>
              <select aria-label={t("Reporting year")} value={selectedMonth.slice(0, 4)} onChange={event => updateReportingYear(event.target.value)}>
                {reportingYears.map(reportingYear => <option value={reportingYear} key={reportingYear}>{reportingYear}</option>)}
              </select>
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
              {language === "en" ? "తెలుగు" : "English"}
            </button>
            <button className={styles.iconButton} onClick={() => setDarkMode(value => !value)} aria-label={darkMode ? t("Switch to light mode") : t("Switch to dark mode")}>
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className={styles.topActionMenu} ref={notificationsRef}>
              <button
                type="button"
                className={`${styles.iconButton} ${styles.notificationButton}`}
                aria-label={t("Notifications")}
                aria-expanded={notificationsOpen}
                aria-haspopup="dialog"
                onClick={() => {
                  setNotificationsOpen(open => !open);
                  setProfileOpen(false);
                }}
              >
                <Bell size={18} />
                {pendingMaintenancePayments.length > 0 && <i className={styles.notificationCount}>{pendingMaintenancePayments.length}</i>}
              </button>
              {notificationsOpen && <section className={styles.topPopover} role="dialog" aria-label={t("Notifications")}>
                <div className={styles.popoverHeading}>
                  <strong>{t("Notifications")}</strong>
                  <button type="button" className={styles.popoverClose} onClick={() => setNotificationsOpen(false)} aria-label={t("Close")}>×</button>
                </div>
                {maintenance.loading
                  ? <p className={styles.popoverEmpty} role="status">{t("Loading notifications…")}</p>
                  : maintenance.error
                    ? <p className={styles.popoverError} role="alert">{t(maintenance.error.message)}</p>
                    : pendingMaintenancePayments.length === 0
                      ? <p className={styles.popoverEmpty}>{t("No pending payment notifications.")}</p>
                      : <ul className={styles.notificationList}>{pendingMaintenancePayments.map(({ flat, payment }) => (
                        <li key={payment.id}>
                          <span><strong>{t("Flat")} {flat}</strong><small>{formatInr(payment.amountPaise)} · {t("Pending verification")}</small></span>
                          <button type="button" onClick={() => reviewPendingPayment(flat)}>{t("Review")}</button>
                        </li>
                      ))}</ul>}
              </section>}
            </div>
            <div className={`${styles.topActionMenu} ${styles.profileActionMenu}`} ref={profileRef}>
              <button
                type="button"
                className={styles.profileButton}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setProfileOpen(open => !open);
                  setNotificationsOpen(false);
                  setProfileError("");
                }}
              ><Users size={18} /><span>{t("Admin")}</span><ChevronDown size={14} /></button>
              {profileOpen && <section className={styles.profilePopover} role="menu" aria-label={t("Admin account")}>
                <strong className={styles.profilePopoverTitle}>{t("Admin account")}</strong>
                <button type="button" role="menuitem" onClick={() => activateModule("settings")}>{t("Settings")}</button>
                <button type="button" role="menuitem" onClick={() => void signOut()} disabled={signingOut}>
                  {signingOut ? t("Signing out…") : t("Sign out")}
                </button>
                {profileError && <p className={styles.popoverError} role="alert">{profileError}</p>}
              </section>}
            </div>
          </div>
        </header>

        <main className={styles.content}>
        {activeModule !== "dashboard" && activeModule !== "reports" && activeModule !== "settings" && !isAccountingModule(activeModule) && <div className={styles.previewNotice} role="status">
          <ShieldCheck size={18} />
          <p><strong>{t("Admin workspace")}</strong> {t("No sample records are displayed. Connect an authorized data source to load saved information.")}</p>
          <Link href="/">{t("View public page")}<ArrowRight size={15} /></Link>
        </div>}

          {activeModule === "dashboard" ? (
            <>
              {!query && (
                <p className={styles.periodNotice} role="status">{t("The approved financial source provides monthly statements and yearly summaries only. This date range cannot be calculated from available records.")}</p>
              )}

              <section className={styles.dashboardSummaryGrid} aria-label={t("Financial summary")}>
                <article className={`${styles.summaryCard} ${styles.summaryBalance}`}>
                  <div className={styles.summaryCardHeading}><span><Wallet size={25} /></span><div><b>{t("Current Balance")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.closing)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryMaintenance}`}>
                  <div className={styles.summaryCardHeading}><span><ArrowDownLeft size={25} /></span><div><b>{t("Maintenance Collected")}</b><small>{maintenance.error ? "—" : `${maintenanceReceiptCount} / ${flats.length} ${t("Flats")}`}</small></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.received)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryExpenses}`}>
                  <div className={styles.summaryCardHeading}><span><ChartNoAxesCombined size={25} /></span><div><b>{t("Total Expenditure")}</b></div></div>
                  <strong>{dashboardMoney(dashboardFigures?.expenditure)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryPending}`}>
                  <div className={styles.summaryCardHeading}><span><CircleHelp size={25} /></span><div><b>{t("Pending Amount")}</b><small>{maintenance.error ? "—" : `${maintenancePendingCount} ${t("Flats")}`}</small></div></div>
                  <strong>{maintenanceMoney(maintenanceTotals.pendingPaise)}</strong>
                </article>
                <article className={`${styles.summaryCard} ${styles.summaryWater}`}>
                  <div className={styles.summaryCardHeading}><span><Truck size={25} /></span><div><b>{t("Water Tanker Cost")}</b><small>{t("No records available")}</small></div></div>
                  <strong>—</strong>
                </article>
              </section>

              <div className={styles.dashboardBodyGrid}>
                <section className={styles.panel}>
                  <div className={styles.dashboardPanelHeading}>
                    <div className={styles.dashboardPanelTitle}><Building2 size={21} /><div>
                      <h2>{t("Flat-wise Maintenance Status")}<span className={styles.inlineHeadingPeriod}> – {maintenanceMonthLabel}</span></h2>
                      {maintenance.monthlyMaintenancePaise !== null && (
                        <p>{t("Monthly Maintenance")}: <strong>{formatInr(maintenance.monthlyMaintenancePaise)}</strong> {t("per flat")}</p>
                      )}
                    </div></div>
                    <label className={styles.flatSearch}>
                      <Search size={14} aria-hidden="true" />
                      <input value={search} onChange={event => setSearch(event.target.value)} placeholder={t("Search flats")} aria-label={t("Search flats")} />
                    </label>
                  </div>
                  <div className={styles.flatLegend} aria-label={t("Maintenance payment status counts")}>
                    <span><i className={styles.legendGreen} />{t("Paid")} ({flatPaymentCounts.paid})</span>
                    <span><i className={styles.legendOrange} />{t("Partial")} ({flatPaymentCounts.partial})</span>
                    <span><i className={styles.legendRed} />{t("Pending")} ({flatPaymentCounts.pending})</span>
                    {flatPaymentCounts.unbilled > 0 && <span><i className={styles.legendGrey} />{t("No billing data")} ({flatPaymentCounts.unbilled})</span>}
                  </div>
                  <div className={styles.floorList}>
                    {[5, 4, 3, 2, 1].map(floor => (
                      <div className={styles.floorRow} key={floor}>
                        <span>{t("Floor")} {floor}</span>
                        <div>{visibleFlats.filter(flat => flat.floor === floor).map(flat => {
                          const paymentStatus = flatPaymentStatus(flat.number);
                          const currentRecord = maintenanceRecords.find(record =>
                            record.flat === flat.number && record.billingMonth === currentMaintenanceBillingMonth,
                          );
                          const received = (currentRecord?.receivedPaise ?? 0n) > 0n;
                          const statusLabel = paymentStatus === "paid" ? "Fully paid"
                            : paymentStatus === "partial" ? "Partially paid"
                              : paymentStatus === "pending" ? "Unpaid" : "No billing data";
                          return (
                            <button
                              className={`${styles.flatCard} ${paymentStatus === "paid" ? styles.flatCardPaid : ""} ${paymentStatus === "partial" ? styles.flatCardPartial : ""} ${paymentStatus === "pending" ? styles.flatCardUnpaid : ""}`}
                              key={flat.number}
                              onClick={() => { setShowPaymentHistory(false); setSelectedFlat(flat.number); }}
                              aria-label={`${t("Flat")} ${flat.number}: ${t(statusLabel)}; ${t(received ? "Received" : "Yet to receive")}`}
                              title={t(received ? "Received" : "Yet to receive")}
                            >
                              <span className={styles.flatNumber}>
                                <strong>{flat.number}</strong>
                                {received ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
                              </span>
                            </button>
                          );
                        })}</div>
                      </div>
                    ))}
                    {visibleFlats.length === 0 && <p className={styles.emptySearch}>{t("No flats match this search.")}</p>}
                  </div>
                  <p className={styles.occupancyNote}>{flatPaymentCounts.unbilled === flats.length
                    ? t("No bills exist for this month. Configure flat profiles and rates, then generate monthly bills from the Maintenance module.")
                    : t("Flat payment statuses are shown only from authorized maintenance records; flats without a bill remain not billed.")}</p>
                </section>

                <section className={`${styles.panel} ${styles.quickActionsPanel}`}>
                  <div className={styles.dashboardPanelHeading}>
                    <div className={styles.dashboardPanelTitle}><ChartNoAxesCombined size={21} /><div><h2>{t("Monthly Financial Summary")}</h2></div></div>
                  </div>
                  <div className={styles.financialChart} aria-label={t("Monthly income and expenditure chart")}>
                    {chartRows.length > 0 ? <div className={styles.chartBars}>
                      {chartRows.map(row => {
                        const income = paise(row.total_income_paise);
                        const expenditure = paise(row.total_expenditure_paise);
                        const incomeHeight = income > 0n ? Math.max(2, Number(income * 100n / chartMaximum)) : 0;
                        const expenditureHeight = expenditure > 0n ? Math.max(2, Number(expenditure * 100n / chartMaximum)) : 0;
                        return <div className={styles.chartMonth} key={row.billing_month}>
                          <div className={styles.barPair}>
                            <span className={styles.incomeBar} style={{ height: `${incomeHeight}%` }} title={`${t("Income")}: ${formatInr(income)}`} />
                            <span className={styles.expenseBar} style={{ height: `${expenditureHeight}%` }} title={`${t("Expenditure")}: ${formatInr(expenditure)}`} />
                          </div>
                          <small>{formatBillingMonth(row.billing_month.slice(0, 7), locale)}</small>
                        </div>;
                      })}
                    </div> : <div className={styles.chartEmpty}><p>{t("No approved monthly statements are available.")}</p></div>}
                  </div>
                  {chartRows.length > 0 && <div className={styles.chartLegend}><span><i className={styles.incomeDot} />{t("Income")}</span><span><i className={styles.expenseDot} />{t("Expenditure")}</span></div>}
                </section>
              </div>

              <div className={styles.dashboardBottomGrid}>
                <section className={`${styles.panel} ${styles.recentExpenses}`}>
                  <div className={styles.dashboardPanelHeading}>
                    <div className={styles.dashboardPanelTitle}><ReceiptText size={20} /><h2>{t("Recent Expenses")} — {selectedMonthLabel}</h2></div>
                    <button className={styles.textButton} onClick={() => activateModule("expenditure")}>{t("View All")}<ArrowRight size={15} /></button>
                  </div>
                  <p className={styles.expenseEmpty}>{t("No transaction-level expense records are available in the published statement.")}</p>
                </section>

                <section className={`${styles.panel} ${styles.monthlySummary}`}>
                  <div className={styles.dashboardPanelTitle}><ClipboardList size={20} /><h2>{t("This Month – Quick View")}</h2></div>
                  <div className={styles.summaryRows}>
                    <div><span>{t("Last Month Balance")} ({lastMonthLabel})</span><strong>{dashboardMoney(dashboardFigures?.opening)}</strong></div>
                    <div><span>{t("Maintenance Received")} ({selectedMonthLabel})</span><strong className={styles.positiveAmount}>{dashboardMoney(dashboardFigures?.received)}</strong></div>
                    <div><span>{t("Total Expenditure")} ({selectedMonthLabel})</span><strong className={styles.negativeAmount}>{dashboardMoney(dashboardFigures?.expenditure)}</strong></div>
                    <div className={styles.summaryClosing}><span>{t("Current Balance")} ({t("As on")} {closingDay} {selectedMonthLabel})</span><strong>{dashboardMoney(dashboardFigures?.closing)}</strong></div>
                  </div>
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
              onVerifyMaintenancePayment={maintenance.verifyPayment}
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
          <button className={activeModule === "dashboard" ? styles.mobileNavActive : ""} onClick={() => activateModule("dashboard")}><LayoutDashboard size={19} /><span>{t("Dashboard")}</span></button>
          <button className={activeModule === "maintenance" ? styles.mobileNavActive : ""} onClick={() => activateModule("maintenance")}><CreditCard size={19} /><span>{t("Payments")}</span></button>
          <button className={activeModule === "expenditure" ? styles.mobileNavActive : ""} onClick={() => activateModule("expenditure")}><ReceiptText size={19} /><span>{t("Expenses")}</span></button>
          <button className={activeModule === "flats" ? styles.mobileNavActive : ""} onClick={() => activateModule("flats")}><Building2 size={19} /><span>{t("Flats")}</span></button>
          <button onClick={() => setMobileMenuOpen(true)}><MoreHorizontal size={19} /><span>{t("More")}</span></button>
        </nav>
      </div>

      {selectedFlat && <FlatMaintenanceDialog
        flat={selectedFlat}
        apartmentName={maintenance.apartmentName}
        billingMonth={currentMaintenanceBillingMonth}
        showPaymentHistory={showPaymentHistory}
        records={maintenanceRecords}
        previewOnly={false}
        loading={maintenance.loading}
        authRequired={maintenance.error?.status === 401}
        onSave={maintenance.savePayment}
        onUpdateFlatDetails={maintenance.updateFlatDetails}
        onRefresh={maintenance.refresh}
        onVerifyPayment={maintenance.verifyPayment}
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

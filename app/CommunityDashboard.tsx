"use client";

import { useEffect, useState } from "react";
import { BadgeIndianRupee, BanknoteArrowDown, Bell, Building2, Calculator, CalendarCheck, CalendarDays, ChartColumnIncreasing, ChartPie, Check, ChevronDown, Clock3, Droplets, FileDown, FileText, HandCoins, Handshake, HeartHandshake, History as HistoryIcon, House, Layers, Menu, Megaphone, PartyPopper, Phone, ReceiptText, Share2, ShieldCheck, TrendingUp, Users, UserRound, Wallet, X } from "lucide-react";
import { FinancialSnapshot, formatInr, paise } from "@/src/lib/finance/public-transparency";
import { designPreviewHistory, designPreviewStatements } from "@/src/lib/finance/design-preview";
import { currentReportingMonth } from "@/src/lib/finance/reporting-period";
import { useLanguage } from "@/src/lib/language";
import styles from "./community-dashboard.module.css";

type History = { billing_month: string; total_income_paise: string | number; total_expenditure_paise: string | number };
type ExpenditureRow = { transaction_date: string; category: string; description: string; amount_paise: string | number };
const chartColors = ["#009b75", "#04b9cf", "#ffc45c", "#984ced", "#149bff", "#98a4ae"];
const money = (value: string | number | bigint | null | undefined) => formatInr(value).replace(/\.00$/, "");
const parseExpenditureRows = (value: unknown): ExpenditureRow[] => {
  if (!Array.isArray(value)) throw new Error("The expenditure response has an invalid shape.");
  return value.map((row: unknown) => {
    if (typeof row !== "object" || row === null ||
      !("transaction_date" in row) || typeof row.transaction_date !== "string" ||
      !("category" in row) || typeof row.category !== "string" ||
      !("description" in row) || typeof row.description !== "string" ||
      !("amount_paise" in row) || (typeof row.amount_paise !== "string" && typeof row.amount_paise !== "number")) {
      throw new Error("The expenditure response has an invalid shape.");
    }
    return {
      transaction_date: row.transaction_date,
      category: row.category,
      description: row.description,
      amount_paise: row.amount_paise,
    };
  });
};

function BuildingMark() {
  return <svg viewBox="0 0 80 66" fill="none" aria-hidden="true"><g stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round"><path d="M2 62h76M13 61V31l13-7v37M26 61V17L41 6l13 9v46M41 7v54M54 28l13 8v25"/><path d="M18 35v5m0 6v5m14-30v5m0 5v5m0 5v5m0 5v5m15-37v6m0 5v5m0 5v5m0 5v5m13-16v5m0 6v5"/></g></svg>;
}

export default function CommunityDashboard({ onLogin }: { onLogin: () => void }) {
  const { language, setLanguage, t, categoryLabel, locale } = useLanguage();
  const [publishedSnapshot, setSnapshot] = useState<FinancialSnapshot | null>(null);
  const [publishedHistory, setHistory] = useState<History[]>([]);
  const [currentPeriod, setCurrentPeriod] = useState("");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [previewAvailable, setPreviewAvailable] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [previewPeriod, setPreviewPeriod] = useState("");
  const [info, setInfo] = useState<string | null>(null);
  const [expenditureOpen, setExpenditureOpen] = useState(false);
  const [expenditurePeriod, setExpenditurePeriod] = useState("");
  const [expenditureRows, setExpenditureRows] = useState<ExpenditureRow[]>([]);
  const [expenditureLoading, setExpenditureLoading] = useState(false);
  const [expenditureFailed, setExpenditureFailed] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = currentReportingMonth(new Date());
      setCurrentPeriod(current);
      setSelectedMonth(current.slice(5, 7));
      setSelectedYear(current.slice(0, 4));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setInfo(null);
        setExpenditureOpen(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  useEffect(() => {
    if (!expenditureOpen || !expenditurePeriod) return;
    const controller = new AbortController();
    fetch(`/api/public/expenditure?period=${encodeURIComponent(expenditurePeriod)}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Unable to load approved expenditure details.");
        const body: { rows?: unknown } = await response.json();
        setExpenditureRows(parseExpenditureRows(body.rows));
      })
      .catch(error => {
        if (error.name !== "AbortError") {
          setExpenditureRows([]);
          setExpenditureFailed(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setExpenditureLoading(false);
      });
    return () => controller.abort();
  }, [expenditureOpen, expenditurePeriod]);

  useEffect(() => {
    if (!currentPeriod) return;
    const controller = new AbortController();
    const query = selectedYear
      ? `?month=${selectedMonth}&year=${selectedYear}`
      : "";
    fetch(`/api/public/financial${query}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Unable to load statement");
        return response.json();
      })
      .then(body => {
        setSnapshot(body.snapshot ?? null);
        setHistory(body.history ?? []);
        const targetYear = selectedYear || currentPeriod.slice(0, 4);
        const eligiblePreviews = designPreviewStatements.filter(row =>
          row.billing_month.slice(0, 4) === targetYear &&
          row.billing_month.slice(5, 7) === selectedMonth
        );
        const fallbackPeriod = eligiblePreviews[eligiblePreviews.length - 1]?.billing_month.slice(0, 7) ?? "";
        setPreviewAvailable(!body.snapshot && !!fallbackPeriod);
        setPreviewPeriod(fallbackPeriod);
      })
      .catch(error => { if (error.name !== "AbortError") { setFailed(true); setSnapshot(null); setHistory([]); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [currentPeriod, selectedMonth, selectedYear]);

  const displayedYear = selectedYear || publishedSnapshot?.billing_month.slice(0, 4) || (previewAvailable ? previewPeriod.slice(0, 4) : currentPeriod.slice(0, 4));
  const selectedPeriod = selectedMonth
    ? `${displayedYear}-${selectedMonth}`
    : publishedSnapshot?.billing_month.slice(0, 7) || (previewAvailable ? previewPeriod : "");
  const previewSnapshot = designPreviewStatements.find(row => row.billing_month.slice(0, 7) === selectedPeriod);
  const isPreview = !loading && !failed && !publishedSnapshot && previewAvailable && !!previewSnapshot;
  const snapshot = isPreview ? previewSnapshot! : publishedSnapshot;
  const committeeVerified = !isPreview && (snapshot?.statement_status === "finalized" || snapshot?.statement_status === "corrected");
  const statementStatusLabel = snapshot
    ? isPreview ? t("Sample")
      : snapshot.statement_status === "finalized" ? t("Finalized Statement")
      : snapshot.statement_status === "corrected" ? t("Corrected Statement")
      : t(snapshot.statement_status)
    : null;
  const history = isPreview ? designPreviewHistory : publishedHistory;
  const value = (amount: string | number | bigint | null | undefined) => snapshot ? money(amount) : "—";
  const monthLabel = selectedPeriod
    ? new Date(`${selectedPeriod}-01T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" })
    : t("Latest");
  const maintenanceAmount = snapshot?.maintenance_per_flat_paise ?? null;
  const currentYear = Number(currentPeriod.slice(0, 4));
  const availableYears = Array.from(
    { length: Math.max(0, currentYear - 2023 + 1) },
    (_, index) => String(currentYear - index),
  );
  const availableMonths = Array.from({ length: 12 }, (_, index) => String(12 - index).padStart(2, "0"));
  const clearStatement = () => {
    setLoading(true);
    setFailed(false);
    setSnapshot(null);
    setHistory([]);
    setPreviewAvailable(false);
    setPreviewPeriod("");
  };
  const changeYear = (next: string) => {
    if (next === selectedYear) return;
    clearStatement();
    setSelectedYear(next);
  };
  const changeMonth = (next: string) => {
    if (next === selectedMonth) return;
    clearStatement();
    setSelectedMonth(next);
  };
  const collection = snapshot ? snapshot.collection_percentage_basis_points / 100 : null;
  const categories = Object.entries(snapshot?.expenditure_categories ?? {});
  const categoryTotal = categories.reduce((sum, [, amount]) => sum + paise(amount), 0n);
  let accumulated = 0;
  const donut = categories.map(([, amount], index) => {
    const start = accumulated;
    accumulated += categoryTotal > 0n ? Number(paise(amount) * 10000n / categoryTotal) / 100 : 0;
    return `${chartColors[index % chartColors.length]} ${start}% ${accumulated}%`;
  });
  const historyCutoff = snapshot?.billing_month ?? (selectedYear && selectedMonth ? `${selectedYear}-${selectedMonth}-01` : undefined);
  const recentHistory = history.filter(row => !historyCutoff || row.billing_month <= historyCutoff).slice(-6);
  const chartMax = recentHistory.reduce((max, row) => Math.max(max, Number(paise(row.total_income_paise)), Number(paise(row.total_expenditure_paise))), 0);
  const chartCeiling = Math.max(1000000, Math.ceil(chartMax / 1000000) * 1000000);
  const reportUrl = !isPreview && snapshot ? `/financial/${snapshot.billing_month.slice(0, 7)}` : null;
  const showReport = () => reportUrl ? window.location.assign(reportUrl) : setInfo(isPreview ? "Sample data is for preview only. Published reports will appear here once available." : "No approved statement has been published yet. Reports will be available here after publication.");
  const showExpenditureDetails = () => {
    if (isPreview || !snapshot) {
      setInfo(isPreview ? "Sample data is for preview only. Published reports will appear here once available." : "No approved statement has been published yet. Reports will be available here after publication.");
      return;
    }
    setExpenditureRows([]);
    setExpenditureFailed(false);
    setExpenditureLoading(true);
    setExpenditurePeriod(snapshot.billing_month.slice(0, 7));
    setExpenditureOpen(true);
  };
  const expenditureTotal = expenditureRows.reduce((total, row) => total + paise(row.amount_paise), 0n);
  const expenditureMonthLabel = expenditurePeriod
    ? new Date(`${expenditurePeriod}-01T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" })
    : "";
  const annualAccountsSummary = history.length
    ? `${isPreview ? `${t("Sample data — design preview")}\n\n` : ""}${history.map(row => `${new Date(`${row.billing_month}T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" })} — ${t("Income")} ${money(row.total_income_paise)} · ${t("Expenses")} ${money(row.total_expenditure_paise)}`).join("\n")}`
    : t("No approved annual accounts have been published yet.");
  const festivalAccountsSummary = `${t("Festival Accounts")}: ${t("No approved festival accounts have been published yet.")}`;
  const navInfo: Record<string, string> = {
    Notices: "No official notices have been published yet.",
    Events: "No community events have been published yet.",
    Facilities: "Community facilities include water management, visitor access, parking, and maintenance. Sign in to the resident portal to access services.",
    Contact: "Association contact details have not been configured yet.",
  };
  const navLinks = [
    { label: "Home", href: "#home", Icon: House },
    { label: "Accounts", href: "#financial-transparency", Icon: Wallet },
    { label: "Expenses", href: "#expenses", Icon: ChartPie },
    { label: "Reports", href: "#reports", Icon: FileText },
  ];
  const navActions = [
    { label: "Notices", Icon: Bell },
    { label: "Events", Icon: PartyPopper },
    { label: "Facilities", Icon: Building2 },
    { label: "Contact", Icon: Phone },
  ];
  const shareStatement = () => {
    const statementUrl = reportUrl ? `${window.location.origin}${reportUrl}` : window.location.href;
    const shareData = { title: t("MY ABODE THE SIRIUS"), text: `${monthLabel} — ${t("Monthly Statement")}`, url: statementUrl };
    if (navigator.share) {
      void navigator.share(shareData).catch(error => {
        if (error.name !== "AbortError") setInfo(t("Unable to share this statement. Please try again."));
      });
      return;
    }
    setInfo(`${t("Share Statement")}\n${statementUrl}`);
  };

  return <div className={styles.page} lang={language}>
    <header className={styles.header}>
      <a className={styles.brand} href="#home" aria-label={t("My Abode The Sirius home")}><BuildingMark/><span className={styles.brandCopy}><strong>{t("MY ABODE")}</strong><span>{t("THE SIRIUS")}</span><small>{t("Transparency")} • {t("Trust")} • {t("Togetherness")}</small></span></a>
      <nav className={`${styles.nav} ${menuOpen ? styles.navOpen : ""}`} aria-label={t("Main navigation")}>
        {navLinks.map(({ label, href, Icon }) => <a className={label === "Home" ? styles.active : ""} href={href} key={label}><Icon/><span>{t(label)}</span></a>)}
        {navActions.map(({ label, Icon }) => <button key={label} onClick={() => { setInfo(navInfo[label]); setMenuOpen(false); }}><Icon/><span>{t(label)}</span></button>)}
      </nav>
      <div className={styles.headerActions}>
        <div className={styles.language} role="group" aria-label={t("Language options")}><button lang="en" aria-label="English" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button><button lang="te" aria-label="తెలుగు" aria-pressed={language === "te"} onClick={() => setLanguage("te")}>తెలుగు</button></div>
        <button className={styles.login} aria-label={t("Resident Login")} onClick={onLogin}><UserRound fill="currentColor"/> <span>{t("Resident Login")}</span></button>
        <button className={styles.menu} aria-label={t("Toggle navigation")} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X/> : <Menu/>}</button>
      </div>
      <svg className={styles.headerWave} viewBox="0 0 1672 42" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="header-wave-green"><stop stopColor="#002e27"/><stop offset=".48" stopColor="#005041"/><stop offset="1" stopColor="#1e856d"/></linearGradient></defs><path d="M0 0H1672V3H400Q340 3 286 19Q145 67 0 7Z" fill="url(#header-wave-green)"/><path d="M0 7Q145 67 286 19Q340 3 400 3H1672" fill="none" stroke="#fff" strokeWidth="11"/><path d="M0 4Q145 64 286 16Q340 0 400 0H1672" fill="none" stroke="#e9bd53" strokeWidth="5"/></svg>
    </header>

    <main className={styles.dashboard} id="home" aria-busy={loading}>
      <div className={styles.building} role="img" aria-label={t("Photograph of My Abode The Sirius residential building")}>
        <svg className={styles.buildingArtwork} viewBox="0 80 426 330" preserveAspectRatio="none" aria-hidden="true">
          <image href="/my-abode-sirius-community.png" width="1365" height="768" x="0" y="0"/>
        </svg>
      </div>

      <section className={styles.overview} aria-labelledby="community-heading">
        <div className={styles.communityIntro}><h1 id="community-heading">{t("Our Home. Our Community.")}</h1>
          <p>{t("A transparent, well-managed and caring residential community.")}</p>
          <div className={styles.facts}>
            <div><Building2/><strong>{t("20 Flats")}</strong></div>
            <div><Layers/><strong>{t("5 Floors")}</strong></div>
            <div><House/><strong>{t("4 Flats / Floor")}</strong></div>
            <div><Users/><strong>{t("One Community")}</strong></div>
          </div>
        </div>
      </section>

      <section className={`${styles.card} ${styles.finance}`} id="financial-transparency" aria-labelledby="finance-heading">
        <div className={styles.financeHeading}>
          <div className={styles.financeTitle}><ChartColumnIncreasing/><h2 id="finance-heading"><span className={styles.desktopTitle}>{t("Financial Transparency")}</span><span className={styles.mobileTitle}>{t("Financial Overview")}</span></h2></div>
          {isPreview && <p className={styles.previewNotice}>{t("Sample data — design preview")}</p>}
          <div className={styles.periodCard}>
            <label className={`${styles.periodDropdown} ${styles.monthDropdown}`}><CalendarDays/><select id="reporting-month" aria-label={t("Reporting month")} value={selectedMonth} disabled={!currentPeriod} onChange={event => changeMonth(event.target.value)}>{availableMonths.map(month => <option key={month} value={month}>{new Date(Date.UTC(2000, Number(month) - 1, 1)).toLocaleDateString(locale, { month: "long" })}</option>)}</select><ChevronDown/></label>
            <label className={`${styles.periodDropdown} ${styles.yearDropdown}`}><select id="reporting-year" aria-label={t("Reporting year")} value={selectedYear} disabled={!currentPeriod} onChange={event => changeYear(event.target.value)}>{availableYears.map(year => <option key={year} value={year}>{year}</option>)}</select><ChevronDown/></label>
            <div className={styles.published}><span>{t(isPreview ? "Sample date" : "Published")}: {snapshot ? new Date(snapshot.published_at).toLocaleString(locale, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—"}{committeeVerified && <><span className={styles.publishedSeparator}> | </span><strong className={styles.verifiedByCommittee}>{t("Verified by Committee")}</strong></>}</span><span className={isPreview ? styles.sampleStatus : snapshot ? styles.status : styles.unpublished}>{!isPreview && snapshot && <Check/>}{loading ? t("Loading…") : statementStatusLabel ?? t("Not published")}</span></div>
          </div>
        </div>
        <div className={styles.financeBody}>
          <article className={styles.balance}>
            <div className={styles.closing}><Wallet/><div><span>{t("Closing Available Balance")}</span><strong>{value(snapshot?.closing_available_paise)}</strong></div></div>
            <div className={styles.balanceTop}><div><span>{t("Opening Balance")}</span><strong>{value(snapshot?.opening_available_paise)}</strong></div><div><span>{t("Monthly Surplus")}</span><strong>{value(snapshot?.monthly_surplus_paise)}</strong></div></div>
          </article>
          <div className={styles.metrics}>
            {[
              { label: "Expected Maintenance", amount: snapshot?.net_collectible_maintenance_paise, Icon: Calculator, tone: "grey" },
              { label: "Maintenance Received", amount: snapshot?.maintenance_received_paise, Icon: BadgeIndianRupee, tone: "green" },
              { label: "Pending Maintenance", amount: snapshot ? paise(snapshot.net_collectible_maintenance_paise) - paise(snapshot.maintenance_received_paise) : null, Icon: Clock3, tone: "orange" },
              { label: "Other Income", amount: snapshot?.other_income_paise, Icon: HandCoins, tone: "cyan" },
              { label: "Total Income", amount: snapshot?.total_income_paise, Icon: BanknoteArrowDown, tone: "teal" },
              { label: "Total Expenditure", amount: snapshot?.total_expenditure_paise, Icon: ReceiptText, tone: "red" },
            ].map(({ label, amount, Icon, tone }) => <article key={label} className={`${styles.metric} ${styles[tone]}`}><Icon/><div><span>{t(label)}</span><strong>{value(amount)}</strong>{label === "Total Income" && snapshot && <small>{t("Other Income")}: {money(snapshot.other_income_paise)}</small>}</div></article>)}
          </div>
        </div>
        {failed && <p className={styles.error} role="status">{t("Published financial data is temporarily unavailable. Please try again later.")}</p>}
      </section>

      <section className={`${styles.card} ${styles.collection}`}>
        <div className={styles.collectionHeading}><h2><HandCoins/>{t("Maintenance Collection")}</h2><strong className={styles.percentage}>{collection === null ? "—" : `${Number(collection.toFixed(1))}%`}</strong></div>
        <div className={styles.track} role="progressbar" aria-label={t("Maintenance collected")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={collection ?? undefined}><i style={{ width: `${Math.max(0, Math.min(100, collection ?? 0))}%` }}/></div>
        <p className={styles.collectionCounts}>
          <span className={styles.paidCount}><Check/>{snapshot ? snapshot.fully_paid_flats : "—"} {t("Paid")}</span>
          <span className={styles.partialCount}><Clock3/>{snapshot ? snapshot.partially_paid_flats : "—"} {t("Partial")}</span>
          <span className={styles.pendingCount}><Clock3/>{snapshot ? snapshot.unpaid_flats : "—"} {t("Pending")}</span>
        </p>
        <p className={styles.collectionTarget}>{t("Target")}: {value(snapshot?.net_collectible_maintenance_paise)}</p>
      </section>

      <section className={`${styles.card} ${styles.expenses}`} id="expenses">
        <h2><ChartPie/><span className={styles.expenseDesktopTitle}>{t("Expenditure Breakdown")}</span><span className={styles.expenseMobileTitle}>{t("Where Our Money Goes")}</span>{snapshot ? ` (${money(snapshot.total_expenditure_paise)})` : ""}</h2>
        <div className={styles.expenseBody}>
          <div className={styles.donut} style={{ background: donut.length && categoryTotal > 0n ? `conic-gradient(${donut.join(",")})` : "#e4ebef" }} role="img" aria-label={categories.length ? t("Expenditure by category") : t("No published expenditure")}><div><span>{t("Expenses")}</span><strong>{value(snapshot?.total_expenditure_paise)}</strong></div></div>
          <div className={styles.categoryList}>{categories.length ? categories.map(([category, amount], index) => <div key={category}><i style={{ background: chartColors[index % chartColors.length] }}/><span>{categoryLabel(category)}</span><strong>{money(amount)}</strong><small>({categoryTotal > 0n ? (Number((paise(amount) * 10000n + categoryTotal / 2n) / categoryTotal) / 100).toFixed(2) : "0.00"}%)</small></div>) : <p>{t("No approved expenditure has been published.")}</p>}</div>
        </div>
      </section>

      <section className={`${styles.card} ${styles.history}`} aria-label={t("Income versus expenditure")}>
        <h2><TrendingUp/><span>{t("Income vs Expenditure")} <small>{t("(Last 6 Months)")}</small></span></h2>
        <div className={styles.legend}><span><i/>{t("Income")}</span><span><i/>{t("Expenditure")}</span></div>
        {recentHistory.length ? <div className={styles.chart}>
          <div className={styles.axis}>{[5, 4, 3, 2, 1, 0].map(tick => <span key={tick}>{Math.round(chartCeiling / 100 / 1000 * tick / 5)}{tick ? "k" : ""}</span>)}</div>
          <div className={styles.plot}>{recentHistory.map(row => <div className={styles.barGroup} key={row.billing_month}><div><i title={`${t("Income")}: ${money(row.total_income_paise)}`} style={{ height: `${Number(paise(row.total_income_paise)) / chartCeiling * 100}%` }}/><b title={`${t("Expenditure")}: ${money(row.total_expenditure_paise)}`} style={{ height: `${Number(paise(row.total_expenditure_paise)) / chartCeiling * 100}%` }}/></div><span>{new Date(`${row.billing_month}T00:00:00`).toLocaleDateString(locale, { month: "short" })}</span></div>)}</div>
        </div> : <div className={styles.emptyChart}>{t("No approved history is available for this period.")}</div>}
      </section>

      <section className={styles.reportSection} id="reports" aria-label={t("Community reports")}>
        <h2><FileText/>{t("Quick Reports")}</h2>
        <div className={styles.shortcuts}>
        {[
          { Icon: FileText, label: "Monthly Statement", action: () => snapshot ? window.print() : showReport() },
          { Icon: ChartColumnIncreasing, label: "Annual Accounts", action: () => setInfo(`${annualAccountsSummary}\n\n${festivalAccountsSummary}`) },
          { Icon: ReceiptText, label: "Expenditure Details", action: showExpenditureDetails },
          { Icon: HistoryIcon, label: "Past Months", action: () => { const select = document.getElementById("reporting-month"); select?.focus(); select?.scrollIntoView({ behavior: "smooth", block: "center" }); } },
          { Icon: FileDown, label: "Download Reports (PDF)", action: () => snapshot ? window.print() : showReport() },
          { Icon: Share2, label: "Share Statement", action: shareStatement },
        ].map(({ Icon, label, action }) => <button key={label} onClick={action} disabled={loading && label === "Expenditure Details"}><Icon/><strong>{t(label)}</strong></button>)}
        </div>
      </section>

      <aside className={styles.updates} id="updates">
        <h2><Megaphone/>{t("Community Updates")}<button onClick={() => setInfo(t("No official notices have been published yet."))}>{t("View All")} <span aria-hidden>→</span></button></h2>
        <div className={styles.updateLine}><Droplets/><span><strong>{t(isPreview ? "Water supply: Normal" : "Water supply: Awaiting published status")}</strong><small>{t("Regular supply to all flats")}</small></span><b className={isPreview ? styles.activeStatus : styles.unpublishedStatus}>{t(isPreview ? "Active" : "Not published")}</b></div>
        <div className={styles.updateLine}><CalendarCheck/><span><strong>{t("Monthly residents’ meeting")}</strong><small>{t(isPreview ? "10 Dec 2026 · 6:00 PM · Community Hall" : "Monthly residents’ meeting: Check notices")}</small></span><button className={styles.reminder} onClick={() => setInfo(t("Reminder added to your calendar."))}>{t("Reminder")}</button></div>
        <div className={`${styles.updateLine} ${styles.maintenanceLine}`}><CalendarDays/><span><strong>{monthLabel} {t("Maintenance")}</strong><small>{t("per flat")}</small></span><b className={maintenanceAmount === null ? styles.unpublishedStatus : styles.maintenanceAmount}>{maintenanceAmount === null ? t("Not published") : money(maintenanceAmount)}</b></div>
      </aside>
    </main>

    <button className={styles.mobileLogin} onClick={onLogin}><UserRound/>{t("Resident Login")}</button>
    <nav className={styles.mobileNav} aria-label={t("Mobile navigation")}>
      <a href="#home" className={styles.mobileActive}><House/><span>{t("Home")}</span></a>
      <a href="#financial-transparency"><Wallet/><span>{t("Accounts")}</span></a>
      <a href="#expenses"><ChartPie/><span>{t("Expenses")}</span></a>
      <button onClick={() => setInfo(navInfo.Notices)}><Bell/><span>{t("Notices")}</span></button>
      <button onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}><Menu/><span>{t("More")}</span></button>
    </nav>
    <footer className={styles.footer}><div><span><ShieldCheck/>{t("Committee Verified Accounts")}</span><b>|</b><span><Handshake/>{t("Transparent")}</span><b>|</b><span><ShieldCheck/>{t("Secure")}</span><b>|</b><span><HeartHandshake/>{t("Community Managed")}</span></div><p>{t("MY ABODE THE SIRIUS")} © {currentPeriod ? currentPeriod.slice(0, 4) : ""}</p></footer>
    {info && <div className={styles.modalBackdrop} onClick={() => setInfo(null)}><section className={styles.infoModal} role="dialog" aria-modal="true" aria-label={t("Community information")} onClick={event => event.stopPropagation()}><button aria-label={t("Close information")} onClick={() => setInfo(null)}><X/></button><h2>{t("Community Information")}</h2><p>{t(info)}</p></section></div>}
    {expenditureOpen && <div className={styles.modalBackdrop} onClick={() => setExpenditureOpen(false)}>
      <section className={`${styles.infoModal} ${styles.expenditureModal}`} role="dialog" aria-modal="true" aria-labelledby="expenditure-dialog-title" onClick={event => event.stopPropagation()}>
        <button aria-label={t("Close information")} onClick={() => setExpenditureOpen(false)}><X/></button>
        <h2 id="expenditure-dialog-title">{t("Expenditure Details")}</h2>
        <p className={styles.expenditurePeriod}>{t("Reporting period")}: {expenditureMonthLabel}</p>
        {expenditureLoading ? <p role="status">{t("Loading approved records...")}</p>
          : expenditureFailed ? <p role="status">{t("Unable to load approved expenditure details. Please try again.")}</p>
            : expenditureRows.length ? <div className={styles.expenditureTableWrap}>
              <table className={styles.expenditureTable}>
                <thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Category")}</th><th scope="col">{t("Description")}</th><th scope="col">{t("Amount")}</th></tr></thead>
                <tbody>{expenditureRows.map((row, index) => <tr key={`${row.transaction_date}-${index}`}>
                  <td data-label={t("Date")}>{new Date(`${row.transaction_date}T00:00:00`).toLocaleDateString(locale)}</td>
                  <td data-label={t("Category")}>{categoryLabel(row.category)}</td>
                  <td data-label={t("Description")}>{row.description}</td>
                  <td data-label={t("Amount")}>{money(row.amount_paise)}</td>
                </tr>)}</tbody>
                <tfoot><tr><th scope="row" colSpan={3}>{t("Total Expenditure")}</th><td>{money(expenditureTotal)}</td></tr></tfoot>
              </table>
            </div>
            : <div className={styles.expenditureEmpty}><h3>{t("No approved expenditure details")}</h3><p>{t("Transaction-level details appear only after authorized publication.")}</p></div>}
      </section>
    </div>}
  </div>;
}

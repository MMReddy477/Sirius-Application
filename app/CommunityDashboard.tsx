"use client";

import { useEffect, useState } from "react";
import { BadgeIndianRupee, Bell, Building2, CalendarDays, ChartColumnIncreasing, ChartPie, Check, ChevronDown, Clock3, FileDown, FileText, HandCoins, Handshake, HeartHandshake, History as HistoryIcon, House, Landmark, Layers, Menu, Megaphone, PartyPopper, Phone, PiggyBank, ReceiptText, Share2, ShieldCheck, Users, UserRound, Wallet, X } from "lucide-react";
import { FinancialSummary, formatInr, paise } from "@/src/lib/finance/public-transparency";
import { currentReportingMonth, formatBillingMonth, previousBillingMonth } from "@/src/lib/finance/reporting-period";
import { useLanguage } from "@/src/lib/language";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import styles from "./community-dashboard.module.css";

type History = { billing_month: string; total_income_paise: string | number; total_expenditure_paise: string | number };
type PublicCorpusFlat = { flatNumber: string; floorNumber: number; areaSqFt: number | null; contributionPaise: string | null };
type PublicCorpusResponse = { ratePaisePerSqFt: string; flats: PublicCorpusFlat[] };
const chartColors = ["#009b75", "#04b9cf", "#ffc45c", "#984ced", "#149bff", "#98a4ae"];
const money = (value: string | number | bigint | null | undefined) => formatInr(value).replace(/\.00$/, "");

function BuildingMark() {
  return <svg viewBox="0 0 80 66" fill="none" aria-hidden="true"><g stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round"><path d="M2 62h76M13 61V31l13-7v37M26 61V17L41 6l13 9v46M41 7v54M54 28l13 8v25"/><path d="M18 35v5m0 6v5m14-30v5m0 5v5m0 5v5m0 5v5m15-37v6m0 5v5m0 5v5m0 5v5m13-16v5m0 6v5"/></g></svg>;
}

export default function CommunityDashboard({ onLogin }: { onLogin: () => void }) {
  const { language, setLanguage, t, categoryLabel, locale } = useLanguage();
  const [financialSummary, setSnapshot] = useState<FinancialSummary | null>(null);
  const [financialHistory, setHistory] = useState<History[]>([]);
  const [publicCorpus, setPublicCorpus] = useState<PublicCorpusResponse | null>(null);
  const [publicCorpusFailed, setPublicCorpusFailed] = useState(false);
  const [currentPeriod, setCurrentPeriod] = useState("");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<"home" | "financial-transparency" | "expenses" | "reports">("home");
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [info, setInfo] = useState<string | null>(null);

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
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  useEffect(() => {
    if (!currentPeriod) return;
    const query = selectedYear
      ? `?month=${selectedMonth}&year=${selectedYear}`
      : "";
    let hasResolved = false;
    let activeController: AbortController | null = null;
    const refresh = async () => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      try {
        const response = await fetch(`/api/public/financial${query}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Unable to load live financial data.");
        const body = await response.json();
        setSnapshot(body.snapshot ?? null);
        setHistory(body.history ?? []);
        setFailed(false);
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) {
          setFailed(true);
          if (!hasResolved) {
            setSnapshot(null);
            setHistory([]);
          }
        }
      } finally {
        if (!controller.signal.aborted) {
          hasResolved = true;
          setLoading(false);
        }
      }
    };
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    const interval = window.setInterval(refreshIfVisible, 15000);
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      activeController?.abort();
    };
  }, [currentPeriod, selectedMonth, selectedYear]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void fetch("/api/public/corpus-fund", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        let payload: PublicCorpusResponse & { error?: string };
        try {
          payload = await response.json() as typeof payload;
        } catch {
          throw new Error("The Public Corpus Fund response is invalid.");
        }
        if (!response.ok) throw new Error(payload.error ?? "Public Corpus Fund details are unavailable.");
        if (!/^(0|[1-9]\d*)$/.test(payload.ratePaisePerSqFt) || !Array.isArray(payload.flats)) {
          throw new Error("The Public Corpus Fund response has an invalid shape.");
        }
        if (active) {
          setPublicCorpus(payload);
          setPublicCorpusFailed(false);
        }
      })
      .catch(error => {
        if (active && !(error instanceof Error && error.name === "AbortError")) setPublicCorpusFailed(true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const displayedYear = selectedYear || financialSummary?.billing_month.slice(0, 4) || currentPeriod.slice(0, 4);
  const selectedPeriod = selectedMonth
    ? `${displayedYear}-${selectedMonth}`
    : financialSummary?.billing_month.slice(0, 7) || "";
  const snapshot = financialSummary;
  const history = financialHistory;
  const value = (amount: string | number | bigint | null | undefined) => snapshot ? money(amount) : "—";
  const monthLabel = selectedPeriod
    ? new Date(`${selectedPeriod}-01T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" })
    : t("Latest");
  const selectedMonthName = formatBillingMonth(selectedPeriod, locale, { month: "long", year: false });
  const previousMonthPeriod = previousBillingMonth(selectedPeriod);
  const previousBalanceMonth = formatBillingMonth(previousMonthPeriod, locale, { month: "long" });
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
  const availableBalance = snapshot
    ? snapshot.closing_available_paise
    : undefined;
  const categories = Object.entries(snapshot?.expenditure_categories ?? {});
  const categoryTotal = categories.reduce((sum, [, amount]) => sum + paise(amount), 0n);
  let accumulated = 0;
  const donut = categories.map(([, amount], index) => {
    const start = accumulated;
    accumulated += categoryTotal > 0n ? Number(paise(amount) * 10000n / categoryTotal) / 100 : 0;
    return `${chartColors[index % chartColors.length]} ${start}% ${accumulated}%`;
  });
  const reportUrl = selectedPeriod ? `/financial/${selectedPeriod}` : null;
  const showReport = () => {
    if (reportUrl) window.location.assign(reportUrl);
    else setInfo("Select a reporting month first.");
  };
  const annualAccountsSummary = history.length
    ? history.map(row => `${new Date(`${row.billing_month}T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" })} — ${t("Income")} ${money(row.total_income_paise)} · ${t("Expenses")} ${money(row.total_expenditure_paise)}`).join("\n")
    : snapshot
      ? `${monthLabel} — ${t("Income")} ${money(snapshot.total_income_paise)} · ${t("Expenses")} ${money(snapshot.total_expenditure_paise)}`
      : `${monthLabel} — ${t("No financial activity is available for this period.")}`;
  const festivalAccountsSummary = `${t("Festival Accounts")}: ${t("No festival financial entries are available.")}`;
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
  const showExpenditureDetails = () => {
    if (reportUrl) window.location.assign(reportUrl);
    else setInfo(t("Select a reporting month first."));
  };
  const downloadPdf = async () => {
    if (!snapshot) {
      setInfo(t("No published financial statement is available for this period."));
      return;
    }

    try {
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
      const page = pdf.addPage([595.28, 841.89]);
      const { height } = page.getSize();
      let y = height - 54;

      const text = (value: string, options?: { bold?: boolean; size?: number; x?: number; y?: number; color?: ReturnType<typeof rgb> }) => {
        page.drawText(value, {
          x: options?.x ?? 48,
          y: options?.y ?? y,
          size: options?.size ?? 11,
          font: options?.bold ? bold : font,
          color: options?.color ?? rgb(0.12, 0.18, 0.16),
        });
        if (options?.y === undefined) y -= options?.size ? options.size + 9 : 20;
      };
      const formatPdfAmount = (amount: string | number | bigint | null | undefined) =>
        money(amount).replace("₹", "Rs. ");

      text("MY ABODE THE SIRIUS", { bold: true, size: 16, y });
      y -= 26;
      text("Monthly Financial Statement", { bold: true, size: 14, y });
      y -= 22;
      text(`Reporting period: ${monthLabel}`, { size: 10, y });
      y -= 24;

      const rows: Array<[string, string]> = [
        ["Previous Month Balance", formatPdfAmount(snapshot.opening_available_paise)],
        ["Maintenance Received", formatPdfAmount(snapshot.maintenance_received_paise)],
        ["Bank Interest Amount", formatPdfAmount(snapshot.other_income_paise)],
        ["Current Month Expenses", formatPdfAmount(snapshot.total_expenditure_paise)],
        ["Monthly Surplus", formatPdfAmount(snapshot.monthly_surplus_paise)],
        ["Closing Available Balance", formatPdfAmount(snapshot.closing_available_paise)],
      ];
      text("Financial Summary", { bold: true, size: 12, y });
      y -= 14;
      rows.forEach(([label, amount]) => {
        text(label, { size: 10, y });
        text(amount, { bold: true, size: 10, x: 390, y });
        y -= 22;
      });

      y -= 10;
      text("Expenditure by Category", { bold: true, size: 12, y });
      y -= 14;
      const categoriesForPdf = Object.entries(snapshot.expenditure_categories ?? {});
      if (categoriesForPdf.length) {
        categoriesForPdf.forEach(([category, amount]) => {
          text(category.replaceAll("_", " "), { size: 10, y });
          text(formatPdfAmount(amount), { bold: true, size: 10, x: 390, y });
          y -= 22;
        });
      } else {
        text("No expenditure has been recorded for this period.", { size: 10, y });
        y -= 22;
      }

      text("Only approved summary totals are shown. Resident names and payment details are not included.", {
        size: 8,
        y: 48,
        color: rgb(0.35, 0.42, 0.39),
      });

      const bytes = await pdf.save();
      const buffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      const blob = new Blob([buffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Sirius-Financial-Statement-${selectedPeriod || "latest"}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setInfo(t("Unable to download the PDF. Please try again."));
    }
  };
  return <div className={styles.page} lang={language}>
    <header className={styles.header}>
      <a className={styles.brand} href="#home" aria-label={t("My Abode The Sirius home")}><BuildingMark/><span className={styles.brandCopy}><strong>{t("MY ABODE")}</strong><span>{t("THE SIRIUS")}</span><small>{t("Transparency")} • {t("Trust")} • {t("Togetherness")}</small></span></a>
      <nav id="community-main-navigation" className={`${styles.nav} ${menuOpen ? styles.navOpen : ""}`} aria-label={t("Main navigation")}>
        {navLinks.map(({ label, href, Icon }) => <a className={label === "Home" ? styles.active : ""} href={href} key={label} onClick={() => setMenuOpen(false)}><Icon/><span>{t(label)}</span></a>)}
        {navActions.map(({ label, Icon }) => <button key={label} onClick={() => { setInfo(navInfo[label]); setMenuOpen(false); }}><Icon/><span>{t(label)}</span></button>)}
      </nav>
      <div className={styles.headerActions}>
        <div className={styles.language} role="group" aria-label={t("Language options")}><button lang="en" aria-label="English" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button><button lang="te" aria-label="తెలుగు" aria-pressed={language === "te"} onClick={() => setLanguage("te")}>తెలుగు</button></div>
        <button className={styles.login} aria-label={t("Admin Login")} onClick={onLogin}><UserRound fill="currentColor"/> <span>{t("Admin Login")}</span></button>
        <button className={styles.menu} aria-label={t("Toggle navigation")} aria-expanded={menuOpen} aria-controls="community-main-navigation" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X/> : <Menu/>}</button>
      </div>
      <svg className={styles.headerWave} viewBox="0 0 1672 42" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="header-wave-green"><stop stopColor="#002e27"/><stop offset=".48" stopColor="#005041"/><stop offset="1" stopColor="#1e856d"/></linearGradient></defs><path d="M0 0H1672V3H400Q340 3 286 19Q145 67 0 7Z" fill="url(#header-wave-green)"/><path d="M0 7Q145 67 286 19Q340 3 400 3H1672" fill="none" stroke="#fff" strokeWidth="11"/><path d="M0 4Q145 64 286 16Q340 0 400 0H1672" fill="none" stroke="#e9bd53" strokeWidth="5"/></svg>
    </header>

    <main className={styles.dashboard} id="home" aria-busy={loading}>
      <div className={styles.building} role="img" aria-label={t("Photograph of My Abode The Sirius residential building")}>
        <svg className={styles.buildingArtwork} viewBox="0 80 426 330" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <image href="/my-abode-sirius-community.png" width="1365" height="768" x="0" y="0"/>
        </svg>
      </div>

      <section className={styles.overview} aria-labelledby="community-heading">
        <div className={styles.communityIntro}><h1 id="community-heading">{t("Welcome to MY ABODE THE SIRIUS")}</h1>
          <p>{t("A Transparent & Smart Apartment Management System for our 20 Flats Community.")}</p>
          <div className={styles.facts}>
            <div><Building2/><strong>{t("20 Flats")}</strong></div>
            <div><Layers/><strong>{t("5 Floors")}</strong></div>
            <div><House/><strong>{t("4 Flats per Floor")}</strong></div>
            <div><Users/><strong>{t("One Community")}</strong></div>
          </div>
        </div>
      </section>

      <section className={`${styles.card} ${styles.finance}`} id="financial-transparency" aria-labelledby="finance-heading">
        <div className={styles.financeHeading}>
          <div className={styles.financeTitle}><ChartColumnIncreasing/><h2 id="finance-heading"><span className={styles.desktopTitle}>{t("Financial Transparency")}</span><span className={styles.mobileTitle}>{t("Financial Overview")}</span></h2></div>
          <div className={styles.periodCard}>
            <label className={`${styles.periodDropdown} ${styles.monthDropdown}`}><CalendarDays/><select id="reporting-month" aria-label={t("Reporting month")} value={selectedMonth} onChange={event => changeMonth(event.target.value)}>{availableMonths.map(month => <option key={month} value={month}>{new Date(Date.UTC(2000, Number(month) - 1, 1)).toLocaleDateString(locale, { month: "long" })}</option>)}</select><ChevronDown/></label>
            <label className={`${styles.periodDropdown} ${styles.yearDropdown}`}><select id="reporting-year" aria-label={t("Reporting year")} value={selectedYear} onChange={event => changeYear(event.target.value)}>{availableYears.map(year => <option key={year} value={year}>{year}</option>)}</select><ChevronDown/></label>
            <div className={styles.published}><span>{t("Live totals")}</span><span aria-label={t("Saved totals update live. Flat-wise Corpus Fund areas and amounts are public; resident and payment details are not.")} title={t("Saved totals update live. Flat-wise Corpus Fund areas and amounts are public; resident and payment details are not.")} className={snapshot ? styles.status : styles.unpublished}>{loading ? t("Loading…") : snapshot ? t("Live") : t("No records")}</span></div>
          </div>
        </div>
        <div className={styles.financeBody}>
          <div className={styles.metrics}>
            {[
              { label: previousBalanceMonth ? t("{month} Balance", { month: previousBalanceMonth }) : t("Previous Month Balance"), amount: snapshot?.opening_available_paise, Icon: Landmark, tone: "blue" },
              { label: selectedMonthName ? t("{month} Maintenance Received", { month: selectedMonthName }) : t("Current Month Maintenance Received"), amount: snapshot?.maintenance_received_paise, Icon: BadgeIndianRupee, tone: "green" },
              { label: t("Bank Interest Amount"), amount: snapshot?.other_income_paise, Icon: PiggyBank, tone: "cyan" },
              { label: selectedMonthName ? t("{month} Expenses", { month: selectedMonthName }) : t("Current Month Expenses"), amount: snapshot?.total_expenditure_paise, Icon: ReceiptText, tone: "red" },
              { label: t("Overall Available Balance"), amount: availableBalance, Icon: Wallet, tone: "teal" },
            ].map(({ label, amount, Icon, tone }) => <article key={label} className={`${styles.metric} ${styles[tone]}`}><Icon/><div><span>{label}</span><strong>{value(amount)}</strong></div></article>)}
          </div>
        </div>
        <p className={styles.liveNote}>{t("Saved totals update live. Flat-wise Corpus Fund areas and amounts are public; resident and payment details are not.")}</p>
        {failed && <p className={styles.error} role="status">{t("Live financial data is temporarily unavailable. Please try again later.")}</p>}
      </section>

      <section className={`${styles.card} ${styles.collection}`}>
        <div className={styles.collectionHeading}><h2><HandCoins/>{t("Maintenance Collection")}</h2><strong className={styles.percentage}>{collection === null ? "—" : `${Number(collection.toFixed(1))}%`}</strong></div>
        <div className={styles.track} role="progressbar" aria-label={t("Maintenance collected")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={collection ?? undefined}><i style={{ width: `${Math.max(0, Math.min(100, collection ?? 0))}%` }}/></div>
        <p className={styles.collectionCounts}>
          <span className={styles.paidCount}><Check/>{snapshot ? snapshot.fully_paid_flats : "—"} {t("Paid")}</span>
          <span className={styles.partialCount}><Clock3/>{snapshot ? snapshot.partially_paid_flats : "—"} {t("Partial")}</span>
          <span className={styles.pendingCount}><X/>{snapshot ? snapshot.unpaid_flats : "—"} {t("Pending")}</span>
        </p>
        <p className={styles.collectionTarget}>{t("Target")}: {value(snapshot?.net_collectible_maintenance_paise)}</p>
      </section>

      <section className={`${styles.card} ${styles.expenses}`} id="expenses">
        <h2><ChartPie/><span className={styles.expenseDesktopTitle}>{t("Expenditure Breakdown")}</span><span className={styles.expenseMobileTitle}>{t("Where Our Money Goes")}</span>{snapshot ? ` (${money(snapshot.total_expenditure_paise)})` : ""}</h2>
        <div className={styles.expenseBody}>
          <div className={styles.donut} style={{ background: donut.length && categoryTotal > 0n ? `conic-gradient(${donut.join(",")})` : "#e4ebef" }} role="img" aria-label={categories.length ? t("Expenditure by category") : t("No expenditure recorded")}><div><span>{t("Expenses")}</span><strong>{value(snapshot?.total_expenditure_paise)}</strong></div></div>
          <div className={styles.categoryList}>{categories.length ? categories.map(([category, amount], index) => <div key={category}><i style={{ background: chartColors[index % chartColors.length] }}/><span>{categoryLabel(category)}</span><strong>{money(amount)}</strong><small>({categoryTotal > 0n ? (Number((paise(amount) * 10000n + categoryTotal / 2n) / categoryTotal) / 100).toFixed(2) : "0.00"}%)</small></div>) : <p>{t("No expenditure has been recorded for this period.")}</p>}</div>
        </div>
      </section>

      <section className={styles.reportSection} id="reports" aria-label={t("Community reports")}>
        <h2><FileText/>{t("Quick Reports")}</h2>
        <div className={styles.shortcuts}>
        {[
          { Icon: FileText, label: "Monthly Statement", action: showReport },
          { Icon: ChartColumnIncreasing, label: "Annual Accounts", action: () => setInfo(`${annualAccountsSummary}\n\n${festivalAccountsSummary}`) },
          { Icon: ReceiptText, label: "Expenditure Details", action: showExpenditureDetails },
          { Icon: HistoryIcon, label: "Past Months", action: () => { const select = document.getElementById("reporting-month"); select?.focus(); select?.scrollIntoView({ behavior: "smooth", block: "center" }); } },
          { Icon: FileDown, label: "Download Reports (PDF)", action: () => { void downloadPdf(); } },
          { Icon: Share2, label: "Share Statement", action: shareStatement },
        ].map(({ Icon, label, action }) => {
          return <button type="button" key={label} onClick={action}><Icon/><strong>{t(label)}</strong></button>;
        })}
        </div>
      </section>

      <aside className={styles.updates} id="updates">
        <h2><Megaphone/>{t("Community Updates")}<button onClick={() => setInfo(t("No official notices have been published yet."))}>{t("View All")} <span aria-hidden>→</span></button></h2>
        <p className={styles.emptyUpdates}>{t("No official notices have been published yet.")}</p>
      </aside>

      <section className={`${styles.card} ${styles.publicCorpus}`} aria-labelledby="public-corpus-heading">
        <div className={styles.publicCorpusHeading}>
          <div><Building2 aria-hidden="true"/><h2 id="public-corpus-heading">{t("Corpus Fund by Flat")}</h2></div>
          {publicCorpus && <p>{t("Rate per sq ft")}: <strong>{formatInr(publicCorpus.ratePaisePerSqFt)} / {t("sq ft")}</strong> · {publicCorpus.flats.length} {t("Flats")}</p>}
        </div>
        {publicCorpusFailed
          ? <p className={styles.publicCorpusMessage} role="status">{t("Public Corpus Fund details are temporarily unavailable.")}</p>
          : !publicCorpus
            ? <p className={styles.publicCorpusMessage} role="status">{t("Loading Corpus Fund details…")}</p>
            : !publicCorpus.flats.length
              ? <p className={styles.publicCorpusMessage}>{t("No public flat-wise Corpus Fund details are available.")}</p>
              : <div className={styles.publicCorpusFloors}>
                {[5, 4, 3, 2, 1].map(floor => {
                  const floorFlats = publicCorpus.flats.filter(flat => flat.floorNumber === floor);
                  return <section className={styles.publicCorpusFloor} key={floor}>
                    <h3>{t("Floor")} {floor}<small>{floorFlats.length} {t("Flats")}</small></h3>
                    <div>{floorFlats.map(flat => <article key={flat.flatNumber}>
                      <b>{flat.flatNumber}</b>
                      <span>{flat.areaSqFt === null ? t("Area not set") : `${flat.areaSqFt.toLocaleString("en-IN")} ${t("sq ft")}`}</span>
                      <strong>{flat.contributionPaise === null
                        ? t("Area not set")
                        : `${t("Total Amount")}: ${formatInr(flat.contributionPaise)}`}</strong>
                    </article>)}</div>
                  </section>;
                })}
              </div>}
      </section>
    </main>

    <button className={styles.mobileLogin} onClick={onLogin}><UserRound/>{t("Admin Login")}</button>
    <nav className={styles.mobileNav} aria-label={t("Mobile navigation")}>
      <a href="#home" className={activeNav === "home" ? styles.mobileActive : ""} onClick={() => setActiveNav("home")}><House/><span>{t("Home")}</span></a>
      <a href="#financial-transparency" className={activeNav === "financial-transparency" ? styles.mobileActive : ""} onClick={() => setActiveNav("financial-transparency")}><Wallet/><span>{t("Accounts")}</span></a>
      <a href="#expenses" className={activeNav === "expenses" ? styles.mobileActive : ""} onClick={() => setActiveNav("expenses")}><ChartPie/><span>{t("Expenses")}</span></a>
      <a href="#reports" className={activeNav === "reports" ? styles.mobileActive : ""} onClick={() => setActiveNav("reports")}><FileText/><span>{t("Reports")}</span></a>
      <button onClick={() => setInfo(navInfo.Notices)}><Bell/><span>{t("Notices")}</span></button>
    </nav>
    <footer className={styles.footer}><div><span><Wallet/>{t("Live Financial Data")}</span><b>|</b><span><Handshake/>{t("Transparent")}</span><b>|</b><span><ShieldCheck/>{t("Secure")}</span><b>|</b><span><HeartHandshake/>{t("Community Managed")}</span></div><p>{t("MY ABODE THE SIRIUS")} © {currentPeriod ? currentPeriod.slice(0, 4) : ""}</p></footer>
    {info && <div className={styles.modalBackdrop} onClick={() => setInfo(null)}><section className={styles.infoModal} role="dialog" aria-modal="true" aria-label={t("Community information")} onClick={event => event.stopPropagation()}><button aria-label={t("Close information")} onClick={() => setInfo(null)}><X/></button><h2>{t("Community Information")}</h2><p>{t(info)}</p></section></div>}
  </div>;
}

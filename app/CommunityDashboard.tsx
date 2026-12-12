"use client";

import { useEffect, useState } from "react";
import { BadgeIndianRupee, Bell, Building2, CalendarDays, ChartColumnIncreasing, ChartPie, Check, ChevronDown, Clock3, FileDown, FileText, HandCoins, Handshake, HeartHandshake, History as HistoryIcon, House, Layers, Menu, Megaphone, PartyPopper, Phone, ReceiptText, Share2, ShieldCheck, TrendingUp, Users, UserRound, Wallet, X } from "lucide-react";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { availableBalancePaise, FinancialSummary, formatInr, paise } from "@/src/lib/finance/public-transparency";
import { currentReportingMonth, formatBillingMonth, previousBillingMonth } from "@/src/lib/finance/reporting-period";
import { useLanguage } from "@/src/lib/language";
import styles from "./community-dashboard.module.css";

type History = { billing_month: string; total_income_paise: string | number; total_expenditure_paise: string | number };
type ExpenditureRow = { billing_month: string; category: string; amount_paise: string | number };
type PublicCorpusFlat = { flatNumber: string; floorNumber: number; areaSqFt: number | null; contributionPaise: string | null };
type PublicCorpusResponse = { ratePaisePerSqFt: string; flats: PublicCorpusFlat[] };
const chartColors = ["#009b75", "#04b9cf", "#ffc45c", "#984ced", "#149bff", "#98a4ae"];
const money = (value: string | number | bigint | null | undefined) => formatInr(value).replace(/\.00$/, "");
const parseExpenditureRows = (value: unknown): ExpenditureRow[] => {
  if (!Array.isArray(value)) throw new Error("The expenditure response has an invalid shape.");
  return value.map((row: unknown) => {
    if (typeof row !== "object" || row === null ||
      !("billing_month" in row) || typeof row.billing_month !== "string" ||
      !("category" in row) || typeof row.category !== "string" ||
      !("amount_paise" in row) || (typeof row.amount_paise !== "string" && typeof row.amount_paise !== "number")) {
      throw new Error("The expenditure response has an invalid shape.");
    }
    return {
      billing_month: row.billing_month,
      category: row.category,
      amount_paise: row.amount_paise,
    };
  });
};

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
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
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
    let activeController: AbortController | null = null;
    let hasResolved = false;
    const refresh = async () => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      try {
        const response = await fetch(`/api/public/expenditure?period=${encodeURIComponent(expenditurePeriod)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Unable to load live expenditure totals.");
        const body: { rows?: unknown } = await response.json();
        setExpenditureRows(parseExpenditureRows(body.rows));
        setExpenditureFailed(false);
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) {
          setExpenditureFailed(true);
          if (!hasResolved) setExpenditureRows([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          hasResolved = true;
          setExpenditureLoading(false);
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
  }, [expenditureOpen, expenditurePeriod]);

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
    ? availableBalancePaise(
      snapshot.opening_available_paise,
      snapshot.maintenance_received_paise,
      snapshot.other_income_paise,
      snapshot.total_expenditure_paise,
    )
    : undefined;
  const pendingFlatCount = snapshot
    ? snapshot.unpaid_flats + snapshot.partially_paid_flats
    : null;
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
  const reportUrl = snapshot ? `/financial/${snapshot.billing_month.slice(0, 7)}` : null;
  const showReport = () => reportUrl ? window.location.assign(reportUrl) : setInfo("No financial records are available for this period yet.");
  const showExpenditureDetails = () => {
    if (!snapshot) {
      setInfo("No financial records are available for this period yet.");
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
    ? history.map(row => `${new Date(`${row.billing_month}T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" })} — ${t("Income")} ${money(row.total_income_paise)} · ${t("Expenses")} ${money(row.total_expenditure_paise)}`).join("\n")
    : t("No financial activity is available for this period.");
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
  const downloadReportsPdf = async () => {
    if (!snapshot) {
      showReport();
      return;
    }

    try {
      const pdf = await PDFDocument.create();
      pdf.setTitle(`MY ABODE THE SIRIUS Financial Statement ${snapshot.billing_month.slice(0, 7)}`);
      pdf.setAuthor("MY ABODE THE SIRIUS");
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
      const page = pdf.addPage([595.28, 841.89]);
      const { width, height } = page.getSize();
      const margin = 44;
      const green = rgb(0, 0.27, 0.2);
      const muted = rgb(0.35, 0.42, 0.39);
      const reportAmount = (amount: string | number | bigint) => money(amount).replace("₹", "INR ");
      const drawRow = (label: string, amount: string | number | bigint, y: number) => {
        page.drawText(label, { x: margin, y, size: 11, font, color: muted, maxWidth: 340 });
        const value = reportAmount(amount);
        page.drawText(value, {
          x: width - margin - boldFont.widthOfTextAtSize(value, 11),
          y,
          size: 11,
          font: boldFont,
          color: green,
        });
      };

      page.drawRectangle({ x: 0, y: height - 122, width, height: 122, color: green });
      page.drawText("MY ABODE THE SIRIUS", { x: margin, y: height - 52, size: 21, font: boldFont, color: rgb(1, 1, 1) });
      page.drawText("Monthly Financial Statement", { x: margin, y: height - 78, size: 13, font, color: rgb(0.9, 0.95, 0.92) });
      page.drawText(`Reporting period: ${snapshot.billing_month.slice(0, 7)}`, { x: margin, y: height - 101, size: 10, font, color: rgb(0.9, 0.95, 0.92) });

      let y = height - 158;
      page.drawText("Financial Summary", { x: margin, y, size: 14, font: boldFont, color: green });
      y -= 25;
      drawRow("Previous available balance", snapshot.opening_available_paise, y); y -= 21;
      drawRow("Maintenance received", snapshot.maintenance_received_paise, y); y -= 21;
      drawRow("Other income", snapshot.other_income_paise, y); y -= 21;
      drawRow("Total expenditure", snapshot.total_expenditure_paise, y); y -= 21;
      drawRow("Monthly surplus", snapshot.monthly_surplus_paise, y); y -= 21;
      drawRow("Closing available balance", snapshot.closing_available_paise, y); y -= 34;

      page.drawText("Maintenance Collection", { x: margin, y, size: 14, font: boldFont, color: green }); y -= 23;
      page.drawText(`Fully paid flats: ${snapshot.fully_paid_flats}`, { x: margin, y, size: 10, font, color: muted });
      page.drawText(`Partially paid flats: ${snapshot.partially_paid_flats}`, { x: margin + 180, y, size: 10, font, color: muted });
      page.drawText(`Unpaid flats: ${snapshot.unpaid_flats}`, { x: margin + 365, y, size: 10, font, color: muted }); y -= 34;

      page.drawText("Expenditure by Category", { x: margin, y, size: 14, font: boldFont, color: green }); y -= 23;
      const categoryRows = Object.entries(snapshot.expenditure_categories ?? {});
      if (categoryRows.length) {
        for (const [category, amount] of categoryRows) {
          drawRow(category, amount, y);
          y -= 20;
        }
      } else {
        page.drawText("No category totals are available for this period.", { x: margin, y, size: 10, font, color: muted });
      }

      page.drawText("Public summary only. Resident names and payment details are not included.", {
        x: margin,
        y: 38,
        size: 9,
        font,
        color: muted,
      });

      const pdfBytes = await pdf.save();
      const pdfBuffer = new ArrayBuffer(pdfBytes.byteLength);
      new Uint8Array(pdfBuffer).set(pdfBytes);
      const url = URL.createObjectURL(new Blob([pdfBuffer], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `sirius-financial-statement-${snapshot.billing_month.slice(0, 7)}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error("Could not generate the public financial PDF.", error);
      setInfo(t("Unable to create the PDF report. Please try again."));
    }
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
        <button className={styles.login} aria-label={t("Admin Login")} onClick={onLogin}><UserRound fill="currentColor"/> <span>{t("Admin Login")}</span></button>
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
          <div className={styles.periodCard}>
            <label className={`${styles.periodDropdown} ${styles.monthDropdown}`}><CalendarDays/><select id="reporting-month" aria-label={t("Reporting month")} value={selectedMonth} disabled={!currentPeriod} onChange={event => changeMonth(event.target.value)}>{availableMonths.map(month => <option key={month} value={month}>{new Date(Date.UTC(2000, Number(month) - 1, 1)).toLocaleDateString(locale, { month: "long" })}</option>)}</select><ChevronDown/></label>
            <label className={`${styles.periodDropdown} ${styles.yearDropdown}`}><select id="reporting-year" aria-label={t("Reporting year")} value={selectedYear} disabled={!currentPeriod} onChange={event => changeYear(event.target.value)}>{availableYears.map(year => <option key={year} value={year}>{year}</option>)}</select><ChevronDown/></label>
            <div className={styles.published}><span>{t("Live totals")}</span><span aria-label={t("Saved totals update live. Flat-wise Corpus Fund areas and amounts are public; resident and payment details are not.")} title={t("Saved totals update live. Flat-wise Corpus Fund areas and amounts are public; resident and payment details are not.")} className={snapshot ? styles.status : styles.unpublished}>{loading ? t("Loading…") : snapshot ? t("Live") : t("No records")}</span></div>
          </div>
        </div>
        <div className={styles.financeBody}>
          <div className={styles.metrics}>
            {[
              { label: previousBalanceMonth ? t("{month} Balance", { month: previousBalanceMonth }) : t("Previous Month Balance"), amount: snapshot?.opening_available_paise, Icon: Wallet, tone: "blue" },
              { label: selectedMonthName ? t("{month} Maintenance Received", { month: selectedMonthName }) : t("Current Month Maintenance Received"), amount: snapshot?.maintenance_received_paise, Icon: BadgeIndianRupee, tone: "green" },
              { label: t("Other Income"), amount: snapshot?.other_income_paise, Icon: HandCoins, tone: "cyan" },
              { label: selectedMonthName ? t("{month} Expenses", { month: selectedMonthName }) : t("Current Month Expenses"), amount: snapshot?.total_expenditure_paise, Icon: ReceiptText, tone: "red" },
              { label: t("Overall Available Balance"), amount: availableBalance, Icon: Wallet, tone: "teal" },
            ].map(({ label, amount, Icon, tone }) => <article key={label} className={`${styles.metric} ${styles[tone]}`}><Icon/><div><span>{label}</span><strong>{value(amount)}</strong></div></article>)}
          </div>
        </div>
        <section className={styles.publicCorpus} aria-labelledby="public-corpus-heading">
          <div className={styles.publicCorpusHeading}>
            <div><Building2 aria-hidden="true"/><h3 id="public-corpus-heading">{t("Corpus Fund by Flat")}</h3></div>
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
                      <h4>{t("Floor")} {floor}<small>{floorFlats.length} {t("Flats")}</small></h4>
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

      <section className={`${styles.card} ${styles.pendingMaintenance}`}>
        <h2><Clock3/>{t("Pending Maintenance")}</h2>
        <p><span>{pendingFlatCount ?? "—"} {t("Flats Pending")}</span><strong>{t("Amount")}: {value(snapshot?.pending_maintenance_paise)}</strong></p>
      </section>

      <section className={`${styles.card} ${styles.expenses}`} id="expenses">
        <h2><ChartPie/><span className={styles.expenseDesktopTitle}>{t("Expenditure Breakdown")}</span><span className={styles.expenseMobileTitle}>{t("Where Our Money Goes")}</span>{snapshot ? ` (${money(snapshot.total_expenditure_paise)})` : ""}</h2>
        <div className={styles.expenseBody}>
          <div className={styles.donut} style={{ background: donut.length && categoryTotal > 0n ? `conic-gradient(${donut.join(",")})` : "#e4ebef" }} role="img" aria-label={categories.length ? t("Expenditure by category") : t("No expenditure recorded")}><div><span>{t("Expenses")}</span><strong>{value(snapshot?.total_expenditure_paise)}</strong></div></div>
          <div className={styles.categoryList}>{categories.length ? categories.map(([category, amount], index) => <div key={category}><i style={{ background: chartColors[index % chartColors.length] }}/><span>{categoryLabel(category)}</span><strong>{money(amount)}</strong><small>({categoryTotal > 0n ? (Number((paise(amount) * 10000n + categoryTotal / 2n) / categoryTotal) / 100).toFixed(2) : "0.00"}%)</small></div>) : <p>{t("No expenditure has been recorded for this period.")}</p>}</div>
        </div>
      </section>

      <section className={`${styles.card} ${styles.history}`} aria-label={t("Income versus expenditure")}>
        <h2><TrendingUp/><span>{t("Income vs Expenditure")} <small>{t("(Last 6 Months)")}</small></span></h2>
        <div className={styles.legend}><span><i/>{t("Income")}</span><span><i/>{t("Expenditure")}</span></div>
        {recentHistory.length ? <div className={styles.chart}>
          <div className={styles.axis}>{[5, 4, 3, 2, 1, 0].map(tick => <span key={tick}>{Math.round(chartCeiling / 100 / 1000 * tick / 5)}{tick ? "k" : ""}</span>)}</div>
          <div className={styles.plot}>{recentHistory.map(row => <div className={styles.barGroup} key={row.billing_month}><div><i title={`${t("Income")}: ${money(row.total_income_paise)}`} style={{ height: `${Number(paise(row.total_income_paise)) / chartCeiling * 100}%` }}/><b title={`${t("Expenditure")}: ${money(row.total_expenditure_paise)}`} style={{ height: `${Number(paise(row.total_expenditure_paise)) / chartCeiling * 100}%` }}/></div><span>{new Date(`${row.billing_month}T00:00:00`).toLocaleDateString(locale, { month: "short" })}</span></div>)}</div>
        </div> : <div className={styles.emptyChart}>{t("No financial activity is available for this period.")}</div>}
      </section>

      <section className={styles.reportSection} id="reports" aria-label={t("Community reports")}>
        <h2><FileText/>{t("Quick Reports")}</h2>
        <div className={styles.shortcuts}>
        {[
          { Icon: FileText, label: "Monthly Statement", action: () => snapshot ? window.print() : showReport() },
          { Icon: ChartColumnIncreasing, label: "Annual Accounts", action: () => setInfo(`${annualAccountsSummary}\n\n${festivalAccountsSummary}`) },
          { Icon: ReceiptText, label: "Expenditure Details", action: showExpenditureDetails },
          { Icon: HistoryIcon, label: "Past Months", action: () => { const select = document.getElementById("reporting-month"); select?.focus(); select?.scrollIntoView({ behavior: "smooth", block: "center" }); } },
          { Icon: FileDown, label: "Download Reports (PDF)", action: () => void downloadReportsPdf() },
          { Icon: Share2, label: "Share Statement", action: shareStatement },
        ].map(({ Icon, label, action }) => <button type="button" key={label} onClick={action} disabled={loading && label === "Expenditure Details"}><Icon/><strong>{t(label)}</strong></button>)}
        </div>
      </section>

      <aside className={styles.updates} id="updates">
        <h2><Megaphone/>{t("Community Updates")}<button onClick={() => setInfo(t("No official notices have been published yet."))}>{t("View All")} <span aria-hidden>→</span></button></h2>
        <p className={styles.emptyUpdates}>{t("No official notices have been published yet.")}</p>
      </aside>
    </main>

    <button className={styles.mobileLogin} onClick={onLogin}><UserRound/>{t("Admin Login")}</button>
    <nav className={styles.mobileNav} aria-label={t("Mobile navigation")}>
      <a href="#home" className={styles.mobileActive}><House/><span>{t("Home")}</span></a>
      <a href="#financial-transparency"><Wallet/><span>{t("Accounts")}</span></a>
      <a href="#expenses"><ChartPie/><span>{t("Expenses")}</span></a>
      <a href="#reports"><FileText/><span>{t("Reports")}</span></a>
      <button onClick={() => setInfo(navInfo.Notices)}><Bell/><span>{t("Notices")}</span></button>
    </nav>
    <footer className={styles.footer}><div><span><Wallet/>{t("Live Financial Data")}</span><b>|</b><span><Handshake/>{t("Transparent")}</span><b>|</b><span><ShieldCheck/>{t("Secure")}</span><b>|</b><span><HeartHandshake/>{t("Community Managed")}</span></div><p>{t("MY ABODE THE SIRIUS")} © {currentPeriod ? currentPeriod.slice(0, 4) : ""}</p></footer>
    {info && <div className={styles.modalBackdrop} onClick={() => setInfo(null)}><section className={styles.infoModal} role="dialog" aria-modal="true" aria-label={t("Community information")} onClick={event => event.stopPropagation()}><button aria-label={t("Close information")} onClick={() => setInfo(null)}><X/></button><h2>{t("Community Information")}</h2><p>{t(info)}</p></section></div>}
    {expenditureOpen && <div className={styles.modalBackdrop} onClick={() => setExpenditureOpen(false)}>
      <section className={`${styles.infoModal} ${styles.expenditureModal}`} role="dialog" aria-modal="true" aria-labelledby="expenditure-dialog-title" onClick={event => event.stopPropagation()}>
        <button aria-label={t("Close information")} onClick={() => setExpenditureOpen(false)}><X/></button>
        <h2 id="expenditure-dialog-title">{t("Expenditure Details")}</h2>
        <p className={styles.expenditurePeriod}>{t("Reporting period")}: {expenditureMonthLabel}</p>
        {expenditureLoading ? <p role="status">{t("Loading live totals...")}</p>
          : expenditureFailed ? <p role="status">{t("Unable to load live expenditure totals. Please try again.")}</p>
            : expenditureRows.length ? <div className={styles.expenditureTableWrap}>
              <table className={styles.expenditureTable}>
                <thead><tr><th scope="col">{t("Category")}</th><th scope="col">{t("Amount")}</th></tr></thead>
                <tbody>{expenditureRows.map(row => <tr key={row.category}>
                  <td data-label={t("Category")}>{categoryLabel(row.category)}</td>
                  <td data-label={t("Amount")}>{money(row.amount_paise)}</td>
                </tr>)}</tbody>
                <tfoot><tr><th scope="row">{t("Total Expenditure")}</th><td>{money(expenditureTotal)}</td></tr></tfoot>
              </table>
            </div>
            : <div className={styles.expenditureEmpty}><h3>{t("No expenses recorded")}</h3><p>{t("Expense totals appear here as soon as Admin records them. Only category totals are public.")}</p></div>}
      </section>
    </div>}
  </div>;
}

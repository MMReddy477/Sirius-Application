"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLanguage } from "@/src/lib/language";
import { FinancialSummary, formatInr } from "@/src/lib/finance/public-transparency";
import { formatBillingMonth } from "@/src/lib/finance/reporting-period";

type FinancialResponse = { snapshot?: FinancialSummary | null; error?: string };

export default function MonthlyStatementClient({ period }: { period: string }) {
  const { language, t, categoryLabel, locale } = useLanguage();
  const [snapshot, setSnapshot] = useState<FinancialSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const invalidPeriod = !/^(\d{4})-(0[1-9]|1[0-2])$/.test(period);

  useEffect(() => {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
    if (!match) return;

    const controller = new AbortController();
    fetch(`/api/public/financial?month=${match[2]}&year=${match[1]}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async response => {
        const body = await response.json() as FinancialResponse;
        if (!response.ok) throw new Error(body.error ?? "Unable to load the monthly statement.");
        setSnapshot(body.snapshot ?? null);
      })
      .catch(error => {
        if (error instanceof Error && error.name !== "AbortError") setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [period]);

  const monthLabel = formatBillingMonth(period, locale, { month: "long", year: false });
  const summaryRows = snapshot ? [
    [t("Previous Month Balance"), snapshot.opening_available_paise],
    [t("Current Month Maintenance Received"), snapshot.maintenance_received_paise],
    [t("Bank Interest Amount"), snapshot.other_income_paise],
    [t("Current Month Expenses"), snapshot.total_expenditure_paise],
    [t("Monthly Surplus"), snapshot.monthly_surplus_paise],
    [t("Closing Available Balance"), snapshot.closing_available_paise],
  ] as const : [];

  return (
    <main className="public-expenditure-page" lang={language}>
      <header>
        <div>
          <small>{t("MY ABODE THE SIRIUS")}</small>
          <h1>{t("Monthly Financial Statement")}</h1>
        </div>
        <div className="statement-page-actions">
          <Link href="/">{t("Back to public page")}</Link>
          <button type="button" onClick={() => window.print()}>{t("Print / PDF")}</button>
        </div>
      </header>
      <section>
        <div className="expenditure-meta">
          <span>{t("Reporting period")}: {monthLabel} {period.slice(0, 4)}</span>
          <span>{t("Status")}: {snapshot ? t("Live") : t("Not published")}</span>
        </div>
        {invalidPeriod ? (
          <div className="finance-empty" role="status"><p>{t("Select a valid reporting month.")}</p></div>
        ) : loading ? (
          <div className="finance-empty" role="status"><p>{t("Loading live totals...")}</p></div>
        ) : failed ? (
          <div className="finance-empty" role="status"><p>{t("Live financial data is temporarily unavailable. Please try again later.")}</p></div>
        ) : !snapshot ? (
          <div className="finance-empty" role="status">
            <h2>{t("No published financial statement for this period.")}</h2>
            <p>{t("Only approved public financial totals are shown here.")}</p>
          </div>
        ) : (
          <>
            <div className="monthly-statement-grid">
              {summaryRows.map(([label, amount]) => (
                <article key={label}>
                  <span>{label}</span>
                  <strong>{formatInr(amount)}</strong>
                </article>
              ))}
            </div>
            <div className="statement-collection">
              <h2>{t("Maintenance Collection")}</h2>
              <p>{t("Paid")}: {snapshot.fully_paid_flats} · {t("Partial")}: {snapshot.partially_paid_flats} · {t("Pending")}: {snapshot.unpaid_flats}</p>
            </div>
            <div className="statement-categories">
              <h2>{t("Expenditure by category")}</h2>
              {Object.entries(snapshot.expenditure_categories ?? {}).length ? (
                <table>
                  <thead><tr><th>{t("Category")}</th><th>{t("Amount")}</th></tr></thead>
                  <tbody>
                    {Object.entries(snapshot.expenditure_categories ?? {}).map(([category, amount]) => (
                      <tr key={category}><td>{categoryLabel(category)}</td><td>{formatInr(amount)}</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : <p>{t("No expenditure has been recorded for this period.")}</p>}
            </div>
            <p className="statement-privacy-note">{t("Only approved summary totals are shown. Resident names and payment details are not included.")}</p>
          </>
        )}
      </section>
    </main>
  );
}

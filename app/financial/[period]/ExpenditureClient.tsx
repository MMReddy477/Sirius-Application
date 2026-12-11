"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/src/lib/language";
import { formatInr } from "@/src/lib/finance/public-transparency";

type ExpenditureRow = {
  billing_month: string;
  category: string;
  amount_paise: string | number;
};

export default function ExpenditureClient({ period }: { period: string }) {
  const { language, t, categoryLabel } = useLanguage();
  const [rows, setRows] = useState<ExpenditureRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/public/expenditure?period=${encodeURIComponent(period)}`, { cache: "no-store", signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Unable to load live expenditure totals.");
        return response.json();
      })
      .then((body) => {
        setRows(body.rows ?? []);
      })
      .catch(error => {
        if (error.name !== "AbortError") {
          setRows([]);
          setFailed(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [period]);

  return (
    <main className="public-expenditure-page" lang={language}>
      <header>
        <div>
          <small>{t("MY ABODE THE SIRIUS")}</small>
          <h1>{t("Live expenditure report")}</h1>
        </div>
        <button type="button" onClick={() => window.print()}>{t("Print / PDF")}</button>
      </header>
      <section>
        <div className="expenditure-meta">
          <span>{t("Reporting period")}: {period}</span>
          <span>{t("Status")}: {t("Live")}</span>
        </div>
        {loading ? (
          <div className="finance-empty"><p>{t("Loading live totals...")}</p></div>
        ) : failed ? (
          <div className="finance-empty" role="status"><p>{t("Unable to load live expenditure totals. Please try again.")}</p></div>
        ) : rows.length === 0 ? (
          <div className="finance-empty">
            <h3>{t("No expenses recorded")}</h3>
            <p>{t("Expense totals appear here as soon as Admin records them. Only category totals are public.")}</p>
          </div>
        ) : (
          <table>
            <thead><tr><th>{t("Category")}</th><th>{t("Amount")}</th></tr></thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.billing_month}-${row.category}-${index}`}>
                  <td>{categoryLabel(row.category)}</td>
                  <td>{formatInr(row.amount_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}

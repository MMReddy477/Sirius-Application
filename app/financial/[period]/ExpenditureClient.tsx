"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/src/lib/language";
import { formatInr } from "@/src/lib/finance/public-transparency";

type ExpenditureRow = {
  transaction_date: string;
  category: string;
  description: string;
  amount_paise: string | number;
};

export default function ExpenditureClient({ period }: { period: string }) {
  const { language, t, categoryLabel, locale } = useLanguage();
  const [rows, setRows] = useState<ExpenditureRow[]>([]);
  const [snapshot, setSnapshot] = useState<{ statement_status: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/public/expenditure?period=${encodeURIComponent(period)}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Unable to load approved expenditure details.");
        return response.json();
      })
      .then((body) => {
        setRows(body.rows ?? []);
        setSnapshot(body.snapshot ?? null);
      })
      .catch(error => {
        if (error.name !== "AbortError") {
          setRows([]);
          setSnapshot(null);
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
          <h1>{t("Approved expenditure report")}</h1>
        </div>
        <button type="button" onClick={() => window.print()}>{t("Print / PDF")}</button>
      </header>
      <section>
        <div className="expenditure-meta">
          <span>{t("Reporting period")}: {period}</span>
          {snapshot && <span>{t("Status")}: {t(snapshot.statement_status)}</span>}
        </div>
        {loading ? (
          <div className="finance-empty"><p>{t("Loading approved records...")}</p></div>
        ) : failed ? (
          <div className="finance-empty" role="status"><p>{t("Unable to load approved expenditure details. Please try again.")}</p></div>
        ) : rows.length === 0 ? (
          <div className="finance-empty">
            <h3>{t("No approved expenditure details")}</h3>
            <p>{t("Transaction-level details appear only after authorized publication.")}</p>
          </div>
        ) : (
          <table>
            <thead><tr><th>{t("Date")}</th><th>{t("Category")}</th><th>{t("Description")}</th><th>{t("Amount")}</th></tr></thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.transaction_date}-${index}`}>
                  <td>{new Date(`${row.transaction_date}T00:00:00`).toLocaleDateString(locale)}</td>
                  <td>{categoryLabel(row.category)}</td>
                  <td>{row.description}</td>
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

import { currentReportingMonth } from "./reporting-period";

export type AdminFinancialSummary = {
  month: string;
  openingPaise: string;
  maintenanceReceivedPaise: string;
  otherIncomePaise: string;
  expensesPaise: string;
  closingPaise: string;
};

export type AdminCashFlow = {
  date: string;
  amount: string | number;
  kind: "maintenance" | "income" | "expense" | "refund" | "income_reversal";
};

export function isReportingMonth(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
}

export function nextReportingMonth(month: string) {
  if (!isReportingMonth(month)) throw new Error("Invalid reporting month.");
  const [year, monthNumber] = month.split("-").map(Number);
  return monthNumber === 12 ? `${year + 1}-01` : `${year}-${String(monthNumber + 1).padStart(2, "0")}`;
}

export function summarizeAdminCashFlows(month: string, flows: AdminCashFlow[]): AdminFinancialSummary {
  if (!isReportingMonth(month)) throw new Error("Invalid reporting month.");
  let opening = 0n;
  let received = 0n;
  let income = 0n;
  let expenses = 0n;
  for (const flow of flows) {
    if ((typeof flow.amount === "number" && !Number.isSafeInteger(flow.amount)) || !/^\d+$/.test(String(flow.amount))) {
      throw new Error("Invalid accounting amount.");
    }
    const amount = BigInt(flow.amount);
    const dated = /^\d{4}-\d{2}-\d{2}$/.test(flow.date);
    const date = new Date(flow.date);
    if (Number.isNaN(date.getTime())) throw new Error("Invalid accounting date.");
    const flowMonth = dated ? flow.date.slice(0, 7) : currentReportingMonth(date);
    const debit = flow.kind === "expense" || flow.kind === "income_reversal";
    if (flowMonth < month) opening += debit ? -amount : amount;
    else if (flowMonth === month) {
      if (debit) expenses += amount;
      else if (flow.kind === "maintenance") received += amount;
      else income += amount;
    }
  }
  return {
    month, openingPaise: String(opening), maintenanceReceivedPaise: String(received),
    otherIncomePaise: String(income), expensesPaise: String(expenses),
    closingPaise: String(opening + received + income - expenses),
  };
}

export function isAdminFinancialSummary(value: unknown, month: string): value is AdminFinancialSummary {
  if (!value || typeof value !== "object") return false;
  const summary = value as Record<string, unknown>;
  return summary.month === month && ["openingPaise", "maintenanceReceivedPaise", "otherIncomePaise", "expensesPaise", "closingPaise"]
    .every(key => typeof summary[key] === "string" && /^-?\d+$/.test(summary[key] as string));
}

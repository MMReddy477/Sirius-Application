import { notifyFinanceUpdated } from "./updates";

export class ExpenseRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ExpenseRequestError";
  }
}

export type ExpenseApiRecord = {
  id: string;
  category: string;
  expenseDate: string;
  amountPaise: string;
  description: string;
  billAvailable: boolean;
  billNumber: string | null;
  tankerQuantity?: string | null;
  tankerCount?: number | null;
  tankerSupplier?: string | null;
  tankerRatePaise?: string | null;
  canEdit: boolean;
  canDelete: boolean;
};

type ExpenseErrorPayload = { error?: { code?: string; message?: string } };

async function readExpenseResponse<T>(response: Response): Promise<T> {
  let payload: T & ExpenseErrorPayload;
  try {
    payload = await response.json() as T & ExpenseErrorPayload;
  } catch {
    throw new ExpenseRequestError("The expense service returned an invalid response.", response.status, "invalid_response");
  }
  if (!response.ok) {
    throw new ExpenseRequestError(
      payload.error?.message ?? "The expense request could not be completed.",
      response.status,
      payload.error?.code ?? "request_failed",
    );
  }
  return payload;
}

export async function getExpenses(): Promise<ExpenseApiRecord[]> {
  const response = await fetch("/api/admin/expenses", { cache: "no-store" });
  const payload = await readExpenseResponse<{ expenses?: ExpenseApiRecord[] }>(response);
  if (!Array.isArray(payload.expenses)) {
    throw new ExpenseRequestError("The expense service returned an invalid record list.", response.status, "invalid_response");
  }
  for (const expense of payload.expenses) {
    if (
      !expense
      || typeof expense.id !== "string"
      || typeof expense.category !== "string"
      || !/^\d{4}-\d{2}-\d{2}$/.test(expense.expenseDate)
      || !/^[1-9]\d*$/.test(expense.amountPaise)
      || typeof expense.description !== "string"
      || typeof expense.billAvailable !== "boolean"
      || !(typeof expense.billNumber === "string" || expense.billNumber === null)
      || (expense.tankerQuantity !== undefined && !(typeof expense.tankerQuantity === "string" || expense.tankerQuantity === null))
      || (expense.tankerCount !== undefined && !(typeof expense.tankerCount === "number" || expense.tankerCount === null))
      || (expense.tankerSupplier !== undefined && !(typeof expense.tankerSupplier === "string" || expense.tankerSupplier === null))
      || (expense.tankerRatePaise !== undefined && !(typeof expense.tankerRatePaise === "string" || expense.tankerRatePaise === null))
      || typeof expense.canEdit !== "boolean"
      || typeof expense.canDelete !== "boolean"
    ) {
      throw new ExpenseRequestError("The expense service returned a malformed record.", response.status, "invalid_response");
    }
  }
  return payload.expenses;
}

export async function saveExpense(form: FormData) {
  const response = await fetch("/api/admin/expenses", {
    method: "POST",
    body: form,
  });
  const payload = await readExpenseResponse<{ expenseId?: string }>(response);
  if (!payload.expenseId) {
    throw new ExpenseRequestError("The expense service did not confirm the saved record.", response.status, "invalid_response");
  }
  notifyFinanceUpdated();
  return payload.expenseId;
}

export async function updateExpense(input: {
  expenseId: string;
  category: string;
  expenseDate: string;
  amountPaise: string;
  description: string;
}): Promise<void> {
  const response = await fetch("/api/admin/expenses", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await readExpenseResponse<{ updated?: boolean }>(response);
  if (payload.updated !== true) {
    throw new ExpenseRequestError("The expense service did not confirm the update.", response.status, "invalid_response");
  }
  notifyFinanceUpdated();
}

export async function deleteExpense(expenseId: string): Promise<{ storageCleanupWarning?: string }> {
  const response = await fetch("/api/admin/expenses", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expenseId }),
  });
  const payload = await readExpenseResponse<{ deleted?: boolean; storageCleanupWarning?: string }>(response);
  if (payload.deleted !== true) {
    throw new ExpenseRequestError("The expense service did not confirm record deletion.", response.status, "invalid_response");
  }
  notifyFinanceUpdated();
  return payload;
}

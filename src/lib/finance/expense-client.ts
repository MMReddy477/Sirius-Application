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

export async function saveExpense(form: FormData) {
  const response = await fetch("/api/admin/expenses", {
    method: "POST",
    body: form,
  });
  let payload: { expenseId?: string; error?: { code?: string; message?: string } };
  try {
    payload = await response.json() as typeof payload;
  } catch {
    throw new ExpenseRequestError("The expense service returned an invalid response.", response.status, "invalid_response");
  }
  if (!response.ok) {
    throw new ExpenseRequestError(
      payload.error?.message ?? "The expense could not be saved.",
      response.status,
      payload.error?.code ?? "request_failed",
    );
  }
  if (!payload.expenseId) {
    throw new ExpenseRequestError("The expense service did not confirm the saved record.", response.status, "invalid_response");
  }
  return payload.expenseId;
}

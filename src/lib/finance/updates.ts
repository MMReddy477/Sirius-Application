export const financeUpdatedEvent = "sirius-finance-updated";

export function notifyFinanceUpdated() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(financeUpdatedEvent));
}

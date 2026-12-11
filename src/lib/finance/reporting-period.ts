export function currentReportingMonth(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-IN", { year: "numeric", month: "2-digit", timeZone: "Asia/Kolkata" }).formatToParts(date);
  return `${parts.find(part => part.type === "year")!.value}-${parts.find(part => part.type === "month")!.value}`;
}

export function previousBillingMonth(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return "";
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (!year || monthNumber < 1 || monthNumber > 12) return "";
  const previous = new Date(Date.UTC(year, monthNumber - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatBillingMonth(
  month: string,
  locale: string,
  options: { month?: "long" | "short"; year?: boolean } = {},
): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return "";
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (!year || monthNumber < 1 || monthNumber > 12) return "";

  const date = new Date(Date.UTC(year, monthNumber - 1, 1));
  const format: Intl.DateTimeFormatOptions = {
    month: options.month ?? "short",
    timeZone: "UTC",
  };
  if (options.year !== false) format.year = "numeric";
  return date.toLocaleDateString(locale, format);
}

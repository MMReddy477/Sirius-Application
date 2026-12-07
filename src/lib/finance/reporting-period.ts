export function currentReportingMonth(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-IN", { year: "numeric", month: "2-digit", timeZone: "Asia/Kolkata" }).formatToParts(date);
  return `${parts.find(part => part.type === "year")!.value}-${parts.find(part => part.type === "month")!.value}`;
}

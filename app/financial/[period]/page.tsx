import MonthlyStatementClient from "./MonthlyStatementClient";

export const instant = false;

export default async function PublicExpenditurePage({
  params,
}: {
  params: Promise<{ period: string }>;
}) {
  const { period } = await params;
  return <MonthlyStatementClient period={period} />;
}

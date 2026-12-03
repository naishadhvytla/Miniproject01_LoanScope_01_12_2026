import { formatINR } from "@/lib/format/inr";

/** Monthly loan statement text (sent once per loan per month by the daily job). */
export type StatementFacts = {
  referenceNo: string;
  month: string; // "YYYY-MM", the month the statement covers
  paidCount: number;
  paidAmount: number;
  outstanding: number;
  overdueCount: number;
  nextDue: { date: string; amount: number } | null;
};

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function statementText(f: StatementFacts): { title: string; body: string } {
  const label = monthLabel(f.month);
  const parts = [
    f.paidCount === 0 ? `No EMIs were paid in ${label}.` : `In ${label} you paid ${f.paidCount} EMI${f.paidCount === 1 ? "" : "s"} totalling ${formatINR(Math.round(f.paidAmount))}.`,
    `Principal outstanding: ${formatINR(Math.round(f.outstanding))}.`,
  ];
  if (f.overdueCount > 0) parts.push(`${f.overdueCount} EMI${f.overdueCount === 1 ? " is" : "s are"} overdue. Please pay as soon as you can.`);
  if (f.nextDue) parts.push(`Next EMI: ${formatINR(Math.round(f.nextDue.amount))} due on ${f.nextDue.date}.`);
  else if (f.outstanding <= 0) parts.push("Your loan is fully repaid.");
  return { title: `${label} statement for loan ${f.referenceNo}`, body: parts.join(" ") };
}

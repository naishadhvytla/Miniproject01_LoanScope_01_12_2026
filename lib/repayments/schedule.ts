import { addMonths, amortisationSchedule } from "@/lib/finance/amortisation";
import type { EarlyWarningInput } from "@/lib/ml/early-warning";

const r2 = (n: number) => Math.round(n * 100) / 100;

export type InstalmentRow = {
  month_no: number;
  due_date: string;
  emi: number;
  principal: number;
  interest: number;
  opening_balance: number;
  closing_balance: number;
};

/**
 * The stored schedule: amounts in paise precision, the EMI rounded to the
 * rupee (as lenders do), and the last instalment absorbing every rounding
 * difference so the principal adds up exactly to the loan amount.
 */
export function buildSchedule(amount: number, annualRatePct: number, months: number, firstDueDate: string): InstalmentRow[] {
  const exact = amortisationSchedule(amount, annualRatePct, months, firstDueDate);
  const r = annualRatePct / 12 / 100;
  const emi = Math.round(exact[0]?.emi ?? 0);
  const rows: InstalmentRow[] = [];
  let balance = r2(amount);
  for (let m = 1; m <= months; m++) {
    const interest = r2(balance * r);
    const last = m === months;
    const principal = last ? balance : r2(Math.min(emi - interest, balance));
    const closing = r2(balance - principal);
    rows.push({
      month_no: m,
      due_date: addMonths(firstDueDate, m - 1),
      emi: r2(principal + interest),
      principal,
      interest,
      opening_balance: balance,
      closing_balance: closing,
    });
    balance = closing;
  }
  return rows;
}

export type StoredInstalment = InstalmentRow & { status: string; paid_amount: number; paid_at: string | null };

/** Today as YYYY-MM-DD in India time. */
export function todayIst(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Progress for the dashboard ring and summary. */
export function loanProgress(rows: StoredInstalment[]) {
  const amount = rows[0]?.opening_balance ?? 0;
  let principalRepaid = 0;
  let paidTotal = 0;
  for (const row of rows) {
    paidTotal += row.paid_amount;
    // A payment covers interest first, then principal.
    principalRepaid += Math.max(0, Math.min(row.principal, row.paid_amount - row.interest));
  }
  const next = rows.find((row) => row.status !== "paid") ?? null;
  return {
    amount,
    principalRepaid: r2(principalRepaid),
    pct: amount > 0 ? Math.min(100, Math.round((principalRepaid / amount) * 100)) : 0,
    paidTotal: r2(paidTotal),
    paidCount: rows.filter((row) => row.status === "paid").length,
    overdueCount: rows.filter((row) => row.status === "overdue").length,
    next,
    nextDue: next ? r2(next.emi - next.paid_amount) : 0,
  };
}

/**
 * Foreclosure quote: outstanding principal, interest accrued since the last
 * due date, anything overdue, and the lender's charge (RBI: none on
 * floating-rate loans to individuals; 4% assumed for fixed-rate loans here).
 */
export function foreclosureQuote(rows: StoredInstalment[], annualRatePct: number, rateType: "fixed" | "floating", today: string) {
  const unpaid = rows.filter((row) => row.status !== "paid");
  if (unpaid.length === 0) return null;
  const pastDue = unpaid.filter((row) => row.due_date <= today);
  const overdueAmount = r2(pastDue.reduce((s, row) => s + row.emi - row.paid_amount, 0));
  const firstFuture = unpaid.find((row) => row.due_date > today);
  const principalOutstanding = firstFuture ? firstFuture.opening_balance : 0;
  const lastDue = pastDue.at(-1)?.due_date ?? rows.filter((row) => row.due_date <= today).at(-1)?.due_date;
  const accrualStart = lastDue ?? (firstFuture ? addMonths(firstFuture.due_date, -1) : today);
  const days = Math.max(0, daysBetween(accrualStart, today));
  const accruedInterest = r2((principalOutstanding * annualRatePct * days) / 36_500);
  const chargePct = rateType === "floating" ? 0 : 4;
  const charge = r2((principalOutstanding * chargePct) / 100);
  return {
    principalOutstanding,
    accruedInterest,
    overdueAmount,
    chargePct,
    charge,
    total: r2(principalOutstanding + accruedInterest + overdueAmount + charge),
    remainingInterestSaved: r2(unpaid.filter((row) => row.due_date > today).reduce((s, row) => s + row.interest, 0) - accruedInterest),
  };
}

/** Repayment behaviour features for the early-warning model. */
export function behaviourFeatures(
  rows: StoredInstalment[],
  monthlyIncome: number | null,
  defaultProb: number | null,
  today: string,
  lastPaymentAt: string | null,
  disbursedOn: string,
): EarlyWarningInput {
  const due = rows.filter((row) => row.due_date <= today);
  const paid = due.filter((row) => row.status === "paid");
  const lateDays = paid.map((row) => Math.max(0, daysBetween(row.due_date, (row.paid_at ?? `${row.due_date}T00:00:00Z`).slice(0, 10))));
  const emi = rows[0]?.emi ?? 0;
  const since = lastPaymentAt ? lastPaymentAt.slice(0, 10) : disbursedOn;
  return {
    months_on_book: due.length,
    missed_ratio: due.length ? rows.filter((row) => row.status === "overdue").length / due.length : 0,
    late_ratio: paid.length ? lateDays.filter((d) => d > 0).length / paid.length : 0,
    avg_days_late: lateDays.length ? Math.min(60, lateDays.reduce((s, d) => s + d, 0) / lateDays.length) : 0,
    partial_count: rows.filter((row) => row.status === "partially_paid").length,
    currently_overdue: rows.some((row) => row.status === "overdue") ? 1 : 0,
    emi_to_income: monthlyIncome && monthlyIncome > 0 ? Math.min(0.9, emi / monthlyIncome) : 0.35,
    default_prob: defaultProb ?? 0.05,
    days_since_payment: Math.min(120, Math.max(0, daysBetween(since, today))),
  };
}

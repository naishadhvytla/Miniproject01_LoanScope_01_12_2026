import { emi, monthlyRate } from "./emi";

export type ScheduleRow = {
  month: number;
  /** ISO date (YYYY-MM-DD) when a start date is given. */
  dueDate: string | null;
  opening: number;
  emi: number;
  interest: number;
  principal: number;
  closing: number;
};

export type YearRow = { year: number; principal: number; interest: number; paid: number; closing: number };

/** Add whole months to a date, clamping to the month's last day (31 Jan + 1 = 28/29 Feb). */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/**
 * Month-by-month reducing-balance schedule. EMIs are kept at full precision;
 * the final instalment absorbs rounding so the closing balance is exactly 0.
 * `firstDueDate` (ISO) gives each row a due date one month apart.
 */
export function amortisationSchedule(
  principal: number,
  annualRatePct: number,
  months: number,
  firstDueDate?: string,
): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  if (principal <= 0 || months <= 0) return rows;
  const r = monthlyRate(annualRatePct);
  const payment = emi(principal, annualRatePct, months);
  let balance = principal;

  for (let month = 1; month <= months; month++) {
    const interest = balance * r;
    const isLast = month === months;
    const principalPart = isLast ? balance : payment - interest;
    const closing = isLast ? 0 : balance - principalPart;
    rows.push({
      month,
      dueDate: firstDueDate ? addMonths(firstDueDate, month - 1) : null,
      opening: balance,
      emi: isLast ? principalPart + interest : payment,
      interest,
      principal: principalPart,
      closing: Math.max(0, closing),
    });
    balance = closing;
  }
  return rows;
}

/** Group a schedule into loan years (months 1–12 = year 1, …). */
export function yearlySummary(schedule: ScheduleRow[]): YearRow[] {
  const years: YearRow[] = [];
  for (const row of schedule) {
    const year = Math.ceil(row.month / 12);
    let y = years[year - 1];
    if (!y) {
      y = { year, principal: 0, interest: 0, paid: 0, closing: 0 };
      years.push(y);
    }
    y.principal += row.principal;
    y.interest += row.interest;
    y.paid += row.emi;
    y.closing = row.closing;
  }
  return years;
}

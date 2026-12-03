import { amortisationSchedule } from "@/lib/finance/amortisation";
import { aprWithFees } from "@/lib/finance/apr";

/**
 * EMIs fall on the 5th. Loans disbursed by the 20th pay their first EMI on
 * the 5th of next month; later ones on the 5th of the month after.
 */
export function firstEmiDate(from: Date): string {
  const monthsAhead = from.getUTCDate() <= 20 ? 1 : 2;
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + monthsAhead, 5));
  return d.toISOString().slice(0, 10);
}

export type LoanTerms = {
  emi: number;
  totalInterest: number;
  totalPayable: number;
  processingFee: number;
  apr: number;
  firstEmiDate: string;
  preview: { month: number; dueDate: string; emi: number; principal: number; interest: number; closing: number }[];
};

/** Everything the pre-submit summary shows (PRD §8): EMI, interest, fee (with GST), APR, first EMI date. */
export function loanTerms(amount: number, annualRatePct: number, months: number, feePct: number, from = new Date()): LoanTerms {
  const first = firstEmiDate(from);
  const schedule = amortisationSchedule(amount, annualRatePct, months, first);
  const { emi, fees, apr } = aprWithFees({ principal: amount, annualRatePct, months, feePct });
  const totalPaid = schedule.reduce((s, r) => s + r.emi, 0);
  return {
    emi: round2(emi),
    totalInterest: round2(totalPaid - amount),
    totalPayable: round2(totalPaid + fees),
    processingFee: round2(fees),
    apr: Math.round(apr * 1000) / 1000,
    firstEmiDate: first,
    preview: schedule.slice(0, 6).map((r) => ({
      month: r.month,
      dueDate: r.dueDate!,
      emi: round2(r.emi),
      principal: round2(r.principal),
      interest: round2(r.interest),
      closing: round2(r.closing),
    })),
  };
}

/** Maximum loan-to-value for an amount (RBI slabs when the product has them). */
export function maxLtvFor(amount: number, rules: { max_ltv: number | null; ltv_slabs?: { up_to: number | null; max_ltv: number }[] }): number | null {
  if (rules.ltv_slabs && rules.ltv_slabs.length > 0) {
    for (const slab of rules.ltv_slabs) if (slab.up_to === null || amount <= slab.up_to) return slab.max_ltv;
  }
  return rules.max_ltv;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

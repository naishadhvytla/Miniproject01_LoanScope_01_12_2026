import { emi, monthlyRate, outstandingAfter } from "./emi";

/**
 * Prepayment (PRD §10.4): pay a lump sum after some EMIs, then either keep
 * the EMI and finish sooner ("reduce tenure") or keep the end date and pay a
 * smaller EMI ("reduce EMI"). Interest saved is compared with no prepayment.
 */
export type PrepaymentInput = {
  principal: number;
  annualRatePct: number;
  months: number;
  /** EMIs already paid before the prepayment. */
  paidMonths: number;
  lumpSum: number;
  /** Prepayment charge, % of the amount prepaid (0 for floating-rate home loans). */
  chargePct?: number;
};

export type PrepaymentOption = { emi: number; remainingMonths: number; remainingInterest: number; interestSaved: number };

export type PrepaymentResult = {
  originalEmi: number;
  outstanding: number;
  baselineRemainingInterest: number;
  lumpSumApplied: number;
  charge: number;
  reduceTenure: PrepaymentOption;
  reduceEmi: PrepaymentOption;
};

/** Pay `payment` monthly until `balance` is cleared; returns months and interest. */
function runOff(balance: number, annualRatePct: number, payment: number) {
  const r = monthlyRate(annualRatePct);
  let months = 0;
  let interest = 0;
  let b = balance;
  while (b > 0.005 && months < 1200) {
    const i = b * r;
    interest += i;
    b -= Math.min(payment - i, b);
    months++;
  }
  return { months, interest };
}

export function prepayment(input: PrepaymentInput): PrepaymentResult {
  const { principal, annualRatePct, months } = input;
  const paidMonths = Math.min(Math.max(0, Math.floor(input.paidMonths)), months);
  const originalEmi = emi(principal, annualRatePct, months);
  const outstanding = outstandingAfter(principal, annualRatePct, months, paidMonths);
  const remaining = months - paidMonths;
  const baselineRemainingInterest = Math.max(0, originalEmi * remaining - outstanding);

  const lumpSumApplied = Math.min(Math.max(0, input.lumpSum), outstanding);
  const charge = lumpSumApplied * ((input.chargePct ?? 0) / 100);
  const newBalance = outstanding - lumpSumApplied;

  const tenure = runOff(newBalance, annualRatePct, originalEmi);
  const newEmi = remaining > 0 ? emi(newBalance, annualRatePct, remaining) : 0;
  const reduceEmiInterest = Math.max(0, newEmi * remaining - newBalance);

  return {
    originalEmi,
    outstanding,
    baselineRemainingInterest,
    lumpSumApplied,
    charge,
    reduceTenure: {
      emi: originalEmi,
      remainingMonths: tenure.months,
      remainingInterest: tenure.interest,
      interestSaved: baselineRemainingInterest - tenure.interest - charge,
    },
    reduceEmi: {
      emi: newEmi,
      remainingMonths: remaining,
      remainingInterest: reduceEmiInterest,
      interestSaved: baselineRemainingInterest - reduceEmiInterest - charge,
    },
  };
}

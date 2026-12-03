/**
 * Core reducing-balance loan maths (PRD §10). All functions are pure and
 * work in rupees, annual percentage rates and months.
 *
 *   EMI = P × r × (1 + r)^n / ((1 + r)^n − 1),  r = annual% / 12 / 100
 */

/** Monthly rate as a fraction from an annual percentage (10.5 -> 0.00875). */
export const monthlyRate = (annualRatePct: number) => annualRatePct / 12 / 100;

export function emi(principal: number, annualRatePct: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const r = monthlyRate(annualRatePct);
  if (r === 0) return principal / months;
  const growth = (1 + r) ** months;
  return (principal * r * growth) / (growth - 1);
}

/** The loan amount a given EMI can repay (inverse of emi). */
export function principalFromEmi(monthlyEmi: number, annualRatePct: number, months: number): number {
  if (monthlyEmi <= 0 || months <= 0) return 0;
  const r = monthlyRate(annualRatePct);
  if (r === 0) return monthlyEmi * months;
  const growth = (1 + r) ** months;
  return (monthlyEmi * (growth - 1)) / (r * growth);
}

/**
 * Months needed to repay `principal` with a fixed EMI. Returns Infinity when
 * the EMI does not even cover the monthly interest (the loan never ends).
 */
export function tenureForEmi(principal: number, annualRatePct: number, monthlyEmi: number): number {
  if (principal <= 0) return 0;
  if (monthlyEmi <= 0) return Infinity;
  const r = monthlyRate(annualRatePct);
  if (r === 0) return principal / monthlyEmi;
  if (monthlyEmi <= principal * r) return Infinity;
  return -Math.log(1 - (r * principal) / monthlyEmi) / Math.log(1 + r);
}

export type LoanTotals = { emi: number; totalPayable: number; totalInterest: number };

export function loanTotals(principal: number, annualRatePct: number, months: number): LoanTotals {
  const e = emi(principal, annualRatePct, months);
  const totalPayable = e * months;
  return { emi: e, totalPayable, totalInterest: totalPayable - principal };
}

/** Outstanding principal after `paidMonths` EMIs. */
export function outstandingAfter(principal: number, annualRatePct: number, months: number, paidMonths: number): number {
  const r = monthlyRate(annualRatePct);
  const e = emi(principal, annualRatePct, months);
  if (r === 0) return Math.max(0, principal - e * paidMonths);
  const g = (1 + r) ** paidMonths;
  return Math.max(0, principal * g - (e * (g - 1)) / r);
}

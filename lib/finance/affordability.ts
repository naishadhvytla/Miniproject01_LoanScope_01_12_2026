import { emi, principalFromEmi } from "./emi";

/**
 * Home loan affordability (PRD §10.6). The loan is capped by three things:
 *  1. what you need: property price − down payment,
 *  2. RBI loan-to-value limits: 90% up to ₹30 Lakh, 80% up to ₹75 Lakh, 75% above,
 *  3. what your income supports at the target FOIR.
 */
export function rbiMaxLtv(loanAmount: number): number {
  if (loanAmount <= 3_000_000) return 0.9;
  if (loanAmount <= 7_500_000) return 0.8;
  return 0.75;
}

/**
 * Largest loan the LTV rules allow on a property of this price. Each band
 * allows up to (ratio × price) but never more than the band's ceiling; lower
 * bands allow a higher ratio, so the best of the three is the answer.
 *   e.g. ₹35 Lakh home -> ₹30 Lakh (band 1 ceiling), ₹1 Crore -> ₹75 Lakh.
 */
export function maxLoanByLtv(propertyPrice: number): number {
  if (propertyPrice <= 0) return 0;
  return Math.max(
    Math.min(propertyPrice * 0.9, 3_000_000),
    Math.min(propertyPrice * 0.8, 7_500_000),
    propertyPrice * 0.75,
  );
}

export function homeAffordability({
  propertyPrice,
  downPayment,
  monthlyIncome,
  existingEmis,
  annualRatePct,
  months,
  targetFoir = 0.5,
}: {
  propertyPrice: number;
  downPayment: number;
  monthlyIncome: number;
  existingEmis: number;
  annualRatePct: number;
  months: number;
  targetFoir?: number;
}) {
  const needed = Math.max(0, propertyPrice - downPayment);
  const ltvCap = maxLoanByLtv(propertyPrice);
  const affordableEmi = Math.max(0, monthlyIncome * targetFoir - existingEmis);
  const incomeCap = principalFromEmi(affordableEmi, annualRatePct, months);
  const loan = Math.min(needed, ltvCap, incomeCap);
  const limitedBy = loan === needed ? "need" : loan === ltvCap ? "ltv" : "income";
  const minDownPayment = Math.max(0, propertyPrice - Math.min(ltvCap, incomeCap));
  return {
    needed,
    ltvCap,
    incomeCap,
    loan,
    limitedBy: limitedBy as "need" | "ltv" | "income",
    emi: emi(loan, annualRatePct, months),
    ltv: propertyPrice > 0 ? loan / propertyPrice : 0,
    /** Extra cash needed on top of the planned down payment. */
    shortfall: Math.max(0, needed - loan),
    minDownPayment,
  };
}

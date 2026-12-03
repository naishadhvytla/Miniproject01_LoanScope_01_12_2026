import { emi } from "./emi";

/**
 * Balance transfer (PRD §10.5): move the outstanding loan to a lower rate and
 * see what is saved after the new lender's fees.
 */
export function balanceTransfer({
  outstanding,
  currentRatePct,
  newRatePct,
  remainingMonths,
  feePct = 0,
  otherCosts = 0,
}: {
  outstanding: number;
  currentRatePct: number;
  newRatePct: number;
  remainingMonths: number;
  feePct?: number;
  otherCosts?: number;
}) {
  const currentEmi = emi(outstanding, currentRatePct, remainingMonths);
  const newEmi = emi(outstanding, newRatePct, remainingMonths);
  const currentInterest = currentEmi * remainingMonths - outstanding;
  const newInterest = newEmi * remainingMonths - outstanding;
  const costs = outstanding * (feePct / 100) + otherCosts;
  const monthlySaving = currentEmi - newEmi;
  const netSavings = currentInterest - newInterest - costs;
  return {
    currentEmi,
    newEmi,
    monthlySaving,
    currentInterest,
    newInterest,
    costs,
    netSavings,
    worthIt: netSavings > 0,
    /** Months until EMI savings cover the switching costs (null if never). */
    breakEvenMonth: monthlySaving > 0 ? Math.ceil(costs / monthlySaving) : null,
  };
}

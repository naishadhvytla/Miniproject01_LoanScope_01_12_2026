import { emi } from "./emi";
import { impliedAnnualRate } from "./irr";

/**
 * APR including processing fee (PRD §10.3). You repay EMIs on the full loan
 * but receive the loan minus fees, so the true yearly cost is higher than the
 * headline rate. Fee GST (18% in India) is included when gstOnFee is true.
 */
export function aprWithFees({
  principal,
  annualRatePct,
  months,
  feePct = 0,
  feeFlat = 0,
  gstOnFee = true,
}: {
  principal: number;
  annualRatePct: number;
  months: number;
  feePct?: number;
  feeFlat?: number;
  gstOnFee?: boolean;
}) {
  const feeBeforeGst = principal * (feePct / 100) + feeFlat;
  const fees = feeBeforeGst * (gstOnFee ? 1.18 : 1);
  const payment = emi(principal, annualRatePct, months);
  return {
    emi: payment,
    fees,
    amountReceived: principal - fees,
    apr: impliedAnnualRate(principal - fees, payment, months),
    totalCost: payment * months - principal + fees,
  };
}

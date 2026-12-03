import { emi } from "./emi";

/**
 * The annual rate (reducing balance) at which `amountReceived` is exactly
 * repaid by `months` payments of `monthlyPayment`. Used for the effective
 * rate of flat-rate loans and for APR (amount received = loan − fees).
 * Solved by bisection, which is slow-but-sure and easy to explain.
 */
export function impliedAnnualRate(amountReceived: number, monthlyPayment: number, months: number): number {
  if (amountReceived <= 0 || monthlyPayment <= 0 || months <= 0) return 0;
  if (monthlyPayment * months <= amountReceived) return 0;
  let lo = 0;
  let hi = 200; // % a year — far above any real loan
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (emi(amountReceived, mid, months) > monthlyPayment) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

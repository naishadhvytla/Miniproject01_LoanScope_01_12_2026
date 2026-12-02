/**
 * EMI on a reducing-balance loan:
 *   EMI = P × r × (1 + r)^n / ((1 + r)^n − 1)
 * where P = principal, r = monthly rate (annual % / 12 / 100), n = months.
 * With a 0% rate the EMI is simply P / n.
 */
export function emi(principal: number, annualRatePct: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const r = annualRatePct / 12 / 100;
  if (r === 0) return principal / months;
  const growth = (1 + r) ** months;
  return (principal * r * growth) / (growth - 1);
}

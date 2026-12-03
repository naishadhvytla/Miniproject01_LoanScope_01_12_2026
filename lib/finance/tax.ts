/**
 * Indicative tax benefit (PRD §10.8) under the Income Tax Act, 1961.
 *  - Home loan, OLD regime: Sec 24(b) interest up to ₹2,00,000 a year for a
 *    self-occupied home; Sec 80C principal up to ₹1,50,000 (shared with PF,
 *    insurance etc.).
 *  - Home loan, NEW regime: no deduction for a self-occupied home.
 *  - Education loan: Sec 80E, full interest for up to 8 years, old regime only.
 * Tax saved = deduction × your slab rate × 1.04 (health and education cess).
 * Indicative only — rules change; consult a tax adviser.
 */
export const LIMIT_24B_SELF_OCCUPIED = 200_000;
export const LIMIT_80C = 150_000;
export const CESS = 0.04;

export type TaxInput = {
  loanType: "home" | "education";
  regime: "old" | "new";
  interestPaidInYear: number;
  principalPaidInYear: number;
  /** Your marginal slab rate in % (e.g. 5, 20, 30). */
  slabRatePct: number;
  /** 80C already used by PF, insurance, ELSS… */
  other80C?: number;
};

export function taxBenefit(input: TaxInput) {
  const rate = (input.slabRatePct / 100) * (1 + CESS);
  const lines: { section: string; deduction: number; note: string }[] = [];

  if (input.regime === "new") {
    return { lines, totalDeduction: 0, taxSaved: 0, note: "The new tax regime does not allow these deductions." };
  }

  if (input.loanType === "home") {
    const d24 = Math.min(Math.max(0, input.interestPaidInYear), LIMIT_24B_SELF_OCCUPIED);
    lines.push({ section: "24(b)", deduction: d24, note: "Interest on a self-occupied home, up to ₹2,00,000" });
    const room80C = Math.max(0, LIMIT_80C - Math.max(0, input.other80C ?? 0));
    const d80c = Math.min(Math.max(0, input.principalPaidInYear), room80C);
    lines.push({ section: "80C", deduction: d80c, note: "Principal repaid, within the ₹1,50,000 80C limit" });
  } else {
    lines.push({ section: "80E", deduction: Math.max(0, input.interestPaidInYear), note: "All interest, for up to 8 years" });
  }

  const totalDeduction = lines.reduce((s, l) => s + l.deduction, 0);
  return { lines, totalDeduction, taxSaved: totalDeduction * rate, note: null };
}

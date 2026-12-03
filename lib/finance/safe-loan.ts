import { principalFromEmi } from "./emi";

/**
 * Safe Loan Estimator (PRD §10.2). Indicative only: real eligibility needs a
 * credit report.
 *
 * FOIR (fixed obligations to income ratio) = all EMIs ÷ monthly income.
 * The safe EMI is the smaller of:
 *   1. what keeps total FOIR at the target, and
 *   2. what is left after expenses and existing EMIs, minus a 10% buffer.
 */
export type ComfortZone = "safe" | "stretch" | "risky";

export const ZONE_LIMITS = { safe: 0.4, stretch: 0.55 } as const;

export function zoneForFoir(foir: number): ComfortZone {
  if (foir <= ZONE_LIMITS.safe) return "safe";
  if (foir <= ZONE_LIMITS.stretch) return "stretch";
  return "risky";
}

export type SafeLoanInput = {
  monthlyIncome: number;
  otherIncome: number;
  monthlyExpenses: number;
  existingEmis: number;
  annualRatePct: number;
  months: number;
  /** Target FOIR as a ratio, e.g. 0.4 for 40%. */
  targetFoir: number;
};

export type SafeLoanResult = {
  totalIncome: number;
  currentFoir: number;
  maxEmiByFoir: number;
  maxEmiByBudget: number;
  safeEmi: number;
  safeAmount: number;
  /** Limiting factor for the safe EMI. */
  limitedBy: "foir" | "budget" | "none";
  zone: ComfortZone;
  zones: { zone: ComfortZone; foir: number; emi: number; amount: number }[];
};

export const BUFFER_SHARE = 0.1;

export function safeLoan(input: SafeLoanInput): SafeLoanResult {
  const totalIncome = Math.max(0, input.monthlyIncome) + Math.max(0, input.otherIncome);
  const existing = Math.max(0, input.existingEmis);
  const currentFoir = totalIncome > 0 ? existing / totalIncome : 0;

  const maxEmiByFoir = Math.max(0, totalIncome * input.targetFoir - existing);
  const maxEmiByBudget = Math.max(0, totalIncome - input.monthlyExpenses - existing - totalIncome * BUFFER_SHARE);
  const safeEmi = Math.min(maxEmiByFoir, maxEmiByBudget);
  const limitedBy = safeEmi <= 0 ? "none" : maxEmiByFoir <= maxEmiByBudget ? "foir" : "budget";
  const zoneEmi = (foir: number) => Math.max(0, totalIncome * foir - existing);

  return {
    totalIncome,
    currentFoir,
    maxEmiByFoir,
    maxEmiByBudget,
    safeEmi,
    safeAmount: principalFromEmi(safeEmi, input.annualRatePct, input.months),
    limitedBy,
    zone: zoneForFoir(totalIncome > 0 ? (existing + safeEmi) / totalIncome : 1),
    zones: [
      { zone: "safe" as const, foir: ZONE_LIMITS.safe },
      { zone: "stretch" as const, foir: ZONE_LIMITS.stretch },
      { zone: "risky" as const, foir: 0.65 },
    ].map((z) => ({ ...z, emi: zoneEmi(z.foir), amount: principalFromEmi(zoneEmi(z.foir), input.annualRatePct, input.months) })),
  };
}

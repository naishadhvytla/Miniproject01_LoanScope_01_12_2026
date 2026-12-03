import { emi, tenureForEmi } from "./emi";
import { impliedAnnualRate } from "./irr";

/**
 * Interest type comparisons (PRD §10.3).
 */

/** Flat-rate EMI: interest is charged on the ORIGINAL amount for the whole tenure. */
export function flatRateEmi(principal: number, flatRatePct: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const totalInterest = principal * (flatRatePct / 100) * (months / 12);
  return (principal + totalInterest) / months;
}

export type FlatVsReducing = {
  flatEmi: number;
  flatInterest: number;
  /** The reducing-balance rate that costs the same as the flat loan. */
  effectiveRate: number;
  reducingEmi: number;
  reducingInterest: number;
};

export function flatVsReducing(principal: number, ratePct: number, months: number): FlatVsReducing {
  const flatEmi = flatRateEmi(principal, ratePct, months);
  const reducingEmi = emi(principal, ratePct, months);
  return {
    flatEmi,
    flatInterest: flatEmi * months - principal,
    effectiveRate: impliedAnnualRate(principal, flatEmi, months),
    reducingEmi,
    reducingInterest: reducingEmi * months - principal,
  };
}

export type RateShock = {
  shockPct: number;
  rate: number;
  /** If the bank keeps the tenure fixed, the EMI changes. */
  emiIfTenureFixed: number;
  /** If the bank keeps the EMI fixed, the tenure changes (Infinity = never repaid). */
  monthsIfEmiFixed: number;
  totalInterestIfTenureFixed: number;
};

/**
 * Fixed vs floating: show what a floating rate does if it moves by each shock
 * (e.g. −2 … +2 percentage points) right after the loan starts.
 */
export function rateShocks(principal: number, ratePct: number, months: number, shocks = [-2, -1, 0, 1, 2]): RateShock[] {
  const baseEmi = emi(principal, ratePct, months);
  return shocks.map((shockPct) => {
    const rate = Math.max(0, ratePct + shockPct);
    const e = emi(principal, rate, months);
    return {
      shockPct,
      rate,
      emiIfTenureFixed: e,
      monthsIfEmiFixed: tenureForEmi(principal, rate, baseEmi),
      totalInterestIfTenureFixed: e * months - principal,
    };
  });
}

export function simpleInterest(principal: number, ratePct: number, years: number): number {
  return principal * (ratePct / 100) * years;
}

/** Compound interest earned/owed, compounding `perYear` times a year. */
export function compoundInterest(principal: number, ratePct: number, years: number, perYear = 1): number {
  return principal * (1 + ratePct / 100 / perYear) ** (perYear * years) - principal;
}

/** Year-by-year balances for a simple vs compound chart. */
export function interestGrowth(principal: number, ratePct: number, years: number, perYear = 12) {
  return Array.from({ length: Math.max(0, Math.floor(years)) + 1 }, (_, year) => ({
    year,
    simple: principal + simpleInterest(principal, ratePct, year),
    compound: principal + compoundInterest(principal, ratePct, year, perYear),
  }));
}

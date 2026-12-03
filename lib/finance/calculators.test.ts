import { describe, expect, it } from "vitest";
import { homeAffordability, maxLoanByLtv, rbiMaxLtv } from "./affordability";
import { aprWithFees } from "./apr";
import { balanceTransfer } from "./balance-transfer";
import { compareOffers } from "./compare";
import { emi } from "./emi";
import { compoundInterest, flatRateEmi, flatVsReducing, interestGrowth, rateShocks, simpleInterest } from "./interest-types";
import { prepayment } from "./prepayment";
import { safeLoan, zoneForFoir } from "./safe-loan";
import { taxBenefit } from "./tax";

// Reference values computed independently in Python (see docs/PLAN.md M3 notes).

describe("flat vs reducing", () => {
  it("1 Lakh at 10% flat for 12 months is about 17.97% reducing", () => {
    expect(flatRateEmi(100_000, 10, 12)).toBeCloseTo(9166.6667, 3);
    expect(flatVsReducing(100_000, 10, 12).effectiveRate).toBeCloseTo(17.972, 2);
  });
  it("5 Lakh at 8% flat for 3 years is about 14.55% reducing", () => {
    const r = flatVsReducing(500_000, 8, 36);
    expect(r.flatEmi).toBeCloseTo(17222.2222, 3);
    expect(r.effectiveRate).toBeCloseTo(14.548, 2);
    expect(r.flatInterest).toBeGreaterThan(r.reducingInterest);
  });
});

describe("fixed vs floating rate shocks", () => {
  const shocks = rateShocks(1_000_000, 10.5, 60);
  it("keeps the base case unchanged", () => {
    const base = shocks.find((s) => s.shockPct === 0)!;
    expect(base.emiIfTenureFixed).toBeCloseTo(emi(1_000_000, 10.5, 60), 6);
    expect(base.monthsIfEmiFixed).toBeCloseTo(60, 6);
  });
  it("raises the EMI or the tenure when rates rise", () => {
    const up = shocks.find((s) => s.shockPct === 2)!;
    expect(up.emiIfTenureFixed).toBeCloseTo(emi(1_000_000, 12.5, 60), 6);
    expect(up.monthsIfEmiFixed).toBeGreaterThan(60);
  });
});

describe("simple vs compound", () => {
  it("matches textbook values", () => {
    expect(simpleInterest(100_000, 10, 3)).toBeCloseTo(30_000, 6);
    expect(compoundInterest(100_000, 10, 3)).toBeCloseTo(33_100, 4);
    expect(compoundInterest(100_000, 10, 3, 12)).toBeCloseTo(34_818.18, 1);
  });
  it("builds a yearly growth series", () => {
    const series = interestGrowth(100_000, 10, 3, 1);
    expect(series).toHaveLength(4);
    expect(series[3]!.compound).toBeCloseTo(133_100, 4);
  });
});

describe("APR", () => {
  it("adds fees to the true cost", () => {
    const r = aprWithFees({ principal: 100_000, annualRatePct: 12, months: 12, feePct: 2, gstOnFee: false });
    expect(r.emi).toBeCloseTo(8884.8789, 3);
    expect(r.apr).toBeCloseTo(15.8545, 2);
  });
  it("10 Lakh at 10.5% for 5 years with a 1% fee is about 10.94% APR", () => {
    expect(aprWithFees({ principal: 1_000_000, annualRatePct: 10.5, months: 60, feePct: 1, gstOnFee: false }).apr).toBeCloseTo(10.937, 2);
  });
  it("includes 18% GST on fees by default", () => {
    expect(aprWithFees({ principal: 100_000, annualRatePct: 12, months: 12, feePct: 2 }).fees).toBeCloseTo(2360, 6);
  });
});

describe("prepayment", () => {
  const r = prepayment({ principal: 3_000_000, annualRatePct: 8.5, months: 240, paidMonths: 24, lumpSum: 200_000 });
  it("finds the outstanding balance", () => {
    expect(r.originalEmi).toBeCloseTo(26034.697, 2);
    expect(r.outstanding).toBeCloseTo(2_875_308.7, 0);
  });
  it("reducing tenure saves more interest than reducing EMI", () => {
    expect(r.reduceTenure.remainingMonths).toBe(185);
    expect(r.reduceTenure.interestSaved).toBeCloseTo(622_876.5, -1);
    expect(r.reduceEmi.emi).toBeCloseTo(24223.78, 1);
    expect(r.reduceEmi.interestSaved).toBeCloseTo(191_157.6, -1);
  });
  it("never prepays more than is owed", () => {
    expect(prepayment({ principal: 100_000, annualRatePct: 10, months: 12, paidMonths: 6, lumpSum: 1e9 }).reduceTenure.remainingMonths).toBe(0);
  });
});

describe("balance transfer", () => {
  it("nets the fee against the interest saved", () => {
    const r = balanceTransfer({ outstanding: 2_500_000, currentRatePct: 9.5, newRatePct: 8.5, remainingMonths: 180, feePct: 0.5 });
    expect(r.currentEmi).toBeCloseTo(26105.62, 1);
    expect(r.newEmi).toBeCloseTo(24618.49, 1);
    expect(r.netSavings).toBeCloseTo(255_183.06, 0);
    expect(r.breakEvenMonth).toBe(Math.ceil(12_500 / (r.currentEmi - r.newEmi)));
    expect(r.worthIt).toBe(true);
  });
  it("flags a transfer that costs more than it saves", () => {
    expect(balanceTransfer({ outstanding: 200_000, currentRatePct: 10, newRatePct: 9.9, remainingMonths: 12, feePct: 2 }).worthIt).toBe(false);
  });
});

describe("home affordability", () => {
  it("applies RBI LTV bands", () => {
    expect(rbiMaxLtv(2_500_000)).toBe(0.9);
    expect(rbiMaxLtv(5_000_000)).toBe(0.8);
    expect(rbiMaxLtv(9_000_000)).toBe(0.75);
    expect(maxLoanByLtv(3_000_000)).toBe(2_700_000);
    expect(maxLoanByLtv(3_500_000)).toBe(3_000_000);
    expect(maxLoanByLtv(10_000_000)).toBe(7_500_000);
    expect(maxLoanByLtv(20_000_000)).toBe(15_000_000);
  });
  it("caps the loan by need, LTV and income", () => {
    const r = homeAffordability({ propertyPrice: 6_000_000, downPayment: 600_000, monthlyIncome: 100_000, existingEmis: 0, annualRatePct: 8.5, months: 240 });
    expect(r.ltvCap).toBe(4_800_000);
    expect(r.loan).toBe(Math.min(5_400_000, 4_800_000, r.incomeCap));
    expect(r.limitedBy).toBe("ltv");
    expect(r.shortfall).toBeCloseTo(5_400_000 - r.loan, 6);
  });
});

describe("compare offers", () => {
  it("picks the cheapest total cost", () => {
    const { rows, cheapestIndex } = compareOffers([
      { label: "A", principal: 500_000, annualRatePct: 11, months: 36, feePct: 2 },
      { label: "B", principal: 500_000, annualRatePct: 11.5, months: 36, feePct: 0 },
      { label: "C", principal: 500_000, annualRatePct: 12, months: 36, feePct: 0 },
    ]);
    expect(rows).toHaveLength(3);
    expect(cheapestIndex).toBe(rows.reduce((b, r, i) => (r.totalCost < rows[b]!.totalCost ? i : b), 0));
    expect(rows[0]!.apr).toBeGreaterThan(11);
  });
});

describe("safe loan", () => {
  it("limits the EMI by FOIR and budget", () => {
    const r = safeLoan({ monthlyIncome: 100_000, otherIncome: 0, monthlyExpenses: 40_000, existingEmis: 10_000, annualRatePct: 11, months: 60, targetFoir: 0.4 });
    expect(r.maxEmiByFoir).toBe(30_000);
    expect(r.maxEmiByBudget).toBe(40_000); // 1,00,000 − 40,000 − 10,000 − 10,000 buffer
    expect(r.safeEmi).toBe(30_000);
    expect(r.limitedBy).toBe("foir");
    expect(r.zone).toBe("safe");
    expect(r.safeAmount).toBeCloseTo(30_000 * ((1 + 11 / 1200) ** 60 - 1) / ((11 / 1200) * (1 + 11 / 1200) ** 60), 4);
  });
  it("returns zero when expenses use everything", () => {
    const r = safeLoan({ monthlyIncome: 30_000, otherIncome: 0, monthlyExpenses: 30_000, existingEmis: 0, annualRatePct: 11, months: 60, targetFoir: 0.5 });
    expect(r.safeEmi).toBe(0);
    expect(r.limitedBy).toBe("none");
  });
  it("labels comfort zones", () => {
    expect(zoneForFoir(0.3)).toBe("safe");
    expect(zoneForFoir(0.5)).toBe("stretch");
    expect(zoneForFoir(0.6)).toBe("risky");
  });
});

describe("tax benefit", () => {
  it("caps 24(b) and 80C for a home loan in the old regime", () => {
    const r = taxBenefit({ loanType: "home", regime: "old", interestPaidInYear: 250_000, principalPaidInYear: 120_000, slabRatePct: 30, other80C: 50_000 });
    expect(r.lines.map((l) => l.deduction)).toEqual([200_000, 100_000]);
    expect(r.taxSaved).toBeCloseTo(300_000 * 0.3 * 1.04, 6);
  });
  it("allows full education-loan interest under 80E", () => {
    expect(taxBenefit({ loanType: "education", regime: "old", interestPaidInYear: 90_000, principalPaidInYear: 0, slabRatePct: 20 }).taxSaved).toBeCloseTo(90_000 * 0.2 * 1.04, 6);
  });
  it("gives nothing in the new regime", () => {
    expect(taxBenefit({ loanType: "home", regime: "new", interestPaidInYear: 250_000, principalPaidInYear: 100_000, slabRatePct: 30 }).taxSaved).toBe(0);
  });
});

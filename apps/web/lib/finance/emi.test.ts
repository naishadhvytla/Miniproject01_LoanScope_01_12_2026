import { describe, expect, it } from "vitest";
import { amortisationSchedule, addMonths, yearlySummary } from "./amortisation";
import { emi, loanTotals, outstandingAfter, principalFromEmi, tenureForEmi } from "./emi";
import { impliedAnnualRate } from "./irr";

// Expected values were computed independently (Python) — see docs/PLAN.md M3 notes.
describe("emi", () => {
  it("matches the PRD acceptance value: ₹10,00,000 at 10.5% for 60 months ≈ ₹21,494 (±₹1)", () => {
    expect(Math.abs(emi(1_000_000, 10.5, 60) - 21_494)).toBeLessThanOrEqual(1);
    expect(emi(1_000_000, 10.5, 60)).toBeCloseTo(21493.9004, 3);
  });
  it("handles a zero rate", () => {
    expect(emi(120_000, 0, 12)).toBe(10_000);
  });
  it("returns 0 for empty inputs", () => {
    expect(emi(0, 10, 12)).toBe(0);
    expect(emi(100_000, 10, 0)).toBe(0);
  });
});

describe("loanTotals", () => {
  it("adds up EMI × months", () => {
    const t = loanTotals(1_000_000, 10.5, 60);
    expect(t.totalPayable).toBeCloseTo(21493.9004 * 60, 1);
    expect(t.totalInterest).toBeCloseTo(21493.9004 * 60 - 1_000_000, 1);
  });
});

describe("principalFromEmi", () => {
  it("inverts emi", () => {
    expect(principalFromEmi(21_494, 10.5, 60)).toBeCloseTo(1_000_004.63, 1);
    expect(principalFromEmi(emi(750_000, 9, 84), 9, 84)).toBeCloseTo(750_000, 4);
  });
});

describe("tenureForEmi", () => {
  it("finds the months needed for a fixed EMI", () => {
    expect(tenureForEmi(1_000_000, 10.5, 25_000)).toBeCloseTo(49.4474, 3);
  });
  it("is infinite when the EMI does not cover interest", () => {
    expect(tenureForEmi(1_000_000, 12, 10_000)).toBe(Infinity);
  });
});

describe("outstandingAfter", () => {
  it("matches the balance after 24 EMIs on a home loan", () => {
    expect(outstandingAfter(3_000_000, 8.5, 240, 24)).toBeCloseTo(2_875_308.7, 0);
  });
  it("is zero once the loan is repaid", () => {
    expect(outstandingAfter(100_000, 10, 12, 12)).toBeCloseTo(0, 4);
  });
});

describe("impliedAnnualRate", () => {
  it("recovers the rate from an EMI", () => {
    expect(impliedAnnualRate(1_000_000, emi(1_000_000, 10.5, 60), 60)).toBeCloseTo(10.5, 6);
  });
});

describe("amortisationSchedule", () => {
  const rows = amortisationSchedule(1_000_000, 10.5, 60, "2027-01-05");
  it("has one row per month and ends at zero", () => {
    expect(rows).toHaveLength(60);
    expect(rows.at(-1)!.closing).toBe(0);
  });
  it("repays exactly the principal", () => {
    expect(rows.reduce((s, r) => s + r.principal, 0)).toBeCloseTo(1_000_000, 6);
  });
  it("starts with mostly interest", () => {
    expect(rows[0]!.interest).toBeCloseTo(8750, 6); // 10,00,000 × 10.5% / 12
    expect(rows[0]!.principal).toBeCloseTo(21493.9004 - 8750, 3);
  });
  it("dates instalments monthly", () => {
    expect(rows[0]!.dueDate).toBe("2027-01-05");
    expect(rows[11]!.dueDate).toBe("2027-12-05");
  });
  it("summarises by year", () => {
    const years = yearlySummary(rows);
    expect(years).toHaveLength(5);
    expect(years.reduce((s, y) => s + y.principal, 0)).toBeCloseTo(1_000_000, 6);
    expect(years[4]!.closing).toBe(0);
  });
});

describe("addMonths", () => {
  it("clamps to the end of shorter months", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2027-11-15", 2)).toBe("2028-01-15");
  });
});

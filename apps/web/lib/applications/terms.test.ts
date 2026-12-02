import { describe, expect, it } from "vitest";
import { firstEmiDate, loanTerms, maxLtvFor } from "./terms";

describe("firstEmiDate", () => {
  it("is the 5th of next month up to the 20th, else the month after", () => {
    expect(firstEmiDate(new Date("2026-12-02T10:00:00Z"))).toBe("2027-01-05");
    expect(firstEmiDate(new Date("2026-12-20T10:00:00Z"))).toBe("2027-01-05");
    expect(firstEmiDate(new Date("2026-12-21T10:00:00Z"))).toBe("2027-02-05");
  });
});

describe("loanTerms", () => {
  const t = loanTerms(1_000_000, 10.5, 60, 2, new Date("2026-12-02T00:00:00Z"));
  it("matches the EMI formula (PRD §10 acceptance figure)", () => {
    expect(Math.round(t.emi)).toBe(21494);
  });
  it("adds 18% GST to the processing fee and reports a higher APR", () => {
    expect(t.processingFee).toBe(23600);
    expect(t.apr).toBeGreaterThan(10.5);
  });
  it("previews six dated months and sums interest correctly", () => {
    expect(t.preview).toHaveLength(6);
    expect(t.preview[0]).toMatchObject({ month: 1, dueDate: "2027-01-05" });
    expect(Math.abs(t.totalInterest - (t.emi * 60 - 1_000_000))).toBeLessThan(1);
  });
});

describe("maxLtvFor", () => {
  const home = { max_ltv: 0.9, ltv_slabs: [{ up_to: 3_000_000, max_ltv: 0.9 }, { up_to: 7_500_000, max_ltv: 0.8 }, { up_to: null, max_ltv: 0.75 }] };
  it("uses RBI slabs by loan size", () => {
    expect(maxLtvFor(2_500_000, home)).toBe(0.9);
    expect(maxLtvFor(5_000_000, home)).toBe(0.8);
    expect(maxLtvFor(20_000_000, home)).toBe(0.75);
  });
  it("falls back to the product's single LTV", () => {
    expect(maxLtvFor(100_000, { max_ltv: 0.75 })).toBe(0.75);
    expect(maxLtvFor(100_000, { max_ltv: null })).toBeNull();
  });
});

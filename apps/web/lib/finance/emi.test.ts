import { describe, expect, it } from "vitest";
import { emi } from "./emi";

describe("emi", () => {
  it("matches the PRD acceptance value: ₹10,00,000 at 10.5% for 60 months ≈ ₹21,494", () => {
    expect(Math.abs(emi(1_000_000, 10.5, 60) - 21_494)).toBeLessThanOrEqual(1);
  });
  it("handles a zero rate", () => {
    expect(emi(120_000, 0, 12)).toBe(10_000);
  });
  it("returns 0 for empty inputs", () => {
    expect(emi(0, 10, 12)).toBe(0);
    expect(emi(100_000, 10, 0)).toBe(0);
  });
});

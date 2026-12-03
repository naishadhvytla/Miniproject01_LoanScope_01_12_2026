import { describe, expect, it } from "vitest";
import { formatCompactINR, formatINR, formatLakhCrore, formatNumberIN, formatPercent, formatRatioPercent, formatTenure } from "./inr";

describe("formatINR", () => {
  it("uses Indian digit grouping", () => {
    expect(formatINR(1234567)).toBe("₹12,34,567");
    expect(formatINR(10000000)).toBe("₹1,00,00,000");
  });
  it("rounds to whole rupees by default", () => {
    expect(formatINR(21494.42)).toBe("₹21,494");
  });
  it("can show paise", () => {
    expect(formatINR(21494.4, { paise: true })).toBe("₹21,494.40");
  });
});

describe("formatNumberIN", () => {
  it("groups without a symbol", () => {
    expect(formatNumberIN(750000)).toBe("7,50,000");
  });
});

describe("formatLakhCrore", () => {
  it("labels lakhs", () => {
    expect(formatLakhCrore(500000)).toBe("₹5 Lakh");
    expect(formatLakhCrore(350000)).toBe("₹3.5 Lakh");
  });
  it("labels crores", () => {
    expect(formatLakhCrore(10000000)).toBe("₹1 Crore");
    expect(formatLakhCrore(12500000)).toBe("₹1.25 Crore");
  });
  it("shows small amounts in full", () => {
    expect(formatLakhCrore(75000)).toBe("₹75,000");
  });
});

describe("percent and tenure", () => {
  it("formats percentages", () => {
    expect(formatPercent(10.5)).toBe("10.5%");
    expect(formatRatioPercent(0.5)).toBe("50%");
  });
  it("formats tenure", () => {
    expect(formatTenure(60)).toBe("5 years");
    expect(formatTenure(12)).toBe("1 year");
    expect(formatTenure(18)).toBe("18 months");
  });
});

describe("formatCompactINR", () => {
  it("abbreviates for chart axes", () => {
    expect(formatCompactINR(50_000)).toBe("₹50K");
    expect(formatCompactINR(500_000)).toBe("₹5L");
    expect(formatCompactINR(12_000_000)).toBe("₹1.2Cr");
    expect(formatCompactINR(950)).toBe("₹950");
  });
});

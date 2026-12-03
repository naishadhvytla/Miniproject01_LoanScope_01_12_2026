import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { earlyWarning, EW_FEATURES } from "@/lib/ml/early-warning";
import { behaviourFeatures, buildSchedule, foreclosureQuote, loanProgress, type StoredInstalment } from "./schedule";

const stored = (rows: ReturnType<typeof buildSchedule>, paidUpTo: number, today: string): StoredInstalment[] =>
  rows.map((row) => {
    const paid = row.month_no <= paidUpTo;
    return {
      ...row,
      paid_amount: paid ? row.emi : 0,
      paid_at: paid ? `${row.due_date}T05:00:00.000Z` : null,
      status: paid ? "paid" : row.due_date < today ? "overdue" : "upcoming",
    };
  });

describe("buildSchedule", () => {
  const rows = buildSchedule(1_000_000, 10.5, 60, "2027-01-05");

  it("uses the rupee-rounded EMI (₹21,494 for ₹10 lakh at 10.5% over 60 months)", () => {
    expect(rows[0]!.emi).toBe(21494);
    expect(rows).toHaveLength(60);
  });

  it("repays exactly the loan amount and ends at zero", () => {
    const principal = rows.reduce((s, r) => s + r.principal, 0);
    expect(Math.round(principal * 100) / 100).toBe(1_000_000);
    expect(rows.at(-1)!.closing_balance).toBe(0);
    for (const r of rows) expect(Math.round((r.principal + r.interest) * 100) / 100).toBe(r.emi);
  });

  it("dates each instalment a month apart, clamping month ends", () => {
    const eom = buildSchedule(100_000, 12, 3, "2027-01-31");
    expect(eom.map((r) => r.due_date)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  });
});

describe("progress and foreclosure", () => {
  const rows = buildSchedule(500_000, 12, 24, "2027-01-10");

  it("reports principal repaid and the next instalment", () => {
    const p = loanProgress(stored(rows, 6, "2027-07-01"));
    expect(p.paidCount).toBe(6);
    expect(p.next?.month_no).toBe(7);
    expect(p.principalRepaid).toBeCloseTo(500_000 - rows[5]!.closing_balance, 1);
  });

  it("quotes no charge on floating-rate loans and 4% on fixed-rate loans", () => {
    const s = stored(rows, 7, "2027-07-20"); // January to July paid
    const floating = foreclosureQuote(s, 12, "floating", "2027-07-20")!;
    const fixed = foreclosureQuote(s, 12, "fixed", "2027-07-20")!;
    expect(floating.charge).toBe(0);
    expect(floating.principalOutstanding).toBe(rows[7]!.opening_balance);
    // 10 days of interest since the 10 July due date.
    expect(floating.accruedInterest).toBeCloseTo((rows[7]!.opening_balance * 12 * 10) / 36_500, 1);
    expect(fixed.charge).toBeCloseTo(rows[7]!.opening_balance * 0.04, 1);
  });

  it("adds overdue instalments to the quote", () => {
    const s = stored(rows, 6, "2027-07-20"); // July EMI missed
    const q = foreclosureQuote(s, 12, "floating", "2027-07-20")!;
    expect(q.overdueAmount).toBe(rows[6]!.emi);
  });
});

describe("early warning", () => {
  it("matches the Python model", () => {
    const cases = JSON.parse(readFileSync(join(process.cwd(), "test/fixtures/ml/early-warning-parity.json"), "utf8")) as { x: number[]; p: number }[];
    for (const c of cases) {
      const input = Object.fromEntries(EW_FEATURES.map((f, i) => [f, c.x[i]!])) as never;
      expect(earlyWarning(input).missProb).toBeCloseTo(c.p, 5);
    }
  });

  it("rates a borrower who keeps missing EMIs as high risk, with reasons", () => {
    const rows = buildSchedule(300_000, 14, 24, "2027-01-10");
    const today = "2027-07-20";
    const good = earlyWarning(behaviourFeatures(stored(rows, 7, today), 90_000, 0.03, today, "2027-07-10T05:00:00Z", "2026-12-10"));
    const bad = stored(rows, 3, today);
    const risky = earlyWarning(behaviourFeatures(bad, 30_000, 0.2, today, "2027-03-10T05:00:00Z", "2026-12-10"));
    expect(good.band).toBe("low");
    expect(risky.band).toBe("high");
    expect(risky.factors.map((f) => f.feature)).toContain("missed_ratio");
  });
});

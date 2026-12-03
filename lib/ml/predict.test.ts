import { describe, expect, it } from "vitest";
import { ACTIONABLE } from "./schema";
import { buildRow, predict, principalFromEmi, type ApplicantInput, type ProductInput } from "./predict";

const personal: ProductInput = {
  slug: "personal-loan", family: "personal", min_amount: 50_000, max_amount: 4_000_000, min_tenure_months: 12, max_tenure_months: 60,
  base_rate_min: 10.5, base_rate_max: 24, max_foir: 0.5, secured: false,
};
const prime: ApplicantInput = { monthly_income: 120_000, monthly_expenses: 35_000, existing_emi: 12_547, dependants: 1, years_in_job: 4, employment_type: "salaried", residence_type: "rented" };
const primeReport = {
  credit_score: 782, credit_utilisation: 0.18, active_accounts: 3, total_outstanding: 400_000, dpd_30_plus_12m: 0, dpd_30_plus_24m: 0, max_dpd_24m: 0,
  dpd_90_plus_24m: 0, written_off_count: 0, settled_count: 0, enquiries_6m: 1, enquiries_12m: 2, credit_age_months: 71, secured_share: 0.33, recent_delinquency: false,
};
const risky = { ...primeReport, credit_score: 590, credit_utilisation: 0.92, dpd_30_plus_12m: 3, dpd_30_plus_24m: 5, max_dpd_24m: 90, dpd_90_plus_24m: 1, enquiries_6m: 6, recent_delinquency: true };

describe("predict", () => {
  it("returns probabilities in range, a rate inside the band and a FOIR-capped safe amount", () => {
    const [p] = predict({ applicant: prime, reportFeatures: primeReport, products: [personal] }).predictions;
    expect(p!.approval_prob).toBeGreaterThan(0.6);
    expect(p!.approval_prob).toBeLessThanOrEqual(0.98);
    expect(p!.default_prob).toBeGreaterThanOrEqual(0.02);
    expect(p!.predicted_rate).toBeGreaterThanOrEqual(10.5);
    expect(p!.predicted_rate).toBeLessThanOrEqual(24);
    // EMI of the safe amount never exceeds FOIR room: 50% of income minus existing EMIs.
    const room = 120_000 * 0.5 - 12_547;
    expect(p!.max_safe_amount).toBeLessThanOrEqual(principalFromEmi(room, p!.predicted_rate, p!.requested_tenure_months) + 1);
    expect(p!.max_safe_amount % 1000).toBe(0);
    expect(p!.shap.positive.length).toBeGreaterThan(0);
    expect(p!.shap.positive.map((f) => f.feature)).not.toContain("product_family");
  });

  it("rates a risky applicant as high risk with low approval", () => {
    const [p] = predict({ applicant: prime, reportFeatures: risky, products: [personal] }).predictions;
    expect(p!.risk_band).toBe("high");
    expect(p!.approval_prob).toBeLessThan(0.6);
  });

  it("handles a thin file (no score, no card)", () => {
    const thin = { ...primeReport, credit_score: null, credit_utilisation: null, active_accounts: 0, credit_age_months: 0 };
    const [p] = predict({ applicant: prime, reportFeatures: thin, products: [personal] }).predictions;
    expect(p!.approval_prob).toBeGreaterThanOrEqual(0.02);
    expect(Number.isFinite(p!.max_safe_amount)).toBe(true);
  });

  it("suggests only changes a borrower controls, and no redundant combinations", () => {
    const big = { ...personal, requested_amount: 3_500_000, requested_tenure_months: 24 };
    const [p] = predict({ applicant: prime, reportFeatures: { ...primeReport, enquiries_6m: 4 }, products: [big], counterfactuals: true }).predictions;
    expect(p!.approval_prob).toBeLessThan(0.6);
    expect(p!.counterfactuals.length).toBeGreaterThan(0);
    const singles = new Set(p!.counterfactuals.filter((c) => c.changes.length === 1).map((c) => `${c.changes[0]!.feature}:${c.changes[0]!.to_value}`));
    for (const cf of p!.counterfactuals) {
      expect(cf.approval_prob).toBeGreaterThanOrEqual(0.6);
      for (const ch of cf.changes) expect(ACTIONABLE as readonly string[]).toContain(ch.feature);
      if (cf.changes.length > 1) for (const ch of cf.changes) expect(singles.has(`${ch.feature}:${ch.to_value}`)).toBe(false);
    }
  });

  it("builds rows from the report when existing EMIs are not given", () => {
    const row = buildRow({ ...prime, existing_emi: null }, { ...primeReport, total_existing_emi: 9000 }, personal, 300_000, 36);
    expect(row.existing_emi).toBe(9000);
  });

  it("checks 70 products well under the 1.5 s target", () => {
    const products = Array.from({ length: 70 }, (_, i) => ({ ...personal, slug: `p${i}` }));
    const res = predict({ applicant: prime, reportFeatures: primeReport, products });
    expect(res.predictions).toHaveLength(70);
    expect(res.latency_ms).toBeLessThan(1500);
  });
});

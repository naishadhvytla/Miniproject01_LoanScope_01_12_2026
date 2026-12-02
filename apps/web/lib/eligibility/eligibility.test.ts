import { describe, expect, it } from "vitest";
import type { ProductRules } from "@/lib/catalogue/rules";
import { decide, describeChanges, narrative } from "./decision";
import { productFamily } from "./family";
import { evaluateGates } from "./gates";
import type { ProductPrediction } from "./types";

// The personal-loan preset from supabase/catalogue/rules.ts.
const rules = {
  min_age: 21, max_age_at_maturity: 60, min_monthly_income: 25_000,
  allowed_employment_types: ["salaried", "self_employed_professional", "self_employed_business"],
  min_credit_score: 700, allow_thin_file: false, max_foir: 0.5, min_amount: 50_000, max_amount: 4_000_000,
  min_tenure_months: 12, max_tenure_months: 60, base_rate_min: 10.5, base_rate_max: 24, interest_type: "reducing",
  rate_type: "fixed", processing_fee_pct: 2, secured: false, max_ltv: null, collateral_type: null,
  max_dpd_30_last_12m: 0, allow_written_off: false, special_flags: [],
} as unknown as ProductRules;
const today = new Date("2026-12-02T00:00:00Z");
const applicant = { dob: "1994-05-10", monthlyIncome: 80_000, otherIncome: 0, existingEmi: 5_000, employmentType: "salaried" };
const credit = { creditScore: 760, dpd30Last12m: 0, writtenOffCount: 0 };

describe("evaluateGates", () => {
  it("passes a strong salaried applicant", () => {
    expect(evaluateGates(rules, applicant, credit, {}, today)).toEqual([]);
  });
  it("explains each failed rule with what is needed and what the applicant has", () => {
    const failed = evaluateGates(
      rules,
      { ...applicant, monthlyIncome: 15_000, employmentType: "student" },
      { creditScore: 640, dpd30Last12m: 2, writtenOffCount: 1 },
      {},
      today,
    );
    expect(failed.map((f) => f.rule)).toEqual(["min_monthly_income", "employment_type", "min_credit_score", "max_dpd_30_last_12m", "written_off"]);
    const score = failed.find((f) => f.rule === "min_credit_score")!;
    expect(score.required).toBe("700+");
    expect(score.actual).toBe("640");
  });
  it("blocks thin files unless the product allows them", () => {
    expect(evaluateGates(rules, applicant, { ...credit, creditScore: null }, {}, today).map((f) => f.rule)).toEqual(["thin_file"]);
    expect(evaluateGates({ ...rules, allow_thin_file: true }, applicant, { ...credit, creditScore: null }, {}, today)).toEqual([]);
  });
  it("checks age at the end of the loan and suggests a shorter tenure", () => {
    const failed = evaluateGates(rules, { ...applicant, dob: "1970-01-01" }, credit, { tenureMonths: 60 }, today);
    expect(failed[0]!.rule).toBe("max_age_at_maturity");
    expect(failed[0]!.message).toMatch(/Choose a tenure of 4 years or less/);
  });
  it("rejects amounts and tenures outside the product's range", () => {
    const failed = evaluateGates(rules, applicant, credit, { amount: 10_000, tenureMonths: 120 }, today);
    expect(failed.map((f) => f.rule)).toEqual(["amount_range", "tenure_range"]);
  });
  it("applies FOIR with the smallest loan at the best rate", () => {
    expect(evaluateGates(rules, { ...applicant, existingEmi: 39_500 }, credit, {}, today).map((f) => f.rule)).toEqual(["max_foir"]);
  });
});

const prediction = (over: Partial<ProductPrediction> = {}): ProductPrediction => ({
  slug: "personal-loan",
  approval_prob: 0.8,
  default_prob: 0.03,
  risk_band: "low",
  requested_amount: 300_000,
  requested_tenure_months: 36,
  max_safe_amount: 900_000,
  recommended_amount: 300_000,
  recommended_tenure: 36,
  predicted_rate: 12.5,
  new_emi: 10_036,
  foir_after: 0.19,
  shap: { positive: [{ feature: "credit_score", label: "Credit score", value: 760, impact: 0.4 }], negative: [{ feature: "enquiries_6m", label: "Loan applications in the last 6 months", value: 3, impact: -0.2 }] },
  counterfactuals: [],
  ...over,
});

describe("decide", () => {
  it("is eligible at 60%+ with low or medium risk", () => {
    expect(decide(prediction(), rules).status).toBe("eligible");
    expect(decide(prediction({ approval_prob: 0.6, risk_band: "medium" }), rules).status).toBe("eligible");
  });
  it("is conditional at 45–60%, or 60%+ with high risk", () => {
    expect(decide(prediction({ approval_prob: 0.5 }), rules).status).toBe("conditionally_eligible");
    expect(decide(prediction({ approval_prob: 0.9, risk_band: "high" }), rules).status).toBe("conditionally_eligible");
  });
  it("is not eligible below 45% or with high risk below 60%", () => {
    expect(decide(prediction({ approval_prob: 0.3 }), rules).status).toBe("not_eligible");
    expect(decide(prediction({ approval_prob: 0.5, risk_band: "high" }), rules).status).toBe("not_eligible");
  });
  it("asks for a lower amount when the request exceeds the safe amount", () => {
    const d = decide(prediction({ requested_amount: 1_200_000, max_safe_amount: 800_000 }), rules);
    expect(d.status).toBe("conditionally_eligible");
    expect(d.conditions[0]).toMatchObject({ type: "lower_amount", amount: 800_000 });
  });
  it("is not eligible when even the minimum loan is unaffordable", () => {
    expect(decide(prediction({ max_safe_amount: 20_000 }), rules).status).toBe("not_eligible");
  });
  it("turns counterfactuals into conditions", () => {
    const d = decide(
      prediction({
        approval_prob: 0.4,
        counterfactuals: [{ changes: [{ feature: "requested_amount", label: "Loan amount", from_value: 5e5, to_value: 3e5 }, { feature: "tenure_months", label: "Tenure", from_value: 24, to_value: 48 }], approval_prob: 0.64, source: "search" }],
      }),
      rules,
    );
    expect(d.conditions[0]!.text).toBe("Borrow ₹3,00,000 instead and extend the tenure to 4 years (approval chance about 64%).");
  });
});

describe("text helpers", () => {
  it("describes changes in plain words", () => {
    expect(describeChanges([{ feature: "existing_emi", label: "EMIs", from_value: 9000, to_value: 0 }])).toBe("Close your current loans");
  });
  it("writes a short narrative from the strongest factors", () => {
    const text = narrative("Personal Loan", "eligible", prediction());
    expect(text).toContain("about 80% of the time");
    expect(text).toContain("What helps most: credit score.");
    expect(text).toContain("up to ₹9,00,000");
  });
});

describe("productFamily", () => {
  it("maps catalogue products to model families", () => {
    expect(productFamily("personal-loan", "personal-loan-for-doctors", { collateral_type: null })).toBe("personal");
    expect(productFamily("home-loan", "home-loan", { collateral_type: "residential_property" })).toBe("home");
    expect(productFamily("other-loans", "gold-loan", { collateral_type: "gold_jewellery" })).toBe("gold");
    expect(productFamily("other-loans", "two-wheeler-loan", { collateral_type: "vehicle_hypothecation" })).toBe("two_wheeler");
    expect(productFamily("other-loans", "car-loan", { collateral_type: "vehicle_hypothecation" })).toBe("vehicle");
    expect(productFamily("other-loans", "loan-against-property", { collateral_type: "residential_or_commercial_property" })).toBe("lap");
    expect(productFamily("other-loans", "education-loan", { collateral_type: null })).toBe("education");
  });
});

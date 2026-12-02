import { describe, expect, it } from "vitest";
import { catalogue } from "../../../../supabase/catalogue/catalogue";
import { eligibilityCriteria, keyFacts } from "./describe";
import { productRulesSchema } from "./rules";

const rulesOf = (slug: string) =>
  productRulesSchema.parse(catalogue.flatMap((c) => c.products).find((p) => p.slug === slug)!.rules);

describe("keyFacts", () => {
  it("describes an unsecured personal loan", () => {
    const facts = keyFacts(rulesOf("personal-loan"));
    expect(facts.find((f) => f.label === "Loan amount")?.value).toBe("₹50,000 to ₹40 Lakh");
    expect(facts.find((f) => f.label === "Collateral")?.value).toBe("Not required");
  });
  it("shows LTV for a secured gold loan", () => {
    expect(keyFacts(rulesOf("gold-loan")).find((f) => f.label === "Loan to value")?.value).toBe(
      "Up to 75% of the collateral value",
    );
  });
});

describe("keyFacts LTV bands", () => {
  it("describes all RBI bands for a large home loan", () => {
    expect(keyFacts(rulesOf("home-loan-1-crore")).find((f) => f.label === "Loan to value")?.value).toBe(
      "90% up to ₹30 Lakh, 80% up to ₹75 Lakh, 75% above ₹75 Lakh of the property value",
    );
  });
  it("only lists bands that can apply to a small home loan", () => {
    expect(keyFacts(rulesOf("home-loan-20-lakh")).find((f) => f.label === "Loan to value")?.value).toBe(
      "90% up to ₹30 Lakh of the property value",
    );
  });
});

describe("eligibilityCriteria", () => {
  it("lists score and FOIR for a personal loan", () => {
    const items = eligibilityCriteria(rulesOf("personal-loan"));
    expect(items).toContain("Credit score of 700 or above");
    expect(items).toContain("All EMIs, including this one, within 50% of monthly income");
  });
  it("says there is no minimum score for gold loans", () => {
    expect(eligibilityCriteria(rulesOf("gold-loan"))).toContain("No minimum credit score");
  });
  it("requires a co-applicant for education loans", () => {
    expect(eligibilityCriteria(rulesOf("education-loan"))).toContain("An earning co-applicant is required");
  });
});

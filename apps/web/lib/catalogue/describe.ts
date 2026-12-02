import { formatINR, formatLakhCrore, formatPercent, formatRatioPercent, formatTenure } from "@/lib/format/inr";
import { employmentTypeLabels, type ProductRules } from "./rules";

export type Fact = { label: string; value: string };

/** Key numbers for the product page's fact panel. */
export function keyFacts(rules: ProductRules): Fact[] {
  const facts: Fact[] = [
    { label: "Loan amount", value: `${formatLakhCrore(rules.min_amount)} to ${formatLakhCrore(rules.max_amount)}` },
    { label: "Tenure", value: `${formatTenure(rules.min_tenure_months)} to ${formatTenure(rules.max_tenure_months)}` },
    {
      label: "Indicative interest rate",
      value: `${formatPercent(rules.base_rate_min)} to ${formatPercent(rules.base_rate_max)} a year (${rules.rate_type}, ${rules.interest_type} balance)`,
    },
    { label: "Processing fee", value: rules.processing_fee_pct === 0 ? "None" : `Up to ${formatPercent(rules.processing_fee_pct)} of the loan` },
  ];
  if (rules.secured && rules.ltv_slabs && rules.ltv_slabs.length > 1) {
    // RBI housing-loan bands: describe each band that can apply to this product.
    const bands = rules.ltv_slabs.filter((slab, i, all) => i === 0 || (all[i - 1]!.up_to ?? Infinity) < rules.max_amount);
    const text = bands
      .map((slab, i) =>
        i === 0
          ? `${formatRatioPercent(slab.max_ltv)} up to ${formatLakhCrore(slab.up_to ?? rules.max_amount)}`
          : `${formatRatioPercent(slab.max_ltv)} ${slab.up_to === null || slab.up_to >= rules.max_amount ? "above" : "up to"} ${formatLakhCrore(slab.up_to === null || slab.up_to >= rules.max_amount ? bands[i - 1]!.up_to! : slab.up_to)}`,
      )
      .join(", ");
    facts.push({ label: "Loan to value", value: `${text} of the property value` });
  } else if (rules.secured && rules.max_ltv !== null) {
    facts.push({ label: "Loan to value", value: `Up to ${formatRatioPercent(rules.max_ltv)} of the collateral value` });
  } else {
    facts.push({ label: "Collateral", value: "Not required" });
  }
  return facts;
}

/** Plain-language eligibility criteria derived from the rules (PRD §6.1). */
export function eligibilityCriteria(rules: ProductRules): string[] {
  const types = rules.allowed_employment_types.map((t) => employmentTypeLabels[t].toLowerCase());
  const items = [
    `Age ${rules.min_age} or older, and loan repaid by age ${rules.max_age_at_maturity}`,
    `Open to: ${types.join(", ")}`,
  ];
  if (rules.min_monthly_income > 0) items.push(`Monthly income of at least ${formatINR(rules.min_monthly_income)}`);
  if (rules.min_credit_score !== null) {
    items.push(`Credit score of ${rules.min_credit_score} or above${rules.allow_thin_file ? " (new-to-credit files considered)" : ""}`);
  } else {
    items.push("No minimum credit score");
  }
  items.push(`All EMIs, including this one, within ${formatRatioPercent(rules.max_foir)} of monthly income`);
  if (rules.max_dpd_30_last_12m === 0) items.push("No payment 30+ days late in the last 12 months");
  else items.push(`At most ${rules.max_dpd_30_last_12m} payment 30+ days late in the last 12 months`);
  if (!rules.allow_written_off) items.push("No written-off or settled accounts");
  if (rules.special_flags.includes("student_co_applicant_required")) items.push("An earning co-applicant is required");
  return items;
}

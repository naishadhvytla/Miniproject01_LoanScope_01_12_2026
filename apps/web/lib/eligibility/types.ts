export type EligibilityStatus = "eligible" | "conditionally_eligible" | "not_eligible";
export type RiskBand = "low" | "medium" | "high";

/** A product rule the applicant does not meet (PRD §7 step 2). */
export type FailedRule = {
  rule: string;
  message: string;
  /** What the product needs, in display form. */
  required?: string;
  /** What the applicant has, in display form. */
  actual?: string;
};

export type Condition = {
  type: "lower_amount" | "longer_tenure" | "co_applicant" | "secured_option" | "change";
  text: string;
  amount?: number;
  tenure_months?: number;
};

export type Factor = { feature: string; label: string; value: number | string | null; impact: number };
export type Change = { feature: string; label: string; from_value: number | null; to_value: number };
export type Counterfactual = { changes: Change[]; approval_prob: number; source: "search" | "dice" };

/** One product's prediction from the ML service /predict. */
export type ProductPrediction = {
  slug: string;
  approval_prob: number;
  default_prob: number;
  risk_band: RiskBand;
  requested_amount: number;
  requested_tenure_months: number;
  max_safe_amount: number;
  recommended_amount: number;
  recommended_tenure: number;
  predicted_rate: number;
  new_emi: number;
  foir_after: number;
  shap: { positive: Factor[]; negative: Factor[] };
  counterfactuals: Counterfactual[];
};

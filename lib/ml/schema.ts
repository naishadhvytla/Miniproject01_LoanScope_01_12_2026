/**
 * The feature schema shared with training (training/app/models/schema.py).
 * Protected attributes (gender, age, religion, caste) are never model inputs.
 */
export const RAW_NUMERIC = [
  "monthly_income", "other_income", "monthly_expenses", "existing_emi", "dependants", "years_in_job",
  "credit_score", "credit_utilisation", "active_accounts", "total_outstanding", "dpd_30_plus_12m", "dpd_30_plus_24m",
  "max_dpd_24m", "dpd_90_plus_24m", "written_off_count", "settled_count", "enquiries_6m", "enquiries_12m",
  "credit_age_months", "secured_share", "recent_delinquency", "requested_amount", "tenure_months", "base_rate", "secured",
] as const;
export const CATEGORICAL = ["employment_type", "residence_type", "product_family"] as const;
export const DERIVED = ["new_emi", "foir_after", "loan_to_income"] as const;

/** Features a borrower can realistically change; counterfactuals only touch these. */
export const ACTIONABLE = ["requested_amount", "tenure_months", "existing_emi", "credit_utilisation", "enquiries_6m"] as const;

/** Product attributes, not facts about the person: left out of explanations. */
export const NOT_PERSONAL = new Set(["base_rate", "product_family", "secured"]);

export type ModelRow = Record<(typeof RAW_NUMERIC)[number], number | null> & Record<(typeof CATEGORICAL)[number], string>;

export const LABELS: Record<string, string> = {
  monthly_income: "Monthly income",
  other_income: "Other income",
  monthly_expenses: "Monthly expenses",
  existing_emi: "EMIs you already pay",
  dependants: "Dependants",
  years_in_job: "Years in current job or business",
  credit_score: "Credit score",
  credit_utilisation: "Credit card usage",
  active_accounts: "Open loan and card accounts",
  total_outstanding: "Total amount owed",
  dpd_30_plus_12m: "Late payments (30+ days) in the last year",
  dpd_30_plus_24m: "Late payments (30+ days) in the last 2 years",
  max_dpd_24m: "Longest payment delay in the last 2 years",
  dpd_90_plus_24m: "Serious delays (90+ days)",
  written_off_count: "Written-off accounts",
  settled_count: "Settled accounts",
  enquiries_6m: "Loan applications in the last 6 months",
  enquiries_12m: "Loan applications in the last year",
  credit_age_months: "Length of credit history",
  secured_share: "Share of secured loans",
  recent_delinquency: "A late payment in the last 6 months",
  requested_amount: "Loan amount asked for",
  tenure_months: "Loan tenure",
  base_rate: "Product's base interest rate",
  secured: "Loan backed by collateral",
  new_emi: "EMI of this loan",
  foir_after: "All EMIs as a share of income (with this loan)",
  loan_to_income: "Loan amount compared with yearly income",
  employment_type: "Employment type",
  residence_type: "Where you live",
  product_family: "Type of loan",
};

/** Reducing-balance EMI (same formula as lib/finance and the training code). */
export function emiOf(principal: number, annualRatePct: number, months: number): number {
  const r = annualRatePct / 1200;
  const n = Math.max(months, 1);
  if (r <= 0) return principal / n;
  const g = (1 + r) ** n;
  return (principal * r * g) / (g - 1);
}

/** new_emi, foir_after, loan_to_income: computed exactly as in training. */
export function derived(row: ModelRow) {
  const income = Math.max(1000, (row.monthly_income ?? 0) + (row.other_income ?? 0));
  const newEmi = emiOf(row.requested_amount ?? 0, row.base_rate ?? 0, row.tenure_months ?? 1);
  return {
    new_emi: newEmi,
    foir_after: ((row.existing_emi ?? 0) + newEmi) / income,
    loan_to_income: (row.requested_amount ?? 0) / (income * 12),
  };
}

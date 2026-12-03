// Product rule presets (PRD §6.1).
//
// Every product's rules start from a family preset and override only what is
// different. The numbers are realistic Indian-market defaults for an
// indicative platform; admins can change any of them later in /admin.

export type EmploymentType =
  | "salaried"
  | "self_employed_professional"
  | "self_employed_business"
  | "student"
  | "retired"
  | "homemaker";

export type LtvSlab = { up_to: number | null; max_ltv: number };

export type ProductRules = {
  min_age: number;
  max_age_at_maturity: number;
  min_monthly_income: number;
  allowed_employment_types: EmploymentType[];
  /** null = no minimum score (e.g. gold loans). */
  min_credit_score: number | null;
  /** Accept "NA/NH" thin-file reports that carry no score. */
  allow_thin_file: boolean;
  /** Fixed obligations (existing EMIs + new EMI) / monthly income. */
  max_foir: number;
  min_amount: number;
  max_amount: number;
  min_tenure_months: number;
  max_tenure_months: number;
  base_rate_min: number;
  base_rate_max: number;
  interest_type: "reducing" | "flat";
  rate_type: "fixed" | "floating";
  processing_fee_pct: number;
  secured: boolean;
  max_ltv: number | null;
  ltv_slabs?: LtvSlab[];
  collateral_type: string | null;
  /** Max number of 30+ DPD instances allowed in the last 12 months. */
  max_dpd_30_last_12m: number;
  allow_written_off: boolean;
  special_flags: string[];
};

const EARNING: EmploymentType[] = [
  "salaried",
  "self_employed_professional",
  "self_employed_business",
];
const SELF_EMPLOYED: EmploymentType[] = ["self_employed_professional", "self_employed_business"];

export const LAKH = 100_000;
export const CRORE = 10_000_000;

export const personal: ProductRules = {
  min_age: 21,
  max_age_at_maturity: 60,
  min_monthly_income: 25_000,
  allowed_employment_types: EARNING,
  min_credit_score: 700,
  allow_thin_file: false,
  max_foir: 0.5,
  min_amount: 50_000,
  max_amount: 40 * LAKH,
  min_tenure_months: 12,
  max_tenure_months: 60,
  base_rate_min: 10.5,
  base_rate_max: 24,
  interest_type: "reducing",
  rate_type: "fixed",
  processing_fee_pct: 2,
  secured: false,
  max_ltv: null,
  collateral_type: null,
  max_dpd_30_last_12m: 0,
  allow_written_off: false,
  special_flags: [],
};

export const business: ProductRules = {
  ...personal,
  min_age: 23,
  max_age_at_maturity: 65,
  min_monthly_income: 40_000,
  allowed_employment_types: SELF_EMPLOYED,
  min_credit_score: 685,
  max_foir: 0.55,
  min_amount: 1 * LAKH,
  max_amount: 75 * LAKH,
  min_tenure_months: 12,
  max_tenure_months: 60,
  base_rate_min: 14,
  base_rate_max: 26,
  processing_fee_pct: 2.5,
  special_flags: ["business_vintage_2y"],
};

export const home: ProductRules = {
  ...personal,
  min_age: 21,
  max_age_at_maturity: 70,
  min_monthly_income: 25_000,
  min_credit_score: 700,
  max_foir: 0.6,
  min_amount: 5 * LAKH,
  max_amount: 10 * CRORE,
  min_tenure_months: 60,
  max_tenure_months: 360,
  base_rate_min: 8.25,
  base_rate_max: 10.75,
  rate_type: "floating",
  processing_fee_pct: 0.5,
  secured: true,
  // RBI LTV ceilings for housing loans by loan size.
  max_ltv: 0.9,
  ltv_slabs: [
    { up_to: 30 * LAKH, max_ltv: 0.9 },
    { up_to: 75 * LAKH, max_ltv: 0.8 },
    { up_to: null, max_ltv: 0.75 },
  ],
  collateral_type: "residential_property",
  max_dpd_30_last_12m: 0,
};

export const lowCibil = (base: ProductRules, rateBump: number): ProductRules => ({
  ...base,
  min_credit_score: 600,
  allow_thin_file: true,
  max_foir: Math.max(0.4, base.max_foir - 0.1),
  max_amount: Math.round(base.max_amount / 2),
  base_rate_min: base.base_rate_min + rateBump,
  base_rate_max: base.base_rate_max + rateBump,
  max_dpd_30_last_12m: 1,
  special_flags: [...base.special_flags, "low_score_variant"],
});

export const lap: ProductRules = {
  ...home,
  allowed_employment_types: EARNING,
  min_credit_score: 680,
  max_foir: 0.6,
  min_amount: 5 * LAKH,
  max_amount: 5 * CRORE,
  min_tenure_months: 12,
  max_tenure_months: 180,
  base_rate_min: 9.25,
  base_rate_max: 14,
  processing_fee_pct: 1,
  max_ltv: 0.65,
  ltv_slabs: undefined,
  collateral_type: "residential_or_commercial_property",
};

export const car: ProductRules = {
  ...personal,
  min_monthly_income: 20_000,
  min_credit_score: 700,
  max_foir: 0.55,
  min_amount: 1 * LAKH,
  max_amount: 1 * CRORE,
  min_tenure_months: 12,
  max_tenure_months: 84,
  base_rate_min: 8.75,
  base_rate_max: 13,
  processing_fee_pct: 1,
  secured: true,
  max_ltv: 0.9,
  collateral_type: "vehicle_hypothecation",
};

export const twoWheeler: ProductRules = {
  ...car,
  min_age: 18,
  min_monthly_income: 12_000,
  min_credit_score: 650,
  allow_thin_file: true,
  min_amount: 20_000,
  max_amount: 5 * LAKH,
  min_tenure_months: 6,
  max_tenure_months: 48,
  base_rate_min: 10,
  base_rate_max: 22,
  processing_fee_pct: 2,
  max_ltv: 0.95,
};

export const gold: ProductRules = {
  ...personal,
  min_age: 18,
  max_age_at_maturity: 75,
  min_monthly_income: 0,
  allowed_employment_types: [...EARNING, "student", "retired", "homemaker"],
  min_credit_score: null,
  allow_thin_file: true,
  max_foir: 0.7,
  min_amount: 10_000,
  max_amount: 1 * CRORE,
  min_tenure_months: 3,
  max_tenure_months: 36,
  base_rate_min: 8.5,
  base_rate_max: 18,
  processing_fee_pct: 0.5,
  secured: true,
  max_ltv: 0.75,
  collateral_type: "gold_jewellery",
  max_dpd_30_last_12m: 2,
};

export const education: ProductRules = {
  ...personal,
  min_age: 16,
  max_age_at_maturity: 45,
  min_monthly_income: 0,
  allowed_employment_types: ["student", "salaried"],
  min_credit_score: null,
  allow_thin_file: true,
  max_foir: 0.5,
  min_amount: 50_000,
  max_amount: 1.5 * CRORE,
  min_tenure_months: 12,
  max_tenure_months: 180,
  base_rate_min: 8.5,
  base_rate_max: 13.5,
  rate_type: "floating",
  processing_fee_pct: 1,
  special_flags: ["student_co_applicant_required", "moratorium_course_plus_12m"],
};

export const micro: ProductRules = {
  ...personal,
  min_age: 18,
  max_age_at_maturity: 65,
  min_monthly_income: 8_000,
  allowed_employment_types: [...EARNING, "homemaker"],
  min_credit_score: null,
  allow_thin_file: true,
  max_foir: 0.5,
  min_amount: 10_000,
  max_amount: 3 * LAKH,
  min_tenure_months: 6,
  max_tenure_months: 36,
  base_rate_min: 18,
  base_rate_max: 26,
  processing_fee_pct: 1.5,
  max_dpd_30_last_12m: 1,
  special_flags: ["household_income_cap_rbi_mfi"],
};

export const withAmountCap = (base: ProductRules, maxAmount: number): ProductRules => ({
  ...base,
  max_amount: maxAmount,
});

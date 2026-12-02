import { z } from "zod";

/**
 * Runtime schema for loan_products.rules (PRD §6.1).
 * Used by the eligibility engine and the admin rules editor; a unit test
 * checks every seeded product against it.
 */
export const employmentTypes = [
  "salaried",
  "self_employed_professional",
  "self_employed_business",
  "student",
  "retired",
  "homemaker",
] as const;

export const employmentTypeLabels: Record<(typeof employmentTypes)[number], string> = {
  salaried: "Salaried",
  self_employed_professional: "Self-employed professional",
  self_employed_business: "Self-employed business",
  student: "Student",
  retired: "Retired",
  homemaker: "Homemaker",
};

const money = z.number().nonnegative();
const percent = z.number().min(0).max(60);
const ratio = z.number().min(0).max(1);

export const productRulesSchema = z
  .object({
    min_age: z.number().int().min(16).max(80),
    max_age_at_maturity: z.number().int().min(25).max(90),
    min_monthly_income: money,
    allowed_employment_types: z.array(z.enum(employmentTypes)).min(1),
    min_credit_score: z.number().int().min(300).max(900).nullable(),
    allow_thin_file: z.boolean(),
    max_foir: ratio,
    min_amount: money,
    max_amount: money,
    min_tenure_months: z.number().int().min(1).max(480),
    max_tenure_months: z.number().int().min(1).max(480),
    base_rate_min: percent,
    base_rate_max: percent,
    interest_type: z.enum(["reducing", "flat"]),
    rate_type: z.enum(["fixed", "floating"]),
    processing_fee_pct: z.number().min(0).max(10),
    secured: z.boolean(),
    max_ltv: ratio.nullable(),
    ltv_slabs: z.array(z.object({ up_to: money.nullable(), max_ltv: ratio })).optional(),
    collateral_type: z.string().nullable(),
    max_dpd_30_last_12m: z.number().int().min(0),
    allow_written_off: z.boolean(),
    special_flags: z.array(z.string()),
  })
  .refine((r) => r.min_amount <= r.max_amount, { message: "min_amount must not exceed max_amount" })
  .refine((r) => r.min_tenure_months <= r.max_tenure_months, { message: "min tenure must not exceed max tenure" })
  .refine((r) => r.base_rate_min <= r.base_rate_max, { message: "base_rate_min must not exceed base_rate_max" })
  .refine((r) => r.min_age < r.max_age_at_maturity, { message: "min_age must be below max_age_at_maturity" })
  .refine((r) => !r.secured || r.max_ltv !== null, { message: "secured products need max_ltv" });

export type ProductRules = z.infer<typeof productRulesSchema>;

export const productContentSchema = z.object({
  tagline: z.string(),
  highlights: z.array(z.string()),
  ideal_for: z.string(),
  documents: z.array(z.string()),
  faqs: z.array(z.object({ q: z.string(), a: z.string() })),
});

export type ProductContent = z.infer<typeof productContentSchema>;

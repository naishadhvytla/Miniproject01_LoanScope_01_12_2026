import { employmentTypeLabels, type employmentTypes, type ProductRules } from "@/lib/catalogue/rules";
import { emi } from "@/lib/finance/emi";
import { formatINR, formatRatioPercent, formatTenure } from "@/lib/format/inr";
import { ageOn } from "@/lib/profile/schema";
import type { FailedRule } from "./types";

/** What the rule gates need to know about the applicant. */
export type GateApplicant = {
  dob: string;
  monthlyIncome: number;
  otherIncome: number;
  existingEmi: number;
  employmentType: string;
};

/** Credit facts taken from the analysed report's derived features. */
export type GateCredit = {
  creditScore: number | null;
  dpd30Last12m: number;
  writtenOffCount: number;
};

type EmploymentType = (typeof employmentTypes)[number];
export const EMPLOYMENT_LABELS: Record<EmploymentType, string> = employmentTypeLabels;

/**
 * Deterministic product rules (PRD §7 step 2). Every failure carries a plain
 * message, what the product needs and what the applicant has. ML is only run
 * when all gates pass.
 */
export function evaluateGates(
  rules: ProductRules,
  applicant: GateApplicant,
  credit: GateCredit,
  request: { amount?: number; tenureMonths?: number } = {},
  today = new Date(),
): FailedRule[] {
  const failed: FailedRule[] = [];
  const age = ageOn(applicant.dob, today);
  const income = applicant.monthlyIncome + applicant.otherIncome;
  const tenure = request.tenureMonths ?? rules.min_tenure_months;

  if (age < rules.min_age) {
    failed.push({ rule: "min_age", message: `You need to be at least ${rules.min_age} years old.`, required: `${rules.min_age}+ years`, actual: `${age} years` });
  }
  const ageAtMaturity = age + tenure / 12;
  if (ageAtMaturity > rules.max_age_at_maturity) {
    const maxTenure = Math.floor((rules.max_age_at_maturity - age) * 12);
    failed.push({
      rule: "max_age_at_maturity",
      message:
        maxTenure >= rules.min_tenure_months
          ? `The loan must end by age ${rules.max_age_at_maturity}. Choose a tenure of ${formatTenure(maxTenure)} or less.`
          : `The loan must end by age ${rules.max_age_at_maturity}, which leaves too little time for this product.`,
      required: `Ends by age ${rules.max_age_at_maturity}`,
      actual: `Ends at age ${Math.ceil(ageAtMaturity)}`,
    });
  }
  if (income < rules.min_monthly_income) {
    failed.push({
      rule: "min_monthly_income",
      message: `This loan needs a monthly income of at least ${formatINR(rules.min_monthly_income)}.`,
      required: formatINR(rules.min_monthly_income),
      actual: formatINR(income),
    });
  }
  if (!(rules.allowed_employment_types as string[]).includes(applicant.employmentType)) {
    failed.push({
      rule: "employment_type",
      message: `This loan is for ${rules.allowed_employment_types.map((t) => EMPLOYMENT_LABELS[t].toLowerCase()).join(", ")} applicants.`,
      required: rules.allowed_employment_types.map((t) => EMPLOYMENT_LABELS[t]).join(", "),
      actual: EMPLOYMENT_LABELS[applicant.employmentType as EmploymentType] ?? applicant.employmentType,
    });
  }
  if (credit.creditScore === null) {
    if (!rules.allow_thin_file) {
      failed.push({
        rule: "thin_file",
        message: "This loan needs a credit score. Your report has no score yet (new to credit). Try a gold loan or a low-score variant.",
        required: rules.min_credit_score ? `Score ${rules.min_credit_score}+` : "A credit score",
        actual: "No score yet",
      });
    }
  } else if (rules.min_credit_score !== null && credit.creditScore < rules.min_credit_score) {
    failed.push({
      rule: "min_credit_score",
      message: `This loan needs a credit score of at least ${rules.min_credit_score}.`,
      required: `${rules.min_credit_score}+`,
      actual: String(credit.creditScore),
    });
  }
  if (credit.dpd30Last12m > rules.max_dpd_30_last_12m) {
    failed.push({
      rule: "max_dpd_30_last_12m",
      message:
        rules.max_dpd_30_last_12m === 0
          ? "This loan needs no payment 30+ days late in the last 12 months."
          : `This loan allows at most ${rules.max_dpd_30_last_12m} payment(s) 30+ days late in the last 12 months.`,
      required: `At most ${rules.max_dpd_30_last_12m}`,
      actual: String(credit.dpd30Last12m),
    });
  }
  if (!rules.allow_written_off && credit.writtenOffCount > 0) {
    failed.push({
      rule: "written_off",
      message: "Your report shows a written-off account, which this lender does not accept.",
      required: "No written-off accounts",
      actual: `${credit.writtenOffCount} written off`,
    });
  }

  // FOIR (PRD §7): existing EMIs plus the EMI of the smallest loan, at the best
  // rate over the longest tenure, must fit within the product's limit.
  if (income > 0) {
    const smallestEmi = emi(rules.min_amount, rules.base_rate_min, rules.max_tenure_months);
    const foir = (applicant.existingEmi + smallestEmi) / income;
    if (foir > rules.max_foir) {
      failed.push({
        rule: "max_foir",
        message: `Your current EMIs leave too little room: even the smallest loan would take your EMIs to ${formatRatioPercent(foir)} of income (limit ${formatRatioPercent(rules.max_foir)}).`,
        required: `EMIs ≤ ${formatRatioPercent(rules.max_foir)} of income`,
        actual: formatRatioPercent(foir),
      });
    }
  }

  if (request.amount !== undefined && (request.amount < rules.min_amount || request.amount > rules.max_amount)) {
    failed.push({
      rule: "amount_range",
      message: `Choose an amount between ${formatINR(rules.min_amount)} and ${formatINR(rules.max_amount)}.`,
      required: `${formatINR(rules.min_amount)} – ${formatINR(rules.max_amount)}`,
      actual: formatINR(request.amount),
    });
  }
  if (request.tenureMonths !== undefined && (request.tenureMonths < rules.min_tenure_months || request.tenureMonths > rules.max_tenure_months)) {
    failed.push({
      rule: "tenure_range",
      message: `Choose a tenure between ${formatTenure(rules.min_tenure_months)} and ${formatTenure(rules.max_tenure_months)}.`,
      required: `${formatTenure(rules.min_tenure_months)} – ${formatTenure(rules.max_tenure_months)}`,
      actual: formatTenure(request.tenureMonths),
    });
  }
  return failed;
}

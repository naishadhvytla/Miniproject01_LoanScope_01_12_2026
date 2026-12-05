import { z } from "zod";

/**
 * Key figures an officer reads off a report the automatic reader could not
 * handle (an unknown layout or a scan). They are turned into the same derived
 * features the reader produces, so eligibility and the models work as usual.
 * Where the form asks for less detail than the reader extracts, the missing
 * values are filled in conservatively (never more favourable than the figures).
 */
const count = (label: string, max = 500) => z.coerce.number({ message: `${label}: enter a number.` }).int(`${label}: whole numbers only.`).min(0, `${label} cannot be negative.`).max(max, `${label} looks too high.`);
const rupees = (label: string) => z.coerce.number({ message: `${label}: enter an amount.` }).min(0, `${label} cannot be negative.`).max(1e11, `${label} looks too high.`);
const optionalNumber = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (v === "" || v === null || v === undefined ? null : v), schema.nullable());

export const BUREAUS = ["cibil", "experian", "equifax", "crif"] as const;

export const manualFiguresSchema = z
  .object({
    bureau: z.enum(BUREAUS, { message: "Choose the bureau." }),
    total_accounts: count("Total accounts"),
    active_accounts: count("Active accounts"),
    secured_accounts: count("Secured accounts"),
    total_outstanding: rupees("Total outstanding"),
    total_existing_emi: rupees("Total monthly EMI"),
    total_overdue: rupees("Total overdue"),
    credit_utilisation_pct: optionalNumber(z.coerce.number().min(0, "Card utilisation cannot be negative.").max(500, "Card utilisation looks too high.")),
    max_dpd_12m: count("Highest days past due (12 months)", 3650),
    max_dpd_24m: count("Highest days past due (24 months)", 3650),
    dpd_30_plus_24m: count("Months 30+ days late (24 months)"),
    written_off_count: count("Written-off accounts"),
    settled_count: count("Settled accounts"),
    enquiries_6m: count("Enquiries (6 months)"),
    enquiries_12m: count("Enquiries (12 months)"),
    credit_age_months: count("Age of oldest account (months)", 1200),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.active_accounts > v.total_accounts) issue("active_accounts", "Active accounts cannot exceed total accounts.");
    if (v.secured_accounts > v.total_accounts) issue("secured_accounts", "Secured accounts cannot exceed total accounts.");
    if (v.max_dpd_12m > v.max_dpd_24m) issue("max_dpd_24m", "The 24-month figure must be at least the 12-month figure.");
    if (v.enquiries_6m > v.enquiries_12m) issue("enquiries_12m", "Enquiries in 12 months must be at least those in 6 months.");
  });
export type ManualFigures = z.infer<typeof manualFiguresSchema>;

const r = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** Derived features in the reader's format, from the officer's figures. */
export function manualFeatures(m: ManualFigures, creditScore: number | null): Record<string, number | boolean | null> {
  return {
    credit_score: creditScore,
    has_score: creditScore != null,
    total_accounts: m.total_accounts,
    active_accounts: m.active_accounts,
    closed_accounts: m.total_accounts - m.active_accounts,
    total_outstanding: r(m.total_outstanding, 2),
    total_overdue: r(m.total_overdue, 2),
    total_existing_emi: r(m.total_existing_emi, 2),
    credit_utilisation: m.credit_utilisation_pct == null ? null : r(m.credit_utilisation_pct / 100, 4),
    max_dpd_12m: m.max_dpd_12m,
    max_dpd_24m: m.max_dpd_24m,
    // Counts not on the form: at least one late month when the highest DPD crossed the line.
    dpd_30_plus_12m: m.max_dpd_12m >= 30 ? Math.max(1, Math.min(m.dpd_30_plus_24m, 12)) : 0,
    dpd_30_plus_24m: m.dpd_30_plus_24m,
    dpd_60_plus_24m: m.max_dpd_24m >= 60 ? 1 : 0,
    dpd_90_plus_24m: m.max_dpd_24m >= 90 ? 1 : 0,
    written_off_count: m.written_off_count,
    settled_count: m.settled_count,
    // Assume the 6-month enquiries were all recent (the cautious reading).
    enquiries_3m: m.enquiries_6m,
    enquiries_6m: m.enquiries_6m,
    enquiries_12m: m.enquiries_12m,
    credit_age_months: m.credit_age_months,
    avg_account_age_months: r(m.credit_age_months / 2, 1),
    secured_accounts: m.secured_accounts,
    unsecured_accounts: m.total_accounts - m.secured_accounts,
    secured_share: m.total_accounts ? r(m.secured_accounts / m.total_accounts, 4) : 0,
    recent_delinquency: m.max_dpd_12m >= 30,
    thin_file: creditScore == null || m.total_accounts === 0,
  };
}

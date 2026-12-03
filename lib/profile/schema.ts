import { z } from "zod";
import { normalizePhone } from "@/lib/auth/phone";
import { employmentTypes } from "@/lib/catalogue/rules";
import { INDIAN_STATES } from "./india";

/**
 * Validation for each profile section (PRD §4). Shared by the client forms
 * (instant feedback) and the server actions (the real check).
 * Form inputs arrive as strings, so numbers are coerced.
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable();

const money = (label: string) =>
  z.coerce
    .number({ error: `Enter ${label} in rupees` })
    .min(0, `${label} can't be negative`)
    .max(100_000_000, `${label} looks too high`);

/** Age in whole years on a given date (default: today). */
export function ageOn(dob: string, on = new Date()): number {
  const birth = new Date(`${dob}T00:00:00Z`);
  let age = on.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    on.getUTCMonth() < birth.getUTCMonth() ||
    (on.getUTCMonth() === birth.getUTCMonth() && on.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age--;
  return age;
}

export const personalSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, "Enter your full name")
    .max(120)
    .regex(/^[\p{L} .'-]+$/u, "Use letters, spaces, dots and hyphens only"),
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter your date of birth")
    .refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date")
    .refine((v) => ageOn(v) >= 18, "You must be at least 18")
    .refine((v) => ageOn(v) <= 100, "Check the year of birth"),
  gender: z
    .enum(["male", "female", "other", "prefer_not_to_say", ""])
    .transform((v) => (v === "" ? null : v))
    .nullable(),
  // Contact number for lenders. Entered by the customer; not verified by SMS.
  phone: z.string().transform((value, ctx) => {
    const result = normalizePhone(value);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: result.error });
      return z.NEVER;
    }
    return result.e164;
  }),
  address_line1: z.string().trim().min(3, "Enter your address").max(200),
  address_line2: optionalText(200),
  city: z.string().trim().min(2, "Enter your city").max(80),
  state: z.enum(INDIAN_STATES, { error: "Choose your state" }),
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit PIN code"),
});

export const panSchema = z.object({
  pan: z
    .string()
    .transform((v) => v.replace(/\s+/g, "").toUpperCase())
    .pipe(z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Enter a valid PAN, e.g. ABCDE1234F")),
});

const EARNING = ["salaried", "self_employed_professional", "self_employed_business"] as const;

export const employmentSchema = z
  .object({
    employment_type: z.enum(employmentTypes, { error: "Choose your employment type" }),
    employer_name: optionalText(120),
    profession: optionalText(80),
    years_in_current_job: z.union([z.literal("").transform(() => null), z.coerce.number().min(0).max(60)]).nullable(),
    total_experience_years: z.union([z.literal("").transform(() => null), z.coerce.number().min(0).max(60)]).nullable(),
  })
  .superRefine((v, ctx) => {
    const earning = (EARNING as readonly string[]).includes(v.employment_type);
    if (earning && !v.employer_name) {
      ctx.addIssue({ code: "custom", path: ["employer_name"], message: "Enter your employer or business name" });
    }
    if (earning && v.years_in_current_job === null) {
      ctx.addIssue({ code: "custom", path: ["years_in_current_job"], message: "Enter years in your current job or business" });
    }
    if (
      v.years_in_current_job !== null &&
      v.total_experience_years !== null &&
      v.total_experience_years < v.years_in_current_job
    ) {
      ctx.addIssue({ code: "custom", path: ["total_experience_years"], message: "Total experience can't be less than years in the current job" });
    }
  });

export const financialsSchema = z.object({
  monthly_income: money("Monthly income"),
  other_income: z.union([z.literal("").transform(() => null), money("Other income")]).nullable(),
  monthly_expenses: money("Monthly expenses"),
  existing_emis: money("Existing EMIs"),
  dependants: z.coerce.number().int("Enter a whole number").min(0).max(20, "Check the number of dependants"),
  residence_type: z.enum(["owned", "rented", "family"], { error: "Choose where you live" }),
});

export type PersonalInput = z.input<typeof personalSchema>;
export type EmploymentInput = z.input<typeof employmentSchema>;
export type FinancialsInput = z.input<typeof financialsSchema>;

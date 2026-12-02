import type { Database } from "@/lib/supabase/database.types";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

export type Requirement = { key: string; label: string; section: "personal" | "employment" | "financials" | "sign-in"; done: boolean };

const EARNING = new Set(["salaried", "self_employed_professional", "self_employed_business"]);

/**
 * Mirrors private.profile_completeness() in the database (the source of
 * truth used by the eligibility gate). Keep the two lists in sync; a test
 * checks the database value against this function.
 */
export function profileRequirements(p: Profile): Requirement[] {
  const reqs: Requirement[] = [
    { key: "full_name", label: "Full name", section: "personal", done: p.full_name !== null },
    { key: "dob", label: "Date of birth", section: "personal", done: p.dob !== null },
    { key: "pan", label: "PAN", section: "personal", done: p.pan_hash !== null },
    { key: "phone_verified", label: "Verified mobile number", section: "sign-in", done: p.phone_verified },
    { key: "email", label: "Email address", section: "sign-in", done: p.email !== null },
    { key: "address", label: "Address", section: "personal", done: p.address_line1 !== null },
    { key: "city_state", label: "City and state", section: "personal", done: p.city !== null && p.state !== null },
    { key: "pincode", label: "PIN code", section: "personal", done: p.pincode !== null },
    { key: "employment_type", label: "Employment type", section: "employment", done: p.employment_type !== null },
  ];
  if (p.employment_type && EARNING.has(p.employment_type)) {
    reqs.push(
      { key: "employer_name", label: "Employer or business name", section: "employment", done: p.employer_name !== null },
      { key: "years_in_current_job", label: "Years in current job", section: "employment", done: p.years_in_current_job !== null },
    );
  }
  reqs.push(
    { key: "monthly_income", label: "Monthly income", section: "financials", done: p.monthly_income !== null },
    { key: "monthly_expenses", label: "Monthly expenses", section: "financials", done: p.monthly_expenses !== null },
    { key: "existing_emis", label: "Existing EMIs", section: "financials", done: p.existing_emis !== null },
    { key: "dependants", label: "Dependants", section: "financials", done: p.dependants !== null },
    { key: "residence_type", label: "Residence type", section: "financials", done: p.residence_type !== null },
  );
  return reqs;
}

export function profileCompleteness(p: Profile): number {
  const reqs = profileRequirements(p);
  return Math.floor((100 * reqs.filter((r) => r.done).length) / reqs.length);
}

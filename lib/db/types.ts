/** Row types for the tables the app reads most. Kept by hand next to db/migrations. */
export type Role = "customer" | "loan_officer" | "admin";

export type Profile = {
  id: string;
  role: Role;
  email: string;
  full_name: string | null;
  dob: string | null;
  gender: string | null;
  pan_masked: string | null;
  pan_hash: string | null;
  phone: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  employment_type: string | null;
  employer_name: string | null;
  profession: string | null;
  years_in_current_job: number | null;
  total_experience_years: number | null;
  monthly_income: number | null;
  other_income: number | null;
  monthly_expenses: number | null;
  existing_emis: number | null;
  existing_emis_overridden: boolean;
  dependants: number | null;
  residence_type: string | null;
  completeness: number;
  language: string;
  referral_code: string | null;
  referred_by: string | null;
  created_at: string;
  updated_at: string;
};

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

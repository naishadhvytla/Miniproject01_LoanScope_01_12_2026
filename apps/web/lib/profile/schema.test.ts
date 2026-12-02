import { describe, expect, it } from "vitest";
import type { Database } from "@/lib/supabase/database.types";
import { profileCompleteness, profileRequirements } from "./completeness";
import { ageOn, employmentSchema, financialsSchema, panSchema, personalSchema } from "./schema";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

const empty: Profile = {
  id: "u1", role: "customer", full_name: null, dob: null, gender: null, pan_masked: null, pan_hash: null,
  phone: null, email: null, address_line1: null, address_line2: null, city: null,
  state: null, pincode: null, employment_type: null, employer_name: null, profession: null,
  years_in_current_job: null, total_experience_years: null, monthly_income: null, other_income: null,
  monthly_expenses: null, existing_emis: null, existing_emis_overridden: false, dependants: null,
  residence_type: null, completeness: 0, language: "en", referral_code: "abc", created_at: "", updated_at: "",
};

const complete: Profile = {
  ...empty, full_name: "Asha Rao", dob: "1994-05-10", pan_masked: "XXXXX1234F", pan_hash: "a".repeat(64),
  phone: "+919876543210", email: "asha@example.test", address_line1: "12 MG Road",
  city: "Guntur", state: "Andhra Pradesh", pincode: "522001", employment_type: "salaried",
  employer_name: "Acme", years_in_current_job: 3, monthly_income: 80000, monthly_expenses: 25000,
  existing_emis: 0, dependants: 1, residence_type: "rented",
};

describe("ageOn", () => {
  it("counts whole years and respects birthdays", () => {
    expect(ageOn("2006-01-25", new Date("2026-12-02T00:00:00Z"))).toBe(20);
    expect(ageOn("2006-12-03", new Date("2026-12-02T00:00:00Z"))).toBe(19);
  });
});

describe("personalSchema", () => {
  const valid = {
    full_name: "Asha Rao", dob: "1994-05-10", gender: "", phone: "98765 43210", address_line1: "12 MG Road", address_line2: "",
    city: "Guntur", state: "Andhra Pradesh", pincode: "522001",
  };
  it("accepts a valid section and turns blanks into null", () => {
    const parsed = personalSchema.parse(valid);
    expect(parsed.gender).toBeNull();
    expect(parsed.address_line2).toBeNull();
    expect(parsed.phone).toBe("+919876543210");
  });
  it("requires a valid mobile number", () => {
    expect(personalSchema.safeParse({ ...valid, phone: "" }).success).toBe(false);
    expect(personalSchema.safeParse({ ...valid, phone: "12345" }).success).toBe(false);
  });
  it("rejects minors, bad PIN codes and unknown states", () => {
    const year = new Date().getFullYear() - 10;
    expect(personalSchema.safeParse({ ...valid, dob: `${year}-01-01` }).success).toBe(false);
    expect(personalSchema.safeParse({ ...valid, pincode: "012345" }).success).toBe(false);
    expect(personalSchema.safeParse({ ...valid, state: "Atlantis" }).success).toBe(false);
  });
});

describe("panSchema", () => {
  it("normalises and validates", () => {
    expect(panSchema.parse({ pan: "abcde 1234f" }).pan).toBe("ABCDE1234F");
    expect(panSchema.safeParse({ pan: "ABCDE12345" }).success).toBe(false);
  });
});

describe("employmentSchema", () => {
  it("requires employer and tenure for salaried people", () => {
    const r = employmentSchema.safeParse({ employment_type: "salaried", employer_name: "", profession: "", years_in_current_job: "", total_experience_years: "" });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(["employer_name", "years_in_current_job"]);
  });
  it("does not require an employer for students", () => {
    expect(employmentSchema.safeParse({ employment_type: "student", employer_name: "", profession: "", years_in_current_job: "", total_experience_years: "" }).success).toBe(true);
  });
});

describe("financialsSchema", () => {
  it("coerces numbers from form strings", () => {
    const parsed = financialsSchema.parse({ monthly_income: "80000", other_income: "", monthly_expenses: "20000", existing_emis: "0", dependants: "2", residence_type: "owned" });
    expect(parsed.monthly_income).toBe(80000);
    expect(parsed.other_income).toBeNull();
  });
  it("rejects negative amounts", () => {
    expect(financialsSchema.safeParse({ monthly_income: "-1", other_income: "", monthly_expenses: "0", existing_emis: "0", dependants: "0", residence_type: "owned" }).success).toBe(false);
  });
});

describe("profileCompleteness (mirror of the SQL function)", () => {
  it("is 0 for an empty profile", () => {
    expect(profileCompleteness(empty)).toBe(0);
  });
  it("is 100 for a complete salaried profile", () => {
    expect(profileCompleteness(complete)).toBe(100);
  });
  it("counts 14 requirements for students (no employer fields)", () => {
    expect(profileRequirements({ ...complete, employment_type: "student" })).toHaveLength(14);
  });
  it("matches the SQL rounding (floor)", () => {
    // 15 of 16 done -> floor(93.75) = 93
    expect(profileCompleteness({ ...complete, pincode: null })).toBe(93);
  });
});

import { z } from "zod";

export const PURPOSES = [
  "home_purchase",
  "home_renovation",
  "education",
  "medical",
  "wedding",
  "travel",
  "vehicle",
  "business",
  "debt_consolidation",
  "personal",
  "other",
] as const;

export const purposeLabels: Record<(typeof PURPOSES)[number], string> = {
  home_purchase: "Buying a home",
  home_renovation: "Home renovation",
  education: "Education",
  medical: "Medical expenses",
  wedding: "Wedding",
  travel: "Travel",
  vehicle: "Vehicle",
  business: "Business needs",
  debt_consolidation: "Paying off other loans",
  personal: "Personal use",
  other: "Something else",
};

export const RELATIONS = ["spouse", "parent", "sibling", "child", "other"] as const;

/** One schema for the apply stepper (client) and the API (server). */
export const applicationSchema = z.object({
  productSlug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80),
  amount: z.number().positive().max(1_000_000_000),
  tenureMonths: z.number().int().min(1).max(480),
  purpose: z.enum(PURPOSES, { error: "Choose what the loan is for" }),
  purposeNote: z.string().trim().max(300).optional(),
  coApplicant: z
    .object({
      name: z.string().trim().min(2, "Enter the co-applicant's name").max(120),
      relation: z.enum(RELATIONS),
      monthlyIncome: z.number().min(0).max(100_000_000),
    })
    .nullable()
    .optional(),
  collateral: z
    .object({
      type: z.string().trim().min(2).max(60),
      estimatedValue: z.number().positive().max(10_000_000_000),
      description: z.string().trim().max(300).optional(),
    })
    .nullable()
    .optional(),
  action: z.enum(["draft", "submit"]),
});
export type ApplicationInput = z.infer<typeof applicationSchema>;

export const decisionSchema = z.object({
  action: z.enum(["review", "approve", "reject"]),
  reason: z.string().trim().max(1000).optional(),
});

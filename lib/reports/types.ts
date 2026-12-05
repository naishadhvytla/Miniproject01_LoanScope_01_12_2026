import { z } from "zod";

/** The ML service's result payload, validated before anything is written. */
const flag = z.object({ code: z.string(), severity: z.enum(["info", "warning", "critical"]), message: z.string() });
const dpd = z.object({ month: z.string(), value: z.string() });
const account = z.object({
  lender: z.string(),
  type: z.string(),
  ownership: z.string().nullable().optional(),
  sanctioned: z.number().nullable().optional(),
  credit_limit: z.number().nullable().optional(),
  balance: z.number().nullable().optional(),
  overdue: z.number().nullable().optional(),
  emi: z.number().nullable().optional(),
  rate: z.number().nullable().optional(),
  tenure_months: z.number().int().nullable().optional(),
  status: z.enum(["open", "closed"]),
  written_off: z.boolean().default(false),
  settled: z.boolean().default(false),
  dpd_history: z.array(dpd).default([]),
  opened_on: z.string().nullable().optional(),
  closed_on: z.string().nullable().optional(),
  last_reported_on: z.string().nullable().optional(),
  account_number_masked: z.string().nullable().optional(),
});
const enquiry = z.object({ date: z.string(), lender: z.string(), purpose: z.string().nullable().optional(), amount: z.number().nullable().optional() });

export const extractionResultSchema = z.object({
  report_id: z.uuid(),
  status: z.enum(["analysed", "needs_review", "rejected", "expired"]),
  bureau: z.enum(["cibil", "experian", "equifax", "crif"]).nullable().optional(),
  source: z.enum(["direct", "aggregator"]).nullable().optional(),
  report_date: z.string().nullable().optional(),
  expires_at: z.string().nullable().optional(),
  credit_score: z.number().int().min(300).max(900).nullable().optional(),
  score_note: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(0),
  anomaly_score: z.number().nullable().optional(),
  flags: z.array(flag).default([]),
  extracted: z
    .object({
      accounts: z.array(account).default([]),
      enquiries: z.array(enquiry).default([]),
      name: z.string().nullable().optional(),
      pan_masked: z.string().nullable().optional(),
    })
    .passthrough()
    .nullable()
    .optional(),
  derived_features: z.record(z.string(), z.union([z.number(), z.boolean(), z.null()])).default({}),
  field_confidence: z.record(z.string(), z.number()).default({}),
  insights: z.record(z.string(), z.unknown()).default({}),
  parser_version: z.string(),
  error: z.string().nullable().optional(),
});

export type ExtractionResult = z.infer<typeof extractionResultSchema>;
export type ReportFlag = z.infer<typeof flag>;

export type FactorCard = { key: string; title: string; impact: "high" | "medium" | "low"; status: "good" | "fair" | "poor" | "neutral"; value?: string; explanation: string };
export type PlanAction = { priority: number; action: string; why: string; estimated_effect: string };
export type ReportInsights = {
  score_band?: "poor" | "fair" | "good" | "excellent" | "no_score";
  factors?: FactorCard[];
  improvement_plan?: PlanAction[];
  summary?: string | null;
  summary_source?: "ai" | null;
};

export const reportStatusLabels: Record<string, string> = {
  uploaded: "Uploaded",
  processing: "Reading…",
  analysed: "Analysed",
  needs_review: "In review",
  rejected: "Not accepted",
  expired: "Expired",
};

/** User-facing text for report errors. */
export const reportErrorText: Record<string, string> = {
  password_required: "This PDF is password-protected. Upload it again and enter the password (for CIBIL it is usually your date of birth as DDMMYYYY).",
  wrong_password: "The password did not open this PDF. Check it and upload again.",
  unreadable: "This file could not be read. Upload the PDF you downloaded from the bureau.",
  not_a_credit_report: "This does not look like a credit report from CIBIL, Experian, Equifax or CRIF.",
  fetch_failed: "We could not read the uploaded file. Please upload it again.",
  file_too_large: "The file is larger than 10 MB.",
  internal_error: "Something went wrong while analysing the report. Please try again.",
  analysis_failed: "Something went wrong while reading the report. Please upload it again.",
  analysis_timeout: "Reading the report took too long and was stopped. Please upload it again.",
  ml_unavailable: "The analysis service is starting up. Please try again in a minute.",
};

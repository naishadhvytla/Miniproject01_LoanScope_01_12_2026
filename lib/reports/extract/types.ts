/** Shapes of everything read from a credit report. Dates are "YYYY-MM-DD" strings. */
export type Bureau = "cibil" | "experian" | "equifax" | "crif";

export const ACCOUNT_TYPES = [
  "credit_card", "secured_credit_card", "personal_loan", "home_loan", "auto_loan", "two_wheeler_loan", "gold_loan",
  "education_loan", "business_loan", "consumer_durable_loan", "loan_against_property", "overdraft", "other",
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const SECURED_TYPES = new Set<string>(["secured_credit_card", "home_loan", "auto_loan", "two_wheeler_loan", "gold_loan", "loan_against_property"]);

/** Raw bureau code per month: "0", "030", "STD", "SMA", "SUB", "DBT", "LSS", "XXX". */
export type DpdEntry = { month: string; value: string };

export type Account = {
  lender: string;
  type: AccountType;
  ownership?: string | null;
  sanctioned?: number | null;
  credit_limit?: number | null;
  balance?: number | null;
  overdue?: number | null;
  emi?: number | null;
  rate?: number | null;
  tenure_months?: number | null;
  status: "open" | "closed";
  written_off: boolean;
  settled: boolean;
  dpd_history: DpdEntry[];
  opened_on?: string | null;
  closed_on?: string | null;
  last_reported_on?: string | null;
  account_number_masked?: string | null;
};

export type Enquiry = { date: string; lender: string; purpose?: string | null; amount?: number | null };

/** Everything read from a report. PAN appears only masked. */
export type ExtractedReport = {
  bureau?: Bureau | null;
  source?: "direct" | "aggregator" | null;
  report_date?: string | null;
  report_number?: string | null;
  name?: string | null;
  dob?: string | null;
  pan_masked?: string | null;
  mobile_masked?: string | null;
  addresses: string[];
  credit_score?: number | null;
  /** "NH" / "NA" / "-1" markers for thin files. */
  score_note?: string | null;
  accounts: Account[];
  enquiries: Enquiry[];
};

export type Flag = { code: string; severity: "info" | "warning" | "critical"; message: string };

/** What the app knows about the user, for verification. */
export type ProfileSnapshot = { full_name: string | null; dob: string | null; pan_masked: string | null; pan_hash: string | null };

export type ReportStatus = "analysed" | "needs_review" | "rejected" | "expired";

export type Features = Record<string, number | boolean | null>;

export type ExtractionResult = {
  status: ReportStatus;
  bureau: Bureau | null;
  source: "direct" | "aggregator" | null;
  report_date: string | null;
  expires_at: string | null;
  credit_score: number | null;
  score_note: string | null;
  confidence: number;
  anomaly_score: number | null;
  flags: Flag[];
  extracted: ExtractedReport | null;
  derived_features: Features;
  field_confidence: Record<string, number>;
  insights: Record<string, unknown>;
  parser_version: string;
  error: string | null;
};

/** What a layout parser found. panFull never leaves the server. */
export type ParseResult = {
  report: ExtractedReport;
  panFull: string | null;
  /** Totals printed on the report, used to cross-check parsed accounts. */
  statedTotals: Record<string, number>;
  /** Which top-level fields this parser actually read (for confidence). */
  found: Set<string>;
};

export const emptyReport = (bureau: Bureau | null = null): ExtractedReport => ({ bureau, addresses: [], accounts: [], enquiries: [] });
export const newResult = (bureau: Bureau | null): ParseResult => ({ report: emptyReport(bureau), panFull: null, statedTotals: {}, found: new Set() });

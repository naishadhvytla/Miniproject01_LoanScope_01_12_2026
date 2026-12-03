/**
 * Combine the rule-based parser's reading with the AI reading and score confidence.
 *   both agree 0.97 · parser only 0.85 · AI only 0.75 · disagree 0.40 (parser kept, flagged) · missing 0
 */
import { maskPan } from "./common";
import type { Account, Bureau, Enquiry, ExtractedReport, Flag, ParseResult } from "./types";
import { emptyReport } from "./types";

/** What the AI reading returns (validated with Zod before use). */
export type LlmExtraction = {
  bureau?: string | null;
  report_date?: string | null;
  report_number?: string | null;
  name?: string | null;
  dob?: string | null;
  pan_as_printed?: string | null;
  credit_score?: number | null;
  score_note?: string | null;
  accounts: Account[];
  enquiries: Enquiry[];
};

const KEY_FIELDS = ["name", "dob", "report_date", "credit_score", "accounts"] as const;
type ScalarField = "name" | "dob" | "report_date" | "credit_score";

function same(field: ScalarField, a: unknown, b: unknown): boolean {
  if (field === "name") return String(a).toUpperCase().split(/\s+/).join(" ") === String(b).toUpperCase().split(/\s+/).join(" ");
  return a === b;
}

export function merge(parsed: ParseResult | null, llm: LlmExtraction | null) {
  const report: ExtractedReport = parsed ? structuredClone(parsed.report) : emptyReport();
  let panFull = parsed?.panFull ?? null;
  const found = parsed?.found ?? new Set<string>();
  const confidence: Record<string, number> = {};
  const flags: Flag[] = [];

  for (const field of ["name", "dob", "report_date", "credit_score"] as ScalarField[]) {
    const pVal = found.has(field) ? (report[field] ?? null) : null;
    const lVal = llm ? (llm[field] ?? null) : null;
    if (field === "credit_score" && pVal === null && report.score_note && found.has("credit_score")) {
      // The parser read an "NH"/"NA" marker: a confident "no score".
      confidence[field] = llm && llm.credit_score == null ? 0.97 : 0.85;
      continue;
    }
    if (pVal !== null && lVal !== null) {
      if (same(field, pVal, lVal)) confidence[field] = 0.97;
      else {
        confidence[field] = 0.4;
        flags.push({ code: `${field}_disagreement`, severity: "warning", message: `Two readings of the report disagree on ${field.replace("_", " ")}.` });
      }
    } else if (pVal !== null) confidence[field] = 0.85;
    else if (lVal !== null) {
      (report as Record<string, unknown>)[field] = lVal;
      confidence[field] = 0.75;
    } else confidence[field] = 0;
  }

  // Accounts: keep the parser's list when it read the section; otherwise use the AI's.
  if (found.has("accounts")) {
    confidence.accounts = 0.85;
    if (llm) {
      if (llm.accounts.length === report.accounts.length) confidence.accounts = 0.97;
      else {
        confidence.accounts = 0.6;
        flags.push({ code: "accounts_disagreement", severity: "warning", message: "Two readings of the report found a different number of accounts." });
      }
    }
  } else if (llm && llm.accounts.length) {
    report.accounts = llm.accounts;
    confidence.accounts = 0.75;
  } else confidence.accounts = 0;

  if (!report.enquiries.length && llm?.enquiries.length) report.enquiries = llm.enquiries;

  if (llm) {
    report.report_number = report.report_number || llm.report_number || null;
    if (!report.score_note && llm.score_note && report.credit_score == null) report.score_note = llm.score_note;
    if (!report.pan_masked && llm.pan_as_printed) {
      const printed = llm.pan_as_printed.replace(/ /g, "").toUpperCase();
      report.pan_masked = maskPan(printed);
      if (panFull === null && /^[A-Z]{5}\d{4}[A-Z]$/.test(printed)) panFull = printed;
    }
    if (!report.bureau && ["cibil", "experian", "equifax", "crif"].includes(llm.bureau ?? "")) report.bureau = llm.bureau as Bureau;
  }
  return { report, panFull, confidence, flags };
}

export function overallConfidence(fieldConfidence: Record<string, number>): number {
  const values = KEY_FIELDS.map((f) => fieldConfidence[f] ?? 0);
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 1000) / 1000;
}

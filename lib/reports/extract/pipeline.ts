/**
 * The report pipeline: file -> text -> bureau -> parse (+AI reading) ->
 * features -> verification and tamper checks -> status and insights.
 */
import { detectBureau, detectSource } from "./bureau";
import { parseCibil } from "./cibil";
import { parseCrif } from "./crif";
import { deriveFeatures } from "./features";
import { buildInsights } from "./insights";
import { parseKeyValue } from "./keyvalue";
import { merge, overallConfidence, type LlmExtraction } from "./merge";
import { tamperFlags } from "./tamper";
import { extractText, PasswordRequired, Unreadable } from "./text";
import type { Bureau, ExtractionResult, Flag, ParseResult, ProfileSnapshot } from "./types";
import { verify } from "./verification";

export const PARSER_VERSION = "2026.12.voroa";

export type PipelineOptions = {
  password?: string | null;
  profile: ProfileSnapshot;
  pepper: string;
  today?: string;
  validityDays?: number;
  nameThreshold?: number;
  reviewConfidence?: number;
  /** Optional AI reader (cross-check and fallback for unknown layouts). */
  llmExtract?: (text: string) => Promise<LlmExtraction | null>;
  /** Optional AI summary of the insights. */
  llmSummary?: (facts: string) => Promise<string | null>;
  /** Unusual-profile score from the anomaly model: [score, threshold]. */
  anomaly?: (features: Record<string, number | boolean | null>) => [number, number] | null;
};

function parse(bureau: Bureau | null, lines: string[]): ParseResult | null {
  if (bureau === "cibil") return parseCibil(lines);
  if (bureau === "crif") return parseCrif(lines);
  if (bureau === "experian" || bureau === "equifax") return parseKeyValue(lines, bureau);
  return null;
}

const addDays = (d: string, days: number) => new Date(Date.parse(`${d}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export async function runPipeline(data: Uint8Array, opts: PipelineOptions): Promise<ExtractionResult> {
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const validityDays = opts.validityDays ?? 90;
  const rejected = (code: string, message: string): ExtractionResult => ({
    status: "rejected", bureau: null, source: null, report_date: null, expires_at: null, credit_score: null, score_note: null,
    confidence: 0, anomaly_score: null, flags: [{ code, severity: "critical", message }], extracted: null, derived_features: {},
    field_confidence: {}, insights: {}, parser_version: PARSER_VERSION, error: code,
  });

  // A PDF that has a scan, or a layout the readers do not know, goes to an
  // officer (who sees the PDF and can enter the figures) instead of being refused.
  const forReview = (code: string, message: string): ExtractionResult => ({
    ...rejected(code, message),
    status: "needs_review",
    flags: [{ code, severity: "warning", message }],
  });

  let text;
  try {
    text = await extractText(data, opts.password);
  } catch (err) {
    if (err instanceof PasswordRequired) {
      return opts.password
        ? rejected("wrong_password", "The password did not open this PDF. Check it and upload again.")
        : rejected("password_required", "This PDF is password-protected. Enter its password and upload again.");
    }
    if (err instanceof Unreadable) return rejected("unreadable", "This file could not be read. Upload the PDF downloaded from the bureau.");
    throw err;
  }
  if (text.lines.length < 5) {
    return forReview("no_text_layer", "This PDF has no readable text (it may be a scan). A LoanScope officer will read it and enter the details.");
  }

  const fullText = text.lines.join("\n");
  const bureau = detectBureau(fullText);
  const parsed = parse(bureau, text.lines);
  const llmResult = opts.llmExtract ? await opts.llmExtract(fullText).catch(() => null) : null;

  const { report, panFull, confidence: fieldConf, flags: mergeFlags } = merge(parsed, llmResult);
  report.bureau = report.bureau ?? bureau;
  report.source = detectSource(fullText, report.bureau ?? null);

  if (!report.bureau && report.credit_score == null && !report.accounts.length) {
    return forReview("unrecognised_layout", "We could not read this report automatically. A LoanScope officer will check it and enter the details.");
  }

  const features = deriveFeatures(report);
  const { flags: verifyFlags, checks } = verify(report, panFull, opts.profile, { today, pepper: opts.pepper, validityDays, nameThreshold: opts.nameThreshold ?? 85 });
  const fileFlags = tamperFlags(data, text, report, parsed?.statedTotals ?? {});
  const anomaly = opts.anomaly?.(features) ?? null;
  if (anomaly && anomaly[0] > anomaly[1]) {
    fileFlags.push({ code: "unusual_profile", severity: "info", message: "This combination of report details is unusual compared with typical reports." });
  }
  const flags: Flag[] = [...verifyFlags, ...fileFlags, ...mergeFlags];
  const confidence = overallConfidence(fieldConf);
  const reviewAt = opts.reviewConfidence ?? 0.8;

  let status: ExtractionResult["status"];
  if (flags.some((f) => f.code === "report_expired")) status = "expired";
  else if (flags.some((f) => f.severity === "critical") || fileFlags.some((f) => f.severity === "warning") || confidence < reviewAt) status = "needs_review";
  else status = "analysed";
  if (confidence < reviewAt) flags.push({ code: "low_confidence", severity: "warning", message: "Parts of the report could not be read with enough confidence." });

  const insights = buildInsights(features);
  if (opts.llmSummary) {
    const facts = [...insights.factors.map((c) => `- ${c.title}: ${c.explanation}`), ...insights.improvement_plan.slice(0, 3).map((a) => `- Suggested: ${a.action}`)].join("\n");
    const summary = await opts.llmSummary(facts).catch(() => null);
    if (summary) {
      insights.summary = summary;
      insights.summary_source = "ai";
    }
  }

  return {
    status,
    bureau: report.bureau ?? null,
    source: report.source ?? null,
    report_date: report.report_date ?? null,
    expires_at: report.report_date ? addDays(report.report_date, validityDays) : null,
    credit_score: report.credit_score ?? null,
    score_note: report.score_note ?? null,
    confidence,
    anomaly_score: anomaly ? Math.round(anomaly[0] * 10_000) / 10_000 : null,
    flags,
    extracted: report,
    derived_features: { ...features, name_match_score: (checks.name_match_score as number | null) ?? null, report_age_days: (checks.age_days as number | null) ?? null },
    field_confidence: fieldConf,
    insights,
    parser_version: PARSER_VERSION,
    error: null,
  };
}

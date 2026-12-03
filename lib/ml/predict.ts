import "server-only";
import type { Counterfactual, Factor, ProductPrediction } from "@/lib/eligibility/types";
import { approvalProbability, approvalShap, bundle, defaultProbability, MODEL_VERSION, predictedRate, safeEmiShare, toVector } from "./model";
import { derived, emiOf, LABELS, NOT_PERSONAL, type ModelRow } from "./schema";

/**
 * Predictions for one applicant across products (PRD §7, §13), ported from the
 * former Python /predict endpoint so it runs inside the web app:
 *   approval probability (calibrated), default risk and band, safe amount
 *   (model EMI share, capped by the product's FOIR), likely rate (inside the
 *   product's band), SHAP factors and counterfactual suggestions.
 */
export type ProductFamily = "personal" | "business" | "home" | "lap" | "vehicle" | "two_wheeler" | "gold" | "education" | "micro";

export type ApplicantInput = {
  monthly_income: number;
  other_income?: number;
  monthly_expenses?: number | null;
  /** Defaults to the report's total_existing_emi. */
  existing_emi?: number | null;
  dependants?: number;
  years_in_job?: number;
  employment_type: string;
  residence_type?: string;
};

export type ProductInput = {
  slug: string;
  family: ProductFamily;
  min_amount: number;
  max_amount: number;
  min_tenure_months: number;
  max_tenure_months: number;
  base_rate_min: number;
  base_rate_max: number;
  max_foir: number;
  secured: boolean;
  requested_amount?: number | null;
  requested_tenure_months?: number | null;
};

export const APPROVAL_TARGET = 0.6;
const PROB_FLOOR = 0.02;
const PROB_CEIL = 0.98;
const TYPICAL_MONTHS: Record<ProductFamily, number> = { personal: 8, business: 12, home: 60, lap: 40, vehicle: 12, two_wheeler: 2, gold: 3, education: 15, micro: 2 };
const TYPICAL_TENURE: Partial<Record<ProductFamily, number>> = { home: 240, lap: 120, education: 84, vehicle: 60, two_wheeler: 24, gold: 12, micro: 12 };

const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** When no amount is asked for yet, assess a typical one for the family. */
export function defaultRequest(a: ApplicantInput, p: ProductInput): [number, number] {
  const income = a.monthly_income + (a.other_income ?? 0);
  const amount = p.requested_amount || clamp(Math.round((income * TYPICAL_MONTHS[p.family]) / 1000) * 1000, p.min_amount, p.max_amount);
  const tenure = p.requested_tenure_months || Math.trunc(clamp(TYPICAL_TENURE[p.family] ?? 60, p.min_tenure_months, p.max_tenure_months));
  return [amount, tenure];
}

export function buildRow(a: ApplicantInput, f: Record<string, number | boolean | null>, p: ProductInput, amount: number, tenure: number): ModelRow {
  const num = (v: unknown, fallback: number | null = 0) => (v === null || v === undefined ? fallback : Number(v));
  return {
    monthly_income: a.monthly_income,
    other_income: a.other_income ?? 0,
    monthly_expenses: a.monthly_expenses ?? a.monthly_income * 0.42,
    existing_emi: a.existing_emi ?? Number(f.total_existing_emi ?? 0),
    dependants: a.dependants ?? 0,
    years_in_job: a.years_in_job ?? 0,
    credit_score: num(f.credit_score, null),
    credit_utilisation: num(f.credit_utilisation, null),
    active_accounts: num(f.active_accounts),
    total_outstanding: num(f.total_outstanding),
    dpd_30_plus_12m: num(f.dpd_30_plus_12m),
    dpd_30_plus_24m: num(f.dpd_30_plus_24m),
    max_dpd_24m: num(f.max_dpd_24m),
    dpd_90_plus_24m: num(f.dpd_90_plus_24m),
    written_off_count: num(f.written_off_count),
    settled_count: num(f.settled_count),
    enquiries_6m: num(f.enquiries_6m),
    enquiries_12m: num(f.enquiries_12m),
    credit_age_months: num(f.credit_age_months),
    secured_share: num(f.secured_share),
    recent_delinquency: f.recent_delinquency ? 1 : 0,
    requested_amount: amount,
    tenure_months: tenure,
    base_rate: p.base_rate_min,
    secured: p.secured ? 1 : 0,
    employment_type: a.employment_type,
    residence_type: a.residence_type ?? "rented",
    product_family: p.family,
  };
}

export function riskBand(pd: number): "low" | "medium" | "high" {
  if (pd < bundle.risk_bands.low_below) return "low";
  return pd < bundle.risk_bands.high_from ? "medium" : "high";
}

/** The loan amount a monthly EMI repays (inverse of the EMI formula). */
export function principalFromEmi(monthly: number, ratePct: number, months: number): number {
  if (monthly <= 0) return 0;
  return monthly / emiOf(1, ratePct, months);
}

const approvalOf = (row: ModelRow) => approvalProbability(toVector(row)).calibrated;

/** SHAP values summed back to the original features; top 5 for and against. */
export function explain(row: ModelRow, top = 5): { positive: Factor[]; negative: Factor[] } {
  const { values } = approvalShap(toVector(row));
  const totals = new Map<string, number>();
  bundle.schema.vector.forEach((name, i) => {
    const key = name.includes("=") ? name.split("=")[0]! : name;
    totals.set(key, (totals.get(key) ?? 0) + values[i]!);
  });
  const all: Record<string, unknown> = { ...row, ...derived(row) };
  const factors: Factor[] = [];
  for (const [feature, impact] of totals) {
    if (NOT_PERSONAL.has(feature)) continue;
    const raw = all[feature];
    const value = raw === null || raw === undefined || Number.isNaN(raw) ? null : typeof raw === "string" ? raw : round(Number(raw), 4);
    factors.push({ feature, label: LABELS[feature] ?? feature, value, impact: round(impact, 4) });
  }
  return {
    positive: factors.filter((f) => f.impact > 0).sort((a, b) => b.impact - a.impact).slice(0, top),
    negative: factors.filter((f) => f.impact < 0).sort((a, b) => a.impact - b.impact).slice(0, top),
  };
}

type Change = Counterfactual["changes"][number];

/**
 * Fast, explainable search over one or two actionable changes at a time:
 * borrow less, take longer, keep card use under 30%, close some existing
 * EMIs, or wait out recent applications.
 */
export function searchCounterfactuals(row: ModelRow, p: ProductInput, limit = 3): Counterfactual[] {
  const candidates: { changes: Change[]; row: ModelRow }[] = [];
  const add = (changes: Change[]) => {
    const next = { ...row };
    for (const c of changes) (next as Record<string, unknown>)[c.feature] = c.to_value;
    candidates.push({ changes, row: next });
  };
  const amount = Number(row.requested_amount);
  const tenure = Number(row.tenure_months);
  for (const share of [0.85, 0.7, 0.55, 0.4, 0.25]) {
    const target = Math.round(Math.max(p.min_amount, amount * share) / 1000) * 1000;
    if (target < amount) add([{ feature: "requested_amount", label: LABELS.requested_amount!, from_value: amount, to_value: target }]);
  }
  const tenures = [...new Set([p.max_tenure_months, Math.min(p.max_tenure_months, tenure + 12), Math.min(p.max_tenure_months, tenure + 24), Math.min(p.max_tenure_months, tenure + 48)])].sort((a, b) => a - b);
  for (const t of tenures) if (t > tenure) add([{ feature: "tenure_months", label: LABELS.tenure_months!, from_value: tenure, to_value: t }]);
  const util = row.credit_utilisation;
  if (util !== null && util > 0.3) add([{ feature: "credit_utilisation", label: LABELS.credit_utilisation!, from_value: util, to_value: 0.3 }]);
  const emi = Number(row.existing_emi ?? 0);
  if (emi > 0) for (const share of [0.5, 0]) add([{ feature: "existing_emi", label: LABELS.existing_emi!, from_value: emi, to_value: Math.round(emi * share) }]);
  const enq = Number(row.enquiries_6m ?? 0);
  if (enq > 0) add([{ feature: "enquiries_6m", label: LABELS.enquiries_6m!, from_value: enq, to_value: 0 }]);
  // Pairs: a smaller amount combined with each other single change.
  const singles = [...candidates];
  for (const a of singles) {
    if (a.changes[0]!.feature !== "requested_amount") continue;
    for (const b of singles) if (b.changes[0]!.feature !== "requested_amount") add([...a.changes, ...b.changes]);
  }

  const winners = candidates
    .map((c) => ({ changes: c.changes, prob: approvalOf(c.row) }))
    .filter((w) => w.prob >= APPROVAL_TARGET)
    .sort((a, b) => {
      const amountOf = (cs: Change[]) => cs.filter((c) => c.feature === "requested_amount").reduce((s, c) => s + c.to_value, 0);
      return a.changes.length - b.changes.length || amountOf(b.changes) - amountOf(a.changes) || b.prob - a.prob;
    });
  // A single change that works on its own makes any combination containing it redundant.
  const winningSingles = new Set(winners.filter((w) => w.changes.length === 1).map((w) => `${w.changes[0]!.feature}:${w.changes[0]!.to_value}`));
  const seen = new Set<string>();
  const out: Counterfactual[] = [];
  for (const w of winners) {
    const key = w.changes.map((c) => c.feature).sort().join("+");
    if (seen.has(key)) continue;
    if (w.changes.length > 1 && w.changes.some((c) => winningSingles.has(`${c.feature}:${c.to_value}`))) continue;
    seen.add(key);
    out.push({ changes: w.changes, approval_prob: round(w.prob, 4), source: "search" });
    if (out.length === limit) break;
  }
  return out;
}

export function predict(input: {
  applicant: ApplicantInput;
  reportFeatures: Record<string, number | boolean | null>;
  products: ProductInput[];
  explain?: boolean;
  counterfactuals?: boolean;
}): { model_version: string; predictions: ProductPrediction[]; latency_ms: number } {
  const started = performance.now();
  const a = input.applicant;
  const income = a.monthly_income + (a.other_income ?? 0);
  const predictions = input.products.map((p): ProductPrediction => {
    const [amount, tenure] = defaultRequest(a, p);
    const row = buildRow(a, input.reportFeatures, p, amount, tenure);
    const x = toVector(row);
    const approval = clamp(approvalProbability(x).calibrated, PROB_FLOOR, PROB_CEIL);
    const pd = clamp(defaultProbability(x), PROB_FLOOR, PROB_CEIL);
    const rate = round(clamp(predictedRate(x), p.base_rate_min, p.base_rate_max), 2);
    // FOIR layer: the model's safe EMI, never above what the product's FOIR allows.
    const foirRoom = Math.max(0, income * p.max_foir - Number(row.existing_emi ?? 0));
    const safeEmi = Math.min(Math.max(0, safeEmiShare(x)) * income, foirRoom);
    const maxSafe = Math.floor(Math.min(principalFromEmi(safeEmi, rate, tenure), p.max_amount) / 1000) * 1000;
    const recommended = Math.min(amount, maxSafe);
    // Shortest tenure (6-month steps) whose EMI fits the safe EMI for the recommended amount.
    let recTenure = p.max_tenure_months;
    for (let t = p.min_tenure_months; t <= p.max_tenure_months; t += 6) {
      if (recommended > 0 && emiOf(recommended, rate, t) <= safeEmi) {
        recTenure = t;
        break;
      }
    }
    const d = derived(row);
    return {
      slug: p.slug,
      approval_prob: round(approval, 4),
      default_prob: round(pd, 4),
      risk_band: riskBand(pd),
      requested_amount: amount,
      requested_tenure_months: tenure,
      max_safe_amount: maxSafe,
      recommended_amount: recommended,
      recommended_tenure: recTenure,
      predicted_rate: rate,
      new_emi: round(d.new_emi, 2),
      foir_after: round(d.foir_after, 4),
      shap: input.explain === false ? { positive: [], negative: [] } : explain(row),
      counterfactuals: input.counterfactuals && approval < APPROVAL_TARGET ? searchCounterfactuals(row, p) : [],
    };
  });
  return { model_version: MODEL_VERSION, predictions, latency_ms: Math.round(performance.now() - started) };
}

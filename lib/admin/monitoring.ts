import "server-only";
import { sql } from "@/lib/db";
import ewModel from "@/lib/ml/models/early-warning.json";
import report from "@/lib/ml/models/report.json";
import { MODEL_VERSION } from "@/lib/ml/model";
import { psi, type Drift } from "./psi";

type Split = { roc_auc?: number; pr_auc?: number; f1?: number; ks?: number; brier?: number; mae?: number; rmse?: number; r2?: number };
export type FairnessGroup = { by_group: Record<string, { selection_rate: number; true_positive_rate: number; false_positive_rate: number; count: number }>; demographic_parity_difference: number; demographic_parity_ratio: number; equalized_odds_difference: number };

export function modelReport() {
  const m = report.metrics as unknown as Record<string, { test?: Split } & Record<string, unknown>> & { version: string; data_source: string };
  const rows: { model: string; metrics: Split }[] = [
    { model: "Approval (XGBoost, calibrated)", metrics: m.approval?.test ?? {} },
    { model: "Default risk (XGBoost, calibrated)", metrics: m.default_risk?.test ?? {} },
    { model: "Safe loan amount (regression)", metrics: m.safe_amount?.test ?? {} },
    { model: "Interest rate (regression)", metrics: m.rate?.test ?? {} },
    { model: "Early warning (logistic regression)", metrics: { roc_auc: ewModel.metrics.roc_auc, brier: ewModel.metrics.brier } },
  ];
  const fairness = (report.fairness as unknown as { approval: Record<string, FairnessGroup> }).approval;
  return { version: MODEL_VERSION, ewVersion: ewModel.version, dataSource: m.data_source, rows, fairness };
}

const WINDOW_DAYS = 30;

/** Feature and score drift: last 30 days against everything before. */
export async function driftReport(): Promise<{ name: string; drift: Drift }[]> {
  const [preds, scores, incomes] = await Promise.all([
    sql<{ recent: boolean; approval_prob: number; default_prob: number }>(
      `select created_at > now() - make_interval(days => $1) as recent, approval_prob::float8, default_prob::float8
         from public.predictions order by created_at desc limit 20000`,
      [WINDOW_DAYS],
    ),
    sql<{ recent: boolean; v: number }>(
      `select created_at > now() - make_interval(days => $1) as recent, credit_score::float8 as v
         from public.credit_reports where credit_score is not null and status in ('analysed', 'expired') limit 20000`,
      [WINDOW_DAYS],
    ),
    sql<{ recent: boolean; v: number }>(
      `select created_at > now() - make_interval(days => $1) as recent, monthly_income::float8 as v
         from public.profiles where monthly_income is not null limit 20000`,
      [WINDOW_DAYS],
    ),
  ]);
  const split = <T extends { recent: boolean }>(rows: T[], f: (r: T) => number) => psi(rows.filter((r) => !r.recent).map(f), rows.filter((r) => r.recent).map(f));
  return [
    { name: "Approval probability", drift: split(preds, (r) => r.approval_prob) },
    { name: "Default probability", drift: split(preds, (r) => r.default_prob) },
    { name: "Credit score", drift: split(scores, (r) => r.v) },
    { name: "Monthly income", drift: split(incomes, (r) => r.v) },
  ];
}

/** Predictions in production: histogram of approval probability and use by model version. */
export async function predictionStats() {
  const [hist, versions] = await Promise.all([
    sql<{ bucket: number; n: number }>(
      "select least(floor(approval_prob * 10), 9)::int as bucket, count(*)::int as n from public.predictions group by 1 order by 1",
    ),
    sql<{ model_version: string; n: number; last_used: string; avg_latency: number | null }>(
      `select model_version, count(*)::int as n, max(created_at) as last_used, avg(latency_ms)::float8 as avg_latency
         from public.predictions group by 1 order by max(created_at) desc`,
    ),
  ]);
  const counts = Array.from({ length: 10 }, (_, i) => hist.find((h) => h.bucket === i)?.n ?? 0);
  return { counts, total: counts.reduce((a, b) => a + b, 0), versions };
}

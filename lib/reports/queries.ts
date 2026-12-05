import "server-only";
import { sql, sqlOne } from "@/lib/db";
import type { ReportFlag, ReportInsights } from "./types";

type ReportRow = {
  id: string; user_id: string; bureau: string | null; source: string | null; status: string; report_date: string | null; expires_at: string | null;
  credit_score: number | null; score_note: string | null; confidence: number | null; flags: ReportFlag[]; error: string | null; created_at: string; updated_at: string;
};

/**
 * Everything the report pages need. `viewerId` must own the report, unless
 * `staff` is true (officers reviewing it).
 */
export async function getReportDetail(id: string, viewerId: string, { staff = false } = {}) {
  const report = await sqlOne<ReportRow>(
    `select id, user_id, bureau, source, status, report_date, expires_at, credit_score, score_note, confidence, flags, error, created_at, updated_at
       from public.credit_reports where id = $1 and (user_id = $2 or $3)`,
    [id, viewerId, staff],
  );
  if (!report) return null;
  const [detail, accounts, enquiries] = await Promise.all([
    sqlOne<{ derived_features: Record<string, number | boolean | null>; insights: ReportInsights }>(
      "select derived_features, insights from public.credit_report_data where report_id = $1",
      [id],
    ),
    sql<{ id: string; lender: string; type: string; status: string; sanctioned: number | null; credit_limit: number | null; balance: number | null; overdue: number | null; emi: number | null; opened_on: string | null; written_off: boolean; settled: boolean; dpd_history: { month: string; value: string }[] }>(
      `select id, lender, type, status, sanctioned, credit_limit, balance, overdue, emi, opened_on, written_off, settled, dpd_history
         from public.credit_accounts where report_id = $1 order by status desc, opened_on asc nulls last`,
      [id],
    ),
    sql<{ id: string; date: string; lender: string; purpose: string | null; amount: number | null }>(
      "select id, date, lender, purpose, amount from public.credit_enquiries where report_id = $1 order by date desc",
      [id],
    ),
  ]);
  return {
    report: { ...report, expires_at: report.expires_at ? new Date(report.expires_at).toISOString() : null, flags: report.flags ?? [] },
    features: detail?.derived_features ?? {},
    insights: detail?.insights ?? {},
    accounts,
    enquiries,
  };
}

export function daysLeft(expiresAt: string | Date | null): number | null {
  if (!expiresAt) return null;
  return Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

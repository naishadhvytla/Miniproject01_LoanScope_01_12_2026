import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ReportFlag, ReportInsights } from "./types";

/** Everything the report pages need, read with the user's session (RLS applies). */
export async function getReportDetail(id: string) {
  const supabase = await createSupabaseServerClient();
  const { data: report } = await supabase
    .from("credit_reports")
    .select("id, bureau, source, status, report_date, expires_at, credit_score, score_note, confidence, flags, error, created_at")
    .eq("id", id)
    .maybeSingle();
  if (!report) return null;

  const [{ data: detail }, { data: accounts }, { data: enquiries }] = await Promise.all([
    supabase.from("credit_report_data").select("derived_features, insights").eq("report_id", id).maybeSingle(),
    supabase
      .from("credit_accounts")
      .select("id, lender, type, status, sanctioned, credit_limit, balance, overdue, emi, opened_on, written_off, settled, dpd_history")
      .eq("report_id", id)
      .order("status", { ascending: false })
      .order("opened_on", { ascending: true }),
    supabase.from("credit_enquiries").select("id, date, lender, purpose, amount").eq("report_id", id).order("date", { ascending: false }),
  ]);

  return {
    report: { ...report, flags: (report.flags ?? []) as unknown as ReportFlag[] },
    features: (detail?.derived_features ?? {}) as Record<string, number | boolean | null>,
    insights: (detail?.insights ?? {}) as ReportInsights,
    accounts: accounts ?? [],
    enquiries: enquiries ?? [],
  };
}

export function daysLeft(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  return Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

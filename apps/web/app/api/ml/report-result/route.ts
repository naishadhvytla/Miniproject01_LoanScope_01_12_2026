import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env.server";
import { extractionResultSchema } from "@/lib/reports/types";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

type JsonObject = { [key: string]: Json | undefined };

function secretMatches(given: string | null): boolean {
  const expected = serverEnv().ML_SERVICE_SECRET;
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const notification: Record<string, { title: string; body: string }> = {
  analysed: { title: "Your credit report is ready", body: "See your score, what affects it and how to improve it." },
  needs_review: { title: "Your report is being reviewed", body: "Some details need a check by our team. We will update you soon." },
  rejected: { title: "We could not use your report", body: "Open it to see why and upload it again." },
  expired: { title: "Your report is too old", body: "Reports must be from the last 90 days. Download a fresh one and upload it." },
};

/**
 * Callback from the ML service with a report's analysis (PRD §5.2).
 * Authenticated by the shared secret; idempotent (only a report that is
 * still processing is updated, so a repeated delivery changes nothing).
 */
export async function POST(request: NextRequest) {
  if (!secretMatches(request.headers.get("x-ml-secret"))) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }
  const parsed = extractionResultSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid payload" }, { status: 400 });
  const r = parsed.data;
  const admin = createSupabaseAdminClient();

  const { data: report } = await admin.from("credit_reports").select("id, user_id, status, storage_path").eq("id", r.report_id).maybeSingle();
  if (!report) return NextResponse.json({ error: "unknown report" }, { status: 404 });
  if (!["processing", "uploaded"].includes(report.status)) return NextResponse.json({ ok: true, duplicate: true });

  const { error: updateError } = await admin
    .from("credit_reports")
    .update({
      status: r.status,
      bureau: r.bureau ?? null,
      source: r.source ?? null,
      report_date: r.report_date ?? null,
      expires_at: r.expires_at ? `${r.expires_at}T23:59:59+05:30` : null,
      credit_score: r.credit_score ?? null,
      score_note: r.score_note ?? null,
      confidence: r.confidence,
      anomaly_score: r.anomaly_score ?? null,
      flags: r.flags as unknown as Json[],
      error: r.error ?? null,
    })
    .eq("id", r.report_id)
    .in("status", ["processing", "uploaded"]);
  if (updateError) return NextResponse.json({ error: "update failed" }, { status: 500 });

  if (r.status === "rejected") {
    // Data minimisation: we cannot use this file, so do not keep it.
    await admin.storage.from("credit-reports").remove([report.storage_path]);
  } else if (r.extracted) {
    await admin.from("credit_report_data").upsert(
      {
        report_id: r.report_id,
        extracted: r.extracted as unknown as JsonObject,
        derived_features: r.derived_features as JsonObject,
        field_confidence: r.field_confidence as JsonObject,
        insights: r.insights as JsonObject,
        parser_version: r.parser_version,
      },
      { onConflict: "report_id" },
    );
    await admin.from("credit_accounts").delete().eq("report_id", r.report_id);
    await admin.from("credit_enquiries").delete().eq("report_id", r.report_id);
    const accounts = r.extracted.accounts.map((a) => ({
      report_id: r.report_id,
      lender: a.lender,
      type: a.type,
      ownership: a.ownership ?? null,
      sanctioned: a.sanctioned ?? null,
      credit_limit: a.credit_limit ?? null,
      balance: a.balance ?? null,
      overdue: a.overdue ?? null,
      emi: a.emi ?? null,
      rate: a.rate ?? null,
      tenure_months: a.tenure_months ?? null,
      status: a.status,
      is_secured: ["secured_credit_card", "home_loan", "auto_loan", "two_wheeler_loan", "gold_loan", "loan_against_property"].includes(a.type),
      written_off: a.written_off,
      settled: a.settled,
      dpd_history: a.dpd_history as unknown as Json[],
      opened_on: a.opened_on ?? null,
      closed_on: a.closed_on ?? null,
      last_reported_on: a.last_reported_on ?? null,
      account_number_masked: a.account_number_masked ?? null,
    }));
    if (accounts.length) await admin.from("credit_accounts").insert(accounts);
    const enquiries = r.extracted.enquiries.map((e) => ({
      report_id: r.report_id, date: e.date, lender: e.lender, purpose: e.purpose ?? null, amount: e.amount ?? null,
    }));
    if (enquiries.length) await admin.from("credit_enquiries").insert(enquiries);

    // Auto-fill existing EMIs from the report unless the user edited them (PRD §4).
    const emi = r.derived_features.total_existing_emi;
    if (r.status === "analysed" && typeof emi === "number") {
      await admin.from("profiles").update({ existing_emis: Math.round(emi) }).eq("id", report.user_id).eq("existing_emis_overridden", false);
    }
  }

  const note = notification[r.status]!;
  await admin.from("notifications").insert({ user_id: report.user_id, type: `credit_report.${r.status}`, title: note.title, body: note.body, link: `/credit-report/${r.report_id}` });
  await admin.from("audit_logs").insert({
    actor_id: null,
    action: `credit_report.${r.status}`,
    entity: "credit_report",
    entity_id: r.report_id,
    diff: { bureau: r.bureau ?? null, confidence: r.confidence, flags: r.flags.map((f) => f.code), parser_version: r.parser_version },
  });
  return NextResponse.json({ ok: true });
}

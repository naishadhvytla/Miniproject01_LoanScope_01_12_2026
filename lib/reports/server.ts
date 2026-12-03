import "server-only";
import { createHash } from "node:crypto";
import { aiReadReport, aiSummary } from "@/lib/ai/report-reader";
import { sql, sqlOne, transaction } from "@/lib/db";
import { serverEnv } from "@/lib/env.server";
import { anomalyScore } from "@/lib/ml/model";
import { currentConsents } from "@/lib/profile/consents";
import { runPipeline } from "./extract/pipeline";
import { SECURED_TYPES, type ExtractionResult, type ProfileSnapshot } from "./extract/types";

export const MAX_REPORT_BYTES = 10 * 1024 * 1024;
export const RETENTION_DAYS = 180; // PRD §18: stored reports are deleted after 180 days

/** Check the real file signature, not the declared type (PRD §18). Only PDFs are read. */
export function sniffMime(bytes: Uint8Array): "application/pdf" | null {
  const head = Buffer.from(bytes.slice(0, 1024)).toString("latin1").trimStart();
  return head.startsWith("%PDF-") ? "application/pdf" : null;
}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function profileSnapshot(userId: string): Promise<ProfileSnapshot> {
  const p = await sqlOne<ProfileSnapshot>("select full_name, dob, pan_masked, pan_hash from public.profiles where id = $1", [userId]);
  return p ?? { full_name: null, dob: null, pan_masked: null, pan_hash: null };
}

const NOTIFICATION: Record<string, { title: string; body: string }> = {
  analysed: { title: "Your credit report is ready", body: "See your score, what affects it and how to improve it." },
  needs_review: { title: "Your report is being reviewed", body: "Some details need a check by our team. We will update you soon." },
  rejected: { title: "We could not use your report", body: "Open it to see why and upload it again." },
  expired: { title: "Your report is too old", body: "Reports must be from the last 90 days. Download a fresh one and upload it." },
};

/** Read, verify and analyse one stored report, then save the results (PRD §5.2). */
export async function analyseReport(reportId: string, password?: string | null): Promise<ExtractionResult> {
  const report = await sqlOne<{ id: string; user_id: string }>("select id, user_id from public.credit_reports where id = $1", [reportId]);
  const file = await sqlOne<{ bytes: Buffer }>("select bytes from public.report_files where report_id = $1", [reportId]);
  if (!report || !file) throw new Error("Report file not found");

  const consents = currentConsents(
    await sql<{ type: string; granted: boolean; granted_at: string | null; revoked_at: string | null; created_at: string }>(
      "select type, granted, granted_at, revoked_at, created_at from public.consents where user_id = $1",
      [report.user_id],
    ),
  );
  const aiAllowed = Boolean(consents.ai_processing?.granted);
  const result = await runPipeline(new Uint8Array(file.bytes), {
    // The password is used here, in memory, and never stored or logged (PRD §5.1).
    password,
    profile: await profileSnapshot(report.user_id),
    pepper: serverEnv().PAN_HASH_PEPPER,
    llmExtract: aiAllowed ? (text) => aiReadReport(text) : undefined,
    llmSummary: aiAllowed ? (facts) => aiSummary(facts) : undefined,
    anomaly: (features) => anomalyScore(features),
  });
  await saveResult(report, result, Boolean(consents.report_storage?.granted));
  return result;
}

async function saveResult(report: { id: string; user_id: string }, r: ExtractionResult, keepFile: boolean) {
  await transaction(async (tx) => {
    await tx.query(
      `update public.credit_reports set status = $2, bureau = $3, source = $4, report_date = $5, expires_at = $6,
         credit_score = $7, score_note = $8, confidence = $9, anomaly_score = $10, flags = $11, error = $12
       where id = $1`,
      [
        report.id, r.status, r.bureau, r.source, r.report_date, r.expires_at ? `${r.expires_at}T23:59:59+05:30` : null,
        r.credit_score, r.score_note, r.confidence, r.anomaly_score, JSON.stringify(r.flags), r.error,
      ],
    );
    // Data minimisation: rejected files, and any file without storage consent, are not kept.
    if (r.status === "rejected" || !keepFile) await tx.query("delete from public.report_files where report_id = $1", [report.id]);

    if (r.extracted) {
      await tx.query(
        `insert into public.credit_report_data (report_id, extracted, derived_features, field_confidence, insights, parser_version)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (report_id) do update set extracted = excluded.extracted, derived_features = excluded.derived_features,
           field_confidence = excluded.field_confidence, insights = excluded.insights, parser_version = excluded.parser_version`,
        [report.id, JSON.stringify(r.extracted), JSON.stringify(r.derived_features), JSON.stringify(r.field_confidence), JSON.stringify(r.insights), r.parser_version],
      );
      await tx.query("delete from public.credit_accounts where report_id = $1", [report.id]);
      await tx.query("delete from public.credit_enquiries where report_id = $1", [report.id]);
      for (const a of r.extracted.accounts) {
        await tx.query(
          `insert into public.credit_accounts (report_id, lender, type, ownership, sanctioned, credit_limit, balance, overdue, emi, rate,
             tenure_months, status, is_secured, written_off, settled, dpd_history, opened_on, closed_on, last_reported_on, account_number_masked)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
          [
            report.id, a.lender, a.type, a.ownership ?? null, a.sanctioned ?? null, a.credit_limit ?? null, a.balance ?? null, a.overdue ?? null,
            a.emi ?? null, a.rate ?? null, a.tenure_months ?? null, a.status, SECURED_TYPES.has(a.type), a.written_off, a.settled,
            JSON.stringify(a.dpd_history), a.opened_on ?? null, a.closed_on ?? null, a.last_reported_on ?? null, a.account_number_masked ?? null,
          ],
        );
      }
      for (const e of r.extracted.enquiries) {
        await tx.query("insert into public.credit_enquiries (report_id, date, lender, purpose, amount) values ($1, $2, $3, $4, $5)", [
          report.id, e.date, e.lender, e.purpose ?? null, e.amount ?? null,
        ]);
      }
      // Fill existing EMIs from the report unless the user edited them (PRD §4).
      const emi = r.derived_features.total_existing_emi;
      if (r.status === "analysed" && typeof emi === "number") {
        await tx.query("update public.profiles set existing_emis = $2 where id = $1 and not existing_emis_overridden", [report.user_id, Math.round(emi)]);
      }
    }
    const note = NOTIFICATION[r.status]!;
    await tx.query("insert into public.notifications (user_id, type, title, body, link) values ($1, $2, $3, $4, $5)", [
      report.user_id, `credit_report.${r.status}`, note.title, note.body, `/credit-report/${report.id}`,
    ]);
    await tx.query("insert into public.audit_logs (actor_id, action, entity, entity_id, diff) values (null, $1, 'credit_report', $2, $3)", [
      `credit_report.${r.status}`, report.id, JSON.stringify({ bureau: r.bureau, confidence: r.confidence, flags: r.flags.map((f) => f.code), parser_version: r.parser_version }),
    ]);
  });
}

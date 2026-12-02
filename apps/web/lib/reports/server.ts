import "server-only";
import { createHash } from "node:crypto";
import { publicEnv } from "@/lib/env";
import { requestReportAnalysis, type ProfileSnapshot } from "@/lib/ml/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const MAX_REPORT_BYTES = 10 * 1024 * 1024;
export const RETENTION_DAYS = 180; // PRD §18: reports auto-deleted after 180 days
export const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png"] as const;
export type ReportMime = (typeof ALLOWED_MIME)[number];

/** Check the real file signature, not the declared type (PRD §18). */
export function sniffMime(bytes: Uint8Array): ReportMime | null {
  const head = Buffer.from(bytes.slice(0, 1024));
  if (head.toString("latin1").trimStart().startsWith("%PDF-")) return "application/pdf";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  return null;
}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Where the ML service posts results: always our own public URL. */
export function callbackUrl(): string {
  const base = process.env.APP_URL ?? publicEnv.NEXT_PUBLIC_APP_URL;
  return new URL("/api/ml/report-result", base).toString();
}

export async function profileSnapshot(userId: string): Promise<ProfileSnapshot> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from("profiles").select("full_name, dob, pan_masked, pan_hash").eq("id", userId).single();
  return { full_name: data?.full_name ?? null, dob: data?.dob ?? null, pan_masked: data?.pan_masked ?? null, pan_hash: data?.pan_hash ?? null };
}

/**
 * Send a stored report to the ML service. The PDF password (if any) is
 * passed straight through and never stored or logged (PRD §5.1).
 */
export async function startAnalysis(report: { id: string; user_id: string; storage_path: string; mime_type: string }, password?: string) {
  const admin = createSupabaseAdminClient();
  const { data: signed, error } = await admin.storage.from("credit-reports").createSignedUrl(report.storage_path, 600);
  if (error || !signed) throw new Error("Could not create a signed URL");
  await requestReportAnalysis({
    reportId: report.id,
    fileUrl: signed.signedUrl,
    mimeType: report.mime_type,
    password,
    profile: await profileSnapshot(report.user_id),
    callbackUrl: callbackUrl(),
  });
}

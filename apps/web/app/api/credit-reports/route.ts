import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { MlUnavailableError } from "@/lib/ml/client";
import { currentConsents, REQUIRED_FOR_UPLOAD } from "@/lib/profile/consents";
import { MAX_REPORT_BYTES, RETENTION_DAYS, sha256, sniffMime, startAnalysis } from "@/lib/reports/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const body = z.object({
  storagePath: z.string().regex(new RegExp(`^${UUID}/${UUID}\\.(pdf|jpg|png)$`)),
  password: z.string().max(64).optional(),
});
const MAX_UPLOADS_PER_DAY = 5;

/**
 * Register a report the browser has just uploaded to Storage, then start the
 * analysis. Steps: who is calling -> gates -> check the stored file -> create
 * the row -> call the ML service (it calls back with the result).
 */
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { storagePath, password } = parsed.data;
  const [folder, fileName] = storagePath.split("/") as [string, string];
  if (folder !== user.id) return NextResponse.json({ error: "Invalid file location." }, { status: 403 });
  const reportId = fileName.split(".")[0]!;

  const admin = createSupabaseAdminClient();
  const removeUpload = () => admin.storage.from("credit-reports").remove([storagePath]);

  // Gates (PRD §3.3, §4, §5.1): verified phone and the three consents.
  const [{ data: profile }, { data: consentRows }] = await Promise.all([
    admin.from("profiles").select("phone_verified").eq("id", user.id).single(),
    admin.from("consents").select("type, granted, granted_at, revoked_at, created_at").eq("user_id", user.id),
  ]);
  if (!profile?.phone_verified) {
    await removeUpload();
    return NextResponse.json({ error: "Verify your mobile number before uploading a report." }, { status: 403 });
  }
  const consents = currentConsents(consentRows ?? []);
  if (REQUIRED_FOR_UPLOAD.some((t) => !consents[t]?.granted)) {
    await removeUpload();
    return NextResponse.json({ error: "Give the required consents before uploading." }, { status: 403 });
  }

  // Simple abuse limit: a handful of uploads a day is plenty for real use.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await admin.from("credit_reports").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", since);
  if ((count ?? 0) >= MAX_UPLOADS_PER_DAY) {
    await removeUpload();
    return NextResponse.json({ error: "You have uploaded 5 reports today. Try again tomorrow." }, { status: 429 });
  }

  // The file itself: must exist, be small enough and really be a PDF/JPEG/PNG.
  const { data: blob, error: downloadError } = await admin.storage.from("credit-reports").download(storagePath);
  if (downloadError || !blob) return NextResponse.json({ error: "Upload not found. Please try again." }, { status: 400 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = sniffMime(bytes);
  if (bytes.byteLength > MAX_REPORT_BYTES || !mime) {
    await removeUpload();
    return NextResponse.json({ error: bytes.byteLength > MAX_REPORT_BYTES ? "The file is larger than 10 MB." : "Upload a PDF, JPG or PNG file." }, { status: 400 });
  }

  const { data: report, error: insertError } = await admin
    .from("credit_reports")
    .insert({
      id: reportId,
      user_id: user.id,
      storage_path: storagePath,
      mime_type: mime,
      file_sha256: sha256(bytes),
      status: "processing",
      delete_after: new Date(Date.now() + RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    })
    .select("id, user_id, storage_path, mime_type")
    .single();
  if (insertError || !report) return NextResponse.json({ error: "Could not save the report." }, { status: 500 });

  await writeAudit({ actorId: user.id, action: "credit_report.uploaded", entity: "credit_report", entityId: report.id, diff: { mime, bytes: bytes.byteLength } });

  try {
    await startAnalysis(report, password);
  } catch (err) {
    // Keep the file and let the user retry: HF Spaces may be waking up.
    await admin.from("credit_reports").update({ status: "uploaded", error: "ml_unavailable" }).eq("id", report.id);
    if (!(err instanceof MlUnavailableError)) console.error("start_analysis_failed", { reportId: report.id });
    return NextResponse.json({ id: report.id, status: "uploaded", error: "ml_unavailable" }, { status: 202 });
  }
  return NextResponse.json({ id: report.id, status: "processing" }, { status: 202 });
}

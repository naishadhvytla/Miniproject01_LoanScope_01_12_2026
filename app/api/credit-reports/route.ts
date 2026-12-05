import { after, NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth/session";
import { sql, sqlOne } from "@/lib/db";
import { currentConsents, REQUIRED_FOR_UPLOAD } from "@/lib/profile/consents";
import { analyseReport, MAX_REPORT_BYTES, RETENTION_DAYS, sha256, sniffMime } from "@/lib/reports/server";

export const maxDuration = 300;
const MAX_UPLOADS_PER_DAY = 5;

/**
 * Upload a credit report PDF (PRD §5). Steps: who is calling -> consents ->
 * daily limit -> file checks -> store -> answer at once with status
 * "processing". Reading and verifying runs in the background (a long report
 * read by the AI can take a minute or two, longer than proxies wait for one
 * request); the report page refreshes until it is done. The PDF password is
 * kept in memory only, for that background step.
 */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const consents = currentConsents(
    await sql<{ type: string; granted: boolean; granted_at: string | null; revoked_at: string | null; created_at: string }>(
      "select type, granted, granted_at, revoked_at, created_at from public.consents where user_id = $1",
      [user.id],
    ),
  );
  if (REQUIRED_FOR_UPLOAD.some((t) => !consents[t]?.granted)) {
    return NextResponse.json({ error: "Give the required consents before uploading." }, { status: 403 });
  }
  const recent = await sqlOne<{ n: number }>("select count(*)::int as n from public.credit_reports where user_id = $1 and created_at > now() - interval '1 day'", [user.id]);
  if ((recent?.n ?? 0) >= MAX_UPLOADS_PER_DAY) {
    return NextResponse.json({ error: "You have uploaded 5 reports today. Try again tomorrow." }, { status: 429 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const password = String(form?.get("password") ?? "").slice(0, 64) || null;
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose your credit report first." }, { status: 400 });
  if (file.size > MAX_REPORT_BYTES) return NextResponse.json({ error: "The file is larger than 10 MB." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!sniffMime(bytes)) {
    return NextResponse.json({ error: "Upload the PDF you downloaded from the bureau (photos and scans cannot be read)." }, { status: 400 });
  }

  const report = await sqlOne<{ id: string }>(
    `insert into public.credit_reports (user_id, mime_type, file_sha256, status, delete_after)
     values ($1, 'application/pdf', $2, 'processing', now() + make_interval(days => $3)) returning id`,
    [user.id, sha256(bytes), RETENTION_DAYS],
  );
  await sql("insert into public.report_files (report_id, bytes, size_bytes) values ($1, $2, $3)", [report!.id, Buffer.from(bytes), bytes.byteLength]);
  await writeAudit({ actorId: user.id, action: "credit_report.uploaded", entity: "credit_report", entityId: report!.id, diff: { bytes: bytes.byteLength } });

  const id = report!.id;
  after(async () => {
    try {
      await analyseReport(id, password);
    } catch (err) {
      console.error("report_analysis_failed", { reportId: id, err: err instanceof Error ? err.message : "unknown" });
      // Keep the file: an officer can read it and enter the details by hand.
      await sql(
        `update public.credit_reports set status = 'needs_review', error = 'analysis_failed',
           flags = jsonb_build_array(jsonb_build_object('code', 'analysis_failed', 'severity', 'warning',
             'message', 'We could not read this report automatically. A LoanScope officer will check it and enter the details.'))
         where id = $1 and status = 'processing'`,
        [id],
      );
    }
  });
  return NextResponse.json({ id, status: "processing", error: null }, { status: 202 });
}

import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { staffFromRequest, STALLED_MINUTES, UUID } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";
import { sql, sqlOne } from "@/lib/db";
import { analyseReport } from "@/lib/reports/server";

export const maxDuration = 300;

/**
 * Officer: read a stored report again (a report stuck while being read, or one
 * the reader could not handle). Runs in the background like an upload. The
 * optional PDF password is used in memory only.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await staffFromRequest();
  if (staff instanceof NextResponse) return staff;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = z.object({ password: z.string().max(64).optional() }).safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const report = await sqlOne<{ status: string; stalled: boolean; has_file: boolean }>(
    `select r.status, r.updated_at < now() - make_interval(mins => $2) as stalled,
            exists (select 1 from public.report_files f where f.report_id = r.id) as has_file
       from public.credit_reports r where r.id = $1`,
    [id, STALLED_MINUTES],
  );
  if (!report) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (!report.has_file) return NextResponse.json({ error: "The PDF is not stored, so it cannot be read again. Ask the customer to upload it again." }, { status: 409 });
  const allowed = report.status === "needs_review" || ((report.status === "processing" || report.status === "uploaded") && report.stalled);
  if (!allowed) return NextResponse.json({ error: report.status === "processing" ? "This report is still being read." : "This report has already been decided." }, { status: 409 });

  await sql("update public.credit_reports set status = 'processing', error = null where id = $1", [id]);
  await writeAudit({ actorId: staff.id, action: "credit_report.reread", entity: "credit_report", entityId: id });
  const password = parsed.data.password?.trim() || null;
  after(async () => {
    try {
      await analyseReport(id, password);
    } catch (err) {
      console.error("report_reread_failed", { reportId: id, err: err instanceof Error ? err.message : "unknown" });
      await sql(
        `update public.credit_reports set status = 'needs_review', error = 'analysis_failed',
           flags = jsonb_build_array(jsonb_build_object('code', 'analysis_failed', 'severity', 'warning',
             'message', 'We could not read this report automatically. A LoanScope officer will check it and enter the details.'))
         where id = $1 and status = 'processing'`,
        [id],
      );
    }
  });
  return NextResponse.json({ status: "processing" }, { status: 202 });
}

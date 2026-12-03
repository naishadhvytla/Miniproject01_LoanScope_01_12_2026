import { NextResponse, type NextRequest } from "next/server";
import { adminErrorResponse, reportReviewSchema, reviewReport, staffFromRequest, UUID } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";

/** Officer: accept (with optional corrections) or reject a report flagged for review. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await staffFromRequest();
  if (staff instanceof NextResponse) return staff;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    const input = reportReviewSchema.parse(await request.json().catch(() => ({})));
    const result = await reviewReport(staff.id, id, input);
    await writeAudit({
      actorId: staff.id, action: `credit_report.review_${input.action}`, entity: "credit_report", entityId: id,
      diff: { status: result.status, changed: "overrides" in result ? (result.overrides ?? []) : [] },
    });
    return NextResponse.json({ status: result.status });
  } catch (err) {
    return adminErrorResponse(err, "report_review");
  }
}

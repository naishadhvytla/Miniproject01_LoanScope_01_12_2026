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
    const raw = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    // The form sends the officer's figures as "manual.<field>"; nest them.
    const manual = Object.entries(raw).filter(([k]) => k.startsWith("manual."));
    if (manual.length) raw.manual = Object.fromEntries(manual.map(([k, v]) => [k.slice("manual.".length), v]));
    for (const [k] of manual) delete raw[k];
    const input = reportReviewSchema.parse(raw);
    const result = await reviewReport(staff.id, id, input);
    await writeAudit({
      actorId: staff.id, action: `credit_report.review_${input.action}`, entity: "credit_report", entityId: id,
      diff: { status: result.status, changed: "overrides" in result ? (result.overrides ?? []) : [], manual: input.action === "accept" && Boolean(input.manual) },
    });
    return NextResponse.json({ status: result.status });
  } catch (err) {
    return adminErrorResponse(err, "report_review");
  }
}

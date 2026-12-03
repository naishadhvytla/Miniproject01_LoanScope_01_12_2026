import { NextResponse, type NextRequest } from "next/server";
import { staffFromRequest, UUID } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";
import { sqlOne } from "@/lib/db";

/** Staff only: the stored report PDF, shown beside the extracted data. Every view is audited. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await staffFromRequest();
  if (staff instanceof NextResponse) return staff;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const file = await sqlOne<{ bytes: Buffer }>("select bytes from public.report_files where report_id = $1", [id]);
  if (!file) return NextResponse.json({ error: "The file is no longer stored." }, { status: 404 });
  await writeAudit({ actorId: staff.id, action: "credit_report.file_viewed", entity: "credit_report", entityId: id });
  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="report-${id.slice(0, 8)}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

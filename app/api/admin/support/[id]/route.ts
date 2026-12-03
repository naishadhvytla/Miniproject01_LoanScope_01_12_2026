import { NextResponse, type NextRequest } from "next/server";
import { adminErrorResponse, replyToTicket, staffFromRequest, ticketReplySchema, UUID } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";

/** Officer: reply to a support ticket; the customer is notified. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await staffFromRequest();
  if (staff instanceof NextResponse) return staff;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    const input = ticketReplySchema.parse(await request.json().catch(() => ({})));
    await replyToTicket(staff.id, id, input);
    await writeAudit({ actorId: staff.id, action: "support_ticket.replied", entity: "support_ticket", entityId: id, diff: { status: input.status } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return adminErrorResponse(err, "ticket_reply");
  }
}

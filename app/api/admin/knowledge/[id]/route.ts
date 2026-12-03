import { NextResponse, type NextRequest } from "next/server";
import { adminErrorResponse, deleteKnowledgeDocument, staffFromRequest, UUID } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    await deleteKnowledgeDocument(id);
    await writeAudit({ actorId: staff.id, action: "kb_document.deleted", entity: "kb_document", entityId: id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return adminErrorResponse(err, "kb_delete");
  }
}

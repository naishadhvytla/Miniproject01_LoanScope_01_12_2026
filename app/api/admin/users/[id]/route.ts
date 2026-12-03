import { NextResponse, type NextRequest } from "next/server";
import { adminErrorResponse, roleSchema, setRole, staffFromRequest, UUID } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";

/** Admin: change a user's role. Admins cannot change their own role. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    const { role } = roleSchema.parse(await request.json().catch(() => ({})));
    const change = await setRole(staff.id, id, role);
    await writeAudit({ actorId: staff.id, action: "profile.role_changed", entity: "profile", entityId: id, diff: change });
    return NextResponse.json(change);
  } catch (err) {
    return adminErrorResponse(err, "role_change");
  }
}

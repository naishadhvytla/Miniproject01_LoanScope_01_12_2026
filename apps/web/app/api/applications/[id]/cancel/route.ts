import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { ApplicationError, cancelApplication } from "@/lib/applications/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    await cancelApplication(auth.user.id, id);
    await writeAudit({ actorId: auth.user.id, action: "application.cancelled", entity: "loan_application", entityId: id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ApplicationError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Could not cancel." }, { status: 500 });
  }
}

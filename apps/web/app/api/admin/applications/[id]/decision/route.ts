import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { decisionSchema } from "@/lib/applications/schema";
import { ApplicationError, decideApplication, staffRole } from "@/lib/applications/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Loan officer decision: take into review, approve or reject (reason required). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await staffRole(auth.user.id))) return NextResponse.json({ error: "Only loan officers can decide applications." }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const parsed = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid decision." }, { status: 400 });
  try {
    const result = await decideApplication(auth.user.id, id, parsed.data.action, parsed.data.reason);
    await writeAudit({
      actorId: auth.user.id,
      action: `application.${parsed.data.action === "review" ? "review_started" : result.status}`,
      entity: "loan_application",
      entityId: id,
      diff: { reason_length: parsed.data.reason?.length ?? 0 },
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ApplicationError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Could not record the decision." }, { status: 500 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { staffRole } from "@/lib/applications/server";
import { getCurrentUser } from "@/lib/auth/session";
import { disburseLoan, RepaymentError } from "@/lib/repayments/server";

/** Officer: disburse an approved loan (simulated) and create its schedule. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await staffRole(user.id))) return NextResponse.json({ error: "Only loan officers can disburse loans." }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    const result = await disburseLoan(user.id, id);
    await writeAudit({ actorId: user.id, action: "application.disbursed", entity: "loan_application", entityId: id, diff: { first_emi: result.firstDue } });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof RepaymentError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("disburse_failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not disburse the loan." }, { status: 500 });
  }
}

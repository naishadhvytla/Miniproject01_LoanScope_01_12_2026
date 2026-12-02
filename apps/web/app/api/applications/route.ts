import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { applicationSchema } from "@/lib/applications/schema";
import { ApplicationError, saveApplication } from "@/lib/applications/server";
import { MlUnavailableError } from "@/lib/eligibility/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Save a draft or submit a loan application (PRD §8). */
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const parsed = applicationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please check the highlighted details.", issues: parsed.error.issues }, { status: 400 });

  try {
    const saved = await saveApplication(auth.user.id, parsed.data);
    await writeAudit({
      actorId: auth.user.id,
      action: parsed.data.action === "submit" ? "application.submitted" : "application.draft_saved",
      entity: "loan_application",
      entityId: saved.id,
      diff: { product: parsed.data.productSlug, amount: parsed.data.amount, tenure: parsed.data.tenureMonths },
    });
    return NextResponse.json(saved, { status: parsed.data.action === "submit" ? 201 : 200 });
  } catch (err) {
    if (err instanceof ApplicationError) return NextResponse.json({ error: err.message, details: err.details ?? null }, { status: err.status });
    if (err instanceof MlUnavailableError) {
      return NextResponse.json({ error: "The analysis service is waking up. Please try again in a few seconds.", retry: true }, { status: 503 });
    }
    if (err instanceof Error && err.message === "Eligibility is locked") {
      return NextResponse.json({ error: "Complete your profile and upload a valid credit report first." }, { status: 409 });
    }
    console.error("application_failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not save the application." }, { status: 500 });
  }
}

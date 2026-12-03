import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { loadApplicantContext, runAssessment } from "@/lib/eligibility/server";
import { getCurrentUser } from "@/lib/auth/session";

const body = z
  .object({
    productSlug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80).optional(),
    amount: z.number().positive().max(1_000_000_000).optional(),
    tenureMonths: z.number().int().min(1).max(480).optional(),
  })
  .refine((v) => v.productSlug || (v.amount === undefined && v.tenureMonths === undefined), {
    message: "Amount and tenure need a product",
  });

/**
 * Check eligibility (PRD §7). Without a product: every product, standard
 * amounts. With a product: that product at the chosen amount and tenure, with
 * "what would change the result" suggestions.
 */
export async function POST(request: NextRequest) {
  const auth = { user: await getCurrentUser() };
  const user = auth.user;
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const parsed = body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const { locks } = await loadApplicantContext(user.id);
  if (locks.length > 0) {
    return NextResponse.json({ error: "Eligibility is locked.", locks }, { status: 409 });
  }
  try {
    const results = await runAssessment(user.id, parsed.data);
    if (parsed.data.productSlug && results.length === 0) {
      return NextResponse.json({ error: "Unknown product." }, { status: 404 });
    }
    await writeAudit({
      actorId: user.id,
      action: "eligibility.assessed",
      entity: "eligibility_assessment",
      entityId: null,
      diff: { products: results.length, new: results.filter((r) => !r.reused).length, product: parsed.data.productSlug ?? null },
    });
    return NextResponse.json({ results });
  } catch (err) {
    console.error("eligibility_failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not check eligibility. Please try again." }, { status: 500 });
  }
}

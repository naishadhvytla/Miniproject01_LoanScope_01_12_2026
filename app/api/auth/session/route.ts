import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { safeNextPath } from "@/lib/auth/redirect";
import { createSession } from "@/lib/auth/session";
import { friendlyAuthError, userFromToken } from "@/lib/auth/voroa";

const body = z.object({ accessToken: z.string().min(20).max(4000), next: z.string().max(500).optional() });

/**
 * Turn the access token from a Voroa Auth email link (confirmation) into a
 * LoanScope session. The token is checked with Voroa Auth, never trusted as is.
 */
export async function POST(request: NextRequest) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const user = await userFromToken(parsed.data.accessToken);
    if (!user.email) return NextResponse.json({ error: "This account has no email." }, { status: 400 });
    await createSession({ id: user.id, email: user.email, fullName: String(user.user_metadata?.full_name ?? "") });
    await writeAudit({ actorId: user.id, action: "auth.email_confirmed", entity: "profile", entityId: user.id });
    return NextResponse.json({ redirect: safeNextPath(parsed.data.next, "/profile") });
  } catch (err) {
    return NextResponse.json({ error: friendlyAuthError(err) }, { status: 400 });
  }
}

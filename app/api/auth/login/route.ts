import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { safeNextPath } from "@/lib/auth/redirect";
import { loginSchema } from "@/lib/auth/schemas";
import { createSession } from "@/lib/auth/session";
import { friendlyAuthError, passwordLogin } from "@/lib/auth/voroa";
import { overLimit, rateLimited, recordHit } from "@/lib/rate-limit";

// Sign-in attempts per IP per minute (failed attempts per account are limited separately).
const IP_LIMIT = Math.max(1, Number(process.env.LOGIN_IP_LIMIT) || 30);

export async function POST(request: NextRequest) {
  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  // Per address: a generous cap on all attempts. Per account: 10 wrong passwords in 15 minutes.
  const failKey = `login-fail:${parsed.data.email.toLowerCase()}`;
  if (rateLimited(`login:${ip}`, IP_LIMIT, 60_000) || overLimit(failKey, 10, 15 * 60_000)) {
    return NextResponse.json({ error: "Too many attempts. Please wait a minute and try again." }, { status: 429 });
  }
  try {
    const { user } = await passwordLogin(parsed.data.email, parsed.data.password);
    await createSession({ id: user.id, email: user.email, fullName: String(user.user_metadata?.full_name ?? "") });
    await writeAudit({ actorId: user.id, action: "auth.signed_in", entity: "profile", entityId: user.id, diff: { method: "password" } });
    return NextResponse.json({ redirect: safeNextPath(parsed.data.next, "/dashboard") });
  } catch (err) {
    recordHit(failKey);
    return NextResponse.json({ error: friendlyAuthError(err) }, { status: 400 });
  }
}

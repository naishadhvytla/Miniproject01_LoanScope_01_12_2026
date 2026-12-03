import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { safeNextPath } from "@/lib/auth/redirect";
import { createSession } from "@/lib/auth/session";
import { exchangeCode } from "@/lib/auth/voroa";

/** Google login returns here with ?code=…; exchange it and start a session. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"), "/dashboard");
  const code = searchParams.get("code");
  const verifier = request.cookies.get("ls_pkce")?.value;
  const fail = () => NextResponse.redirect(new URL(`/login?error=link&next=${encodeURIComponent(next)}`, origin));
  if (!code || !verifier) return fail();
  try {
    const { user } = await exchangeCode(code, verifier);
    await createSession({ id: user.id, email: user.email, fullName: String(user.user_metadata?.full_name ?? "") });
    await writeAudit({ actorId: user.id, action: "auth.signed_in", entity: "profile", entityId: user.id, diff: { method: "google" } });
    const res = NextResponse.redirect(new URL(next, origin));
    res.cookies.delete({ name: "ls_pkce", path: "/auth" });
    return res;
  } catch {
    return fail();
  }
}

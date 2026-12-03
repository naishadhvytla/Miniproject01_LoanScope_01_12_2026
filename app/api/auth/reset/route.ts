import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { passwordSchema } from "@/lib/auth/schemas";
import { createSession, endAllSessions } from "@/lib/auth/session";
import { friendlyAuthError, updatePassword, userFromToken } from "@/lib/auth/voroa";

const body = z.object({ accessToken: z.string().min(20).max(4000), password: passwordSchema });

/** Set a new password from a reset link, sign out other devices, sign in here. */
export async function POST(request: NextRequest) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  try {
    await updatePassword(parsed.data.accessToken, parsed.data.password);
    const user = await userFromToken(parsed.data.accessToken);
    await endAllSessions(user.id).catch(() => {});
    await createSession({ id: user.id, email: user.email });
    await writeAudit({ actorId: user.id, action: "auth.password_reset", entity: "profile", entityId: user.id });
    return NextResponse.json({ redirect: "/dashboard" });
  } catch (err) {
    return NextResponse.json({ error: friendlyAuthError(err) }, { status: 400 });
  }
}

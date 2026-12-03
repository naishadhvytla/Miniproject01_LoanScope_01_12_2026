import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/lib/app-url";
import { signupSchema } from "@/lib/auth/schemas";
import { friendlyAuthError, signUp } from "@/lib/auth/voroa";
import { rateLimited } from "@/lib/rate-limit";

/** Create an account. Voroa Auth emails a confirmation link to /auth/confirmed. */
export async function POST(request: NextRequest) {
  const parsed = signupSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimited(`signup:${ip}`, 5, 60 * 60_000)) return NextResponse.json({ error: "Too many sign-ups from here. Try again later." }, { status: 429 });
  try {
    await signUp(parsed.data.email, parsed.data.password, appUrl("/auth/confirmed"), parsed.data.fullName);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: friendlyAuthError(err) }, { status: 400 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/lib/app-url";
import { forgotSchema } from "@/lib/auth/schemas";
import { sendPasswordReset } from "@/lib/auth/voroa";
import { rateLimited } from "@/lib/rate-limit";

/** Always answers "sent" so the form cannot be used to find out who has an account. */
export async function POST(request: NextRequest) {
  const parsed = forgotSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimited(`forgot:${ip}`, 5, 15 * 60_000)) return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
  await sendPasswordReset(parsed.data.email, appUrl("/auth/reset")).catch(() => {});
  return NextResponse.json({ ok: true });
}

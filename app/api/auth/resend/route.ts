import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/lib/app-url";
import { forgotSchema } from "@/lib/auth/schemas";
import { resendConfirmation } from "@/lib/auth/voroa";
import { rateLimited } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  const parsed = forgotSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (rateLimited(`resend:${parsed.data.email}`, 3, 15 * 60_000)) return NextResponse.json({ error: "Please wait before asking again." }, { status: 429 });
  await resendConfirmation(parsed.data.email, appUrl("/auth/confirmed")).catch(() => {});
  return NextResponse.json({ ok: true });
}

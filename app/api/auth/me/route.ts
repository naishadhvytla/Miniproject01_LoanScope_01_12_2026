import { NextResponse } from "next/server";
import { getMyProfile } from "@/lib/auth/session";

/** Lets static pages show the right header buttons. Never cached. */
export async function GET() {
  const profile = await getMyProfile().catch(() => null);
  return NextResponse.json(
    { signedIn: Boolean(profile), role: profile?.role ?? null, firstName: profile?.full_name?.split(" ")[0] ?? null },
    { headers: { "cache-control": "no-store" } },
  );
}

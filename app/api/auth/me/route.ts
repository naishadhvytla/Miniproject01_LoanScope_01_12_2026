import { NextResponse } from "next/server";
import { getMyProfile } from "@/lib/auth/session";
import { unreadCount } from "@/lib/notifications/server";

/** Lets static pages show the right header buttons. Never cached. */
export async function GET() {
  const profile = await getMyProfile().catch(() => null);
  const unread = profile ? await unreadCount(profile.id).catch(() => 0) : 0;
  return NextResponse.json(
    { signedIn: Boolean(profile), role: profile?.role ?? null, firstName: profile?.full_name?.split(" ")[0] ?? null, unread },
    { headers: { "cache-control": "no-store" } },
  );
}

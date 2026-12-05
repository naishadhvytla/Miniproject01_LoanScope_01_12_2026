import { NextResponse } from "next/server";
import { isBootstrapAdmin } from "@/lib/auth/admin-emails";
import { getMyProfile } from "@/lib/auth/session";
import { unreadCount } from "@/lib/notifications/server";

/** Lets static pages show the right header buttons. Never cached. */
export async function GET() {
  const profile = await getMyProfile().catch(() => null);
  const unread = profile ? await unreadCount(profile.id).catch(() => 0) : 0;
  // Officers and admins (and an ADMIN_EMAILS account, made admin when it opens /admin) see an Admin link.
  const staff = Boolean(profile && (profile.role === "admin" || profile.role === "loan_officer" || isBootstrapAdmin(profile.email)));
  return NextResponse.json(
    { signedIn: Boolean(profile), role: profile?.role ?? null, staff, firstName: profile?.full_name?.split(" ")[0] ?? null, unread },
    { headers: { "cache-control": "no-store" } },
  );
}

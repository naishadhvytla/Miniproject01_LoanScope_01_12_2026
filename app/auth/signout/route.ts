import { NextResponse, type NextRequest } from "next/server";
import { endAllSessions, endSession, getSession } from "@/lib/auth/session";

/**
 * POST /auth/signout              -> sign out this device
 * POST /auth/signout?scope=global -> sign out every device (PRD §3.6)
 * POST only, so a link or image tag cannot sign someone out.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (session && request.nextUrl.searchParams.get("scope") === "global") await endAllSessions(session.userId);
  else await endSession();
  return NextResponse.redirect(new URL("/", request.nextUrl.origin), { status: 303 });
}

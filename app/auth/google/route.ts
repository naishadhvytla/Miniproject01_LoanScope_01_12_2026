import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/lib/app-url";
import { safeNextPath } from "@/lib/auth/redirect";
import { googleAuthorizeUrl } from "@/lib/auth/voroa";

/** Start Google login through Voroa Auth (PKCE). */
export async function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get("next"), "/dashboard");
  const { url, verifier } = googleAuthorizeUrl(appUrl(`/auth/callback?next=${encodeURIComponent(next)}`));
  const res = NextResponse.redirect(url);
  res.cookies.set("ls_pkce", verifier, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/auth", maxAge: 600 });
  return res;
}

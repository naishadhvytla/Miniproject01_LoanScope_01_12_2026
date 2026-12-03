import { NextResponse, type NextRequest } from "next/server";
import { isProtectedPath } from "@/lib/auth/redirect";

/**
 * Cheap first check: protected pages without a session cookie go straight to
 * /login?next=…. The session itself is verified against the database by each
 * page (requireUser), since middleware cannot use the database driver.
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isProtectedPath(pathname) && !request.cookies.get("ls_session")) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/profile/:path*", "/dashboard/:path*", "/credit-report/:path*", "/eligibility/:path*", "/apply/:path*", "/my-loans/:path*", "/notifications/:path*", "/repayments/:path*", "/admin/:path*"],
};

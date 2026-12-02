import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

// Run only where a session matters, so static catalogue pages stay fast.
export const config = {
  matcher: [
    "/login",
    "/auth/:path*",
    "/profile/:path*",
    "/dashboard/:path*",
    "/credit-report/:path*",
    "/eligibility/:path*",
    "/apply/:path*",
    "/my-loans/:path*",
    "/repayments/:path*",
    "/admin/:path*",
    "/api/:path*",
  ],
};

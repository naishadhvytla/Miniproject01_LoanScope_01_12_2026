import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * POST /auth/signout            -> sign out this device
 * POST /auth/signout?scope=global -> sign out every device (PRD §3.6)
 * POST only, so a link or image tag cannot sign someone out.
 */
export async function POST(request: NextRequest) {
  const scope = request.nextUrl.searchParams.get("scope") === "global" ? "global" : "local";
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope });
  return NextResponse.redirect(new URL("/", request.nextUrl.origin), { status: 303 });
}

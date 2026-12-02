import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/auth/redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Email link types we accept here: confirming a new email address (phone
// users adding email) and one-time sign-in links issued by the server.
const EMAIL_LINK_TYPES: EmailOtpType[] = ["email_change", "magiclink", "email"];

/**
 * Finishes every redirect-based auth flow:
 *  - OAuth (Google sign-in or linking) returns ?code=… (PKCE)
 *  - Email confirmation links return ?token_hash=…&type=…
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"));
  const supabase = await createSupabaseServerClient();

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  let failed = false;
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    failed = Boolean(error);
  } else if (tokenHash && type && EMAIL_LINK_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    failed = Boolean(error);
  } else {
    failed = true;
  }

  // Providers report errors as ?error_description=… (e.g. user cancelled).
  if (failed || searchParams.get("error")) {
    const url = new URL("/login", origin);
    url.searchParams.set("error", "link");
    url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }
  return NextResponse.redirect(new URL(next, origin));
}

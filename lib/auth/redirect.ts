/**
 * Only allow same-site relative paths after sign-in, so a crafted
 * /login?next=https://evil.example cannot redirect users off LoanScope.
 */
export function safeNextPath(next: string | null | undefined, fallback = "/profile"): string {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  try {
    // Reject anything that resolves to another origin (e.g. "/\t//evil").
    const url = new URL(next, "http://loanscope.local");
    if (url.origin !== "http://loanscope.local") return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

/** Routes that need a signed-in user (PRD §3: redirect to /login?next=…). */
export const PROTECTED_PREFIXES = [
  "/profile",
  "/dashboard",
  "/credit-report",
  "/eligibility",
  "/apply",
  "/my-loans",
  "/notifications",
  "/repayments",
  "/admin",
] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

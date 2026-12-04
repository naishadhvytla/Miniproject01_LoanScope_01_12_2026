/**
 * ADMIN_EMAILS: comma-separated emails that become admin when they sign in
 * (after confirming their email). Lets the owner make the first admin from
 * the hosting dashboard, with no terminal. Remove it once admins exist.
 */
export function parseAdminEmails(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)),
  );
}

export function isBootstrapAdmin(email: string, value = process.env.ADMIN_EMAILS): boolean {
  return parseAdminEmails(value).has(email.trim().toLowerCase());
}

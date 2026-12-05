import "server-only";
import { notFound } from "next/navigation";
import { ensureBootstrapAdmin, getMyProfile, requireUser } from "./session";

/** Loan officers and admins only. Others get a 404 so the area is not advertised. */
export async function requireStaff(nextPath: string, { adminOnly = false } = {}) {
  await requireUser(nextPath);
  const fetched = await getMyProfile();
  const profile = fetched && (await ensureBootstrapAdmin(fetched)) ? { ...fetched, role: "admin" as const } : fetched;
  const ok = adminOnly ? profile?.role === "admin" : profile?.role === "loan_officer" || profile?.role === "admin";
  if (!profile || !ok) notFound();
  return profile;
}

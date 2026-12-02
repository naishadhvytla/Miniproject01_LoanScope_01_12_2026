import "server-only";
import { notFound } from "next/navigation";
import { getMyProfile, requireUser } from "./session";

/** Loan officers and admins only. Others get a 404 so the area is not advertised. */
export async function requireStaff(nextPath: string, { adminOnly = false } = {}) {
  await requireUser(nextPath);
  const profile = await getMyProfile();
  const ok = adminOnly ? profile?.role === "admin" : profile?.role === "loan_officer" || profile?.role === "admin";
  if (!profile || !ok) notFound();
  return profile;
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { serverEnv } from "@/lib/env.server";
import { CONSENT_VERSION, consentTypes } from "@/lib/profile/consents";
import { employmentSchema, financialsSchema, panSchema, personalSchema } from "@/lib/profile/schema";
import { hashPan, maskPan } from "@/lib/security/pan";
import { endAllSessions, getCurrentUser, revokeSession as revokeOwnSession } from "@/lib/auth/session";
import { pgCode, sql } from "@/lib/db";

/**
 * Server actions for /profile. Every action:
 *  1. re-checks who is signed in (never trusts the client),
 *  2. validates input with the same Zod schema the form uses,
 *  3. writes only the signed-in user's own row, with parameterised SQL,
 *  4. records an audit entry without personal values.
 */

export type ActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

async function signedInUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/profile");
  return { user };
}

/** Update whitelisted profile columns for one user. Column names come from our Zod schemas only. */
const EDITABLE = new Set([
  "full_name", "dob", "gender", "phone", "address_line1", "address_line2", "city", "state", "pincode",
  "employment_type", "employer_name", "profession", "years_in_current_job", "total_experience_years",
  "monthly_income", "other_income", "monthly_expenses", "existing_emis", "existing_emis_overridden",
  "dependants", "residence_type", "language",
]);
async function updateProfile(userId: string, data: Record<string, unknown>): Promise<boolean> {
  const keys = Object.keys(data).filter((k) => EDITABLE.has(k));
  if (keys.length === 0) return true;
  const sets = keys.map((k, i) => `"${k}" = $${i + 2}`).join(", ");
  try {
    await sql(`update public.profiles set ${sets} where id = $1`, [userId, ...keys.map((k) => data[k])]);
    return true;
  } catch (err) {
    console.error("profile_update_failed", pgCode(err));
    return false;
  }
}

function invalid(error: z.ZodError): ActionResult {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    fieldErrors[key] ??= issue.message;
  }
  return { ok: false, message: "Please fix the highlighted fields.", fieldErrors };
}

const saveFailed: ActionResult = { ok: false, message: "Could not save. Please try again." };

export async function savePersonal(input: unknown): Promise<ActionResult> {
  const { user } = await signedInUser();
  const parsed = personalSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  if (!(await updateProfile(user.id, parsed.data))) return saveFailed;
  await writeAudit({ actorId: user.id, action: "profile.personal.updated", entity: "profile", entityId: user.id, diff: { fields: Object.keys(parsed.data) } });
  revalidatePath("/profile");
  return { ok: true, message: "Personal details saved." };
}

export async function savePan(input: unknown): Promise<ActionResult> {
  const { user } = await signedInUser();
  const parsed = panSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const pan = parsed.data.pan;
  const panHash = hashPan(pan, serverEnv().PAN_HASH_PEPPER);

  // One PAN belongs to one person: refuse a PAN already on another account.
  const clash = await sql("select id from public.profiles where pan_hash = $1 and id <> $2 limit 1", [panHash, user.id]);
  if (clash.length > 0) {
    await writeAudit({ actorId: user.id, action: "profile.pan.duplicate_rejected", entity: "profile", entityId: user.id });
    return { ok: false, message: "This PAN is already linked to another LoanScope account.", fieldErrors: { pan: "Already in use on another account" } };
  }

  try {
    await sql("update public.profiles set pan_masked = $2, pan_hash = $3 where id = $1", [user.id, maskPan(pan), panHash]);
  } catch {
    return saveFailed;
  }
  await writeAudit({ actorId: user.id, action: "profile.pan.updated", entity: "profile", entityId: user.id });
  revalidatePath("/profile");
  return { ok: true, message: "PAN saved. Only a masked copy is kept." };
}

export async function saveEmployment(input: unknown): Promise<ActionResult> {
  const { user } = await signedInUser();
  const parsed = employmentSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  if (!(await updateProfile(user.id, parsed.data))) return saveFailed;
  await writeAudit({ actorId: user.id, action: "profile.employment.updated", entity: "profile", entityId: user.id, diff: { fields: Object.keys(parsed.data) } });
  revalidatePath("/profile");
  return { ok: true, message: "Employment details saved." };
}

export async function saveFinancials(input: unknown): Promise<ActionResult> {
  const { user } = await signedInUser();
  const parsed = financialsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  if (!(await updateProfile(user.id, parsed.data))) return saveFailed;
  await writeAudit({ actorId: user.id, action: "profile.financials.updated", entity: "profile", entityId: user.id, diff: { fields: Object.keys(parsed.data) } });
  revalidatePath("/profile");
  return { ok: true, message: "Financial details saved." };
}

const consentInput = z.object({ type: z.enum(consentTypes), grant: z.boolean() });

export async function setConsent(input: unknown): Promise<ActionResult> {
  const { user } = await signedInUser();
  const parsed = consentInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Unknown consent." };
  const { type, grant } = parsed.data;
  const now = new Date().toISOString();

  try {
    await sql(
      "insert into public.consents (user_id, type, granted, granted_at, revoked_at, version) values ($1, $2, $3, $4, $5, $6)",
      [user.id, type, grant, grant ? now : null, grant ? null : now, CONSENT_VERSION],
    );
  } catch {
    return saveFailed;
  }

  let deleted = 0;
  if (!grant && type === "report_storage") deleted = await deleteAllReports(user.id);

  await writeAudit({
    actorId: user.id,
    action: grant ? "consent.granted" : "consent.revoked",
    entity: "consent",
    entityId: user.id,
    diff: { type, version: CONSENT_VERSION, reports_deleted: deleted },
  });
  revalidatePath("/profile");
  return {
    ok: true,
    message: grant
      ? "Consent recorded."
      : type === "report_storage"
        ? `Consent withdrawn. ${deleted} stored ${deleted === 1 ? "report was" : "reports were"} deleted.`
        : "Consent withdrawn.",
  };
}

/** Remove every stored report (file and analysis rows cascade) for a user. */
async function deleteAllReports(userId: string): Promise<number> {
  const rows = await sql("delete from public.credit_reports where user_id = $1 returning id", [userId]);
  return rows.length;
}

export async function revokeSession(sessionId: string): Promise<ActionResult> {
  const { user } = await signedInUser();
  if (!z.uuid().safeParse(sessionId).success) return { ok: false, message: "Unknown session." };
  if (!(await revokeOwnSession(user.id, sessionId))) return { ok: false, message: "That session could not be signed out." };
  await writeAudit({ actorId: user.id, action: "session.revoked", entity: "session", entityId: sessionId });
  revalidatePath("/profile");
  return { ok: true, message: "That device has been signed out." };
}

export async function deleteAccount(confirmation: string): Promise<ActionResult> {
  const { user } = await signedInUser();
  if (confirmation.trim() !== "DELETE") {
    return { ok: false, message: "Type DELETE in capitals to confirm.", fieldErrors: { confirm: "Type DELETE to confirm" } };
  }
  // 1. Delete stored reports (files and analysis rows).
  await deleteAllReports(user.id);

  // 2. Anonymise the audit trail: keep the rows, drop the link to the person.
  await sql("update public.audit_logs set entity_id = null where entity_id = $1", [user.id]);
  await writeAudit({ actorId: null, action: "account.deleted", entity: "profile", entityId: null });

  // 3. Remove the profile: every personal row cascades from it, and
  //    audit_logs.actor_id is set to null by its foreign key.
  await endAllSessions(user.id);
  try {
    await sql("delete from public.profiles where id = $1", [user.id]);
  } catch {
    return { ok: false, message: "Your data could not be deleted. Please contact support." };
  }
  // 4. Remove the login from Voroa Auth (same database). If the database user
  //    may not touch the auth schema, the profile is still gone and an admin
  //    can remove the login from the Voroa dashboard.
  await sql("delete from auth.users where id = $1", [user.id]).catch((err) => console.error("auth_user_delete_failed", pgCode(err)));

  redirect("/?account=deleted");
}

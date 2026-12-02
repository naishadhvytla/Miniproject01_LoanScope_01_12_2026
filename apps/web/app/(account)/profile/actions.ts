"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { serverEnv } from "@/lib/env.server";
import { CONSENT_VERSION, consentTypes } from "@/lib/profile/consents";
import { employmentSchema, financialsSchema, panSchema, personalSchema } from "@/lib/profile/schema";
import { hashPan, maskPan } from "@/lib/security/pan";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Server actions for /profile. Every action:
 *  1. re-checks who is signed in (never trusts the client),
 *  2. validates input with the same Zod schema the form uses,
 *  3. writes with the user's own session where RLS allows it, or with the
 *     service role only for fields customers may not write directly (PAN),
 *  4. records an audit entry without personal values.
 */

export type ActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

async function signedInUser() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect("/login?next=/profile");
  return { supabase, user: data.user };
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
  const { supabase, user } = await signedInUser();
  const parsed = personalSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const { error } = await supabase.from("profiles").update(parsed.data).eq("id", user.id);
  if (error) return saveFailed;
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
  const admin = createSupabaseAdminClient();

  // One PAN belongs to one person: refuse a PAN already on another account.
  const { data: clash } = await admin.from("profiles").select("id").eq("pan_hash", panHash).neq("id", user.id).limit(1);
  if (clash && clash.length > 0) {
    await writeAudit({ actorId: user.id, action: "profile.pan.duplicate_rejected", entity: "profile", entityId: user.id });
    return { ok: false, message: "This PAN is already linked to another LoanScope account.", fieldErrors: { pan: "Already in use on another account" } };
  }

  // Customers cannot write PAN columns (column grants), so the server does it.
  const { error } = await admin.from("profiles").update({ pan_masked: maskPan(pan), pan_hash: panHash }).eq("id", user.id);
  if (error) return saveFailed;
  await writeAudit({ actorId: user.id, action: "profile.pan.updated", entity: "profile", entityId: user.id });
  revalidatePath("/profile");
  return { ok: true, message: "PAN saved. Only a masked copy is kept." };
}

export async function saveEmployment(input: unknown): Promise<ActionResult> {
  const { supabase, user } = await signedInUser();
  const parsed = employmentSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const { error } = await supabase.from("profiles").update(parsed.data).eq("id", user.id);
  if (error) return saveFailed;
  await writeAudit({ actorId: user.id, action: "profile.employment.updated", entity: "profile", entityId: user.id, diff: { fields: Object.keys(parsed.data) } });
  revalidatePath("/profile");
  return { ok: true, message: "Employment details saved." };
}

export async function saveFinancials(input: unknown): Promise<ActionResult> {
  const { supabase, user } = await signedInUser();
  const parsed = financialsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const { error } = await supabase.from("profiles").update(parsed.data).eq("id", user.id);
  if (error) return saveFailed;
  await writeAudit({ actorId: user.id, action: "profile.financials.updated", entity: "profile", entityId: user.id, diff: { fields: Object.keys(parsed.data) } });
  revalidatePath("/profile");
  return { ok: true, message: "Financial details saved." };
}

const consentInput = z.object({ type: z.enum(consentTypes), grant: z.boolean() });

export async function setConsent(input: unknown): Promise<ActionResult> {
  const { supabase, user } = await signedInUser();
  const parsed = consentInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Unknown consent." };
  const { type, grant } = parsed.data;
  const now = new Date().toISOString();

  const { error } = await supabase.from("consents").insert({
    user_id: user.id,
    type,
    granted: grant,
    granted_at: grant ? now : null,
    revoked_at: grant ? null : now,
    version: CONSENT_VERSION,
  });
  if (error) return saveFailed;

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

/** Remove every stored report file and its analysis rows for a user. */
async function deleteAllReports(userId: string): Promise<number> {
  const admin = createSupabaseAdminClient();
  const { data: reports } = await admin.from("credit_reports").select("id, storage_path").eq("user_id", userId);
  if (!reports || reports.length === 0) return 0;
  const paths = reports.map((r) => r.storage_path);
  const { error: storageError } = await admin.storage.from("credit-reports").remove(paths);
  if (storageError) console.error("report_file_delete_failed", { userId, count: paths.length });
  await admin.from("credit_reports").delete().eq("user_id", userId);
  return reports.length;
}

export async function revokeSession(sessionId: string): Promise<ActionResult> {
  const { supabase, user } = await signedInUser();
  if (!z.uuid().safeParse(sessionId).success) return { ok: false, message: "Unknown session." };
  const { data, error } = await supabase.rpc("revoke_my_session", { target_session: sessionId });
  if (error || !data) return { ok: false, message: "That session could not be signed out." };
  await writeAudit({ actorId: user.id, action: "session.revoked", entity: "session", entityId: sessionId });
  revalidatePath("/profile");
  return { ok: true, message: "That device has been signed out." };
}

export async function deleteAccount(confirmation: string): Promise<ActionResult> {
  const { supabase, user } = await signedInUser();
  if (confirmation.trim() !== "DELETE") {
    return { ok: false, message: "Type DELETE in capitals to confirm.", fieldErrors: { confirm: "Type DELETE to confirm" } };
  }
  const admin = createSupabaseAdminClient();

  // 1. Delete stored files (reports and other documents).
  await deleteAllReports(user.id);
  const { data: docs } = await admin.storage.from("documents").list(user.id, { limit: 1000 });
  if (docs && docs.length > 0) {
    await admin.storage.from("documents").remove(docs.map((d) => `${user.id}/${d.name}`));
  }

  // 2. Anonymise the audit trail: keep the rows, drop the link to the person.
  await admin.from("audit_logs").update({ entity_id: null }).eq("entity_id", user.id);
  await writeAudit({ actorId: null, action: "account.deleted", entity: "profile", entityId: null });

  // 3. Delete the auth user. Profiles and all personal rows cascade from it;
  //    audit_logs.actor_id is set to null by its foreign key.
  await supabase.auth.signOut({ scope: "global" });
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) return { ok: false, message: "Your data could not be deleted. Please contact support." };

  redirect("/?account=deleted");
}

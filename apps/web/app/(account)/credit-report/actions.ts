"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { CONSENT_VERSION, REQUIRED_FOR_UPLOAD } from "@/lib/profile/consents";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function signedIn() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login?next=/credit-report/upload");
  return { supabase, user: data.user };
}

/** Record the three consents needed before a report can be uploaded (DPDP). */
export async function grantUploadConsents(): Promise<{ ok: boolean }> {
  const { supabase, user } = await signedIn();
  const now = new Date().toISOString();
  const { error } = await supabase.from("consents").insert(
    REQUIRED_FOR_UPLOAD.map((type) => ({ user_id: user.id, type, granted: true, granted_at: now, version: CONSENT_VERSION })),
  );
  if (error) return { ok: false };
  await writeAudit({ actorId: user.id, action: "consent.granted", entity: "consent", entityId: user.id, diff: { types: REQUIRED_FOR_UPLOAD, version: CONSENT_VERSION } });
  revalidatePath("/credit-report/upload");
  return { ok: true };
}

/** Delete one report: the stored file and every row derived from it. */
export async function deleteReport(reportId: string): Promise<{ ok: boolean }> {
  const { supabase, user } = await signedIn();
  if (!z.uuid().safeParse(reportId).success) return { ok: false };
  // RLS: only the owner can see the row, so this lookup is the ownership check.
  const { data: report } = await supabase.from("credit_reports").select("id, storage_path").eq("id", reportId).maybeSingle();
  if (!report) return { ok: false };
  const admin = createSupabaseAdminClient();
  await admin.storage.from("credit-reports").remove([report.storage_path]);
  await admin.from("credit_reports").delete().eq("id", report.id);
  await writeAudit({ actorId: user.id, action: "credit_report.deleted", entity: "credit_report", entityId: report.id });
  revalidatePath("/profile");
  redirect("/credit-report/upload?deleted=1");
}

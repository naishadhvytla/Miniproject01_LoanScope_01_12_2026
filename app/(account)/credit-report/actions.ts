"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { CONSENT_VERSION, REQUIRED_FOR_UPLOAD } from "@/lib/profile/consents";
import { getCurrentUser } from "@/lib/auth/session";
import { sql, sqlOne } from "@/lib/db";

async function signedIn() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/credit-report/upload");
  return { user };
}

/** Record the three consents needed before a report can be uploaded (DPDP). */
export async function grantUploadConsents(): Promise<{ ok: boolean }> {
  const { user } = await signedIn();
  try {
    for (const type of REQUIRED_FOR_UPLOAD) {
      await sql("insert into public.consents (user_id, type, granted, granted_at, version) values ($1, $2, true, now(), $3)", [user.id, type, CONSENT_VERSION]);
    }
  } catch {
    return { ok: false };
  }
  await writeAudit({ actorId: user.id, action: "consent.granted", entity: "consent", entityId: user.id, diff: { types: REQUIRED_FOR_UPLOAD, version: CONSENT_VERSION } });
  revalidatePath("/credit-report/upload");
  return { ok: true };
}

/** Remove one report: the stored file and every row derived from it (they cascade). */
export async function deleteReport(reportId: string): Promise<{ ok: boolean }> {
  const { user } = await signedIn();
  if (!z.uuid().safeParse(reportId).success) return { ok: false };
  // Ownership check: only the owner's own report matches.
  const report = await sqlOne<{ id: string }>("select id from public.credit_reports where id = $1 and user_id = $2", [reportId, user.id]);
  if (!report) return { ok: false };
  await sql("delete from public.credit_reports where id = $1", [report.id]);
  await writeAudit({ actorId: user.id, action: "credit_report.deleted", entity: "credit_report", entityId: report.id });
  revalidatePath("/profile");
  redirect("/credit-report/upload?deleted=1");
}

import "server-only";
import { headers } from "next/headers";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Append a row to audit_logs (PRD §18). Never put raw PII (full PAN, phone,
 * email, report contents) in `diff`: record which fields changed, not values.
 * Audit failures are logged but never break the user's action.
 */
export async function writeAudit(entry: {
  actorId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  diff?: Record<string, Json>;
}) {
  try {
    const h = await headers();
    const ip = (h.get("x-nf-client-connection-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "").trim() || null;
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from("audit_logs").insert({
      actor_id: entry.actorId,
      action: entry.action,
      entity: entry.entity,
      entity_id: entry.entityId ?? null,
      diff: entry.diff ?? {},
      ip,
      user_agent: h.get("user-agent")?.slice(0, 300) ?? null,
    });
    if (error) console.error("audit_log_failed", { action: entry.action, code: error.code });
  } catch (err) {
    console.error("audit_log_failed", { action: entry.action, err: err instanceof Error ? err.message : "unknown" });
  }
}

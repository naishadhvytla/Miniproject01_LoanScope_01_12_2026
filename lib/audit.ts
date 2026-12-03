import "server-only";
import { headers } from "next/headers";
import { sql } from "@/lib/db";
import type { Json } from "@/lib/db/types";

/**
 * Append a row to audit_logs (PRD §18). Never put raw PII (full PAN, phone,
 * email, report contents) in `diff`: record which fields changed, not values.
 * Audit failures are logged but never break the user's action.
 */
export async function writeAudit(entry: { actorId: string | null; action: string; entity: string; entityId?: string | null; diff?: Record<string, Json> }) {
  try {
    const h = await headers();
    const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim() || null;
    await sql(
      "insert into public.audit_logs (actor_id, action, entity, entity_id, diff, ip, user_agent) values ($1, $2, $3, $4, $5, $6::inet, $7)",
      [entry.actorId, entry.action, entry.entity, entry.entityId ?? null, JSON.stringify(entry.diff ?? {}), ip, h.get("user-agent")?.slice(0, 300) ?? null],
    );
  } catch (err) {
    console.error("audit_log_failed", { action: entry.action, err: err instanceof Error ? err.message : "unknown" });
  }
}

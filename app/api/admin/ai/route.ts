import { NextResponse, type NextRequest } from "next/server";
import { adminErrorResponse, staffFromRequest } from "@/lib/admin/server";
import { getAiSettings, saveAiSettings } from "@/lib/ai/settings";
import { aiSettingsSchema } from "@/lib/ai/settings-schema";
import { writeAudit } from "@/lib/audit";

/** Admin: the AI model settings (default, per feature, backups, assistant picker). */
export async function GET() {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  return NextResponse.json(await getAiSettings(), { headers: { "cache-control": "no-store" } });
}

export async function PATCH(request: NextRequest) {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  try {
    const next = aiSettingsSchema.parse(await request.json().catch(() => ({})));
    const before = await getAiSettings();
    await saveAiSettings(next, staff.id);
    await writeAudit({ actorId: staff.id, action: "settings.ai_updated", entity: "app_settings", entityId: "ai", diff: { before, after: next } });
    return NextResponse.json(next);
  } catch (err) {
    return adminErrorResponse(err, "ai_settings");
  }
}

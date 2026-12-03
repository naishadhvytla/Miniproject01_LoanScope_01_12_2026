import { NextResponse } from "next/server";
import { staffFromRequest } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";
import { runDailyJob } from "@/lib/repayments/server";

export const maxDuration = 300;

/** Admin: run the daily repayment job now (statuses, reminders, early warnings, clean-up). */
export async function POST() {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  try {
    const result = await runDailyJob("admin");
    await writeAudit({ actorId: staff.id, action: "job.daily_run", entity: "job_run", diff: { trigger: "admin" } });
    return NextResponse.json(result);
  } catch (err) {
    console.error("daily_job_failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The job failed. See the server logs." }, { status: 500 });
  }
}

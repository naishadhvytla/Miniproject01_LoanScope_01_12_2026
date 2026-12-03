import { NextResponse, type NextRequest } from "next/server";
import { sqlOne } from "@/lib/db";
import { MODEL_VERSION } from "@/lib/ml/model";

export const dynamic = "force-dynamic";

/**
 * Health check for Voroa (Settings → Health Checks → /api/health).
 * Plain GET = liveness: the app is up (a paused free database must not block
 * a deploy). `?deep=1` = readiness: also checks the database (503 if down).
 */
export async function GET(request: NextRequest) {
  const deep = request.nextUrl.searchParams.get("deep") === "1";
  let db: "ok" | "unavailable" | "skipped" = "skipped";
  if (deep) {
    try {
      await sqlOne("select 1");
      db = "ok";
    } catch {
      db = "unavailable";
    }
  }
  const body = { status: db === "unavailable" ? "degraded" : "ok", db, model: MODEL_VERSION, time: new Date().toISOString() };
  return NextResponse.json(body, { status: db === "unavailable" ? 503 : 200, headers: { "cache-control": "no-store" } });
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { startAnalysis } from "@/lib/reports/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Retry analysis for a report that is waiting because the ML service was asleep. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  // RLS: the user can only see their own report.
  const { data: report } = await supabase.from("credit_reports").select("id, user_id, storage_path, mime_type, status").eq("id", id).maybeSingle();
  if (!report) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (report.status !== "uploaded") return NextResponse.json({ error: "This report is not waiting to be analysed." }, { status: 409 });

  const password = z.object({ password: z.string().max(64).optional() }).safeParse(await request.json().catch(() => ({}))).data?.password;
  const admin = createSupabaseAdminClient();
  try {
    await startAnalysis(report, password);
  } catch {
    return NextResponse.json({ error: "The analysis service is still starting. Try again in a minute." }, { status: 503 });
  }
  await admin.from("credit_reports").update({ status: "processing", error: null }).eq("id", id);
  return NextResponse.json({ id, status: "processing" }, { status: 202 });
}

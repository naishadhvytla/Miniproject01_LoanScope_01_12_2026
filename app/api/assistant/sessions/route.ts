import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";

/** My saved conversations. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ sessions: [] });
  const sessions = await sql<{ id: string; title: string; updated_at: string }>(
    "select id, title, updated_at from public.chat_sessions where user_id = $1 order by updated_at desc limit 30",
    [user.id],
  );
  return NextResponse.json({ sessions }, { headers: { "cache-control": "no-store" } });
}

/** Delete all of my conversation history. */
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const rows = await sql("delete from public.chat_sessions where user_id = $1 returning id", [user.id]);
  return NextResponse.json({ deleted: rows.length });
}

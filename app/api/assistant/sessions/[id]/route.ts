import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";

type Params = { params: Promise<{ id: string }> };

/** One of my conversations. */
export async function GET(_r: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || !/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const messages = await sql<{ role: string; content: string; sources: unknown }>(
    `select m.role, m.content, m.sources from public.chat_messages m join public.chat_sessions s on s.id = m.session_id
      where s.id = $1 and s.user_id = $2 and m.role in ('user', 'assistant') order by m.created_at`,
    [id, user.id],
  );
  if (messages.length === 0) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ messages }, { headers: { "cache-control": "no-store" } });
}

export async function DELETE(_r: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || !/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  await sql("delete from public.chat_sessions where id = $1 and user_id = $2", [id, user.id]);
  return NextResponse.json({ ok: true });
}

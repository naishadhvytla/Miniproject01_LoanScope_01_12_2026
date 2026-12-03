import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";

const schema = z.object({ id: z.uuid().optional(), all: z.literal(true).optional() });

/** Mark one or all of my notifications as read. */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.id && !parsed.data.all)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (parsed.data.all) await sql("update public.notifications set read = true where user_id = $1 and not read", [user.id]);
  else await sql("update public.notifications set read = true where id = $1 and user_id = $2", [parsed.data.id, user.id]);
  return NextResponse.json({ ok: true });
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupportTicket } from "@/lib/ai/tools";
import { getCurrentUser } from "@/lib/auth/session";
import { sqlOne } from "@/lib/db";
import { rateLimited } from "@/lib/rate-limit";

const schema = z.object({
  subject: z.string().trim().min(3).max(200),
  body: z.string().trim().min(5).max(2000),
  conversation: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(20).default([]),
});

/** "Talk to a loan officer": create a support ticket. */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to talk to a loan officer." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  if (rateLimited(`support:${user.id}`, 5, 60 * 60_000)) return NextResponse.json({ error: "Too many requests. Please try later." }, { status: 429 });
  const open = await sqlOne<{ n: number }>("select count(*)::int as n from public.support_tickets where user_id = $1 and status in ('open', 'in_progress')", [user.id]);
  if ((open?.n ?? 0) >= 3) return NextResponse.json({ error: "You already have 3 open requests. An officer will reply to those first." }, { status: 409 });
  return NextResponse.json(await createSupportTicket(user.id, parsed.data.subject, parsed.data.body, parsed.data.conversation));
}

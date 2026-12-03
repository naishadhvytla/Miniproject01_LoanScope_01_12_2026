import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { pushConfigured } from "@/lib/notifications/push";
import { rateLimited } from "@/lib/rate-limit";

const b64url = z.string().min(16).max(200).regex(/^[A-Za-z0-9_-]+=*$/);
const subscribeSchema = z.object({
  endpoint: z.url().max(1000).refine((u) => u.startsWith("https://"), "Push endpoints must use https."),
  keys: z.object({ p256dh: b64url, auth: b64url }),
});
const unsubscribeSchema = z.object({ endpoint: z.string().max(1000) });

/** Opt this device in to push notifications. */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!pushConfigured()) return NextResponse.json({ error: "Push notifications are not set up on this site." }, { status: 503 });
  if (rateLimited(`push:${user.id}`, 10, 60_000)) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const parsed = subscribeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid subscription." }, { status: 400 });
  const { endpoint, keys } = parsed.data;
  const [count] = await sql<{ n: number }>("select count(*)::int as n from public.push_subscriptions where user_id = $1", [user.id]);
  if ((count?.n ?? 0) >= 10) await sql("delete from public.push_subscriptions where id = (select id from public.push_subscriptions where user_id = $1 order by created_at limit 1)", [user.id]);
  await sql(
    `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) values ($1, $2, $3, $4, $5)
     on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
    [user.id, endpoint, keys.p256dh, keys.auth, request.headers.get("user-agent")?.slice(0, 300) ?? null],
  );
  await writeAudit({ actorId: user.id, action: "push.subscribed", entity: "push_subscription" });
  return NextResponse.json({ ok: true });
}

/** Opt this device out. */
export async function DELETE(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = unsubscribeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  await sql("delete from public.push_subscriptions where user_id = $1 and endpoint = $2", [user.id, parsed.data.endpoint]);
  await writeAudit({ actorId: user.id, action: "push.unsubscribed", entity: "push_subscription" });
  return NextResponse.json({ ok: true });
}

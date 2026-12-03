import "server-only";
import webpush from "web-push";
import { sql } from "@/lib/db";
import { serverEnv } from "@/lib/env.server";
import { publicEnv } from "@/lib/env";

export function pushConfigured(): boolean {
  const env = serverEnv();
  return Boolean(publicEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

/** What the phone shows. Kept short; the full text is in the app. */
export function pushPayload(n: { title: string; body: string; link?: string | null }) {
  const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
  return JSON.stringify({ title: cut(n.title, 80), body: cut(n.body, 160), link: n.link?.startsWith("/") ? n.link : "/notifications" });
}

/** Send a push to every device the user opted in on. Dead subscriptions are removed. */
export async function sendPush(userId: string, n: { title: string; body: string; link?: string | null }) {
  if (!pushConfigured()) return 0;
  const env = serverEnv();
  const subs = await sql<{ id: string; endpoint: string; p256dh: string; auth: string }>(
    "select id, endpoint, p256dh, auth from public.push_subscriptions where user_id = $1",
    [userId],
  );
  if (subs.length === 0) return 0;
  const payload = pushPayload(n);
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: 24 * 60 * 60,
          vapidDetails: { subject: env.VAPID_SUBJECT ?? "mailto:no-reply@loanscope.app", publicKey: publicEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY! },
        });
        sent++;
        await sql("update public.push_subscriptions set last_used_at = now() where id = $1", [s.id]);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await sql("delete from public.push_subscriptions where id = $1", [s.id]);
        else console.error("push_failed", { status: status ?? null });
      }
    }),
  );
  return sent;
}

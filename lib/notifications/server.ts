import "server-only";
import { sql, sqlOne, type Tx } from "@/lib/db";
import { serverEnv } from "@/lib/env.server";
import { appUrl } from "@/lib/app-url";
import { sendPush } from "./push";

export type NewNotification = {
  type: string;
  title: string;
  body: string;
  link?: string | null;
  /** Same key for the same user = sent once only (reminders run daily). */
  dedupeKey?: string | null;
  /** Also email it (only when Resend is configured). */
  email?: boolean;
};

/**
 * In-app notification, plus an email for key events when RESEND_API_KEY is
 * set (PRD §8.6), and a web push to devices that opted in. SMS was dropped with
 * phone sign-in. Inside a transaction (`tx`), only the in-app row is written:
 * call notify after commit when email or push should go out.
 */
export async function notify(userId: string, n: NewNotification, tx?: Tx): Promise<boolean> {
  const run = tx ? tx.query : sql;
  const rows = await run<{ id: string }>(
    `insert into public.notifications (user_id, type, title, body, link, dedupe_key, channels)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing
     returning id`,
    [userId, n.type, n.title, n.body, n.link ?? null, n.dedupeKey ?? null, JSON.stringify({ in_app: true, email: Boolean(n.email && emailConfigured()) })],
  );
  const created = rows.length > 0;
  if (created && !tx) {
    if (n.email) await sendEmail(userId, n);
    await sendPush(userId, n).catch((err) => console.error("push_failed", err instanceof Error ? err.message : err));
  }
  return created;
}

export function emailConfigured(): boolean {
  const env = serverEnv();
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

/** Send a notification email through Resend. Failures are logged, never thrown. */
export async function sendEmail(userId: string, n: NewNotification) {
  const env = serverEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return;
  const profile = await sqlOne<{ email: string; full_name: string | null }>("select email, full_name from public.profiles where id = $1", [userId]);
  if (!profile?.email) return;
  const link = n.link ? new URL(n.link, appUrl()).toString() : appUrl();
  const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: profile.email,
        subject: n.title,
        text: `${n.body}\n\n${link}\n\nLoanScope is not a lender. Manage notifications in your account.`,
        html: `<p>${escape(n.body)}</p><p><a href="${escape(link)}">Open LoanScope</a></p><p style="color:#667085;font-size:12px">LoanScope is not a lender.</p>`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) console.error("email_failed", { status: res.status, type: n.type });
  } catch (err) {
    console.error("email_failed", { type: n.type, err: err instanceof Error ? err.name : "error" });
  }
}

export async function unreadCount(userId: string): Promise<number> {
  const row = await sqlOne<{ n: number }>("select count(*)::int as n from public.notifications where user_id = $1 and not read", [userId]);
  return row?.n ?? 0;
}

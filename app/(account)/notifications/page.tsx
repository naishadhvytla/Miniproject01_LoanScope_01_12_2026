import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { MarkAllRead } from "@/components/notifications/mark-read";
import { PushToggle } from "@/components/notifications/push-toggle";
import { publicEnv } from "@/lib/env";
import { pushConfigured } from "@/lib/notifications/push";
import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications", robots: { index: false } };

export default async function NotificationsPage() {
  const user = await requireUser("/notifications");
  const items = await sql<{ id: string; type: string; title: string; body: string; link: string | null; read: boolean; created_at: string }>(
    "select id, type, title, body, link, read, created_at from public.notifications where user_id = $1 order by created_at desc limit 100",
    [user.id],
  );
  const unread = items.filter((n) => !n.read).length;

  return (
    <Container className="py-10 md:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">Notifications</h1>
          <p className="mt-2 text-muted-foreground">{unread ? `${unread} unread` : "You're all caught up."}</p>
        </div>
        {unread > 0 && <MarkAllRead />}
      </div>
      {pushConfigured() && (
        <div className="mt-6 max-w-3xl">
          <PushToggle publicKey={publicEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY!} />
        </div>
      )}
      {items.length === 0 ? (
        <p className="mt-8 text-muted-foreground">No notifications yet. We&apos;ll let you know about your reports, applications and EMIs here.</p>
      ) : (
        <ul className="mt-8 grid max-w-3xl gap-3">
          {items.map((n) => (
            <li key={n.id} className={cn("rounded-xl border bg-surface p-5", n.read ? "border-line" : "border-accent/60")}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">
                  {!n.read && <span className="sr-only">Unread: </span>}
                  {n.title}
                </p>
                <time className="text-sm text-muted-foreground" dateTime={n.created_at}>
                  {new Date(n.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                </time>
              </div>
              <p className="mt-1 whitespace-pre-line text-sm">{n.body}</p>
              {n.link && (
                <Link href={n.link} className="mt-2 inline-block text-sm font-medium text-accent underline">
                  Open
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Container>
  );
}

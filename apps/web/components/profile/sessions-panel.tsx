"use client";

import { useState, useTransition } from "react";
import { revokeSession } from "@/app/(account)/profile/actions";
import { Button } from "@/components/ui/button";
import { describeUserAgent, maskIp } from "@/lib/auth/user-agent";

export type SessionView = { id: string; created_at: string; last_active_at: string; user_agent: string | null; ip: string | null };

const when = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Active sessions with per-device sign out, plus "sign out everywhere". */
export function SessionsPanel({ sessions, currentId }: { sessions: SessionView[]; currentId: string | null }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div>
      <ul className="divide-y divide-line">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0">
            <div>
              <p className="font-medium">
                {describeUserAgent(s.user_agent)}
                {s.id === currentId && (
                  <span className="ml-2 rounded-full bg-teal-soft px-2 py-0.5 text-xs font-medium text-accent">This device</span>
                )}
              </p>
              <p className="text-sm text-muted-foreground">
                Last active {when.format(new Date(s.last_active_at))}
                {s.ip && `, from ${maskIp(s.ip)}`}
              </p>
            </div>
            {s.id !== currentId && (
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const r = await revokeSession(s.id);
                    setMessage(r.message);
                  })
                }
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="mt-2 text-sm text-muted-foreground">
        {message}
      </p>
      <form action="/auth/signout?scope=global" method="post" className="mt-4 border-t border-line pt-5">
        <Button type="submit" variant="secondary">
          Sign out of all devices
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">
          Other devices lose access within an hour, when their current sign-in token expires.
        </p>
      </form>
    </div>
  );
}

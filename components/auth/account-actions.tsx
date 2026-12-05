"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Header buttons that depend on whether someone is signed in. Pages are
 * static, so the session is read in the browser; until it is known the
 * buttons are reserved but hidden to avoid a flash of the wrong state.
 */
export function AccountActions({ layout = "inline" }: { layout?: "inline" | "stacked" }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [unread, setUnread] = useState(0);
  const [staff, setStaff] = useState(false);
  // The header lives in the root layout, which survives client-side
  // navigation (e.g. after signing in), so re-check on every page change.
  const pathname = usePathname();

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { signedIn?: boolean; unread?: number; staff?: boolean }) => {
        if (!alive) return;
        setSignedIn(Boolean(d.signedIn));
        setStaff(Boolean(d.staff));
        setUnread(d.unread ?? 0);
      })
      .catch(() => alive && setSignedIn(false));
    return () => {
      alive = false;
    };
  }, [pathname]);

  const size = layout === "stacked" ? "lg" : "sm";
  const wrapper = cn(
    layout === "stacked" ? "grid gap-2" : "flex items-center gap-2",
    signedIn === null && "invisible",
  );

  if (signedIn) {
    return (
      <div className={wrapper}>
        <Link
          href="/notifications"
          className={cn(buttonVariants({ variant: "ghost", size }), "relative")}
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <Bell className="size-4" aria-hidden="true" />
          {layout === "stacked" && <span>Notifications</span>}
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-[0.7rem] font-semibold leading-5 text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Link>
        <form action="/auth/signout" method="post" className={layout === "stacked" ? "contents" : undefined}>
          <button type="submit" className={buttonVariants({ variant: "ghost", size })}>
            Sign out
          </button>
        </form>
        <Link href="/profile" className={buttonVariants({ variant: layout === "stacked" ? "secondary" : "ghost", size })}>
          My account
        </Link>
        {staff && (
          <Link href="/admin" className={buttonVariants({ variant: layout === "stacked" ? "secondary" : "ghost", size })}>
            Admin
          </Link>
        )}
        <Link href="/dashboard" className={buttonVariants({ size })}>
          Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className={wrapper}>
      <Link href="/login" className={buttonVariants({ variant: layout === "stacked" ? "secondary" : "ghost", size })}>
        Log in
      </Link>
      <Link href="/eligibility" className={buttonVariants({ size })}>
        Check my eligibility
      </Link>
    </div>
  );
}

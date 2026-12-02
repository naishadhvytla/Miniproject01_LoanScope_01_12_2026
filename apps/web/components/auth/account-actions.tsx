"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Header buttons that depend on whether someone is signed in. Pages are
 * static, so the session is read in the browser; until it is known the
 * buttons are reserved but hidden to avoid a flash of the wrong state.
 */
export function AccountActions({ layout = "inline" }: { layout?: "inline" | "stacked" }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setSignedIn(Boolean(session)));
    return () => data.subscription.unsubscribe();
  }, []);

  const size = layout === "stacked" ? "lg" : "sm";
  const wrapper = cn(
    layout === "stacked" ? "grid gap-2" : "flex items-center gap-2",
    signedIn === null && "invisible",
  );

  if (signedIn) {
    return (
      <div className={wrapper}>
        <form action="/auth/signout" method="post" className={layout === "stacked" ? "contents" : undefined}>
          <button type="submit" className={buttonVariants({ variant: "ghost", size })}>
            Sign out
          </button>
        </form>
        <Link href="/profile" className={buttonVariants({ variant: layout === "stacked" ? "secondary" : "ghost", size })}>
          My account
        </Link>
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

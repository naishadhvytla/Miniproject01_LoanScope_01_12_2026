"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * While a report is being read in the background, refresh the page every few
 * seconds so the result appears on its own. Stops after 6 minutes.
 */
export function ProcessingRefresh({ startedAt }: { startedAt: string }) {
  const router = useRouter();
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.round((Date.now() - Date.parse(startedAt)) / 1000)));
  useEffect(() => {
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    const refresh = setInterval(() => router.refresh(), 3000);
    const stop = setTimeout(() => clearInterval(refresh), 6 * 60_000);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
      clearTimeout(stop);
    };
  }, [router]);
  return (
    <p className="text-sm text-muted-foreground" aria-live="off">
      {seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`} so far. A long report read with AI can take two minutes; you can leave this page and come back.
    </p>
  );
}

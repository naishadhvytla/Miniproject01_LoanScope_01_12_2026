"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const FINAL = new Set(["analysed", "needs_review", "rejected", "expired", "uploaded"]);

/**
 * Live status (PRD §5.2 step 6): listen for the report row to change via
 * Supabase Realtime, with a slow poll as a safety net, then refresh the page.
 */
export function ReportStatusWatcher({ reportId, onFinal }: { reportId: string; onFinal?: (status: string) => void }) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    let done = false;
    const finish = (status: string) => {
      if (done || !FINAL.has(status)) return;
      done = true;
      if (onFinal) onFinal(status);
      else router.refresh();
    };

    const channel = supabase
      .channel(`report-${reportId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "credit_reports", filter: `id=eq.${reportId}` }, (payload) =>
        finish(String((payload.new as { status?: string }).status ?? "")),
      )
      .subscribe();

    const poll = setInterval(async () => {
      const { data } = await supabase.from("credit_reports").select("status").eq("id", reportId).maybeSingle();
      if (data && data.status !== "processing") finish(data.status);
    }, 4000);

    return () => {
      clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [reportId, onFinal, router]);

  return null;
}

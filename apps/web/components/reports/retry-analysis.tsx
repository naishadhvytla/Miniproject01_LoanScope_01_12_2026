"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";

export function RetryAnalysis({ reportId }: { reportId: string }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="grid gap-2">
      <Button
        className="justify-self-start"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await fetch(`/api/credit-reports/${reportId}/retry`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            if (res.ok) router.refresh();
            else setMessage(body.error ?? "Please try again in a minute.");
          })
        }
      >
        {pending ? "Starting…" : "Try the analysis again"}
      </Button>
      {message && <p className="text-sm text-danger" role="alert">{message}</p>}
    </div>
  );
}

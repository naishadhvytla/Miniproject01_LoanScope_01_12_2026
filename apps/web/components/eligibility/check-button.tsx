"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";

/**
 * Starts an eligibility check. The ML service may be asleep (free hosting),
 * so a 503 is retried a few times with a visible "waking up" message.
 */
export function CheckEligibilityButton({ label = "Check my eligibility", variant = "primary" }: { label?: string; variant?: "primary" | "secondary" }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "running" | "waking" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function run() {
    setMessage(null);
    setState("running");
    for (let attempt = 1; attempt <= 4; attempt++) {
      const res = await fetch("/api/eligibility", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (res.ok) {
        setState("idle");
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { error?: string; retry?: boolean };
      if (res.status === 503 && body.retry && attempt < 4) {
        setState("waking");
        await new Promise((r) => setTimeout(r, 4000 * attempt));
        continue;
      }
      setState("error");
      setMessage(body.error ?? "Could not check eligibility. Please try again.");
      return;
    }
  }

  return (
    <div className="grid gap-3">
      <Button onClick={run} variant={variant} disabled={state === "running" || state === "waking"} className="w-full sm:w-auto">
        {state === "running" ? "Checking every loan…" : state === "waking" ? "Waking up the analysis service…" : label}
      </Button>
      <p className="sr-only" aria-live="polite">
        {state === "running" ? "Checking eligibility." : state === "waking" ? "The analysis service is starting. Retrying." : ""}
      </p>
      {state === "error" && message && <Alert tone="error">{message}</Alert>}
    </div>
  );
}

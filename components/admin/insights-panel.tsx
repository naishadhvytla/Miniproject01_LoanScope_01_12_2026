"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Asks the AI for a short reading of the aggregate portfolio numbers. */
export function InsightsPanel({ enabled }: { enabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!enabled) return <p className="text-sm text-muted-foreground">Set LLM_API_KEY to get AI portfolio insights.</p>;
  return (
    <div className="grid gap-3">
      <div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const res = await fetch("/api/admin/insights", { method: "POST" }).catch(() => null);
            const out = (await res?.json().catch(() => ({}))) as { text?: string; error?: string } | undefined;
            setBusy(false);
            if (!res?.ok || !out?.text) setError(out?.error ?? "Could not get insights.");
            else setText(out.text);
          }}
        >
          <Sparkles aria-hidden="true" />
          {busy ? "Reading the numbers…" : "Get AI portfolio insights"}
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {text && (
        <div className="rounded-lg border border-line bg-rail p-4 text-sm leading-relaxed">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">AI-generated · check before acting</p>
          <div className="whitespace-pre-wrap">{text}</div>
        </div>
      )}
    </div>
  );
}

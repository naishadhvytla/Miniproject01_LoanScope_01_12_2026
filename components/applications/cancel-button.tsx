"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function CancelApplicationButton({ id }: { id: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    const res = await fetch(`/api/applications/${id}/cancel`, { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not cancel.");
      return;
    }
    router.refresh();
  }

  if (!confirming) {
    return (
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        Cancel application
      </Button>
    );
  }
  return (
    <div className="grid gap-3" role="alertdialog" aria-label="Cancel this application?">
      <p className="text-sm">Cancel this application? You can apply again later if you are still eligible.</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={cancel} disabled={busy}>
          {busy ? "Cancelling…" : "Yes, cancel it"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
          Keep it
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

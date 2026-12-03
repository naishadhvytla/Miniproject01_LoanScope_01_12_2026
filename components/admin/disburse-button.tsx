"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Simulated disbursal of an approved loan: creates the repayment schedule. */
export function DisburseButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Approved. Disbursal is simulated: no money moves. The first EMI falls due one month from today.</p>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await fetch(`/api/admin/applications/${id}/disburse`, { method: "POST" });
          setBusy(false);
          if (!res.ok) {
            setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not disburse.");
            return;
          }
          router.refresh();
        }}
      >
        {busy ? "Disbursing…" : "Disburse loan (simulated)"}
      </Button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

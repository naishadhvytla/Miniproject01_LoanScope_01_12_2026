"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";

/** Approve / reject with a mandatory reason, or take the application into review. */
export function DecisionForm({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function send(action: "review" | "approve" | "reject") {
    setError(null);
    setReasonError(null);
    if (action !== "review" && reason.trim().length < 5) {
      setReasonError("Write a reason the applicant will see (at least 5 characters).");
      return;
    }
    setBusy(action);
    const res = await fetch(`/api/admin/applications/${id}/decision`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, reason: action === "review" ? undefined : reason.trim() }),
    });
    setBusy(null);
    if (!res.ok) {
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not record the decision.");
      return;
    }
    router.refresh();
  }

  if (!["submitted", "under_review"].includes(status)) return null;
  return (
    <div className="grid gap-4">
      {status === "submitted" && (
        <Button variant="secondary" onClick={() => send("review")} disabled={busy !== null}>
          {busy === "review" ? "Starting…" : "Start review"}
        </Button>
      )}
      <Field id="reason" label="Decision reason" hint="Shown to the applicant. Required to approve or reject." error={reasonError ?? undefined}>
        <textarea
          {...fieldAria("reason", reasonError ?? undefined, true)}
          rows={4}
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[0.95rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => send("approve")} disabled={busy !== null}>
          {busy === "approve" ? "Approving…" : "Approve"}
        </Button>
        <Button variant="secondary" onClick={() => send("reject")} disabled={busy !== null}>
          {busy === "reject" ? "Rejecting…" : "Reject"}
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

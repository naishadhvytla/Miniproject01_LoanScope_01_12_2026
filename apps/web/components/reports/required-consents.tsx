"use client";

import { useState, useTransition } from "react";
import { grantUploadConsents } from "@/app/(account)/credit-report/actions";
import { Button } from "@/components/ui/button";
import { consentCopy, REQUIRED_FOR_UPLOAD } from "@/lib/profile/consents";

/** The three consents a report upload needs, given in one step. */
export function RequiredConsents() {
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="grid gap-5">
      <ul className="grid gap-4">
        {REQUIRED_FOR_UPLOAD.map((type) => (
          <li key={type} className="rounded-lg border border-line p-4">
            <p className="font-medium">{consentCopy[type].title}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{consentCopy[type].body}</p>
          </li>
        ))}
      </ul>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--brand-teal)]" />
        <span>I give these three consents. I can withdraw any of them later from my account.</span>
      </label>
      {error && <p className="text-sm font-medium text-danger" role="alert">{error}</p>}
      <Button
        disabled={!agreed || pending}
        onClick={() =>
          startTransition(async () => {
            const r = await grantUploadConsents();
            if (!r.ok) setError("Could not save your consent. Please try again.");
          })
        }
        className="justify-self-start"
      >
        {pending ? "Saving…" : "Continue to upload"}
      </Button>
    </div>
  );
}

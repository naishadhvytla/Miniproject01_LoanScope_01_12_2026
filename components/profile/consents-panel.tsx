"use client";

import { useState, useTransition } from "react";
import { setConsent, type ActionResult } from "@/app/(account)/profile/actions";
import { Button } from "@/components/ui/button";
import { consentCopy, consentTypes, type ConsentType } from "@/lib/profile/consents";

type ConsentState = Record<ConsentType, { granted: boolean; at: string | null }>;

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Grant or withdraw each DPDP consent. Withdrawing report storage asks twice. */
export function ConsentsPanel({ state }: { state: ConsentState }) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState<ConsentType | null>(null);
  const [result, setResult] = useState<{ type: ConsentType; result: ActionResult } | null>(null);

  function update(type: ConsentType, grant: boolean) {
    startTransition(async () => {
      const r = await setConsent({ type, grant });
      setResult({ type, result: r });
      setConfirming(null);
    });
  }

  return (
    <ul className="divide-y divide-line">
      {consentTypes.map((type) => {
        const copy = consentCopy[type];
        const current = state[type];
        return (
          <li key={type} className="grid gap-3 py-5 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-start">
            <div>
              <p className="font-medium">{copy.title}</p>
              <p className="mt-1 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">{copy.body}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {current.granted
                  ? `Given on ${current.at ? dateFmt.format(new Date(current.at)) : "—"}`
                  : current.at
                    ? `Withdrawn on ${dateFmt.format(new Date(current.at))}`
                    : "Not given"}
                {copy.requiredFor && `. ${copy.requiredFor}.`}
              </p>
              {result?.type === type && (
                <p aria-live="polite" className={`mt-2 text-sm ${result.result.ok ? "text-success" : "text-danger"}`}>
                  {result.result.message}
                </p>
              )}
              {confirming === type && (
                <div role="alertdialog" aria-labelledby={`confirm-${type}`} className="mt-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm">
                  <p id={`confirm-${type}`} className="font-medium">
                    Withdrawing this deletes every credit report you have uploaded and its analysis. Eligibility will be
                    locked until you upload a report again.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" className="bg-danger hover:bg-danger/90" disabled={pending} onClick={() => update(type, false)}>
                      Withdraw and delete reports
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                      Keep consent
                    </Button>
                  </div>
                </div>
              )}
            </div>
            {current.granted ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => (type === "report_storage" ? setConfirming(type) : update(type, false))}
                aria-label={`Withdraw: ${copy.title}`}
              >
                Withdraw
              </Button>
            ) : (
              <Button size="sm" disabled={pending} onClick={() => update(type, true)} aria-label={`Give consent: ${copy.title}`}>
                Give consent
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

"use client";

import { useState } from "react";
import { Check, Lightbulb, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * "Explain this" + "Share". The explanation is written from the numbers on
 * screen in plain language. (Milestone 9 adds the AI-written version.)
 */
export function CalcActions({ explanation }: { explanation: string[] }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: document.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Sharing cancelled or clipboard blocked: nothing to do.
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Lightbulb aria-hidden="true" />
          {open ? "Hide explanation" : "Explain this"}
        </Button>
        <Button variant="secondary" size="sm" onClick={share}>
          {copied ? <Check aria-hidden="true" /> : <Share2 aria-hidden="true" />}
          {copied ? "Link copied" : "Share result"}
        </Button>
      </div>
      {open && (
        <div className="rounded-lg border border-line bg-rail p-5 text-sm leading-relaxed">
          <div className="space-y-2">
            {explanation.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Calculated from the numbers above. For guidance only.</p>
        </div>
      )}
    </div>
  );
}

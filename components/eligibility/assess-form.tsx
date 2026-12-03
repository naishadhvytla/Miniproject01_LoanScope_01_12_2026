"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatINR, formatTenure } from "@/lib/format/inr";

/** Re-check one product at a chosen amount and tenure (with "what would help" suggestions). */
export function AssessForm({
  slug,
  minAmount,
  maxAmount,
  minTenure,
  maxTenure,
  defaultAmount,
  defaultTenure,
}: {
  slug: string;
  minAmount: number;
  maxAmount: number;
  minTenure: number;
  maxTenure: number;
  defaultAmount: number;
  defaultTenure: number;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState(String(Math.round(defaultAmount)));
  const [tenure, setTenure] = useState(String(defaultTenure));
  const [errors, setErrors] = useState<{ amount?: string; tenure?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const a = Number(amount.replace(/[,\s₹]/g, ""));
    const t = Number(tenure);
    const next: typeof errors = {};
    if (!Number.isFinite(a) || a < minAmount || a > maxAmount) next.amount = `Enter an amount between ${formatINR(minAmount)} and ${formatINR(maxAmount)}.`;
    if (!Number.isInteger(t) || t < minTenure || t > maxTenure) next.tenure = `Enter ${minTenure}–${maxTenure} months.`;
    setErrors(next);
    if (next.amount || next.tenure) return;
    setBusy(true);
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await fetch("/api/eligibility", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productSlug: slug, amount: a, tenureMonths: t }),
      });
      if (res.ok) {
        setBusy(false);
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { error?: string; retry?: boolean };
      if (res.status === 503 && body.retry && attempt < 3) {
        await new Promise((r) => setTimeout(r, 4000 * attempt));
        continue;
      }
      setErrors({ form: body.error ?? "Could not check. Please try again." });
      break;
    }
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="amount" label="Loan amount (₹)" hint={`${formatINR(minAmount)} – ${formatINR(maxAmount)}`} error={errors.amount}>
          <Input {...fieldAria("amount", errors.amount, true)} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id="tenure" label="Tenure (months)" hint={`${formatTenure(minTenure)} – ${formatTenure(maxTenure)}`} error={errors.tenure}>
          <Input {...fieldAria("tenure", errors.tenure, true)} inputMode="numeric" value={tenure} onChange={(e) => setTenure(e.target.value)} />
        </Field>
      </div>
      {errors.form && <Alert tone="error">{errors.form}</Alert>}
      <Button type="submit" disabled={busy} className="w-full sm:w-auto">
        {busy ? "Checking…" : "Check this amount"}
      </Button>
    </form>
  );
}

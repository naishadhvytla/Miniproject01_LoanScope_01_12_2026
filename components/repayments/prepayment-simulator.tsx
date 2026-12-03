"use client";

import { useId, useMemo, useState } from "react";
import { prepayment } from "@/lib/finance/prepayment";
import { formatINR, formatTenure } from "@/lib/format/inr";

/** Part-payment simulation on this loan (PRD §9): reduce tenure or reduce EMI. */
export function PrepaymentSimulator({ amount, rate, months, paidMonths, outstanding, chargePct }: {
  amount: number;
  rate: number;
  months: number;
  paidMonths: number;
  outstanding: number;
  chargePct: number;
}) {
  const id = useId();
  const [lump, setLump] = useState(Math.min(50_000, Math.round(outstanding / 2)));
  const result = useMemo(
    () => prepayment({ principal: amount, annualRatePct: rate, months, paidMonths, lumpSum: lump, chargePct }),
    [amount, rate, months, paidMonths, lump, chargePct],
  );
  const max = Math.max(1000, Math.floor(outstanding));
  return (
    <div className="grid gap-4">
      <label htmlFor={id} className="grid gap-2">
        <span className="text-sm font-medium">Part-payment amount: {formatINR(lump)}</span>
        <input id={id} type="range" min={1000} max={max} step={1000} value={Math.min(lump, max)} onChange={(e) => setLump(Number(e.target.value))} className="accent-[var(--color-accent)]" />
      </label>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-line p-3">
          <dt className="text-sm font-medium">Keep the EMI, finish sooner</dt>
          <dd className="mt-1 text-sm text-muted-foreground">
            {formatTenure(result.reduceTenure.remainingMonths)} left instead of {formatTenure(months - paidMonths)}. Interest saved{" "}
            <strong className="text-foreground">{formatINR(Math.round(result.reduceTenure.interestSaved))}</strong>.
          </dd>
        </div>
        <div className="rounded-lg border border-line p-3">
          <dt className="text-sm font-medium">Keep the end date, lower EMI</dt>
          <dd className="mt-1 text-sm text-muted-foreground">
            New EMI <strong className="text-foreground">{formatINR(Math.round(result.reduceEmi.emi))}</strong>. Interest saved{" "}
            {formatINR(Math.round(result.reduceEmi.interestSaved))}.
          </dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        Simulation only{chargePct > 0 ? `, including an assumed ${chargePct}% prepayment charge (${formatINR(Math.round(result.charge))})` : "; floating-rate loans have no prepayment charge"}. Ask your lender to process a real part-payment.
      </p>
    </div>
  );
}

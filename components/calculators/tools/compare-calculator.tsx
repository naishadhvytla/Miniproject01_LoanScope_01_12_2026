"use client";

import { CircleCheck } from "lucide-react";
import { compareOffers, type Offer } from "@/lib/finance";
import { formatINR, formatPercent, formatTenure } from "@/lib/format/inr";
import { CalcActions } from "../calc-actions";
import { Panel } from "../calc-layout";
import { NumberBox } from "../number-box";
import { useCalculatorState } from "../use-calculator-state";
import { useInitialParams } from "../use-initial-params";

const amount = { min: 10_000, max: 100_000_000, step: 1_000 };
const rate = { min: 1, max: 40, step: 0.01 };
const months = { min: 3, max: 360, step: 1 };
const fee = { min: 0, max: 10, step: 0.01 };

export const compareFields = {
  a1: { default: 500_000, ...amount }, r1: { default: 11, ...rate }, t1: { default: 36, ...months }, f1: { default: 2, ...fee },
  a2: { default: 500_000, ...amount }, r2: { default: 11.5, ...rate }, t2: { default: 36, ...months }, f2: { default: 0.5, ...fee },
  a3: { default: 500_000, ...amount }, r3: { default: 12, ...rate }, t3: { default: 36, ...months }, f3: { default: 0, ...fee },
};

const LABELS = ["Offer A", "Offer B", "Offer C"] as const;

export function CompareCalculator({ initial }: { initial: Record<string, string> }) {
  const { values, set } = useCalculatorState(compareFields, initial);
  const offers: Offer[] = ([1, 2, 3] as const).map((i) => ({
    label: LABELS[i - 1]!,
    principal: values[`a${i}`],
    annualRatePct: values[`r${i}`],
    months: values[`t${i}`],
    feePct: values[`f${i}`],
  }));
  const { rows, cheapestIndex } = compareOffers(offers);
  const best = cheapestIndex !== null ? rows[cheapestIndex]! : null;
  const lowestRate = rows.reduce((b, r, i) => (r.annualRatePct < rows[b]!.annualRatePct ? i : b), 0);

  const explanation = [
    best ? `${best.label} costs the least overall: ${formatINR(best.totalCost)} in interest and fees, an APR of ${formatPercent(best.apr)}.` : "",
    lowestRate !== cheapestIndex
      ? `${rows[lowestRate]!.label} has the lowest headline rate but costs more once fees are counted. This is why comparing by APR matters.`
      : "The offer with the lowest headline rate is also the cheapest once fees are counted.",
    "If the amounts or tenures differ, compare the EMI too: a longer tenure lowers the EMI but raises the total cost.",
  ].filter(Boolean);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
        {([1, 2, 3] as const).map((i) => (
          <fieldset key={i} className="grid min-w-0 grid-cols-2 gap-3 rounded-xl border border-line bg-surface p-5">
            <legend className="px-1 font-semibold">{LABELS[i - 1]}</legend>
            <div className="col-span-2">
              <NumberBox label="Loan amount" prefix="₹" value={values[`a${i}`]} onChange={(v) => set(`a${i}`, v)} />
            </div>
            <NumberBox label="Rate (a year)" suffix="%" value={values[`r${i}`]} onChange={(v) => set(`r${i}`, v)} />
            <NumberBox label="Tenure" suffix="months" value={values[`t${i}`]} onChange={(v) => set(`t${i}`, v)} />
            <div className="col-span-2">
              <NumberBox label="Processing fee (+ 18% GST)" suffix="%" value={values[`f${i}`]} onChange={(v) => set(`f${i}`, v)} />
            </div>
          </fieldset>
        ))}
      </div>
      <Panel title="Comparison">
        <div className="relative overflow-x-auto" aria-live="polite">
          <table className="w-full min-w-[36rem] text-sm tabular-nums">
            <caption className="sr-only">Loan offers compared</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-medium" />
                {rows.map((r) => (
                  <th key={r.label} scope="col" className="py-2 pr-3 text-right font-medium">
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                ["EMI", (r: (typeof rows)[number]) => formatINR(r.emi)],
                ["Tenure", (r: (typeof rows)[number]) => formatTenure(r.months)],
                ["Total interest", (r: (typeof rows)[number]) => formatINR(r.totalInterest)],
                ["Fees incl. GST", (r: (typeof rows)[number]) => formatINR(r.fees)],
                ["Total cost", (r: (typeof rows)[number]) => formatINR(r.totalCost)],
                ["APR", (r: (typeof rows)[number]) => formatPercent(r.apr)],
              ].map(([label, fmt]) => (
                <tr key={label as string} className="border-b border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-medium">{label as string}</th>
                  {rows.map((r, i) => (
                    <td key={r.label} className={`py-2 pr-3 text-right ${i === cheapestIndex && label === "Total cost" ? "font-semibold text-accent" : ""}`}>
                      {(fmt as (r: (typeof rows)[number]) => string)(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {best && (
          <p className="mt-4 flex items-center gap-2 text-sm font-medium">
            <CircleCheck className="size-4 text-accent" aria-hidden="true" />
            {best.label} is cheapest overall.
          </p>
        )}
        <div className="mt-6 border-t border-line pt-5">
          <CalcActions explanation={explanation} />
        </div>
      </Panel>
    </div>
  );
}

export function CompareCalculatorFromUrl() {
  return <CompareCalculator initial={useInitialParams()} />;
}

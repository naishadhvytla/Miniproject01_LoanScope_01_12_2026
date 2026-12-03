"use client";

import { Alert } from "@/components/ui/alert";
import { balanceTransfer } from "@/lib/finance";
import { formatINR, formatLakhCrore, formatPercent, formatTenure } from "@/lib/format/inr";
import { CalcActions } from "../calc-actions";
import { CalcGrid, Panel } from "../calc-layout";
import { SliderField } from "../slider-field";
import { Stat } from "../stat";
import { useCalculatorState } from "../use-calculator-state";
import { useInitialParams } from "../use-initial-params";

export const btFields = {
  outstanding: { default: 2_500_000, min: 50_000, max: 50_000_000, step: 10_000 },
  current: { default: 9.5, min: 1, max: 30, step: 0.05 },
  next: { default: 8.5, min: 1, max: 30, step: 0.05 },
  months: { default: 180, min: 6, max: 360, step: 6 },
  fee: { default: 0.5, min: 0, max: 5, step: 0.05 },
  other: { default: 5_000, min: 0, max: 500_000, step: 500 },
};

export function BalanceTransferCalculator({ initial }: { initial: Record<string, string> }) {
  const { values, set } = useCalculatorState(btFields, initial);
  const r = balanceTransfer({
    outstanding: values.outstanding,
    currentRatePct: values.current,
    newRatePct: values.next,
    remainingMonths: values.months,
    feePct: values.fee,
    otherCosts: values.other,
  });

  const explanation = [
    `Moving ${formatLakhCrore(values.outstanding)} from ${formatPercent(values.current)} to ${formatPercent(values.next)} changes the EMI from ${formatINR(r.currentEmi)} to ${formatINR(r.newEmi)}.`,
    `Over the remaining ${formatTenure(values.months)} that saves ${formatINR(r.currentInterest - r.newInterest)} in interest. Switching costs ${formatINR(r.costs)}, so the net result is ${r.netSavings >= 0 ? "a saving" : "a loss"} of ${formatINR(Math.abs(r.netSavings))}.`,
    r.breakEvenMonth !== null
      ? `The lower EMI covers the switching costs after ${r.breakEvenMonth} months. If you might close the loan before then, the switch is not worth it.`
      : "The new rate is not lower, so the switch never pays back.",
  ];

  return (
    <CalcGrid
      inputs={
        <>
          <SliderField label="Outstanding loan" unit="rupees" field={btFields.outstanding} value={values.outstanding} onChange={(v) => set("outstanding", v)} />
          <SliderField label="Current rate" unit="percent" field={btFields.current} value={values.current} onChange={(v) => set("current", v)} />
          <SliderField label="New lender's rate" unit="percent" field={btFields.next} value={values.next} onChange={(v) => set("next", v)} />
          <SliderField label="Remaining tenure" unit="months" field={btFields.months} value={values.months} onChange={(v) => set("months", v)} hint={formatTenure(values.months)} />
          <SliderField label="New lender's processing fee" unit="percent" field={btFields.fee} value={values.fee} onChange={(v) => set("fee", v)} />
          <SliderField label="Other costs (legal, valuation, stamp duty)" unit="rupees" field={btFields.other} value={values.other} onChange={(v) => set("other", v)} />
        </>
      }
      results={
        <>
          <Alert tone={r.worthIt ? "success" : "warning"} title={r.worthIt ? "The switch saves money" : "The switch costs more than it saves"}>
            {r.worthIt
              ? `Net saving of ${formatINR(r.netSavings)} after all switching costs.`
              : "Ask your current lender to match the lower rate instead; many will for a small fee."}
          </Alert>
          <Panel>
            <dl className="grid gap-5 sm:grid-cols-2">
              <Stat label="Net saving after costs" value={formatINR(r.netSavings)} emphasis />
              <Stat label="Lower EMI by" value={formatINR(r.monthlySaving)} sub="every month" />
              <Stat label="Switching costs" value={formatINR(r.costs)} />
              <Stat label="Pays back after" value={r.breakEvenMonth !== null ? `${r.breakEvenMonth} months` : "Never"} />
            </dl>
            <div className="mt-6 border-t border-line pt-5">
              <CalcActions explanation={explanation} />
            </div>
          </Panel>
          <Panel title="Side by side">
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[26rem] text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium" />
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Stay</th>
                    <th scope="col" className="py-2 text-right font-medium">Switch</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["Rate", formatPercent(values.current), formatPercent(values.next)],
                    ["EMI", formatINR(r.currentEmi), formatINR(r.newEmi)],
                    ["Interest still to pay", formatINR(r.currentInterest), formatINR(r.newInterest)],
                    ["Switching costs", formatINR(0), formatINR(r.costs)],
                    ["Total cost from now", formatINR(r.currentInterest), formatINR(r.newInterest + r.costs)],
                  ].map(([label, a, b]) => (
                    <tr key={label} className="border-b border-line">
                      <th scope="row" className="py-2 pr-3 text-left font-medium">{label}</th>
                      <td className="py-2 pr-3 text-right">{a}</td>
                      <td className="py-2 text-right">{b}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      }
    />
  );
}

export function BalanceTransferCalculatorFromUrl() {
  return <BalanceTransferCalculator initial={useInitialParams()} />;
}

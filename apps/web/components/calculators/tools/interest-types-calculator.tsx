"use client";

import { useMemo } from "react";
import { RupeeLineChart } from "@/components/charts/line-chart";
import { aprWithFees, flatVsReducing, interestGrowth, rateShocks } from "@/lib/finance";
import { formatINR, formatLakhCrore, formatPercent, formatTenure } from "@/lib/format/inr";
import { CalcActions } from "../calc-actions";
import { CalcGrid, Panel } from "../calc-layout";
import { SliderField } from "../slider-field";
import { Stat } from "../stat";
import { useCalculatorState } from "../use-calculator-state";
import { useInitialParams } from "../use-initial-params";

export const interestFields = {
  amount: { default: 500_000, min: 10_000, max: 50_000_000, step: 10_000 },
  rate: { default: 10, min: 1, max: 30, step: 0.05 },
  months: { default: 36, min: 6, max: 360, step: 6 },
  fee: { default: 2, min: 0, max: 5, step: 0.1 },
};

const cards = [
  { title: "Reducing balance", body: "Interest is charged only on what you still owe, so it falls every month. Almost all bank loans in India work this way." },
  { title: "Flat rate", body: "Interest is charged on the full original amount for the whole tenure. The headline rate looks lower than it really is." },
  { title: "Fixed rate", body: "The rate stays the same for the period agreed. Your EMI is predictable, but you miss out if market rates fall." },
  { title: "Floating rate", body: "The rate moves with the lender's benchmark (such as the RBI repo rate). Your EMI or tenure changes when it moves." },
  { title: "Simple interest", body: "Interest only on the original amount, never on interest already added." },
  { title: "Compound interest", body: "Interest on interest: unpaid interest is added to the balance and earns interest itself." },
  { title: "APR", body: "The true yearly cost including fees. Compare loans by APR, not by the headline rate." },
];

export function InterestTypesCalculator({ initial }: { initial: Record<string, string> }) {
  const { values, set } = useCalculatorState(interestFields, initial);
  const fr = flatVsReducing(values.amount, values.rate, values.months);
  const shocks = rateShocks(values.amount, values.rate, values.months);
  const apr = aprWithFees({ principal: values.amount, annualRatePct: values.rate, months: values.months, feePct: values.fee });
  const years = Math.max(1, Math.round(values.months / 12));
  const growth = useMemo(() => interestGrowth(values.amount, values.rate, years, 12), [values.amount, values.rate, years]);

  const explanation = [
    `A flat rate of ${formatPercent(values.rate)} costs the same as a reducing-balance rate of ${formatPercent(fr.effectiveRate)}. On ${formatLakhCrore(values.amount)} over ${formatTenure(values.months)} the flat loan charges ${formatINR(fr.flatInterest - fr.reducingInterest)} more interest.`,
    `If a floating rate rises by 2 percentage points right after you borrow, the EMI goes from ${formatINR(shocks[2]!.emiIfTenureFixed)} to ${formatINR(shocks[4]!.emiIfTenureFixed)}, or the tenure stretches if the lender keeps the EMI the same.`,
    `A ${formatPercent(values.fee)} processing fee (plus GST) means you receive ${formatINR(apr.amountReceived)} but repay as if you got ${formatINR(values.amount)}. That makes the true cost (APR) ${formatPercent(apr.apr)}, not ${formatPercent(values.rate)}.`,
  ];

  return (
    <CalcGrid
      inputs={
        <>
          <SliderField label="Loan amount" unit="rupees" field={interestFields.amount} value={values.amount} onChange={(v) => set("amount", v)} />
          <SliderField label="Interest rate (a year)" unit="percent" field={interestFields.rate} value={values.rate} onChange={(v) => set("rate", v)} />
          <SliderField label="Tenure" unit="months" field={interestFields.months} value={values.months} onChange={(v) => set("months", v)} hint={formatTenure(values.months)} />
          <SliderField label="Processing fee" unit="percent" field={interestFields.fee} value={values.fee} onChange={(v) => set("fee", v)} hint="Of the loan amount; 18% GST is added" />
        </>
      }
      results={
        <>
          <Panel title="Flat vs reducing balance">
            <dl className="grid gap-5 sm:grid-cols-3">
              <Stat label="Flat-rate EMI" value={formatINR(fr.flatEmi)} sub={`Interest ${formatINR(fr.flatInterest)}`} />
              <Stat label="Reducing-balance EMI" value={formatINR(fr.reducingEmi)} sub={`Interest ${formatINR(fr.reducingInterest)}`} />
              <Stat label="Flat rate really costs" value={formatPercent(fr.effectiveRate)} sub="as a reducing-balance rate" />
            </dl>
            <div className="mt-6 border-t border-line pt-5">
              <CalcActions explanation={explanation} />
            </div>
          </Panel>

          <Panel title="Fixed vs floating: what if rates move?">
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[30rem] text-sm tabular-nums">
                <caption className="sr-only">Effect of rate changes on a floating-rate loan</caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">Rate change</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">New rate</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">EMI if tenure is kept</th>
                    <th scope="col" className="py-2 text-right font-medium">Tenure if EMI is kept</th>
                  </tr>
                </thead>
                <tbody>
                  {shocks.map((s) => (
                    <tr key={s.shockPct} className={`border-b border-line ${s.shockPct === 0 ? "font-semibold" : ""}`}>
                      <th scope="row" className="py-2 pr-3 text-left font-medium">
                        {s.shockPct === 0 ? "No change (fixed)" : `${s.shockPct > 0 ? "+" : ""}${s.shockPct}%`}
                      </th>
                      <td className="py-2 pr-3 text-right">{formatPercent(s.rate)}</td>
                      <td className="py-2 pr-3 text-right">{formatINR(s.emiIfTenureFixed)}</td>
                      <td className="py-2 text-right">
                        {Number.isFinite(s.monthsIfEmiFixed) ? `${Math.ceil(s.monthsIfEmiFixed)} months` : "Never repaid"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title={`Simple vs compound interest over ${years} ${years === 1 ? "year" : "years"}`}>
            <RupeeLineChart
              data={growth}
              xKey="year"
              xLabel={(y) => `Year ${y}`}
              zeroBased={false}
              series={[
                { key: "simple", label: "Simple interest", color: "c1" },
                { key: "compound", label: "Compound (monthly)", color: "c2" },
              ]}
              ariaLabel={`Balance with simple vs compound interest. After ${years} years: simple ${formatINR(growth.at(-1)!.simple)}, compound ${formatINR(growth.at(-1)!.compound)}.`}
            />
            <p className="mt-3 text-sm text-muted-foreground">
              After {years} {years === 1 ? "year" : "years"}: simple {formatINR(growth.at(-1)!.simple)}, compound{" "}
              {formatINR(growth.at(-1)!.compound)}.
            </p>
          </Panel>

          <Panel title="APR including fees">
            <dl className="grid gap-5 sm:grid-cols-3">
              <Stat label="Fees incl. GST" value={formatINR(apr.fees)} />
              <Stat label="You actually receive" value={formatINR(apr.amountReceived)} />
              <Stat label="APR" value={formatPercent(apr.apr)} sub={`vs ${formatPercent(values.rate)} headline rate`} />
            </dl>
          </Panel>

          <Panel title="Quick guide">
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              {cards.map((c) => (
                <div key={c.title}>
                  <dt className="font-semibold">{c.title}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{c.body}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </>
      }
    />
  );
}

export function InterestTypesCalculatorFromUrl() {
  return <InterestTypesCalculator initial={useInitialParams()} />;
}

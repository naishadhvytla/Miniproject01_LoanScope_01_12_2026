"use client";

import { useMemo, useState } from "react";
import { CostDonut } from "@/components/charts/cost-donut";
import { useChartColors } from "@/components/charts/use-chart-colors";
import { YearlyBars } from "@/components/charts/yearly-bars";
import { amortisationSchedule, loanTotals, yearlySummary } from "@/lib/finance";
import { formatINR, formatLakhCrore, formatPercent, formatTenure } from "@/lib/format/inr";
import { CalcActions } from "../calc-actions";
import { CalcGrid, Panel } from "../calc-layout";
import { ScheduleTable } from "../schedule-table";
import { SliderField } from "../slider-field";
import { Stat } from "../stat";
import { useCalculatorState } from "../use-calculator-state";
import { useInitialParams } from "../use-initial-params";

export const emiFields = {
  amount: { default: 1_000_000, min: 10_000, max: 50_000_000, step: 10_000 },
  rate: { default: 10.5, min: 1, max: 30, step: 0.05 },
  months: { default: 60, min: 3, max: 360, step: 1 },
};

export function EmiCalculator({ initial }: { initial: Record<string, string> }) {
  const { values, set } = useCalculatorState(emiFields, initial);
  const [inYears, setInYears] = useState(values.months % 12 === 0);
  const c = useChartColors();

  const totals = loanTotals(values.amount, values.rate, values.months);
  const schedule = useMemo(() => amortisationSchedule(values.amount, values.rate, values.months), [values]);
  const years = useMemo(() => yearlySummary(schedule), [schedule]);
  const interestShare = totals.totalPayable > 0 ? (totals.totalInterest / totals.totalPayable) * 100 : 0;

  const explanation = [
    `Borrowing ${formatLakhCrore(values.amount)} at ${formatPercent(values.rate)} a year for ${formatTenure(values.months)} means paying ${formatINR(totals.emi)} every month.`,
    `Over the loan you repay ${formatINR(totals.totalPayable)} in total, of which ${formatINR(totals.totalInterest)} (${Math.round(interestShare)}%) is interest.`,
    `Early EMIs are mostly interest: in the first month ${formatINR(schedule[0]?.interest ?? 0)} goes to interest and ${formatINR(schedule[0]?.principal ?? 0)} reduces the loan. That balance shifts towards principal every month.`,
    values.months > 60
      ? "A longer tenure lowers the EMI but raises total interest. Try shortening the tenure to see how much interest you would save."
      : "A shorter tenure keeps total interest low. Make sure the EMI still leaves room in your monthly budget.",
  ];

  return (
    <CalcGrid
      inputs={
        <>
          <SliderField label="Loan amount" unit="rupees" field={emiFields.amount} value={values.amount} onChange={(v) => set("amount", v)} />
          <SliderField label="Interest rate (a year)" unit="percent" field={emiFields.rate} value={values.rate} onChange={(v) => set("rate", v)} />
          {inYears ? (
            <SliderField
              label="Tenure"
              unit="years"
              field={{ default: 5, min: 1, max: 30, step: 1 }}
              value={Math.max(1, Math.round(values.months / 12))}
              onChange={(v) => set("months", v * 12)}
            />
          ) : (
            <SliderField label="Tenure" unit="months" field={emiFields.months} value={values.months} onChange={(v) => set("months", v)} hint={formatTenure(values.months)} />
          )}
          <fieldset className="flex gap-4 text-sm">
            <legend className="sr-only">Tenure unit</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="unit" checked={inYears} onChange={() => setInYears(true)} className="accent-[var(--brand-teal)]" /> Years
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="unit" checked={!inYears} onChange={() => setInYears(false)} className="accent-[var(--brand-teal)]" /> Months
            </label>
          </fieldset>
        </>
      }
      results={
        <>
          <Panel>
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
              <CostDonut principal={values.amount} interest={totals.totalInterest} />
              <dl className="grid flex-1 gap-5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Stat label="Monthly EMI" value={formatINR(totals.emi)} emphasis />
                </div>
                <Stat label="Principal" value={formatINR(values.amount)} swatch={c.c1} />
                <Stat label="Total interest" value={formatINR(totals.totalInterest)} swatch={c.c2} sub={`${Math.round(interestShare)}% of everything you pay`} />
                <Stat label="Total payable" value={formatINR(totals.totalPayable)} />
              </dl>
            </div>
            <div className="mt-6 border-t border-line pt-5">
              <CalcActions explanation={explanation} />
            </div>
          </Panel>
          <Panel title="Principal and interest by year">
            <YearlyBars years={years} />
          </Panel>
          <Panel title="Repayment schedule">
            <ScheduleTable years={years} schedule={schedule} />
          </Panel>
        </>
      }
    />
  );
}

export function EmiCalculatorFromUrl() {
  return <EmiCalculator initial={useInitialParams()} />;
}

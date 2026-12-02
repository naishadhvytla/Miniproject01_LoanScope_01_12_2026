"use client";

import { useMemo } from "react";
import { RupeeLineChart } from "@/components/charts/line-chart";
import { amortisationSchedule, monthlyRate, prepayment } from "@/lib/finance";
import { formatINR, formatLakhCrore, formatPercent, formatTenure } from "@/lib/format/inr";
import { CalcActions } from "../calc-actions";
import { CalcGrid, Panel } from "../calc-layout";
import { SliderField } from "../slider-field";
import { Stat } from "../stat";
import { useCalculatorState } from "../use-calculator-state";
import { useInitialParams } from "../use-initial-params";

export const prepaymentFields = {
  amount: { default: 3_000_000, min: 100_000, max: 50_000_000, step: 50_000 },
  rate: { default: 8.5, min: 1, max: 30, step: 0.05 },
  months: { default: 240, min: 12, max: 360, step: 12 },
  paid: { default: 24, min: 0, max: 359, step: 1 },
  lump: { default: 200_000, min: 0, max: 20_000_000, step: 10_000 },
  charge: { default: 0, min: 0, max: 5, step: 0.5 },
};

/** Balance path month by month with a fixed payment (for the chart). */
function balancePath(start: number, ratePct: number, payment: number, fromMonth: number) {
  const r = monthlyRate(ratePct);
  const points: { month: number; balance: number }[] = [];
  let b = start;
  let m = fromMonth;
  while (b > 0.5 && m < 1200) {
    b = Math.max(0, b * (1 + r) - payment);
    m++;
    points.push({ month: m, balance: b });
  }
  return points;
}

export function PrepaymentCalculator({ initial }: { initial: Record<string, string> }) {
  const { values, set } = useCalculatorState(prepaymentFields, initial);
  const paid = Math.min(values.paid, values.months - 1);
  const r = prepayment({ principal: values.amount, annualRatePct: values.rate, months: values.months, paidMonths: paid, lumpSum: values.lump, chargePct: values.charge });

  const chart = useMemo(() => {
    const base = amortisationSchedule(values.amount, values.rate, values.months);
    const after = balancePath(r.outstanding - r.lumpSumApplied, values.rate, r.originalEmi, paid);
    const byMonth = new Map(after.map((p) => [p.month, p.balance]));
    // Sample yearly to keep the chart light.
    return base
      .filter((row) => row.month % 12 === 0 || row.month === values.months)
      .map((row) => ({
        month: row.month,
        withoutPrepayment: row.closing,
        withPrepayment: row.month <= paid ? row.closing : (byMonth.get(row.month) ?? 0),
      }));
  }, [values, r.outstanding, r.lumpSumApplied, r.originalEmi, paid]);

  const monthsSaved = values.months - paid - r.reduceTenure.remainingMonths;
  const explanation = [
    `After ${paid} EMIs you still owe ${formatINR(r.outstanding)}. Paying ${formatINR(r.lumpSumApplied)} extra now leaves ${formatINR(r.outstanding - r.lumpSumApplied)}.`,
    `Keeping the same EMI of ${formatINR(r.originalEmi)} finishes the loan ${formatTenure(Math.max(0, monthsSaved))} early and saves ${formatINR(r.reduceTenure.interestSaved)} in interest.`,
    `Keeping the same end date instead lowers the EMI to ${formatINR(r.reduceEmi.emi)} and saves ${formatINR(r.reduceEmi.interestSaved)}.`,
    "Reducing the tenure almost always saves more. Reduce the EMI if you need monthly breathing room. Floating-rate home loans to individuals carry no prepayment charge under RBI rules.",
  ];

  return (
    <CalcGrid
      inputs={
        <>
          <SliderField label="Original loan amount" unit="rupees" field={prepaymentFields.amount} value={values.amount} onChange={(v) => set("amount", v)} />
          <SliderField label="Interest rate (a year)" unit="percent" field={prepaymentFields.rate} value={values.rate} onChange={(v) => set("rate", v)} />
          <SliderField label="Original tenure" unit="months" field={prepaymentFields.months} value={values.months} onChange={(v) => set("months", v)} hint={formatTenure(values.months)} />
          <SliderField label="EMIs already paid" unit="count" field={{ ...prepaymentFields.paid, max: values.months - 1 }} value={paid} onChange={(v) => set("paid", v)} hint={formatTenure(paid)} />
          <SliderField label="Prepayment now" unit="rupees" field={prepaymentFields.lump} value={values.lump} onChange={(v) => set("lump", v)} />
          <SliderField label="Prepayment charge" unit="percent" field={prepaymentFields.charge} value={values.charge} onChange={(v) => set("charge", v)} hint="0% for floating-rate home loans" />
        </>
      }
      results={
        <>
          <Panel>
            <dl className="grid gap-5 sm:grid-cols-3">
              <Stat label="Outstanding now" value={formatLakhCrore(r.outstanding)} sub={formatINR(r.outstanding)} />
              <Stat label="Current EMI" value={formatINR(r.originalEmi)} />
              <Stat label="Interest left without prepaying" value={formatINR(r.baselineRemainingInterest)} />
            </dl>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border-2 border-teal p-4">
                <p className="font-semibold">Reduce tenure (same EMI)</p>
                <dl className="mt-3 grid gap-3">
                  <Stat label="Interest saved" value={formatINR(r.reduceTenure.interestSaved)} />
                  <Stat label="Finishes" value={`${formatTenure(Math.max(0, monthsSaved))} earlier`} />
                </dl>
              </div>
              <div className="rounded-lg border border-line p-4">
                <p className="font-semibold">Reduce EMI (same end date)</p>
                <dl className="mt-3 grid gap-3">
                  <Stat label="Interest saved" value={formatINR(r.reduceEmi.interestSaved)} />
                  <Stat label="New EMI" value={formatINR(r.reduceEmi.emi)} sub={`${formatINR(r.originalEmi - r.reduceEmi.emi)} less a month`} />
                </dl>
              </div>
            </div>
            {r.charge > 0 && <p className="mt-3 text-sm text-muted-foreground">Savings are after the prepayment charge of {formatINR(r.charge)} ({formatPercent(values.charge)}).</p>}
            <div className="mt-6 border-t border-line pt-5">
              <CalcActions explanation={explanation} />
            </div>
          </Panel>
          <Panel title="Loan balance over time">
            <RupeeLineChart
              data={chart}
              xKey="month"
              xLabel={(m) => `Year ${Math.ceil(m / 12)}`}
              series={[
                { key: "withoutPrepayment", label: "Without prepayment", color: "c3", dashed: true },
                { key: "withPrepayment", label: "With prepayment (same EMI)", color: "c1" },
              ]}
              ariaLabel={`Loan balance with and without the prepayment. With it, the loan ends ${formatTenure(Math.max(0, monthsSaved))} earlier.`}
            />
          </Panel>
        </>
      }
    />
  );
}

export function PrepaymentCalculatorFromUrl() {
  return <PrepaymentCalculator initial={useInitialParams()} />;
}

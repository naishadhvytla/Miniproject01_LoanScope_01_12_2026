"use client";

import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { safeLoan, ZONE_LIMITS, type ComfortZone } from "@/lib/finance";
import { formatINR, formatLakhCrore, formatPercent, formatRatioPercent, formatTenure } from "@/lib/format/inr";
import { cn } from "@/lib/utils";
import { CalcActions } from "../calc-actions";
import { CalcGrid, Panel } from "../calc-layout";
import { SliderField } from "../slider-field";
import { Stat } from "../stat";
import { useCalculatorState } from "../use-calculator-state";
import { useInitialParams } from "../use-initial-params";

export const safeLoanFields = {
  income: { default: 75_000, min: 5_000, max: 2_000_000, step: 1_000 },
  other: { default: 0, min: 0, max: 1_000_000, step: 1_000 },
  expenses: { default: 30_000, min: 0, max: 2_000_000, step: 1_000 },
  emis: { default: 5_000, min: 0, max: 1_000_000, step: 500 },
  rate: { default: 11, min: 1, max: 30, step: 0.05 },
  months: { default: 60, min: 6, max: 360, step: 6 },
  foir: { default: 40, min: 20, max: 65, step: 1 },
};

const zoneStyle: Record<ComfortZone, { label: string; bar: string; text: string; note: string }> = {
  safe: { label: "Safe", bar: "bg-teal", text: "text-accent", note: `All EMIs within ${formatRatioPercent(ZONE_LIMITS.safe)} of income` },
  stretch: { label: "Stretch", bar: "bg-gold", text: "text-gold-text", note: `Up to ${formatRatioPercent(ZONE_LIMITS.stretch)}: possible, but little room for surprises` },
  risky: { label: "Risky", bar: "bg-danger", text: "text-danger", note: "Above 55%: most lenders decline, and a missed EMI becomes likely" },
};

export function SafeLoanCalculator({ initial }: { initial: Record<string, string> }) {
  const { values, set } = useCalculatorState(safeLoanFields, initial);
  const r = safeLoan({
    monthlyIncome: values.income,
    otherIncome: values.other,
    monthlyExpenses: values.expenses,
    existingEmis: values.emis,
    annualRatePct: values.rate,
    months: values.months,
    targetFoir: values.foir / 100,
  });

  const explanation = [
    `With ${formatINR(r.totalIncome)} coming in each month and ${formatINR(values.emis)} already going to EMIs, your current EMIs take ${formatRatioPercent(r.currentFoir)} of income.`,
    r.safeEmi > 0
      ? `Keeping all EMIs within ${values.foir}% of income leaves room for a new EMI of about ${formatINR(r.safeEmi)}. At ${formatPercent(values.rate)} for ${formatTenure(values.months)} that repays a loan of about ${formatLakhCrore(r.safeAmount)}.`
      : "Right now there is no room for a new EMI without stretching your budget.",
    r.limitedBy === "budget"
      ? "Your household expenses, not the FOIR target, are the tighter limit here. We also keep 10% of income aside as a buffer."
      : r.limitedBy === "foir"
        ? "The FOIR target is the tighter limit. Lenders use the same ratio, so staying under it improves approval chances."
        : "Reducing existing EMIs or expenses is the quickest way to create room.",
    "This is indicative. Your real eligibility also depends on your credit report.",
  ];

  return (
    <CalcGrid
      inputs={
        <>
          <SliderField label="Monthly take-home income" unit="rupees" field={safeLoanFields.income} value={values.income} onChange={(v) => set("income", v)} />
          <SliderField label="Other monthly income" unit="rupees" field={safeLoanFields.other} value={values.other} onChange={(v) => set("other", v)} />
          <SliderField label="Monthly expenses (excluding EMIs)" unit="rupees" field={safeLoanFields.expenses} value={values.expenses} onChange={(v) => set("expenses", v)} />
          <SliderField label="EMIs you pay now" unit="rupees" field={safeLoanFields.emis} value={values.emis} onChange={(v) => set("emis", v)} />
          <SliderField label="Interest rate (a year)" unit="percent" field={safeLoanFields.rate} value={values.rate} onChange={(v) => set("rate", v)} />
          <SliderField label="Tenure" unit="months" field={safeLoanFields.months} value={values.months} onChange={(v) => set("months", v)} hint={formatTenure(values.months)} />
          <SliderField label="Target FOIR (all EMIs ÷ income)" unit="percent" field={safeLoanFields.foir} value={values.foir} onChange={(v) => set("foir", v)} hint="40% is comfortable; most lenders cap at 50–60%" />
        </>
      }
      results={
        <>
          <Alert tone="info" title="Indicative only">
            Real eligibility needs your credit report.{" "}
            <Link href="/credit-report/upload" className="font-medium text-accent underline">
              Upload it to check
            </Link>
            .
          </Alert>
          <Panel>
            <dl className="grid gap-5 sm:grid-cols-2">
              <Stat label="Safe new EMI" value={formatINR(r.safeEmi)} emphasis />
              <Stat label="Safe loan amount" value={formatLakhCrore(r.safeAmount)} emphasis sub={formatINR(r.safeAmount)} />
              <Stat label="EMIs as share of income today" value={formatRatioPercent(r.currentFoir)} />
              <Stat
                label="Limited by"
                value={r.limitedBy === "foir" ? "FOIR target" : r.limitedBy === "budget" ? "Your expenses" : "No room yet"}
                sub={`FOIR allows ${formatINR(r.maxEmiByFoir)}; budget allows ${formatINR(r.maxEmiByBudget)}`}
              />
            </dl>
            <div className="mt-6 border-t border-line pt-5">
              <CalcActions explanation={explanation} />
            </div>
          </Panel>
          <Panel title="Comfort zones">
            <ul className="grid gap-4">
              {r.zones.map((z) => {
                const s = zoneStyle[z.zone];
                const max = Math.max(...r.zones.map((x) => x.amount), 1);
                return (
                  <li key={z.zone} className="grid gap-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className={cn("font-semibold", s.text)}>{s.label}</span>
                      <span className="tabular-nums">
                        EMI up to {formatINR(z.emi)}, loan up to <strong>{formatLakhCrore(z.amount)}</strong>
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-muted" aria-hidden="true">
                      <div className={cn("h-full rounded-full", s.bar)} style={{ width: `${(z.amount / max) * 100}%` }} />
                    </div>
                    <p className="text-xs text-muted-foreground">{s.note}</p>
                  </li>
                );
              })}
            </ul>
            <Link href="/credit-report/upload" className={cn(buttonVariants({ size: "sm" }), "mt-6")}>
              Check real eligibility
            </Link>
          </Panel>
        </>
      }
    />
  );
}

export function SafeLoanCalculatorFromUrl() {
  return <SafeLoanCalculator initial={useInitialParams()} />;
}

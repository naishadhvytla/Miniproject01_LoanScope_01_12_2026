"use client";

import { homeAffordability } from "@/lib/finance";
import { formatINR, formatLakhCrore, formatPercent, formatRatioPercent, formatTenure } from "@/lib/format/inr";
import { cn } from "@/lib/utils";
import { CalcActions } from "../calc-actions";
import { CalcGrid, Panel } from "../calc-layout";
import { SliderField } from "../slider-field";
import { Stat } from "../stat";
import { useCalculatorState } from "../use-calculator-state";
import { useInitialParams } from "../use-initial-params";

export const homeFields = {
  price: { default: 6_000_000, min: 500_000, max: 200_000_000, step: 50_000 },
  down: { default: 1_200_000, min: 0, max: 200_000_000, step: 50_000 },
  income: { default: 120_000, min: 10_000, max: 5_000_000, step: 1_000 },
  emis: { default: 0, min: 0, max: 2_000_000, step: 500 },
  rate: { default: 8.5, min: 5, max: 15, step: 0.05 },
  months: { default: 240, min: 60, max: 360, step: 12 },
  foir: { default: 50, min: 30, max: 65, step: 1 },
};

const limitText = {
  need: "You are borrowing only what you need. Every limit has room to spare.",
  ltv: "RBI loan-to-value limits cap the loan. A bigger down payment is the only way past this.",
  income: "Your income caps the loan. A longer tenure, a co-applicant or fewer existing EMIs would raise it.",
};

export function HomeAffordabilityCalculator({ initial }: { initial: Record<string, string> }) {
  const { values, set } = useCalculatorState(homeFields, initial);
  const down = Math.min(values.down, values.price);
  const r = homeAffordability({
    propertyPrice: values.price,
    downPayment: down,
    monthlyIncome: values.income,
    existingEmis: values.emis,
    annualRatePct: values.rate,
    months: values.months,
    targetFoir: values.foir / 100,
  });
  const caps = [
    { key: "need", label: "What you need (price − down payment)", value: r.needed },
    { key: "ltv", label: "RBI loan-to-value limit", value: r.ltvCap },
    { key: "income", label: `What your income supports at ${values.foir}% FOIR`, value: r.incomeCap },
  ] as const;
  const max = Math.max(...caps.map((c) => c.value), 1);

  const explanation = [
    `For a ${formatLakhCrore(values.price)} home with ${formatLakhCrore(down)} down, you need a loan of ${formatLakhCrore(r.needed)}.`,
    `RBI rules allow up to ${formatLakhCrore(r.ltvCap)} on this property, and your income supports about ${formatLakhCrore(r.incomeCap)} at ${formatPercent(values.rate)} over ${formatTenure(values.months)}.`,
    r.shortfall > 0
      ? `So the loan is ${formatLakhCrore(r.loan)}, leaving a gap of ${formatINR(r.shortfall)} to cover from savings. ${limitText[r.limitedBy]}`
      : `The full ${formatLakhCrore(r.loan)} fits, with an EMI of ${formatINR(r.emi)}. ${limitText.need}`,
    "Remember stamp duty and registration (about 5–8% of the price in most states) are paid on top and cannot be financed.",
  ];

  return (
    <CalcGrid
      inputs={
        <>
          <SliderField label="Property price" unit="rupees" field={homeFields.price} value={values.price} onChange={(v) => set("price", v)} />
          <SliderField label="Down payment" unit="rupees" field={{ ...homeFields.down, max: values.price }} value={down} onChange={(v) => set("down", v)} hint={`${formatLakhCrore(down)} (${formatRatioPercent(values.price ? down / values.price : 0)} of price)`} />
          <SliderField label="Monthly take-home income" unit="rupees" field={homeFields.income} value={values.income} onChange={(v) => set("income", v)} />
          <SliderField label="EMIs you pay now" unit="rupees" field={homeFields.emis} value={values.emis} onChange={(v) => set("emis", v)} />
          <SliderField label="Interest rate (a year)" unit="percent" field={homeFields.rate} value={values.rate} onChange={(v) => set("rate", v)} />
          <SliderField label="Tenure" unit="months" field={homeFields.months} value={values.months} onChange={(v) => set("months", v)} hint={formatTenure(values.months)} />
          <SliderField label="Target FOIR" unit="percent" field={homeFields.foir} value={values.foir} onChange={(v) => set("foir", v)} hint="Home loan lenders allow up to about 60%" />
        </>
      }
      results={
        <>
          <Panel>
            <dl className="grid gap-5 sm:grid-cols-2">
              <Stat label="Home loan you can get" value={formatLakhCrore(r.loan)} sub={formatINR(r.loan)} emphasis />
              <Stat label="EMI" value={formatINR(r.emi)} emphasis />
              <Stat label="Loan-to-value" value={formatRatioPercent(r.ltv)} />
              <Stat label={r.shortfall > 0 ? "Gap to fund yourself" : "Gap"} value={r.shortfall > 0 ? formatINR(r.shortfall) : "None"} />
            </dl>
            <div className="mt-6 border-t border-line pt-5">
              <CalcActions explanation={explanation} />
            </div>
          </Panel>
          <Panel title="What limits the loan">
            <ul className="grid gap-4">
              {caps.map((c) => (
                <li key={c.key} className="grid gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className={cn(c.key === r.limitedBy && "font-semibold")}>
                      {c.label}
                      {c.key === r.limitedBy && <span className="ml-2 rounded-full bg-gold-soft px-2 py-0.5 text-xs font-medium text-gold-text">Limiting</span>}
                    </span>
                    <span className="font-medium tabular-nums">{formatLakhCrore(c.value)}</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-muted" aria-hidden="true">
                    <div className={cn("h-full rounded-full", c.key === r.limitedBy ? "bg-gold" : "bg-teal")} style={{ width: `${(c.value / max) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-muted-foreground">{limitText[r.limitedBy]}</p>
          </Panel>
        </>
      }
    />
  );
}

export function HomeAffordabilityCalculatorFromUrl() {
  return <HomeAffordabilityCalculator initial={useInitialParams()} />;
}

"use client";

import { Alert } from "@/components/ui/alert";
import { Select } from "@/components/ui/input";
import { taxBenefit } from "@/lib/finance";
import { formatINR } from "@/lib/format/inr";
import { CalcActions } from "../calc-actions";
import { CalcGrid, Panel } from "../calc-layout";
import { NumberBox } from "../number-box";
import { Stat } from "../stat";
import { useCalculatorState } from "../use-calculator-state";
import { useInitialParams } from "../use-initial-params";

// Choices are stored as numbers so they fit the shareable-link format.
export const taxFields = {
  type: { default: 0, min: 0, max: 1, step: 1 }, // 0 home, 1 education
  regime: { default: 0, min: 0, max: 1, step: 1 }, // 0 old, 1 new
  interest: { default: 250_000, min: 0, max: 10_000_000, step: 1_000 },
  principal: { default: 120_000, min: 0, max: 10_000_000, step: 1_000 },
  slab: { default: 30, min: 0, max: 30, step: 5 },
  other80c: { default: 50_000, min: 0, max: 150_000, step: 1_000 },
};

export function TaxBenefitCalculator({ initial }: { initial: Record<string, string> }) {
  const { values, set } = useCalculatorState(taxFields, initial);
  const loanType = values.type === 1 ? "education" : "home";
  const regime = values.regime === 1 ? "new" : "old";
  const r = taxBenefit({
    loanType,
    regime,
    interestPaidInYear: values.interest,
    principalPaidInYear: values.principal,
    slabRatePct: values.slab,
    other80C: values.other80c,
  });

  const explanation =
    regime === "new"
      ? ["Under the new tax regime these loan deductions are not available, so the tax saving is zero. Compare both regimes before choosing."]
      : [
          ...r.lines.map((l) => `Section ${l.section}: you can deduct ${formatINR(l.deduction)} (${l.note.toLowerCase()}).`),
          `Total deduction ${formatINR(r.totalDeduction)}. At a ${values.slab}% slab plus 4% cess that saves about ${formatINR(r.taxSaved)} in tax this year.`,
          "This is indicative. Your actual saving depends on your full income and other deductions.",
        ];

  return (
    <CalcGrid
      inputs={
        <>
          <div className="grid gap-1.5">
            <label htmlFor="tax-type" className="text-sm font-medium">Loan type</label>
            <Select id="tax-type" value={values.type} onChange={(e) => set("type", Number(e.target.value))}>
              <option value={0}>Home loan (self-occupied)</option>
              <option value={1}>Education loan</option>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="tax-regime" className="text-sm font-medium">Tax regime</label>
            <Select id="tax-regime" value={values.regime} onChange={(e) => set("regime", Number(e.target.value))}>
              <option value={0}>Old regime</option>
              <option value={1}>New regime</option>
            </Select>
          </div>
          <NumberBox label="Interest paid this year" prefix="₹" value={values.interest} onChange={(v) => set("interest", v)} />
          {loanType === "home" && (
            <>
              <NumberBox label="Principal repaid this year" prefix="₹" value={values.principal} onChange={(v) => set("principal", v)} />
              <NumberBox label="80C already used (PF, insurance, ELSS)" prefix="₹" value={values.other80c} onChange={(v) => set("other80c", v)} />
            </>
          )}
          <div className="grid gap-1.5">
            <label htmlFor="tax-slab" className="text-sm font-medium">Your income tax slab</label>
            <Select id="tax-slab" value={values.slab} onChange={(e) => set("slab", Number(e.target.value))}>
              {[0, 5, 10, 15, 20, 25, 30].map((s) => (
                <option key={s} value={s}>{s}%</option>
              ))}
            </Select>
          </div>
        </>
      }
      results={
        <>
          {r.note && <Alert tone="warning" title="No deduction in the new regime">{r.note}</Alert>}
          <Panel>
            <dl className="grid gap-5 sm:grid-cols-2">
              <Stat label="Estimated tax saved this year" value={formatINR(r.taxSaved)} emphasis />
              <Stat label="Total deduction" value={formatINR(r.totalDeduction)} />
            </dl>
            {r.lines.length > 0 && (
              <table className="mt-6 w-full text-sm tabular-nums">
                <caption className="sr-only">Deductions by section</caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">Section</th>
                    <th scope="col" className="py-2 pr-3 font-medium">What it covers</th>
                    <th scope="col" className="py-2 text-right font-medium">Deduction</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((l) => (
                    <tr key={l.section} className="border-b border-line">
                      <th scope="row" className="py-2 pr-3 text-left font-medium">{l.section}</th>
                      <td className="py-2 pr-3 text-muted-foreground">{l.note}</td>
                      <td className="py-2 text-right">{formatINR(l.deduction)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="mt-6 border-t border-line pt-5">
              <CalcActions explanation={explanation} />
            </div>
          </Panel>
          <p className="text-xs text-muted-foreground">
            Indicative only, based on the Income Tax Act, 1961 as commonly applied. Tax rules change; check with a tax
            adviser before filing.
          </p>
        </>
      }
    />
  );
}

export function TaxBenefitCalculatorFromUrl() {
  return <TaxBenefitCalculator initial={useInitialParams()} />;
}

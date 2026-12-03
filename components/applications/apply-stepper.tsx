"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { PURPOSES, purposeLabels, RELATIONS } from "@/lib/applications/schema";
import { loanTerms, maxLtvFor } from "@/lib/applications/terms";
import { formatINR, formatTenure } from "@/lib/format/inr";

type Props = {
  slug: string;
  productName: string;
  minAmount: number;
  maxAmount: number;
  safeAmount: number;
  minTenure: number;
  maxTenure: number;
  rate: number;
  feePct: number;
  secured: boolean;
  collateralType: string | null;
  maxLtv: number | null;
  ltvSlabs?: { up_to: number | null; max_ltv: number }[];
  defaults: { amount: number; tenure: number; purpose?: string; coApplicant?: { name: string; relation: string; monthlyIncome: number } | null; collateral?: { type: string; estimatedValue: number; description?: string } | null };
};

const STEPS = ["Amount", "Details", "Review"] as const;
const num = (v: string) => Number(v.replace(/[,\s₹]/g, ""));

/** Three-step application (PRD §8): amount & tenure → purpose, co-applicant, collateral → review & submit. */
export function ApplyStepper(props: Props) {
  const router = useRouter();
  const limit = Math.min(props.maxAmount, Math.floor(props.safeAmount));
  const [step, setStep] = useState(0);
  const [amount, setAmount] = useState(String(Math.min(props.defaults.amount, limit)));
  const [tenure, setTenure] = useState(String(props.defaults.tenure));
  const [purpose, setPurpose] = useState(props.defaults.purpose ?? "");
  const [purposeNote, setPurposeNote] = useState("");
  const [withCo, setWithCo] = useState(Boolean(props.defaults.coApplicant));
  const [coName, setCoName] = useState(props.defaults.coApplicant?.name ?? "");
  const [coRelation, setCoRelation] = useState(props.defaults.coApplicant?.relation ?? "spouse");
  const [coIncome, setCoIncome] = useState(String(props.defaults.coApplicant?.monthlyIncome ?? ""));
  const [colValue, setColValue] = useState(String(props.defaults.collateral?.estimatedValue ?? ""));
  const [colDesc, setColDesc] = useState(props.defaults.collateral?.description ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{ message: string; conditions?: { text: string }[] } | null>(null);
  const [busy, setBusy] = useState<"draft" | "submit" | null>(null);
  const [saved, setSaved] = useState(false);

  const a = num(amount);
  const t = Number(tenure);
  const terms = useMemo(
    () => (a > 0 && t > 0 ? loanTerms(a, props.rate, t, props.feePct) : null),
    [a, t, props.rate, props.feePct],
  );

  function validate(upTo: number): boolean {
    const e: Record<string, string> = {};
    if (upTo >= 0) {
      if (!Number.isFinite(a) || a < props.minAmount || a > limit) e.amount = `Enter ${formatINR(props.minAmount)} – ${formatINR(limit)}.`;
      if (!Number.isInteger(t) || t < props.minTenure || t > props.maxTenure) e.tenure = `Enter ${props.minTenure}–${props.maxTenure} months.`;
    }
    if (upTo >= 1) {
      if (!purpose) e.purpose = "Choose what the loan is for.";
      if (withCo) {
        if (coName.trim().length < 2) e.coName = "Enter the co-applicant's name.";
        if (!(num(coIncome) >= 0) || coIncome.trim() === "") e.coIncome = "Enter their monthly income (0 if none).";
      }
      if (props.secured) {
        const v = num(colValue);
        const ltv = maxLtvFor(a, { max_ltv: props.maxLtv, ltv_slabs: props.ltvSlabs });
        if (!(v > 0)) e.colValue = "Enter the estimated value.";
        else if (ltv !== null && a > v * ltv) e.colValue = `The loan can be at most ${Math.round(ltv * 100)}% of the value: ${formatINR(v * ltv)}.`;
      }
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function save(action: "draft" | "submit") {
    if (!validate(action === "submit" ? 1 : 0)) return;
    setBusy(action);
    setFormError(null);
    const res = await fetch("/api/applications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        productSlug: props.slug,
        amount: a,
        tenureMonths: t,
        purpose: purpose || "other",
        purposeNote: purposeNote || undefined,
        coApplicant: withCo ? { name: coName, relation: coRelation, monthlyIncome: num(coIncome) } : null,
        collateral: props.secured ? { type: props.collateralType ?? "collateral", estimatedValue: num(colValue), description: colDesc || undefined } : null,
        action,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string; details?: { conditions?: { text: string }[] } };
    setBusy(null);
    if (!res.ok) {
      setFormError({ message: body.error ?? "Could not save.", conditions: body.details?.conditions });
      return;
    }
    if (action === "submit") {
      router.push(`/my-loans/${body.id}?submitted=1`);
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="grid gap-8">
      <ol className="flex gap-2 text-sm" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label} className="flex-1" aria-current={i === step ? "step" : undefined}>
            <div className={`h-1.5 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`} />
            <span className={`mt-2 block ${i === step ? "font-medium" : "text-muted-foreground"}`}>
              {i + 1}. {label}
            </span>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="grid gap-5">
          <h2 className="text-xl font-semibold">How much, and for how long?</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="amount" label="Loan amount (₹)" hint={`Up to ${formatINR(limit)} — your safe amount for this loan.`} error={errors.amount}>
              <Input {...fieldAria("amount", errors.amount, true)} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field id="tenure" label="Tenure (months)" hint={`${formatTenure(props.minTenure)} – ${formatTenure(props.maxTenure)}`} error={errors.tenure}>
              <Input {...fieldAria("tenure", errors.tenure, true)} inputMode="numeric" value={tenure} onChange={(e) => setTenure(e.target.value)} />
            </Field>
          </div>
          {terms && (
            <p className="rounded-lg bg-rail p-4 text-sm">
              EMI about <strong>{formatINR(Math.round(terms.emi))}</strong> a month at {props.rate.toFixed(2)}% a year.
            </p>
          )}
        </section>
      )}

      {step === 1 && (
        <section className="grid gap-5">
          <h2 className="text-xl font-semibold">A few details</h2>
          <Field id="purpose" label="What is the loan for?" error={errors.purpose}>
            <Select {...fieldAria("purpose", errors.purpose)} value={purpose} onChange={(e) => setPurpose(e.target.value)}>
              <option value="">Choose…</option>
              {PURPOSES.map((p) => (
                <option key={p} value={p}>
                  {purposeLabels[p]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="purpose_note" label="Anything the lender should know?" optional>
            <Input {...fieldAria("purpose_note")} value={purposeNote} maxLength={300} onChange={(e) => setPurposeNote(e.target.value)} />
          </Field>

          <label className="flex items-center gap-3">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={withCo} onChange={(e) => setWithCo(e.target.checked)} />
            <span>Add a co-applicant (spouse or family member with income)</span>
          </label>
          {withCo && (
            <div className="grid gap-5 rounded-lg border border-line p-4 sm:grid-cols-3">
              <Field id="co_name" label="Co-applicant's name" error={errors.coName}>
                <Input {...fieldAria("co_name", errors.coName)} value={coName} onChange={(e) => setCoName(e.target.value)} />
              </Field>
              <Field id="co_relation" label="Relation">
                <Select {...fieldAria("co_relation")} value={coRelation} onChange={(e) => setCoRelation(e.target.value)}>
                  {RELATIONS.map((r) => (
                    <option key={r} value={r} className="capitalize">
                      {r}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="co_income" label="Their monthly income (₹)" error={errors.coIncome}>
                <Input {...fieldAria("co_income", errors.coIncome)} inputMode="numeric" value={coIncome} onChange={(e) => setCoIncome(e.target.value)} />
              </Field>
            </div>
          )}

          {props.secured && (
            <div className="grid gap-5 rounded-lg border border-line p-4 sm:grid-cols-2">
              <p className="text-sm text-muted-foreground sm:col-span-2">
                This loan is secured by {(props.collateralType ?? "collateral").replaceAll("_", " ")}. The lender values it before disbursal.
              </p>
              <Field id="col_value" label="Estimated value (₹)" error={errors.colValue}>
                <Input {...fieldAria("col_value", errors.colValue)} inputMode="numeric" value={colValue} onChange={(e) => setColValue(e.target.value)} />
              </Field>
              <Field id="col_desc" label="Short description" optional>
                <Input {...fieldAria("col_desc")} value={colDesc} maxLength={300} onChange={(e) => setColDesc(e.target.value)} />
              </Field>
            </div>
          )}
        </section>
      )}

      {step === 2 && terms && (
        <section className="grid gap-5">
          <h2 className="text-xl font-semibold">Review before you submit</h2>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Summary label="Loan" value={`${formatINR(a)} for ${formatTenure(t)}`} />
            <Summary label="EMI" value={formatINR(Math.round(terms.emi))} />
            <Summary label="Interest rate" value={`${props.rate.toFixed(2)}% a year`} />
            <Summary label="Total interest" value={formatINR(Math.round(terms.totalInterest))} />
            <Summary label="Processing fee (incl. GST)" value={formatINR(Math.round(terms.processingFee))} />
            <Summary label="APR (true yearly cost)" value={`${terms.apr.toFixed(2)}%`} />
            <Summary label="First EMI" value={new Date(`${terms.firstEmiDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })} />
            <Summary label="Purpose" value={purposeLabels[purpose as keyof typeof purposeLabels] ?? "—"} />
            <Summary label="Co-applicant" value={withCo ? `${coName} (${coRelation})` : "None"} />
          </dl>
          <div className="relative overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[32rem] text-sm">
              <caption className="sr-only">First six months of the repayment schedule</caption>
              <thead className="bg-rail text-left">
                <tr>
                  <th scope="col" className="p-3">Month</th>
                  <th scope="col" className="p-3 text-right">EMI</th>
                  <th scope="col" className="p-3 text-right">Principal</th>
                  <th scope="col" className="p-3 text-right">Interest</th>
                  <th scope="col" className="p-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {terms.preview.map((r) => (
                  <tr key={r.month} className="border-t border-line">
                    <th scope="row" className="p-3 text-left font-normal">
                      {new Date(`${r.dueDate}T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                    </th>
                    <td className="p-3 text-right tabular-nums">{formatINR(Math.round(r.emi))}</td>
                    <td className="p-3 text-right tabular-nums">{formatINR(Math.round(r.principal))}</td>
                    <td className="p-3 text-right tabular-nums">{formatINR(Math.round(r.interest))}</td>
                    <td className="p-3 text-right tabular-nums">{formatINR(Math.round(r.closing))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Indicative terms. The lender confirms the final rate and fees after reviewing your application. Submitting does not affect your credit
            score; the lender may check it before deciding.
          </p>
        </section>
      )}

      {formError && (
        <Alert tone="error" title={formError.message}>
          {formError.conditions && formError.conditions.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {formError.conditions.map((c, i) => (
                <li key={i}>{c.text}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      {saved && <Alert tone="success">Draft saved. You can come back and finish it any time.</Alert>}

      <div className="flex flex-wrap gap-3">
        {step > 0 && (
          <Button variant="secondary" onClick={() => setStep(step - 1)}>
            Back
          </Button>
        )}
        {step < 2 ? (
          <Button
            onClick={() => {
              if (validate(step)) setStep(step + 1);
            }}
          >
            Continue
          </Button>
        ) : (
          <Button onClick={() => save("submit")} disabled={busy !== null}>
            {busy === "submit" ? "Submitting…" : "Submit application"}
          </Button>
        )}
        <Button variant="ghost" onClick={() => save("draft")} disabled={busy !== null}>
          {busy === "draft" ? "Saving…" : "Save as draft"}
        </Button>
      </div>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium tabular-nums">{value}</dd>
    </div>
  );
}

"use client";

import { saveFinancials } from "@/app/(account)/profile/actions";
import { Field, fieldAria } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { formatINR } from "@/lib/format/inr";
import { financialsSchema, type FinancialsInput } from "@/lib/profile/schema";
import { SaveBar } from "./section";
import { useSectionForm } from "./use-section-form";

function RupeeInput(props: React.ComponentProps<typeof Input>) {
  return (
    <div className="flex">
      <span className="inline-flex items-center rounded-l-lg border border-r-0 border-line-strong bg-muted px-3 text-sm text-muted-foreground" aria-hidden="true">
        ₹
      </span>
      <Input type="number" min={0} step={100} inputMode="numeric" className="rounded-l-none" {...props} />
    </div>
  );
}

export function FinancialsForm({ defaults, emisFromReport }: { defaults: FinancialsInput; emisFromReport: number | null }) {
  const { form, onSubmit, pending, status, errorOf } = useSectionForm(financialsSchema, defaults, saveFinancials);
  const { register, watch } = form;
  const income = Number(watch("monthly_income")) || 0;
  const emis = Number(watch("existing_emis")) || 0;
  const foir = income > 0 ? Math.round((emis / income) * 100) : null;

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="monthly_income" label="Monthly take-home income" hint="Net salary or average monthly business income after tax." error={errorOf("monthly_income")}>
          <RupeeInput {...register("monthly_income")} {...fieldAria("monthly_income", errorOf("monthly_income"), true)} />
        </Field>
        <Field id="other_income" label="Other monthly income" optional hint="Rent, interest, pension." error={errorOf("other_income")}>
          <RupeeInput {...register("other_income")} {...fieldAria("other_income", errorOf("other_income"), true)} />
        </Field>
        <Field id="monthly_expenses" label="Monthly household expenses" hint="Rent, bills, groceries, school fees. Leave out EMIs." error={errorOf("monthly_expenses")}>
          <RupeeInput {...register("monthly_expenses")} {...fieldAria("monthly_expenses", errorOf("monthly_expenses"), true)} />
        </Field>
        <Field
          id="existing_emis"
          label="EMIs you pay now"
          hint={
            emisFromReport !== null
              ? `Your credit report shows ${formatINR(emisFromReport)} a month. Change it only if that is out of date.`
              : "Total of all loan EMIs. Filled in from your credit report once you upload it."
          }
          error={errorOf("existing_emis")}
        >
          <RupeeInput {...register("existing_emis")} {...fieldAria("existing_emis", errorOf("existing_emis"), true)} />
        </Field>
        <Field id="dependants" label="Dependants" hint="People who rely on your income." error={errorOf("dependants")}>
          <Input type="number" min={0} max={20} inputMode="numeric" {...register("dependants")} {...fieldAria("dependants", errorOf("dependants"), true)} />
        </Field>
        <Field id="residence_type" label="Where you live" error={errorOf("residence_type")}>
          <Select {...register("residence_type")} {...fieldAria("residence_type", errorOf("residence_type"))}>
            <option value="">Choose…</option>
            <option value="owned">Own home</option>
            <option value="rented">Rented</option>
            <option value="family">With family</option>
          </Select>
        </Field>
      </div>
      {foir !== null && (
        <p className="mt-5 text-sm text-muted-foreground">
          Your EMIs take <strong className="font-semibold text-foreground">{foir}%</strong> of your income today. Most
          lenders want all EMIs, including a new loan, below 50–60%.
        </p>
      )}
      <SaveBar pending={pending} dirty={form.formState.isDirty} status={status} label="Save financials" />
    </form>
  );
}

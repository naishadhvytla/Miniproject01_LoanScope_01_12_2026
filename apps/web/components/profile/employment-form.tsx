"use client";

import { saveEmployment } from "@/app/(account)/profile/actions";
import { Field, fieldAria } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { employmentTypeLabels, employmentTypes } from "@/lib/catalogue/rules";
import { employmentSchema, type EmploymentInput } from "@/lib/profile/schema";
import { SaveBar } from "./section";
import { useSectionForm } from "./use-section-form";

const EARNING = new Set(["salaried", "self_employed_professional", "self_employed_business"]);

export function EmploymentForm({ defaults }: { defaults: EmploymentInput }) {
  const { form, onSubmit, pending, status, errorOf } = useSectionForm(employmentSchema, defaults, saveEmployment);
  const { register, watch } = form;
  const type = watch("employment_type");
  const earning = EARNING.has(type ?? "");
  const business = type === "self_employed_business";

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="employment_type" label="Employment type" error={errorOf("employment_type")} className="sm:col-span-2">
          <Select {...register("employment_type")} {...fieldAria("employment_type", errorOf("employment_type"))}>
            <option value="">Choose…</option>
            {employmentTypes.map((t) => (
              <option key={t} value={t}>
                {employmentTypeLabels[t]}
              </option>
            ))}
          </Select>
        </Field>
        {earning && (
          <>
            <Field id="employer_name" label={business ? "Business name" : "Employer name"} error={errorOf("employer_name")}>
              <Input {...register("employer_name")} {...fieldAria("employer_name", errorOf("employer_name"))} autoComplete="organization" />
            </Field>
            <Field id="years_in_current_job" label={business ? "Years running this business" : "Years in current job"} error={errorOf("years_in_current_job")}>
              <Input type="number" step="0.5" min={0} max={60} inputMode="decimal" {...register("years_in_current_job")} {...fieldAria("years_in_current_job", errorOf("years_in_current_job"))} />
            </Field>
          </>
        )}
        <Field id="profession" label="Profession" optional hint="For example doctor, chartered accountant, engineer." error={errorOf("profession")}>
          <Input {...register("profession")} {...fieldAria("profession", errorOf("profession"), true)} autoComplete="organization-title" />
        </Field>
        <Field id="total_experience_years" label="Total work experience (years)" optional error={errorOf("total_experience_years")}>
          <Input type="number" step="0.5" min={0} max={60} inputMode="decimal" {...register("total_experience_years")} {...fieldAria("total_experience_years", errorOf("total_experience_years"))} />
        </Field>
      </div>
      <SaveBar pending={pending} dirty={form.formState.isDirty} status={status} label="Save employment" />
    </form>
  );
}

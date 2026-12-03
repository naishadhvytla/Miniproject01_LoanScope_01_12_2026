"use client";

import { savePersonal } from "@/app/(account)/profile/actions";
import { Field, fieldAria } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { INDIAN_STATES } from "@/lib/profile/india";
import { personalSchema, type PersonalInput } from "@/lib/profile/schema";
import { SaveBar } from "./section";
import { useSectionForm } from "./use-section-form";

export function PersonalForm({ defaults }: { defaults: PersonalInput }) {
  const { form, onSubmit, pending, status, errorOf } = useSectionForm(personalSchema, defaults, savePersonal);
  const { register } = form;

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="full_name" label="Full name" hint="Exactly as on your PAN and credit report." error={errorOf("full_name")} className="sm:col-span-2">
          <Input {...register("full_name")} {...fieldAria("full_name", errorOf("full_name"), true)} autoComplete="name" />
        </Field>
        <Field id="dob" label="Date of birth" error={errorOf("dob")}>
          <Input type="date" {...register("dob")} {...fieldAria("dob", errorOf("dob"))} autoComplete="bday" />
        </Field>
        <Field id="gender" label="Gender" optional hint="Only used to check our models treat everyone fairly. Never used to decide." error={errorOf("gender")}>
          <Select {...register("gender")} {...fieldAria("gender", errorOf("gender"), true)}>
            <option value="">Prefer not to say</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field id="phone" label="Mobile number" hint="So lenders can reach you about an application. We never text you." error={errorOf("phone")}>
          <div className="flex">
            <span className="inline-flex items-center rounded-l-lg border border-r-0 border-line-strong bg-muted px-3 text-sm text-muted-foreground">
              +91
            </span>
            <Input {...register("phone")} {...fieldAria("phone", errorOf("phone"))} type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" className="rounded-l-none" />
          </div>
        </Field>
        <Field id="address_line1" label="Address" error={errorOf("address_line1")} className="sm:col-span-2">
          <Input {...register("address_line1")} {...fieldAria("address_line1", errorOf("address_line1"))} autoComplete="address-line1" placeholder="House number, street" />
        </Field>
        <Field id="address_line2" label="Address line 2" optional error={errorOf("address_line2")} className="sm:col-span-2">
          <Input {...register("address_line2")} {...fieldAria("address_line2", errorOf("address_line2"))} autoComplete="address-line2" placeholder="Area, landmark" />
        </Field>
        <Field id="city" label="City" error={errorOf("city")}>
          <Input {...register("city")} {...fieldAria("city", errorOf("city"))} autoComplete="address-level2" />
        </Field>
        <Field id="state" label="State or union territory" error={errorOf("state")}>
          <Select {...register("state")} {...fieldAria("state", errorOf("state"))} autoComplete="address-level1">
            <option value="">Choose…</option>
            {INDIAN_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="pincode" label="PIN code" error={errorOf("pincode")}>
          <Input {...register("pincode")} {...fieldAria("pincode", errorOf("pincode"))} inputMode="numeric" maxLength={6} autoComplete="postal-code" />
        </Field>
      </div>
      <SaveBar pending={pending} dirty={form.formState.isDirty} status={status} label="Save personal details" />
    </form>
  );
}

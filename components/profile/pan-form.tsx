"use client";

import { savePan } from "@/app/(account)/profile/actions";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { panSchema } from "@/lib/profile/schema";
import { SaveBar } from "./section";
import { useSectionForm } from "./use-section-form";

/** PAN entry. The full number goes to the server once and is never stored. */
export function PanForm({ masked }: { masked: string | null }) {
  const { form, onSubmit, pending, status, errorOf } = useSectionForm(panSchema, { pan: "" }, savePan);

  return (
    <form onSubmit={onSubmit} noValidate>
      <Field
        id="pan"
        label={masked ? "Replace PAN" : "PAN"}
        hint={
          masked
            ? `On file: ${masked}. We keep only this masked copy and a one-way hash.`
            : "We keep only a masked copy and a one-way hash, never the full number."
        }
        error={errorOf("pan")}
        className="max-w-sm"
      >
        <Input
          {...form.register("pan")}
          {...fieldAria("pan", errorOf("pan"), true)}
          autoComplete="off"
          spellCheck={false}
          placeholder="ABCDE1234F"
          maxLength={10}
          className="uppercase tracking-wider"
        />
      </Field>
      <SaveBar pending={pending} dirty={form.formState.isDirty} status={status} label="Save PAN" />
    </form>
  );
}

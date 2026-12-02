"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useTransition } from "react";
import { useForm, type DefaultValues, type FieldValues, type Path, type Resolver } from "react-hook-form";
import type { z } from "zod";
import type { ActionResult } from "@/app/(account)/profile/actions";

/**
 * React Hook Form + Zod on the client for instant feedback, then a server
 * action that validates again and saves. Server field errors are mapped
 * back onto the form.
 */
export function useSectionForm<Schema extends z.ZodType<FieldValues, FieldValues>>(
  schema: Schema,
  defaultValues: DefaultValues<z.input<Schema>>,
  action: (input: unknown) => Promise<ActionResult>,
) {
  const form = useForm<z.input<Schema>, unknown, z.output<Schema>>({
    // zodResolver's generics cannot follow a generic schema parameter, so the
    // resolver is typed explicitly here; runtime behaviour is unchanged.
    resolver: zodResolver(schema as never) as unknown as Resolver<z.input<Schema>, unknown, z.output<Schema>>,
    defaultValues,
    mode: "onTouched",
  });
  const [status, setStatus] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  const onSubmit = form.handleSubmit(() => {
    setStatus(null);
    startTransition(async () => {
      // Send the raw form values; the server parses them with the same schema.
      const result = await action(form.getValues());
      setStatus(result);
      if (!result.ok && result.fieldErrors) {
        for (const [field, message] of Object.entries(result.fieldErrors)) {
          form.setError(field as Path<z.input<Schema>>, { message });
        }
      }
      if (result.ok) form.reset(form.getValues());
    });
  });

  const errorOf = (field: string): string | undefined => {
    const err = (form.formState.errors as Record<string, { message?: string } | undefined>)[field];
    return err?.message;
  };

  return { form, onSubmit, pending, status, errorOf };
}

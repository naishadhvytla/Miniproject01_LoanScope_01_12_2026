"use client";

import { useState, useTransition } from "react";
import { deleteAccount } from "@/app/(account)/profile/actions";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button variant="secondary" className="border-danger/40 text-danger hover:bg-danger-soft" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
    );
  }

  return (
    <div className="grid max-w-md gap-4 rounded-lg border border-danger/30 bg-danger-soft p-5">
      <p className="text-sm leading-relaxed">
        This permanently deletes your profile, credit reports, eligibility results, applications and chat history.
        A record that an account was deleted is kept for audit, without your name or contact details. This cannot be undone.
      </p>
      <Field id="confirm" label='Type "DELETE" to confirm' error={error ?? undefined}>
        <Input {...fieldAria("confirm", error ?? undefined)} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          className="bg-danger hover:bg-danger/90"
          disabled={pending || value !== "DELETE"}
          onClick={() =>
            startTransition(async () => {
              const r = await deleteAccount(value);
              if (!r.ok) setError(r.message);
            })
          }
        >
          {pending ? "Deleting…" : "Delete my account permanently"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

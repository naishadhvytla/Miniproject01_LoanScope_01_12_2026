import type { ReactNode } from "react";
import { CircleCheck } from "lucide-react";
import type { ActionResult } from "@/app/(account)/profile/actions";
import { Button } from "@/components/ui/button";

/** A titled profile section with its own save button and status line. */
export function ProfileSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 rounded-xl border border-line bg-surface p-5 sm:p-7">
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {title}
      </h2>
      {description && <p className="mt-1.5 max-w-[65ch] text-sm text-muted-foreground">{description}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export function SaveBar({ pending, dirty, status, label = "Save" }: { pending: boolean; dirty: boolean; status: ActionResult | null; label?: string }) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-line pt-5">
      <Button type="submit" disabled={pending || !dirty}>
        {pending ? "Saving…" : label}
      </Button>
      <p aria-live="polite" className="text-sm">
        {status?.ok && (
          <span className="inline-flex items-center gap-1.5 text-success">
            <CircleCheck className="size-4" aria-hidden="true" />
            {status.message}
          </span>
        )}
        {status && !status.ok && <span className="font-medium text-danger">{status.message}</span>}
      </p>
    </div>
  );
}

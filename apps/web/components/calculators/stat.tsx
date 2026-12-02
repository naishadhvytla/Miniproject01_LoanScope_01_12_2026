import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A labelled result value. `swatch` marks which chart series it matches. */
export function Stat({
  label,
  value,
  sub,
  swatch,
  emphasis = false,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  swatch?: string;
  emphasis?: boolean;
}) {
  return (
    <div>
      <dt className="flex items-center gap-2 text-sm text-muted-foreground">
        {swatch && <span className="size-2.5 rounded-sm" style={{ background: swatch }} aria-hidden="true" />}
        {label}
      </dt>
      <dd className={cn("mt-1 font-display font-semibold tabular-nums", emphasis ? "text-3xl" : "text-xl")}>{value}</dd>
      {sub && <dd className="mt-0.5 text-xs text-muted-foreground">{sub}</dd>}
    </div>
  );
}

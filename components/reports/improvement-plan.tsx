import type { PlanAction } from "@/lib/reports/types";

/** Prioritised actions — a real sequence, so they are numbered. */
export function ImprovementPlan({ actions }: { actions: PlanAction[] }) {
  if (actions.length === 0) {
    return <p className="text-muted-foreground">Nothing urgent to fix. Keep paying on time and keep card use low.</p>;
  }
  return (
    <ol className="grid gap-4">
      {actions.map((a) => (
        <li key={a.priority} className="flex gap-4 rounded-xl border border-line p-5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-navy font-display text-sm font-semibold text-white dark:bg-teal dark:text-navy">
            {a.priority}
          </span>
          <div>
            <p className="font-semibold">{a.action}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{a.why}</p>
            <p className="mt-2 text-sm font-medium text-accent">{a.estimated_effect}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

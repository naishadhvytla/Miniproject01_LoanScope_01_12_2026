import type { FactorCard } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

const statusStyle: Record<FactorCard["status"], { label: string; className: string }> = {
  good: { label: "Good", className: "bg-teal-soft text-accent" },
  fair: { label: "Needs attention", className: "bg-gold-soft text-gold-text" },
  poor: { label: "Hurting your score", className: "bg-danger-soft text-danger" },
  neutral: { label: "Not applicable", className: "bg-muted text-muted-foreground" },
};
const impactLabel = { high: "High impact", medium: "Medium impact", low: "Low impact" };

export function FactorCards({ factors }: { factors: FactorCard[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {factors.map((f) => (
        <li key={f.key} className="rounded-xl border border-line bg-surface p-5">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-sans font-semibold">{f.title}</h3>
            <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium", statusStyle[f.status].className)}>
              {statusStyle[f.status].label}
            </span>
          </div>
          {f.value && <p className="mt-2 font-display text-2xl font-semibold tabular-nums">{f.value}</p>}
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.explanation}</p>
          <p className="mt-3 text-xs text-muted-foreground">{impactLabel[f.impact]}</p>
        </li>
      ))}
    </ul>
  );
}

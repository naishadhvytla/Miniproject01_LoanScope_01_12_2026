/** Principal repaid, as a ring (PRD §9). Pure SVG, works in both themes. */
export function ProgressRing({ pct, label }: { pct: number; label: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <figure className="relative grid size-36 place-items-center" aria-label={label}>
      <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="12" className="stroke-muted" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${(clamped / 100) * c} ${c}`}
          className="stroke-accent"
        />
      </svg>
      <figcaption className="text-center">
        <span className="block text-3xl font-semibold tabular-nums">{clamped}%</span>
        <span className="text-xs text-muted-foreground">repaid</span>
      </figcaption>
    </figure>
  );
}

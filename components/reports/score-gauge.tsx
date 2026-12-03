/**
 * 300–900 score gauge with the PRD §5.3 bands:
 * Poor < 600, Fair 600–649, Good 650–749, Excellent 750+.
 */
const BANDS = [
  { from: 300, to: 600, color: "var(--danger)", label: "Poor" },
  { from: 600, to: 650, color: "var(--brand-gold)", label: "Fair" },
  { from: 650, to: 750, color: "var(--chart-3)", label: "Good" },
  { from: 750, to: 900, color: "var(--brand-teal)", label: "Excellent" },
];

function point(score: number, r: number) {
  const angle = Math.PI * (1 - (score - 300) / 600); // 300 -> left, 900 -> right
  return { x: 100 + r * Math.cos(angle), y: 100 - r * Math.sin(angle) };
}

function arc(from: number, to: number, r: number) {
  const a = point(from, r);
  const b = point(to, r);
  return `M ${a.x} ${a.y} A ${r} ${r} 0 0 1 ${b.x} ${b.y}`;
}

export function bandFor(score: number | null) {
  if (score === null) return null;
  return BANDS.find((b) => score >= b.from && score < b.to) ?? BANDS[BANDS.length - 1]!;
}

export function ScoreGauge({ score, note }: { score: number | null; note?: string | null }) {
  const band = bandFor(score);
  const needle = score !== null ? point(Math.min(900, Math.max(300, score)), 66) : null;
  return (
    <figure className="w-full max-w-[260px]" aria-label={score !== null ? `Credit score ${score} out of 900, ${band?.label}` : "No credit score yet"}>
      <svg viewBox="0 0 200 116" className="w-full" aria-hidden="true">
        {BANDS.map((b) => (
          <path key={b.label} d={arc(b.from + 1, b.to - 1, 80)} fill="none" stroke={b.color} strokeWidth="14" opacity={band && band.label !== b.label ? 0.35 : 1} />
        ))}
        {needle && (
          <>
            <line x1="100" y1="100" x2={needle.x} y2={needle.y} stroke="var(--foreground)" strokeWidth="3" strokeLinecap="round" />
            <circle cx="100" cy="100" r="5" fill="var(--foreground)" />
          </>
        )}
        <text x="14" y="114" fontSize="9" fill="var(--muted-foreground)">300</text>
        <text x="172" y="114" fontSize="9" fill="var(--muted-foreground)">900</text>
      </svg>
      <figcaption className="-mt-2 text-center">
        <span className="block font-display text-4xl font-semibold tabular-nums">{score ?? note ?? "—"}</span>
        <span className="text-sm font-medium text-muted-foreground">{band ? band.label : "No score yet (new to credit)"}</span>
      </figcaption>
    </figure>
  );
}

import { formatINR } from "@/lib/format/inr";

/**
 * Hero illustration: a sample credit report under the LoanScope lens.
 * Pure markup and SVG (no images) so it costs nothing for page speed.
 * Every number is clearly labelled as a sample.
 */
const rows = [
  { lender: "Home loan", detail: "36 of 36 EMIs on time", ok: true },
  { lender: "Credit card", detail: "Using 72% of the limit", ok: false },
  { lender: "Two wheeler loan", detail: "Closed, no dues", ok: true },
];

export function ReportLens() {
  return (
    <figure className="relative mx-auto w-full max-w-[460px]" aria-label="Sample: how LoanScope reads a credit report">
      {/* The report sheet */}
      <div className="rounded-xl border border-line bg-surface p-5 pb-6 shadow-pop sm:p-6 sm:pb-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Sample credit report</p>
            <p className="mt-1 font-display text-lg font-semibold">Score 742</p>
          </div>
          <ScoreArc score={742} />
        </div>

        <ul className="mt-5 divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.lender} className="flex items-center justify-between gap-3 py-3 text-sm">
              <span className="font-medium">{row.lender}</span>
              <span className={row.ok ? "text-muted-foreground" : "font-medium text-gold-text"}>{row.detail}</span>
            </li>
          ))}
        </ul>

        <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Safe to borrow</dt>
            <dd className="mt-1 font-display text-base font-semibold">{formatINR(620000)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Likely rate</dt>
            <dd className="mt-1 font-display text-base font-semibold">11.4%</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Approval chance</dt>
            <dd className="mt-1 font-display text-base font-semibold">High</dd>
          </div>
        </dl>
      </div>

      {/* The lens: magnifies the one thing worth fixing. It sits off the
          card's corner so it never hides the report itself. */}
      <div className="absolute right-8 -bottom-[150px] size-[170px] sm:-right-16 sm:-bottom-24" aria-hidden="true">
        <div className="flex size-full flex-col items-center justify-center rounded-full border-[7px] border-navy bg-surface p-5 text-center shadow-pop dark:border-white">
          <p className="text-[0.7rem] font-medium text-muted-foreground">What to change</p>
          <p className="mt-1 font-display text-sm leading-snug font-semibold">Bring card use below 30%</p>
          <p className="mt-1 text-[0.7rem] text-accent">+ up to 35 points</p>
        </div>
        {/* Handle: starts at the ring's lower-right edge (45°) and points away. */}
        <span className="absolute top-[140px] left-[136px] h-[58px] w-[16px] origin-top -rotate-45 rounded-full bg-navy dark:bg-white" />
      </div>
      <figcaption className="sr-only">
        A sample report with a score of 742. LoanScope highlights a credit card using 72% of its limit, suggests bringing
        it below 30%, and estimates a safe loan of {formatINR(620000)} at about 11.4% interest.
      </figcaption>
    </figure>
  );
}

/** Semi-circular 300–900 gauge. */
function ScoreArc({ score }: { score: number }) {
  const fraction = (score - 300) / 600;
  const radius = 34;
  const length = Math.PI * radius;
  return (
    <svg viewBox="0 0 80 46" className="w-24" aria-hidden="true">
      <path d="M6 42 A34 34 0 0 1 74 42" fill="none" stroke="var(--line)" strokeWidth="7" strokeLinecap="round" />
      <path
        d="M6 42 A34 34 0 0 1 74 42"
        fill="none"
        stroke="var(--brand-teal)"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${length * fraction} ${length}`}
      />
    </svg>
  );
}

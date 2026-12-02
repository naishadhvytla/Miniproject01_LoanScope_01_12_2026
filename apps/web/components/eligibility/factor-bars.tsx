import type { Factor } from "@/lib/eligibility/types";

/**
 * SHAP explanation as two lists of horizontal bars (PRD §7 step 4). Bar length
 * is the factor's share of the largest effect; the exact numbers stay in the
 * text so nothing depends on colour alone.
 */
export function FactorBars({ positive, negative }: { positive: Factor[]; negative: Factor[] }) {
  const max = Math.max(1e-9, ...positive.map((f) => Math.abs(f.impact)), ...negative.map((f) => Math.abs(f.impact)));
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <FactorList title="Helping your approval" factors={positive} max={max} tone="help" empty="Nothing stands out as helping yet." />
      <FactorList title="Holding it back" factors={negative} max={max} tone="hurt" empty="Nothing is holding you back much." />
    </div>
  );
}

function FactorList({ title, factors, max, tone, empty }: { title: string; factors: Factor[]; max: number; tone: "help" | "hurt"; empty: string }) {
  return (
    <section>
      <h3 className="font-sans text-base font-semibold">{title}</h3>
      {factors.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-4 grid gap-4">
          {factors.map((f) => {
            const width = Math.max(6, Math.round((Math.abs(f.impact) / max) * 100));
            return (
              <li key={f.feature}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0">{f.label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{formatValue(f)}</span>
                </div>
                <div className="mt-1.5 h-2.5 rounded-full bg-muted" aria-hidden="true">
                  <div
                    className={tone === "help" ? "h-2.5 rounded-full bg-[var(--chart-1)]" : "h-2.5 rounded-full bg-[var(--chart-2)]"}
                    style={{ width: `${width}%` }}
                  />
                </div>
                <span className="sr-only">{tone === "help" ? "Helps" : "Hurts"}: relative strength {width} out of 100.</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function formatValue(f: Factor): string {
  if (f.value === null || f.value === undefined) return "not known";
  if (typeof f.value === "string") return f.value.replaceAll("_", " ");
  const v = f.value;
  if (f.feature === "loan_to_income") return `${v.toFixed(1)}× yearly income`;
  if (/utilisation|share|foir/.test(f.feature)) return `${Math.round(v * 100)}%`;
  if (/income|emi|amount|outstanding|expenses/.test(f.feature)) return `₹${Math.round(v).toLocaleString("en-IN")}`;
  if (f.feature === "credit_age_months" || f.feature === "tenure_months") return `${Math.round(v)} months`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

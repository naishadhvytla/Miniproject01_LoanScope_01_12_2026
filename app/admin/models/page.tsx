import type { Metadata } from "next";
import { driftReport, modelReport, predictionStats } from "@/lib/admin/monitoring";
import { requireStaff } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Models" };
export const dynamic = "force-dynamic";

const fmt = (v: number | undefined, digits = 3) => (v == null ? "—" : v.toFixed(digits));
const LEVEL: Record<string, { label: string; className: string }> = {
  stable: { label: "Stable", className: "text-success" },
  moderate: { label: "Moderate shift", className: "text-gold-text" },
  significant: { label: "Significant shift: investigate", className: "text-danger" },
  not_enough_data: { label: "Not enough data", className: "text-muted-foreground" },
};

export default async function ModelsPage() {
  await requireStaff("/admin/models", { adminOnly: true });
  const report = modelReport();
  const [drift, stats] = await Promise.all([driftReport(), predictionStats()]);
  const max = Math.max(1, ...stats.counts);

  return (
    <div className="grid grid-cols-1 gap-10">
      <div>
        <h1 className="text-2xl font-semibold">Models</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Scoring model <span className="font-mono">{report.version}</span> and early-warning model <span className="font-mono">{report.ewVersion}</span>, trained on{" "}
          {report.dataSource} data. They run inside the web app. Protected attributes (gender, age, religion, caste) are never model inputs; they are used only for the fairness audit below.
        </p>
      </div>

      <section aria-labelledby="metrics">
        <h2 id="metrics" className="text-lg font-semibold">Test-set performance</h2>
        <div className="relative mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-rail text-left">
              <tr>
                <th scope="col" className="p-3">Model</th>
                {["ROC AUC", "PR AUC", "KS", "Brier", "F1", "MAE", "R²"].map((h) => (
                  <th key={h} scope="col" className="p-3 text-right">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.model} className="border-t border-line">
                  <th scope="row" className="p-3 text-left font-medium">{r.model}</th>
                  {[r.metrics.roc_auc, r.metrics.pr_auc, r.metrics.ks, r.metrics.brier, r.metrics.f1, r.metrics.mae, r.metrics.r2].map((v, i) => (
                    <td key={i} className="p-3 text-right tabular-nums">{fmt(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="fairness">
        <h2 id="fairness" className="text-lg font-semibold">Fairness audit (approval model)</h2>
        <p className="mt-1 text-sm text-muted-foreground">Flag for investigation when the demographic parity ratio is below 0.8 or the equalized odds difference is above 0.1.</p>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {Object.entries(report.fairness).map(([attr, g]) => {
            const flagged = g.demographic_parity_ratio < 0.8 || g.equalized_odds_difference > 0.1;
            return (
              <div key={attr} className="rounded-xl border border-line bg-surface p-4">
                <h3 className="font-medium capitalize">{attr.replace("_", " ")}</h3>
                <p className={`mt-1 text-sm ${flagged ? "text-danger" : "text-success"}`}>
                  {flagged ? "Needs investigation" : "Within limits"} · parity ratio {fmt(g.demographic_parity_ratio)} · equalized odds diff {fmt(g.equalized_odds_difference)}
                </p>
                <table className="mt-3 w-full text-sm">
                  <thead className="text-left text-muted-foreground">
                    <tr>
                      <th scope="col" className="py-1">Group</th>
                      <th scope="col" className="py-1 text-right">Approval rate</th>
                      <th scope="col" className="py-1 text-right">TPR</th>
                      <th scope="col" className="py-1 text-right">FPR</th>
                      <th scope="col" className="py-1 text-right">n</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(g.by_group).map(([name, s]) => (
                      <tr key={name} className="border-t border-line">
                        <th scope="row" className="py-1 text-left font-normal">{name}</th>
                        <td className="py-1 text-right tabular-nums">{(s.selection_rate * 100).toFixed(1)}%</td>
                        <td className="py-1 text-right tabular-nums">{fmt(s.true_positive_rate)}</td>
                        <td className="py-1 text-right tabular-nums">{fmt(s.false_positive_rate)}</td>
                        <td className="py-1 text-right tabular-nums">{s.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="drift">
        <h2 id="drift" className="text-lg font-semibold">Drift (PSI, last 30 days vs before)</h2>
        <p className="mt-1 text-sm text-muted-foreground">Population Stability Index: under 0.1 stable, 0.1 to 0.25 moderate, over 0.25 significant. Needs at least 30 values in each window.</p>
        <div className="relative mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-rail text-left">
              <tr>
                <th scope="col" className="p-3">Signal</th>
                <th scope="col" className="p-3 text-right">PSI</th>
                <th scope="col" className="p-3">Status</th>
                <th scope="col" className="p-3 text-right">Baseline n</th>
                <th scope="col" className="p-3 text-right">Recent n</th>
              </tr>
            </thead>
            <tbody>
              {drift.map(({ name, drift: d }) => (
                <tr key={name} className="border-t border-line">
                  <th scope="row" className="p-3 text-left font-medium">{name}</th>
                  <td className="p-3 text-right tabular-nums">{d.psi == null ? "—" : d.psi.toFixed(3)}</td>
                  <td className={`p-3 ${LEVEL[d.level]!.className}`}>{LEVEL[d.level]!.label}</td>
                  <td className="p-3 text-right tabular-nums">{d.baseline}</td>
                  <td className="p-3 text-right tabular-nums">{d.current}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="dist" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <h2 id="dist" className="text-lg font-semibold">Approval probability in production</h2>
          {stats.total === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No predictions yet.</p>
          ) : (
            <figure className="mt-3">
              <div className="flex h-40 items-end gap-1 border-b border-line" role="img" aria-label={`Histogram of ${stats.total} approval probabilities`}>
                {stats.counts.map((n, i) => (
                  <div key={i} className="flex-1 rounded-t bg-accent" style={{ height: `${(n / max) * 100}%` }} title={`${i * 10}–${i * 10 + 10}%: ${n}`} />
                ))}
              </div>
              <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>0%</span><span>50%</span><span>100%</span></div>
              <figcaption className="mt-2 text-xs text-muted-foreground">{stats.total} predictions, in 10-point buckets.</figcaption>
            </figure>
          )}
        </div>
        <div>
          <h2 className="text-lg font-semibold">Versions in use</h2>
          <ul className="mt-3 grid gap-2 text-sm">
            {stats.versions.length === 0 && <li className="text-muted-foreground">None yet.</li>}
            {stats.versions.map((v) => (
              <li key={v.model_version} className="rounded-lg border border-line p-3">
                <span className="font-mono">{v.model_version}</span>
                {v.model_version === report.version && <span className="ml-2 rounded-full bg-teal-soft px-2 py-0.5 text-xs text-accent">current</span>}
                <span className="block text-muted-foreground">
                  {v.n} predictions · last {new Date(v.last_used).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                  {v.avg_latency != null && ` · ${Math.round(v.avg_latency)} ms average`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

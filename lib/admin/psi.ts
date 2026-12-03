/**
 * Population Stability Index (PSI) between a baseline and a current sample.
 * Bins are the baseline's deciles. Rule of thumb: < 0.1 stable, 0.1–0.25
 * moderate shift, > 0.25 significant shift (investigate / retrain).
 */
export type Drift = { psi: number | null; level: "stable" | "moderate" | "significant" | "not_enough_data"; baseline: number; current: number };

const MIN_SAMPLE = 30;
const EPS = 1e-4;

export function psi(baseline: number[], current: number[], bins = 10): Drift {
  const b = baseline.filter(Number.isFinite).sort((x, y) => x - y);
  const c = current.filter(Number.isFinite);
  if (b.length < MIN_SAMPLE || c.length < MIN_SAMPLE) return { psi: null, level: "not_enough_data", baseline: b.length, current: c.length };
  const edges = [...new Set(Array.from({ length: bins - 1 }, (_, i) => b[Math.floor(((i + 1) * b.length) / bins)]!))];
  const bucket = (v: number) => {
    let i = 0;
    while (i < edges.length && v >= edges[i]!) i++;
    return i;
  };
  const share = (xs: number[]) => {
    const counts = new Array(edges.length + 1).fill(0) as number[];
    for (const x of xs) counts[bucket(x)]!++;
    return counts.map((n) => Math.max(n / xs.length, EPS));
  };
  const pb = share(b);
  const pc = share(c);
  const value = pb.reduce((sum, p, i) => sum + (pc[i]! - p) * Math.log(pc[i]! / p), 0);
  const rounded = Math.round(value * 1000) / 1000;
  return { psi: rounded, level: rounded < 0.1 ? "stable" : rounded < 0.25 ? "moderate" : "significant", baseline: b.length, current: c.length };
}

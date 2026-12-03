import "server-only";
import bundleJson from "./models/current.json";
import { derived, type ModelRow } from "./schema";

/**
 * Runs the exported models (training/training/export_models.py) in Node:
 * XGBoost trees with exact TreeSHAP, a logistic regression, isotonic
 * calibration and a robust z-score anomaly model. A parity test checks every
 * number against the Python original.
 */
type Tree = { left: number[]; right: number[]; feature: number[]; threshold: number[]; default_left: boolean[]; cover: number[] };
type Xgb = { kind: "xgboost"; objective: string; base_margin: number; trees: Tree[] };
type Iso = { x: number[]; y: number[] };
type Bundle = {
  version: string;
  trained_at: string;
  data_source: string;
  approval_threshold: number;
  risk_bands: { low_below: number; high_from: number };
  schema: { numeric: string[]; categories: Record<string, string[]>; vector: string[] };
  approval: Xgb & { calibration: Iso };
  default_risk: { medians: number[]; indicator_cols: number[]; means: number[]; stds: number[]; coef: number[]; intercept: number; calibration: Iso };
  safe_amount: Xgb;
  rate: Xgb;
  anomaly: { features: string[]; medians: number[]; scales: number[]; threshold: number };
};

export const bundle = bundleJson as unknown as Bundle;
export const MODEL_VERSION = bundle.version;

/** Model input vector: numeric + derived (NaN for missing) then one-hot categories. */
export function toVector(row: ModelRow): number[] {
  const d = derived(row);
  const all: Record<string, unknown> = { ...row, ...d };
  const out: number[] = [];
  for (const name of bundle.schema.numeric) {
    const v = all[name];
    out.push(v === null || v === undefined || Number.isNaN(Number(v)) ? NaN : Number(v));
  }
  for (const [cat, values] of Object.entries(bundle.schema.categories)) {
    for (const v of values) out.push(String(all[cat]) === v ? 1 : 0);
  }
  return out;
}

const f32 = Math.fround;

function goesLeft(tree: Tree, node: number, x: number[]): boolean {
  const v = x[tree.feature[node]!]!;
  if (Number.isNaN(v)) return tree.default_left[node]!;
  return f32(v) < tree.threshold[node]!;
}

function leafValue(tree: Tree, x: number[]): number {
  let node = 0;
  while (tree.left[node] !== -1) node = goesLeft(tree, node, x) ? tree.left[node]! : tree.right[node]!;
  return tree.threshold[node]!;
}

export function xgbMargin(model: Xgb, x: number[]): number {
  let margin = model.base_margin;
  for (const t of model.trees) margin += leafValue(t, x);
  return f32(margin);
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function calibrate(iso: Iso, p: number): number {
  const { x, y } = iso;
  if (p <= x[0]!) return y[0]!;
  if (p >= x[x.length - 1]!) return y[y.length - 1]!;
  let lo = 0;
  let hi = x.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (x[mid]! <= p) lo = mid;
    else hi = mid;
  }
  const span = x[hi]! - x[lo]!;
  return span === 0 ? y[hi]! : y[lo]! + ((p - x[lo]!) * (y[hi]! - y[lo]!)) / span;
}

// --- TreeSHAP (path-dependent; Lundberg et al. 2018, Algorithm 2) ---------
type PathEl = { d: number; z: number; o: number; w: number };

function extend(m: PathEl[], pz: number, po: number, pi: number) {
  const l = m.length;
  m.push({ d: pi, z: pz, o: po, w: l === 0 ? 1 : 0 });
  for (let i = l - 1; i >= 0; i--) {
    m[i + 1]!.w += (po * m[i]!.w * (i + 1)) / (l + 1);
    m[i]!.w = (pz * m[i]!.w * (l - i)) / (l + 1);
  }
}

function unwind(m: PathEl[], i: number) {
  const l = m.length - 1;
  let n = m[l]!.w;
  const { o, z } = m[i]!;
  for (let j = l - 1; j >= 0; j--) {
    if (o !== 0) {
      const t = m[j]!.w;
      m[j]!.w = (n * (l + 1)) / ((j + 1) * o);
      n = t - (m[j]!.w * z * (l - j)) / (l + 1);
    } else {
      m[j]!.w = (m[j]!.w * (l + 1)) / (z * (l - j));
    }
  }
  for (let j = i; j < l; j++) {
    m[j]!.d = m[j + 1]!.d;
    m[j]!.z = m[j + 1]!.z;
    m[j]!.o = m[j + 1]!.o;
  }
  m.pop();
}

function unwoundSum(m: PathEl[], i: number): number {
  const l = m.length - 1;
  let n = m[l]!.w;
  let total = 0;
  const { o, z } = m[i]!;
  for (let j = l - 1; j >= 0; j--) {
    if (o !== 0) {
      const t = (n * (l + 1)) / ((j + 1) * o);
      total += t;
      n = m[j]!.w - (t * z * (l - j)) / (l + 1);
    } else {
      total += m[j]!.w / z / ((l - j) / (l + 1));
    }
  }
  return total;
}

function treeShap(tree: Tree, x: number[], phi: number[]) {
  const recurse = (j: number, parent: PathEl[], pz: number, po: number, pi: number) => {
    const m = parent.map((e) => ({ ...e }));
    extend(m, pz, po, pi);
    if (tree.left[j] === -1) {
      for (let i = 1; i < m.length; i++) {
        phi[m[i]!.d]! += unwoundSum(m, i) * (m[i]!.o - m[i]!.z) * tree.threshold[j]!;
      }
      return;
    }
    const d = tree.feature[j]!;
    const hot = goesLeft(tree, j, x) ? tree.left[j]! : tree.right[j]!;
    const cold = hot === tree.left[j] ? tree.right[j]! : tree.left[j]!;
    let iz = 1;
    let io = 1;
    const k = m.findIndex((e, idx) => idx > 0 && e.d === d);
    if (k > 0) {
      iz = m[k]!.z;
      io = m[k]!.o;
      unwind(m, k);
    }
    const rj = tree.cover[j]!;
    recurse(hot, m, (iz * tree.cover[hot]!) / rj, io, d);
    recurse(cold, m, (iz * tree.cover[cold]!) / rj, 0, d);
  };
  recurse(0, [], 1, 1, -1);
}

function expectedValue(tree: Tree): number {
  const walk = (j: number): number => (tree.left[j] === -1 ? tree.threshold[j]! : (tree.cover[tree.left[j]!]! * walk(tree.left[j]!) + tree.cover[tree.right[j]!]! * walk(tree.right[j]!)) / tree.cover[j]!);
  return walk(0);
}

let approvalBias: number | null = null;

/** Exact SHAP values (log-odds) of the approval model per vector feature, plus the bias. */
export function approvalShap(x: number[]): { values: number[]; bias: number } {
  const phi = new Array<number>(x.length).fill(0);
  for (const t of bundle.approval.trees) treeShap(t, x, phi);
  approvalBias ??= bundle.approval.base_margin + bundle.approval.trees.reduce((s, t) => s + expectedValue(t), 0);
  return { values: phi, bias: approvalBias };
}

export function approvalProbability(x: number[]): { raw: number; calibrated: number } {
  const raw = sigmoid(xgbMargin(bundle.approval, x));
  return { raw, calibrated: calibrate(bundle.approval.calibration, raw) };
}

export function defaultProbability(x: number[]): number {
  const m = bundle.default_risk;
  const z: number[] = x.map((v, i) => (Number.isNaN(v) ? m.medians[i]! : v));
  for (const c of m.indicator_cols) z.push(Number.isNaN(x[c]!) ? 1 : 0);
  let logit = m.intercept;
  for (let i = 0; i < z.length; i++) logit += (m.coef[i]! * (z[i]! - m.means[i]!)) / m.stds[i]!;
  return calibrate(m.calibration, sigmoid(logit));
}

export const safeEmiShare = (x: number[]) => xgbMargin(bundle.safe_amount, x);
export const predictedRate = (x: number[]) => xgbMargin(bundle.rate, x);

/** How unusual a report's features are: [score, threshold]; higher is more unusual. */
export function anomalyScore(features: Record<string, number | boolean | null>): [number, number] {
  const a = bundle.anomaly;
  const z = a.features.map((f, i) => {
    const raw = features[f];
    const v = raw === null || raw === undefined ? a.medians[i]! : Number(raw);
    return Math.abs((v - a.medians[i]!) / a.scales[i]!);
  });
  const top = z.sort((p, q) => q - p).slice(0, 3);
  return [top.reduce((s, v) => s + v, 0) / top.length, a.threshold];
}

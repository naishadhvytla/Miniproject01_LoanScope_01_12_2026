import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { anomalyScore, approvalProbability, approvalShap, bundle, defaultProbability, predictedRate, safeEmiShare, toVector } from "./model";
import type { ModelRow } from "./schema";

/** test/fixtures/ml/parity.json holds outputs of the Python models (xgboost, scikit-learn, shap) for 40 rows. */
const parity = JSON.parse(readFileSync(join(process.cwd(), "test/fixtures/ml/parity.json"), "utf8")) as {
  version: string;
  cases: { input: ModelRow; approval_raw: number; approval: number; approval_shap: number[]; approval_shap_bias: number; default_risk: number; safe_ratio: number; rate: number }[];
};

describe("exported models match Python", () => {
  it("uses the same model version", () => {
    expect(bundle.version).toBe(parity.version);
  });
  it.each(parity.cases.map((c, i) => [i, c] as const))("case %i", (_i, c) => {
    const x = toVector(c.input);
    const p = approvalProbability(x);
    expect(p.raw).toBeCloseTo(c.approval_raw, 5);
    expect(p.calibrated).toBeCloseTo(c.approval, 5);
    expect(defaultProbability(x)).toBeCloseTo(c.default_risk, 5);
    expect(safeEmiShare(x)).toBeCloseTo(c.safe_ratio, 4);
    // XGBoost works in 32-bit floats; a value exactly at a split can land on the other side.
    expect(Math.abs(predictedRate(x) - c.rate)).toBeLessThan(0.02);
    const shap = approvalShap(x);
    expect(shap.bias).toBeCloseTo(c.approval_shap_bias, 3);
    shap.values.forEach((v, j) => expect(Math.abs(v - c.approval_shap[j]!), `shap[${bundle.schema.vector[j]}]`).toBeLessThan(0.005));
  });
});

describe("anomaly score", () => {
  it("is low for a typical report and high for an extreme one", () => {
    const typical = Object.fromEntries(bundle.anomaly.features.map((f, i) => [f, bundle.anomaly.medians[i]!]));
    expect(anomalyScore(typical)[0]).toBe(0);
    const extreme = { ...typical, written_off_count: 9, dpd_90_plus_24m: 20, enquiries_6m: 40 };
    const [score, threshold] = anomalyScore(extreme);
    expect(score).toBeGreaterThan(threshold);
  });
});

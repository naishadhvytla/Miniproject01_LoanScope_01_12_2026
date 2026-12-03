import { describe, expect, it } from "vitest";
import { parseValues, snap, toQuery } from "./params";

const spec = {
  amount: { default: 1_000_000, min: 10_000, max: 50_000_000, step: 10_000 },
  rate: { default: 10.5, min: 1, max: 30, step: 0.05 },
};

describe("calculator URL params", () => {
  it("uses defaults when missing or invalid", () => {
    expect(parseValues(spec, new URLSearchParams("rate=abc"))).toEqual({ amount: 1_000_000, rate: 10.5 });
  });
  it("clamps and snaps values", () => {
    expect(parseValues(spec, new URLSearchParams("amount=99999999999&rate=0.2"))).toEqual({ amount: 50_000_000, rate: 1 });
    expect(snap(10.52, spec.rate)).toBeCloseTo(10.5, 10);
  });
  it("round-trips through a query string", () => {
    const values = { amount: 2_500_000, rate: 8.75 };
    expect(parseValues(spec, new URLSearchParams(toQuery(spec, values)))).toEqual(values);
  });
});

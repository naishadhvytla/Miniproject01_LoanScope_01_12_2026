import { describe, expect, it } from "vitest";
import { psi } from "./psi";

// Deterministic pseudo-random numbers so the test never flakes.
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
}

describe("psi", () => {
  it("is near zero for samples from the same distribution", () => {
    const r = rng(1);
    const a = Array.from({ length: 2000 }, r);
    const b = Array.from({ length: 2000 }, r);
    const d = psi(a, b);
    expect(d.level).toBe("stable");
    expect(d.psi!).toBeLessThan(0.02);
  });

  it("flags a clear shift", () => {
    const r = rng(2);
    const a = Array.from({ length: 2000 }, r);
    const shifted = Array.from({ length: 2000 }, () => Math.min(1, r() * 0.6 + 0.4));
    expect(psi(a, shifted).level).toBe("significant");
  });

  it("needs enough data on both sides", () => {
    expect(psi([0.1, 0.2], [0.3]).level).toBe("not_enough_data");
  });
});

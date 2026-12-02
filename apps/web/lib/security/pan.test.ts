import { describe, expect, it } from "vitest";
import { hashPan, isValidPan, maskedPanCompatible, maskPan, normalizePan, panHashesMatch } from "./pan";

const PEPPER = "test-pepper-0123456789";

describe("PAN helpers", () => {
  it("normalises spacing and case", () => {
    expect(normalizePan(" abcde 1234 f ")).toBe("ABCDE1234F");
  });
  it("validates the PAN format", () => {
    expect(isValidPan("ABCDE1234F")).toBe(true);
    expect(isValidPan("ABCD1234F")).toBe(false);
    expect(isValidPan("ABCDE12345")).toBe(false);
  });
  it("masks all letters except the last", () => {
    expect(maskPan("ABCDE1234F")).toBe("XXXXX1234F");
  });
  it("hashes deterministically with a pepper and never returns the PAN", () => {
    const h = hashPan("ABCDE1234F", PEPPER);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(hashPan("ABCDE1234F", PEPPER));
    expect(h).not.toBe(hashPan("ABCDE1234F", "another-pepper-0123456"));
    expect(h).not.toContain("1234");
  });
  it("rejects weak peppers", () => {
    expect(() => hashPan("ABCDE1234F", "short")).toThrow();
  });
  it("compares hashes safely", () => {
    const h = hashPan("ABCDE1234F", PEPPER);
    expect(panHashesMatch(h, h)).toBe(true);
    expect(panHashesMatch(h, hashPan("ABCDE1234G", PEPPER))).toBe(false);
    expect(panHashesMatch(h, "")).toBe(false);
  });
});

describe("maskedPanCompatible", () => {
  it("matches overlapping visible characters", () => {
    expect(maskedPanCompatible("AB******4F", "XXXXX1234F")).toBe(true);
  });
  it("detects a mismatch", () => {
    expect(maskedPanCompatible("AB******5F", "XXXXX1234F")).toBe(false);
  });
  it("returns null when nothing overlaps", () => {
    expect(maskedPanCompatible("ABCDE*****", "XXXXX1234F")).toBeNull();
  });
});

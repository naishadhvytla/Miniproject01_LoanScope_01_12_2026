import { describe, expect, it } from "vitest";
import { maskPhone, normalizePhone } from "./phone";

describe("normalizePhone", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["+91 98765-43210", "+919876543210"],
    ["+14155550123", "+14155550123"],
  ])("normalises %s", (input, expected) => {
    expect(normalizePhone(input)).toEqual({ ok: true, e164: expected });
  });

  it.each(["", "12345", "5876543210", "+91 5876543210", "+0123", "abc"])("rejects %s", (input) => {
    expect(normalizePhone(input).ok).toBe(false);
  });
});

describe("maskPhone", () => {
  it("masks the middle digits", () => {
    expect(maskPhone("919876543210")).toBe("+91 98765 •••10");
  });
  it("handles missing numbers", () => {
    expect(maskPhone(null)).toBe("");
  });
});

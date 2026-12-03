import { describe, expect, it } from "vitest";
import { isProtectedPath, safeNextPath } from "./redirect";

describe("safeNextPath", () => {
  it("keeps same-site paths with query strings", () => {
    expect(safeNextPath("/credit-report/upload?product=gold-loan")).toBe("/credit-report/upload?product=gold-loan");
  });
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "profile"])(
    "rejects %s",
    (next) => {
      expect(safeNextPath(next)).toBe("/profile");
    },
  );
  it("falls back when missing", () => {
    expect(safeNextPath(null, "/dashboard")).toBe("/dashboard");
  });
});

describe("isProtectedPath", () => {
  it("protects account areas", () => {
    expect(isProtectedPath("/profile")).toBe(true);
    expect(isProtectedPath("/credit-report/upload")).toBe(true);
    expect(isProtectedPath("/admin/products")).toBe(true);
  });
  it("leaves public pages open", () => {
    expect(isProtectedPath("/")).toBe(false);
    expect(isProtectedPath("/loans/home-loan")).toBe(false);
    expect(isProtectedPath("/profiles-of-lenders")).toBe(false);
  });
});

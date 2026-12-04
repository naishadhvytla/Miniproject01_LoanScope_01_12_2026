import { describe, expect, it } from "vitest";
import { isBootstrapAdmin, parseAdminEmails } from "./admin-emails";

describe("ADMIN_EMAILS", () => {
  it("matches listed emails, ignoring case and spaces", () => {
    expect(isBootstrapAdmin("Owner@Example.com", " owner@example.com , second@example.com")).toBe(true);
    expect(isBootstrapAdmin("second@example.com", "owner@example.com,second@example.com")).toBe(true);
    expect(isBootstrapAdmin("someone@example.com", "owner@example.com")).toBe(false);
  });

  it("is off when unset and ignores junk", () => {
    expect(isBootstrapAdmin("owner@example.com", undefined)).toBe(false);
    expect(isBootstrapAdmin("owner@example.com", "")).toBe(false);
    expect([...parseAdminEmails("not-an-email, @x.com, a@b.co")]).toEqual(["a@b.co"]);
  });
});

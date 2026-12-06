import { beforeAll, describe, expect, it, vi } from "vitest";

beforeAll(() => {
  Object.assign(process.env, { DATABASE_URL: "postgres://x:x@localhost:5432/x", AUTH_URL: "http://localhost:9999", PAN_HASH_PEPPER: "test-pepper-1234567890" });
});

describe("friendlyAuthError", () => {
  it("explains each kind of sign-up failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { AuthError, friendlyAuthError } = await import("./voroa");
    const msg = (message: string, status = 400, code?: string) => friendlyAuthError(new AuthError(message, status, code));
    expect(msg('Email address "someone@example.com" is not authorized', 400, "email_address_not_authorized")).toMatch(/couldn't send an email/);
    expect(msg("Error sending confirmation email", 500)).toMatch(/couldn't send an email/);
    expect(msg("Unable to validate email address: invalid format", 400, "email_address_invalid")).toBe("Enter a valid email address.");
    expect(msg("Signups not allowed for this instance", 422, "signup_disabled")).toBe("New sign-ups are closed right now.");
    expect(msg("User already registered", 422, "user_already_exists")).toMatch(/already exists/);
    expect(msg("Email not confirmed")).toMatch(/confirm your email/);
    expect(msg("Email rate limit exceeded", 429)).toMatch(/Too many attempts/);
    expect(friendlyAuthError(new TypeError("fetch failed"))).toMatch(/did not respond/);
  });

  it("logs the reason without email addresses", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: 400, error_code: "email_address_not_authorized", msg: 'Email address "a.b@example.com" is not authorized' }), { status: 400 })));
    const { signUp } = await import("./voroa");
    await expect(signUp("a.b@example.com", "Testpass123", "http://x/auth/confirmed")).rejects.toThrow(/not authorized/);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("email_address_not_authorized");
    expect(logged).not.toContain("a.b@example.com");
    vi.unstubAllGlobals();
  });
});

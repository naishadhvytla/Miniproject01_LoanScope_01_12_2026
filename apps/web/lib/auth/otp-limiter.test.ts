import { describe, expect, it } from "vitest";
import { otpLimiterState } from "./otp-limiter";

const now = 1_000_000_000;

describe("otpLimiterState", () => {
  it("allows the first send", () => {
    expect(otpLimiterState([], now)).toEqual({ canSend: true, waitSeconds: 0, remainingThisHour: 5 });
  });
  it("enforces a 30 second cooldown", () => {
    expect(otpLimiterState([now - 10_000], now)).toEqual({ canSend: false, waitSeconds: 20, remainingThisHour: 4 });
    expect(otpLimiterState([now - 30_000], now).canSend).toBe(true);
  });
  it("blocks after 5 codes in an hour until the oldest expires", () => {
    const sends = [now - 50 * 60_000, now - 40 * 60_000, now - 30 * 60_000, now - 20 * 60_000, now - 10 * 60_000];
    const state = otpLimiterState(sends, now);
    expect(state.canSend).toBe(false);
    expect(state.remainingThisHour).toBe(0);
    expect(state.waitSeconds).toBe(10 * 60);
  });
  it("ignores sends older than an hour", () => {
    expect(otpLimiterState([now - 2 * 60 * 60_000], now).remainingThisHour).toBe(5);
  });
});

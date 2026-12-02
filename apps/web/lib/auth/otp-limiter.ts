/**
 * Client-side sign-in code send limiter (PRD §3.5): a 30-second resend cooldown and a
 * visible budget of 5 codes per hour. Supabase enforces the real limits on
 * the server; this only keeps the UI honest and stops accidental spamming.
 */
export const RESEND_COOLDOWN_MS = 30_000;
export const MAX_SENDS_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

export type OtpLimiterState = {
  canSend: boolean;
  /** Seconds until the next send is allowed (0 when allowed). */
  waitSeconds: number;
  remainingThisHour: number;
};

export function otpLimiterState(sentAt: number[], now: number): OtpLimiterState {
  const recent = sentAt.filter((t) => now - t < HOUR_MS).sort((a, b) => a - b);
  const remainingThisHour = Math.max(0, MAX_SENDS_PER_HOUR - recent.length);
  const last = recent.at(-1);
  const cooldownLeft = last === undefined ? 0 : Math.max(0, last + RESEND_COOLDOWN_MS - now);
  const hourLeft = remainingThisHour === 0 ? recent[0]! + HOUR_MS - now : 0;
  const wait = Math.max(cooldownLeft, hourLeft);
  return { canSend: wait === 0, waitSeconds: Math.ceil(wait / 1000), remainingThisHour };
}

/** Keep only the last hour of timestamps (for storage). */
export function pruneSends(sentAt: number[], now: number): number[] {
  return sentAt.filter((t) => now - t < HOUR_MS);
}

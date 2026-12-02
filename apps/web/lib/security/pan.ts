import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * PAN handling (PRD §4): the full PAN is NEVER stored. We keep
 *  - a masked copy for display:     XXXXX1234F (digits + last letter)
 *  - a keyed hash for matching:     HMAC-SHA256(pepper, PAN)
 * The pepper lives only in server env (PAN_HASH_PEPPER), so a leaked
 * database alone cannot be brute-forced back to PAN numbers.
 */
export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function normalizePan(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

export function isValidPan(pan: string): boolean {
  return PAN_PATTERN.test(pan);
}

export function maskPan(pan: string): string {
  if (!isValidPan(pan)) throw new Error("Invalid PAN");
  return `XXXXX${pan.slice(5)}`;
}

export function hashPan(pan: string, pepper: string): string {
  if (!isValidPan(pan)) throw new Error("Invalid PAN");
  if (pepper.length < 16) throw new Error("PAN_HASH_PEPPER must be at least 16 characters");
  return createHmac("sha256", pepper).update(pan).digest("hex");
}

/** Constant-time comparison of two hex hashes. */
export function panHashesMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

/**
 * Compare a partly masked PAN from a credit report (e.g. CRIF's "AU******4F")
 * with what we know about the user's PAN (the masked copy "XXXXX1234F").
 * Only positions visible in BOTH are compared. Returns null when no position
 * overlaps, meaning the report cannot confirm or contradict the PAN.
 */
export function maskedPanCompatible(reportPan: string, profileMasked: string): boolean | null {
  const report = normalizePan(reportPan);
  if (report.length !== 10 || profileMasked.length !== 10) return null;
  const isMask = (c: string) => c === "X" || c === "*" || c === "•";
  let compared = 0;
  for (let i = 0; i < 10; i++) {
    const r = report[i]!;
    const p = profileMasked[i]!;
    // In the profile mask, positions 0–4 are always hidden.
    if (isMask(r) || i < 5) continue;
    compared++;
    if (r !== p) return false;
  }
  return compared === 0 ? null : true;
}

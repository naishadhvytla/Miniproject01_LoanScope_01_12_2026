/** Verification against the user's profile and report freshness (PRD §5.2 step 5). */
import { createHmac, timingSafeEqual } from "node:crypto";
import { tokenSetRatio, tokenSortRatio } from "./fuzzy";
import type { ExtractedReport, Flag, ProfileSnapshot } from "./types";

const TITLES = /\b(MR|MRS|MS|MISS|DR|SHRI|SMT|KUMARI)\.?(?=\s|$)/g;

export function normaliseName(name: string): string {
  return name.toUpperCase().replace(TITLES, " ").replace(/[^A-Z ]/g, " ").split(/\s+/).filter(Boolean).join(" ");
}

/** 0–100; tolerates reordering and middle names (RAO ASHA vs ASHA K RAO). */
export function nameMatchScore(reportName: string | null | undefined, profileName: string | null | undefined): number | null {
  if (!reportName || !profileName) return null;
  const a = normaliseName(reportName);
  const b = normaliseName(profileName);
  return Math.max(tokenSortRatio(a, b), tokenSetRatio(a, b));
}

export function panHmac(pan: string, pepper: string): string {
  return createHmac("sha256", pepper).update(pan).digest("hex");
}

const DAY = 24 * 60 * 60 * 1000;
const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`);

export function verify(
  report: ExtractedReport,
  panFull: string | null,
  profile: ProfileSnapshot,
  opts: { today: string; pepper: string; validityDays: number; nameThreshold: number },
): { flags: Flag[]; checks: Record<string, unknown> } {
  const flags: Flag[] = [];
  const checks: Record<string, unknown> = {};

  const score = nameMatchScore(report.name, profile.full_name);
  checks.name_match_score = score;
  if (score === null) flags.push({ code: "name_missing", severity: "warning", message: "The name could not be compared with your profile." });
  else if (score < opts.nameThreshold) flags.push({ code: "name_mismatch", severity: "critical", message: "The name on the report does not match the name in your profile." });

  if (report.dob && profile.dob) {
    checks.dob_match = report.dob === profile.dob;
    if (report.dob !== profile.dob) flags.push({ code: "dob_mismatch", severity: "critical", message: "The date of birth on the report does not match your profile." });
  } else {
    checks.dob_match = null;
    flags.push({ code: "dob_missing", severity: "warning", message: "The date of birth could not be compared." });
  }

  checks.pan_match = null;
  if (panFull && profile.pan_hash && opts.pepper) {
    const a = Buffer.from(panHmac(panFull, opts.pepper));
    const b = Buffer.from(profile.pan_hash);
    const ok = a.length === b.length && timingSafeEqual(a, b);
    checks.pan_match = ok;
    if (!ok) flags.push({ code: "pan_mismatch", severity: "critical", message: "The PAN on the report is not your PAN." });
  } else if (report.pan_masked && profile.pan_masked) {
    // Compare only positions visible in both (the profile keeps digits + last letter).
    const overlap: [string, string][] = [];
    for (let i = 5; i < Math.min(report.pan_masked.length, profile.pan_masked.length); i++) {
      const r = report.pan_masked[i]!;
      if (!"X*•".includes(r)) overlap.push([r, profile.pan_masked[i]!]);
    }
    if (overlap.length) {
      const ok = overlap.every(([r, p]) => r === p);
      checks.pan_match = ok;
      if (!ok) flags.push({ code: "pan_mismatch", severity: "critical", message: "The PAN digits on the report do not match your PAN." });
    }
  }

  if (!report.report_date) {
    flags.push({ code: "report_date_missing", severity: "critical", message: "The report date could not be read." });
    checks.age_days = null;
  } else {
    const age = Math.round((toTime(opts.today) - toTime(report.report_date)) / DAY);
    checks.age_days = age;
    if (age < -1) flags.push({ code: "report_date_future", severity: "critical", message: "The report is dated in the future." });
    else if (age > opts.validityDays) {
      flags.push({ code: "report_expired", severity: "critical", message: `The report is ${age} days old. Reports must be from the last ${opts.validityDays} days.` });
    }
    checks.expires_at = new Date(toTime(report.report_date) + opts.validityDays * DAY).toISOString().slice(0, 10);
  }
  return { flags, checks };
}

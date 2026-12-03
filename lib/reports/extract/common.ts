/** Small, well-tested helpers shared by the bureau parsers. */
import type { AccountType } from "./types";

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const EMPTY = new Set(["", "-", "--", "---", "na", "n/a", "nil", "none", "null"]);

/** '₹9,99,999' / 'Rs. 1,000.50' / '-' -> number or null. */
export function parseMoney(text: string | null | undefined): number | null {
  if (text == null) return null;
  let t = text.trim().toLowerCase().replaceAll("₹", "").replaceAll("rs.", "").replaceAll("rs", "").replaceAll("inr", "");
  t = t.replaceAll(",", "").replaceAll("/monthly", "").trim();
  if (EMPTY.has(t)) return null;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
function validDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
function monthIndex(name: string): number | null {
  const i = MONTH_NAMES.indexOf(name.slice(0, 3).toLowerCase());
  return i >= 0 ? i + 1 : null;
}

/** Accepts 25/01/2006, 25-01-2006, 25.01.2006, 2006-01-25, 25-Jan-2006, 25 Jan 2006, 25 January 2006. */
export function parseDate(text: string | null | undefined): string | null {
  if (text == null) return null;
  const t = text.trim();
  let m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return validDate(Number(m[3]), Number(m[2]), Number(m[1]));
  m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = t.match(/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ](\d{4})$/);
  if (m) {
    const mon = monthIndex(m[2]!);
    const full = m[2]!.length === 3 || ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].includes(m[2]!.toLowerCase());
    if (mon && full) return validDate(Number(m[3]), mon, Number(m[1]));
  }
  return null;
}

export const DATE_RE = String.raw`(\d{2}[/-]\d{2}[/-]\d{4}|\d{2}-[A-Za-z]{3}-\d{4}|\d{4}-\d{2}-\d{2})`;

export function parseIntLoose(text: string | null | undefined): number | null {
  if (text == null) return null;
  const m = text.replaceAll(",", "").match(/-?\d+/);
  return m ? Number(m[0]) : null;
}

export function parsePercent(text: string | null | undefined): number | null {
  if (text == null) return null;
  const m = text.match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const TYPE_PATTERNS: [RegExp, AccountType][] = [
  [/secured credit card/, "secured_credit_card"],
  [/credit card|charge card/, "credit_card"],
  [/two[- ]wheeler/, "two_wheeler_loan"],
  [/auto|car loan|vehicle/, "auto_loan"],
  [/gold/, "gold_loan"],
  [/education/, "education_loan"],
  [/against property|lap\b|property loan/, "loan_against_property"],
  [/housing|home loan/, "home_loan"],
  [/business|commercial|msme|mudra|working capital/, "business_loan"],
  [/consumer|durable/, "consumer_durable_loan"],
  [/overdraft/, "overdraft"],
  [/personal/, "personal_loan"],
];

export function normaliseAccountType(text: string | null | undefined): AccountType {
  const t = (text ?? "").toLowerCase();
  for (const [pattern, kind] of TYPE_PATTERNS) if (pattern.test(t)) return kind;
  return "other";
}

export function looksLikeAccountType(line: string): boolean {
  return normaliseAccountType(line) !== "other" && line.length < 40 && !line.includes(":");
}

/** Keep the format the app stores: XXXXX1234F (digits + last letter). */
export function maskPan(pan: string | null | undefined): string | null {
  if (!pan) return null;
  const p = pan.trim().toUpperCase();
  if (/^[A-Z]{5}\d{4}[A-Z]$/.test(p)) return `XXXXX${p.slice(5)}`;
  // Already partly masked by the bureau (e.g. AU******4F): normalise the mask character.
  if (p.length === 10) return p.replace(/[*•]/g, "X");
  return null;
}

export function maskMobile(mobile: string | null | undefined): string | null {
  const digits = (mobile ?? "").replace(/\D/g, "").slice(-10);
  if (digits.length !== 10) return null;
  return `${digits.slice(0, 2)}XXXXXX${digits.slice(-2)}`;
}

/** 'Current Balance  ₹0' -> ['Current Balance', '₹0'] using the two-space column gap. */
export function splitPair(line: string): [string, string] | null {
  const t = line.trim();
  const m = t.match(/\s{2,}/);
  if (!m || m.index === undefined) return null;
  return [t.slice(0, m.index).trim(), t.slice(m.index + m[0].length).trim()];
}

export function monthKey(tokenMonth: string, year: number): string | null {
  const m = monthIndex(tokenMonth);
  return m ? `${String(year).padStart(4, "0")}-${pad(m)}` : null;
}

/**
 * Derived credit features (PRD §5.2 step 4): deterministic code, never the AI.
 * These feed the eligibility rules and the models, so each one is simple,
 * explainable and unit-tested. Windows count back from the report date, so a
 * report always yields the same features.
 */
import { SECURED_TYPES, type Account, type ExtractedReport, type Features } from "./types";

const STATUS_CODE_DAYS: Record<string, number> = { STD: 0, SMA: 30, SUB: 90, DBT: 180, LSS: 180 };
const NOT_REPORTED = new Set(["XXX", "---", "NA", ""]);
/** Credit cards rarely carry an EMI; lenders commonly assume 5% of the balance. */
const CARD_EMI_SHARE = 0.05;

/** '030' -> 30, 'STD' -> 0, 'XXX' -> null (not reported). */
export function dpdDays(code: string): number | null {
  const c = code.trim().toUpperCase();
  if (NOT_REPORTED.has(c)) return null;
  if (/^\d+$/.test(c)) return Number(c);
  return STATUS_CODE_DAYS[c] ?? null;
}

const parts = (d: string) => d.split("-").map(Number) as [number, number, number];

export function monthsBetween(start: string, end: string): number {
  const [sy, sm, sd] = parts(start);
  const [ey, em, ed] = parts(end);
  return Math.max(0, (ey - sy) * 12 + (em - sm) - (ed < sd ? 1 : 0));
}

function monthsAgo(monthKey: string, ref: string): number {
  const [y, m] = monthKey.split("-").map(Number) as [number, number];
  const [ry, rm] = parts(ref);
  return (ry - y) * 12 + (rm - m);
}

function dpdInWindow(accounts: Account[], ref: string, months: number): number[] {
  const values: number[] = [];
  for (const a of accounts) {
    for (const e of a.dpd_history) {
      const ago = monthsAgo(e.month, ref);
      const d = dpdDays(e.value);
      if (ago >= 0 && ago < months && d !== null) values.push(d);
    }
  }
  return values;
}

export function accountEmi(a: Account): number {
  if (a.status !== "open") return 0;
  if (a.emi) return a.emi;
  if ((a.type === "credit_card" || a.type === "secured_credit_card") && a.balance) return a.balance * CARD_EMI_SHARE;
  return 0;
}

const r = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const today = () => new Date().toISOString().slice(0, 10);

export function deriveFeatures(report: ExtractedReport): Features {
  const ref = report.report_date ?? today();
  const accounts = report.accounts;
  const open = accounts.filter((a) => a.status === "open");
  const cards = open.filter((a) => a.type === "credit_card" || a.type === "secured_credit_card");
  const cardLimit = cards.reduce((s, a) => s + (a.credit_limit ?? 0), 0);
  const cardBalance = cards.reduce((s, a) => s + (a.balance ?? 0), 0);
  const dpd12 = dpdInWindow(accounts, ref, 12);
  const dpd24 = dpdInWindow(accounts, ref, 24);
  const dpd6 = dpdInWindow(accounts, ref, 6);
  const opened = accounts.map((a) => a.opened_on).filter((d): d is string => Boolean(d));
  const enqAges = report.enquiries.map((e) => (e.date <= ref ? monthsBetween(e.date, ref) : 0));
  const secured = accounts.filter((a) => SECURED_TYPES.has(a.type)).length;
  const max = (xs: number[]) => (xs.length ? Math.max(...xs) : 0);

  return {
    credit_score: report.credit_score ?? null,
    has_score: report.credit_score != null,
    total_accounts: accounts.length,
    active_accounts: open.length,
    closed_accounts: accounts.length - open.length,
    total_outstanding: r(open.reduce((s, a) => s + (a.balance ?? 0), 0), 2),
    total_overdue: r(accounts.reduce((s, a) => s + (a.overdue ?? 0), 0), 2),
    total_existing_emi: r(accounts.reduce((s, a) => s + accountEmi(a), 0), 2),
    // null when there is no open card: "no utilisation" is not "0% utilisation".
    credit_utilisation: cardLimit > 0 ? r(cardBalance / cardLimit, 4) : null,
    max_dpd_12m: max(dpd12),
    max_dpd_24m: max(dpd24),
    dpd_30_plus_12m: dpd12.filter((d) => d >= 30).length,
    dpd_30_plus_24m: dpd24.filter((d) => d >= 30).length,
    dpd_60_plus_24m: dpd24.filter((d) => d >= 60).length,
    dpd_90_plus_24m: dpd24.filter((d) => d >= 90).length,
    written_off_count: accounts.filter((a) => a.written_off).length,
    settled_count: accounts.filter((a) => a.settled).length,
    enquiries_3m: enqAges.filter((m) => m < 3).length,
    enquiries_6m: enqAges.filter((m) => m < 6).length,
    enquiries_12m: enqAges.filter((m) => m < 12).length,
    credit_age_months: opened.length ? monthsBetween(opened.reduce((a, b) => (a < b ? a : b)), ref) : 0,
    avg_account_age_months: opened.length ? r(opened.reduce((s, d) => s + monthsBetween(d, ref), 0) / opened.length, 1) : 0,
    secured_accounts: secured,
    unsecured_accounts: accounts.length - secured,
    secured_share: accounts.length ? r(secured / accounts.length, 4) : 0,
    recent_delinquency: dpd6.some((d) => d >= 30),
    thin_file: report.credit_score == null || accounts.length === 0,
  };
}

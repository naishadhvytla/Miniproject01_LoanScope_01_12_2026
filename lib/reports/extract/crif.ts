/**
 * Parser for CRIF High Mark reports, including aggregator-issued ones
 * ("Powered by CRIF"). Account blocks interleave several columns on each line,
 * so fields are read with "Label :  value" patterns inside each block that
 * starts at "Account Overview".
 *
 * Limitation: CRIF marks on-time months with icons that have no text, so only
 * explicit DPD numbers and "---" (not reported) can be read from the text layer.
 */
import { DATE_RE, looksLikeAccountType, maskMobile, maskPan, normaliseAccountType, parseDate, parseIntLoose, parseMoney, parsePercent } from "./common";
import { newResult, type Account, type DpdEntry, type Enquiry, type ParseResult } from "./types";

const MONEY_RE = String.raw`(₹\s?[\d,]+(?:\.\d+)?|NA|-)`;
const LENDER_TYPE_CODES = new Set(["ARC", "CCC", "COP", "CRA", "DTC", "FRB", "HFC", "INS", "MFI", "NAB", "NBF", "NHB", "OFI", "P2P", "PMB", "PRB", "RRB", "SBR", "SFB", "SFC", "SHG"]);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function field(block: string, label: string, pattern: string): string | null {
  const m = block.match(new RegExp(`${escape(label)}\\s*:\\s*${pattern}`));
  return m ? m[1]! : null;
}

function parseAccount(blockLines: string[]): Account | null {
  const block = blockLines.join("\n");
  let statusText = field(block, "Status", "([A-Za-z]+)") ?? "";
  const sm = block.match(/Account \d+\s+(Closed|Active)/);
  if (sm) statusText = sm[1]!;

  const accountType = blockLines.map((l) => l.trim()).find((l) => looksLikeAccountType(l)) ?? null;
  let lender: string | null = null;
  const gi = blockLines.findIndex((l) => l.includes("Credit Grantor"));
  if (gi >= 0) {
    for (const candidate of blockLines.slice(gi + 1, gi + 4)) {
      const c = candidate.trim();
      if (c && !c.includes(":") && c.toUpperCase() === c && !LENDER_TYPE_CODES.has(c) && !/\d/.test(c)) {
        lender = c;
        break;
      }
    }
  }

  let accountNo: string | null = null;
  const ai = blockLines.findIndex((l) => l.trim().startsWith("Account #"));
  if (ai >= 0) {
    for (const candidate of blockLines.slice(ai, ai + 4)) {
      const m = candidate.match(/\b([X\d]{6,})\b/);
      if (m) {
        accountNo = m[1]!;
        break;
      }
    }
  }

  // Repayment timeline rows: "2025  ---  030  ..." (a year, then up to 12 tokens).
  const dpd: DpdEntry[] = [];
  for (const ln of blockLines) {
    for (const m of ln.matchAll(/\b(20\d{2})((?:\s+(?:---|\d{1,3}|STD|SMA|SUB|DBT|LSS|XXX))+)/g)) {
      const year = Number(m[1]);
      const tokens = m[2]!.trim().split(/\s+/);
      if (tokens.length === 12) {
        tokens.forEach((code, i) => {
          if (code !== "---") dpd.push({ month: `${year}-${String(i + 1).padStart(2, "0")}`, value: code });
        });
      }
    }
  }

  const emiText = field(block, "EMI", String.raw`(₹\s?[\d,]+|NA)`);
  let closedOn: string | null = null;
  const ci = blockLines.findIndex((l) => l.includes("Closed on"));
  if (ci >= 0) {
    const m = blockLines.slice(ci, ci + 2).join(" ").match(new RegExp(DATE_RE));
    if (m) closedOn = parseDate(m[1]);
  }

  if (!lender && !accountType) return null;
  return {
    lender: lender ?? "Unknown lender",
    type: normaliseAccountType(accountType),
    ownership: field(block, "Ownership", "([A-Za-z]+)"),
    sanctioned: parseMoney(field(block, "Amount", MONEY_RE)),
    credit_limit: parseMoney(field(block, "Credit Limit", MONEY_RE)),
    balance: parseMoney(field(block, "Balance", MONEY_RE)),
    overdue: parseMoney(field(block, "Overdue", MONEY_RE)),
    emi: parseMoney(emiText),
    rate: parsePercent(field(block, "ROI", String.raw`([\d.]+%)`)),
    tenure_months: parseIntLoose(field(block, "Repayment Tenure", String.raw`(\d+)`)),
    status: statusText.toLowerCase() === "closed" || closedOn ? "closed" : "open",
    written_off: /written[- ]off/i.test(block),
    settled: /\bsettled\b/i.test(block),
    dpd_history: dpd,
    opened_on: parseDate(field(block, "Opened Date", DATE_RE)),
    closed_on: closedOn,
    last_reported_on: parseDate(field(block, "Last Reported", DATE_RE)),
    account_number_masked: accountNo ? "X".repeat(Math.max(0, accountNo.length - 4)) + accountNo.slice(-4) : null,
  };
}

export function parseCrif(lines: string[]): ParseResult {
  const result = newResult("crif");
  const report = result.report;
  const text = lines.join("\n");
  let m: RegExpMatchArray | null;

  if ((m = text.match(/Reference ID:\s*([A-Z0-9-]+)/))) {
    report.report_number = m[1];
    result.found.add("report_number");
  }
  if ((m = text.match(new RegExp(String.raw`Date of Issued?:\s*` + DATE_RE)))) {
    report.report_date = parseDate(m[1]);
    result.found.add("report_date");
  }
  if ((m = text.match(/Your Credit Score\s*\n\s*(\d{3}|NH|NA|-1)\b/))) {
    if (/^\d+$/.test(m[1]!)) report.credit_score = Number(m[1]);
    else report.score_note = m[1];
    result.found.add("credit_score");
  }
  if ((m = text.match(/^Hi,\s*(.+)$/m))) {
    report.name = m[1]!.replace("Credit Report", "").trim();
    result.found.add("name");
  }
  if ((m = text.match(new RegExp(String.raw`Date of Birth\s*:?\s*` + DATE_RE)))) {
    report.dob = parseDate(m[1]);
    result.found.add("dob");
  }
  if ((m = text.match(/\b([A-Z0-9*X•]{10})\s*\[PAN\]/))) {
    const pan = m[1]!;
    if (/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) result.panFull = pan;
    report.pan_masked = maskPan(pan);
    result.found.add("pan");
  }
  if ((m = text.match(/Phone Number[^\n]*\n\s*(\d{10})/))) report.mobile_masked = maskMobile(m[1]);
  if ((m = text.match(/Total Current Balance\s*\n?\s*(₹\s?[\d,]+)/))) {
    const value = parseMoney(m[1]);
    if (value !== null) result.statedTotals.total_balance = value;
  }

  // Accounts: split into blocks at each "Account Overview".
  const blocks: string[][] = [];
  let current: string[] | null = null;
  for (const ln of lines) {
    const s = ln.trim();
    if (s.startsWith("Account Overview")) {
      if (current?.length) blocks.push(current);
      current = [];
      continue;
    }
    if (current !== null) {
      if (s.startsWith("Inquiries") || s.startsWith("Enquiries") || s.startsWith("Glossary")) {
        blocks.push(current);
        current = null;
        continue;
      }
      current.push(ln);
    }
  }
  if (current?.length) blocks.push(current);
  report.accounts = blocks.map(parseAccount).filter((a): a is Account => a !== null);
  if (report.accounts.length || /Number of Accounts[^\n]*\n\s*0\b/.test(text)) result.found.add("accounts");

  // Enquiries: rows of "TYPE  DD-MM-YYYY  AMOUNT" with lender names on nearby lines.
  const enquiries: Enquiry[] = [];
  let inEnquiries = false;
  let lenderParts: string[] = [];
  const rowRe = new RegExp(String.raw`^(?:(.*?)\s{2,})?(.+?)\s{2,}` + DATE_RE + String.raw`\s{2,}([\d,]+)$`);
  for (const ln of lines) {
    const s = ln.trim();
    if (s.startsWith("Inquiries") || s.startsWith("Enquiries")) {
      inEnquiries = true;
      continue;
    }
    if (!inEnquiries) continue;
    if (s.startsWith("Glossary") || s.startsWith("Powered by")) break;
    if (s.startsWith("CREDIT GRANTOR")) continue;
    const row = s.match(rowRe);
    if (row) {
      const lender = (row[1] ?? "").trim();
      const date = parseDate(row[3]);
      if (date) {
        enquiries.push({
          date,
          lender: [...lenderParts, lender].join(" ").trim() || "Unknown lender",
          purpose: row[2]!.trim(),
          amount: parseMoney(row[4]) || null,
        });
      }
      lenderParts = [];
    } else if (s && s.toUpperCase() === s && !/\d/.test(s)) {
      // Lender names wrap above or below the row; attach to the closest row.
      const last = enquiries.at(-1);
      if (last && last.lender && lenderParts.length === 0 && /(LIMITED|LTD|BANK)$/.test(s)) last.lender = `${last.lender} ${s}`.trim();
      else lenderParts.push(s);
    }
  }
  report.enquiries = enquiries;
  return result;
}

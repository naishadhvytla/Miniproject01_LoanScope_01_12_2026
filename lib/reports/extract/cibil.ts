/**
 * Parser for TransUnion CIBIL reports (myscore.cibil.com "print report" layout).
 * The layout is a list of "label  value" lines, or a label line followed by its
 * value line, grouped under section headings. We walk the lines once, tracking
 * which section we are in.
 */
import { maskMobile, maskPan, monthKey, normaliseAccountType, parseDate, parseIntLoose, parseMoney, parsePercent, splitPair } from "./common";
import { newResult, type Account, type DpdEntry, type Enquiry, type ParseResult } from "./types";

const SECTION_HEADERS: Record<string, string> = {
  "PERSONAL DETAILS": "personal",
  "IDENTIFICATION DETAILS": "ids",
  "ADDRESS DETAILS": "address",
  "CONTACT DETAILS": "contact",
  "EMAIL DETAILS": "email",
  "EMPLOYMENT DETAILS": "employment",
  "OPEN ACCOUNTS": "open",
  "CLOSED ACCOUNTS": "closed",
  "ENQUIRY DETAILS": "enquiries",
};
/** Labels whose value sits on the NEXT line. */
const NEXT_LINE_LABELS = new Set(["Name", "Member Name", "Account Type", "Account Number", "Ownership", "Address", "Email ID", "Payment Start Date", "Payment End Date"]);
const NOISE = /(myscore\.cibil\.com|^\d{1,2}\/\d{1,2}\/\d{2}, \d{1,2}:\d{2} [AP]M|^SAMPLE REPORT - )/;

function maskAccount(number: string | undefined): string | null {
  if (!number) return null;
  const digits = number.replace(/\s/g, "");
  return "X".repeat(Math.max(0, digits.length - 4)) + digits.slice(-4);
}

function accountFrom(fields: Record<string, string>, dpd: DpdEntry[], status: string): Account {
  const writtenOff = parseMoney(fields["Written-off Amount (Total)"]);
  const settled = parseMoney(fields["Settlement Amount"]);
  const facility = (fields["Credit Facility Status"] ?? "").toLowerCase();
  const closedOn = (fields["Date Closed"] ?? "-").trim();
  return {
    lender: (fields["Member Name"] ?? "Unknown lender").trim(),
    type: normaliseAccountType(fields["Account Type"]),
    ownership: fields["Ownership"] ?? null,
    sanctioned: parseMoney(fields["Sanctioned Amount"]) || parseMoney(fields["High Credit"]),
    credit_limit: parseMoney(fields["Credit Limit"]),
    balance: parseMoney(fields["Current Balance"]),
    overdue: parseMoney(fields["Amount Overdue"]),
    emi: parseMoney(fields["EMI Amount"]),
    rate: parsePercent(fields["Rate of Interest"]),
    tenure_months: parseIntLoose(fields["Repayment Tenure"]),
    status: status === "closed" || !["", "-"].includes(closedOn) ? "closed" : "open",
    written_off: Boolean(writtenOff) || facility.includes("written"),
    settled: Boolean(settled) || facility.includes("settled"),
    dpd_history: dpd,
    opened_on: parseDate(fields["Date Opened / Disbursed"]),
    closed_on: parseDate(fields["Date Closed"]),
    last_reported_on: parseDate(fields["Date Reported And Certified"]),
    account_number_masked: maskAccount(fields["Account Number"]),
  };
}

export function parseCibil(lines: string[]): ParseResult {
  const result = newResult("cibil");
  const report = result.report;
  let section = "header";
  let pendingLabel: string | null = null;
  let current: Record<string, string> | null = null;
  let currentDpd: DpdEntry[] = [];
  let currentEnquiry: Record<string, string> | null = null;
  const addresses: string[] = [];
  let addressBuffer: string[] = [];
  const accounts: Account[] = [];
  const enquiries: Enquiry[] = [];

  const flushAccount = () => {
    if (current && current["Member Name"]) accounts.push(accountFrom(current, currentDpd, section === "open" || section === "closed" ? section : "open"));
    current = null;
    currentDpd = [];
  };
  const flushEnquiry = () => {
    if (currentEnquiry && currentEnquiry["Member Name"]) {
      const d = parseDate(currentEnquiry["Date of Enquiry"]);
      if (d) enquiries.push({ date: d, lender: currentEnquiry["Member Name"], purpose: currentEnquiry["Enquiry Purpose"] ?? null, amount: parseMoney(currentEnquiry["Enquiry Amount"]) });
    }
    currentEnquiry = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || NOISE.test(line)) continue;

    let m = line.match(/Control Number\s*:\s*([\d,]+)/);
    if (m) {
      report.report_number = m[1]!.replaceAll(",", "");
      result.found.add("report_number");
    }
    m = line.match(/Your CIBIL Score is\s+(\d{3}|NH|NA|-1)\b.*?Date\s*:\s*(\d{2}\/\d{2}\/\d{4})/);
    if (m) {
      if (/^\d+$/.test(m[1]!)) report.credit_score = Number(m[1]);
      else report.score_note = m[1];
      report.report_date = parseDate(m[2]);
      result.found.add("credit_score").add("report_date");
      continue;
    }
    if (section === "header" && (m = line.match(/^Date\s*:\s*(\d{2}\/\d{2}\/\d{4})$/))) {
      report.report_date = report.report_date ?? parseDate(m[1]);
      result.found.add("report_date");
      continue;
    }

    if (line in SECTION_HEADERS) {
      if (section === "open" || section === "closed") flushAccount();
      if (section === "enquiries") flushEnquiry();
      if (section === "address" && addressBuffer.length) {
        addresses.push(addressBuffer.join(" "));
        addressBuffer = [];
      }
      section = SECTION_HEADERS[line]!;
      pendingLabel = null;
      continue;
    }
    if (["ALL ACCOUNTS", "ACCOUNT DETAILS", "PAYMENT STATUS"].includes(line)) continue;

    if (pendingLabel) {
      const label: string = pendingLabel;
      pendingLabel = null;
      if (section === "personal" && label === "Name") {
        report.name = line;
        result.found.add("name");
        continue;
      }
      if (section === "open" || section === "closed") {
        if (label === "Member Name") {
          flushAccount();
          current = {};
        }
        if (current !== null) (current as Record<string, string>)[label] = line;
        continue;
      }
      if (section === "enquiries" && label === "Member Name") {
        flushEnquiry();
        currentEnquiry = { "Member Name": line };
        continue;
      }
      if (section === "address" && label === "Address") {
        addressBuffer = [line];
        continue;
      }
      continue;
    }

    if (NEXT_LINE_LABELS.has(line)) {
      if (section === "address" && line === "Address" && addressBuffer.length) {
        addresses.push(addressBuffer.join(" "));
        addressBuffer = [];
      }
      pendingLabel = line;
      continue;
    }

    const pair = splitPair(line);
    if (section === "personal" && pair && pair[0] === "Date Of Birth") {
      report.dob = parseDate(pair[1]);
      result.found.add("dob");
    } else if (section === "ids" && pair && pair[0] === "ID Number" && /^[A-Z]{5}\d{4}[A-Z]$/.test(pair[1])) {
      result.panFull = pair[1];
      report.pan_masked = maskPan(pair[1]);
      result.found.add("pan");
    } else if (section === "address") {
      if (pair && ["Category", "Residence Code", "Date Reported"].includes(pair[0])) {
        if (addressBuffer.length) {
          addresses.push(addressBuffer.join(" "));
          addressBuffer = [];
        }
      } else if (addressBuffer.length) addressBuffer.push(line);
    } else if (section === "contact" && pair && pair[0] === "Telephone Number") {
      report.mobile_masked = maskMobile(pair[1]);
    } else if ((section === "open" || section === "closed") && current !== null) {
      const dm = line.match(/^([A-Z][a-z]{2}) (\d{4})\s+(\S+)$/);
      if (dm) {
        const key = monthKey(dm[1]!, Number(dm[2]));
        if (key) currentDpd.push({ month: key, value: dm[3]! });
      } else if (pair) (current as Record<string, string>)[pair[0]] = pair[1];
    } else if (section === "enquiries" && currentEnquiry !== null && pair) {
      (currentEnquiry as Record<string, string>)[pair[0]] = pair[1];
    }
  }

  if (section === "open" || section === "closed") flushAccount();
  flushEnquiry();
  if (addressBuffer.length) addresses.push(addressBuffer.join(" "));

  report.accounts = accounts;
  report.enquiries = enquiries;
  report.addresses = addresses.slice(0, 5);
  if (accounts.length || lines.some((raw) => raw.includes("No Account Information Reported"))) result.found.add("accounts");
  return result;
}

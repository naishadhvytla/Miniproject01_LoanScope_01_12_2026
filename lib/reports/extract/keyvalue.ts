/**
 * Generic "Key: value" parser used for Experian- and Equifax-style reports.
 * Real layouts vary a lot between channels; this parser reads the common
 * "Label: value" format. Anything it misses is filled by the AI reading and
 * reflected in field confidence.
 */
import { maskMobile, maskPan, normaliseAccountType, parseDate, parseIntLoose, parseMoney, parsePercent } from "./common";
import { newResult, type Bureau, type DpdEntry, type ParseResult } from "./types";

const KV = /^([A-Za-z][A-Za-z /#().'-]{1,40}?)\s*:\s*(.+)$/;

function kv(line: string): [string, string] | null {
  const m = line.trim().match(KV);
  return m ? [m[1]!.trim().toLowerCase(), m[2]!.trim()] : null;
}

export function parseKeyValue(lines: string[], bureau: Bureau): ParseResult {
  const result = newResult(bureau);
  const report = result.report;
  const accounts: Record<string, string>[] = [];
  const dpdRows: DpdEntry[][] = [];
  const enquiries: Record<string, string>[] = [];
  let mode = "header";

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const upper = line.toUpperCase();
    if (/^(ACCOUNT|TRADELINE)\s+\d+$/.test(upper)) {
      accounts.push({});
      dpdRows.push([]);
      mode = "account";
      continue;
    }
    if (/^(ENQUIRY|INQUIRY)\s+\d+$/.test(upper)) {
      enquiries.push({});
      mode = "enquiry";
      continue;
    }
    if (upper === "CREDIT ACCOUNTS" || upper === "ACCOUNTS") {
      mode = "accounts";
      continue;
    }

    const sm = line.match(/(?:credit\s+)?score\s*:?\s+(\d{3}|NH|NA|-1)\b/i);
    if (sm && report.credit_score == null && report.score_note == null && mode === "header") {
      if (/^\d+$/.test(sm[1]!)) report.credit_score = Number(sm[1]);
      else report.score_note = sm[1];
      result.found.add("credit_score");
    }

    if (mode === "account") {
      const hist = [...line.matchAll(/(\d{4}-\d{2})\s*[:=]\s*([A-Z0-9-]{1,3})/g)];
      if (hist.length > 1) {
        dpdRows.at(-1)!.push(...hist.map((h) => ({ month: h[1]!, value: h[2]! })));
        continue;
      }
    }

    const pair = kv(line);
    if (!pair) continue;
    const [key, value] = pair;
    if (mode === "account" && accounts.length) accounts.at(-1)![key] = value;
    else if (mode === "enquiry" && enquiries.length) enquiries.at(-1)![key] = value;
    else if (["report number", "report id", "control number"].includes(key)) {
      report.report_number = value;
      result.found.add("report_number");
    } else if (["report date", "date of report", "date"].includes(key)) {
      report.report_date = parseDate(value);
      result.found.add("report_date");
    } else if (["name", "consumer name", "full name"].includes(key)) {
      report.name = value;
      result.found.add("name");
    } else if (["date of birth", "dob"].includes(key)) {
      report.dob = parseDate(value);
      result.found.add("dob");
    } else if (["pan", "income tax id", "pan number"].includes(key)) {
      const pan = value.replace(/\s/g, "").toUpperCase();
      if (/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) result.panFull = pan;
      report.pan_masked = maskPan(pan);
      result.found.add("pan");
    } else if (["mobile", "mobile number", "phone"].includes(key)) {
      report.mobile_masked = maskMobile(value);
    } else if (key === "address") {
      report.addresses.push(value);
    } else if (["total outstanding", "total current balance", "total balance"].includes(key)) {
      const v = parseMoney(value);
      if (v !== null) result.statedTotals.total_balance = v;
    }
  }

  accounts.forEach((f, i) => {
    const status = (f["status"] ?? f["account status"] ?? "open").toLowerCase();
    report.accounts.push({
      lender: f["lender"] || f["member name"] || f["institution"] || "Unknown lender",
      type: normaliseAccountType(f["account type"] ?? f["type"]),
      ownership: f["ownership"] ?? null,
      sanctioned: parseMoney(f["sanctioned amount"] ?? f["loan amount"]),
      credit_limit: parseMoney(f["credit limit"]),
      balance: parseMoney(f["current balance"] ?? f["balance"]),
      overdue: parseMoney(f["amount overdue"] ?? f["overdue"]),
      emi: parseMoney(f["emi"] ?? f["emi amount"]),
      rate: parsePercent(f["rate of interest"] ?? f["interest rate"]),
      tenure_months: parseIntLoose(f["tenure"] ?? f["repayment tenure"]),
      status: status.includes("closed") || status.includes("settled") || f["date closed"] ? "closed" : "open",
      written_off: status.includes("written") || Boolean(parseMoney(f["written-off amount"])),
      settled: status.includes("settled") || Boolean(parseMoney(f["settlement amount"])),
      dpd_history: dpdRows[i] ?? [],
      opened_on: parseDate(f["date opened"] ?? f["opened on"]),
      closed_on: parseDate(f["date closed"] ?? f["closed on"]),
      last_reported_on: parseDate(f["date reported"] ?? f["last reported"]),
      account_number_masked: f["account number"] ?? null,
    });
  });
  for (const f of enquiries) {
    const d = parseDate(f["date"] ?? f["date of enquiry"]);
    if (d) {
      report.enquiries.push({
        date: d,
        lender: f["lender"] || f["member name"] || "Unknown lender",
        purpose: f["purpose"] ?? f["enquiry purpose"] ?? null,
        amount: parseMoney(f["amount"] ?? f["enquiry amount"]),
      });
    }
  }
  if (report.accounts.length || lines.some((l) => l.toLowerCase().includes("no accounts"))) result.found.add("accounts");
  return result;
}

"""Generic "Key: value" parser used for Experian- and Equifax-style reports.

Real Experian/Equifax layouts vary a lot between channels; this parser reads
the common "Label: value" format (and our synthetic samples). Anything it
misses is filled by the LLM extractor and reflected in field confidence.
"""

import re

from app.schemas import Account, DpdEntry, Enquiry, ExtractedReport

from .common import (
    ParseResult,
    mask_mobile,
    mask_pan,
    normalise_account_type,
    parse_date,
    parse_int,
    parse_money,
    parse_percent,
)

KV = re.compile(r"^([A-Za-z][A-Za-z /#().'-]{1,40}?)\s*:\s*(.+)$")


def _kv(line: str) -> tuple[str, str] | None:
    m = KV.match(line.strip())
    return (m.group(1).strip().lower(), m.group(2).strip()) if m else None


def parse(lines: list[str], bureau: str) -> ParseResult:
    report = ExtractedReport(bureau=bureau)  # type: ignore[arg-type]
    result = ParseResult(report=report)
    accounts: list[dict[str, str]] = []
    dpd_rows: list[list[DpdEntry]] = []
    enquiries: list[dict[str, str]] = []
    mode = "header"

    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        upper = line.upper()
        if re.match(r"^(ACCOUNT|TRADELINE)\s+\d+$", upper):
            accounts.append({})
            dpd_rows.append([])
            mode = "account"
            continue
        if re.match(r"^(ENQUIRY|INQUIRY)\s+\d+$", upper):
            enquiries.append({})
            mode = "enquiry"
            continue
        if upper in ("CREDIT ACCOUNTS", "ACCOUNTS"):
            mode = "accounts"
            continue

        # Score lines: "Experian Credit Score  782" or "Credit Score: 782"
        if m := re.search(r"(?:credit\s+)?score\s*:?\s+(\d{3}|NH|NA|-1)\b", line, re.I):
            if report.credit_score is None and report.score_note is None and mode == "header":
                if m.group(1).isdigit():
                    report.credit_score = int(m.group(1))
                else:
                    report.score_note = m.group(1)
                result.found.add("credit_score")

        # Payment history row inside an account: "Payment History 2026-05: 0, 2026-04: 030, ..."
        if (
            mode == "account"
            and (hist := re.findall(r"(\d{4}-\d{2})\s*[:=]\s*([A-Z0-9-]{1,3})", line))
            and len(hist) > 1
        ):
            dpd_rows[-1].extend(DpdEntry(month=mo, value=v) for mo, v in hist)
            continue

        kv = _kv(line)
        if not kv:
            continue
        key, value = kv
        if mode == "account" and accounts:
            accounts[-1][key] = value
        elif mode == "enquiry" and enquiries:
            enquiries[-1][key] = value
        else:
            if key in ("report number", "report id", "control number"):
                report.report_number = value
                result.found.add("report_number")
            elif key in ("report date", "date of report", "date"):
                report.report_date = parse_date(value)
                result.found.add("report_date")
            elif key in ("name", "consumer name", "full name"):
                report.name = value
                result.found.add("name")
            elif key in ("date of birth", "dob"):
                report.dob = parse_date(value)
                result.found.add("dob")
            elif key in ("pan", "income tax id", "pan number"):
                pan = re.sub(r"\s", "", value).upper()
                if re.fullmatch(r"[A-Z]{5}\d{4}[A-Z]", pan):
                    result.pan_full = pan
                report.pan_masked = mask_pan(pan)
                result.found.add("pan")
            elif key in ("mobile", "mobile number", "phone"):
                report.mobile_masked = mask_mobile(value)
            elif key == "address":
                report.addresses.append(value)
            elif key in ("total outstanding", "total current balance", "total balance"):
                if (v := parse_money(value)) is not None:
                    result.stated_totals["total_balance"] = v

    for fields, dpd in zip(accounts, dpd_rows, strict=True):
        status = (fields.get("status") or fields.get("account status") or "open").lower()
        report.accounts.append(
            Account(
                lender=fields.get("lender")
                or fields.get("member name")
                or fields.get("institution")
                or "Unknown lender",
                type=normalise_account_type(fields.get("account type") or fields.get("type")),  # type: ignore[arg-type]
                ownership=fields.get("ownership"),
                sanctioned=parse_money(fields.get("sanctioned amount") or fields.get("loan amount")),
                credit_limit=parse_money(fields.get("credit limit")),
                balance=parse_money(fields.get("current balance") or fields.get("balance")),
                overdue=parse_money(fields.get("amount overdue") or fields.get("overdue")),
                emi=parse_money(fields.get("emi") or fields.get("emi amount")),
                rate=parse_percent(fields.get("rate of interest") or fields.get("interest rate")),
                tenure_months=parse_int(fields.get("tenure") or fields.get("repayment tenure")),
                status="closed" if "closed" in status or "settled" in status or fields.get("date closed") else "open",
                written_off="written" in status or bool(parse_money(fields.get("written-off amount"))),
                settled="settled" in status or bool(parse_money(fields.get("settlement amount"))),
                dpd_history=dpd,
                opened_on=parse_date(fields.get("date opened") or fields.get("opened on")),
                closed_on=parse_date(fields.get("date closed") or fields.get("closed on")),
                last_reported_on=parse_date(fields.get("date reported") or fields.get("last reported")),
                account_number_masked=fields.get("account number"),
            )
        )
    for fields in enquiries:
        if (d := parse_date(fields.get("date") or fields.get("date of enquiry"))) is not None:
            report.enquiries.append(
                Enquiry(
                    date=d,
                    lender=fields.get("lender") or fields.get("member name") or "Unknown lender",
                    purpose=fields.get("purpose") or fields.get("enquiry purpose"),
                    amount=parse_money(fields.get("amount") or fields.get("enquiry amount")),
                )
            )
    if report.accounts or any("no accounts" in ln.lower() for ln in lines):
        result.found.add("accounts")
    return result

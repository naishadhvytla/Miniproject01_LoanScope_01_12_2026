"""Parser for TransUnion CIBIL reports (myscore.cibil.com "print report" layout).

The layout is a list of "label  value" lines, or a label line followed by
its value line, grouped under section headings. We walk the lines once,
tracking which section we are in.
"""

import re

from app.schemas import Account, DpdEntry, Enquiry, ExtractedReport

from .common import (
    ParseResult,
    mask_mobile,
    mask_pan,
    month_key,
    normalise_account_type,
    parse_date,
    parse_int,
    parse_money,
    parse_percent,
    split_pair,
)

SECTION_HEADERS = {
    "PERSONAL DETAILS": "personal",
    "IDENTIFICATION DETAILS": "ids",
    "ADDRESS DETAILS": "address",
    "CONTACT DETAILS": "contact",
    "EMAIL DETAILS": "email",
    "EMPLOYMENT DETAILS": "employment",
    "OPEN ACCOUNTS": "open",
    "CLOSED ACCOUNTS": "closed",
    "ENQUIRY DETAILS": "enquiries",
}
# Labels whose value sits on the NEXT line.
NEXT_LINE_LABELS = {
    "Name",
    "Member Name",
    "Account Type",
    "Account Number",
    "Ownership",
    "Address",
    "Email ID",
    "Payment Start Date",
    "Payment End Date",
}
NOISE = re.compile(r"(myscore\.cibil\.com|^\d{1,2}/\d{1,2}/\d{2}, \d{1,2}:\d{2} [AP]M|^SAMPLE REPORT - )")


def _account_from(fields: dict[str, str], dpd: list[DpdEntry], status: str) -> Account:
    written_off = parse_money(fields.get("Written-off Amount (Total)"))
    settled = parse_money(fields.get("Settlement Amount"))
    facility = (fields.get("Credit Facility Status") or "").lower()
    return Account(
        lender=fields.get("Member Name", "Unknown lender").strip(),
        type=normalise_account_type(fields.get("Account Type")),  # type: ignore[arg-type]
        ownership=fields.get("Ownership"),
        sanctioned=parse_money(fields.get("Sanctioned Amount")) or parse_money(fields.get("High Credit")),
        credit_limit=parse_money(fields.get("Credit Limit")),
        balance=parse_money(fields.get("Current Balance")),
        overdue=parse_money(fields.get("Amount Overdue")),
        emi=parse_money(fields.get("EMI Amount")),
        rate=parse_percent(fields.get("Rate of Interest")),
        tenure_months=parse_int(fields.get("Repayment Tenure")),
        status="closed" if status == "closed" or fields.get("Date Closed", "-").strip() not in ("", "-") else "open",
        written_off=bool(written_off) or "written" in facility,
        settled=bool(settled) or "settled" in facility,
        dpd_history=dpd,
        opened_on=parse_date(fields.get("Date Opened / Disbursed")),
        closed_on=parse_date(fields.get("Date Closed")),
        last_reported_on=parse_date(fields.get("Date Reported And Certified")),
        account_number_masked=_mask_account(fields.get("Account Number")),
    )


def _mask_account(number: str | None) -> str | None:
    if not number:
        return None
    digits = re.sub(r"\s", "", number)
    return ("X" * max(0, len(digits) - 4)) + digits[-4:]


def parse(lines: list[str]) -> ParseResult:
    report = ExtractedReport(bureau="cibil")
    result = ParseResult(report=report)
    section = "header"
    pending_label: str | None = None
    current: dict[str, str] | None = None
    current_dpd: list[DpdEntry] = []
    current_enquiry: dict[str, str] | None = None
    addresses: list[str] = []
    address_buffer: list[str] = []
    accounts: list[Account] = []
    enquiries: list[Enquiry] = []

    def flush_account() -> None:
        nonlocal current, current_dpd
        if current and current.get("Member Name"):
            accounts.append(_account_from(current, current_dpd, section if section in ("open", "closed") else "open"))
        current, current_dpd = None, []

    def flush_enquiry() -> None:
        nonlocal current_enquiry
        if current_enquiry and current_enquiry.get("Member Name"):
            d = parse_date(current_enquiry.get("Date of Enquiry"))
            if d:
                enquiries.append(
                    Enquiry(
                        date=d,
                        lender=current_enquiry["Member Name"],
                        purpose=current_enquiry.get("Enquiry Purpose"),
                        amount=parse_money(current_enquiry.get("Enquiry Amount")),
                    )
                )
        current_enquiry = None

    for raw in lines:
        line = raw.strip()
        if not line or NOISE.search(line):
            continue

        # ---- header facts (anywhere before sections) ----
        if m := re.search(r"Control Number\s*:\s*([\d,]+)", line):
            report.report_number = m.group(1).replace(",", "")
            result.found.add("report_number")
        if m := re.search(r"Your CIBIL Score is\s+(\d{3}|NH|NA|-1)\b.*?Date\s*:\s*(\d{2}/\d{2}/\d{4})", line):
            score = m.group(1)
            if score.isdigit():
                report.credit_score = int(score)
            else:
                report.score_note = score
            report.report_date = parse_date(m.group(2))
            result.found.update({"credit_score", "report_date"})
            continue
        if section == "header" and (m := re.match(r"^Date\s*:\s*(\d{2}/\d{2}/\d{4})$", line)):
            report.report_date = report.report_date or parse_date(m.group(1))
            result.found.add("report_date")
            continue

        # ---- section switches ----
        if line in SECTION_HEADERS:
            if section in ("open", "closed"):
                flush_account()
            if section == "enquiries":
                flush_enquiry()
            if section == "address" and address_buffer:
                addresses.append(" ".join(address_buffer))
                address_buffer = []
            section = SECTION_HEADERS[line]
            pending_label = None
            continue
        if line in ("ALL ACCOUNTS", "ACCOUNT DETAILS", "PAYMENT STATUS"):
            continue

        # ---- "label" then value on the next line ----
        if pending_label:
            label, pending_label = pending_label, None
            if section == "personal" and label == "Name":
                report.name = line
                result.found.add("name")
                continue
            if section in ("open", "closed"):
                if label == "Member Name":
                    flush_account()
                    current = {}
                if current is not None:
                    current[label] = line
                continue
            if section == "enquiries" and label == "Member Name":
                flush_enquiry()
                current_enquiry = {"Member Name": line}
                continue
            if section == "address" and label == "Address":
                address_buffer = [line]
                continue
            continue

        if line in NEXT_LINE_LABELS:
            if section == "address" and line == "Address" and address_buffer:
                addresses.append(" ".join(address_buffer))
                address_buffer = []
            pending_label = line
            continue

        pair = split_pair(line)

        if section == "personal" and pair and pair[0] == "Date Of Birth":
            report.dob = parse_date(pair[1])
            result.found.add("dob")
        elif section == "ids" and pair and pair[0] == "ID Number" and re.fullmatch(r"[A-Z]{5}\d{4}[A-Z]", pair[1]):
            result.pan_full = pair[1]
            report.pan_masked = mask_pan(pair[1])
            result.found.add("pan")
        elif section == "address":
            if pair and pair[0] in ("Category", "Residence Code", "Date Reported"):
                if address_buffer:
                    addresses.append(" ".join(address_buffer))
                    address_buffer = []
            elif address_buffer:
                address_buffer.append(line)
        elif section == "contact" and pair and pair[0] == "Telephone Number":
            report.mobile_masked = mask_mobile(pair[1])
        elif section in ("open", "closed") and current is not None:
            if m := re.match(r"^([A-Z][a-z]{2}) (\d{4})\s+(\S+)$", line):
                key = month_key(m.group(1), int(m.group(2)))
                if key:
                    current_dpd.append(DpdEntry(month=key, value=m.group(3)))
            elif pair:
                current[pair[0]] = pair[1]
        elif section == "enquiries" and current_enquiry is not None and pair:
            current_enquiry[pair[0]] = pair[1]

    if section in ("open", "closed"):
        flush_account()
    flush_enquiry()
    if address_buffer:
        addresses.append(" ".join(address_buffer))

    report.accounts = accounts
    report.enquiries = enquiries
    report.addresses = addresses[:5]
    if accounts or any("No Account Information Reported" in raw for raw in lines):
        result.found.add("accounts")
    return result

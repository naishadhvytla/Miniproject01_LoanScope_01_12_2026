"""Parser for CRIF High Mark reports, including aggregator-issued ones
("Powered by CRIF"). Account blocks interleave several columns on each
line, so fields are read with "Label :  value" regexes inside each block
that starts at "Account Overview".

Limitation (documented in README): CRIF marks on-time months with icons
that have no text, so only explicit DPD numbers and "---" (not reported)
can be read from the text layer.
"""

import re

from app.schemas import Account, DpdEntry, Enquiry, ExtractedReport

from .common import (
    DATE_RE,
    ParseResult,
    looks_like_account_type,
    mask_mobile,
    mask_pan,
    normalise_account_type,
    parse_date,
    parse_int,
    parse_money,
    parse_percent,
)

MONEY_RE = r"(₹\s?[\d,]+(?:\.\d+)?|NA|-)"
LENDER_TYPE_CODES = {
    "ARC",
    "CCC",
    "COP",
    "CRA",
    "DTC",
    "FRB",
    "HFC",
    "INS",
    "MFI",
    "NAB",
    "NBF",
    "NHB",
    "OFI",
    "P2P",
    "PMB",
    "PRB",
    "RRB",
    "SBR",
    "SFB",
    "SFC",
    "SHG",
}
MONTH_ORDER = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def _field(block: str, label: str, pattern: str) -> str | None:
    m = re.search(rf"{re.escape(label)}\s*:\s*{pattern}", block)
    return m.group(1) if m else None


def _parse_account(block_lines: list[str]) -> Account | None:
    block = "\n".join(block_lines)
    status_text = _field(block, "Status", r"([A-Za-z]+)") or ""
    if re.search(r"Account \d+\s+(Closed|Active)", block):
        status_text = re.search(r"Account \d+\s+(Closed|Active)", block).group(1)  # type: ignore[union-attr]

    account_type = next((ln.strip() for ln in block_lines if looks_like_account_type(ln.strip())), None)
    lender = None
    for i, ln in enumerate(block_lines):
        if "Credit Grantor" in ln:
            for candidate in block_lines[i + 1 : i + 4]:
                c = candidate.strip()
                if c and ":" not in c and c.upper() == c and c not in LENDER_TYPE_CODES and not re.search(r"\d", c):
                    lender = c
                    break
            break

    account_no = None
    for i, ln in enumerate(block_lines):
        if ln.strip().startswith("Account #"):
            for candidate in block_lines[i : i + 4]:
                if m := re.search(r"\b([X\d]{6,})\b", candidate):
                    account_no = m.group(1)
                    break
            break

    # Repayment timeline rows: "2025  ---  030  ..." (a year then up to 12 tokens).
    dpd: list[DpdEntry] = []
    for ln in block_lines:
        for m in re.finditer(r"\b(20\d{2})((?:\s+(?:---|\d{1,3}|STD|SMA|SUB|DBT|LSS|XXX))+)", ln):
            year = int(m.group(1))
            tokens = m.group(2).split()
            if len(tokens) == 12:  # only fully aligned rows can be mapped to months safely
                for month, code in zip(MONTH_ORDER, tokens, strict=True):
                    if code != "---":
                        dpd.append(DpdEntry(month=f"{year}-{MONTH_ORDER.index(month) + 1:02d}", value=code))

    emi_text = _field(block, "EMI", r"(₹\s?[\d,]+|NA)")
    closed_on = None
    for i, ln in enumerate(block_lines):
        if "Closed on" in ln:
            window = " ".join(block_lines[i : i + 2])
            if m := re.search(DATE_RE, window):
                closed_on = parse_date(m.group(1))
            break

    if not lender and not account_type:
        return None
    return Account(
        lender=lender or "Unknown lender",
        type=normalise_account_type(account_type),  # type: ignore[arg-type]
        ownership=_field(block, "Ownership", r"([A-Za-z]+)"),
        sanctioned=parse_money(_field(block, "Amount", MONEY_RE)),
        credit_limit=parse_money(_field(block, "Credit Limit", MONEY_RE)),
        balance=parse_money(_field(block, "Balance", MONEY_RE)),
        overdue=parse_money(_field(block, "Overdue", MONEY_RE)),
        emi=parse_money(emi_text),
        rate=parse_percent(_field(block, "ROI", r"([\d.]+%)")),
        tenure_months=parse_int(_field(block, "Repayment Tenure", r"(\d+)")),
        status="closed" if status_text.lower() == "closed" or closed_on else "open",
        written_off=bool(re.search(r"written[- ]off", block, re.I)),
        settled=bool(re.search(r"\bsettled\b", block, re.I)),
        dpd_history=dpd,
        opened_on=parse_date(_field(block, "Opened Date", DATE_RE)),
        closed_on=closed_on,
        last_reported_on=parse_date(_field(block, "Last Reported", DATE_RE)),
        account_number_masked=(("X" * max(0, len(account_no) - 4)) + account_no[-4:]) if account_no else None,
    )


def parse(lines: list[str]) -> ParseResult:
    report = ExtractedReport(bureau="crif")
    result = ParseResult(report=report)
    text = "\n".join(lines)

    if m := re.search(r"Reference ID:\s*([A-Z0-9-]+)", text):
        report.report_number = m.group(1)
        result.found.add("report_number")
    if m := re.search(r"Date of Issued?:\s*" + DATE_RE, text):
        report.report_date = parse_date(m.group(1))
        result.found.add("report_date")
    if m := re.search(r"Your Credit Score\s*\n\s*(\d{3}|NH|NA|-1)\b", text):
        if m.group(1).isdigit():
            report.credit_score = int(m.group(1))
        else:
            report.score_note = m.group(1)
        result.found.add("credit_score")
    if m := re.search(r"^Hi,\s*(.+)$", text, re.M):
        report.name = m.group(1).replace("Credit Report", "").strip()
        result.found.add("name")
    if m := re.search(r"Date of Birth\s*:?\s*" + DATE_RE, text):
        report.dob = parse_date(m.group(1))
        result.found.add("dob")
    if m := re.search(r"\b([A-Z0-9*X•]{10})\s*\[PAN\]", text):
        pan = m.group(1)
        if re.fullmatch(r"[A-Z]{5}\d{4}[A-Z]", pan):
            result.pan_full = pan
        report.pan_masked = mask_pan(pan)
        result.found.add("pan")
    if m := re.search(r"Phone Number[^\n]*\n\s*(\d{10})", text):
        report.mobile_masked = mask_mobile(m.group(1))
    if m := re.search(r"Total Current Balance\s*\n?\s*(₹\s?[\d,]+)", text):
        value = parse_money(m.group(1))
        if value is not None:
            result.stated_totals["total_balance"] = value

    # Accounts: split into blocks at each "Account Overview".
    blocks: list[list[str]] = []
    current: list[str] | None = None
    for ln in lines:
        if ln.strip().startswith("Account Overview"):
            if current:
                blocks.append(current)
            current = []
            continue
        if current is not None:
            if ln.strip().startswith(("Inquiries", "Enquiries", "Glossary")):
                blocks.append(current)
                current = None
                continue
            current.append(ln)
    if current:
        blocks.append(current)
    report.accounts = [a for a in (_parse_account(b) for b in blocks) if a]
    if report.accounts or re.search(r"Number of Accounts[^\n]*\n\s*0\b", text):
        result.found.add("accounts")

    # Enquiries: rows of "TYPE  DD-MM-YYYY  AMOUNT" with lender names on nearby lines.
    enquiries: list[Enquiry] = []
    in_enquiries = False
    lender_parts: list[str] = []
    for ln in lines:
        s = ln.strip()
        if s.startswith(("Inquiries", "Enquiries")):
            in_enquiries = True
            continue
        if not in_enquiries:
            continue
        if s.startswith(("Glossary", "Powered by")):
            break
        if s.startswith("CREDIT GRANTOR"):
            continue
        if m := re.match(r"^(?:(.*?)\s{2,})?(.+?)\s{2,}" + DATE_RE + r"\s{2,}([\d,]+)$", s):
            lender = (m.group(1) or "").strip()
            enquiries.append(
                Enquiry(
                    date=parse_date(m.group(3)),  # type: ignore[arg-type]
                    lender=" ".join([*lender_parts, lender]).strip() or "Unknown lender",
                    purpose=m.group(2).strip(),
                    amount=parse_money(m.group(4)) or None,
                )
            )
            lender_parts = []
        elif s and s.upper() == s and not re.search(r"\d", s):
            # Lender names wrap above/below the row; attach to the closest row.
            if enquiries and enquiries[-1].lender and len(lender_parts) == 0 and s.endswith(("LIMITED", "LTD", "BANK")):
                enquiries[-1].lender = f"{enquiries[-1].lender} {s}".strip()
            else:
                lender_parts.append(s)
    report.enquiries = enquiries
    return result

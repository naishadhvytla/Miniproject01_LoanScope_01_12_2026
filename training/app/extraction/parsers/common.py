"""Small, well-tested helpers shared by the bureau parsers."""

import re
from dataclasses import dataclass, field
from datetime import date, datetime

from app.schemas import ExtractedReport

MONTHS = {
    m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)
}
EMPTY = {"", "-", "--", "---", "na", "n/a", "nil", "none", "null"}


@dataclass
class ParseResult:
    """What a layout parser found. pan_full never leaves the service."""

    report: ExtractedReport
    pan_full: str | None = None
    # Totals printed on the report, used to cross-check parsed accounts.
    stated_totals: dict[str, float] = field(default_factory=dict)
    # Which top-level fields this parser actually read (for confidence).
    found: set[str] = field(default_factory=set)


def parse_money(text: str | None) -> float | None:
    """'₹9,99,999' / 'Rs. 1,000.50' / '-' -> float or None."""
    if text is None:
        return None
    t = text.strip().lower().replace("₹", "").replace("rs.", "").replace("rs", "").replace("inr", "")
    t = t.replace(",", "").replace("/monthly", "").strip()
    if t in EMPTY:
        return None
    m = re.match(r"^-?\d+(\.\d+)?$", t)
    return float(t) if m else None


def parse_date(text: str | None) -> date | None:
    """Accepts 25/01/2006, 25-01-2006, 2006-01-25, 25-Jan-2006, 25 Jan 2006."""
    if text is None:
        return None
    t = text.strip()
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y-%m-%d", "%d-%b-%Y", "%d %b %Y", "%d %B %Y", "%d.%m.%Y"):
        try:
            return datetime.strptime(t, fmt).date()
        except ValueError:
            continue
    return None


DATE_RE = r"(\d{2}[/-]\d{2}[/-]\d{4}|\d{2}-[A-Za-z]{3}-\d{4}|\d{4}-\d{2}-\d{2})"


def parse_int(text: str | None) -> int | None:
    if text is None:
        return None
    m = re.search(r"-?\d+", text.replace(",", ""))
    return int(m.group()) if m else None


def parse_percent(text: str | None) -> float | None:
    if text is None:
        return None
    m = re.search(r"\d+(\.\d+)?", text)
    return float(m.group()) if m else None


_TYPE_PATTERNS: list[tuple[str, str]] = [
    (r"secured credit card", "secured_credit_card"),
    (r"credit card|charge card", "credit_card"),
    (r"two[- ]wheeler", "two_wheeler_loan"),
    (r"auto|car loan|vehicle", "auto_loan"),
    (r"gold", "gold_loan"),
    (r"education", "education_loan"),
    (r"against property|lap\b|property loan", "loan_against_property"),
    (r"housing|home loan", "home_loan"),
    (r"business|commercial|msme|mudra|working capital", "business_loan"),
    (r"consumer|durable", "consumer_durable_loan"),
    (r"overdraft", "overdraft"),
    (r"personal", "personal_loan"),
]


def normalise_account_type(text: str | None) -> str:
    t = (text or "").lower()
    for pattern, kind in _TYPE_PATTERNS:
        if re.search(pattern, t):
            return kind
    return "other"


def looks_like_account_type(line: str) -> bool:
    return normalise_account_type(line) != "other" and len(line) < 40 and ":" not in line


def mask_pan(pan: str | None) -> str | None:
    """Keep the format the web app stores: XXXXX1234F (digits + last letter)."""
    if not pan:
        return None
    p = pan.strip().upper()
    if re.fullmatch(r"[A-Z]{5}\d{4}[A-Z]", p):
        return f"XXXXX{p[5:]}"
    # Already partly masked by the bureau (e.g. AU******4F): normalise the mask char.
    if len(p) == 10:
        return re.sub(r"[*•]", "X", p)
    return None


def mask_mobile(mobile: str | None) -> str | None:
    digits = re.sub(r"\D", "", mobile or "")[-10:]
    if len(digits) != 10:
        return None
    return f"{digits[:2]}XXXXXX{digits[-2:]}"


def split_pair(line: str) -> tuple[str, str] | None:
    """'Current Balance  ₹0' -> ('Current Balance', '₹0') using the 2-space column gap."""
    parts = re.split(r"\s{2,}", line.strip(), maxsplit=1)
    if len(parts) == 2:
        return parts[0].strip(), parts[1].strip()
    return None


def month_key(token_month: str, year: int) -> str | None:
    m = MONTHS.get(token_month[:3].lower())
    return f"{year:04d}-{m:02d}" if m else None

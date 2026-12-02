"""Derived credit features (PRD §5.2 step 4) — deterministic Python, never the LLM.

These are the inputs to eligibility rules and the ML models, so every one is
simple, explainable and unit-tested. All windows are counted back from the
report date, not from "today", so a report always yields the same features.
"""

from datetime import date

from app.schemas import SECURED_TYPES, Account, ExtractedReport

# Bureau payment-status codes that are not a number of days.
STATUS_CODE_DAYS = {"STD": 0, "SMA": 30, "SUB": 90, "DBT": 180, "LSS": 180}
NOT_REPORTED = {"XXX", "---", "NA", ""}

# Credit cards rarely carry an EMI; lenders commonly assume 5% of the balance.
CARD_EMI_SHARE = 0.05


def dpd_days(code: str) -> int | None:
    """'030' -> 30, 'STD' -> 0, 'XXX' -> None (not reported)."""
    c = code.strip().upper()
    if c in NOT_REPORTED:
        return None
    if c.isdigit():
        return int(c)
    return STATUS_CODE_DAYS.get(c)


def months_between(start: date, end: date) -> int:
    return max(0, (end.year - start.year) * 12 + (end.month - start.month) - (1 if end.day < start.day else 0))


def _months_ago(month_key: str, ref: date) -> int:
    y, m = (int(x) for x in month_key.split("-"))
    return (ref.year - y) * 12 + (ref.month - m)


def _dpd_in_window(accounts: list[Account], ref: date, months: int) -> list[int]:
    values: list[int] = []
    for a in accounts:
        for entry in a.dpd_history:
            ago = _months_ago(entry.month, ref)
            if 0 <= ago < months and (d := dpd_days(entry.value)) is not None:
                values.append(d)
    return values


def is_secured(a: Account) -> bool:
    return a.type in SECURED_TYPES


def account_emi(a: Account) -> float:
    if a.status != "open":
        return 0.0
    if a.emi:
        return a.emi
    if a.type in ("credit_card", "secured_credit_card") and a.balance:
        return a.balance * CARD_EMI_SHARE
    return 0.0


def derive_features(report: ExtractedReport) -> dict[str, float | int | bool | None]:
    ref = report.report_date or date.today()
    accounts = report.accounts
    open_accounts = [a for a in accounts if a.status == "open"]
    cards = [a for a in open_accounts if a.type in ("credit_card", "secured_credit_card")]
    card_limit = sum(a.credit_limit or 0 for a in cards)
    card_balance = sum(a.balance or 0 for a in cards)

    dpd12 = _dpd_in_window(accounts, ref, 12)
    dpd24 = _dpd_in_window(accounts, ref, 24)
    dpd6 = _dpd_in_window(accounts, ref, 6)
    opened = [a.opened_on for a in accounts if a.opened_on]
    enq_ages = [months_between(e.date, ref) if e.date <= ref else 0 for e in report.enquiries]
    secured = sum(1 for a in accounts if is_secured(a))

    return {
        "credit_score": report.credit_score,
        "has_score": report.credit_score is not None,
        "total_accounts": len(accounts),
        "active_accounts": len(open_accounts),
        "closed_accounts": len(accounts) - len(open_accounts),
        "total_outstanding": round(sum(a.balance or 0 for a in open_accounts), 2),
        "total_overdue": round(sum(a.overdue or 0 for a in accounts), 2),
        "total_existing_emi": round(sum(account_emi(a) for a in accounts), 2),
        # None when there is no open card: "no utilisation" is not "0% utilisation".
        "credit_utilisation": round(card_balance / card_limit, 4) if card_limit > 0 else None,
        "max_dpd_12m": max(dpd12, default=0),
        "max_dpd_24m": max(dpd24, default=0),
        "dpd_30_plus_12m": sum(1 for d in dpd12 if d >= 30),
        "dpd_30_plus_24m": sum(1 for d in dpd24 if d >= 30),
        "dpd_60_plus_24m": sum(1 for d in dpd24 if d >= 60),
        "dpd_90_plus_24m": sum(1 for d in dpd24 if d >= 90),
        "written_off_count": sum(1 for a in accounts if a.written_off),
        "settled_count": sum(1 for a in accounts if a.settled),
        "enquiries_3m": sum(1 for m in enq_ages if m < 3),
        "enquiries_6m": sum(1 for m in enq_ages if m < 6),
        "enquiries_12m": sum(1 for m in enq_ages if m < 12),
        "credit_age_months": months_between(min(opened), ref) if opened else 0,
        "avg_account_age_months": round(sum(months_between(d, ref) for d in opened) / len(opened), 1) if opened else 0,
        "secured_accounts": secured,
        "unsecured_accounts": len(accounts) - secured,
        "secured_share": round(secured / len(accounts), 4) if accounts else 0,
        "recent_delinquency": any(d >= 30 for d in dpd6),
        "thin_file": report.credit_score is None or len(accounts) == 0,
    }

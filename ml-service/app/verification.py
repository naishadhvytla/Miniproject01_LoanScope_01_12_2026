"""Verification against the user's profile and report freshness (PRD §5.2 step 5)."""

import hashlib
import hmac
import re
from datetime import date, timedelta

from rapidfuzz import fuzz

from app.schemas import ExtractedReport, Flag, ProfileSnapshot

TITLES = re.compile(r"\b(MR|MRS|MS|MISS|DR|SHRI|SMT|KUMARI)\.?\b")


def normalise_name(name: str) -> str:
    n = TITLES.sub(" ", name.upper())
    n = re.sub(r"[^A-Z ]", " ", n)
    return " ".join(n.split())


def name_match_score(report_name: str | None, profile_name: str | None) -> float | None:
    """0–100; token-set ratio tolerates reordering and middle names (e.g. RAO ASHA vs ASHA K RAO)."""
    if not report_name or not profile_name:
        return None
    a, b = normalise_name(report_name), normalise_name(profile_name)
    return float(max(fuzz.token_sort_ratio(a, b), fuzz.token_set_ratio(a, b)))


def pan_hmac(pan: str, pepper: str) -> str:
    return hmac.new(pepper.encode(), pan.encode(), hashlib.sha256).hexdigest()


def verify(
    report: ExtractedReport,
    pan_full: str | None,
    profile: ProfileSnapshot,
    *,
    today: date,
    pepper: str,
    validity_days: int,
    name_threshold: int,
) -> tuple[list[Flag], dict[str, object]]:
    flags: list[Flag] = []
    checks: dict[str, object] = {}

    # --- Name -------------------------------------------------------------
    score = name_match_score(report.name, profile.full_name)
    checks["name_match_score"] = score
    if score is None:
        flags.append(
            Flag(code="name_missing", severity="warning", message="The name could not be compared with your profile.")
        )
    elif score < name_threshold:
        flags.append(
            Flag(
                code="name_mismatch",
                severity="critical",
                message="The name on the report does not match the name in your profile.",
            )
        )

    # --- Date of birth ----------------------------------------------------
    if report.dob and profile.dob:
        checks["dob_match"] = report.dob == profile.dob
        if report.dob != profile.dob:
            flags.append(
                Flag(
                    code="dob_mismatch",
                    severity="critical",
                    message="The date of birth on the report does not match your profile.",
                )
            )
    else:
        checks["dob_match"] = None
        flags.append(Flag(code="dob_missing", severity="warning", message="The date of birth could not be compared."))

    # --- PAN ---------------------------------------------------------------
    checks["pan_match"] = None
    if pan_full and profile.pan_hash and pepper:
        ok = hmac.compare_digest(pan_hmac(pan_full, pepper), profile.pan_hash)
        checks["pan_match"] = ok
        if not ok:
            flags.append(
                Flag(code="pan_mismatch", severity="critical", message="The PAN on the report is not your PAN.")
            )
    elif report.pan_masked and profile.pan_masked:
        # Compare only positions visible in both (profile keeps digits + last letter).
        overlap = [
            (r, p)
            for i, (r, p) in enumerate(zip(report.pan_masked, profile.pan_masked, strict=False))
            if i >= 5 and r not in "X*•"
        ]
        if overlap:
            ok = all(r == p for r, p in overlap)
            checks["pan_match"] = ok
            if not ok:
                flags.append(
                    Flag(
                        code="pan_mismatch",
                        severity="critical",
                        message="The PAN digits on the report do not match your PAN.",
                    )
                )

    # --- Freshness --------------------------------------------------------
    if report.report_date is None:
        flags.append(
            Flag(code="report_date_missing", severity="critical", message="The report date could not be read.")
        )
        checks["age_days"] = None
    else:
        age = (today - report.report_date).days
        checks["age_days"] = age
        if age < -1:
            flags.append(
                Flag(code="report_date_future", severity="critical", message="The report is dated in the future.")
            )
        elif age > validity_days:
            flags.append(
                Flag(
                    code="report_expired",
                    severity="critical",
                    message=f"The report is {age} days old. Reports must be from the last {validity_days} days.",
                )
            )
        checks["expires_at"] = (report.report_date + timedelta(days=validity_days)).isoformat()

    return flags, checks

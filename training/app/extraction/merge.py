"""Combine rule-based parser output with LLM output and score confidence.

Confidence per field:
  both sources agree      0.97
  parser only             0.85
  LLM only                0.75
  sources disagree        0.40 (parser value kept, flagged for review)
  missing                 0.00
"""

from app.llm.provider import LlmExtraction
from app.schemas import ExtractedReport, Flag

from .parsers.common import ParseResult, mask_pan

KEY_FIELDS = ("name", "dob", "report_date", "credit_score", "accounts")


def _same(field: str, a: object, b: object) -> bool:
    if field == "name":
        return " ".join(str(a).upper().split()) == " ".join(str(b).upper().split())
    return a == b


def merge(
    parsed: ParseResult | None, llm: LlmExtraction | None
) -> tuple[ExtractedReport, str | None, dict[str, float], list[Flag]]:
    report = parsed.report.model_copy(deep=True) if parsed else ExtractedReport()
    pan_full = parsed.pan_full if parsed else None
    found = parsed.found if parsed else set()
    confidence: dict[str, float] = {}
    flags: list[Flag] = []

    for field in ("name", "dob", "report_date", "credit_score"):
        p_val = getattr(report, field) if field in found else None
        l_val = getattr(llm, field) if llm else None
        if field == "credit_score" and p_val is None and report.score_note and "credit_score" in found:
            # Parser read an "NH"/"NA" marker: that is a confident "no score".
            confidence[field] = 0.97 if (llm and llm.credit_score is None) else 0.85
            continue
        if p_val is not None and l_val is not None:
            if _same(field, p_val, l_val):
                confidence[field] = 0.97
            else:
                confidence[field] = 0.40
                flags.append(
                    Flag(
                        code=f"{field}_disagreement",
                        severity="warning",
                        message=f"Two readings of the report disagree on {field.replace('_', ' ')}.",
                    )
                )
        elif p_val is not None:
            confidence[field] = 0.85
        elif l_val is not None:
            setattr(report, field, l_val)
            confidence[field] = 0.75
        else:
            confidence[field] = 0.0

    # Accounts: keep the parser's list when it read the section; otherwise use the LLM's.
    if "accounts" in found:
        confidence["accounts"] = 0.85
        if llm is not None:
            if len(llm.accounts) == len(report.accounts):
                confidence["accounts"] = 0.97
            else:
                confidence["accounts"] = 0.6
                flags.append(
                    Flag(
                        code="accounts_disagreement",
                        severity="warning",
                        message="Two readings of the report found a different number of accounts.",
                    )
                )
    elif llm is not None and llm.accounts:
        report.accounts = llm.accounts
        confidence["accounts"] = 0.75
    else:
        confidence["accounts"] = 0.0

    if not report.enquiries and llm is not None and llm.enquiries:
        report.enquiries = llm.enquiries

    if llm is not None:
        report.report_number = report.report_number or llm.report_number
        if not report.score_note and llm.score_note and report.credit_score is None:
            report.score_note = llm.score_note
        if not report.pan_masked and llm.pan_as_printed:
            printed = llm.pan_as_printed.replace(" ", "").upper()
            report.pan_masked = mask_pan(printed)
            if pan_full is None and len(printed) == 10 and printed[:5].isalpha() and printed[5:9].isdigit():
                pan_full = printed
        if report.bureau is None and llm.bureau in ("cibil", "experian", "equifax", "crif"):
            report.bureau = llm.bureau  # type: ignore[assignment]

    return report, pan_full, confidence, flags


def overall_confidence(field_confidence: dict[str, float]) -> float:
    values = [field_confidence.get(f, 0.0) for f in KEY_FIELDS]
    return round(sum(values) / len(values), 3)

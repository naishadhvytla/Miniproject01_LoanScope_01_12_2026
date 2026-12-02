"""The full report pipeline: file -> text -> bureau -> parse (+LLM) -> features -> checks -> status."""

from datetime import date, timedelta

from app.config import Settings
from app.features import derive_features
from app.insights import build_insights
from app.llm.provider import LlmProvider
from app.models.predict import anomaly_score
from app.schemas import ExtractionResult, Flag, ProfileSnapshot
from app.tamper import tamper_flags
from app.verification import verify

from .bureau import detect_bureau, detect_source
from .merge import merge, overall_confidence
from .parsers import cibil, crif, keyvalue
from .parsers.common import ParseResult
from .text import PasswordRequired, Unreadable, extract_text

PARSER_VERSION = "2026.12.1"


def _parse(bureau: str | None, lines: list[str]) -> ParseResult | None:
    if bureau == "cibil":
        return cibil.parse(lines)
    if bureau == "crif":
        return crif.parse(lines)
    if bureau in ("experian", "equifax"):
        return keyvalue.parse(lines, bureau)
    return None


def run_pipeline(
    data: bytes,
    *,
    report_id: str,
    mime_type: str,
    password: str | None,
    profile: ProfileSnapshot,
    settings: Settings,
    llm: LlmProvider | None,
    today: date | None = None,
) -> ExtractionResult:
    today = today or date.today()

    def rejected(code: str, message: str) -> ExtractionResult:
        return ExtractionResult(
            report_id=report_id,
            status="rejected",
            parser_version=PARSER_VERSION,
            error=code,
            flags=[Flag(code=code, severity="critical", message=message)],
        )

    try:
        text = extract_text(data, mime_type, password)
    except PasswordRequired:
        if password:
            return rejected("wrong_password", "The password did not open this PDF. Check it and upload again.")
        return rejected("password_required", "This PDF is password-protected. Enter its password and upload again.")
    except Unreadable:
        return rejected("unreadable", "This file could not be read. Upload the PDF downloaded from the bureau.")

    full_text = text.full_text
    bureau = detect_bureau(full_text)
    parsed = _parse(bureau, text.lines)
    # The LLM reads the report when it is available: a cross-check for known
    # layouts and the main reader for unknown ones.
    llm_result = llm.extract_report(full_text) if llm is not None else None

    report, pan_full, field_conf, merge_flags = merge(parsed, llm_result)
    report.bureau = report.bureau or bureau  # type: ignore[assignment]
    report.source = detect_source(full_text, report.bureau)  # type: ignore[assignment]

    # Not a credit report at all (or nothing readable): reject outright.
    if report.bureau is None and report.credit_score is None and not report.accounts:
        return rejected(
            "not_a_credit_report", "This does not look like a credit report from CIBIL, Experian, Equifax or CRIF."
        )

    features = derive_features(report)
    verify_flags, checks = verify(
        report,
        pan_full,
        profile,
        today=today,
        pepper=settings.pan_hash_pepper,
        validity_days=settings.report_validity_days,
        name_threshold=settings.name_match_threshold,
    )
    file_flags = tamper_flags(data, text, report, parsed.stated_totals if parsed else {})
    # Isolation Forest: is this combination of report features unusual? An
    # unusual profile is not proof of tampering, so it is shown to officers
    # as information rather than forcing a review on its own.
    anomaly = anomaly_score(features)
    if anomaly is not None and anomaly[0] > anomaly[1]:
        file_flags.append(
            Flag(
                code="unusual_profile",
                severity="info",
                message="This combination of report details is unusual compared with typical reports.",
            )
        )
    flags = [*verify_flags, *file_flags, *merge_flags]
    confidence = overall_confidence(field_conf)

    codes = {f.code for f in flags}
    if "report_expired" in codes:
        status = "expired"
    elif (
        any(f.severity == "critical" for f in flags)
        or any(f.severity == "warning" for f in file_flags)
        or text.used_ocr
        or confidence < settings.review_confidence_threshold
    ):
        status = "needs_review"
    else:
        status = "analysed"
    if confidence < settings.review_confidence_threshold:
        flags.append(
            Flag(
                code="low_confidence",
                severity="warning",
                message="Parts of the report could not be read with enough confidence.",
            )
        )

    return ExtractionResult(
        report_id=report_id,
        status=status,
        bureau=report.bureau,
        source=report.source,
        report_date=report.report_date,
        expires_at=(report.report_date + timedelta(days=settings.report_validity_days)) if report.report_date else None,
        credit_score=report.credit_score,
        score_note=report.score_note,
        confidence=confidence,
        anomaly_score=anomaly[0] if anomaly else None,
        flags=flags,
        extracted=report,
        derived_features={
            **features,
            "name_match_score": checks.get("name_match_score"),
            "report_age_days": checks.get("age_days"),
        },
        field_confidence=field_conf,
        insights=build_insights(features, llm),
        parser_version=PARSER_VERSION,
    )

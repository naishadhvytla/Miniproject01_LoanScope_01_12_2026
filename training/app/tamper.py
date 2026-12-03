"""Signals that a report file may have been edited (PRD §5.2 step 5).

Genuine bureau downloads are usually browser "print to PDF" files (Chrome's
Skia producer), so a browser producer is normal. What matters is evidence of
editing after creation: PDF editor producers, a modification date later than
the creation date, incremental saves, mixed fonts inside a key value, and
numbers that cannot be right.
"""

import re
from collections import Counter
from datetime import datetime

from app.extraction.text import ExtractedText
from app.schemas import ExtractedReport, Flag

EDITOR_PRODUCERS = re.compile(
    r"ilovepdf|smallpdf|sejda|pdfescape|pdf-xchange|foxit phantom|nitro|pdfelement|pdffiller|"
    r"acrobat pro|adobe acrobat \d|soda pdf|pdf candy|pdf24|libreoffice|microsoft.*word|google docs|canva",
    re.I,
)


def _pdf_date(value: str | None) -> datetime | None:
    if not value:
        return None
    m = re.match(r"D:(\d{14})", value)
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1), "%Y%m%d%H%M%S")
    except ValueError:
        return None


def tamper_flags(
    data: bytes, text: ExtractedText, report: ExtractedReport, stated_totals: dict[str, float]
) -> list[Flag]:
    flags: list[Flag] = []
    meta = text.metadata or {}
    producer = f"{meta.get('producer', '')} {meta.get('creator', '')}"

    if EDITOR_PRODUCERS.search(producer):
        flags.append(
            Flag(
                code="edited_with_pdf_editor",
                severity="warning",
                message="The file was saved by a PDF editing tool, not downloaded from a bureau.",
            )
        )

    created, modified = _pdf_date(meta.get("creationDate")), _pdf_date(meta.get("modDate"))
    if created and modified and (modified - created).total_seconds() > 120:
        flags.append(
            Flag(
                code="modified_after_creation",
                severity="warning",
                message="The file was changed after it was first created.",
            )
        )

    # Each incremental save appends a new "%%EOF". Bureau downloads have one.
    if data.count(b"%%EOF") > 1:
        flags.append(
            Flag(
                code="incremental_update",
                severity="warning",
                message="The file contains later edits on top of the original.",
            )
        )

    # Score must be in the bureau range.
    if report.credit_score is not None and not 300 <= report.credit_score <= 900:
        flags.append(
            Flag(
                code="score_out_of_range", severity="critical", message="The credit score is outside the 300–900 range."
            )
        )

    # The score printed in a font used almost nowhere else in the file: the
    # classic sign of a number typed over the original.
    if report.credit_score is not None and len(text.spans) >= 20:
        fonts = Counter(font for _, font in text.spans)
        score_fonts = {font for content, font in text.spans if content.strip() == str(report.credit_score)}
        if score_fonts and all(fonts[f] <= 2 for f in score_fonts):
            flags.append(
                Flag(
                    code="font_inconsistency",
                    severity="warning",
                    message="The credit score is printed in a different font from the rest of the report.",
                )
            )

    # Totals printed on the report should match the accounts we read.
    stated = stated_totals.get("total_balance")
    if stated is not None and report.accounts:
        parsed = sum(a.balance or 0 for a in report.accounts if a.status == "open")
        if abs(parsed - stated) > max(1000.0, 0.01 * stated):
            flags.append(
                Flag(
                    code="totals_mismatch",
                    severity="warning",
                    message="The total balance on the report does not add up to its accounts.",
                )
            )

    if text.used_ocr:
        flags.append(
            Flag(
                code="scanned_document",
                severity="info",
                message="This report was read from an image, so it is checked by a reviewer.",
            )
        )
    return flags

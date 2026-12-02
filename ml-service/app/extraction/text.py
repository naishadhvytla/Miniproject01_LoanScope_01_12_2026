"""Turn a report file into lines of text, keeping its visual layout.

Bureau PDFs print labels and values side by side ("Current Balance    ₹0").
PyMuPDF returns words with coordinates; we rebuild each visual line and
mark wide horizontal gaps with "  " (two spaces) so parsers can split
label from value. Image files and PDFs without a text layer go through
Tesseract OCR.
"""

from dataclasses import dataclass, field

import pymupdf

GAP_POINTS = 12.0  # a horizontal gap wider than this separates columns
LINE_TOLERANCE = 3.0  # words within this many points vertically share a line


class PasswordRequired(Exception):
    """The PDF is encrypted and no (or a wrong) password was given."""


class Unreadable(Exception):
    """The file could not be opened as a PDF or image."""


@dataclass
class ExtractedText:
    lines: list[str]
    page_count: int
    used_ocr: bool
    metadata: dict = field(default_factory=dict)
    # (text, font name) for spans, used by tamper checks.
    spans: list[tuple[str, str]] = field(default_factory=list)

    @property
    def full_text(self) -> str:
        return "\n".join(self.lines)


def _page_lines(page: pymupdf.Page) -> list[str]:
    """Group words that sit on the same baseline into one line, left to right.

    Rotated text (diagonal watermarks, side captions) is dropped. Words and
    line directions come from ONE text page, so their block/line numbers match.
    """
    textpage = page.get_textpage(flags=pymupdf.TEXTFLAGS_WORDS)
    words = page.get_text("words", textpage=textpage)  # (x0, y0, x1, y1, word, block, line, word_no)
    layout = page.get_text("dict", textpage=textpage)
    rotated: set[tuple[int, int]] = set()
    for b_no, block in enumerate(layout.get("blocks", [])):
        for l_no, line in enumerate(block.get("lines", [])):
            dx, dy = line.get("dir", (1.0, 0.0))
            if abs(dy) > 0.05 or dx <= 0:
                rotated.add((b_no, l_no))

    rows: dict[float, list[tuple[float, float, str]]] = {}
    for x0, y0, x1, _y1, text, block_no, line_no, _ in words:
        if (block_no, line_no) in rotated:
            continue
        key = next((k for k in rows if abs(k - y0) <= LINE_TOLERANCE), y0)
        rows.setdefault(key, []).append((x0, x1, text))

    lines: list[str] = []
    for y in sorted(rows):
        parts = sorted(rows[y])
        out = parts[0][2]
        for (_, prev_x1, _), (x0, _, text) in zip(parts, parts[1:], strict=False):
            # A wide gap means a new column: keep it visible as two spaces.
            out += ("  " if x0 - prev_x1 > GAP_POINTS else " ") + text
        lines.append(out)
    return lines


def _ocr_image_bytes(data: bytes) -> list[str]:
    import io

    import pytesseract
    from PIL import Image

    image = Image.open(io.BytesIO(data))
    # psm 6: a single uniform block; preserve_interword_spaces keeps columns apart.
    text = pytesseract.image_to_string(image, config="--psm 6 -c preserve_interword_spaces=1")
    return [line.rstrip() for line in text.splitlines() if line.strip()]


def extract_text(data: bytes, mime_type: str, password: str | None = None) -> ExtractedText:
    if mime_type in ("image/jpeg", "image/png"):
        try:
            return ExtractedText(lines=_ocr_image_bytes(data), page_count=1, used_ocr=True)
        except Exception as exc:  # PIL/tesseract errors
            raise Unreadable("image could not be read") from exc

    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise Unreadable("not a valid PDF") from exc

    with doc:
        if doc.needs_pass:
            # The password is used here, in memory, and never stored or logged.
            if not password or not doc.authenticate(password):
                raise PasswordRequired()
        lines: list[str] = []
        spans: list[tuple[str, str]] = []
        used_ocr = False
        for page in doc:
            page_lines = _page_lines(page)
            if not page_lines:
                # No text layer: render the page and OCR it.
                pix = page.get_pixmap(dpi=300)
                page_lines = _ocr_image_bytes(pix.tobytes("png"))
                used_ocr = True
            lines.extend(page_lines)
            for block in page.get_text("dict").get("blocks", []):
                for line in block.get("lines", []):
                    for span in line.get("spans", []):
                        if span.get("text", "").strip():
                            spans.append((span["text"].strip(), span.get("font", "")))
        return ExtractedText(
            lines=[line for line in lines if line.strip()],
            page_count=doc.page_count,
            used_ocr=used_ocr,
            metadata=dict(doc.metadata or {}),
            spans=spans,
        )

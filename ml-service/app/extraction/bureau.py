"""Detect which bureau produced a report and whether it came via an aggregator."""

import re

# Order matters: CIBIL reports mention other bureaus less often than the reverse.
_SIGNATURES: list[tuple[str, list[str]]] = [
    ("cibil", [r"transunion cibil", r"\bcibil score\b", r"myscore\.cibil\.com", r"\bcibil report\b"]),
    ("crif", [r"crif high mark", r"powered by crif", r"\bbureau:\s*crif\b", r"\bcrif\b"]),
    ("experian", [r"\bexperian\b"]),
    ("equifax", [r"\bequifax\b"]),
]


def detect_bureau(text: str) -> str | None:
    lower = text.lower()
    scores = {b: sum(len(re.findall(p, lower)) for p in patterns) for b, patterns in _SIGNATURES}
    best = max(scores, key=lambda b: scores[b])
    return best if scores[best] > 0 else None


def detect_source(text: str, bureau: str | None) -> str | None:
    """'aggregator' when another company issued a bureau's report ("Powered by CRIF")."""
    if bureau is None:
        return None
    lower = text.lower()
    if re.search(rf"powered by {bureau}|reference id:\s*po-", lower):
        return "aggregator"
    return "direct"

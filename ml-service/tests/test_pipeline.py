from datetime import date

from app.extraction.pipeline import run_pipeline
from app.llm.provider import LlmExtraction
from app.schemas import Account

from .conftest import TODAY, fixture_bytes


def run(name, profile, settings, password=None, llm=None, mime="application/pdf"):
    return run_pipeline(
        fixture_bytes(name) if isinstance(name, str) else name,
        report_id="r1",
        mime_type=mime,
        password=password,
        profile=profile,
        settings=settings,
        llm=llm,
        today=TODAY,
    )


def test_prime_cibil_is_analysed(settings, asha):
    r = run("cibil-prime.pdf", asha, settings)
    assert r.status == "analysed", [f.code for f in r.flags]
    assert r.credit_score == 782 and r.bureau == "cibil" and r.source == "direct"
    assert r.expires_at == date(2027, 3, 1)
    assert r.derived_features["credit_utilisation"] == 0.18
    assert r.derived_features["name_match_score"] == 100
    assert r.insights["score_band"] == "excellent"
    # The full PAN must never appear in the output.
    assert "ABCDE1234F" not in r.model_dump_json()


def test_mismatched_name_needs_review(settings, asha):
    """Milestone 4 acceptance: a mismatched name sends the report to review."""
    other = asha.model_copy(update={"full_name": "Priya Sharma"})
    r = run("cibil-prime.pdf", other, settings)
    assert r.status == "needs_review"
    assert "name_mismatch" in {f.code for f in r.flags}


def test_expired_report(settings, asha):
    assert run("cibil-expired.pdf", asha, settings).status == "expired"


def test_tampered_report_needs_review(settings, asha):
    r = run("cibil-tampered.pdf", asha, settings)
    assert r.status == "needs_review"
    assert "edited_with_pdf_editor" in {f.code for f in r.flags}


def test_password_protected_report(settings, asha):
    assert run("cibil-prime-protected.pdf", asha, settings).error == "password_required"
    assert run("cibil-prime-protected.pdf", asha, settings, password="00000000").error == "wrong_password"
    ok = run("cibil-prime-protected.pdf", asha, settings, password="10051994")
    assert ok.status == "analysed" and ok.credit_score == 782


def test_thin_file_crif(settings, ravi):
    r = run("crif-thin.pdf", ravi, settings)
    assert r.status == "analysed", [f.code for f in r.flags]
    assert r.credit_score is None and r.score_note == "NH" and r.source == "aggregator"
    assert r.derived_features["thin_file"] is True


def test_delinquent_experian(settings, meera):
    r = run("experian-delinquent.pdf", meera, settings)
    assert r.status == "analysed", [f.code for f in r.flags]
    assert r.derived_features["dpd_30_plus_12m"] >= 2
    assert r.derived_features["credit_utilisation"] == 0.85
    assert r.insights["improvement_plan"][0]["action"].startswith("Clear the")


def test_not_a_credit_report_is_rejected(settings, asha):
    import pymupdf

    doc = pymupdf.open()
    doc.new_page().insert_text((72, 72), "Electricity bill for November")
    r = run(doc.tobytes(), asha, settings)
    assert r.status == "rejected" and r.error == "not_a_credit_report"


def test_garbage_is_rejected(settings, asha):
    assert run(b"not a pdf at all", asha, settings).error == "unreadable"


class FakeLlm:
    """Stands in for Claude in tests: returns a fixed extraction."""

    def __init__(self, extraction: LlmExtraction):
        self.extraction = extraction

    def extract_report(self, report_text: str):
        assert "<report_text>" not in report_text  # the provider wraps it, not the caller
        return self.extraction

    def write_summary(self, facts: str, language: str = "en"):
        return "Your score is excellent. Keep card use low."


def test_llm_agreement_raises_confidence(settings, asha):
    llm = FakeLlm(
        LlmExtraction(
            name="ASHA RAO",
            dob=date(1994, 5, 10),
            report_date=date(2026, 12, 1),
            credit_score=782,
            accounts=[Account(lender="x", type="other", status="open")] * 3,
        )
    )
    r = run("cibil-prime.pdf", asha, settings, llm=llm)
    assert r.field_confidence["credit_score"] == 0.97 and r.confidence > 0.95
    assert r.insights["summary_source"] == "ai"


def test_llm_disagreement_is_flagged(settings, asha):
    llm = FakeLlm(
        LlmExtraction(name="ASHA RAO", dob=date(1994, 5, 10), report_date=date(2026, 12, 1), credit_score=842)
    )
    r = run("cibil-prime.pdf", asha, settings, llm=llm)
    assert "credit_score_disagreement" in {f.code for f in r.flags}
    assert r.credit_score == 782  # the parser value is kept


def test_llm_fills_unknown_layout(settings, asha):
    import pymupdf

    doc = pymupdf.open()
    doc.new_page().insert_text((72, 72), "Equifax Credit Report\nIndividual summary for the applicant")
    llm = FakeLlm(
        LlmExtraction(
            bureau="equifax",
            name="Asha Rao",
            dob=date(1994, 5, 10),
            report_date=date(2026, 12, 1),
            credit_score=760,
            pan_as_printed="ABCDE1234F",
            accounts=[Account(lender="Bank", type="personal_loan", status="open", balance=1000)],
        )
    )
    r = run(doc.tobytes(), asha, settings, llm=llm)
    assert r.bureau == "equifax" and r.credit_score == 760
    assert r.extracted.pan_masked == "XXXXX1234F"
    assert r.status == "needs_review"  # LLM-only readings are below the confidence bar

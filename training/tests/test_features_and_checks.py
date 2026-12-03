from datetime import date

from app.extraction.parsers import cibil
from app.extraction.text import extract_text
from app.features import derive_features, dpd_days
from app.insights import build_insights, improvement_plan, score_band
from app.schemas import Account, DpdEntry, Enquiry, ExtractedReport, ProfileSnapshot
from app.tamper import tamper_flags
from app.verification import name_match_score, verify

from .conftest import PEPPER, TODAY, fixture_bytes


def report_with(**kwargs) -> ExtractedReport:
    return ExtractedReport(report_date=date(2026, 12, 1), credit_score=750, **kwargs)


def test_dpd_codes():
    assert dpd_days("030") == 30
    assert dpd_days("STD") == 0
    assert dpd_days("SUB") == 90
    assert dpd_days("XXX") is None


def test_features_from_hand_built_report():
    card = Account(
        lender="A",
        type="credit_card",
        status="open",
        credit_limit=100000,
        balance=72000,
        opened_on=date(2020, 12, 1),
        dpd_history=[DpdEntry(month="2026-10", value="030"), DpdEntry(month="2025-06", value="060")],
    )
    loan = Account(lender="B", type="home_loan", status="open", balance=2000000, emi=20000, opened_on=date(2023, 6, 1))
    closed = Account(
        lender="C", type="personal_loan", status="closed", balance=0, opened_on=date(2021, 1, 1), settled=True
    )
    enq = [
        Enquiry(date=date(2026, 11, 1), lender="X"),
        Enquiry(date=date(2026, 7, 1), lender="Y"),
        Enquiry(date=date(2025, 1, 1), lender="Z"),
    ]
    f = derive_features(report_with(accounts=[card, loan, closed], enquiries=enq))
    assert f["active_accounts"] == 2 and f["closed_accounts"] == 1
    assert f["credit_utilisation"] == 0.72
    assert f["total_existing_emi"] == 20000 + 72000 * 0.05
    assert f["max_dpd_12m"] == 30 and f["max_dpd_24m"] == 60
    assert f["dpd_30_plus_12m"] == 1 and f["dpd_30_plus_24m"] == 2 and f["dpd_60_plus_24m"] == 1
    assert f["recent_delinquency"] is True  # 030 two months before the report
    assert f["settled_count"] == 1
    assert (f["enquiries_3m"], f["enquiries_6m"], f["enquiries_12m"]) == (1, 2, 2)
    assert f["credit_age_months"] == 72
    assert f["secured_accounts"] == 1 and f["unsecured_accounts"] == 2
    assert f["thin_file"] is False


def test_thin_file_has_no_utilisation():
    f = derive_features(ExtractedReport(report_date=date(2026, 12, 1), score_note="NH"))
    assert f["thin_file"] is True and f["credit_utilisation"] is None and f["credit_age_months"] == 0


def test_name_matching():
    assert name_match_score("ASHA RAO", "Asha Rao") == 100
    assert name_match_score("RAO ASHA", "Mrs. Asha Rao") == 100
    assert name_match_score("ASHA K RAO", "Asha Rao") >= 85
    assert name_match_score("ASHA RAO", "Priya Sharma") < 85


def _verify(report: ExtractedReport, profile: ProfileSnapshot, pan_full: str | None = None, today=TODAY):
    return verify(report, pan_full, profile, today=today, pepper=PEPPER, validity_days=90, name_threshold=85)


def test_verification_passes_for_matching_profile(asha):
    report = ExtractedReport(
        name="ASHA RAO", dob=date(1994, 5, 10), report_date=date(2026, 12, 1), pan_masked="XXXXX1234F"
    )
    flags, checks = _verify(report, asha, "ABCDE1234F")
    assert flags == [] and checks["pan_match"] is True and checks["dob_match"] is True


def test_verification_flags_mismatches(asha):
    report = ExtractedReport(name="PRIYA SHARMA", dob=date(1990, 1, 1), report_date=date(2026, 12, 1))
    codes = {f.code for f in _verify(report, asha, "ZZZZZ9999Z")[0]}
    assert {"name_mismatch", "dob_mismatch", "pan_mismatch"} <= codes


def test_masked_pan_compares_visible_digits(asha):
    good = ExtractedReport(
        name="ASHA RAO", dob=date(1994, 5, 10), report_date=date(2026, 12, 1), pan_masked="ABXXXXXX4F"
    )
    assert _verify(good, asha)[1]["pan_match"] is True
    bad = good.model_copy(update={"pan_masked": "ABXXXXXX5F"})
    assert "pan_mismatch" in {f.code for f in _verify(bad, asha)[0]}


def test_expired_and_future_reports(asha):
    old = ExtractedReport(name="ASHA RAO", dob=date(1994, 5, 10), report_date=date(2026, 8, 1))
    assert "report_expired" in {f.code for f in _verify(old, asha)[0]}
    future = old.model_copy(update={"report_date": date(2027, 1, 1)})
    assert "report_date_future" in {f.code for f in _verify(future, asha)[0]}


def test_tamper_flags_on_edited_report():
    data = fixture_bytes("cibil-tampered.pdf")
    text = extract_text(data, "application/pdf")
    report = cibil.parse(text.lines).report
    codes = {f.code for f in tamper_flags(data, text, report, {})}
    assert {"edited_with_pdf_editor", "incremental_update", "modified_after_creation", "font_inconsistency"} <= codes


def test_genuine_sample_has_no_tamper_flags():
    data = fixture_bytes("cibil-prime.pdf")
    text = extract_text(data, "application/pdf")
    assert tamper_flags(data, text, cibil.parse(text.lines).report, {}) == []


def test_score_out_of_range_is_critical():
    data = fixture_bytes("cibil-prime.pdf")
    text = extract_text(data, "application/pdf")
    flags = tamper_flags(data, text, ExtractedReport(credit_score=990), {})
    assert any(f.code == "score_out_of_range" and f.severity == "critical" for f in flags)


def test_insights():
    assert [score_band(s) for s in (None, 550, 620, 700, 780)] == ["no_score", "poor", "fair", "good", "excellent"]
    plan = improvement_plan(
        {
            "credit_utilisation": 0.72,
            "total_overdue": 6000,
            "recent_delinquency": True,
            "enquiries_6m": 3,
            "credit_age_months": 60,
        }
    )
    assert plan[0]["action"] == "Clear the ₹6,000 that is overdue now"
    assert any("from 72% to below 30%" in a["action"] for a in plan)
    assert [a["priority"] for a in plan] == list(range(1, len(plan) + 1))
    insights = build_insights({"credit_score": 782, "credit_utilisation": 0.18, "credit_age_months": 72})
    assert insights["score_band"] == "excellent" and len(insights["factors"]) == 5 and insights["summary"] is None

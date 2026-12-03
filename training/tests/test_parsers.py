from datetime import date

from app.extraction.bureau import detect_bureau, detect_source
from app.extraction.parsers import cibil, crif, keyvalue
from app.extraction.parsers.common import mask_mobile, mask_pan, normalise_account_type, parse_date, parse_money
from app.extraction.text import extract_text

from .conftest import AS_OF, fixture_bytes


def lines(name: str) -> list[str]:
    return extract_text(fixture_bytes(name), "application/pdf").lines


def test_common_helpers():
    assert parse_money("₹9,99,999") == 999999
    assert parse_money("Rs. 1,000.50") == 1000.5
    assert parse_money("-") is None
    assert parse_date("25/01/2006") == date(2006, 1, 25)
    assert parse_date("25-Jan-2006") == date(2006, 1, 25)
    assert normalise_account_type("Secured Credit Card") == "secured_credit_card"
    assert normalise_account_type("Housing Loan") == "home_loan"
    assert normalise_account_type("Two-Wheeler Loan") == "two_wheeler_loan"
    assert mask_pan("ABCDE1234F") == "XXXXX1234F"
    assert mask_pan("AB******4F") == "ABXXXXXX4F"
    assert mask_mobile("+91 98765 43210") == "98XXXXXX10"


def test_bureau_detection():
    cibil_text = "\n".join(lines("cibil-prime.pdf"))
    crif_text = "\n".join(lines("crif-prime.pdf"))
    assert detect_bureau(cibil_text) == "cibil"
    assert detect_source(cibil_text, "cibil") == "direct"
    assert detect_bureau(crif_text) == "crif"
    assert detect_source(crif_text, "crif") == "aggregator"
    assert detect_bureau("\n".join(lines("experian-delinquent.pdf"))) == "experian"


def test_cibil_prime():
    r = cibil.parse(lines("cibil-prime.pdf"))
    rep = r.report
    assert rep.credit_score == 782
    assert rep.report_date == AS_OF
    assert rep.name == "ASHA RAO"
    assert rep.dob == date(1994, 5, 10)
    assert rep.pan_masked == "XXXXX1234F" and r.pan_full == "ABCDE1234F"
    assert rep.mobile_masked == "99XXXXXX01"
    assert [a.type for a in rep.accounts] == ["credit_card", "personal_loan", "two_wheeler_loan"]
    card, pl, tw = rep.accounts
    assert (card.credit_limit, card.balance, card.status) == (200000, 36000, "open")
    assert (pl.sanctioned, pl.emi, pl.rate, pl.tenure_months) == (500000, 10747, 10.5, 60)
    assert tw.status == "closed" and tw.closed_on is not None
    assert len(pl.dpd_history) == 24 and all(e.value == "0" for e in pl.dpd_history)
    assert len(rep.enquiries) == 1 and rep.enquiries[0].amount == 300000
    assert card.account_number_masked.endswith("9876") and card.account_number_masked.startswith("XXXX")


def test_cibil_delinquent_reads_late_payments_and_settlement():
    rep = cibil.parse(lines("cibil-delinquent.pdf")).report
    assert rep.credit_score == 612
    codes = [e.value for e in rep.accounts[1].dpd_history]
    assert codes.count("030") == 2 and codes.count("060") == 1
    assert rep.accounts[2].settled is True
    assert len(rep.enquiries) == 3


def test_crif_prime_and_thin():
    r = crif.parse(lines("crif-prime.pdf"))
    assert r.report.credit_score == 782
    assert r.report.pan_masked == "ABXXXXXX4F" and r.pan_full is None  # CRIF masks the PAN
    assert len(r.report.accounts) == 3
    assert r.stated_totals["total_balance"] == 326000
    thin = crif.parse(lines("crif-thin.pdf"))
    assert thin.report.credit_score is None and thin.report.score_note == "NH"
    assert thin.report.accounts == [] and "accounts" in thin.found
    assert len(thin.report.enquiries) == 1


def test_experian_keyvalue():
    r = keyvalue.parse(lines("experian-delinquent.pdf"), "experian")
    rep = r.report
    assert rep.credit_score == 612
    assert rep.dob == date(1988, 11, 2)
    assert r.pan_full == "KLMNO9012P"
    assert len(rep.accounts) == 3 and rep.accounts[2].status == "closed" and rep.accounts[2].settled
    assert len(rep.enquiries) == 3


def test_text_layer_drops_rotated_watermarks():
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 100), "Current Balance", fontsize=10)
    page.insert_text((150, 500), "CONFIDENTIAL", fontsize=40, morph=(pymupdf.Point(300, 500), pymupdf.Matrix(35)))
    assert extract_text(doc.tobytes(), "application/pdf").lines == ["Current Balance"]

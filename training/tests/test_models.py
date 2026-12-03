"""Tests for /predict: needs trained artefacts in models/ (committed with the repo)."""

import time

import numpy as np
import pytest

from app.models.predict import APPROVAL_TARGET, PredictRequest, predict, principal_from_emi, warm_up
from app.models.registry import models_available
from app.models.schema import ACTIONABLE, RAW_COLUMNS, DerivedFeatures, emi, to_frame

pytestmark = pytest.mark.skipif(not models_available(), reason="no trained models; run python -m training.train")

PRIME = {
    "credit_score": 782,
    "credit_utilisation": 0.18,
    "active_accounts": 2,
    "total_outstanding": 326000,
    "dpd_30_plus_12m": 0,
    "dpd_30_plus_24m": 0,
    "max_dpd_24m": 0,
    "dpd_90_plus_24m": 0,
    "written_off_count": 0,
    "settled_count": 0,
    "enquiries_6m": 1,
    "enquiries_12m": 1,
    "credit_age_months": 72,
    "secured_share": 0.33,
    "recent_delinquency": False,
    "total_existing_emi": 12547,
}
PERSONAL = {
    "slug": "personal-loan",
    "family": "personal",
    "min_amount": 50000,
    "max_amount": 4000000,
    "min_tenure_months": 12,
    "max_tenure_months": 60,
    "base_rate_min": 10.5,
    "base_rate_max": 24,
    "max_foir": 0.5,
}
HOME = {
    "slug": "home-loan",
    "family": "home",
    "min_amount": 500000,
    "max_amount": 100000000,
    "min_tenure_months": 60,
    "max_tenure_months": 360,
    "base_rate_min": 8.25,
    "base_rate_max": 10.75,
    "max_foir": 0.6,
    "secured": True,
}
APPLICANT = {"monthly_income": 80000, "dependants": 1, "years_in_job": 3, "employment_type": "salaried"}


def request(products, features=PRIME, applicant=APPLICANT):
    return PredictRequest(applicant=applicant, report_features=features, products=products)


def test_protected_attributes_are_never_model_inputs():
    for attr in ("gender", "age", "religion", "caste"):
        assert attr not in RAW_COLUMNS


def test_derived_features_match_the_emi_formula():
    row = {c: 0 for c in RAW_COLUMNS} | {
        "monthly_income": 100000,
        "other_income": 0,
        "existing_emi": 10000,
        "requested_amount": 1000000,
        "tenure_months": 60,
        "base_rate": 10.5,
        "employment_type": "salaried",
        "residence_type": "rented",
        "product_family": "personal",
    }
    out = DerivedFeatures().transform(to_frame([row])).iloc[0]
    assert abs(out["new_emi"] - 21493.90) < 0.1  # same value the web app's EMI calculator shows
    assert abs(out["foir_after"] - (10000 + 21493.90) / 100000) < 1e-4
    assert abs(out["loan_to_income"] - 1000000 / 1200000) < 1e-9


def test_prime_applicant_prediction_shape_and_bounds():
    r = predict(request([PERSONAL, HOME]))
    assert r.model_version
    for p, product in zip(r.predictions, [PERSONAL, HOME], strict=True):
        assert 0.02 <= p.approval_prob <= 0.98 and 0.02 <= p.default_prob <= 0.98
        assert product["base_rate_min"] <= p.predicted_rate <= product["base_rate_max"]
        assert 0 <= p.max_safe_amount <= product["max_amount"]
        assert p.recommended_amount <= p.max_safe_amount
        # FOIR constraint layer: existing EMIs + the EMI at the safe amount stay within the product limit.
        safe_emi = float(
            emi(np.array([p.max_safe_amount]), np.array([p.predicted_rate]), np.array([p.requested_tenure_months]))[0]
        )
        assert 12547 + safe_emi <= 80000 * product["max_foir"] + 1
    personal = r.predictions[0]
    assert personal.approval_prob >= APPROVAL_TARGET and personal.risk_band == "low"
    assert personal.shap["positive"][0].label == "Credit score"
    assert all(
        f.feature not in ("base_rate", "product_family", "secured")
        for f in personal.shap["positive"] + personal.shap["negative"]
    )


def test_unaffordable_request_gets_actionable_counterfactuals():
    big = PERSONAL | {
        "slug": "pl-50",
        "max_amount": 5000000,
        "requested_amount": 3000000,
        "requested_tenure_months": 36,
    }
    p = predict(request([big])).predictions[0]
    assert p.approval_prob < APPROVAL_TARGET
    assert p.max_safe_amount < 3000000
    assert p.counterfactuals, "expected at least one way to become eligible"
    for cf in p.counterfactuals:
        assert cf.approval_prob >= APPROVAL_TARGET
        assert {c.feature for c in cf.changes} <= set(ACTIONABLE)
    singles = {(cf.changes[0].feature, cf.changes[0].to_value) for cf in p.counterfactuals if len(cf.changes) == 1}
    for cf in p.counterfactuals:
        if len(cf.changes) > 1:  # no combination repeats a change that already works alone
            assert not any((c.feature, c.to_value) in singles for c in cf.changes)
    amounts = [c.to_value for cf in p.counterfactuals for c in cf.changes if c.feature == "requested_amount"]
    assert all(a < 3000000 for a in amounts)


def test_risky_applicant_is_high_risk():
    risky = PRIME | {
        "credit_score": 610,
        "dpd_30_plus_12m": 3,
        "dpd_30_plus_24m": 4,
        "max_dpd_24m": 90,
        "dpd_90_plus_24m": 1,
        "credit_utilisation": 0.95,
        "enquiries_6m": 5,
        "recent_delinquency": True,
    }
    p = predict(request([PERSONAL], features=risky)).predictions[0]
    assert p.risk_band == "high" and p.approval_prob < APPROVAL_TARGET
    labels = [f.label for f in p.shap["negative"]]
    assert "Credit score" in labels or "Late payments (30+ days) in the last year" in labels


def test_thin_file_is_handled():
    thin = {
        "credit_score": None,
        "credit_utilisation": None,
        "active_accounts": 0,
        "credit_age_months": 0,
        "enquiries_6m": 1,
    }
    p = predict(request([PERSONAL], features=thin)).predictions[0]
    assert 0.02 <= p.approval_prob <= 0.98


def test_latency_under_target():
    warm_up()
    started = time.perf_counter()
    predict(request([PERSONAL, HOME]))
    assert (time.perf_counter() - started) < 1.5  # PRD §13 target


def test_principal_from_emi_inverts_emi():
    assert abs(principal_from_emi(21493.90, 10.5, 60) - 1_000_000) < 5

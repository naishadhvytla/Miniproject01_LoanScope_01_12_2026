import pytest
from fastapi.testclient import TestClient

from app import main
from app.config import get_settings

from .conftest import fixture_bytes


@pytest.fixture
def client(settings, monkeypatch):
    main.app.dependency_overrides[get_settings] = lambda: settings
    monkeypatch.setattr("app.security.get_settings", lambda: settings)
    monkeypatch.setattr(main, "get_provider", lambda: None)
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


AUTH = {"x-ml-secret": "test-secret"}


def body(**extra):
    return {
        "report_id": "r1",
        "file_url": "https://files.test/r1.pdf",
        "profile": {"full_name": "Asha Rao", "dob": "1994-05-10"},
        **extra,
    }


def test_health_needs_no_auth(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_secret_is_required(client):
    assert client.post("/extract-report", json=body()).status_code == 401
    assert client.post("/extract-report", json=body(), headers={"x-ml-secret": "wrong"}).status_code == 401
    assert client.get("/model-info", headers=AUTH).status_code == 200


def test_extract_report(client, monkeypatch):
    monkeypatch.setattr(main, "download", lambda url, s: fixture_bytes("cibil-prime.pdf"))
    r = client.post("/extract-report", json=body(), headers=AUTH)
    assert r.status_code == 200
    data = r.json()
    assert data["bureau"] == "cibil" and data["credit_score"] == 782


def test_file_signature_is_checked(client, monkeypatch):
    monkeypatch.setattr(main, "download", lambda url, s: b"MZ\x90\x00 not a pdf")
    assert client.post("/extract-report", json=body(), headers=AUTH).json()["status"] == "rejected"


def test_disallowed_hosts_are_refused(client):
    r = client.post("/extract-report", json=body(file_url="https://169.254.169.254/latest"), headers=AUTH)
    assert r.status_code == 400
    r = client.post("/extract-report", json=body(callback_url="https://evil.example/cb"), headers=AUTH)
    assert r.status_code == 400


def test_unknown_fields_are_rejected(client):
    assert client.post("/extract-report", json=body(admin=True), headers=AUTH).status_code == 422


def test_predict_requires_secret_and_validates(client):
    payload = {
        "applicant": {"monthly_income": 80000, "employment_type": "salaried"},
        "report_features": {"credit_score": 780},
        "products": [
            {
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
        ],
    }
    assert client.post("/predict", json=payload).status_code == 401
    assert client.post("/predict", json={**payload, "products": []}, headers=AUTH).status_code == 422
    from app.models.registry import models_available

    if models_available():
        r = client.post("/predict", json=payload, headers=AUTH)
        assert r.status_code == 200 and r.json()["predictions"][0]["slug"] == "personal-loan"

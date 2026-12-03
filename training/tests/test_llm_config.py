"""The LLM is optional, Haiku-only, and can go through an Anthropic-compatible gateway."""

from types import SimpleNamespace

from pydantic import ValidationError

from app.config import get_settings
from app.llm import provider


def _reset(monkeypatch, **env):
    for key in ("LLM_API_KEY", "LLM_MODEL", "LLM_BASE_URL", "LLM_PROVIDER"):
        monkeypatch.delenv(key, raising=False)
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()


def test_only_haiku_models_are_allowed():
    assert provider.is_allowed_model("claude-haiku-5-5")
    assert provider.is_allowed_model("claude-haiku-5-5[1m]")
    assert not provider.is_allowed_model("claude-sonnet-5-5")
    assert not provider.is_allowed_model("claude-opus-5-5")


def test_non_haiku_model_disables_llm(monkeypatch):
    _reset(monkeypatch, LLM_API_KEY="test-key", LLM_MODEL="claude-opus-5-5")
    try:
        assert provider.get_provider() is None
    finally:
        get_settings.cache_clear()


def test_no_key_means_no_llm(monkeypatch):
    _reset(monkeypatch, LLM_API_KEY="")
    try:
        assert provider.get_provider() is None
    finally:
        get_settings.cache_clear()


def test_gateway_base_url_is_used(monkeypatch):
    _reset(monkeypatch, LLM_API_KEY="test-key", LLM_BASE_URL="https://gateway.example.com")
    try:
        p = provider.get_provider()
        assert p is not None
        assert str(p.client.base_url).rstrip("/") == "https://gateway.example.com"
        assert p.model == "claude-haiku-5-5"
    finally:
        get_settings.cache_clear()


def test_invalid_llm_reply_falls_back_instead_of_crashing(monkeypatch):
    """A gateway that ignores structured outputs can return the wrong shape; the parser result must still be used."""
    _reset(monkeypatch, LLM_API_KEY="test-key")
    try:
        p = provider.get_provider()

        def bad_parse(**kwargs):
            assert "exactly the field names" in kwargs["system"]  # schema is spelled out for gateways
            provider.LlmExtraction.model_validate({"accounts": [{"member_name": "x"}]})

        p.client = SimpleNamespace(messages=SimpleNamespace(parse=bad_parse))
        assert p.extract_report("CIBIL report text") is None
    finally:
        get_settings.cache_clear()


def test_validation_error_type_is_pydantic():
    try:
        provider.LlmExtraction.model_validate({"accounts": [{}]})
    except ValidationError:
        return
    raise AssertionError("expected a validation error for an account without lender/type")

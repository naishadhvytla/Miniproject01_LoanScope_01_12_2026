"""Settings for the reference extraction pipeline, read from environment
variables (never hard-coded). Locally use a git-ignored .env file.

The production app runs the TypeScript port in lib/reports; this package is
the reference implementation used for training data and parity fixtures.
"""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Same pepper as the web app, so PAN numbers read from a report can be
    # compared with the profile's PAN hash without ever returning the PAN.
    pan_hash_pepper: str = ""

    # LLM provider (PRD §19: swappable). Empty key = rule-based parsers only.
    llm_provider: str = "anthropic"
    llm_api_key: str = ""
    # Only Claude Haiku models are allowed (cost control); others are refused.
    llm_model: str = "claude-haiku-5-5"
    # Optional Anthropic-compatible gateway (for example https://api.scalemax.pro).
    # Empty = Anthropic's own API.
    llm_base_url: str = ""
    llm_timeout_seconds: float = 60.0

    # Report rules (PRD §5.2)
    report_validity_days: int = 90
    name_match_threshold: int = 85
    review_confidence_threshold: float = 0.8
    max_file_bytes: int = 10 * 1024 * 1024

    @property
    def allowed_hosts(self) -> set[str]:
        return {h.strip().lower() for h in self.allowed_file_hosts.split(",") if h.strip()}


@lru_cache
def get_settings() -> Settings:
    return Settings()

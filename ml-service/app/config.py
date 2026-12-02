"""Service settings, read from environment variables (never hard-coded).

On Hugging Face Spaces these are set as Space secrets; locally use a .env
file (git-ignored) or export them.
"""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Shared secret the Next.js server sends in the X-ML-Secret header.
    ml_service_secret: str = Field(default="", min_length=0)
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

    # Report files may only be fetched from these hosts (blocks SSRF).
    allowed_file_hosts: str = "127.0.0.1,localhost,host.docker.internal"

    @property
    def allowed_hosts(self) -> set[str]:
        return {h.strip().lower() for h in self.allowed_file_hosts.split(",") if h.strip()}


@lru_cache
def get_settings() -> Settings:
    return Settings()

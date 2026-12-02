from datetime import date
from pathlib import Path

import pytest

from app.config import Settings
from app.schemas import ProfileSnapshot
from app.verification import pan_hmac

FIXTURES = Path(__file__).parent / "fixtures"
# Fixtures were generated with --as-of 2026-12-01; tests run "10 days later".
AS_OF = date(2026, 12, 1)
TODAY = date(2026, 12, 11)
PEPPER = "test-pepper-0123456789"


def fixture_bytes(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


@pytest.fixture
def settings() -> Settings:
    return Settings(
        ml_service_secret="test-secret", pan_hash_pepper=PEPPER, llm_api_key="", allowed_file_hosts="files.test"
    )


@pytest.fixture
def asha() -> ProfileSnapshot:
    """Profile matching the 'prime' sample persona."""
    return ProfileSnapshot(
        full_name="Asha Rao", dob=date(1994, 5, 10), pan_masked="XXXXX1234F", pan_hash=pan_hmac("ABCDE1234F", PEPPER)
    )


@pytest.fixture
def meera() -> ProfileSnapshot:
    return ProfileSnapshot(
        full_name="Meera Iyer", dob=date(1988, 11, 2), pan_masked="XXXXX9012P", pan_hash=pan_hmac("KLMNO9012P", PEPPER)
    )


@pytest.fixture
def ravi() -> ProfileSnapshot:
    return ProfileSnapshot(full_name="Ravi Kumar", dob=date(2003, 8, 21), pan_masked="XXXXX5678K")

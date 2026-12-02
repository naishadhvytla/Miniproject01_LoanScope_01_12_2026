"""Shared-secret authentication for every endpoint except /health.

The service is only ever called by the LoanScope Next.js server, never by
browsers, so a single secret header is enough. Comparison is constant-time.
"""

import hmac

from fastapi import Header, HTTPException, status

from app.config import get_settings


def require_secret(x_ml_secret: str = Header(default="")) -> None:
    expected = get_settings().ml_service_secret
    if not expected:
        # Refuse to run "open" if the secret was never configured.
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "ML_SERVICE_SECRET is not configured")
    if not hmac.compare_digest(x_ml_secret.encode(), expected.encode()):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid secret")

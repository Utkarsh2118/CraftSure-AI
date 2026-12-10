"""Internal service-to-service API key authentication dependency."""

import hmac
import os
from typing import Optional
from fastapi import Header, HTTPException


def verify_internal_api_key(
    x_internal_api_key: Optional[str] = Header(default=None, alias="X-Internal-API-Key"),
) -> None:
    """Verify internal shared-secret header using constant-time comparison.

    Fails closed (HTTP 503) if AI_SERVICE_API_KEY is not configured, and returns
    HTTP 401 when the header is missing or does not match.
    """
    expected_key = os.environ.get("AI_SERVICE_API_KEY", "").strip()
    if not expected_key:
        raise HTTPException(
            status_code=503,
            detail="AI service internal authentication is not configured.",
        )

    provided_key = (x_internal_api_key or "").strip()
    if not provided_key or not hmac.compare_digest(provided_key, expected_key):
        raise HTTPException(
            status_code=401,
            detail="Unauthorized: missing or invalid internal API key.",
        )

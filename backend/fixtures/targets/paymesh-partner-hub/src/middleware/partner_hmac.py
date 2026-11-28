"""Partner HMAC authentication dependency for administrative endpoints."""

from __future__ import annotations

import hashlib
import hmac

from src.config import get_partner_hmac_secret
from src.micro_fastapi import HTTPException, Request


def compute_partner_hmac(raw_body: bytes, secret: str | None = None) -> str:
    """Compute SHA-256 HMAC signature formatted as ``sha256=<hex>``."""
    signing_secret = secret or get_partner_hmac_secret()
    digest = hmac.new(signing_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def require_partner_hmac(request: Request) -> str:
    """Verify ``x-partner-signature`` (or ``x-hub-signature-256``) using constant-time compare."""
    provided = request.header("x-partner-signature") or request.header("x-hub-signature-256")
    if not provided:
        raise HTTPException(status_code=401, detail="Missing partner HMAC signature")

    expected = compute_partner_hmac(request.raw_body)
    normalized = provided.strip()
    if not normalized.startswith("sha256="):
        normalized = f"sha256={normalized}"

    if not hmac.compare_digest(normalized.lower(), expected.lower()):
        raise HTTPException(status_code=401, detail="Invalid partner HMAC signature")

    return request.header("x-partner-id") or "verified-partner"

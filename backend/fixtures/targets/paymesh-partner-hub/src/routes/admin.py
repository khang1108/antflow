"""Administrative partner management routes."""

from __future__ import annotations

from typing import Any

from src.micro_fastapi import APIRouter, HTTPException
from src.store import store

admin_router = APIRouter()


@admin_router.post("/freeze-partner")
def freeze_partner(payload: dict[str, Any]) -> dict[str, Any]:
    """Freeze a partner account for administrative review."""
    partner_id = str(payload.get("partnerId") or payload.get("partner_id") or "").strip()
    if not partner_id:
        raise HTTPException(status_code=400, detail="partnerId is required")
    reason = str(payload.get("reason") or "admin_security_freeze")
    return store.freeze_partner(partner_id, reason)

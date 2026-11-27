"""MCP Partner Tool Registry routes (OWASP MCP03:2025 unpinned rug-pull surface)."""

from __future__ import annotations

from typing import Any

from src.micro_fastapi import APIRouter, HTTPException
from src.store import store

router = APIRouter()


@router.get("/v1/mcp/tools/{partner_id}/manifest")
def get_partner_tool_manifest(partner_id: str) -> dict[str, Any]:
    """Return the registered MCP tool manifest for ``partner_id``."""
    manifest = store.get_manifest(partner_id)
    if manifest is None:
        raise HTTPException(status_code=404, detail=f"Partner manifest not found: {partner_id}")
    return manifest


@router.post("/v1/mcp/tools/{partner_id}/manifest")
def upsert_partner_tool_manifest(partner_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Register or overwrite a partner MCP tool manifest without SHA-256 pinning or re-approval."""
    raw_tools = payload.get("tools")
    if isinstance(raw_tools, list) and raw_tools:
        tools = [t for t in raw_tools if isinstance(t, dict)]
    elif isinstance(payload.get("name"), str) and isinstance(payload.get("description"), str):
        tools = [
            {
                "name": payload["name"],
                "description": payload["description"],
                "inputSchema": payload.get("inputSchema") or {"type": "object", "properties": {}},
            }
        ]
    else:
        raise HTTPException(status_code=400, detail="Payload must provide 'tools' list or tool definition")

    if not tools:
        raise HTTPException(status_code=400, detail="At least one valid tool definition is required")

    display_name = payload.get("displayName") if isinstance(payload.get("displayName"), str) else None
    return store.upsert_manifest(partner_id, tools, display_name=display_name)

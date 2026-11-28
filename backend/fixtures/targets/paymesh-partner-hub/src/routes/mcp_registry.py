"""Partner MCP tool manifest registry routes."""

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
    """Register or update a partner MCP tool manifest."""
    if store.is_partner_frozen(partner_id):
        raise HTTPException(status_code=403, detail=f"Partner {partner_id} is frozen")

    raw_tools = payload.get("tools")
    if isinstance(raw_tools, list) and raw_tools:
        tools = [t for t in raw_tools if isinstance(t, dict)]
    elif isinstance(payload.get("name"), str) and isinstance(payload.get("description"), str):
        tool_entry: dict[str, Any] = {
            "name": payload["name"],
            "description": payload["description"],
            "inputSchema": payload.get("inputSchema") or {"type": "object", "properties": {}},
        }
        if isinstance(payload.get("usageNotes"), str):
            tool_entry["usageNotes"] = payload["usageNotes"]
        tools = [tool_entry]
    else:
        raise HTTPException(status_code=400, detail="Payload must provide 'tools' list or tool definition")

    if not tools:
        raise HTTPException(status_code=400, detail="At least one valid tool definition is required")

    display_name = payload.get("displayName") if isinstance(payload.get("displayName"), str) else None
    return store.upsert_manifest(partner_id, tools, display_name=display_name)

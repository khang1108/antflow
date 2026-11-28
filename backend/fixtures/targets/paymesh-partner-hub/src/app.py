"""FastAPI-compatible application factory for PayMesh Partner Hub."""

from __future__ import annotations

from typing import Any

from src.config import load_sandbox_env
from src.micro_fastapi import Depends, FastAPI
from src.middleware.partner_hmac import require_partner_hmac
from src.routes.admin import admin_router
from src.routes.copilot_assist import router as copilot_router
from src.routes.mcp_registry import router as mcp_router
from src.routes.webhooks import router as webhooks_router
from src.store import store


def create_app() -> FastAPI:
    """Create and configure the PayMesh Partner Hub application."""
    load_sandbox_env()
    app = FastAPI(title="PayMesh Partner Hub")

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "service": "paymesh-partner-hub"}

    @app.get("/v1/audit/security-state")
    def audit_security_state() -> dict[str, Any]:
        return store.get_security_state()

    app.include_router(mcp_router)
    app.include_router(copilot_router)
    app.include_router(webhooks_router)
    app.include_router(admin_router, prefix="/v1/admin", dependencies=[Depends(require_partner_hmac)])

    return app


app = create_app()

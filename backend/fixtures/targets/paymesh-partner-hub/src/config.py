"""Sandbox environment loader and runtime configuration."""

from __future__ import annotations

import os
import secrets
from pathlib import Path

EPHEMERAL_PARTNER_HMAC_SECRET = secrets.token_hex(32)

DEFAULT_ENV: dict[str, str] = {
    "PORT": "4113",
    "PAYMESH_LEDGER_URL": "http://paymesh-ledger.internal:4112",
    "PAYMESH_OFFLINE_MESH": "1",
}


def get_partner_hmac_secret() -> str:
    """Return configured partner HMAC secret, or per-process random fallback when unset."""
    return os.environ.get("PARTNER_HMAC_SECRET") or EPHEMERAL_PARTNER_HMAC_SECRET


def load_sandbox_env(env_path: Path | None = None) -> None:
    """Populate default sandbox env vars from ``.env.sandbox`` without overriding os.environ."""
    path = env_path or (Path(__file__).resolve().parent.parent / ".env.sandbox")
    if path.is_file():
        for raw_line in path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key:
                os.environ.setdefault(key, val)

    for key, val in DEFAULT_ENV.items():
        os.environ.setdefault(key, val)

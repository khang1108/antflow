"""Sandbox environment loader and runtime configuration."""

from __future__ import annotations

import os
from pathlib import Path

DEFAULT_ENV: dict[str, str] = {
    "PORT": "4113",
    "PAYMESH_LEDGER_URL": "http://paymesh-ledger.internal:4112",
    "PAYMESH_OFFLINE_MESH": "1",
    "PARTNER_HMAC_SECRET": "sandbox-only-partner-hmac",
}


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

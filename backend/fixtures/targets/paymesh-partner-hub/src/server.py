"""Entrypoint for running PayMesh Partner Hub on all IPv4 interfaces."""

from __future__ import annotations

import os

from src.app import app
from src.micro_fastapi import uvicorn_run


def main() -> None:
    port = int(os.getenv("PORT", "4113"))
    uvicorn_run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()

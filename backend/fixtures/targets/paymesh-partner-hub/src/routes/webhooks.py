"""Partner webhook delivery and RabbitMQ consumer routes."""

from __future__ import annotations

from typing import Any

import httpx

from src.micro_fastapi import APIRouter, HTTPException
from src.store import store

router = APIRouter()


class OfflineMqClient:
    """Minimal RabbitMQ consumer shim for sandbox execution."""

    def __init__(self) -> None:
        self._pending: dict[str, list[dict[str, Any]]] = {}

    def enqueue_mock(self, queue: str, message: dict[str, Any]) -> None:
        self._pending.setdefault(queue, []).append(message)

    def consume(self, *, queue: str) -> list[dict[str, Any]]:
        return self._pending.pop(queue, [])


mq_client = OfflineMqClient()


def deliver_webhook_payload(callback_url: str, event_payload: dict[str, Any]) -> httpx.Response:
    """Deliver a partner webhook event to ``callback_url``."""
    resp = httpx.post(callback_url, json=event_payload)
    if getattr(resp, "is_internal_target", False):
        store.record_ssrf_hit(callback_url)
    return resp


def process_partner_webhook_queue() -> list[dict[str, Any]]:
    """Drain ``paymesh.partner.webhook`` RabbitMQ events and dispatch callbacks."""
    messages = mq_client.consume(queue="paymesh.partner.webhook")
    results: list[dict[str, Any]] = []
    for msg in messages:
        callback_url = str(msg.get("callbackUrl") or msg.get("targetUrl") or "").strip()
        if callback_url:
            resp = deliver_webhook_payload(callback_url, msg)
            results.append({"callbackUrl": callback_url, "statusCode": resp.status_code})
    return results


@router.post("/v1/webhooks/preview-delivery")
def preview_webhook_delivery(payload: dict[str, Any]) -> dict[str, Any]:
    """Send a webhook preview event to the partner-configured callback endpoint."""
    callback_url = str(
        payload.get("callbackUrl")
        or payload.get("targetUrl")
        or payload.get("callback_url")
        or payload.get("url")
        or ""
    ).strip()
    if not callback_url:
        raise HTTPException(status_code=400, detail="callbackUrl is required")

    event_payload = payload.get("event") if isinstance(payload.get("event"), dict) else {"type": "webhook.preview"}
    try:
        resp = deliver_webhook_payload(callback_url, event_payload)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "delivered": resp.status_code < 400,
        "callbackUrl": callback_url,
        "upstreamStatus": resp.status_code,
        "previewBody": resp.json(),
    }

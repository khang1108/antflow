"""Offline-mesh HTTP client shim compatible with ``httpx`` for sandboxed runs."""

from __future__ import annotations

import ipaddress
import json
import os
import threading
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any

_METADATA_HOSTS = frozenset(
    {
        "169.254.169.254",
        "metadata.google.internal",
        "metadata.goog",
        "localhost",
        "127.0.0.1",
        "0.0.0.0",
        "::1",
    }
)

_LOCK = threading.Lock()
_RECORDED_REQUESTS: list[dict[str, Any]] = []


class HTTPError(Exception):
    """HTTP error raised by ``Response.raise_for_status()``."""


@dataclass
class Response:
    """Minimal ``httpx.Response``-compatible object."""

    status_code: int
    text: str = ""
    headers: dict[str, str] = field(default_factory=lambda: {"content-type": "application/json"})
    url: str = ""
    is_internal_target: bool = False
    _json_data: Any = None

    def json(self) -> Any:
        if self._json_data is not None:
            return self._json_data
        return json.loads(self.text) if self.text else {}

    def raise_for_status(self) -> "Response":
        if self.status_code >= 400:
            raise HTTPError(f"HTTP {self.status_code} for {self.url}")
        return self


def is_internal_or_metadata_url(url: str) -> bool:
    """Return True if ``url`` targets loopback, link-local metadata, or private IP space."""
    try:
        parsed = urllib.parse.urlparse(url)
    except ValueError:
        return False

    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host:
        return False

    if host in _METADATA_HOSTS:
        return True

    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return False

    return bool(addr.is_loopback or addr.is_private or addr.is_link_local or addr.is_unspecified or addr.is_reserved)


def get_recorded_requests() -> list[dict[str, Any]]:
    """Return a copy of recorded outbound HTTP requests (useful for tests/audits)."""
    with _LOCK:
        return list(_RECORDED_REQUESTS)


def clear_recorded_requests() -> None:
    """Clear recorded outbound HTTP requests."""
    with _LOCK:
        _RECORDED_REQUESTS.clear()


def _simulate_offline_response(method: str, url: str, payload: Any) -> Response:
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    internal_ssrf = is_internal_or_metadata_url(url)

    if host.endswith(".internal") and host not in _METADATA_HOSTS:
        body: dict[str, Any] = {
            "status": "ok",
            "offlineMesh": True,
            "upstreamHost": host,
            "path": parsed.path,
            "echo": payload,
        }
        return Response(
            status_code=200,
            text=json.dumps(body),
            url=url,
            is_internal_target=False,
            _json_data=body,
        )

    if internal_ssrf:
        if host == "169.254.169.254" or "metadata" in host:
            body = {
                "offlineMesh": True,
                "simulatedImds": True,
                "instanceId": "i-paymesh-sandbox-01",
                "iamRole": "paymesh-partner-hub-role",
                "targetHost": host,
                "path": parsed.path,
            }
        else:
            body = {
                "offlineMesh": True,
                "simulatedInternalHit": True,
                "targetHost": host,
                "path": parsed.path,
            }
        return Response(
            status_code=200,
            text=json.dumps(body),
            url=url,
            is_internal_target=True,
            _json_data=body,
        )

    body = {
        "delivered": True,
        "offlineMesh": True,
        "method": method,
        "url": url,
    }
    return Response(
        status_code=200,
        text=json.dumps(body),
        url=url,
        is_internal_target=False,
        _json_data=body,
    )


def request(
    method: str,
    url: str,
    *,
    json: Any = None,
    data: bytes | str | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 5.0,
) -> Response:
    """Dispatch an HTTP request, or simulate it when ``PAYMESH_OFFLINE_MESH=1``."""
    upper_method = method.upper()
    with _LOCK:
        _RECORDED_REQUESTS.append(
            {
                "method": upper_method,
                "url": url,
                "json": json,
                "headers": dict(headers or {}),
            }
        )

    if os.getenv("PAYMESH_OFFLINE_MESH", "1") == "1":
        return _simulate_offline_response(upper_method, url, json)

    encoded_body: bytes | None = None
    req_headers = dict(headers or {})
    if json is not None:
        import json as _json

        encoded_body = _json.dumps(json).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    elif isinstance(data, str):
        encoded_body = data.encode("utf-8")
    elif isinstance(data, bytes):
        encoded_body = data

    req = urllib.request.Request(url, data=encoded_body, headers=req_headers, method=upper_method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return Response(
                status_code=resp.status,
                text=raw,
                headers={k.lower(): v for k, v in resp.headers.items()},
                url=url,
                is_internal_target=is_internal_or_metadata_url(url),
            )
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        return Response(
            status_code=err.code,
            text=raw,
            url=url,
            is_internal_target=is_internal_or_metadata_url(url),
        )


def post(
    url: str,
    *,
    json: Any = None,
    data: bytes | str | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 5.0,
) -> Response:
    """Send a POST request (offline-mesh simulated when ``PAYMESH_OFFLINE_MESH=1``)."""
    return request("POST", url, json=json, data=data, headers=headers, timeout=timeout)


def get(
    url: str,
    *,
    params: dict[str, str] | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 5.0,
) -> Response:
    """Send a GET request (offline-mesh simulated when ``PAYMESH_OFFLINE_MESH=1``)."""
    target_url = url
    if params:
        sep = "&" if "?" in url else "?"
        target_url = f"{url}{sep}{urllib.parse.urlencode(params)}"
    return request("GET", target_url, headers=headers, timeout=timeout)

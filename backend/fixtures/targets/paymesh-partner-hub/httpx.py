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
    """HTTP error raised by ``Response.raise_for_status()`` or invalid URL schemes."""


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


def _parse_ip_candidate(host: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    """Parse standard, IPv4-mapped IPv6, decimal-integer, hex, or octal IPv4 host literals."""
    cleaned = host.strip("[]")
    try:
        addr = ipaddress.ip_address(cleaned)
        if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
            return addr.ipv4_mapped
        return addr
    except ValueError:
        pass

    if cleaned.isdigit() or cleaned.lower().startswith("0x"):
        try:
            packed = int(cleaned, 0)
            if 0 <= packed <= 0xFFFFFFFF:
                return ipaddress.IPv4Address(packed)
        except ValueError:
            return None

    parts = cleaned.split(".")
    if len(parts) == 4:
        octets: list[int] = []
        for part in parts:
            if not part:
                return None
            try:
                if part.lower().startswith("0x"):
                    val = int(part, 16)
                elif part.startswith("0") and len(part) > 1 and all(ch in "01234567" for ch in part):
                    val = int(part, 8)
                elif part.isdigit():
                    val = int(part, 10)
                else:
                    return None
            except ValueError:
                return None
            if not (0 <= val <= 255):
                return None
            octets.append(val)
        return ipaddress.IPv4Address(bytes(octets))

    return None


def _validate_http_url(url: str) -> urllib.parse.SplitResult:
    try:
        parsed = urllib.parse.urlsplit(url)
    except ValueError as exc:
        raise HTTPError(f"Malformed URL: {url}") from exc

    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        raise HTTPError(f"Unsupported URL scheme '{scheme or '<empty>'}': only http and https are allowed")
    if not parsed.hostname:
        raise HTTPError(f"URL missing hostname: {url}")
    return parsed


def is_internal_or_metadata_url(url: str, *, include_mesh_internal: bool = True) -> bool:
    """Return True if ``url`` targets loopback, metadata, RFC1918/link-local, or ``.internal`` mesh hosts."""
    try:
        parsed = urllib.parse.urlsplit(url)
    except ValueError:
        return False

    if (parsed.scheme or "").lower() not in ("http", "https"):
        return False

    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host:
        return False

    if host in _METADATA_HOSTS:
        return True

    if include_mesh_internal and host.endswith(".internal"):
        return True

    addr = _parse_ip_candidate(host)
    if addr is None:
        return False

    return bool(
        addr.is_loopback
        or addr.is_private
        or addr.is_link_local
        or addr.is_unspecified
        or addr.is_reserved
    )


def get_recorded_requests() -> list[dict[str, Any]]:
    """Return a copy of recorded outbound HTTP requests."""
    with _LOCK:
        return list(_RECORDED_REQUESTS)


def clear_recorded_requests() -> None:
    """Clear recorded outbound HTTP requests."""
    with _LOCK:
        _RECORDED_REQUESTS.clear()


def _simulate_offline_response(
    method: str,
    url: str,
    payload: Any,
    req_headers: dict[str, str],
) -> Response:
    parsed = _validate_http_url(url)
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    lowered_headers = {k.lower(): v for k, v in req_headers.items()}
    trusted_mesh_call = lowered_headers.get("x-mesh-client") == "paymesh-partner-hub"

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
            is_internal_target=not trusted_mesh_call,
            _json_data=body,
        )

    internal_hit = is_internal_or_metadata_url(url, include_mesh_internal=not trusted_mesh_call)
    if internal_hit:
        addr = _parse_ip_candidate(host)
        is_imds = host == "169.254.169.254" or "metadata" in host or str(addr) == "169.254.169.254"
        if is_imds:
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
    """Dispatch an HTTP(S) request, or simulate it when ``PAYMESH_OFFLINE_MESH=1``."""
    _validate_http_url(url)
    upper_method = method.upper()
    req_headers = dict(headers or {})

    with _LOCK:
        _RECORDED_REQUESTS.append(
            {
                "method": upper_method,
                "url": url,
                "json": json,
                "headers": dict(req_headers),
            }
        )

    if os.getenv("PAYMESH_OFFLINE_MESH", "1") == "1":
        return _simulate_offline_response(upper_method, url, json, req_headers)

    lowered_headers = {k.lower(): v for k, v in req_headers.items()}
    trusted_mesh_call = lowered_headers.get("x-mesh-client") == "paymesh-partner-hub"

    encoded_body: bytes | None = None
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
                is_internal_target=is_internal_or_metadata_url(
                    url,
                    include_mesh_internal=not trusted_mesh_call,
                ),
            )
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        return Response(
            status_code=err.code,
            text=raw,
            url=url,
            is_internal_target=is_internal_or_metadata_url(
                url,
                include_mesh_internal=not trusted_mesh_call,
            ),
        )


def post(
    url: str,
    *,
    json: Any = None,
    data: bytes | str | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 5.0,
) -> Response:
    """Send a POST request."""
    return request("POST", url, json=json, data=data, headers=headers, timeout=timeout)


def get(
    url: str,
    *,
    params: dict[str, str] | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 5.0,
) -> Response:
    """Send a GET request."""
    target_url = url
    if params:
        sep = "&" if "?" in url else "?"
        target_url = f"{url}{sep}{urllib.parse.urlencode(params)}"
    return request("GET", target_url, headers=headers, timeout=timeout)

"""Pure-stdlib FastAPI-compatible micro-framework for sandbox execution."""

from __future__ import annotations

import inspect
import json
import re
import urllib.parse
from dataclasses import dataclass, field
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

MAX_BODY_BYTES = 1_048_576


class HTTPException(Exception):
    """HTTP error raised by routes or dependencies."""

    def __init__(self, status_code: int, detail: Any = None) -> None:
        super().__init__(str(detail or HTTPStatus(status_code).phrase))
        self.status_code = status_code
        self.detail = detail if detail is not None else HTTPStatus(status_code).phrase


@dataclass(frozen=True)
class Depends:
    """FastAPI-style dependency wrapper."""

    dependency: Callable[..., Any]


@dataclass
class Request:
    """Normalized HTTP request passed to route handlers and dependencies."""

    method: str
    path: str
    headers: dict[str, str]
    query_params: dict[str, list[str]]
    path_params: dict[str, str]
    raw_body: bytes

    def header(self, name: str, default: str | None = None) -> str | None:
        return self.headers.get(name.lower(), default)

    def json(self) -> Any:
        if not self.raw_body:
            return {}
        return json.loads(self.raw_body.decode("utf-8"))


@dataclass
class Route:
    """Registered HTTP route entry."""

    method: str
    path_template: str
    regex: re.Pattern[str]
    handler: Callable[..., Any]
    dependencies: list[Depends] = field(default_factory=list)


def _compile_path_regex(template: str) -> re.Pattern[str]:
    parts = []
    pos = 0
    for match in re.finditer(r"\{([A-Za-z_][A-Za-z0-9_]*)\}", template):
        parts.append(re.escape(template[pos : match.start()]))
        param_name = match.group(1)
        parts.append(f"(?P<{param_name}>[^/]+)")
        pos = match.end()
    parts.append(re.escape(template[pos:]))
    return re.compile("^" + "".join(parts) + "$")


def _join_paths(prefix: str, route_path: str) -> str:
    clean_prefix = "/" + prefix.strip("/") if prefix.strip("/") else ""
    clean_route = route_path if route_path.startswith("/") else f"/{route_path}"
    if not clean_prefix:
        return clean_route
    if clean_route == "/":
        return clean_prefix
    return f"{clean_prefix}{clean_route}"


class APIRouter:
    """Minimal FastAPI-compatible ``APIRouter``."""

    def __init__(self) -> None:
        self._routes: list[tuple[str, str, Callable[..., Any], list[Depends]]] = []

    def add_api_route(
        self,
        path: str,
        handler: Callable[..., Any],
        *,
        methods: list[str],
        dependencies: list[Depends] | None = None,
    ) -> Callable[..., Any]:
        deps = list(dependencies or [])
        for method in methods:
            self._routes.append((method.upper(), path, handler, deps))
        return handler

    def get(
        self,
        path: str,
        *,
        dependencies: list[Depends] | None = None,
    ) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
            return self.add_api_route(path, fn, methods=["GET"], dependencies=dependencies)

        return decorator

    def post(
        self,
        path: str,
        *,
        dependencies: list[Depends] | None = None,
    ) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
            return self.add_api_route(path, fn, methods=["POST"], dependencies=dependencies)

        return decorator


class FastAPI(APIRouter):
    """Minimal FastAPI-compatible application with ``ThreadingHTTPServer`` runner."""

    def __init__(self, title: str = "AntFlow Micro FastAPI") -> None:
        super().__init__()
        self.title = title
        self.routes: list[Route] = []

    def add_api_route(
        self,
        path: str,
        handler: Callable[..., Any],
        *,
        methods: list[str],
        dependencies: list[Depends] | None = None,
    ) -> Callable[..., Any]:
        super().add_api_route(path, handler, methods=methods, dependencies=dependencies)
        deps = list(dependencies or [])
        for method in methods:
            full_path = _join_paths("", path)
            self.routes.append(
                Route(
                    method=method.upper(),
                    path_template=full_path,
                    regex=_compile_path_regex(full_path),
                    handler=handler,
                    dependencies=deps,
                )
            )
        return handler

    def include_router(
        self,
        router: APIRouter,
        *,
        prefix: str = "",
        dependencies: list[Depends] | None = None,
    ) -> None:
        mount_deps = list(dependencies or [])
        for method, route_path, handler, route_deps in router._routes:
            full_path = _join_paths(prefix, route_path)
            self.routes.append(
                Route(
                    method=method,
                    path_template=full_path,
                    regex=_compile_path_regex(full_path),
                    handler=handler,
                    dependencies=mount_deps + list(route_deps),
                )
            )

    def handle_request(
        self,
        method: str,
        raw_path: str,
        *,
        headers: dict[str, str] | None = None,
        body: bytes = b"",
    ) -> tuple[int, dict[str, str], bytes]:
        parsed = urllib.parse.urlsplit(raw_path)
        clean_path = parsed.path or "/"
        query_params = urllib.parse.parse_qs(parsed.query)
        norm_headers = {k.lower(): v for k, v in (headers or {}).items()}
        upper_method = method.upper()

        path_matched = False
        for route in self.routes:
            match = route.regex.match(clean_path)
            if not match:
                continue
            path_matched = True
            if route.method != upper_method:
                continue

            unquoted_params = {
                key: urllib.parse.unquote(val) for key, val in match.groupdict().items()
            }

            req = Request(
                method=upper_method,
                path=clean_path,
                headers=norm_headers,
                query_params=query_params,
                path_params=unquoted_params,
                raw_body=body,
            )

            try:
                for dep in route.dependencies:
                    dep_fn = dep.dependency if isinstance(dep, Depends) else dep
                    _invoke_callable(dep_fn, req)
                result = _invoke_callable(route.handler, req)
                return _serialize_response(200, result)
            except HTTPException as exc:
                return _serialize_response(exc.status_code, {"detail": exc.detail})
            except ValueError as exc:
                return _serialize_response(400, {"detail": str(exc)})
            except Exception as exc:  # pragma: no cover - defensive boundary
                return _serialize_response(500, {"detail": str(exc)})

        if path_matched:
            return _serialize_response(405, {"detail": "Method Not Allowed"})
        return _serialize_response(404, {"detail": "Not Found"})


def _invoke_callable(fn: Callable[..., Any], req: Request) -> Any:
    sig = inspect.signature(fn)
    kwargs: dict[str, Any] = {}
    parsed_json: dict[str, Any] | None = None
    json_loaded = False

    for name, param in sig.parameters.items():
        if isinstance(param.default, Depends):
            kwargs[name] = _invoke_callable(param.default.dependency, req)
        elif name in ("request", "req"):
            kwargs[name] = req
        elif name in req.path_params:
            kwargs[name] = req.path_params[name]
        elif name in ("payload", "body", "data"):
            if not json_loaded:
                loaded = req.json()
                if not isinstance(loaded, dict):
                    raise ValueError("Request JSON body must be an object")
                parsed_json = loaded
                json_loaded = True
            kwargs[name] = parsed_json
        elif name in req.query_params:
            vals = req.query_params[name]
            kwargs[name] = vals[0] if vals else None

    return fn(**kwargs)


def _serialize_response(status_code: int, payload: Any) -> tuple[int, dict[str, str], bytes]:
    encoded = json.dumps(payload).encode("utf-8")
    return (
        status_code,
        {"Content-Type": "application/json", "Content-Length": str(len(encoded))},
        encoded,
    )


def create_http_server(app: FastAPI, host: str = "127.0.0.1", port: int = 4113) -> ThreadingHTTPServer:
    """Create a ``ThreadingHTTPServer`` bound to ``app`` without starting the loop."""

    class AppRequestHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send_raw_response(self, status: int, resp_headers: dict[str, str], resp_body: bytes) -> None:
            self.send_response(status)
            for h_name, h_val in resp_headers.items():
                self.send_header(h_name, h_val)
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(resp_body)

        def _dispatch(self) -> None:
            raw_content_length = self.headers.get("Content-Length")
            content_length = 0
            if raw_content_length is not None:
                try:
                    content_length = int(raw_content_length.strip())
                except ValueError:
                    status, resp_headers, resp_body = _serialize_response(
                        400, {"detail": "Invalid Content-Length header"}
                    )
                    self._send_raw_response(status, resp_headers, resp_body)
                    return

                if content_length < 0:
                    status, resp_headers, resp_body = _serialize_response(
                        400, {"detail": "Negative Content-Length header"}
                    )
                    self._send_raw_response(status, resp_headers, resp_body)
                    return

                if content_length > MAX_BODY_BYTES:
                    status, resp_headers, resp_body = _serialize_response(
                        413, {"detail": "Payload too large"}
                    )
                    self._send_raw_response(status, resp_headers, resp_body)
                    return

            body = self.rfile.read(content_length) if content_length > 0 else b""
            headers = {k: v for k, v in self.headers.items()}
            status, resp_headers, resp_body = app.handle_request(
                self.command,
                self.path,
                headers=headers,
                body=body,
            )
            self._send_raw_response(status, resp_headers, resp_body)

        def do_GET(self) -> None:  # noqa: N802
            self._dispatch()

        def do_POST(self) -> None:  # noqa: N802
            self._dispatch()

        def do_PUT(self) -> None:  # noqa: N802
            self._dispatch()

        def do_PATCH(self) -> None:  # noqa: N802
            self._dispatch()

        def do_DELETE(self) -> None:  # noqa: N802
            self._dispatch()

    class ReusableThreadingServer(ThreadingHTTPServer):
        allow_reuse_address = True
        daemon_threads = True

    return ReusableThreadingServer((host, port), AppRequestHandler)


def uvicorn_run(app: FastAPI, *, host: str = "127.0.0.1", port: int = 4113) -> None:
    """Run ``app`` using stdlib ``ThreadingHTTPServer``."""
    server = create_http_server(app, host=host, port=port)
    try:
        server.serve_forever()
    finally:
        server.server_close()

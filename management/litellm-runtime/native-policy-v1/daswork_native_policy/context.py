"""Request-local context for Responses admission."""
from contextvars import ContextVar
from dataclasses import dataclass, field
import json
from uuid import uuid4

RESPONSES_PATHS = frozenset(("/responses", "/v1/responses"))
ALTERNATE_KEY_HEADERS = frozenset((
    b"api-key", b"x-api-key", b"x-goog-api-key", b"x-litellm-api-key",
    b"ocp-apim-subscription-key",
))


@dataclass(repr=False)
class CapturedRequest:
    has_bearer: bool
    request_id: str = field(default_factory=lambda: str(uuid4()), repr=False)
    fingerprint: str | None = field(default=None, repr=False)
    authentication_failed: bool = False
    session_rejection: str | None = field(default=None, repr=False)

    def __repr__(self):
        return "CapturedRequest[private]"


_request: ContextVar[CapturedRequest | None] = ContextVar("daswork_native_request", default=None)


def current_request():
    return _request.get()


def _bearer_token(headers, custom_key_header=None):
    values = []
    for name, value in headers:
        name = name.lower()
        if name == b"authorization":
            values.append(value)
        elif name in ALTERNATE_KEY_HEADERS or name == custom_key_header:
            raise ValueError("Ambiguous native Key transport")
    if not values:
        return None
    if len(values) != 1:
        raise ValueError("Ambiguous native Key transport")
    value = values[0]
    if len(value) > 4096 or value[:7].lower() != b"bearer ":
        raise ValueError("Invalid native Key transport")
    token = value[7:]
    if not token or any(byte < 33 or byte > 126 for byte in token):
        raise ValueError("Invalid native Key transport")
    return token


async def terminal_response(send, status, code):
    body = json.dumps({"error": {"message": code, "type": "daswork_policy_rejected"}}, separators=(",", ":")).encode()
    await send({"type": "http.response.start", "status": status, "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()), (b"cache-control", b"no-store")]})
    await send({"type": "http.response.body", "body": body})


class CaptureMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        captured = None
        if scope["type"] == "http" and scope.get("method") == "POST" and scope.get("path") in RESPONSES_PATHS:
            from litellm.proxy import proxy_server

            # The native proxy can select a custom credential header ahead of Authorization.
            # Read the effective setting for each request, including after config reload.
            try:
                custom_header = proxy_server.general_settings.get("litellm_key_header_name")
                custom_header = custom_header.lower().encode() if isinstance(custom_header, str) else None
                captured = CapturedRequest(has_bearer=_bearer_token(scope.get("headers", ()), custom_header) is not None)
            except ValueError:
                await terminal_response(send, 400, "NATIVE_SESSION_KEY_TRANSPORT_INVALID")
                return
            # The fixed core accepts a client-settable x-litellm-call-id. Bind its
            # native response and spend-log correlation to this wrapper-owned ID,
            # which the control plane also observes as logicalRequestId.
            scope = dict(scope)
            scope["headers"] = [
                (name, value) for name, value in scope.get("headers", ())
                if name.lower() != b"x-litellm-call-id"
            ] + [(b"x-litellm-call-id", captured.request_id.encode("ascii"))]
        token = _request.set(captured)
        try:
            await self.app(scope, receive, send)
        finally:
            _request.reset(token)

"""Request-local observation of the actual HTTP Key, never authentication evidence."""
import asyncio
from contextvars import ContextVar
from contextlib import contextmanager
from dataclasses import dataclass, field
import hashlib
from uuid import uuid4

RESPONSES_PATHS = frozenset(("/responses", "/v1/responses"))
ALTERNATE_KEY_HEADERS = frozenset((
    b"api-key", b"x-api-key", b"x-goog-api-key", b"x-litellm-api-key",
    b"ocp-apim-subscription-key",
))


@dataclass(repr=False)
class CapturedRequest:
    fingerprint: str | None = field(repr=False)
    request_id: str = field(default_factory=lambda: str(uuid4()), repr=False)
    turn_metadata: bytes | None = field(default=None, repr=False)
    body_digest: str | None = field(default=None, repr=False)
    observation_task: asyncio.Task | None = field(default=None, repr=False)
    hold: object | None = field(default=None, repr=False)
    registration: object | None = field(default=None, repr=False)
    execution: object | None = field(default=None, repr=False)
    diagnostic_hold: object | None = field(default=None, repr=False)
    diagnostic_confirmation: object | None = field(default=None, repr=False)
    claim_attempted: bool = False
    send_claimed: bool = False
    admission_closed: bool = False
    authentication_failed: bool = False
    native_authenticated: bool = False
    session_rejection: str | None = field(default=None, repr=False)
    denial_attempted: bool = False
    denial_task: asyncio.Task | None = field(default=None, repr=False)
    denial_receipt: object | None = field(default=None, repr=False)
    execution_timeout: asyncio.Timeout | None = field(default=None, repr=False)
    execution_deadline: float | None = field(default=None, repr=False)
    execution_expired: bool = False
    execution_watch_task: asyncio.Task | None = field(default=None, repr=False)
    execution_lease_sequence: int | None = field(default=None, repr=False)
    execution_authority_deadline: float | None = field(default=None, repr=False)
    execution_failure_code: str | None = field(default=None, repr=False)

    def deadline_elapsed(self):
        if self.execution_deadline is not None and asyncio.get_running_loop().time() >= self.execution_deadline:
            self.execution_expired = True
            self.admission_closed = True
        return self.execution_expired

    def __repr__(self):
        return "CapturedRequest[private]"


_request: ContextVar[CapturedRequest | None] = ContextVar("daswork_native_request", default=None)


def current_request():
    return _request.get()


@dataclass(repr=False)
class ManagementHealthCheck:
    deployment_id: str
    active: bool = True


_management_health: ContextVar[ManagementHealthCheck | None] = ContextVar("daswork_management_health", default=None)


@contextmanager
def management_health_check(deployment_id):
    check = ManagementHealthCheck(deployment_id)
    token = _management_health.set(check)
    try:
        yield
    finally:
        check.active = False
        _management_health.reset(token)


def current_management_health_check():
    check = _management_health.get()
    return check if check is not None and check.active else None


def presented_fingerprint(headers):
    """Use HTTP header bytes only; no body/metadata/callback-normalized identity."""
    values = []
    for name, value in headers:
        name = name.lower()
        if name in ALTERNATE_KEY_HEADERS:
            raise ValueError("Ambiguous native Key transport")
        if name == b"authorization":
            values.append(value)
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
    return hashlib.sha256(token).hexdigest()


async def terminal_response(send, code="NATIVE_AUTHENTICATION_TERMINATED"):
    import json
    body = json.dumps({"error": {"message": code, "type": "daswork_policy_rejected"}}, separators=(",", ":")).encode()
    await send({"type": "http.response.start", "status": 400, "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()), (b"cache-control", b"no-store")]})
    await send({"type": "http.response.body", "body": body})


class CaptureMiddleware:
    def __init__(self, app, *, legacy_metadata=True):
        self.app = app
        self._legacy_metadata = legacy_metadata

    async def __call__(self, scope, receive, send):
        captured = None
        if scope["type"] == "http" and scope.get("method") == "POST" and scope.get("path") in RESPONSES_PATHS:
            try:
                captured = CapturedRequest(presented_fingerprint(scope.get("headers", ())))
                if self._legacy_metadata:
                    metadata = [value for name, value in scope.get("headers", ()) if name.lower() == b"x-codex-turn-metadata"]
                    if len(metadata) > 1 or (metadata and len(metadata[0]) > 8192):
                        raise ValueError("Ambiguous native turn metadata")
                    captured.turn_metadata = metadata[0] if metadata else None
            except ValueError:
                await terminal_response(send)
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
        digest = hashlib.sha256()
        async def captured_receive():
            message = await receive()
            if self._legacy_metadata and captured is not None and message["type"] == "http.request":
                if captured.body_digest is not None:
                    raise ValueError("Native request body already ended")
                digest.update(message.get("body", b""))
                if not message.get("more_body", False):
                    captured.body_digest = digest.hexdigest()
            return message
        try:
            await self.app(scope, captured_receive, send)
        finally:
            _request.reset(token)

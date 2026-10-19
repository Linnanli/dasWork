"""Owned ingress and process-local handler facts; never fleet or settlement proof."""
import asyncio
import hashlib
import hmac
import json
import os
import re
import threading
from datetime import datetime, timezone
from uuid import UUID, uuid4

from .context import RESPONSES_PATHS, presented_fingerprint
from .control import DenialUnavailable, _strict_object, _invalid_constant

PROFILE = "DASWORK_NATIVE_PROCESS_V1"
PREFIX = "/daswork/native-process"
ADOPTION_FIELDS = frozenset((
    "deploymentId", "route", "contractVersion", "modelId", "modelRevision",
    "priceRevision", "effectiveCostDigest",
))

# Only the management contracts used by the fixed-source thin adapters are
# exposed. Native authentication/authorization still runs for every such call.
READS = frozenset((
    ("GET", "/health/liveliness"), ("GET", "/model/info"),
    ("GET", "/utils/model_info"), ("GET", "/model/cost_map/source"),
    ("GET", "/key/list"), ("GET", "/team/info"),
    ("GET", "/spend/logs/v2"),
    ("GET", "/organization/info"), ("GET", "/user/info"),
    ("POST", "/budget/info"), ("POST", "/tag/info"),
))
WRITES = frozenset((
    ("POST", "/model/new"), ("POST", "/model/delete"),
    ("POST", "/credentials"), ("POST", "/key/generate"), ("POST", "/key/delete"),
    ("POST", "/key/update"), ("POST", "/key/block"),
    ("POST", "/budget/new"), ("POST", "/organization/new"),
    ("POST", "/organization/update"), ("POST", "/tag/new"), ("POST", "/tag/update"),
    ("POST", "/user/new"), ("POST", "/user/update"), ("POST", "/team/new"),
))
MAINTENANCE_WRITES = frozenset((("POST", "/model/delete"), ("POST", "/key/delete"), ("POST", "/key/block")))


def _uuid(value):
    if type(value) is not str or str(UUID(value)) != value:
        raise ValueError()
    return value


def _pid_namespace_inode():
    try:
        match = re.fullmatch(r"pid:\[([1-9][0-9]*)\]", os.readlink("/proc/self/ns/pid"))
        if match is not None:
            value = int(match.group(1))
            if value <= 2**63 - 1:
                return value
    except (OSError, ValueError):
        pass
    raise DenialUnavailable()


def _process_start_ticks(pid):
    try:
        with open("/proc/self/stat", "rb") as stream:
            raw = stream.read(16_385).decode("ascii")
        if len(raw) > 16_384 or not raw.startswith(str(pid) + " ("):
            raise ValueError()
        close = raw.rfind(") ")
        if close < 0:
            raise ValueError()
        fields = raw[close + 2:].split()
        if len(fields) < 20 or re.fullmatch(r"[1-9][0-9]*", fields[19]) is None:
            raise ValueError()
        value = int(fields[19])
        if value <= 2**63 - 1:
            return value
    except (OSError, UnicodeError, ValueError):
        pass
    raise DenialUnavailable()


class ProcessControl:
    def __init__(self):
        self._pid = os.getpid()
        self._pid_namespace_inode = _pid_namespace_inode()
        self._start_ticks = _process_start_ticks(self._pid)
        self._id = str(uuid4())
        self._state = "STARTING"
        self._quiesce = None
        self._active = 0
        self._uncertain = 0
        self._master = None
        self._lock = threading.Lock()

    def _same_process(self):
        if os.getpid() != self._pid:
            raise DenialUnavailable()

    def start(self, master):
        if type(master) is not str or not 16 <= len(master) <= 256 or any(ord(c) < 33 or ord(c) > 126 for c in master):
            raise DenialUnavailable()
        with self._lock:
            self._same_process()
            if self._state != "STARTING":
                raise DenialUnavailable()
            self._master = hashlib.sha256(master.encode("ascii")).hexdigest()
            self._state = "ACCEPTING"

    def authenticate(self, headers):
        try:
            fingerprint = presented_fingerprint(headers)
            with self._lock:
                self._same_process()
                return self._master is not None and fingerprint is not None and hmac.compare_digest(self._master, fingerprint)
        except (ValueError, DenialUnavailable):
            return False

    def enter(self, maintenance):
        with self._lock:
            self._same_process()
            if self._state != "ACCEPTING" and not (maintenance and self._state == "QUIESCING"):
                return False
            self._active += 1
            return True

    def leave(self, complete):
        with self._lock:
            self._same_process()
            self._active -= 1
            if not complete:
                # Cancellation/failed transport is retained, never cleared by a
                # later successful request, observation, or repeated quiesce.
                self._uncertain += 1

    def stop(self, failed=False):
        with self._lock:
            self._same_process()
            self._state = "FAILED" if failed else "STOPPED"

    def snapshot(self, request_id, expected=None, quiesce=None):
        with self._lock:
            self._same_process()
            if expected is not None and expected != self._id:
                raise ValueError()
            if quiesce is not None:
                if self._state not in ("ACCEPTING", "QUIESCING") or self._quiesce not in (None, quiesce):
                    raise ValueError()
                self._quiesce = quiesce
                self._state = "QUIESCING"
            return {
                "schemaVersion": 1, "profile": PROFILE, "scope": "PROCESS_LOCAL_HANDLERS",
                "requestId": request_id, "processId": self._id, "namespacePid": self._pid,
                "pidNamespaceInode": self._pid_namespace_inode, "hostStartTicks": self._start_ticks,
                "state": self._state,
                "quiesceId": self._quiesce, "activeNativeHandlers": self._active,
                "uncertainNativeHandlers": self._uncertain,
                "handlerDrained": self._state == "QUIESCING" and self._active == 0 and self._uncertain == 0,
                "observedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            }


async def _reply(send, status, value):
    body = json.dumps(value, separators=(",", ":")).encode()
    await send({"type": "http.response.start", "status": status, "headers": [
        (b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()),
        (b"cache-control", b"no-store"),
    ]})
    await send({"type": "http.response.body", "body": body})


class ProcessIngress:
    def __init__(self, app, control, model_adoption=None):
        self._app, self._control = app, control
        self._model_adoption = model_adoption

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            await self._app(scope, receive, send)
            return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        path = scope.get("path", "")
        # Reject aliases before the native router can normalize/redirect them.
        raw = scope.get("raw_path", path.encode())
        if scope["type"] != "http" or scope.get("root_path", "") or raw != path.encode() or b"%" in raw:
            await _reply(send, 404, {"error": "NATIVE_INGRESS_NOT_ALLOWED"})
            return
        if path.startswith(PREFIX):
            await self._command(scope, receive, send)
            return
        method = scope.get("method", "")
        route = (method, path)
        credential_read = method == "GET" and re.fullmatch(r"/credentials/by_name/dw-provider-[1-9][0-9]*-c[1-9][0-9]*", path)
        credential_delete = method == "DELETE" and re.fullmatch(r"/credentials/dw-provider-[1-9][0-9]*-c[1-9][0-9]*", path)
        response = method == "POST" and path in RESPONSES_PATHS
        if not (response or route in READS or route in WRITES or credential_read or credential_delete):
            await _reply(send, 404, {"error": "NATIVE_INGRESS_NOT_ALLOWED"})
            return
        # Spend logs include identities beyond the diagnostic Key. Only the
        # private management master may reach the native role-based endpoint.
        if route == ("GET", "/spend/logs/v2") and not self._control.authenticate(scope.get("headers", ())):
            await _reply(send, 401, {"error": "NATIVE_MANAGEMENT_UNAUTHORIZED"})
            return
        health = route == ("GET", "/health/liveliness")
        entered = False
        if not health:
            try:
                entered = self._control.enter(route in READS or route in MAINTENANCE_WRITES or bool(credential_read or credential_delete))
            except DenialUnavailable:
                pass
            if not entered:
                await _reply(send, 503, {"error": "NATIVE_PROCESS_NOT_ACCEPTING"})
                return
        finished = False

        async def response_send(message):
            nonlocal finished
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body", False):
                finished = True

        complete = False
        try:
            await self._app(scope, receive, response_send)
            complete = finished
        finally:
            if entered:
                self._control.leave(complete)

    async def _command(self, scope, receive, send):
        if not self._control.authenticate(scope.get("headers", ())):
            await _reply(send, 401, {"error": "NATIVE_PROCESS_CONTROL_UNAUTHORIZED"})
            return
        if scope.get("method") != "POST" or scope.get("query_string", b"") or scope["path"] not in (
            PREFIX + ":observe", PREFIX + ":quiesce", PREFIX + ":model-adoption",
        ):
            await _reply(send, 400, {"error": "NATIVE_PROCESS_CONTROL_INVALID"})
            return
        try:
            body = bytearray()
            # Bound empty fragments and slow request bodies independently of
            # the ASGI server's idle/keepalive timeout.
            async with asyncio.timeout(2):
                for _ in range(32):
                    message = await receive()
                    if message["type"] != "http.request":
                        raise ValueError()
                    body.extend(message.get("body", b""))
                    if len(body) > 1024:
                        raise ValueError()
                    if not message.get("more_body", False):
                        break
                else:
                    raise ValueError()
            data = json.loads(body.decode("utf-8", errors="strict"), object_pairs_hook=_strict_object, parse_constant=_invalid_constant)
            quiesce = scope["path"].endswith(":quiesce")
            adoption = scope["path"].endswith(":model-adoption")
            keys = ({"schemaVersion", "requestId", "expectedProcessId", "quiesceId"} if quiesce else
                    {"schemaVersion", "requestId", "expectedProcessId", "deploymentId"} if adoption else
                    {"schemaVersion", "requestId"})
            if type(data) is not dict or set(data) != keys or type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1:
                raise ValueError()
            result = self._control.snapshot(_uuid(data["requestId"]),
                _uuid(data["expectedProcessId"]) if quiesce or adoption else None,
                _uuid(data["quiesceId"]) if quiesce else None)
            if adoption:
                if result["state"] != "ACCEPTING" or self._model_adoption is None:
                    raise DenialUnavailable()
                deployment = _uuid(data["deploymentId"])
                model = await self._model_adoption(deployment)
                # A concurrent quiesce may have started while Router state was
                # read. Never report adoption for a process no longer accepting.
                result = self._control.snapshot(result["requestId"], result["processId"])
                if result["state"] != "ACCEPTING":
                    raise DenialUnavailable()
                if model is not None:
                    if type(model) is not dict or set(model) != ADOPTION_FIELDS or model["deploymentId"] != deployment:
                        raise ValueError()
                    _uuid(model["deploymentId"])
                    if re.fullmatch(r"dw-model-[1-9][0-9]*-r[1-9][0-9]*-p[1-9][0-9]*", model["route"]) is None \
                        or model["contractVersion"] != "LITELLM_NATIVE_V1" \
                        or any(re.fullmatch(r"[1-9][0-9]*", model[field]) is None for field in
                               ("modelId", "modelRevision", "priceRevision")) \
                        or re.fullmatch(r"[0-9a-f]{64}", model["effectiveCostDigest"]) is None:
                        raise ValueError()
                result["adoption"] = model
        except (ValueError, TypeError, KeyError, DenialUnavailable, TimeoutError):
            await _reply(send, 409, {"error": "NATIVE_PROCESS_CONTROL_UNKNOWN"})
            return
        await _reply(send, 200, result)

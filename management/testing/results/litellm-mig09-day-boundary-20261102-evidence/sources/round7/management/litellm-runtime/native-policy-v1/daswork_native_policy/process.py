"""Owned ingress and process-local handler facts; never fleet or settlement proof."""
import asyncio
import hashlib
import hmac
import json
import os
import re
import threading
from contextlib import nullcontext
from datetime import datetime, timezone
from uuid import UUID, uuid4

from .context import RESPONSES_PATHS, presented_fingerprint, management_health_check
from .control import DenialUnavailable, _strict_object, _invalid_constant
from .team_permission import TeamPermissionWrites, PREFIX as TEAM_PERMISSION_PREFIX
from .key_permission import SessionKeyPermissionWrites, PREFIX as KEY_PERMISSION_PREFIX

PROFILE = "DASWORK_NATIVE_PROCESS_V1"
PREFIX = "/daswork/native-process"
OFF_PEAK_DATES_SOURCE_SHA256 = "1025e2f61d0642db210e030e4a3b456929ce8e5b17f175100ecfdad96a7f5798"
PRICE_RETENTION = {
    "profile": "ROUTER_DEPLOYMENT_PRICING_V1",
    "routerSha256": "0f3cf60866f68b908e6e2a6b21f1e57101f4212af4af7fa1d5981a009f6bf817",
    "loggingSha256": "8dd16caae95fbefdc9b2481c60ac3b7145605d14b8ab5c6faf85525a55038fdb",
    "calculatorSha256": "4541eb4b336338b0bf33dafefe5a02a1898e52b00274377b6704d528b005e8e1",
}
ADOPTION_FIELDS = frozenset((
    "deploymentId", "route", "contractVersion", "modelId", "modelRevision",
    "priceRevision", "effectiveCostDigest",
))

# Only the management contracts used by the fixed-source thin adapters are
# exposed. Native authentication/authorization still runs for every such call.
PRIVATE_READS = frozenset((
    ("GET", "/spend/logs/v2"),
    ("GET", "/organization/daily/activity/aggregated"),
    ("GET", "/tag/daily/activity"),
    ("GET", "/organization/daily/activity/export"),
))
READS = frozenset((
    ("GET", "/health/liveliness"), ("GET", "/model/info"),
    ("GET", "/utils/model_info"), ("GET", "/model/cost_map/source"),
    ("GET", "/key/list"), ("GET", "/team/info"),
    ("GET", "/organization/info"), ("GET", "/user/info"),
    ("POST", "/budget/info"), ("POST", "/tag/info"),
)) | PRIVATE_READS
WRITES = frozenset((
    ("POST", "/model/new"), ("POST", "/model/delete"),
    ("POST", "/reload/model_cost_map"),
    ("POST", "/credentials"), ("POST", "/key/generate"), ("POST", "/key/delete"),
    ("POST", "/key/update"), ("POST", "/key/block"),
    ("POST", "/budget/new"), ("POST", "/organization/new"),
    ("PATCH", "/organization/update"), ("POST", "/tag/new"), ("POST", "/tag/update"),
    ("POST", "/user/new"), ("POST", "/user/update"), ("POST", "/team/new"), ("POST", "/team/update"),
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
    def __init__(self, app, control, model_adoption=None, credential_adoption=None, cost_adoption=None,
                 team_permission_writes=False, team_auth_object=None, key_permission_writes=False, pricing_extensions=None,
                 live_health=None):
        self._app, self._control = app, control
        self._model_adoption = model_adoption
        self._credential_adoption = credential_adoption
        self._cost_adoption = cost_adoption
        self._pricing_extensions = pricing_extensions
        self._live_health = live_health
        self._team_permission = TeamPermissionWrites(app, control, team_auth_object=team_auth_object) if team_permission_writes else None
        self._key_permission = SessionKeyPermissionWrites(app, control) if key_permission_writes else None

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
        if path.startswith(TEAM_PERMISSION_PREFIX):
            if not self._control.authenticate(scope.get("headers", ())):
                await _reply(send, 401, {"error": "NATIVE_MANAGEMENT_UNAUTHORIZED"})
            elif self._team_permission is None:
                await _reply(send, 409, {"error": "NATIVE_TEAM_WRITE_UNAVAILABLE"})
            else:
                await self._team_permission(scope, receive, send)
            return
        if path.startswith(KEY_PERMISSION_PREFIX):
            if not self._control.authenticate(scope.get("headers", ())):
                await _reply(send, 401, {"error": "NATIVE_MANAGEMENT_UNAUTHORIZED"})
            elif self._key_permission is None:
                await _reply(send, 409, {"error": "NATIVE_SESSION_KEY_WRITE_UNAVAILABLE"})
            else:
                await self._key_permission(scope, receive, send)
            return
        if path.startswith(PREFIX):
            await self._command(scope, receive, send)
            return
        method = scope.get("method", "")
        route = (method, path)
        endpoint_health = route == ("GET", "/health")
        credential_read = method == "GET" and re.fullmatch(r"/credentials/by_name/dw-provider-[1-9][0-9]*-(managed|c[1-9][0-9]*)", path)
        credential_update = method == "PATCH" and re.fullmatch(r"/credentials/dw-provider-[1-9][0-9]*-(managed|c[1-9][0-9]*)", path)
        credential_delete = method == "DELETE" and re.fullmatch(r"/credentials/dw-provider-[1-9][0-9]*-c[1-9][0-9]*", path)
        model_update = method == "PATCH" and re.fullmatch(r"/model/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/update", path)
        response = method == "POST" and path in RESPONSES_PATHS
        if not (response or endpoint_health or route in READS or route in WRITES or credential_read or credential_update or credential_delete or model_update):
            await _reply(send, 404, {"error": "NATIVE_INGRESS_NOT_ALLOWED"})
            return
        if endpoint_health:
            if not self._control.authenticate(scope.get("headers", ())):
                await _reply(send, 401, {"error": "NATIVE_MANAGEMENT_UNAUTHORIZED"})
                return
            try:
                query = scope.get("query_string", b"").decode("ascii")
                if not query.startswith("model_id=") or query != "model_id=" + _uuid(query[9:]):
                    raise ValueError()
            except (UnicodeError, ValueError, TypeError):
                await _reply(send, 400, {"error": "NATIVE_MODEL_HEALTH_TARGET_INVALID"})
                return
            # This worker must execute the native live branch. Never certify a background cache.
            if self._live_health is None or self._live_health() is not True:
                await _reply(send, 409, {"error": "NATIVE_MODEL_HEALTH_LIVE_UNAVAILABLE"})
                return
        # Java scopes private logs/statistics/exports and Team projections.
        # Native authentication and authorization still run after this boundary.
        if (route in PRIVATE_READS or route in (("POST", "/reload/model_cost_map"), ("POST", "/team/update"))) \
                and not self._control.authenticate(scope.get("headers", ())):
            await _reply(send, 401, {"error": "NATIVE_MANAGEMENT_UNAUTHORIZED"})
            return
        if route == ("POST", "/model/new") or model_update:
            if not self._control.authenticate(scope.get("headers", ())):
                await _reply(send, 401, {"error": "NATIVE_MANAGEMENT_UNAUTHORIZED"})
                return
            try:
                body = bytearray()
                async with asyncio.timeout(2):
                    for _ in range(64):
                        message = await receive()
                        if message["type"] != "http.request":
                            raise ValueError()
                        body.extend(message.get("body", b""))
                        if len(body) > 1_048_576:
                            raise ValueError()
                        if not message.get("more_body", False):
                            break
                    else:
                        raise ValueError()
                data = json.loads(body.decode("utf-8", errors="strict"), object_pairs_hook=_strict_object, parse_constant=_invalid_constant)
                if type(data) is not dict:
                    raise ValueError()
                dates = any(isinstance(part, dict) and isinstance(part.get("off_peak_pricing"), dict)
                            and "off_peak_dates" in part["off_peak_pricing"]
                            for part in (data.get("model_info"), data.get("litellm_params")))
                # The receiving worker is authoritative even if a prior Java capability read reached another worker.
                if dates and (self._pricing_extensions is None or self._pricing_extensions() != {"offPeakDatesV1": OFF_PEAK_DATES_SOURCE_SHA256}):
                    await _reply(send, 422, {"error": "NATIVE_PRICE_RUNTIME_UNSUPPORTED"})
                    return
                raw_body = bytes(body)
                replayed = False
                original_receive = receive
                async def replay():
                    nonlocal replayed
                    if replayed:
                        return await original_receive()
                    replayed = True
                    return {"type": "http.request", "body": raw_body, "more_body": False}
                receive = replay
            except (ValueError, TypeError, KeyError, DenialUnavailable, TimeoutError):
                await _reply(send, 400, {"error": "NATIVE_MODEL_CONFIGURATION_INVALID"})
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
            if endpoint_health and message["type"] == "http.response.start":
                message = dict(message)
                message["headers"] = [(name, value) for name, value in message.get("headers", ())
                                      if name.lower() not in (b"x-daswork-native-health-mode", b"cache-control")]
                message["headers"].extend(((b"x-daswork-native-health-mode", b"LIVE_TARGETED_V1"),
                                           (b"cache-control", b"no-store")))
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body", False):
                finished = True

        complete = False
        try:
            with management_health_check(query[9:]) if endpoint_health else nullcontext():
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
            PREFIX + ":observe", PREFIX + ":quiesce", PREFIX + ":model-adoption", PREFIX + ":credential-adoption",
            PREFIX + ":cost-adoption",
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
            credential = scope["path"].endswith(":credential-adoption")
            cost = scope["path"].endswith(":cost-adoption")
            pricing = scope["path"].endswith(":observe") and type(data) is dict and data.get("includePricingExtensions") is True
            keys = ({"schemaVersion", "requestId", "expectedProcessId", "quiesceId"} if quiesce else
                    {"schemaVersion", "requestId", "expectedProcessId", "deploymentId", "contentProof"} if credential else
                    {"schemaVersion", "requestId", "expectedProcessId", "deploymentId"} if adoption or cost else
                    {"schemaVersion", "requestId", "includePricingExtensions"} if pricing else
                    {"schemaVersion", "requestId"})
            if type(data) is not dict or set(data) != keys or type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1:
                raise ValueError()
            result = self._control.snapshot(_uuid(data["requestId"]),
                _uuid(data["expectedProcessId"]) if quiesce or adoption or credential or cost else None,
                _uuid(data["quiesceId"]) if quiesce else None)
            if pricing:
                if result["state"] != "ACCEPTING":
                    raise DenialUnavailable()
                extensions = self._pricing_extensions() if self._pricing_extensions is not None else {}
                if extensions not in ({}, {"offPeakDatesV1": OFF_PEAK_DATES_SOURCE_SHA256}):
                    raise DenialUnavailable()
                result["pricingExtensions"] = dict(extensions)
            if adoption or credential or cost:
                callback = self._credential_adoption if credential else self._cost_adoption if cost else self._model_adoption
                if result["state"] != "ACCEPTING" or callback is None:
                    raise DenialUnavailable()
                deployment = _uuid(data["deploymentId"])
                model = (await callback(deployment, data["contentProof"]) if credential else await callback(deployment))
                # A concurrent quiesce may have started while Router state was
                # read. Never report adoption for a process no longer accepting.
                result = self._control.snapshot(result["requestId"], result["processId"])
                if result["state"] != "ACCEPTING":
                    raise DenialUnavailable()
                if model is not None:
                    fields = (ADOPTION_FIELDS | {"credentialProof"} if credential else
                              ADOPTION_FIELDS | {"costObservation"} if cost else ADOPTION_FIELDS)
                    if type(model) is not dict or set(model) != fields or model["deploymentId"] != deployment:
                        raise ValueError()
                    if credential:
                        proof = model["credentialProof"]
                        if type(proof) is not dict or set(proof) != {"keyId", "algorithm", "canonicalVersion", "hash"} \
                                or proof["keyId"] != data["contentProof"]["keyId"] \
                                or proof["algorithm"] != "HMAC_SHA256" or proof["canonicalVersion"] != "NATIVE_SECRET_CONTENT_V1" \
                                or re.fullmatch(r"[0-9a-f]{64}", proof["hash"]) is None:
                            raise ValueError()
                    if cost:
                        observation = model["costObservation"]
                        if type(observation) is not dict \
                                or observation["declaredCurrency"] != "CNY" or type(observation["catalog"]) is not dict \
                                or type(observation["pricing"]) is not dict or not observation["pricing"]:
                            raise ValueError()
                        off_peak = observation["pricing"].get("off_peak_pricing")
                        dates = type(off_peak) is dict and "off_peak_dates" in off_peak
                        fields = {"catalog", "pricing", "declaredCurrency"} | ({"pricingExtensions"} if dates else set())
                        if "priceRetention" in observation:
                            fields.add("priceRetention")
                            if observation["priceRetention"] != PRICE_RETENTION:
                                raise ValueError()
                        if set(observation) != fields or dates and observation["pricingExtensions"] != {"offPeakDatesV1": OFF_PEAK_DATES_SOURCE_SHA256}:
                            raise ValueError()
                        if len(json.dumps(observation, allow_nan=False).encode("utf-8")) > 131_072:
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

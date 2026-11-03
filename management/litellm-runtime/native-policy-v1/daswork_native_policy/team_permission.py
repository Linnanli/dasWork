"""Original native Team handler results in one process; never a cache/fleet proof."""
import asyncio
import hashlib
import json
import logging
import re
from datetime import datetime, timezone
from urllib.parse import urlencode
from uuid import UUID

from .control import DenialUnavailable, _strict_object, _invalid_constant

PREFIX = "/daswork/native-team-permission"
PROFILE = "DASWORK_NATIVE_TEAM_WRITE_V1"
READ_PROFILE = "DASWORK_NATIVE_TEAM_READ_V1"
AUTH_PROFILE = "DASWORK_NATIVE_TEAM_AUTH_OBJECT_V1"
AUTH_SOURCES = {
    "litellm.proxy.auth.user_api_key_auth": "8732740945bb66c5714a7e577f7d8f07a549045a2d45aeb2897bd44323763fd1",
    "litellm.proxy.auth.auth_checks": "3f9642afda18c5f141a8c1fa2fdf87ccca34daaf4ffebaa7d209731a820ef2ff",
    "litellm.proxy.common_utils.user_api_key_cache": "b40dc6b5fa8f4b9bf943f1d71e741ea39dd0746914ef84e6ace91ef24cc2e43b",
    "litellm.caching.dual_cache": "e309b4ecb25eced502a205bbb8c499f2015a1e82191e115d7319bf2fdc990188",
}
TEAM_SOURCE_SHA256 = "3c19872ef9458764893956cc2a56dd193f2f70f2cb19a3aee922c9bd3533b8be"
TEAM_FIELDS = ("team_id", "organization_id", "models", "blocked", "max_budget", "model_id", "access_group_ids", "model_aliases")


def _uuid(value):
    if type(value) is not str or str(UUID(value)) != value:
        raise ValueError()
    return value


class TeamPermissionWrites:
    prefix = PREFIX
    profile = PROFILE
    error_code = "NATIVE_TEAM_WRITE_UNKNOWN"
    actions = (":write", ":observe", ":ready", ":read", ":auth-object")
    # Never evict an identity while this process lives: a delayed duplicate must
    # not become a second native write. Capacity exhaustion rejects new writes.
    def __init__(self, app, control, capacity=4096, team_auth_object=None):
        self._app, self._control = app, control
        self._capacity = capacity
        self._records = {}
        self._team_auth_object = team_auth_object

    async def __call__(self, scope, receive, send):
        try:
            if scope.get("method") != "POST" or scope.get("query_string", b"") \
                    or scope["path"] not in tuple(self.prefix + action for action in self.actions):
                raise ValueError()
            body = bytearray()
            async with asyncio.timeout(2):
                for _ in range(1024):
                    message = await receive()
                    if message["type"] != "http.request":
                        raise ValueError()
                    body.extend(message.get("body", b""))
                    if len(body) > 2_097_152:
                        raise ValueError()
                    if not message.get("more_body", False):
                        break
                else:
                    raise ValueError()
            data = json.loads(body.decode("utf-8", errors="strict"), object_pairs_hook=_strict_object,
                              parse_constant=_invalid_constant)
            if scope["path"].endswith(":read"):
                await self._read(scope, data, send)
                return
            if scope["path"].endswith(":auth-object"):
                await self._auth_object(data, send)
                return
            if scope["path"].endswith(":ready"):
                if type(data) is not dict or set(data) != {"schemaVersion", "requestId"} \
                        or type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1:
                    raise ValueError()
                identity = self._control.snapshot(_uuid(data["requestId"]))
                if identity["state"] != "ACCEPTING" or len(self._records) >= self._capacity:
                    raise DenialUnavailable()
                await _reply(send, 200, {"schemaVersion": 1, "profile": self.profile, "requestId": data["requestId"],
                                         "processId": identity["processId"], "state": "READY",
                                         "observedAt": datetime.now(timezone.utc).isoformat()})
                return
            if type(data) is not dict or set(data) != {
                    "schemaVersion", "requestId", "expectedProcessId", "intentId", "sendToken", "scope"} \
                    or type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1:
                raise ValueError()
            request, process, intent, token = (_uuid(data[k]) for k in
                                               ("requestId", "expectedProcessId", "intentId", "sendToken"))
            target = data["scope"]
            self._validate_target(target)
            digest = hashlib.sha256(json.dumps(target, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
            identity = self._control.snapshot(request, process)
            record = self._records.get(intent)
            if record is not None and (record["sendToken"], record["scopeDigest"]) != (token, digest):
                raise ValueError()
            writing = scope["path"].endswith(":write")
            if writing:
                if record is not None or len(self._records) >= self._capacity or identity["state"] != "ACCEPTING":
                    raise DenialUnavailable()
                # No await separates checking and reserving this process-local identity.
                record = {"intentId": intent, "sendToken": token, "scopeDigest": digest, "state": "RUNNING", "nativeStatus": None}
                self._records[intent] = record
                if not self._control.enter(False):
                    record["state"] = "UNKNOWN"
                    raise DenialUnavailable()
                await self._native(scope, target, record)
            state = record["state"] if record is not None else "NOT_FOUND"
            result = {"schemaVersion": 1, "profile": self.profile, "requestId": request, "processId": process,
                      "intentId": intent, "sendToken": token, "scopeDigest": digest, "state": state,
                      "nativeStatus": record["nativeStatus"] if record is not None else None,
                      "observedAt": datetime.now(timezone.utc).isoformat()}
        except (ValueError, TypeError, KeyError, DenialUnavailable, TimeoutError, UnicodeError):
            await _reply(send, 409, {"error": self.error_code})
            return
        await _reply(send, 200, result)

    def _validate_target(self, target):
        if type(target) is not dict or set(target) != {"teamId", "organizationId", "routes"} \
                or any(type(target[k]) is not str or re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}", target[k]) is None
                       for k in ("teamId", "organizationId")):
            raise ValueError()
        routes = target["routes"]
        if type(routes) is not list or len(routes) > 10_000 \
                or any(type(r) is not str or re.fullmatch(r"dw-model-[1-9][0-9]*(-r[1-9][0-9]*-p[1-9][0-9]*)?", r) is None for r in routes) \
                or routes != sorted(set(routes)):
            raise ValueError()

    def _native_request(self, target):
        payload = {"team_id": target["teamId"], "blocked": not target["routes"]}
        if target["routes"]:
            payload["models"] = target["routes"]
        return "/team/update", payload

    def _native_state(self, status, finished, value):
        return "SUCCEEDED" if finished and type(status) is int and status == 200 and type(value) is dict else "UNKNOWN"

    def _read_identity(self, data):
        if type(data) is not dict or set(data) != {"schemaVersion", "requestId", "expectedProcessId", "teamId", "organizationId"} \
                or type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1:
            raise ValueError()
        request, process = (_uuid(data[k]) for k in ("requestId", "expectedProcessId"))
        for name in ("teamId", "organizationId"):
            if type(data[name]) is not str or re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}", data[name]) is None:
                raise ValueError()
        return request, process

    async def _auth_object(self, data, send):
        request, process = self._read_identity(data)
        if self._team_auth_object is None or self._control.snapshot(request, process)["state"] != "ACCEPTING" \
                or not self._control.enter(False):
            raise DenialUnavailable()
        complete = False
        try:
            try:
                async with asyncio.timeout(2):
                    row = await self._team_auth_object(data["teamId"])
            except Exception:
                raise DenialUnavailable() from None
            if type(row) is not dict or row.get("team_id") != data["teamId"] \
                    or row.get("organization_id") != data["organizationId"]:
                raise DenialUnavailable()
            result = {"schemaVersion": 1, "profile": AUTH_PROFILE, "requestId": request, "processId": process,
                      "teamInfo": {name: row.get(name) for name in TEAM_FIELDS}, "teamModelAliases": None,
                      "nativeSources": dict(AUTH_SOURCES), "observedAt": datetime.now(timezone.utc).isoformat()}
            if self._control.snapshot(request, process)["state"] != "ACCEPTING":
                raise DenialUnavailable()
            complete = True
        finally:
            self._control.leave(complete)
        await _reply(send, 200, result)

    async def _read(self, original, data, send):
        request, process = self._read_identity(data)
        if self._control.snapshot(request, process)["state"] != "ACCEPTING" or not self._control.enter(False):
            raise DenialUnavailable()
        complete = False
        try:
            # Read in this exact process through the original native auth/handler.
            # Never return /team/info's Key/member lists or treat DB readback as cache proof.
            scope = {**original, "method": "GET", "path": "/team/info", "raw_path": b"/team/info",
                     "query_string": urlencode({"team_id": data["teamId"]}).encode()}
            scope["headers"] = [(k, v) for k, v in original.get("headers", ())
                                if k.lower() not in (b"content-length", b"content-type", b"transfer-encoding")]
            status, finished, captured = None, False, bytearray()

            async def receive():
                return {"type": "http.request", "body": b"", "more_body": False}

            async def capture(message):
                nonlocal status, finished
                if message["type"] == "http.response.start" and status is None and not finished:
                    status = message["status"]
                elif message["type"] == "http.response.body" and status is not None and not finished:
                    captured.extend(message.get("body", b""))
                    if len(captured) > 2_097_152:
                        raise DenialUnavailable()
                    finished = not message.get("more_body", False)
                else:
                    raise DenialUnavailable()

            await self._app(scope, receive, capture)
            value = json.loads(captured.decode("utf-8", errors="strict"), object_pairs_hook=_strict_object,
                               parse_constant=_invalid_constant)
            if not finished or type(status) is not int or status != 200 or type(value) is not dict \
                    or type(value.get("team_info")) is not dict:
                raise DenialUnavailable()
            row = value["team_info"]
            if row.get("team_id") != data["teamId"] or row.get("organization_id") != data["organizationId"]:
                raise DenialUnavailable()
            result = {"schemaVersion": 1, "profile": READ_PROFILE, "requestId": request, "processId": process,
                      "teamInfo": {name: row.get(name) for name in TEAM_FIELDS},
                      "teamModelAliases": value.get("team_model_aliases"),
                      "observedAt": datetime.now(timezone.utc).isoformat()}
            if self._control.snapshot(request, process)["state"] != "ACCEPTING":
                raise DenialUnavailable()
            complete = True
        finally:
            self._control.leave(complete)
        await _reply(send, 200, result)

    async def _call_native(self, original, method, path, payload=None):
        raw = b"" if payload is None else json.dumps(payload, separators=(",", ":")).encode()
        path, _, query = path.partition("?")
        scope = {**original, "method": method, "path": path, "raw_path": path.encode(), "query_string": query.encode()}
        scope["headers"] = [(k, v) for k, v in original.get("headers", ())
                            if k.lower() not in (b"content-length", b"content-type", b"transfer-encoding")]
        if payload is not None:
            scope["headers"] += [(b"content-type", b"application/json"), (b"content-length", str(len(raw)).encode())]
        consumed = False

        async def receive():
            nonlocal consumed
            if consumed:
                return {"type": "http.disconnect"}
            consumed = True
            return {"type": "http.request", "body": raw, "more_body": False}

        status, finished, captured = None, False, bytearray()

        async def capture(message):
            nonlocal status, finished
            if message["type"] == "http.response.start" and status is None and not finished:
                status = message["status"]
            elif message["type"] == "http.response.body" and status is not None and not finished:
                captured.extend(message.get("body", b""))
                if len(captured) > 262_144:
                    raise DenialUnavailable()
                finished = not message.get("more_body", False)
            else:
                raise DenialUnavailable()

        await self._app(scope, receive, capture)
        value = json.loads(captured.decode("utf-8", errors="strict"), object_pairs_hook=_strict_object,
                           parse_constant=_invalid_constant)
        return status, finished, value

    async def _native_response(self, original, target, record):
        record["checkpoint"] = "NATIVE_UPDATE"
        path, payload = self._native_request(target)
        return await self._call_native(original, "POST", path, payload)

    async def _native(self, original, target, record):
        complete = False
        failure_code = "NATIVE_RESPONSE_UNCONFIRMED"
        try:
            # The original operation owns every native handler until completion.
            # An unknown result cannot authorize a second send.
            status, finished, value = await self._native_response(original, target, record)
            record["state"] = self._native_state(status, finished, value)
            complete = record["state"] in ("SUCCEEDED", "REJECTED")
            record["nativeStatus"] = status if type(status) is int else None
        except BaseException as failure:
            failure_code = type(failure).__name__
            raise
        finally:
            if not complete:
                record["state"] = "UNKNOWN"
                logging.getLogger(__name__).warning("Native authorization result_unknown checkpoint=%s intent=%s code=%s status=%s",
                    record.get("checkpoint", "NATIVE_UPDATE"), record["intentId"], failure_code, record["nativeStatus"])
            self._control.leave(complete)


async def _reply(send, status, value):
    body = json.dumps(value, separators=(",", ":"), allow_nan=False).encode()
    await send({"type": "http.response.start", "status": status,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
    await send({"type": "http.response.body", "body": body})

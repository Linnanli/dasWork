"""Explicit V2: Main proves an original HTTP request; Java admits it once.

No independent send-claim RPC, no fallback to V1, and no recovery read grants
another dispatch. Diagnostic credentials retain their separate V1 contract.
"""
import asyncio
from datetime import datetime, timezone

from fastapi import HTTPException

from .admission import (
    HoldAdmission, HOLD_FIELDS, _data, _diagnostic_key, _instant, _owner,
    _pattern, _require, _turn, _uuid, _version,
)
from .hooks import SOURCE_UNAVAILABLE, TERMINATED

REGISTRATION_PATH = "/enterprise/internal/ai/native-request-registrations"
REGISTRATION_PROFILE = "NATIVE_REQUEST_REGISTRATION_V2"
ADMISSION_PROFILE = "NATIVE_REQUEST_ATOMIC_ADMISSION_V2"
REGISTRATION_FIELDS = (HOLD_FIELDS - {"sendClaimedAt"}) | {"route"}
REGISTRATION_STATES = {
    "REGISTERED": {"REGISTERED", "PROVED", "CANCELLED", "EXPIRED"},
    "PROVED": {"PROVED", "CANCELLED", "EXPIRED"},
    "CANCELLED": {"CANCELLED"}, "EXPIRED": {"EXPIRED"},
}
EXECUTION_FIELDS = frozenset((
    "schemaVersion", "profile", "registrationId", "serviceId", "gatewayId",
    "ownerHash", "nativeTurnId", "requestDigest", "confirmationHash", "state",
    "version", "sendClaimedAt",
))


def _profile(value, fields, profile):
    _require(type(value) is dict and set(value) == fields)
    _require(type(value["schemaVersion"]) is int and value["schemaVersion"] == 2
        and value["profile"] == profile)


def _registration(value):
    _profile(value, REGISTRATION_FIELDS, REGISTRATION_PROFILE)
    _uuid(value["id"])
    for key in ("serviceId", "gatewayId"):
        _pattern(value[key], r"[A-Za-z0-9._-]{1,64}")
    _owner(value["owner"], value["ownerHash"])
    _pattern(value["nativeTurnId"], r"[A-Za-z0-9._:-]{1,128}")
    _pattern(value["route"], r"[A-Za-z0-9._:/-]{1,256}")
    for key in ("requestDigest", "ownerHash", "nonce"):
        _pattern(value[key], r"[0-9a-f]{64}")
    issued, expires = _instant(value["issuedAt"]), _instant(value["expiresAt"])
    _require(0 < (expires - issued).total_seconds() <= 10
        and expires <= _instant(value["owner"]["expiresAt"]))
    _require(type(value["state"]) is str and value["state"] in REGISTRATION_STATES)
    _version(value["version"])
    proof = value["confirmationHash"]
    if proof is not None:
        _pattern(proof, r"[0-9a-f]{64}")
    _require(value["state"] != "REGISTERED" or proof is None)
    _require(value["state"] != "PROVED" or proof is not None)
    return value


def _same_registration(previous, current):
    changing = {"state", "version", "confirmationHash"}
    _require({k: v for k, v in previous.items() if k not in changing}
        == {k: v for k, v in current.items() if k not in changing})
    _require(current["state"] in REGISTRATION_STATES[previous["state"]])
    _require(int(current["version"]) >= int(previous["version"]))
    _require(current == previous or int(current["version"]) > int(previous["version"]))
    if previous["confirmationHash"] is not None:
        _require(current["confirmationHash"] == previous["confirmationHash"])


def _execution(value, original):
    _profile(value, EXECUTION_FIELDS, "NATIVE_REQUEST_EXECUTION_V2")
    _require(original["state"] == "PROVED" and value["registrationId"] == original["id"])
    for key in ("serviceId", "gatewayId", "ownerHash", "nativeTurnId", "requestDigest", "confirmationHash"):
        _require(value[key] == original[key])
    _require(type(value["state"]) is str and value["state"] in {"SEND_CLAIMED", "UNKNOWN", "UPSTREAM_FINISHED"})
    _version(value["version"])
    _require(_instant(original["issuedAt"]) <= _instant(value["sendClaimedAt"]) < _instant(original["expiresAt"]))
    return value


def _snapshot(value, previous):
    _profile(value, {"schemaVersion", "profile", "registration", "execution"}, "NATIVE_REQUEST_SNAPSHOT_V2")
    current = _registration(value["registration"])
    _same_registration(previous, current)
    if value["execution"] is not None:
        _execution(value["execution"], current)
    return current, value["execution"]


def _routed_request(data, route):
    # The fixed Responses Router overwrites these in litellm_metadata after
    # choosing a deployment. kwargs.model is now a provider model, not the route.
    _require(type(data) is dict)
    metadata = data.get("litellm_metadata")
    _require(type(metadata) is dict and metadata.get("model_group") == route
        and metadata.get("deployment_model_name") == route)
    _require(type(metadata.get("deployment")) is str and bool(metadata["deployment"]))
    info = metadata.get("model_info")
    _require(type(info) is dict and type(info.get("id")) is str and bool(info["id"]))


class AtomicAdmission(HoldAdmission):
    async def _observe(self, captured, authenticated_key, data):
        if _diagnostic_key(authenticated_key):
            return await super()._observe(captured, authenticated_key, data)
        thread, turn = _turn(captured)
        _pattern(captured.body_digest, r"[0-9a-f]{64}")
        _require(type(data) is dict)
        route = data.get("model")
        _pattern(route, r"[A-Za-z0-9._:/-]{1,256}")
        original = _registration(_data(await self._control.exchange("POST", REGISTRATION_PATH, {
            "schemaVersion": 2, "profile": REGISTRATION_PROFILE,
            "authenticatedKeyFingerprint": captured.fingerprint, "logicalRequestId": captured.request_id,
            "nativeThreadId": thread, "nativeTurnId": turn, "route": route, "requestDigest": captured.body_digest,
        })))
        _require(original["owner"]["logicalRequestId"] == captured.request_id
            and original["owner"]["nativeKeyFingerprint"] == captured.fingerprint
            and original["owner"]["nativeThreadId"] == thread and original["nativeTurnId"] == turn
            and original["requestDigest"] == captured.body_digest and original["route"] == route)
        # Save the immutable original before waiting, so cancellation closes only it.
        captured.registration = original
        self._bind_deadline(captured, original)
        deadline = asyncio.get_running_loop().time() + max(0,
            (_instant(original["expiresAt"]) - datetime.now(timezone.utc)).total_seconds())
        current = original
        while True:
            self._open(captured)
            _require(asyncio.get_running_loop().time() < deadline)
            _require(current["state"] in {"REGISTERED", "PROVED"})
            if current["state"] == "PROVED":
                return  # Proof alone neither activates a task nor adopts a Key.
            await asyncio.sleep(min(0.1, max(0, deadline - asyncio.get_running_loop().time())))
            self._open(captured)
            async with asyncio.timeout_at(deadline):
                result = _data(await self._control.exchange("GET", REGISTRATION_PATH + "/" + original["id"]))
            current, execution = _snapshot(result, current)
            _require(execution is None)  # An earlier execution cannot become this call's grant.
            captured.registration = current

    async def claim(self, captured, request_data):
        # This callback name is the common policy interface, not a V2 :claim RPC.
        if captured.diagnostic_hold is not None:
            return await super().claim(captured, request_data)
        self._open(captured)
        if (captured.claim_attempted or captured.observation_task is None
                or not captured.observation_task.done() or captured.registration is None):
            raise HTTPException(status_code=400, detail=SOURCE_UNAVAILABLE)
        captured.claim_attempted = True  # Before any await; lost ACKs cannot retry admission.
        try:
            captured.observation_task.result()
            original = captured.registration
            _require(original["state"] == "PROVED" and captured.execution is None)
            _require(_instant(original["expiresAt"]) > datetime.now(timezone.utc))
            _routed_request(request_data, original["route"])
            result = _data(await self._control.exchange("POST", REGISTRATION_PATH + "/" + original["id"] + ":admit", {
                "schemaVersion": 2, "profile": ADMISSION_PROFILE,
            }))
            _profile(result, {"schemaVersion", "profile", "registrationId", "execution", "maySend"}, ADMISSION_PROFILE)
            _require(result["registrationId"] == original["id"] and result["maySend"] is True)
            execution = _execution(result["execution"], original)
            _require(execution["state"] == "SEND_CLAIMED")
            self._bind_deadline(captured, original)
            self._open(captured)
            captured.execution, captured.send_claimed = execution, True
            await self._execution_deadline(captured)
            captured.execution_watch_task = asyncio.create_task(self._watch_execution(captured))
        except asyncio.CancelledError:
            captured.admission_closed = True
            captured.execution_failure_code = SOURCE_UNAVAILABLE
            raise
        except Exception:
            captured.admission_closed = True
            captured.execution_failure_code = SOURCE_UNAVAILABLE
            raise HTTPException(status_code=400, detail=TERMINATED if captured.authentication_failed else SOURCE_UNAVAILABLE) from None

    async def _execution_deadline(self, captured):
        original = captured.registration
        _require(original is not None and captured.execution is not None)
        value = _data(await self._control.exchange("GET", REGISTRATION_PATH + "/" + original["id"] + "/execution-deadline"))
        _profile(value, {"schemaVersion", "profile", "registrationId", "ownerHash", "confirmationHash",
            "leaseSequence", "observedAt", "expiresAt", "authorityExpiresAt", "maySend"}, "NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V2")
        _require(value["registrationId"] == original["id"] and value["ownerHash"] == original["ownerHash"]
            and value["confirmationHash"] == original["confirmationHash"] and value["maySend"] is False)
        self._apply_execution_deadline(captured, original, value)

    async def close(self, captured, transport_finished):
        await super().close(captured, transport_finished)
        if captured.registration is None:
            return
        try:
            suffix = ":finish" if captured.send_claimed else ":cancel"
            payload = {"schemaVersion": 2, "profile": ADMISSION_PROFILE}
            if captured.send_claimed:
                payload["transportFinished"] = bool(transport_finished and not captured.authentication_failed
                    and not captured.deadline_elapsed() and captured.execution_failure_code is None)
            # Lost admission reply is cancelled as UNKNOWN on the original ID.
            # Cleanup success never opens another upstream opportunity.
            await self._control.exchange("POST", REGISTRATION_PATH + "/" + captured.registration["id"] + suffix, payload)
        except Exception:
            pass

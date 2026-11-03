"""Gateway-owned HTTP observation, signed-Main wait and one irreversible claim.

Turn metadata is a hint to compare with retained business scope and Main's actual
turn. It is never device/process attestation. No model body or Key is persisted.
"""
import asyncio
import base64
from datetime import datetime, timezone
import hashlib
import json
import re
from uuid import UUID

from fastapi import HTTPException

from .control import DenialUnavailable, _invalid_constant, _strict_object
from .hooks import SOURCE_UNAVAILABLE, TERMINATED

HOLD_PATH = "/enterprise/internal/ai/native-request-holds"
DIAGNOSTIC_PATH = "/enterprise/internal/ai/native-diagnostic-holds"
DIAGNOSTIC_FIELDS = frozenset((
    "schemaVersion", "profile", "id", "operationId", "serviceId", "gatewayId",
    "logicalRequestId", "authenticatedKeyFingerprint", "nativeThreadId", "nativeTurnId",
    "requestDigest", "observedAt", "expiresAt",
))
DIAGNOSTIC_CASES = frozenset((
    "connection", "chinese", "tools_request", "tools_result", "multi_turn_first",
    "multi_turn_second", "streaming",
))
CONFIRMATION_FIELDS = frozenset((
    "schemaVersion", "profile", "id", "operationId", "caseId", "holdId",
    "executionInstanceId", "signatureHash", "confirmedAt",
))
OWNER_FIELDS = (
    "enterpriseId", "credentialId", "logicalRequestId", "taskId", "generation", "taskVersion",
    "authVersion", "policyEpoch", "bindingId", "leaseId", "leaseSequence", "sessionRef",
    "executionInstanceId", "processGeneration", "nativeThreadId", "nativeKeyFingerprint",
    "proofKeyFingerprint", "publicKey", "expiresAt",
)
HOLD_FIELDS = frozenset((
    "schemaVersion", "profile", "id", "serviceId", "gatewayId", "owner", "nativeTurnId",
    "requestDigest", "ownerHash", "nonce", "issuedAt", "expiresAt", "state", "version",
    "confirmationHash", "sendClaimedAt",
))
STATES = frozenset(("HELD", "CONFIRMED", "SEND_CLAIMED", "CANCELLED", "EXPIRED", "UNKNOWN", "UPSTREAM_FINISHED", "REJECTED"))
CHANGING = frozenset(("state", "version", "confirmationHash", "sendClaimedAt"))


def _require(condition):
    if not condition:
        raise DenialUnavailable()


def _pattern(value, pattern):
    _require(type(value) is str and re.fullmatch(pattern, value) is not None)


def _uuid(value):
    _require(type(value) is str and str(UUID(value)) == value)


def _version(value):
    _pattern(value, r"[1-9][0-9]{0,18}")
    _require(int(value) <= 9223372036854775807)


def _instant(value):
    _pattern(value, r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z")
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _json(raw):
    return json.loads(raw, object_pairs_hook=_strict_object, parse_constant=_invalid_constant)


def _data(raw):
    root = _json(raw.decode("utf-8", errors="strict"))
    _require(type(root) is dict and set(root) == {"code", "msg", "data"})
    _require(type(root["code"]) is int and root["code"] == 200 and type(root["msg"]) is str)
    return root["data"]


def _owner(owner, owner_hash):
    """The signed owner has the same canonical bytes in both versioned protocols."""
    _require(type(owner) is dict and set(owner) == set(OWNER_FIELDS))
    for key in ("enterpriseId", "credentialId", "logicalRequestId", "taskId", "bindingId", "leaseId", "sessionRef", "executionInstanceId"):
        _uuid(owner[key])
    for key in ("generation", "taskVersion", "authVersion", "policyEpoch", "leaseSequence"):
        _version(owner[key])
    # An explicit null preserves unavailable independent provenance in the signed owner.
    if owner["processGeneration"] is not None:
        _version(owner["processGeneration"])
    for key in ("nativeKeyFingerprint", "proofKeyFingerprint"):
        _pattern(owner[key], r"[0-9a-f]{64}")
    _pattern(owner["publicKey"], r"[A-Za-z0-9+/]+={0,2}")
    key = base64.b64decode(owner["publicKey"], validate=True)
    _require(len(key) == 44 and key[:12] == bytes.fromhex("302a300506032b6570032100"))
    _require(base64.b64encode(key).decode() == owner["publicKey"] and hashlib.sha256(key).hexdigest() == owner["proofKeyFingerprint"])
    _pattern(owner["nativeThreadId"], r"[A-Za-z0-9._:-]{1,128}")
    canonical = json.dumps({key: owner[key] for key in OWNER_FIELDS}, separators=(",", ":"), ensure_ascii=False)
    _require(hashlib.sha256(canonical.encode()).hexdigest() == owner_hash)


def _hold(value):
    _require(type(value) is dict and set(value) == HOLD_FIELDS)
    _require(type(value["schemaVersion"]) is int and value["schemaVersion"] == 1 and value["profile"] == "NATIVE_REQUEST_HOLD_STORE_V1")
    _uuid(value["id"])
    for key in ("serviceId", "gatewayId"):
        _pattern(value[key], r"[A-Za-z0-9._-]{1,64}")
    owner = value["owner"]
    _owner(owner, value["ownerHash"])
    _pattern(value["nativeTurnId"], r"[A-Za-z0-9._:-]{1,128}")
    for key in ("requestDigest", "ownerHash", "nonce"):
        _pattern(value[key], r"[0-9a-f]{64}")
    issued, expires = _instant(value["issuedAt"]), _instant(value["expiresAt"])
    _require(0 < (expires - issued).total_seconds() <= 10 and expires <= _instant(owner["expiresAt"]))
    _require(type(value["state"]) is str and value["state"] in STATES)
    _version(value["version"])
    if value["confirmationHash"] is not None:
        _pattern(value["confirmationHash"], r"[0-9a-f]{64}")
    sent = value["state"] in ("SEND_CLAIMED", "UNKNOWN", "UPSTREAM_FINISHED")
    _require(sent == (value["sendClaimedAt"] is not None))
    if sent:
        _require(issued <= _instant(value["sendClaimedAt"]) < expires)
    if value["state"] in ("CONFIRMED", "SEND_CLAIMED", "UNKNOWN", "UPSTREAM_FINISHED"):
        _require(value["confirmationHash"] is not None)
    return value


def _same(original, current):
    _require({k: v for k, v in original.items() if k not in CHANGING} == {k: v for k, v in current.items() if k not in CHANGING})
    _require(int(current["version"]) >= int(original["version"]))
    _require(current == original or int(current["version"]) > int(original["version"]))
    if original["confirmationHash"] is not None:
        _require(current["confirmationHash"] == original["confirmationHash"])
    if original["sendClaimedAt"] is not None:
        _require(current["sendClaimedAt"] == original["sendClaimedAt"])


def _turn(captured):
    _require(captured.turn_metadata is not None)
    metadata = _json(captured.turn_metadata.decode("utf-8", errors="strict"))
    _require(type(metadata) is dict)
    thread, turn = metadata.get("thread_id"), metadata.get("turn_id")
    for value in (thread, turn):
        _pattern(value, r"[A-Za-z0-9._:-]{1,128}")
    return thread, turn


def _diagnostic_key(authenticated_key):
    """Native post-auth Key metadata selects a route; only Java's original ACK authorizes observation."""
    alias = getattr(authenticated_key, "key_alias", None)
    metadata = getattr(authenticated_key, "metadata", None)
    marked = (type(alias) is str and alias.startswith("dw-diagnostic-")) or (
        type(metadata) is dict and metadata.get("dw_key_purpose") == "MODEL_DIAGNOSTIC")
    if not marked:
        return False
    _require(getattr(authenticated_key, "via_virtual_key", None) is True and type(metadata) is dict)
    check_id = metadata.get("dw_check_id")
    _uuid(check_id)
    _require(alias == "dw-diagnostic-" + check_id)
    _require(metadata.get("dw_contract") == "LITELLM_NATIVE_V1"
        and metadata.get("dw_key_purpose") == "MODEL_DIAGNOSTIC"
        and metadata.get("dw_suite_id") == "main-client-appserver"
        and metadata.get("dw_suite_version") == "1"
        and type(metadata.get("dw_max_calls")) is int and metadata["dw_max_calls"] == 7)
    return True


def _diagnostic_observation(value, captured, thread, turn):
    _require(type(value) is dict and set(value) == DIAGNOSTIC_FIELDS)
    _require(type(value["schemaVersion"]) is int and value["schemaVersion"] == 1
        and value["profile"] == "NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1")
    for key in ("id", "operationId", "logicalRequestId"):
        _uuid(value[key])
    for key in ("serviceId", "gatewayId"):
        _pattern(value[key], r"[A-Za-z0-9._-]{1,64}")
    for key in ("nativeThreadId", "nativeTurnId"):
        _pattern(value[key], r"[A-Za-z0-9._:-]{1,128}")
    for key in ("authenticatedKeyFingerprint", "requestDigest"):
        _pattern(value[key], r"[0-9a-f]{64}")
    observed, expires = _instant(value["observedAt"]), _instant(value["expiresAt"])
    _require(0 < (expires - observed).total_seconds() <= 10 and expires > datetime.now(timezone.utc))
    _require(value["logicalRequestId"] == captured.request_id
        and value["authenticatedKeyFingerprint"] == captured.fingerprint
        and value["nativeThreadId"] == thread and value["nativeTurnId"] == turn
        and value["requestDigest"] == captured.body_digest)
    return value


def _diagnostic_confirmation(value, original):
    _require(type(value) is dict and set(value) == CONFIRMATION_FIELDS)
    _require(type(value["schemaVersion"]) is int and value["schemaVersion"] == 1
        and value["profile"] == "NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1")
    for key in ("id", "operationId", "holdId", "executionInstanceId"):
        _uuid(value[key])
    _require(type(value["caseId"]) is str and value["caseId"] in DIAGNOSTIC_CASES)
    _pattern(value["signatureHash"], r"[0-9a-f]{64}")
    confirmed = _instant(value["confirmedAt"])
    _require(value["operationId"] == original["operationId"] and value["holdId"] == original["id"]
        and _instant(original["observedAt"]) <= confirmed < _instant(original["expiresAt"]))
    return value


def _diagnostic_discovery(value, original):
    _require(type(value) is dict and set(value) == {"schemaVersion", "profile", "confirmation"}
        and type(value["schemaVersion"]) is int and value["schemaVersion"] == 1
        and value["profile"] == "NATIVE_DIAGNOSTIC_CONFIRMATION_DISCOVERY_V1")
    return None if value["confirmation"] is None else _diagnostic_confirmation(value["confirmation"], original)


def _diagnostic_claim(value, original, confirmation):
    _require(type(value) is dict and set(value) == {"schemaVersion", "profile", "original",
        "confirmation", "claimId", "ordinal", "claimedAt", "maySend"})
    _require(type(value["schemaVersion"]) is int and value["schemaVersion"] == 1
        and value["profile"] == "NATIVE_DIAGNOSTIC_SEND_CLAIM_V1" and value["maySend"] is True)
    _uuid(value["claimId"])
    _require(type(value["ordinal"]) is int and 1 <= value["ordinal"] <= 7)
    claimed = _instant(value["claimedAt"])
    _require(_instant(original["observedAt"]) <= claimed < _instant(original["expiresAt"])
        and value["original"] == original
        and _diagnostic_confirmation(value["confirmation"], original) == confirmation)
    return value


class HoldAdmission:
    def __init__(self, control):
        self._control = control

    @staticmethod
    def _open(captured):
        if captured.authentication_failed:
            raise HTTPException(status_code=400, detail=TERMINATED)
        if captured.deadline_elapsed() or captured.admission_closed:
            raise HTTPException(status_code=400, detail=SOURCE_UNAVAILABLE)

    @staticmethod
    def _bind_deadline(captured, original):
        # Only the enclosing ASGI task owns cancellation. Callback-only startup
        # cannot claim a send without that lifecycle boundary.
        _require(captured.execution_timeout is not None)
        remaining = (_instant(original["owner"]["expiresAt"]) - datetime.now(timezone.utc)).total_seconds()
        _require(remaining > 0)
        deadline = asyncio.get_running_loop().time() + remaining
        if captured.execution_deadline is None or deadline < captured.execution_deadline:
            captured.execution_deadline = deadline
            captured.execution_timeout.reschedule(deadline)

    @staticmethod
    def _bind_diagnostic_deadline(captured, original):
        _require(captured.execution_timeout is not None)
        remaining = (_instant(original["expiresAt"]) - datetime.now(timezone.utc)).total_seconds()
        _require(remaining > 0)
        deadline = asyncio.get_running_loop().time() + remaining
        if captured.execution_deadline is None or deadline < captured.execution_deadline:
            captured.execution_deadline = deadline
            captured.execution_timeout.reschedule(deadline)

    async def _execution_deadline(self, captured):
        original = captured.hold
        value = _data(await self._control.exchange("GET", HOLD_PATH + "/" + original["id"] + "/execution-deadline"))
        _require(type(value) is dict and set(value) == {"schemaVersion", "profile", "holdId", "ownerHash", "confirmationHash",
            "leaseSequence", "observedAt", "expiresAt", "authorityExpiresAt", "maySend"})
        _require(type(value["schemaVersion"]) is int and value["schemaVersion"] == 1
            and value["profile"] == "NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V1" and value["maySend"] is False)
        _require(value["holdId"] == original["id"] and value["ownerHash"] == original["ownerHash"]
            and value["confirmationHash"] == original["confirmationHash"])
        self._apply_execution_deadline(captured, original, value)

    def _apply_execution_deadline(self, captured, original, value):
        """Envelope and original identity must be validated before this timer operation."""
        _version(value["leaseSequence"])
        sequence = int(value["leaseSequence"])
        now = datetime.now(timezone.utc)
        observed, expires, ceiling = (_instant(value[key]) for key in ("observedAt", "expiresAt", "authorityExpiresAt"))
        _require(-1 <= (now - observed).total_seconds() <= 5 and observed < expires <= ceiling and expires > now)
        previous = captured.execution_lease_sequence
        _require(sequence >= (int(original["owner"]["leaseSequence"]) if previous is None else previous))
        loop = asyncio.get_running_loop()
        authority_deadline = loop.time() + (ceiling - now).total_seconds()
        if captured.execution_authority_deadline is not None:
            authority_deadline = min(authority_deadline, captured.execution_authority_deadline)
        deadline = min(loop.time() + (expires - now).total_seconds(), authority_deadline)
        # Only the first authenticated sent-request receipt, or an accepted later signed lease,
        # may replace the admission deadline. Same-sequence reads may only shorten it.
        if previous is not None and sequence == previous:
            deadline = min(deadline, captured.execution_deadline)
        self._open(captured)
        _require(deadline > loop.time() and captured.execution_timeout is not None)
        captured.execution_authority_deadline = authority_deadline
        captured.execution_lease_sequence = sequence
        captured.execution_deadline = deadline
        captured.execution_timeout.reschedule(deadline)

    async def _watch_execution(self, captured):
        try:
            while True:
                await asyncio.sleep(2)
                self._open(captured)
                await self._execution_deadline(captured)
        except asyncio.CancelledError:
            raise
        except Exception:
            # Missing/stale authority cannot extend or continue a stream. Cancel only
            # its original ASGI lifecycle; never obtain another dispatch claim.
            captured.admission_closed = True
            captured.execution_failure_code = SOURCE_UNAVAILABLE
            if captured.execution_timeout is not None:
                captured.execution_deadline = asyncio.get_running_loop().time()
                captured.execution_timeout.reschedule(captured.execution_deadline)

    async def observe(self, captured, authenticated_key, data):
        self._open(captured)
        if captured.observation_task is None:
            # The ID comes from this ASGI request, not caller metadata. No 401 replay.
            captured.observation_task = asyncio.create_task(self._observe(captured, authenticated_key, data))
        try:
            await asyncio.shield(captured.observation_task)
            self._open(captured)
        except asyncio.CancelledError:
            captured.admission_closed = True
            raise
        except Exception:
            captured.admission_closed = True
            raise HTTPException(status_code=400, detail=TERMINATED if captured.authentication_failed else SOURCE_UNAVAILABLE) from None

    async def _observe(self, captured, authenticated_key, data):
        thread, turn = _turn(captured)
        _pattern(captured.body_digest, r"[0-9a-f]{64}")
        if _diagnostic_key(authenticated_key):
            observed = _data(await self._control.exchange("POST", DIAGNOSTIC_PATH, {
                "schemaVersion": 1, "authenticatedKeyFingerprint": captured.fingerprint,
                "logicalRequestId": captured.request_id, "nativeThreadId": thread,
                "nativeTurnId": turn, "requestDigest": captured.body_digest,
            }))
            captured.diagnostic_hold = _diagnostic_observation(observed, captured, thread, turn)
            self._bind_diagnostic_deadline(captured, captured.diagnostic_hold)
            deadline = asyncio.get_running_loop().time() + max(0, (_instant(observed["expiresAt"]) - datetime.now(timezone.utc)).total_seconds())
            while True:
                self._open(captured)
                _require(asyncio.get_running_loop().time() < deadline)
                async with asyncio.timeout_at(deadline):
                    result = _data(await self._control.exchange("GET", DIAGNOSTIC_PATH + "/" + observed["id"] + "/confirmation"))
                confirmed = _diagnostic_discovery(result, observed)
                if confirmed is not None:
                    captured.diagnostic_confirmation = confirmed
                    return
                await asyncio.sleep(min(0.1, max(0, deadline - asyncio.get_running_loop().time())))
        original = _hold(_data(await self._control.exchange("POST", HOLD_PATH, {
            "schemaVersion": 1, "authenticatedKeyFingerprint": captured.fingerprint,
            "logicalRequestId": captured.request_id, "nativeThreadId": thread,
            "nativeTurnId": turn, "requestDigest": captured.body_digest,
        })))
        # Retain only this HTTP request's exact original; GET is never a grant.
        _require(original["owner"]["logicalRequestId"] == captured.request_id)
        _require(original["owner"]["nativeKeyFingerprint"] == captured.fingerprint)
        _require(original["owner"]["nativeThreadId"] == thread and original["nativeTurnId"] == turn and original["requestDigest"] == captured.body_digest)
        captured.hold = original
        self._bind_deadline(captured, original)
        deadline = asyncio.get_running_loop().time() + max(0, min(10, (_instant(original["expiresAt"]) - datetime.now(timezone.utc)).total_seconds()))
        current = original
        while True:
            self._open(captured)
            _require(asyncio.get_running_loop().time() < deadline)
            if current["state"] == "CONFIRMED":
                captured.hold = current
                return
            _require(current["state"] == "HELD")
            await asyncio.sleep(min(0.1, max(0, deadline - asyncio.get_running_loop().time())))
            self._open(captured)
            _require(asyncio.get_running_loop().time() < deadline)
            async with asyncio.timeout_at(deadline):
                current = _hold(_data(await self._control.exchange("GET", HOLD_PATH + "/" + original["id"])))
            _same(original, current)

    async def claim(self, captured, request_data):
        self._open(captured)
        diagnostic = captured.diagnostic_hold is not None
        if captured.claim_attempted or captured.observation_task is None or not captured.observation_task.done() or (
            diagnostic and captured.diagnostic_confirmation is None) or (not diagnostic and captured.hold is None):
            raise HTTPException(status_code=400, detail=SOURCE_UNAVAILABLE)
        # Set before await: concurrent Router attempts and lost replies cannot retry.
        captured.claim_attempted = True
        try:
            captured.observation_task.result()
            if diagnostic:
                original = captured.diagnostic_hold
                confirmed = captured.diagnostic_confirmation
                result = _data(await self._control.exchange("POST", DIAGNOSTIC_PATH + "/" + original["id"] + ":claim", {"schemaVersion": 1}))
                _diagnostic_claim(result, original, confirmed)
                self._open(captured)
                captured.send_claimed = True
                return
            original = captured.hold
            _require(original["state"] == "CONFIRMED")
            result = _data(await self._control.exchange("POST", HOLD_PATH + "/" + original["id"] + ":claim", {"schemaVersion": 1}))
            _require(type(result) is dict and set(result) == {"original", "maySend"} and result["maySend"] is True)
            current = _hold(result["original"])
            _same(original, current)
            _require(current["state"] == "SEND_CLAIMED")
            self._bind_deadline(captured, current)
            self._open(captured)
            captured.hold, captured.send_claimed = current, True
            await self._execution_deadline(captured)
            captured.execution_watch_task = asyncio.create_task(self._watch_execution(captured))
        except asyncio.CancelledError:
            captured.admission_closed = True
            raise
        except Exception:
            captured.admission_closed = True
            raise HTTPException(status_code=400, detail=TERMINATED if captured.authentication_failed else SOURCE_UNAVAILABLE) from None

    async def close(self, captured, transport_finished):
        captured.admission_closed = True
        watcher = captured.execution_watch_task
        if watcher is not None:
            watcher.cancel()
            await asyncio.gather(watcher, return_exceptions=True)
        task = captured.observation_task
        if task is not None and not task.done():
            task.cancel()
        if task is not None:
            await asyncio.gather(task, return_exceptions=True)
        if captured.diagnostic_hold is not None:
            # The diagnostic call claim is immutable; no cleanup response can reopen it.
            return
        if captured.hold is None:
            return
        try:
            # A claim with a lost reply is cancelled as UNKNOWN, never resent.
            suffix = ":finish" if captured.send_claimed else ":cancel"
            payload = {"schemaVersion": 1}
            if captured.send_claimed:
                payload["transportFinished"] = bool(transport_finished and not captured.authentication_failed and not captured.deadline_elapsed())
            await self._control.exchange("POST", HOLD_PATH + "/" + captured.hold["id"] + suffix, payload)
        except Exception:
            # Cleanup uncertainty cannot reopen dispatch or manufacture completion.
            pass

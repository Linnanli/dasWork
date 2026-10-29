"""Real owned admission code; control replies and turn/Key scope are explicit fixtures."""
import asyncio
import base64
import copy
from datetime import datetime, timedelta, timezone
import hashlib
import json
from types import SimpleNamespace
import unittest
from uuid import uuid4

from fastapi import HTTPException
from daswork_native_policy.admission import HoldAdmission, HOLD_PATH, DIAGNOSTIC_PATH, OWNER_FIELDS, _hold, _data
from daswork_native_policy.context import CaptureMiddleware, current_request
from daswork_native_policy.control import DenialUnavailable
from daswork_native_policy.hooks import NativePolicy, SOURCE_UNAVAILABLE, TERMINATED
from test_policy import KEY, FINGERPRINT, DenialFixture

BODY = b'{"model":"fixture","input":"explicit local fixture"}'
HEADERS = [(b"authorization", ("Bearer " + KEY).encode()), (b"x-codex-turn-metadata", b'{"thread_id":"thread-fixture","turn_id":"turn-fixture"}')]


def envelope(data):
    return json.dumps({"code": 200, "msg": "explicit fixture", "data": data}, separators=(",", ":")).encode()


def owner_hash(owner):
    return hashlib.sha256(json.dumps({key: owner[key] for key in OWNER_FIELDS}, separators=(",", ":")).encode()).hexdigest()


def hold_fixture(payload):
    now = datetime.now(timezone.utc)
    instant = lambda value: value.isoformat(timespec="microseconds").replace("+00:00", "Z")
    key = bytes.fromhex("302a300506032b6570032100") + bytes(32)
    owner = {
        "enterpriseId": str(uuid4()), "credentialId": str(uuid4()), "logicalRequestId": payload["logicalRequestId"],
        "taskId": str(uuid4()), "generation": "1", "taskVersion": "2", "authVersion": "1", "policyEpoch": "1",
        "bindingId": str(uuid4()), "leaseId": str(uuid4()), "leaseSequence": "1", "sessionRef": str(uuid4()),
        "executionInstanceId": str(uuid4()), "processGeneration": "1", "nativeThreadId": payload["nativeThreadId"],
        "nativeKeyFingerprint": payload["authenticatedKeyFingerprint"], "proofKeyFingerprint": hashlib.sha256(key).hexdigest(),
        "publicKey": base64.b64encode(key).decode(), "expiresAt": instant(now + timedelta(seconds=60)),
    }
    return {"schemaVersion": 1, "profile": "NATIVE_REQUEST_HOLD_STORE_V1", "id": str(uuid4()), "serviceId": "fixture-service",
        "gatewayId": "fixture-gateway", "owner": owner, "nativeTurnId": payload["nativeTurnId"], "requestDigest": payload["requestDigest"],
        "ownerHash": owner_hash(owner), "nonce": "a" * 64, "issuedAt": instant(now), "expiresAt": instant(now + timedelta(seconds=8)),
        "state": "HELD", "version": "1", "confirmationHash": None, "sendClaimedAt": None}


def diagnostic_fixture(payload):
    now = datetime.now(timezone.utc)
    instant = lambda value: value.isoformat(timespec="microseconds").replace("+00:00", "Z")
    return {"schemaVersion": 1, "profile": "NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1",
        "id": str(uuid4()), "operationId": str(uuid4()), "serviceId": "fixture-service",
        "gatewayId": "fixture-gateway", "logicalRequestId": payload["logicalRequestId"],
        "authenticatedKeyFingerprint": payload["authenticatedKeyFingerprint"],
        "nativeThreadId": payload["nativeThreadId"], "nativeTurnId": payload["nativeTurnId"],
        "requestDigest": payload["requestDigest"], "observedAt": instant(now),
        "expiresAt": instant(now + timedelta(seconds=8))}


def diagnostic_key(check_id=None):
    check_id = check_id or str(uuid4())
    return SimpleNamespace(api_key=FINGERPRINT, via_virtual_key=True,
        key_alias="dw-diagnostic-" + check_id,
        metadata={"dw_contract": "LITELLM_NATIVE_V1", "dw_key_purpose": "MODEL_DIAGNOSTIC",
            "dw_check_id": check_id, "dw_suite_id": "main-client-appserver",
            "dw_suite_version": "1", "dw_max_calls": 7})


def diagnostic_confirmation(original):
    return {"schemaVersion": 1, "profile": "NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1",
        "id": str(uuid4()), "operationId": original["operationId"], "caseId": "chinese",
        "holdId": original["id"], "executionInstanceId": str(uuid4()),
        "signatureHash": "a" * 64,
        "confirmedAt": datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")}


class DiagnosticControlFixture:
    def __init__(self):
        self.calls = []
        self.mutate = lambda value: None
        self.ready = False
        self.original = None
        self.confirmed = None
        self.claim_mutation = lambda value: None

    async def exchange(self, method, path, payload=None):
        self.calls.append((method, path, copy.deepcopy(payload)))
        if method == "POST" and path == DIAGNOSTIC_PATH:
            observed = diagnostic_fixture(payload)
            self.mutate(observed)
            self.original = observed
            self.confirmed = diagnostic_confirmation(observed)
            return envelope(observed)
        if not self.ready:
            raise DenialUnavailable()
        if method == "GET" and path == DIAGNOSTIC_PATH + "/" + self.original["id"] + "/confirmation":
            return envelope({"schemaVersion": 1,
                "profile": "NATIVE_DIAGNOSTIC_CONFIRMATION_DISCOVERY_V1",
                "confirmation": self.confirmed})
        if method == "POST" and path == DIAGNOSTIC_PATH + "/" + self.original["id"] + ":claim":
            value = {"schemaVersion": 1, "profile": "NATIVE_DIAGNOSTIC_SEND_CLAIM_V1",
                "original": copy.deepcopy(self.original), "confirmation": copy.deepcopy(self.confirmed),
                "claimId": str(uuid4()), "ordinal": 1,
                "claimedAt": datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z"),
                "maySend": True}
            self.claim_mutation(value)
            return envelope(value)
        raise DenialUnavailable()


class ControlFixture:
    def __init__(self):
        self.calls = []
        self.original = None
        self.wait = None
        self.fail_claim = False
        self.grant = True
        self.mutate_observation = lambda value: None
        self.mutate_poll = lambda value: None
        self.mutate_claim = lambda value: None
        self.mutate_execution = lambda value: None

    async def exchange(self, method, path, payload=None):
        self.calls.append((method, path, copy.deepcopy(payload)))
        if method == "POST" and path == HOLD_PATH:
            self.original = hold_fixture(payload)
            self.mutate_observation(self.original)
            return envelope(self.original)
        if method == "GET" and path.endswith("/execution-deadline"):
            value = {"schemaVersion": 1, "profile": "NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V1",
                "holdId": self.original["id"], "ownerHash": self.original["ownerHash"], "confirmationHash": "b" * 64,
                "leaseSequence": self.original["owner"]["leaseSequence"],
                "observedAt": datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z"),
                "expiresAt": self.original["owner"]["expiresAt"], "authorityExpiresAt": self.original["owner"]["expiresAt"], "maySend": False}
            self.mutate_execution(value)
            return envelope(value)
        if method == "GET":
            if self.wait is not None:
                await self.wait.wait()
            value = copy.deepcopy(self.original)
            value.update(state="CONFIRMED", version="2", confirmationHash="b" * 64)
            self.mutate_poll(value)
            return envelope(value)
        if path.endswith(":claim"):
            if self.fail_claim:
                raise DenialUnavailable()
            value = copy.deepcopy(self.original)
            value.update(state="SEND_CLAIMED", version="3", confirmationHash="b" * 64,
                sendClaimedAt=datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z"))
            result = {"original": value, "maySend": self.grant}
            self.mutate_claim(result)
            return envelope(result)
        return envelope(self.original)


async def request(action, headers=HEADERS, chunks=(BODY,), observed_scopes=None):
    messages = [{"type": "http.request", "body": block, "more_body": i < len(chunks) - 1} for i, block in enumerate(chunks)]
    async def receive():
        return messages.pop(0)
    async def send(message):
        pass
    async def native(scope, receive, send):
        if observed_scopes is not None:
            observed_scopes.append(scope)
        while (await receive()).get("more_body", False):
            pass
        async with asyncio.timeout(None) as timeout:
            current_request().execution_timeout = timeout
            await action(current_request())
    await CaptureMiddleware(native)({"type": "http", "method": "POST", "path": "/v1/responses", "headers": headers}, receive, send)


class AdmissionTests(unittest.IsolatedAsyncioTestCase):
    def setup_policy(self, control=None):
        control = control or ControlFixture()
        admission = HoldAdmission(control)
        return control, admission, NativePolicy(DenialFixture(), admission)

    async def test_diagnostic_observation_without_main_confirmation_denies_send(self):
        control, admission, policy = self.setup_policy(DiagnosticControlFixture())
        async def run(captured):
            with self.assertRaises(HTTPException) as denied:
                await policy.async_pre_call_hook(diagnostic_key(), None,
                    {"dw_key_purpose": "BUSINESS", "logicalRequestId": "forged"}, "aresponses")
            self.assertEqual(SOURCE_UNAVAILABLE, denied.exception.detail)
            self.assertIsNone(captured.hold)
            self.assertIsNotNone(captured.diagnostic_hold)
            self.assertEqual(captured.request_id, captured.diagnostic_hold["logicalRequestId"])
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertFalse(captured.send_claimed)
            await admission.close(captured, False)
        await request(run)
        self.assertEqual([("POST", DIAGNOSTIC_PATH),
            ("GET", DIAGNOSTIC_PATH + "/" + control.original["id"] + "/confirmation")],
            [(method, path) for method, path, _ in control.calls])
        self.assertEqual(FINGERPRINT, control.calls[0][2]["authenticatedKeyFingerprint"])
        self.assertNotIn(KEY, json.dumps(control.calls))

    async def test_diagnostic_main_confirmation_consumes_one_original_claim(self):
        control = DiagnosticControlFixture()
        control.ready = True
        _, admission, policy = self.setup_policy(control)
        async def run(captured):
            await policy.async_pre_call_hook(diagnostic_key(), None, {}, "aresponses")
            self.assertIsNotNone(captured.diagnostic_confirmation)
            self.assertFalse(captured.send_claimed)
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertTrue(captured.send_claimed)
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            await admission.close(captured, True)
        await request(run)
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))
        self.assertNotIn(KEY, json.dumps(control.calls))

    async def test_diagnostic_claim_scope_mismatch_consumes_attempt_without_send(self):
        control = DiagnosticControlFixture()
        control.ready = True
        control.claim_mutation = lambda value: value["original"].__setitem__("nativeTurnId", "forged")
        _, admission, policy = self.setup_policy(control)
        async def run(captured):
            await policy.async_pre_call_hook(diagnostic_key(), None, {}, "aresponses")
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertFalse(captured.send_claimed)
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            await admission.close(captured, False)
        await request(run)
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))

    async def test_malformed_diagnostic_key_metadata_fails_before_control_request(self):
        for mutation in (lambda key: setattr(key, "via_virtual_key", False),
            lambda key: key.metadata.__setitem__("dw_suite_version", "2"),
            lambda key: key.metadata.__setitem__("dw_max_calls", True),
            lambda key: setattr(key, "key_alias", "dw-diagnostic-" + str(uuid4()))):
            control, admission, policy = self.setup_policy(DiagnosticControlFixture())
            key = diagnostic_key()
            mutation(key)
            async def run(captured):
                with self.assertRaises(HTTPException):
                    await policy.async_pre_call_hook(key, None, {}, "aresponses")
                self.assertIsNone(captured.diagnostic_hold)
                self.assertFalse(captured.send_claimed)
                await admission.close(captured, False)
            await request(run)
            self.assertEqual([], control.calls)

    async def test_diagnostic_observation_scope_mismatch_fails_closed(self):
        for mutation in (lambda value: value.__setitem__("logicalRequestId", str(uuid4())),
            lambda value: value.__setitem__("requestDigest", "0" * 64),
            lambda value: value.__setitem__("expiresAt", value["observedAt"])):
            control = DiagnosticControlFixture()
            control.mutate = mutation
            _, admission, policy = self.setup_policy(control)
            async def run(captured):
                with self.assertRaises(HTTPException):
                    await policy.async_pre_call_hook(diagnostic_key(), None, {}, "aresponses")
                self.assertIsNone(captured.diagnostic_hold)
                self.assertFalse(captured.send_claimed)
                await admission.close(captured, False)
            await request(run)
            self.assertEqual([("POST", DIAGNOSTIC_PATH)], [(method, path) for method, path, _ in control.calls])

    async def test_business_owner_preserves_explicit_null_process_generation_through_claim(self):
        control, admission, _ = self.setup_policy()
        def business(value):
            value["owner"]["processGeneration"] = None
            value["ownerHash"] = owner_hash(value["owner"])
        control.mutate_observation = business
        async def run(captured):
            await admission.observe(captured, None, {})
            self.assertIsNone(captured.hold["owner"]["processGeneration"])
            await admission.claim(captured, {})
            self.assertTrue(captured.send_claimed)
            await admission.close(captured, True)
        await request(run)

    async def test_process_generation_is_explicit_null_or_valid_original_version(self):
        original = hold_fixture({"logicalRequestId": str(uuid4()), "nativeThreadId": "thread", "nativeTurnId": "turn",
            "authenticatedKeyFingerprint": FINGERPRINT, "requestDigest": "a" * 64})
        for version in ("0", "01", True, 1, "", "9223372036854775808"):
            value = copy.deepcopy(original)
            value["owner"]["processGeneration"] = version
            value["ownerHash"] = owner_hash(value["owner"])
            with self.assertRaises(DenialUnavailable):
                _hold(value)
        missing = copy.deepcopy(original)
        del missing["owner"]["processGeneration"]
        with self.assertRaises(DenialUnavailable):
            _hold(missing)

    async def test_actual_body_digest_and_gateway_id_ignore_caller_metadata(self):
        control, admission, policy = self.setup_policy()
        async def run(captured):
            self.assertEqual(hashlib.sha256(BODY).hexdigest(), captured.body_digest)
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None,
                {"logicalRequestId": "forged", "taskId": "forged", "runtimeQualified": True, "requestDigest": "f" * 64}, "aresponses")
            payload = control.calls[0][2]
            self.assertEqual(captured.request_id, payload["logicalRequestId"])
            self.assertEqual(hashlib.sha256(BODY).hexdigest(), payload["requestDigest"])
            self.assertEqual({"schemaVersion", "authenticatedKeyFingerprint", "logicalRequestId", "nativeThreadId", "nativeTurnId", "requestDigest"}, set(payload))
            self.assertNotIn(KEY, json.dumps(control.calls))
            self.assertNotIn(FINGERPRINT, repr(captured))
            await admission.close(captured, False)
        native_scopes = []
        await request(run, chunks=(BODY[:9], BODY[9:]), observed_scopes=native_scopes)
        policy_call_ids = [value for name, value in native_scopes[0]["headers"]
            if name.lower() == b"x-litellm-call-id"]
        self.assertEqual([control.calls[0][2]["logicalRequestId"].encode("ascii")], policy_call_ids)

    async def test_waits_for_confirmation_before_claim_and_cannot_reclaim(self):
        control, admission, policy = self.setup_policy()
        control.wait = asyncio.Event()
        async def run(captured):
            observing = asyncio.create_task(policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {}, "aresponses"))
            while len(control.calls) < 2:
                await asyncio.sleep(0.01)
            self.assertFalse(observing.done())
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertFalse(any(path.endswith(":claim") for _, path, _ in control.calls))
            control.wait.set()
            await observing
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertTrue(captured.send_claimed)
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            await admission.close(captured, True)
        await request(run)
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))
        self.assertEqual({"schemaVersion": 1, "transportFinished": True}, control.calls[-1][2])

    async def test_concurrent_observations_share_post_and_claim_only_one_grant(self):
        control, admission, policy = self.setup_policy()
        async def run(captured):
            await asyncio.gather(*(admission.observe(captured, None, {}) for _ in range(3)))
            results = await asyncio.gather(*(admission.claim(captured, {}) for _ in range(3)), return_exceptions=True)
            self.assertEqual(1, sum(value is None for value in results))
            self.assertEqual(2, sum(isinstance(value, HTTPException) for value in results))
            await admission.close(captured, True)
        await request(run)
        self.assertEqual(1, sum(path == HOLD_PATH for _, path, _ in control.calls))
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))

    async def test_lost_claim_reply_is_never_retried_and_cleanup_uses_original(self):
        control, admission, _ = self.setup_policy()
        control.fail_claim = True
        async def run(captured):
            await admission.observe(captured, None, {})
            for _ in range(2):
                with self.assertRaises(HTTPException):
                    await admission.claim(captured, {})
            await admission.close(captured, False)
        await request(run)
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))
        self.assertEqual(HOLD_PATH + "/" + control.original["id"] + ":cancel", control.calls[-1][1])

    async def test_false_or_non_boolean_claim_never_grants(self):
        for grant in (False, 1, "true", None):
            control, admission, _ = self.setup_policy()
            control.grant = grant
            async def run(captured):
                await admission.observe(captured, None, {})
                with self.assertRaises(HTTPException):
                    await admission.claim(captured, {})
                self.assertFalse(captured.send_claimed)
                await admission.close(captured, False)
            await request(run)

    async def test_missing_duplicate_or_invalid_turn_hints_cannot_be_filled_by_body(self):
        for headers in (HEADERS[:1], HEADERS + HEADERS[1:], HEADERS[:1] + [(HEADERS[1][0], b'{"thread_id":"one","thread_id":"two","turn_id":"x"}')], HEADERS[:1] + [(HEADERS[1][0], b'{"thread_id":"one","turn_id":false}')]):
            control, admission, policy = self.setup_policy()
            async def run(captured):
                with self.assertRaises(HTTPException):
                    await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None,
                        {"nativeThreadId": "one", "nativeTurnId": "two", "runtimeQualified": True}, "aresponses")
                await admission.close(captured, False)
            await request(run, headers=headers)
            self.assertEqual([], control.calls)

    async def test_native_auth_identity_mismatch_prevents_observation(self):
        control, admission, policy = self.setup_policy()
        async def run(captured):
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_hook(SimpleNamespace(api_key="0" * 64), None, {}, "aresponses")
        await request(run)
        self.assertEqual([], control.calls)

    async def test_wrong_original_id_key_thread_turn_or_digest_is_rejected(self):
        for field in ("logicalRequestId", "nativeKeyFingerprint", "nativeThreadId", "nativeTurnId", "requestDigest"):
            control, admission, _ = self.setup_policy()
            def mutate(value):
                target = value["owner"] if field in value["owner"] else value
                target[field] = str(uuid4()) if field == "logicalRequestId" else "e" * 64 if "Fingerprint" in field or field == "requestDigest" else "other"
                value["ownerHash"] = owner_hash(value["owner"])
            control.mutate_observation = mutate
            async def run(captured):
                with self.assertRaises(HTTPException):
                    await admission.observe(captured, None, {})
                self.assertFalse(captured.send_claimed)
                await admission.close(captured, False)
            await request(run)

    async def test_poll_cannot_change_scope_signature_deadline_or_original(self):
        for field in ("id", "requestDigest", "expiresAt", "ownerHash", "nonce", "nativeTurnId"):
            control, admission, _ = self.setup_policy()
            control.mutate_poll = lambda value: value.__setitem__(field, str(uuid4()) if field == "id" else "2027-01-01T00:00:00Z" if field == "expiresAt" else "c" * 64 if field != "nativeTurnId" else "other-turn")
            async def run(captured):
                with self.assertRaises(HTTPException):
                    await admission.observe(captured, None, {})
                await admission.close(captured, False)
            await request(run)

    async def test_cancelled_confirmation_wait_cancels_original_without_claim(self):
        control, admission, _ = self.setup_policy()
        control.wait = asyncio.Event()
        async def run(captured):
            task = asyncio.create_task(admission.observe(captured, None, {}))
            while len(control.calls) < 2:
                await asyncio.sleep(0.01)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            await admission.close(captured, False)
            self.assertTrue(captured.observation_task.done())
            with self.assertRaises(HTTPException):
                await admission.claim(captured, {})
        await request(run)
        self.assertTrue(control.calls[-1][1].endswith(":cancel"))
        self.assertFalse(any(path.endswith(":claim") for _, path, _ in control.calls))

    async def test_authentication_failure_during_wait_prevents_send(self):
        control, admission, policy = self.setup_policy()
        control.wait = asyncio.Event()
        async def run(captured):
            task = asyncio.create_task(admission.observe(captured, None, {}))
            while len(control.calls) < 2:
                await asyncio.sleep(0.01)
            await policy._fail(captured)
            control.wait.set()
            with self.assertRaises(HTTPException) as failure:
                await task
            self.assertEqual(TERMINATED, failure.exception.detail)
            await admission.close(captured, False)
        await request(run)
        self.assertFalse(any(path.endswith(":claim") for _, path, _ in control.calls))

    async def test_denied_expired_cancelled_or_previously_sent_state_cannot_send(self):
        for state in ("REJECTED", "EXPIRED", "CANCELLED", "UNKNOWN", "SEND_CLAIMED", "UPSTREAM_FINISHED"):
            control, admission, _ = self.setup_policy()
            control.mutate_poll = lambda value: value.__setitem__("state", state)
            async def run(captured):
                with self.assertRaises(HTTPException):
                    await admission.observe(captured, None, {})
                await admission.close(captured, False)
            await request(run)

    async def test_cleanup_failure_never_reopens_original(self):
        control, admission, _ = self.setup_policy()
        async def run(captured):
            await admission.observe(captured, None, {})
            await admission.claim(captured, {})
            async def fail(*args):
                raise DenialUnavailable()
            control.exchange = fail
            await admission.close(captured, False)
            with self.assertRaises(HTTPException):
                await admission.claim(captured, {})
        await request(run)

    async def test_separate_http_requests_get_separate_gateway_ids(self):
        ids = []
        async def run(captured):
            ids.append(captured.request_id)
        await asyncio.gather(request(run), request(run))
        self.assertNotEqual(ids[0], ids[1])

    async def test_confirmation_deadline_cannot_be_extended_by_polling(self):
        control, admission, _ = self.setup_policy()
        def short_deadline(value):
            now = datetime.now(timezone.utc)
            value["issuedAt"] = (now - timedelta(seconds=7)).isoformat().replace("+00:00", "Z")
            value["expiresAt"] = (now + timedelta(seconds=0.04)).isoformat().replace("+00:00", "Z")
        control.mutate_observation = short_deadline
        async def run(captured):
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {})
            await admission.close(captured, False)
        await request(run)
        self.assertFalse(any(method == "GET" or path.endswith(":claim") for method, path, _ in control.calls))

    async def test_authentication_failure_before_claim_receipt_prevents_grant(self):
        control, admission, _ = self.setup_policy()
        async def run(captured):
            await admission.observe(captured, None, {})
            control.mutate_claim = lambda value: setattr(captured, "authentication_failed", True)
            with self.assertRaises(HTTPException) as failure:
                await admission.claim(captured, {})
            self.assertEqual(TERMINATED, failure.exception.detail)
            self.assertFalse(captured.send_claimed)
            await admission.close(captured, False)
        await request(run)
        self.assertTrue(control.calls[-1][1].endswith(":cancel"))


class HoldReceiptTests(unittest.TestCase):
    def test_strict_original_schema_and_key_fingerprint(self):
        original = hold_fixture({"logicalRequestId": str(uuid4()), "nativeThreadId": "thread-fixture", "nativeTurnId": "turn-fixture", "authenticatedKeyFingerprint": FINGERPRINT, "requestDigest": hashlib.sha256(BODY).hexdigest()})
        self.assertEqual(original, _hold(copy.deepcopy(original)))
        for change in ({"version": 1}, {"version": "01"}, {"schemaVersion": True}, {"extra": 1}, {"ownerHash": "0" * 64}, {"expiresAt": "tomorrow"}, {"confirmationHash": "bad"}):
            with self.assertRaises((DenialUnavailable, ValueError)):
                _hold({**original, **change})
        forged = copy.deepcopy(original)
        forged["owner"]["proofKeyFingerprint"] = "0" * 64
        forged["ownerHash"] = owner_hash(forged["owner"])
        with self.assertRaises(DenialUnavailable):
            _hold(forged)

    def test_duplicate_envelope_keys_or_non_finite_values_are_rejected(self):
        for body in (b'{"code":200,"code":200,"msg":"ok","data":{}}', b'{"code":200,"msg":"ok","data":NaN}', b'{"code":200,"msg":"ok","data":{},"url":"https://other"}'):
            with self.assertRaises(DenialUnavailable):
                _data(body)


class ExecutionDeadlineAdmissionTests(unittest.IsolatedAsyncioTestCase):
    async def test_callback_without_owned_asgi_timeout_cannot_reach_claim(self):
        control = ControlFixture()
        admission = HoldAdmission(control)
        async def run(captured):
            captured.execution_timeout = None
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {})
            with self.assertRaises(HTTPException):
                await admission.claim(captured, {})
            await admission.close(captured, False)
        await request(run)
        self.assertFalse(any(path.endswith(":claim") for _, path, _ in control.calls))
        self.assertTrue(control.calls[-1][1].endswith(":cancel"))

    async def test_rebinding_original_deadline_never_extends_its_monotonic_timer(self):
        control = ControlFixture()
        admission = HoldAdmission(control)
        async def run(captured):
            await admission.observe(captured, None, {})
            original_deadline = captured.execution_deadline
            original_when = captured.execution_timeout.when()
            await admission.claim(captured, {})
            self.assertLessEqual(captured.execution_deadline, original_deadline + 0.001)
            self.assertLessEqual(captured.execution_timeout.when(), original_when + 0.001)
            await admission.close(captured, True)
        await request(run)


class SentExecutionRenewalTests(unittest.IsolatedAsyncioTestCase):
    async def test_accepted_sequence_advances_only_existing_request_and_preserves_authority_ceiling(self):
        control = ControlFixture()
        admission = HoldAdmission(control)
        ceiling = datetime.now(timezone.utc) + timedelta(seconds=1.4)
        instant = lambda t: t.isoformat(timespec="microseconds").replace("+00:00", "Z")
        def initial(value):
            value["owner"]["expiresAt"] = instant(datetime.now(timezone.utc) + timedelta(seconds=0.45))
            value["ownerHash"] = owner_hash(value["owner"])
            value["expiresAt"] = value["owner"]["expiresAt"]
        control.mutate_observation = initial
        def execution(value):
            value["authorityExpiresAt"] = instant(ceiling)
        control.mutate_execution = execution
        async def run(captured):
            await admission.observe(captured, None, {})
            await admission.claim(captured, {})
            original = copy.deepcopy(captured.hold)
            first = captured.execution_deadline
            authority = captured.execution_authority_deadline
            def renewed(value):
                value.update(leaseSequence="2", expiresAt=instant(ceiling + timedelta(seconds=30)), authorityExpiresAt=instant(ceiling + timedelta(seconds=60)))
            control.mutate_execution = renewed
            await admission._execution_deadline(captured)
            self.assertGreater(captured.execution_deadline, first)
            self.assertLessEqual(captured.execution_deadline, authority)
            self.assertLessEqual(captured.execution_authority_deadline, authority)
            self.assertEqual(original, captured.hold)
            await asyncio.sleep(0.55)  # Original native Key deadline actually passes.
            self.assertFalse(captured.deadline_elapsed())
            self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))
            await admission.close(captured, True)
            self.assertTrue(captured.execution_watch_task.done())
        await request(run)

    async def test_same_sequence_replay_cannot_extend_and_older_sequence_is_rejected(self):
        control, admission = ControlFixture(), None
        admission = HoldAdmission(control)
        async def run(captured):
            await admission.observe(captured, None, {})
            await admission.claim(captured, {})
            before = captured.execution_deadline
            def later(value):
                value["expiresAt"] = value["authorityExpiresAt"] = (datetime.now(timezone.utc) + timedelta(seconds=600)).isoformat().replace("+00:00", "Z")
            control.mutate_execution = later
            await admission._execution_deadline(captured)
            self.assertLessEqual(captured.execution_deadline, before)
            captured.execution_lease_sequence = 2
            with self.assertRaises(DenialUnavailable):
                await admission._execution_deadline(captured)
            await admission.close(captured, False)
        await request(run)

    async def test_wrong_scope_stale_or_send_grant_never_extends(self):
        for key, value in (("holdId", str(uuid4())), ("ownerHash", "f"*64), ("confirmationHash", "f"*64),
            ("maySend", True), ("observedAt", "2020-01-01T00:00:00Z"), ("leaseSequence", "0")):
            with self.subTest(key=key):
                control = ControlFixture()
                admission = HoldAdmission(control)
                async def run(captured):
                    await admission.observe(captured, None, {})
                    await admission.claim(captured, {})
                    before = captured.execution_deadline
                    control.mutate_execution = lambda receipt: receipt.update({key: value})
                    with self.assertRaises(DenialUnavailable):
                        await admission._execution_deadline(captured)
                    self.assertEqual(before, captured.execution_deadline)
                    await admission.close(captured, False)
                await request(run)

    async def test_lost_authority_cancels_original_lifecycle_and_never_reclaims(self):
        control = ControlFixture()
        admission = HoldAdmission(control)
        captured_values = []
        async def run(captured):
            captured_values.append(captured)
            await admission.observe(captured, None, {})
            await admission.claim(captured, {})
            control.mutate_execution = lambda receipt: receipt.update(maySend=True)
            await asyncio.sleep(4)
        with self.assertRaises(TimeoutError):
            await request(run)
        captured = captured_values[0]
        self.assertEqual(SOURCE_UNAVAILABLE, captured.execution_failure_code)
        await admission.close(captured, False)
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))
        self.assertFalse(control.calls[-1][2]["transportFinished"])
        self.assertTrue(captured.execution_watch_task.done())

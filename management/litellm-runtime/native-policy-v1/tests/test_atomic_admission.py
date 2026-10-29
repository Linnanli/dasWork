"""V2 gateway behavior with explicit Java/Main fixtures; no supplier calls."""
import asyncio
import copy
from datetime import datetime, timedelta, timezone
import hashlib
from types import SimpleNamespace
import unittest

from fastapi import HTTPException
from daswork_native_policy.atomic_admission import (
    AtomicAdmission, ADMISSION_PROFILE, REGISTRATION_PATH, REGISTRATION_PROFILE,
    _registration, _snapshot,
)
from daswork_native_policy.control import DenialUnavailable
from daswork_native_policy.hooks import NativePolicy
from test_admission import (
    BODY, DiagnosticControlFixture, diagnostic_key, envelope, hold_fixture,
    owner_hash, request,
)
from test_policy import DenialFixture, FINGERPRINT, KEY


def instant(value=None):
    return (value or datetime.now(timezone.utc)).isoformat(timespec="microseconds").replace("+00:00", "Z")


def routed(route="fixture"):
    return {"model": "provider-model", "litellm_metadata": {"model_group": route,
        "deployment_model_name": route, "deployment": "openai/provider-model", "model_info": {"id": "local-deployment"}}}


def registration_fixture(payload):
    value = hold_fixture(payload)
    value.pop("sendClaimedAt")
    value.update(schemaVersion=2, profile=REGISTRATION_PROFILE, route=payload["route"], state="REGISTERED")
    return value


class AtomicControlFixture:
    def __init__(self):
        self.calls = []
        self.registration = None
        self.execution = None
        self.ready = True
        self.wait = None
        self.lost_admit = False
        self.may_send = True
        self.mutate_registration = lambda value: None
        self.mutate_snapshot = lambda value: None
        self.mutate_admit = lambda value: None
        self.mutate_deadline = lambda value: None

    async def exchange(self, method, path, payload=None):
        self.calls.append((method, path, copy.deepcopy(payload)))
        if method == "POST" and path == REGISTRATION_PATH:
            self.registration = registration_fixture(payload)
            self.mutate_registration(self.registration)
            return envelope(self.registration)
        if method == "GET" and path.endswith("/execution-deadline"):
            value = {"schemaVersion": 2, "profile": "NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V2",
                "registrationId": self.registration["id"], "ownerHash": self.registration["ownerHash"],
                "confirmationHash": self.registration["confirmationHash"], "leaseSequence": "1",
                "observedAt": instant(), "expiresAt": self.registration["owner"]["expiresAt"],
                "authorityExpiresAt": self.registration["owner"]["expiresAt"], "maySend": False}
            self.mutate_deadline(value)
            return envelope(value)
        if method == "GET":
            if self.wait is not None:
                await self.wait.wait()
            if self.ready:
                self.registration.update(state="PROVED", version="2", confirmationHash="b" * 64)
            value = {"schemaVersion": 2, "profile": "NATIVE_REQUEST_SNAPSHOT_V2",
                "registration": copy.deepcopy(self.registration), "execution": copy.deepcopy(self.execution)}
            self.mutate_snapshot(value)
            return envelope(value)
        if path.endswith(":admit"):
            self.execution = {"schemaVersion": 2, "profile": "NATIVE_REQUEST_EXECUTION_V2",
                "registrationId": self.registration["id"], **{key: self.registration[key] for key in (
                    "serviceId", "gatewayId", "ownerHash", "nativeTurnId", "requestDigest", "confirmationHash")},
                "state": "SEND_CLAIMED", "version": "3", "sendClaimedAt": instant()}
            if self.lost_admit:
                raise DenialUnavailable()
            value = self.result(self.may_send)
            self.mutate_admit(value)
            return envelope(value)
        if path.endswith(":cancel"):
            if self.execution is not None:
                self.execution.update(state="UNKNOWN", version="4")
            else:
                self.registration.update(state="CANCELLED", version="3")
        elif path.endswith(":finish"):
            self.execution.update(state="UPSTREAM_FINISHED" if payload["transportFinished"] else "UNKNOWN", version="4")
        else:
            raise AssertionError((method, path))
        return envelope(self.result(False))

    def result(self, may_send):
        return {"schemaVersion": 2, "profile": ADMISSION_PROFILE, "registrationId": self.registration["id"],
            "execution": copy.deepcopy(self.execution), "maySend": may_send}


class AtomicAdmissionTests(unittest.IsolatedAsyncioTestCase):
    def setup_policy(self, control=None):
        control = control or AtomicControlFixture()
        admission = AtomicAdmission(control)
        return control, admission, NativePolicy(DenialFixture(), admission)

    async def test_proof_has_no_execution_then_one_final_admit_and_original_finish(self):
        control, admission, policy = self.setup_policy()
        async def run(captured):
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None,
                {"model": "fixture", "logicalRequestId": "forged", "requestDigest": "f" * 64}, "aresponses")
            self.assertEqual("PROVED", captured.registration["state"])
            self.assertIsNone(captured.hold)
            self.assertIsNone(captured.execution)
            self.assertFalse(captured.send_claimed)
            await policy.async_pre_call_deployment_hook(routed(), "aresponses")
            self.assertEqual("SEND_CLAIMED", captured.execution["state"])
            self.assertTrue(captured.send_claimed)
            await admission.close(captured, True)
            self.assertTrue(captured.execution_watch_task.done())
        await request(run, chunks=(BODY[:9], BODY[9:]))
        base = REGISTRATION_PATH + "/" + control.registration["id"]
        self.assertEqual([("POST", REGISTRATION_PATH), ("GET", base), ("POST", base + ":admit"),
            ("GET", base + "/execution-deadline"), ("POST", base + ":finish")], [(m, p) for m, p, _ in control.calls])
        self.assertEqual(hashlib.sha256(BODY).hexdigest(), control.calls[0][2]["requestDigest"])
        self.assertEqual(FINGERPRINT, control.calls[0][2]["authenticatedKeyFingerprint"])
        self.assertNotIn(KEY, str(control.calls))
        self.assertEqual({"schemaVersion": 2, "profile": ADMISSION_PROFILE}, control.calls[2][2])
        self.assertEqual({"schemaVersion": 2, "profile": ADMISSION_PROFILE, "transportFinished": True}, control.calls[-1][2])

    async def test_duplicate_callbacks_share_registration_and_compete_for_one_admit(self):
        control, admission, _ = self.setup_policy()
        async def run(captured):
            await asyncio.gather(*(admission.observe(captured, None, {"model": "fixture"}) for _ in range(3)))
            results = await asyncio.gather(*(admission.claim(captured, routed()) for _ in range(3)), return_exceptions=True)
            self.assertEqual(1, sum(value is None for value in results))
            self.assertEqual(2, sum(isinstance(value, HTTPException) for value in results))
            await admission.close(captured, True)
        await request(run)
        self.assertEqual(1, sum(path == REGISTRATION_PATH for _, path, _ in control.calls))
        self.assertEqual(1, sum(path.endswith(":admit") for _, path, _ in control.calls))

    async def test_lost_admit_reply_is_not_retried_or_recovered_as_a_send(self):
        control, admission, _ = self.setup_policy()
        control.lost_admit = True
        async def run(captured):
            await admission.observe(captured, None, {"model": "fixture"})
            for _ in range(2):
                with self.assertRaises(HTTPException):
                    await admission.claim(captured, routed())
            self.assertFalse(captured.send_claimed)
            await admission.close(captured, False)
        await request(run)
        self.assertEqual(1, sum(path.endswith(":admit") for _, path, _ in control.calls))
        self.assertTrue(control.calls[-1][1].endswith(":cancel"))
        self.assertEqual("UNKNOWN", control.execution["state"])

    async def test_missing_owned_asgi_timeout_prevents_v2_admission(self):
        control, admission, _ = self.setup_policy()
        async def run(captured):
            captured.execution_timeout = None
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {"model": "fixture"})
            with self.assertRaises(HTTPException):
                await admission.claim(captured, routed())
            await admission.close(captured, False)
        await request(run)
        self.assertFalse(any(path.endswith(":admit") for _, path, _ in control.calls))

    async def test_authentication_failure_while_admission_reply_is_in_flight_prevents_send(self):
        control, admission, _ = self.setup_policy()
        entered, release = asyncio.Event(), asyncio.Event()
        exchange = control.exchange
        async def gated(method, path, payload=None):
            if path.endswith(":admit"):
                entered.set()
                await release.wait()
            return await exchange(method, path, payload)
        control.exchange = gated
        async def run(captured):
            await admission.observe(captured, None, {"model": "fixture"})
            sending = asyncio.create_task(admission.claim(captured, routed()))
            await entered.wait()
            captured.authentication_failed = True
            release.set()
            with self.assertRaises(HTTPException):
                await sending
            self.assertFalse(captured.send_claimed)
            await admission.close(captured, False)
        await request(run)
        self.assertEqual("UNKNOWN", control.execution["state"])
        self.assertEqual(1, sum(path.endswith(":admit") for _, path, _ in control.calls))

    async def test_false_non_boolean_or_historical_admission_never_sends(self):
        for grant in (False, 1, "true", None):
            with self.subTest(grant=grant):
                control, admission, _ = self.setup_policy()
                control.may_send = grant
                async def run(captured):
                    await admission.observe(captured, None, {"model": "fixture"})
                    with self.assertRaises(HTTPException):
                        await admission.claim(captured, routed())
                    self.assertFalse(captured.send_claimed)
                    await admission.close(captured, False)
                await request(run)

    async def test_missing_or_changed_native_route_cannot_admit_even_with_forged_metadata(self):
        values = ({}, {"model": "fixture", "metadata": routed()["litellm_metadata"]}, routed("other"),
            {**routed(), "litellm_metadata": {**routed()["litellm_metadata"], "deployment_model_name": "fallback"}},
            {**routed(), "litellm_metadata": {**routed()["litellm_metadata"], "model_info": {}}})
        for data in values:
            control, admission, _ = self.setup_policy()
            async def run(captured):
                await admission.observe(captured, None, {"model": "fixture"})
                with self.assertRaises(HTTPException):
                    await admission.claim(captured, data)
                await admission.close(captured, False)
            await request(run)
            self.assertFalse(any(path.endswith(":admit") for _, path, _ in control.calls))

    async def test_pending_cancel_stops_original_without_admission(self):
        control, admission, _ = self.setup_policy()
        control.wait = asyncio.Event()
        async def run(captured):
            observing = asyncio.create_task(admission.observe(captured, None, {"model": "fixture"}))
            while len(control.calls) < 2:
                await asyncio.sleep(0.01)
            observing.cancel()
            await asyncio.gather(observing, return_exceptions=True)
            await admission.close(captured, False)
            self.assertTrue(captured.observation_task.done())
        await request(run)
        self.assertEqual("CANCELLED", control.registration["state"])
        self.assertFalse(any(path.endswith(":admit") for _, path, _ in control.calls))

    async def test_pending_registration_expires_without_extending_original_wait(self):
        control, admission, _ = self.setup_policy()
        control.ready = False
        control.mutate_registration = lambda value: value.update(expiresAt=instant(datetime.now(timezone.utc) + timedelta(seconds=0.22)))
        async def run(captured):
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {"model": "fixture"})
            await admission.close(captured, False)
        await asyncio.wait_for(request(run), 2)
        self.assertFalse(any(path.endswith(":admit") for _, path, _ in control.calls))

    async def test_snapshot_version_cannot_regress_relative_to_latest_observation(self):
        control, admission, _ = self.setup_policy()
        control.ready = False
        versions = iter(("3", "2"))
        control.mutate_snapshot = lambda value: value["registration"].update(version=next(versions))
        async def run(captured):
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {"model": "fixture"})
            await admission.close(captured, False)
        await request(run)

    async def test_execution_in_waiting_snapshot_is_history_and_never_a_grant(self):
        control, admission, _ = self.setup_policy()
        def history(value):
            value["execution"] = {"schemaVersion": 2, "profile": "NATIVE_REQUEST_EXECUTION_V2",
                "registrationId": control.registration["id"], **{key: control.registration[key] for key in (
                    "serviceId", "gatewayId", "ownerHash", "nativeTurnId", "requestDigest", "confirmationHash")},
                "state": "SEND_CLAIMED", "version": "3", "sendClaimedAt": instant()}
        control.mutate_snapshot = history
        async def run(captured):
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {"model": "fixture"})
            self.assertFalse(captured.send_claimed)
            await admission.close(captured, False)
        await request(run)
        self.assertFalse(any(path.endswith(":admit") for _, path, _ in control.calls))

    async def test_mismatched_registration_is_rejected_before_any_admit(self):
        for mutation in (lambda v: v.update(route="other"), lambda v: v.update(requestDigest="f" * 64),
            lambda v: v.update(nativeTurnId="other"), lambda v: v.update(profile="NATIVE_REQUEST_HOLD_STORE_V1"),
            lambda v: v.update(schemaVersion=True), lambda v: v.update(state="CONFIRMED"),
            lambda v: v.update(sendClaimedAt=None), lambda v: v.update(confirmationHash="b" * 64)):
            control, admission, _ = self.setup_policy()
            control.mutate_registration = mutation
            async def run(captured):
                with self.assertRaises(HTTPException):
                    await admission.observe(captured, None, {"model": "fixture"})
                await admission.close(captured, False)
            await request(run)
            self.assertEqual(1, len(control.calls))

    async def test_mismatched_execution_and_unknown_cannot_grant_a_send(self):
        for key, value in (("registrationId", "wrong"), ("ownerHash", "f" * 64), ("confirmationHash", "f" * 64),
            ("nativeTurnId", "other"), ("state", "UNKNOWN"), ("state", "UPSTREAM_FINISHED"),
            ("version", True), ("sendClaimedAt", "2000-01-01T00:00:00Z"), ("schemaVersion", 1)):
            control, admission, _ = self.setup_policy()
            control.mutate_admit = lambda result: result["execution"].update({key: value})
            async def run(captured):
                await admission.observe(captured, None, {"model": "fixture"})
                with self.assertRaises(HTTPException):
                    await admission.claim(captured, routed())
                self.assertFalse(captured.send_claimed)
                await admission.close(captured, False)
            await request(run)

    async def test_bad_deadline_closes_committed_admission_as_unknown(self):
        for key, value in (("registrationId", "other"), ("confirmationHash", "f" * 64),
            ("maySend", True), ("leaseSequence", "0"), ("schemaVersion", 1),
            ("observedAt", "2000-01-01T00:00:00Z")):
            control, admission, _ = self.setup_policy()
            control.mutate_deadline = lambda result: result.update({key: value})
            async def run(captured):
                await admission.observe(captured, None, {"model": "fixture"})
                with self.assertRaises(HTTPException):
                    await admission.claim(captured, routed())
                self.assertTrue(captured.admission_closed)
                await admission.close(captured, True)
            await request(run)
            self.assertFalse(control.calls[-1][2]["transportFinished"])
            self.assertEqual("UNKNOWN", control.execution["state"])

    async def test_same_lease_cannot_extend_but_new_signed_sequence_can_within_ceiling(self):
        control, admission, _ = self.setup_policy()
        initial = datetime.now(timezone.utc) + timedelta(seconds=4)
        control.mutate_deadline = lambda value: value.update(expiresAt=instant(initial))
        async def run(captured):
            await admission.observe(captured, None, {"model": "fixture"})
            await admission.claim(captured, routed())
            deadline = captured.execution_deadline
            control.mutate_deadline = lambda value: value.update(expiresAt=instant(initial + timedelta(seconds=5)))
            await admission._execution_deadline(captured)
            self.assertLessEqual(captured.execution_deadline, deadline)
            control.mutate_deadline = lambda value: value.update(leaseSequence="2", expiresAt=instant(initial + timedelta(seconds=5)))
            await admission._execution_deadline(captured)
            self.assertGreater(captured.execution_deadline, deadline)
            control.mutate_deadline = lambda value: value.update(leaseSequence="1")
            with self.assertRaises(DenialUnavailable):
                await admission._execution_deadline(captured)
            await admission.close(captured, True)
        await request(run)

    async def test_diagnostic_contract_is_unchanged_with_v2_business_profile(self):
        control = DiagnosticControlFixture()
        control.ready = True
        _, admission, policy = self.setup_policy(control)
        async def run(captured):
            await policy.async_pre_call_hook(diagnostic_key(), None, {}, "aresponses")
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertTrue(captured.send_claimed)
            self.assertIsNone(captured.registration)
            await admission.close(captured, True)
        await request(run)
        self.assertEqual(3, len(control.calls))
        self.assertTrue(all("native-diagnostic-holds" in path for _, path, _ in control.calls))


class AtomicReceiptTests(unittest.TestCase):
    def test_owner_canonical_hash_and_profile_are_not_bypassed_by_v2(self):
        value = registration_fixture({"route": "fixture", "authenticatedKeyFingerprint": FINGERPRINT,
            "logicalRequestId": "00000000-0000-0000-0000-000000000001", "nativeThreadId": "thread-fixture",
            "nativeTurnId": "turn-fixture", "requestDigest": "a" * 64})
        self.assertIs(value, _registration(value))
        value["owner"]["processGeneration"] = None
        with self.assertRaises(DenialUnavailable):
            _registration(value)
        value["ownerHash"] = owner_hash(value["owner"])
        self.assertIs(value, _registration(value))

    def test_proved_snapshot_cannot_be_reset_even_with_a_newer_version(self):
        value = registration_fixture({"route": "fixture", "authenticatedKeyFingerprint": FINGERPRINT,
            "logicalRequestId": "00000000-0000-0000-0000-000000000001", "nativeThreadId": "thread-fixture",
            "nativeTurnId": "turn-fixture", "requestDigest": "a" * 64})
        previous = {**value, "state": "PROVED", "version": "2", "confirmationHash": "b" * 64}
        with self.assertRaises(DenialUnavailable):
            _snapshot({"schemaVersion": 2, "profile": "NATIVE_REQUEST_SNAPSHOT_V2",
                "registration": {**value, "version": "3"}, "execution": None}, previous)

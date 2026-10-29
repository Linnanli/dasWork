"""Physical mTLS plus installed Router; business/Main and upstream are local fixtures."""
import asyncio
import copy
from datetime import datetime, timezone
import hashlib
from http.server import BaseHTTPRequestHandler
import json
import ssl
import time
from types import SimpleNamespace
import unittest
from uuid import uuid4

import litellm
from fastapi import HTTPException
from daswork_native_policy.admission import HoldAdmission, HOLD_PATH, DIAGNOSTIC_PATH
from daswork_native_policy.control import DenialClient, DenialConfiguration, DenialUnavailable, FAILURE_PATH
from daswork_native_policy.hooks import NativePolicy, SOURCE_UNAVAILABLE, TERMINATED
from test_admission import request, hold_fixture, diagnostic_fixture, diagnostic_key, diagnostic_confirmation, envelope
import test_policy
from test_policy import FINGERPRINT, KEY


class AdmissionMtlsTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        test_policy.MtlsTests.setUpClass()
        fixture = test_policy.MtlsTests
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def handle(self):
                try:
                    super().handle()
                except (BrokenPipeError, ConnectionResetError, ssl.SSLEOFError):
                    pass
            def do_POST(self):
                self.control("POST")
            def do_GET(self):
                self.control("GET")
            def control(self, method):
                payload = json.loads(self.rfile.read(int(self.headers["Content-Length"]))) if method == "POST" else None
                cls.requests.append((method, self.path, payload, self.connection.getpeercert(binary_form=True)))
                status, body = cls.respond(method, self.path, payload)
                if cls.slow_headers:
                    # A complete header trickled below the inactivity timeout.
                    for byte in b"HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n\r\n":
                        self.connection.sendall(bytes((byte,)))
                        time.sleep(0.04)
                    return
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        fixture.server.RequestHandlerClass = Handler

    @classmethod
    def tearDownClass(cls):
        test_policy.MtlsTests.tearDownClass()

    async def asyncSetUp(self):
        cls = type(self)
        cls.requests = []
        cls.slow_headers = False
        self.original = None
        self.diagnostic_original = None
        self.diagnostic_confirmed = None
        self.diagnostic_ready = False
        self.poll_status = 200
        self.claim_mutation = lambda value: None
        self.poll_delay = False
        self.respond = self.response
        cls.respond = self.response

    def response(self, method, path, payload):
        if path == DIAGNOSTIC_PATH:
            self.diagnostic_original = diagnostic_fixture(payload)
            self.diagnostic_confirmed = diagnostic_confirmation(self.diagnostic_original)
            return 200, envelope(self.diagnostic_original)
        if path.startswith(DIAGNOSTIC_PATH + "/"):
            if not self.diagnostic_ready:
                return 409, envelope({})
            if method == "GET" and path == DIAGNOSTIC_PATH + "/" + self.diagnostic_original["id"] + "/confirmation":
                return 200, envelope({"schemaVersion": 1,
                    "profile": "NATIVE_DIAGNOSTIC_CONFIRMATION_DISCOVERY_V1",
                    "confirmation": self.diagnostic_confirmed})
            if method == "POST" and path == DIAGNOSTIC_PATH + "/" + self.diagnostic_original["id"] + ":claim":
                return 200, envelope({"schemaVersion": 1,
                    "profile": "NATIVE_DIAGNOSTIC_SEND_CLAIM_V1",
                    "original": self.diagnostic_original, "confirmation": self.diagnostic_confirmed,
                    "claimId": str(uuid4()), "ordinal": 1,
                    "claimedAt": datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z"),
                    "maySend": True})
            return 404, envelope({})
        if path == HOLD_PATH:
            self.original = hold_fixture(payload)
            return 200, envelope(self.original)
        if method == "GET" and path.endswith("/execution-deadline"):
            return 200, envelope({"schemaVersion": 1, "profile": "NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V1",
                "holdId": self.original["id"], "ownerHash": self.original["ownerHash"], "confirmationHash": "b" * 64,
                "leaseSequence": "1", "observedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                "expiresAt": self.original["owner"]["expiresAt"], "authorityExpiresAt": self.original["owner"]["expiresAt"], "maySend": False})
        if method == "GET":
            if self.poll_delay:
                type(self).slow_headers = True
            current = copy.deepcopy(self.original)
            current.update(state="CONFIRMED", version="2", confirmationHash="b" * 64)
            return self.poll_status, envelope(current)
        if path.endswith(":claim"):
            current = copy.deepcopy(self.original)
            current.update(state="SEND_CLAIMED", version="3", confirmationHash="b" * 64,
                sendClaimedAt=datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z"))
            self.claim_mutation(current)
            return 200, envelope({"original": current, "maySend": True})
        if path == FAILURE_PATH:
            return 200, envelope({"taskId": self.original["owner"]["taskId"], "generation": "1",
                "detectedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "errorCode": TERMINATED})
        return 200, envelope(self.original)

    def control(self, pin=None, timeout=2):
        fixture = test_policy.MtlsTests
        return DenialClient(DenialConfiguration("https://localhost:" + str(fixture.server.server_port), pin or fixture.pin,
            str(fixture.root / "ca.crt"), str(fixture.root / "client.crt"), str(fixture.root / "client.key"), timeout))

    async def test_physical_mtls_observe_get_claim_finish_sends_only_fixed_control_paths(self):
        control = self.control()
        admission = HoldAdmission(control)
        async def run(captured):
            await admission.observe(captured, None, {})
            await admission.claim(captured, {})
            await admission.close(captured, True)
        await request(run)
        original = self.original
        base = HOLD_PATH + "/" + original["id"]
        self.assertEqual([("POST", HOLD_PATH), ("GET", base), ("POST", base + ":claim"), ("GET", base + "/execution-deadline"), ("POST", base + ":finish")], [(method, path) for method, path, _, _ in self.requests])
        certificate = ssl.PEM_cert_to_DER_cert((test_policy.MtlsTests.root / "client.crt").read_text())
        self.assertTrue(all(peer == certificate for _, _, _, peer in self.requests))
        self.assertNotIn(KEY, json.dumps([payload for _, _, payload, _ in self.requests]))
        self.assertEqual(FINGERPRINT, self.requests[0][2]["authenticatedKeyFingerprint"])

    async def test_execution_deadline_accepts_only_owned_get_path_and_never_post_or_redirect_target(self):
        control = self.control()
        for method, path in (("POST", HOLD_PATH + "/" + "a"*36 + "/execution-deadline"),
            ("GET", HOLD_PATH + "/" + "a"*36 + "/execution-deadline?expiresAt=2099"),
            ("GET", "https://other.invalid/execution-deadline")):
            with self.assertRaises(DenialUnavailable):
                await control.exchange(method, path)
        self.assertEqual([], self.requests)

    async def test_diagnostic_key_without_main_confirmation_cannot_claim_or_send(self):
        control = self.control()
        admission = HoldAdmission(control)
        policy = NativePolicy(control, admission)
        async def run(captured):
            with self.assertRaises(HTTPException) as denied:
                await policy.async_pre_call_hook(diagnostic_key(), None, {}, "aresponses")
            self.assertEqual(SOURCE_UNAVAILABLE, denied.exception.detail)
            self.assertIsNotNone(captured.diagnostic_hold)
            self.assertIsNone(captured.hold)
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            await admission.close(captured, False)
        await request(run)
        self.assertEqual([("POST", DIAGNOSTIC_PATH),
            ("GET", DIAGNOSTIC_PATH + "/" + self.diagnostic_original["id"] + "/confirmation")],
            [(method, path) for method, path, _, _ in self.requests])
        certificate = ssl.PEM_cert_to_DER_cert((test_policy.MtlsTests.root / "client.crt").read_text())
        self.assertTrue(all(peer == certificate for _, _, _, peer in self.requests))
        self.assertEqual(FINGERPRINT, self.requests[0][2]["authenticatedKeyFingerprint"])
        self.assertNotIn(KEY, json.dumps([payload for _, _, payload, _ in self.requests]))

    async def test_diagnostic_main_confirmation_uses_one_pinned_mtls_claim(self):
        self.diagnostic_ready = True
        control = self.control()
        admission = HoldAdmission(control)
        policy = NativePolicy(control, admission)
        async def run(captured):
            await policy.async_pre_call_hook(diagnostic_key(), None, {}, "aresponses")
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertTrue(captured.send_claimed)
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            await admission.close(captured, True)
        await request(run)
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _, _ in self.requests))
        self.assertTrue(all(peer is not None for _, _, _, peer in self.requests))
        self.assertNotIn(KEY, json.dumps([payload for _, _, payload, _ in self.requests]))

    async def test_wrong_pin_sends_no_observation_and_cannot_claim(self):
        admission = HoldAdmission(self.control("0" * 64))
        async def run(captured):
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {})
            with self.assertRaises(HTTPException):
                await admission.claim(captured, {})
            await admission.close(captured, False)
        await request(run)
        self.assertEqual([], self.requests)

    async def test_redirect_during_confirmation_is_not_followed_or_retried(self):
        self.poll_status = 302
        admission = HoldAdmission(self.control())
        async def run(captured):
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {})
            await admission.close(captured, False)
        await request(run)
        self.assertEqual(1, sum(method == "GET" for method, _, _, _ in self.requests))
        self.assertFalse(any(path.endswith(":claim") for _, path, _, _ in self.requests))

    async def test_scope_change_in_successful_claim_receipt_cannot_grant(self):
        self.claim_mutation = lambda value: value.__setitem__("nativeTurnId", "forged-other-turn")
        admission = HoldAdmission(self.control())
        async def run(captured):
            await admission.observe(captured, None, {})
            with self.assertRaises(HTTPException):
                await admission.claim(captured, {})
            self.assertFalse(captured.send_claimed)
            await admission.close(captured, False)
        await request(run)
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _, _ in self.requests))
        self.assertTrue(self.requests[-1][1].endswith(":cancel"))

    async def test_trickled_get_headers_cannot_extend_control_deadline(self):
        self.poll_delay = True
        admission = HoldAdmission(self.control(timeout=0.12))
        async def run(captured):
            started = time.monotonic()
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {})
            self.assertLess(time.monotonic() - started, 0.9)
            type(self).slow_headers = False
            await admission.close(captured, False)
        await request(run)
        self.assertFalse(any(path.endswith(":claim") for _, path, _, _ in self.requests))

    async def test_installed_router_with_real_mtls_admission_sends_once_on_provider_401(self):
        provider_requests = []
        async def provider(reader, writer):
            try:
                header = await reader.readuntil(b"\r\n\r\n")
                length = next(int(line.split(b":", 1)[1]) for line in header.split(b"\r\n") if line.lower().startswith(b"content-length:"))
                await reader.readexactly(length)
                provider_requests.append(header.split(b"\r\n", 1)[0])
                body = json.dumps({"error": {"message": "explicit local fixture", "type": "invalid_api_key", "code": "invalid_api_key"}}).encode()
                writer.write(b"HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: " + str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n" + body)
                await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()
        server = await asyncio.start_server(provider, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        control = self.control()
        admission = HoldAdmission(control)
        policy = NativePolicy(control, admission)
        previous = litellm.callbacks
        litellm.callbacks = [policy]
        router = litellm.Router(model_list=[{"model_name": name, "litellm_params": {"model": "openai/fixture", "api_base": f"http://127.0.0.1:{port}/v1", "api_key": "sk-explicit-local-fixture"}} for name in ("fixture", "fallback")], num_retries=3, retry_after=0, fallbacks=[{"fixture": ["fallback"]}])
        try:
            async def run(captured):
                await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {}, "aresponses")
                with self.assertRaises(Exception):
                    await router.aresponses(model="fixture", input="explicit local fixture", timeout=3)
                self.assertTrue(captured.authentication_failed)
                self.assertIsNotNone(captured.denial_receipt)
                await admission.close(captured, False)
            await asyncio.wait_for(request(run), 15)
            self.assertEqual(1, len(provider_requests))
            self.assertEqual(1, sum(path.endswith(":claim") for _, path, _, _ in self.requests))
            self.assertEqual(1, sum(path == FAILURE_PATH for _, path, _, _ in self.requests))
            self.assertEqual({"schemaVersion": 1, "transportFinished": False}, self.requests[-1][2])
        finally:
            litellm.callbacks = previous
            server.close()
            await server.wait_closed()

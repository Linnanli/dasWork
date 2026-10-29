"""Actual installed LiteLLM types; explicit synthetic admission/receipt fixtures."""
import asyncio
import hashlib
import http.client
import json
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException
from litellm.exceptions import AuthenticationError
from daswork_native_policy.context import CaptureMiddleware, current_request, presented_fingerprint
from daswork_native_policy.control import DenialClient, DenialConfiguration, DenialUnavailable, FAILURE_PATH, _receipt
from daswork_native_policy.hooks import NativePolicy, SOURCE_UNAVAILABLE, TERMINATED, authentication_error

KEY = "sk-explicit-local-fixture-never-a-provider-key"
FINGERPRINT = hashlib.sha256(KEY.encode()).hexdigest()


async def captured(action, headers=None, path="/v1/responses"):
    messages = []
    async def app(scope, receive, send):
        await action()
    async def receive():
        return {"type": "http.request", "body": b'{"api_key":"forged"}', "more_body": False}
    async def send(message):
        messages.append(message)
    await CaptureMiddleware(app)({"type": "http", "method": "POST", "path": path, "headers": headers if headers is not None else [(b"authorization", ("Bearer " + KEY).encode())]}, receive, send)
    return messages


class DenialFixture:
    def __init__(self, block=None, fail=False):
        self.calls = []
        self.block = block
        self.fail = fail
    async def deny(self, fingerprint):
        self.calls.append(fingerprint)
        if self.block is not None:
            await self.block.wait()
        if self.fail:
            raise DenialUnavailable()
        return "EXPLICIT_SYNTHETIC_RECEIPT"


class AdmissionFixture:
    """Test only: never a source of production process/turn qualification."""
    def __init__(self):
        self.claims = 0
    async def observe(self, captured, authenticated_key, data):
        pass
    async def claim(self, captured, request_data):
        self.claims += 1


class PolicyTests(unittest.IsolatedAsyncioTestCase):
    async def test_actual_header_hash_and_private_repr(self):
        async def run():
            value = current_request()
            self.assertEqual(FINGERPRINT, value.fingerprint)
            self.assertNotIn(KEY, repr(value))
            self.assertNotIn(FINGERPRINT, repr(value))
        await captured(run)
        self.assertIsNone(current_request())

    async def test_native_call_id_is_wrapper_owned_and_keeps_other_headers(self):
        original_headers = [
            (b"authorization", ("Bearer " + KEY).encode()),
            (b"X-LiteLLM-Call-ID", b"caller-one"),
            (b"x-litellm-call-id", b"caller-two"),
            (b"x-codex-turn-metadata", b'{"thread_id":"thread","turn_id":"turn"}'),
        ]
        observed = []
        async def app(scope, receive, send):
            original = current_request()
            self.assertIsNotNone(original)
            observed.append(original.request_id)
            call_ids = [value for name, value in scope["headers"]
                if name.lower() == b"x-litellm-call-id"]
            self.assertEqual([original.request_id.encode("ascii")], call_ids)
            self.assertEqual(original_headers[0], scope["headers"][0])
            self.assertEqual(original_headers[-1], scope["headers"][1])
            self.assertEqual(original_headers[-1][1], original.turn_metadata)
        async def receive():
            return {"type": "http.request", "body": b"{}", "more_body": False}
        async def send(message):
            pass
        await CaptureMiddleware(app)({"type": "http", "method": "POST", "path": "/v1/responses",
            "headers": original_headers}, receive, send)
        await CaptureMiddleware(app)({"type": "http", "method": "POST", "path": "/responses",
            "headers": original_headers}, receive, send)
        self.assertEqual(2, len(set(observed)))
        self.assertEqual(original_headers[1][1], b"caller-one")

    async def test_unmanaged_paths_do_not_rewrite_native_call_id(self):
        original_headers = [(b"x-litellm-call-id", b"caller-id")]
        async def app(scope, receive, send):
            self.assertIsNone(current_request())
            self.assertIs(original_headers, scope["headers"])
        async def receive():
            return {"type": "http.request", "body": b"", "more_body": False}
        async def send(message):
            pass
        await CaptureMiddleware(app)({"type": "http", "method": "GET", "path": "/key/list",
            "headers": original_headers}, receive, send)

    async def test_callback_normalized_hash_cannot_select_original_credential(self):
        denial = DenialFixture()
        policy = NativePolicy(denial)
        async def run():
            error = await policy.async_post_call_failure_hook({"api_key": FINGERPRINT, "taskId": str(uuid4())}, HTTPException(401), SimpleNamespace(api_key=FINGERPRINT))
            self.assertEqual(TERMINATED, error.detail)
        await captured(run, [(b"authorization", ("Bearer " + FINGERPRINT).encode())])
        self.assertEqual([hashlib.sha256(FINGERPRINT.encode()).hexdigest()], denial.calls)
        self.assertNotEqual([FINGERPRINT], denial.calls)

    async def test_ambiguous_or_alternate_headers_do_not_reach_native(self):
        called = []
        async def run():
            called.append(True)
        original = (b"authorization", ("Bearer " + KEY).encode())
        for headers in [[original, original], [original, (b"api-key", b"forged")], [(b"authorization", b"Bearer bad token")], [(b"authorization", b"Basic secret")], [(b"authorization", b"Bearer \xff")]]:
            messages = await captured(run, headers)
            self.assertEqual(400, messages[0]["status"])
        self.assertEqual([], called)

    async def test_missing_key_terminates_without_invented_receipt(self):
        denial = DenialFixture()
        policy = NativePolicy(denial)
        async def run():
            result = await policy.async_post_call_failure_hook({}, HTTPException(401), None)
            self.assertEqual(TERMINATED, result.detail)
            self.assertIsNone(current_request().denial_receipt)
        await captured(run, [])
        self.assertEqual([], denial.calls)

    async def test_control_failure_still_terminates_but_never_claims_durable_denial(self):
        denial = DenialFixture(fail=True)
        policy = NativePolicy(denial)
        async def run():
            for _ in range(2):
                error = await policy.async_post_call_failure_hook({}, HTTPException(401), None)
                self.assertEqual(400, error.status_code)
                self.assertIsNone(current_request().denial_receipt)
        await captured(run)
        self.assertEqual([FINGERPRINT], denial.calls)

    async def test_concurrent_callbacks_wait_for_same_control_result(self):
        release = asyncio.Event()
        denial = DenialFixture(block=release)
        policy = NativePolicy(denial)
        async def run():
            one = asyncio.create_task(policy.async_post_call_failure_hook({}, HTTPException(401), None))
            two = asyncio.create_task(policy.async_post_call_failure_hook({}, HTTPException(401), None))
            for _ in range(5):
                await asyncio.sleep(0)
            self.assertEqual([FINGERPRINT], denial.calls)
            self.assertFalse(one.done())
            self.assertFalse(two.done())
            release.set()
            self.assertEqual([TERMINATED, TERMINATED], [e.detail for e in await asyncio.gather(one, two)])
            self.assertEqual("EXPLICIT_SYNTHETIC_RECEIPT", current_request().denial_receipt)
        await captured(run)

    async def test_deployment_failure_blocks_retry_before_another_send_claim(self):
        admission = AdmissionFixture()
        denial = DenialFixture()
        policy = NativePolicy(denial, admission)
        async def run():
            await policy.async_pre_call_deployment_hook({}, None)
            failure = AuthenticationError(message="explicit fixture", llm_provider="openai", model="fixture")
            await policy.async_post_call_failure_deployment_hook({}, failure, None)
            for _ in range(3):
                with self.assertRaises(HTTPException) as failure:
                    await policy.async_pre_call_deployment_hook({"api_key": "forged"}, None)
                self.assertEqual(TERMINATED, failure.exception.detail)
            result = await policy.async_post_call_failure_hook({}, RuntimeError("later fallback hint"), None)
            self.assertEqual(TERMINATED, result.detail)
        await captured(run)
        self.assertEqual(1, admission.claims)
        self.assertEqual([FINGERPRINT], denial.calls)

    async def test_cancelled_callback_does_not_cancel_or_duplicate_original_denial(self):
        release = asyncio.Event()
        denial = DenialFixture(block=release, fail=True)
        policy = NativePolicy(denial)
        async def run():
            original = current_request()
            callback = asyncio.create_task(policy.async_post_call_failure_hook({}, HTTPException(401), None))
            for _ in range(5):
                await asyncio.sleep(0)
            callback.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await callback
            self.assertFalse(original.denial_task.done())
            release.set()
            await original.denial_task
            self.assertIsNone(original.denial_receipt)
            result = await policy.async_post_call_failure_hook({}, HTTPException(401), None)
            self.assertEqual(TERMINATED, result.detail)
        await captured(run)
        self.assertEqual([FINGERPRINT], denial.calls)

    async def test_production_default_cannot_create_qualification_from_metadata(self):
        policy = NativePolicy(DenialFixture())
        async def run():
            with self.assertRaises(HTTPException) as failure:
                await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {"taskId": str(uuid4()), "nativeTurnId": "caller"}, "aresponses")
            self.assertEqual(SOURCE_UNAVAILABLE, failure.exception.detail)
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, None)
        await captured(run)

    async def test_authenticated_identity_must_match_actual_key(self):
        policy = NativePolicy(DenialFixture(), AdmissionFixture())
        async def run():
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_hook(SimpleNamespace(api_key="a" * 64), None, {}, "aresponses")
        await captured(run)

    async def test_management_auth_error_and_generic_permission_remain_native(self):
        policy = NativePolicy(DenialFixture())
        async def unmanaged():
            self.assertIsNone(await policy.async_post_call_failure_hook({}, HTTPException(401), None))
        await captured(unmanaged, path="/organization/new")
        async def managed():
            self.assertIsNone(await policy.async_post_call_failure_hook({}, HTTPException(403), None))
        await captured(managed)
        self.assertFalse(authentication_error(SimpleNamespace(status_code=True)))

    async def test_concurrent_http_requests_keep_original_key_isolation(self):
        fingerprints = []
        release = asyncio.Event()
        async def one():
            original = current_request()
            release.set()
            await asyncio.sleep(0)
            self.assertIs(original, current_request())
            fingerprints.append(current_request().fingerprint)
        async def two():
            await release.wait()
            fingerprints.append(current_request().fingerprint)
        await asyncio.gather(captured(one), captured(two, [(b"authorization", b"Bearer other")]))
        self.assertCountEqual([FINGERPRINT, hashlib.sha256(b"other").hexdigest()], fingerprints)


class ReceiptTests(unittest.TestCase):
    def test_strict_original_receipt(self):
        task = str(uuid4())
        body = {"code": 200, "msg": "ok", "data": {"taskId": task, "generation": "1", "detectedAt": "2026-10-16T08:00:00.123456789Z", "errorCode": TERMINATED}}
        result = _receipt(json.dumps(body).encode())
        self.assertEqual(task, result.task_id)
        for change in [{"generation": 1}, {"generation": "01"}, {"generation": "9223372036854775808"}, {"holdId": str(uuid4())}, {"errorCode": "OK"}, {"detectedAt": "yesterday"}, {"taskId": "caller"}]:
            invalid = {**body, "data": {**body["data"], **change}}
            with self.assertRaises(DenialUnavailable):
                _receipt(json.dumps(invalid).encode())
        with self.assertRaises(DenialUnavailable):
            _receipt(b'{"code":200,"code":200,"msg":"ok","data":{}}')


class MtlsTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix="native-policy-mtls-")
        cls.root = Path(cls.temporary.name)
        def openssl(*args):
            subprocess.run(["openssl", *args], cwd=cls.root, check=True, capture_output=True)
        openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.crt", "-days", "1", "-subj", "/CN=explicit-policy-fixture", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign", "-addext", "subjectKeyIdentifier=hash")
        for name, usage in [("server", "serverAuth"), ("client", "clientAuth")]:
            openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", name + ".key", "-out", name + ".csr", "-subj", "/CN=" + name)
            (cls.root / (name + ".ext")).write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nauthorityKeyIdentifier=keyid,issuer\nsubjectKeyIdentifier=hash\nsubjectAltName=DNS:localhost\nextendedKeyUsage=" + usage + "\n")
            openssl("x509", "-req", "-in", name + ".csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-out", name + ".crt", "-days", "1", "-extfile", name + ".ext")
        cls.requests = []
        cls.connection_ports = []
        cls.keep_alive = False
        cls.silent_close = False
        cls.reply_status = 200
        cls.reply_delay = 0
        cls.reply_body = json.dumps({"code": 200, "msg": "explicit fixture", "data": {"taskId": str(uuid4()), "generation": "1", "detectedAt": "2026-10-16T08:00:00Z", "errorCode": TERMINATED}}).encode()
        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"
            def handle(self):
                try:
                    super().handle()
                except (BrokenPipeError, ConnectionResetError, ssl.SSLEOFError):
                    # Expected when a pin/deadline test deliberately closes TLS.
                    pass
            def log_message(self, *args):
                pass
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                cls.requests.append((self.path, json.loads(body), self.connection.getpeercert(binary_form=True)))
                cls.connection_ports.append(self.client_address[1])
                self.send_response(cls.reply_status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(cls.reply_body)))
                if not cls.keep_alive:
                    self.send_header("Connection", "close")
                self.end_headers()
                body, delay = cls.reply_body, cls.reply_delay
                for block in (body[:1], body[1:2], body[2:]) if delay else (body,):
                    self.wfile.write(block)
                    self.wfile.flush()
                    if delay:
                        time.sleep(delay)
                if cls.silent_close:
                    self.close_connection = True
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cls.root / "server.crt", cls.root / "server.key")
        context.load_verify_locations(cls.root / "ca.crt")
        context.verify_mode = ssl.CERT_REQUIRED
        cls.server.socket = context.wrap_socket(cls.server.socket, server_side=True)
        cls.worker = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.worker.start()
        cls.pin = hashlib.sha256(ssl.PEM_cert_to_DER_cert((cls.root / "server.crt").read_text())).hexdigest()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.worker.join(timeout=5)
        cls.temporary.cleanup()

    def setUp(self):
        self.clients = []

    def tearDown(self):
        for client in self.clients:
            client.close()
        type(self).keep_alive = False
        type(self).silent_close = False
        type(self).reply_delay = 0

    def client(self, pin=None, timeout=2):
        client = DenialClient(DenialConfiguration("https://localhost:" + str(self.server.server_port), pin or self.pin, str(self.root / "ca.crt"), str(self.root / "client.crt"), str(self.root / "client.key"), timeout))
        self.clients.append(client)
        return client

    async def test_successive_controls_reuse_the_same_authenticated_tls_connection(self):
        type(self).keep_alive = True
        client = self.client()
        before = len(self.requests)
        await client.deny(FINGERPRINT)
        await client.deny(FINGERPRINT)
        self.assertEqual(before + 2, len(self.requests))
        self.assertEqual(self.connection_ports[-2], self.connection_ports[-1])
        client.close()
        await client.deny(FINGERPRINT)
        self.assertNotEqual(self.connection_ports[-2], self.connection_ports[-1])

    async def test_concurrent_controls_never_share_an_inflight_connection(self):
        type(self).keep_alive = True
        type(self).reply_delay = 0.03
        client = self.client()
        other = hashlib.sha256(b"other-control-request").hexdigest()
        before = len(self.requests)
        await asyncio.gather(client.deny(FINGERPRINT), client.deny(other))
        self.assertEqual(before + 2, len(self.requests))
        self.assertNotEqual(self.connection_ports[-2], self.connection_ports[-1])
        self.assertCountEqual([FINGERPRINT, other], [r[1]["presentedKeyFingerprint"] for r in self.requests[-2:]])

    async def test_connection_lifetime_requires_a_fresh_tls_handshake(self):
        type(self).keep_alive = True
        client = self.client()
        with patch("daswork_native_policy.control.CONNECTION_LIFETIME_SECONDS", 0.05):
            await client.deny(FINGERPRINT)
            await asyncio.sleep(0.08)
            await client.deny(FINGERPRINT)
        self.assertNotEqual(self.connection_ports[-2], self.connection_ports[-1])

    async def test_stale_reused_socket_fails_without_replaying_the_post(self):
        type(self).keep_alive = True
        type(self).silent_close = True
        client = self.client()
        before = len(self.requests)
        await client.deny(FINGERPRINT)
        await asyncio.sleep(0.08)
        with self.assertRaises(DenialUnavailable):
            await client.deny(FINGERPRINT)
        self.assertEqual(before + 1, len(self.requests))
        type(self).silent_close = False
        await client.deny(FINGERPRINT)
        self.assertEqual(before + 2, len(self.requests))

    async def test_reused_connection_keeps_the_total_deadline_and_is_discarded_after_timeout(self):
        type(self).keep_alive = True
        client = self.client(timeout=0.12)
        before = len(self.requests)
        await client.deny(FINGERPRINT)
        type(self).reply_delay = 0.08
        started = time.monotonic()
        with self.assertRaises(DenialUnavailable):
            await client.deny(FINGERPRINT)
        self.assertLess(time.monotonic() - started, 0.8)
        self.assertEqual(before + 2, len(self.requests))
        type(self).reply_delay = 0
        await client.deny(FINGERPRINT)
        self.assertNotEqual(self.connection_ports[-2], self.connection_ports[-1])

    async def test_actual_mtls_exact_schema_no_plaintext_and_original_receipt(self):
        before = len(self.requests)
        result = await self.client().deny(FINGERPRINT)
        self.assertEqual("1", result.generation)
        self.assertEqual(before + 1, len(self.requests))
        path, body, certificate = self.requests[-1]
        self.assertEqual(FAILURE_PATH, path)
        self.assertEqual({"schemaVersion": 1, "presentedKeyFingerprint": FINGERPRINT}, body)
        self.assertNotIn(KEY, json.dumps(body))
        self.assertEqual(ssl.PEM_cert_to_DER_cert((self.root / "client.crt").read_text()), certificate)

    async def test_server_pin_is_checked_before_post(self):
        before = len(self.requests)
        with self.assertRaises(DenialUnavailable):
            await self.client("0" * 64).deny(FINGERPRINT)
        self.assertEqual(before, len(self.requests))

    async def test_no_redirect_or_retry(self):
        before = len(self.requests)
        type(self).reply_status = 302
        try:
            with self.assertRaises(DenialUnavailable):
                await self.client().deny(FINGERPRINT)
        finally:
            type(self).reply_status = 200
        self.assertEqual(before + 1, len(self.requests))

    async def test_anonymous_tls_client_cannot_post_control(self):
        before = len(self.requests)
        def anonymous():
            context = ssl.create_default_context(cafile=str(self.root / "ca.crt"))
            connection = http.client.HTTPSConnection("localhost", self.server.server_port, context=context, timeout=1)
            try:
                with self.assertRaises((OSError, http.client.HTTPException)):
                    connection.request("POST", FAILURE_PATH, b"{}")
                    connection.getresponse().read()
            finally:
                connection.close()
        await asyncio.to_thread(anonymous)
        self.assertEqual(before, len(self.requests))

    async def test_trickled_body_cannot_extend_total_socket_deadline(self):
        before = len(self.requests)
        type(self).reply_delay = 0.08
        started = time.monotonic()
        try:
            with self.assertRaises(DenialUnavailable):
                await self.client(timeout=0.12).deny(FINGERPRINT)
        finally:
            type(self).reply_delay = 0
        self.assertLess(time.monotonic() - started, 0.8)
        self.assertEqual(before + 1, len(self.requests))


if __name__ == "__main__":
    unittest.main()

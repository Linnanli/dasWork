"""Installed Router and physical mTLS; Java/Main, native auth and supplier are fixtures."""
import asyncio
import json
import ssl
from types import SimpleNamespace
import unittest

import litellm
from daswork_native_policy.app import EXECUTION_EXPIRED, PolicyApplication
from daswork_native_policy.atomic_admission import AtomicAdmission, REGISTRATION_PATH
from daswork_native_policy.context import current_request
from daswork_native_policy.control import DenialUnavailable, FAILURE_PATH
from daswork_native_policy.hooks import NativePolicy, SOURCE_UNAVAILABLE
from daswork_native_policy.process import ProcessControl
from test_admission import BODY, HEADERS
import test_admission_mtls
import test_policy
from test_atomic_admission import AtomicControlFixture, instant, routed
from test_policy import DenialFixture, FINGERPRINT, KEY


class AtomicMtlsTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        test_admission_mtls.AdmissionMtlsTests.setUpClass.__func__(cls)

    @classmethod
    def tearDownClass(cls):
        test_admission_mtls.AdmissionMtlsTests.tearDownClass.__func__(cls)

    control = test_admission_mtls.AdmissionMtlsTests.control

    async def asyncSetUp(self):
        cls = type(self)
        cls.requests, cls.slow_headers = [], False
        self.state = AtomicControlFixture()
        def respond(method, path, payload):
            if path == FAILURE_PATH:
                from test_admission import envelope
                return 200, envelope({"taskId": self.state.registration["owner"]["taskId"], "generation": "1",
                    "detectedAt": instant(), "errorCode": "NATIVE_AUTHENTICATION_TERMINATED"})
            return 200, asyncio.run(self.state.exchange(method, path, payload))
        cls.respond = respond

    async def test_control_whitelist_has_no_v2_claim_prove_or_mutating_get(self):
        control = self.control()
        base = REGISTRATION_PATH + "/00000000-0000-0000-0000-000000000001"
        for method, path in (("POST", base + ":claim"), ("POST", base + ":prove"),
            ("GET", base + ":admit"), ("GET", REGISTRATION_PATH), ("POST", base),
            ("POST", base + "/execution-deadline"), ("GET", base + "?maySend=true"),
            ("GET", "https://other.invalid" + base), ("DELETE", base)):
            with self.subTest(method=method, path=path), self.assertRaises(DenialUnavailable):
                await control.exchange(method, path)
        self.assertEqual([], self.requests)

    async def test_wrong_physical_control_pin_never_posts_registration_or_admission(self):
        from fastapi import HTTPException
        from test_admission import request
        admission = AtomicAdmission(self.control(pin="0" * 64))
        async def run(captured):
            with self.assertRaises(HTTPException):
                await admission.observe(captured, None, {"model": "fixture"})
            await admission.close(captured, False)
        await request(run)
        self.assertEqual([], self.requests)

    async def run_router(self, stream=False, status=200, route="fixture", retries=0):
        provider_requests, messages, captures, provider_tasks = [], [], [], set()
        response = {"id": "resp_local", "object": "response", "created_at": 1700000000,
            "status": "completed", "model": "provider-model", "output": [{"id": "msg_local", "type": "message",
                "role": "assistant", "status": "completed", "content": [{"type": "output_text", "text": "本地测试", "annotations": []}]}],
            "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}}
        async def provider(reader, writer):
            provider_tasks.add(asyncio.current_task())
            try:
                header = await reader.readuntil(b"\r\n\r\n")
                length = next(int(line.split(b":", 1)[1]) for line in header.split(b"\r\n") if line.lower().startswith(b"content-length:"))
                payload = json.loads(await reader.readexactly(length))
                provider_requests.append(payload)
                if status != 200:
                    body = json.dumps({"error": {"message": "explicit local fixture", "type": "invalid_api_key", "code": "invalid_api_key"}}).encode()
                elif stream:
                    events = ({"type": "response.created", "sequence_number": 0, "response": {**response, "status": "in_progress", "output": []}},
                        {"type": "response.output_text.delta", "sequence_number": 1, "item_id": "msg_local", "output_index": 0,
                            "content_index": 0, "delta": "本地测试"},
                        {"type": "response.completed", "sequence_number": 2, "response": response})
                    body = b"".join(("event: " + value["type"] + "\ndata: " + json.dumps(value) + "\n\n").encode() for value in events)
                else:
                    body = json.dumps(response).encode()
                content_type = b"text/event-stream" if stream and status == 200 else b"application/json"
                writer.write(b"HTTP/1.1 " + (b"200 OK" if status == 200 else b"401 Unauthorized") + b"\r\nContent-Type: "
                    + content_type + b"\r\nContent-Length: " + str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n" + body)
                await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()
                provider_tasks.discard(asyncio.current_task())
        server = await asyncio.start_server(provider, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        control = self.control()
        admission = AtomicAdmission(control)
        policy = NativePolicy(control, admission)
        previous = litellm.callbacks
        callbacks = []
        litellm.callbacks = callbacks
        router = litellm.Router(model_list=[{"model_name": name, "litellm_params": {"model": "openai/provider-model",
            "api_base": f"http://127.0.0.1:{port}/v1", "api_key": "sk-explicit-local-fixture"}} for name in ("fixture", "fallback")],
            num_retries=retries, retry_after=0, fallbacks=[{"fixture": ["fallback"]}] if retries else [])
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
                return
            body = await receive()
            data = json.loads(body["body"])
            captures.append(current_request())
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, data, "aresponses")
            try:
                result = await router.aresponses(model=route, input=data["input"], stream=stream, timeout=3,
                    litellm_metadata={"deployment_model_name": "caller-forged", "model_info": {"id": "caller-forged"}})
                await send({"type": "http.response.start", "status": 200,
                    "headers": [(b"content-type", b"text/event-stream" if stream else b"application/json")]})
                if stream:
                    async for event in result:
                        await send({"type": "http.response.body", "body": ("data: " + event.model_dump_json() + "\n\n").encode(), "more_body": True})
                    await send({"type": "http.response.body", "body": b"", "more_body": False})
                else:
                    await send({"type": "http.response.body", "body": result.model_dump_json().encode()})
            except Exception:
                await send({"type": "http.response.start", "status": 400, "headers": []})
                await send({"type": "http.response.body", "body": b"local fixture rejected"})
        app = PolicyApplication(native, policy, lambda: litellm.callbacks, lambda: KEY, ProcessControl())
        async def receive():
            return {"type": "http.request", "body": json.dumps({"model": "fixture", "input": "explicit local fixture", "stream": stream}).encode()}
        async def send(message):
            messages.append(message)
        try:
            await app({"type": "lifespan"}, receive, send)
            messages.clear()
            await asyncio.wait_for(app({"type": "http", "method": "POST", "path": "/v1/responses", "headers": HEADERS}, receive, send), 15)
            return provider_requests, messages, captures[0]
        finally:
            litellm.callbacks = previous
            server.close()
            await server.wait_closed()
            for task in tuple(provider_tasks):
                task.cancel()
            await asyncio.gather(*provider_tasks, return_exceptions=True)

    async def test_real_router_json_and_physical_mtls_admit_without_claim(self):
        sent, messages, captured = await self.run_router()
        self.assertEqual(200, messages[0]["status"], str(messages))
        self.assertEqual(1, len(sent))
        self.assertIn("本地测试", json.loads(messages[-1]["body"])["output"][0]["content"][0]["text"])
        self.assertTrue(captured.send_claimed)
        self.assertIsNone(captured.hold)
        self.assertEqual("UPSTREAM_FINISHED", self.state.execution["state"])
        base = REGISTRATION_PATH + "/" + self.state.registration["id"]
        self.assertEqual([("POST", REGISTRATION_PATH), ("GET", base), ("POST", base + ":admit"),
            ("GET", base + "/execution-deadline"), ("POST", base + ":finish")], [(m, p) for m, p, _, _ in self.requests])
        certificate = ssl.PEM_cert_to_DER_cert((test_policy.MtlsTests.root / "client.crt").read_text())
        self.assertTrue(all(peer == certificate for _, _, _, peer in self.requests))
        self.assertNotIn(KEY, str([payload for _, _, payload, _ in self.requests]))

    async def test_real_router_sse_finishes_one_admitted_request(self):
        sent, messages, captured = await self.run_router(stream=True)
        self.assertEqual(200, messages[0]["status"], str(messages))
        self.assertEqual(1, len(sent))
        self.assertIn(b"response.completed", b"".join(value.get("body", b"") for value in messages))
        self.assertTrue(captured.execution_watch_task.done())
        self.assertEqual("UPSTREAM_FINISHED", self.state.execution["state"])

    async def test_actual_router_route_change_is_rejected_before_admit_or_provider_send(self):
        sent, messages, captured = await self.run_router(route="fallback")
        self.assertEqual([], sent)
        self.assertEqual(400, messages[0]["status"])
        self.assertFalse(captured.send_claimed)
        self.assertFalse(any(path.endswith(":admit") for _, path, _, _ in self.requests))

    async def test_actual_router_401_cannot_retry_or_fallback_after_original_admit(self):
        sent, messages, captured = await self.run_router(status=401, retries=3)
        self.assertEqual(1, len(sent))
        self.assertEqual(400, messages[0]["status"])
        self.assertTrue(captured.authentication_failed)
        self.assertEqual("UNKNOWN", self.state.execution["state"])
        self.assertEqual(1, sum(path.endswith(":admit") for _, path, _, _ in self.requests))
        self.assertEqual(1, sum(path == FAILURE_PATH for _, path, _, _ in self.requests))


class AtomicAsgiDeadlineTests(unittest.IsolatedAsyncioTestCase):
    async def test_original_owner_expiry_during_main_wait_has_no_admission_or_send(self):
        from datetime import datetime, timedelta, timezone
        from test_admission import owner_hash
        state = AtomicControlFixture()
        state.ready = False
        def cap(value):
            expiry = instant(datetime.now(timezone.utc) + timedelta(seconds=0.25))
            value["owner"]["expiresAt"] = expiry
            value["ownerHash"] = owner_hash(value["owner"])
            value["expiresAt"] = expiry
        state.mutate_registration = cap
        policy = NativePolicy(DenialFixture(), AtomicAdmission(state))
        callbacks, messages = [], []
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
                return
            await receive()
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {"model": "fixture"}, "aresponses")
            self.fail("Expired pending request must not reach deployment")
        app = PolicyApplication(native, policy, lambda: callbacks, lambda: KEY, ProcessControl())
        async def receive():
            return {"type": "http.request", "body": BODY}
        async def send(value):
            messages.append(value)
        await app({"type": "lifespan"}, receive, send)
        messages.clear()
        await asyncio.wait_for(app({"type": "http", "method": "POST", "path": "/v1/responses", "headers": HEADERS}, receive, send), 3)
        self.assertEqual(400, messages[0]["status"])
        self.assertIn(EXECUTION_EXPIRED.encode(), messages[-1]["body"])
        self.assertFalse(any(path.endswith(":admit") for _, path, _ in state.calls))
        self.assertEqual("CANCELLED", state.registration["state"])

    async def run_deadline(self, streaming, *, authority_failure=False):
        from datetime import datetime, timedelta, timezone
        state = AtomicControlFixture()
        if not authority_failure:
            state.mutate_deadline = lambda value: value.update(expiresAt=instant(datetime.now(timezone.utc) + timedelta(seconds=0.25)))
        else:
            calls = 0
            def authority(value):
                nonlocal calls
                calls += 1
                if calls > 1:
                    raise DenialUnavailable()
            state.mutate_deadline = authority
        policy = NativePolicy(DenialFixture(), AtomicAdmission(state))
        callbacks, messages, captures = [], [], []
        cancelled = asyncio.Event()
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
                return
            await receive()
            captures.append(current_request())
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {"model": "fixture"}, "aresponses")
            await policy.async_pre_call_deployment_hook(routed(), "aresponses")
            if streaming:
                await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", b"text/event-stream")]})
                await send({"type": "http.response.body", "body": b": local fixture\n\n", "more_body": True})
            try:
                await asyncio.sleep(10)
            except asyncio.CancelledError:
                cancelled.set()
                raise
        app = PolicyApplication(native, policy, lambda: callbacks, lambda: KEY, ProcessControl())
        async def receive():
            return {"type": "http.request", "body": BODY}
        async def send(value):
            messages.append(value)
        await app({"type": "lifespan"}, receive, send)
        messages.clear()
        await asyncio.wait_for(app({"type": "http", "method": "POST", "path": "/v1/responses", "headers": HEADERS}, receive, send), 5)
        self.assertTrue(cancelled.is_set())
        self.assertTrue(captures[0].execution_watch_task.done())
        self.assertEqual("UNKNOWN", state.execution["state"])
        self.assertFalse(state.calls[-1][2]["transportFinished"])
        self.assertIn((SOURCE_UNAVAILABLE if authority_failure else EXECUTION_EXPIRED).encode(), messages[-1]["body"])
        self.assertEqual(1, sum(path.endswith(":admit") for _, path, _ in state.calls))
        return messages

    async def test_v2_json_pending_output_is_cancelled_by_original_asgi_timer(self):
        messages = await self.run_deadline(False)
        self.assertEqual(400, messages[0]["status"])

    async def test_v2_started_sse_is_closed_with_terminal_deadline_error(self):
        messages = await self.run_deadline(True)
        self.assertEqual(200, messages[0]["status"])
        self.assertIn(b"event: error", messages[-1]["body"])
        self.assertFalse(messages[-1]["more_body"])

    async def test_failed_lightweight_authority_read_cancels_original_sse_without_readmission(self):
        await self.run_deadline(True, authority_failure=True)

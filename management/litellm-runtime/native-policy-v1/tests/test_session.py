"""New session contract; actual installed Router/mTLS, synthetic Java/native identity/provider."""
import asyncio
from datetime import datetime, timezone
import json
from types import SimpleNamespace
import unittest
from uuid import uuid4

import litellm
from fastapi import HTTPException

from daswork_native_policy.app import PolicyApplication
from daswork_native_policy.context import current_request, current_management_health_check
from daswork_native_policy.control import DenialUnavailable
from daswork_native_policy.process import ProcessControl, ProcessIngress
from daswork_native_policy.session import CONTRACT, PATH, SOURCE_UNAVAILABLE, SessionAdmission, SessionPolicy
from test_policy import captured, FINGERPRINT, KEY
import test_admission_mtls


def reply(request_id):
    return json.dumps({"code": 200, "msg": "ok", "data": {"contract": CONTRACT, "requestId": request_id,
        "checkedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}}).encode()


class ControlFixture:
    def __init__(self):
        self.calls = []
        self.respond = lambda payload: reply(payload["requestId"])

    async def exchange(self, method, path, payload, maximum):
        self.calls.append((method, path, payload))
        result = self.respond(payload)
        if isinstance(result, Exception):
            raise result
        return result


class SessionPolicyTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_live_private_health_scope_accepts_native_internal_probe_not_copied_metadata_or_late_tasks(self):
        from litellm.litellm_core_utils.health_check_helpers import HealthCheckHelpers
        control = ControlFixture()
        policy = SessionPolicy(control)
        kwargs = HealthCheckHelpers.update_model_params_with_health_check_tracking_information({"model": "openai/fixture"})
        with self.assertRaises(HTTPException):
            await policy.async_pre_call_deployment_hook(kwargs, "acompletion")
        release = asyncio.Event()
        late = []
        async def after_response():
            await release.wait()
            self.assertIsNone(current_management_health_check())
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook(kwargs, "acompletion")
        async def native(scope, receive, send):
            self.assertIsNotNone(current_management_health_check())
            self.assertIs(kwargs, await policy.async_pre_call_deployment_hook(kwargs, "acompletion"))
            for invalid in ({}, {"litellm_metadata": {"user_api_key_auth": {"api_key": "litellm-internal-health"}}},
                            {**kwargs, "background": True}):
                with self.assertRaises(HTTPException):
                    await policy.async_pre_call_deployment_hook(invalid, "acompletion")
            async def employee_request():
                with self.assertRaises(HTTPException):
                    await policy.async_pre_call_deployment_hook(kwargs, "acompletion")
            await captured(employee_request)
            late.append(asyncio.create_task(after_response()))
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"{}"})
        process = ProcessControl()
        process.start(KEY)
        ingress = ProcessIngress(native, process, live_health=lambda: True)
        async def unused_receive():
            return {"type": "http.request", "body": b""}
        async def send(message):
            pass
        try:
            await ingress({"type": "http", "method": "GET", "path": "/health", "query_string": ("model_id=" + str(uuid4())).encode(),
                           "headers": [(b"authorization", ("Bearer " + KEY).encode())]}, unused_receive, send)
        finally:
            release.set()
            await asyncio.gather(*late)
        self.assertIsNone(current_management_health_check())
        with self.assertRaises(HTTPException):
            await policy.async_pre_call_deployment_hook(kwargs, "acompletion")
        self.assertEqual([], control.calls)

    async def test_only_native_authenticated_fingerprint_can_reach_the_session_check(self):
        control = ControlFixture()
        policy = SessionPolicy(control)
        async def run():
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_hook(SimpleNamespace(api_key="f" * 64), None, {}, "aresponses")
        await captured(run)
        self.assertEqual([], control.calls)

    async def test_each_send_rechecks_session_without_registration_permit_task_or_main(self):
        control = ControlFixture()
        policy = SessionPolicy(control)
        async def run():
            original = current_request()
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {"model": "fixture"}, "aresponses")
            self.assertEqual([], control.calls)
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertIsNone(original.registration)
            self.assertIsNone(original.hold)
            self.assertIsNone(original.execution_deadline)
            self.assertIsNone(original.execution_timeout)
            for method, path, payload in control.calls:
                self.assertEqual(("POST", PATH), (method, path))
                self.assertEqual({"contract": CONTRACT, "presentedKeyFingerprint": FINGERPRINT,
                    "requestId": original.request_id}, payload)
            control.respond = lambda _: DenialUnavailable()
            with self.assertRaises(HTTPException) as error:
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertEqual(SOURCE_UNAVAILABLE, error.exception.detail)
            control.respond = lambda payload: reply(payload["requestId"])
            with self.assertRaises(HTTPException):
                await policy.async_pre_call_deployment_hook({}, "aresponses")
            self.assertEqual(3, len(control.calls))
        await captured(run)

    async def test_control_reply_cannot_supply_old_or_replayed_permission(self):
        control = ControlFixture()
        check = SessionAdmission(control)
        request_id = str(uuid4())
        for raw in (reply(str(uuid4())), b'{"code":true,"msg":"ok","data":{}}',
                    b'{"code":200,"code":200,"msg":"ok","data":{}}',
                    b'{"code":200,"msg":"ok","data":{"maySend":true}}', b'null', b'\xff'):
            control.respond = lambda _, raw=raw: raw
            with self.subTest(raw=raw), self.assertRaises(DenialUnavailable):
                await check.check(FINGERPRINT, request_id)
        control.respond = lambda payload: reply(payload["requestId"])
        for fingerprint, identifier in ((None, request_id), (KEY, request_id), (FINGERPRINT, "bad")):
            with self.assertRaises(DenialUnavailable):
                await check.check(fingerprint, identifier)


class SessionRouterMtlsTests(unittest.IsolatedAsyncioTestCase):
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
        cls.respond = lambda method, path, payload: (200, reply(payload["requestId"]))

    async def run_router(self, *, status=200, stream=False, pin=None, change_after_first=False):
        provider_calls, messages, captures = [], [], []
        response = {"id": "resp_local", "object": "response", "created_at": 1700000000, "status": "completed",
            "model": "fixture", "output": [], "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}}
        async def provider(reader, writer):
            try:
                headers = await reader.readuntil(b"\r\n\r\n")
                length = next(int(line.split(b":", 1)[1]) for line in headers.split(b"\r\n") if line.lower().startswith(b"content-length:"))
                provider_calls.append(json.loads(await reader.readexactly(length)))
                body = json.dumps(response).encode()
                if status != 200:
                    body = json.dumps({"error": {"message": "local synthetic failure",
                        "type": "invalid_api_key" if status == 401 else "server_error",
                        "code": "invalid_api_key" if status == 401 else "server_error"}}).encode()
                elif stream:
                    body = b"event: response.completed\ndata: " + json.dumps({"type": "response.completed", "sequence_number": 0, "response": response}).encode() + b"\n\n"
                kind = b"text/event-stream" if stream and status == 200 else b"application/json"
                writer.write(b"HTTP/1.1 " + {200: b"200 OK", 401: b"401 Unauthorized", 500: b"500 Internal Server Error"}[status]
                    + b"\r\nContent-Type: " + kind + b"\r\nContent-Length: " + str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n" + body)
                await writer.drain()
                if change_after_first:
                    type(self).respond = lambda method, path, payload: (403, b'{"errorCode":"SESSION_EXPIRED"}')
            finally:
                writer.close()
                await writer.wait_closed()
        server = await asyncio.start_server(provider, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        control = self.control(**({"pin": pin} if pin else {}))
        policy = SessionPolicy(control)
        previous = litellm.callbacks
        callbacks = []
        litellm.callbacks = callbacks
        router = litellm.Router(model_list=[{"model_name": "fixture", "litellm_params": {
            "model": "openai/fixture", "api_base": f"http://127.0.0.1:{port}/v1", "api_key": "sk-local-fixture"}}],
            num_retries=2, retry_after=0)
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
                return
            captures.append(current_request())
            await receive()
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {"model": "fixture"}, "aresponses")
            try:
                result = await router.aresponses(model="fixture", input="local fixture", stream=stream, timeout=3)
                await send({"type": "http.response.start", "status": 200})
                if stream:
                    async for event in result:
                        await send({"type": "http.response.body", "body": event.model_dump_json().encode(), "more_body": True})
                    body = b""
                else:
                    body = result.model_dump_json().encode()
                await send({"type": "http.response.body", "body": body, "more_body": False})
            except Exception:
                await send({"type": "http.response.start", "status": 400})
                await send({"type": "http.response.body", "body": b"rejected"})
        app = PolicyApplication(native, policy, lambda: callbacks,
            lambda: "sk-explicit-local-master-fixture-with-strong-entropy-0123456789", ProcessControl())
        async def receive():
            return {"type": "http.request", "body": b"{}", "more_body": False}
        try:
            await app({"type": "lifespan"}, receive, lambda message: asyncio.sleep(0))
            await asyncio.wait_for(app({"type": "http", "method": "POST", "path": "/v1/responses",
                "headers": [(b"authorization", ("Bearer " + KEY).encode())]}, receive,
                lambda message: self.collect(messages, message)), 20)
            self.assertIsNone(captures[0].execution_timeout)
            self.assertIsNone(captures[0].execution_deadline)
            self.assertIsNone(captures[0].registration)
            return provider_calls, messages
        finally:
            litellm.callbacks = previous
            control.close()
            server.close()
            await server.wait_closed()

    @staticmethod
    async def collect(messages, message):
        messages.append(message)

    async def test_actual_router_json_and_sse_use_only_the_session_check(self):
        for stream in (False, True):
            with self.subTest(stream=stream):
                type(self).requests = []
                calls, messages = await self.run_router(stream=stream)
                self.assertEqual(1, len(calls))
                self.assertEqual(200, messages[0]["status"])
                self.assertEqual([PATH], [item[1] for item in self.requests])
                self.assertEqual({"contract", "presentedKeyFingerprint", "requestId"}, set(self.requests[0][2]))

    async def test_java_rejection_unavailability_and_wrong_pin_are_zero_upstream(self):
        for mode in ("expired", "unavailable", "wrong-pin", "malformed"):
            with self.subTest(mode=mode):
                type(self).requests = []
                type(self).respond = lambda method, path, payload: {
                    "expired": (403, b'{"errorCode":"SESSION_EXPIRED"}'),
                    "unavailable": (503, b'{"errorCode":"SERVICE_UNAVAILABLE"}'),
                    "wrong-pin": (200, reply(payload["requestId"])),
                    "malformed": (200, b'{}'),
                }[mode]
                calls, messages = await self.run_router(pin="0" * 64 if mode == "wrong-pin" else None)
                self.assertEqual([], calls)
                self.assertEqual(400, messages[0]["status"])
                self.assertEqual(0 if mode == "wrong-pin" else 1, len(self.requests))

    async def test_a_provider_retry_must_recheck_a_now_revoked_session(self):
        calls, messages = await self.run_router(status=500, change_after_first=True)
        self.assertEqual(1, len(calls))
        self.assertEqual(400, messages[0]["status"])
        self.assertEqual([PATH, PATH], [item[1] for item in self.requests])

    async def test_native_authentication_failure_stops_retry_without_legacy_denial_commands(self):
        calls, messages = await self.run_router(status=401)
        self.assertEqual(1, len(calls))
        self.assertEqual(400, messages[0]["status"])
        self.assertIn(b"NATIVE_AUTHENTICATION_TERMINATED", messages[1]["body"])
        self.assertEqual([PATH], [item[1] for item in self.requests])

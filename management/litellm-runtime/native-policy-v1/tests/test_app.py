"""Owned ASGI boundary tests; native lifecycle below is an explicit fixture."""
import asyncio
import unittest
from daswork_native_policy.app import PolicyApplication
from daswork_native_policy.context import current_request
from daswork_native_policy.hooks import NativePolicy, SOURCE_UNAVAILABLE, TERMINATED
from daswork_native_policy.process import ProcessControl
from test_policy import DenialFixture, FINGERPRINT, KEY


class ApplicationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.callbacks = [object()]
        self.denial = DenialFixture()
        self.policy = NativePolicy(self.denial)
        self.http = None
        self.messages = []
        self.validations = 0
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
            else:
                await self.http(send)
        def validate():
            self.validations += 1
            return KEY
        self.app = PolicyApplication(native, self.policy, lambda: self.callbacks, validate, ProcessControl())

    async def start(self):
        await self.app({"type": "lifespan"}, self.receive, self.send)

    async def receive(self):
        return {"type": "http.request", "body": b"{}"}

    async def send(self, message):
        self.messages.append(message)

    async def request(self, path="/v1/responses"):
        self.messages = []
        await self.app({"type": "http", "method": "POST", "path": path, "headers": [(b"authorization", ("Bearer " + KEY).encode())]}, self.receive, self.send)

    async def test_registration_after_native_startup_and_callback_tamper_denied(self):
        await self.start()
        self.assertEqual(1, self.validations)
        self.assertIs(self.policy, self.callbacks[0])
        self.callbacks.insert(0, object())
        await self.request()
        self.assertEqual(400, self.messages[0]["status"])
        self.assertIn(SOURCE_UNAVAILABLE.encode(), self.messages[1]["body"])

    async def test_requests_before_startup_do_not_reach_native(self):
        await self.request()
        self.assertEqual(503, self.messages[0]["status"])

    async def test_unhooked_native_401_is_persisted_before_terminal_response(self):
        await self.start()
        async def native(send):
            await send({"type": "http.response.start", "status": 401, "headers": []})
            await send({"type": "http.response.body", "body": b"original sensitive error"})
        self.http = native
        await self.request()
        self.assertEqual([FINGERPRINT], self.denial.calls)
        self.assertEqual(400, self.messages[0]["status"])
        self.assertIn(TERMINATED.encode(), self.messages[1]["body"])
        self.assertNotIn(b"sensitive", self.messages[1]["body"])

    async def test_stream_started_before_authentication_failure_ends_with_terminal_error(self):
        await self.start()
        async def native(send):
            await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", b"text/event-stream")]})
            await send({"type": "http.response.body", "body": b": keepalive\n\n", "more_body": True})
            await self.policy._fail(current_request())
            await send({"type": "http.response.body", "body": b"native auth failure", "more_body": True})
            await send({"type": "http.response.body", "body": b"forbidden later output"})
        self.http = native
        await self.request()
        self.assertEqual(3, len(self.messages))
        self.assertFalse(self.messages[-1]["more_body"])
        self.assertIn(TERMINATED.encode(), self.messages[-1]["body"])
        self.assertNotIn(b"forbidden", self.messages[-1]["body"])

    async def test_management_401_still_uses_native_response(self):
        await self.start()
        async def native(send):
            self.assertIsNone(current_request())
            await send({"type": "http.response.start", "status": 401, "headers": []})
            await send({"type": "http.response.body", "body": b"management"})
        self.http = native
        await self.request("/key/generate")
        self.assertEqual(401, self.messages[0]["status"])
        self.assertEqual([], self.denial.calls)

    async def test_transport_exception_after_stream_start_closes_without_completion(self):
        closed = []
        class CleanupFixture:
            async def close(self, captured, transport_finished):
                closed.append((captured.fingerprint, transport_finished))
        self.policy._admission = CleanupFixture()
        await self.start()
        async def native(send):
            await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", b"text/event-stream")]})
            await send({"type": "http.response.body", "body": b": keepalive\n\n", "more_body": True})
            raise ConnectionError("explicit transport fixture")
        self.http = native
        with self.assertRaises(ConnectionError):
            await self.request()
        self.assertEqual([(FINGERPRINT, False)], closed)


class ExecutionDeadlineTests(unittest.IsolatedAsyncioTestCase):
    """Real ASGI/admission ownership; business replies and native execution are fixtures."""
    async def run_deadline(self, mode, *, complete=False, owner_seconds=None, hold_seconds=None):
        from datetime import datetime, timedelta, timezone
        from types import SimpleNamespace
        from test_admission import ControlFixture, HEADERS, owner_hash
        from daswork_native_policy.admission import HoldAdmission
        control = ControlFixture()
        # Test post-send cancellation from an authenticated execution receipt,
        # after admission. A subsecond owner window started before setup/GC can
        # legitimately expire without any send, which is a different behavior.
        owner_window = 60 if owner_seconds is None else owner_seconds
        if owner_seconds is None:
            control.mutate_execution = lambda value: value.update(expiresAt=(
                datetime.now(timezone.utc) + timedelta(seconds=0.25)).isoformat(timespec="microseconds").replace("+00:00", "Z"))
        def cap(value):
            now = datetime.now(timezone.utc)
            instant = lambda t: t.isoformat(timespec="microseconds").replace("+00:00", "Z")
            value["owner"]["expiresAt"] = instant(now + timedelta(seconds=owner_window))
            value["ownerHash"] = owner_hash(value["owner"])
            value["expiresAt"] = instant(now + timedelta(seconds=hold_seconds or min(8, owner_window)))
        control.mutate_observation = cap
        policy = NativePolicy(DenialFixture(), HoldAdmission(control))
        callbacks = []
        messages, captured_values = [], []
        cancelled = asyncio.Event()
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
                return
            await receive()  # The production middleware hashes the actual bytes.
            captured = current_request()
            captured_values.append(captured)
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {}, "aresponses")
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            if mode in ("stream", "late-stream", "json-started"):
                content_type = b"application/json" if mode == "json-started" else b"text/event-stream"
                await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", content_type)]})
                await send({"type": "http.response.body", "body": b": explicit fixture\n\n", "more_body": True})
            try:
                await asyncio.sleep(0.3 if complete else 10)
            except asyncio.CancelledError:
                cancelled.set()
                if mode != "late-stream":
                    raise
            if mode not in ("stream", "late-stream", "json-started"):
                await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"explicit completed fixture"})
        app = PolicyApplication(native, policy, lambda: callbacks, lambda: KEY, ProcessControl())
        async def receive():
            return {"type": "http.request", "body": b"{}"}
        async def send(message):
            messages.append(message)
        await app({"type": "lifespan"}, receive, send)
        messages.clear()
        await asyncio.wait_for(app({"type": "http", "method": "POST", "path": "/v1/responses", "headers": HEADERS}, receive, send), 3)
        self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))
        self.assertEqual(1, sum(path.endswith(":finish") for _, path, _ in control.calls))
        self.assertIsNone(captured_values[0].execution_timeout)
        return messages, control, cancelled, captured_values[0]

    async def test_deadline_cancels_before_response_and_retains_unresolved_send(self):
        from daswork_native_policy.app import EXECUTION_EXPIRED
        messages, control, cancelled, captured = await self.run_deadline("pending")
        self.assertTrue(cancelled.is_set())
        self.assertTrue(captured.execution_expired)
        self.assertTrue(captured.admission_closed)
        self.assertEqual(400, messages[0]["status"])
        self.assertIn(EXECUTION_EXPIRED.encode(), messages[-1]["body"])
        self.assertEqual({"schemaVersion": 1, "transportFinished": False}, control.calls[-1][2])

    async def test_started_sse_ends_once_with_error_and_no_later_output(self):
        from daswork_native_policy.app import EXECUTION_EXPIRED
        messages, control, cancelled, _ = await self.run_deadline("stream")
        self.assertTrue(cancelled.is_set())
        self.assertEqual(3, len(messages))
        self.assertFalse(messages[-1]["more_body"])
        self.assertIn(EXECUTION_EXPIRED.encode(), messages[-1]["body"])
        self.assertNotIn(b"explicit completed fixture", repr(messages).encode())
        self.assertFalse(control.calls[-1][2]["transportFinished"])

    async def test_native_catches_cancellation_but_cannot_forward_late_sse(self):
        from daswork_native_policy.app import EXECUTION_EXPIRED
        messages, control, cancelled, _ = await self.run_deadline("late-stream")
        self.assertTrue(cancelled.is_set())
        self.assertEqual(3, len(messages))
        self.assertIn(EXECUTION_EXPIRED.encode(), messages[-1]["body"])
        self.assertNotIn(b"explicit completed fixture", repr(messages).encode())
        self.assertFalse(control.calls[-1][2]["transportFinished"])

    async def test_started_json_closes_without_fabricating_a_success_body(self):
        messages, control, cancelled, _ = await self.run_deadline("json-started")
        self.assertTrue(cancelled.is_set())
        self.assertEqual(3, len(messages))
        self.assertEqual(b"", messages[-1]["body"])
        self.assertFalse(messages[-1]["more_body"])
        self.assertFalse(control.calls[-1][2]["transportFinished"])

    async def test_hold_confirmation_deadline_does_not_truncate_an_admitted_request(self):
        # The 0.2 s hold expires after claim; the owner still permits this 0.4 s call.
        messages, control, cancelled, captured = await self.run_deadline("pending", complete=True, owner_seconds=1.5, hold_seconds=0.2)
        self.assertFalse(cancelled.is_set())
        self.assertFalse(captured.execution_expired)
        self.assertEqual(200, messages[0]["status"])
        self.assertEqual(b"explicit completed fixture", messages[-1]["body"])
        self.assertTrue(control.calls[-1][2]["transportFinished"])

    async def test_unrelated_native_timeout_is_not_misreported_as_execution_expiry(self):
        callbacks, messages, closed = [], [], []
        class AdmissionFixture:
            async def close(self, captured, transport_finished):
                closed.append(transport_finished)
        policy = NativePolicy(DenialFixture(), AdmissionFixture())
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
            else:
                raise TimeoutError("explicit native timeout fixture")
        app = PolicyApplication(native, policy, lambda: callbacks, lambda: KEY, ProcessControl())
        async def receive():
            return {"type": "http.request", "body": b"{}"}
        async def send(message):
            messages.append(message)
        await app({"type": "lifespan"}, receive, send)
        messages.clear()
        with self.assertRaisesRegex(TimeoutError, "native timeout fixture"):
            await app({"type": "http", "method": "POST", "path": "/v1/responses", "headers": [(b"authorization", ("Bearer " + KEY).encode())]}, receive, send)
        self.assertEqual([], messages)
        self.assertEqual([False], closed)

    async def test_installed_router_is_cancelled_with_one_send_to_a_local_provider(self):
        import json
        from datetime import datetime, timedelta, timezone
        from types import SimpleNamespace
        import litellm
        from test_admission import ControlFixture, HEADERS, owner_hash
        from daswork_native_policy.admission import HoldAdmission
        from daswork_native_policy.app import EXECUTION_EXPIRED
        control = ControlFixture()
        def cap(value):
            expires = (datetime.now(timezone.utc) + timedelta(seconds=1.2)).isoformat(timespec="microseconds").replace("+00:00", "Z")
            value["owner"]["expiresAt"] = value["expiresAt"] = expires
            value["ownerHash"] = owner_hash(value["owner"])
        control.mutate_observation = cap
        policy = NativePolicy(DenialFixture(), HoldAdmission(control))
        requests, warmup_requests, messages, writers = [], [], [], []
        disconnected, cancelled = asyncio.Event(), asyncio.Event()
        async def provider(reader, writer):
            writers.append(writer)
            try:
                header = await reader.readuntil(b"\r\n\r\n")
                length = next(int(line.split(b":", 1)[1]) for line in header.split(b"\r\n") if line.lower().startswith(b"content-length:"))
                body = json.loads(await reader.readexactly(length))
                if body.get("input") == "explicit local warmup":
                    warmup_requests.append(header.split(b"\r\n", 1)[0])
                    response = json.dumps({"id": "resp_local_warmup", "object": "response", "created_at": 1,
                        "model": "fixture", "status": "completed", "output": [], "parallel_tool_calls": True,
                        "tool_choice": "auto", "tools": [],
                        "usage": {"input_tokens": 1, "output_tokens": 0, "total_tokens": 1}}).encode()
                    writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: "
                        + str(len(response)).encode() + b"\r\nConnection: close\r\n\r\n" + response)
                    await writer.drain()
                    return
                requests.append(header.split(b"\r\n", 1)[0])
                # No response: only the owned execution deadline can cancel this call.
                await reader.read()
                disconnected.set()
            finally:
                writer.close()
                await writer.wait_closed()
        server = await asyncio.start_server(provider, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        router = litellm.Router(model_list=[{"model_name": "deadline-fixture", "litellm_params": {"model": "openai/fixture", "api_base": f"http://127.0.0.1:{port}/v1", "api_key": "sk-explicit-local-fixture"}}], num_retries=2, retry_after=0)
        callbacks, previous = [], litellm.callbacks
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
                return
            await receive()
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {}, "aresponses")
            try:
                await router.aresponses(model="deadline-fixture", input="explicit local fixture", timeout=10)
            except asyncio.CancelledError:
                cancelled.set()
                raise
        app = PolicyApplication(native, policy, lambda: callbacks, lambda: KEY, ProcessControl())
        async def receive():
            return {"type": "http.request", "body": b"{}"}
        async def send(message):
            messages.append(message)
        try:
            # This case verifies cancellation after a real send. Cold native import/client
            # preparation can consume the entire 1.2 s lease before any send. Warm up
            # the installed Router separately, before installing business callbacks;
            # the warmup has its own exact count and is never an admitted request.
            from litellm.litellm_core_utils.litellm_logging import Logging
            from unittest.mock import patch
            warmup_logged = asyncio.Event()
            native_success = Logging.async_success_handler
            async def observed_success(logger, *args, **kwargs):
                result = await native_success(logger, *args, **kwargs)
                warmup_logged.set()
                return result
            # The native success callback can be scheduled after a response has
            # returned. Observe its real completion; do not skip it or use a sleep.
            with patch.object(Logging, "async_success_handler", observed_success):
                await asyncio.wait_for(router.aresponses(model="deadline-fixture", input="explicit local warmup", timeout=5), 10)
                await asyncio.wait_for(warmup_logged.wait(), 10)
            self.assertEqual(1, len(warmup_requests))
            self.assertEqual([], requests)
            self.assertEqual([], control.calls)
            await app({"type": "lifespan"}, receive, send)
            litellm.callbacks = callbacks
            messages.clear()
            await asyncio.wait_for(app({"type": "http", "method": "POST", "path": "/v1/responses", "headers": HEADERS}, receive, send), 4)
            self.assertTrue(cancelled.is_set(), repr(messages))
            self.assertEqual(1, len(requests))
            await asyncio.wait_for(disconnected.wait(), 1)
            self.assertEqual(400, messages[0]["status"])
            self.assertIn(EXECUTION_EXPIRED.encode(), messages[-1]["body"])
            self.assertEqual(1, sum(path.endswith(":claim") for _, path, _ in control.calls))
            self.assertFalse(control.calls[-1][2]["transportFinished"])
            self.assertNotIn(KEY, json.dumps(control.calls))
        finally:
            litellm.callbacks = previous
            for writer in writers:
                writer.close()
            server.close()
            await server.wait_closed()


class RenewedExecutionLifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def run_renewed_stream(self, lose_authority=False):
        from datetime import datetime, timedelta, timezone
        from types import SimpleNamespace
        from test_admission import ControlFixture, HEADERS, owner_hash
        from daswork_native_policy.admission import HoldAdmission
        control = ControlFixture()
        started = datetime.now(timezone.utc)
        instant = lambda value: value.isoformat(timespec="microseconds").replace("+00:00", "Z")
        def original(value):
            value["owner"]["expiresAt"] = instant(started + timedelta(seconds=3.5))
            value["ownerHash"] = owner_hash(value["owner"])
            value["expiresAt"] = instant(started + timedelta(seconds=3))
        def execution(value):
            value["authorityExpiresAt"] = instant(started + timedelta(seconds=7))
            if (datetime.now(timezone.utc)-started).total_seconds() > 1.5:
                value.update(leaseSequence="2", expiresAt=instant(started + timedelta(seconds=6)))
                if lose_authority:
                    value["maySend"] = True
        control.mutate_observation, control.mutate_execution = original, execution
        policy = NativePolicy(DenialFixture(), HoldAdmission(control))
        callbacks, messages, captured_values = [], [], []
        cancelled = asyncio.Event()
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type":"lifespan.startup.complete"})
                return
            await receive()
            captured_values.append(current_request())
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {}, "aresponses")
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            await send({"type":"http.response.start", "status":200, "headers":[(b"content-type",b"text/event-stream")]})
            try:
                await asyncio.sleep(4.2)
                await send({"type":"http.response.body", "body":b"original stream completed"})
            except asyncio.CancelledError:
                cancelled.set()
                raise
        app = PolicyApplication(native,policy,lambda:callbacks,lambda:KEY,ProcessControl())
        async def receive():return {"type":"http.request","body":b"{}"}
        async def send(message):messages.append(message)
        await app({"type":"lifespan"},receive,send)
        messages.clear()
        await asyncio.wait_for(app({"type":"http","method":"POST","path":"/v1/responses","headers":HEADERS},receive,send),8)
        self.assertEqual(1,sum(path.endswith(":claim") for _,path,_ in control.calls))
        self.assertTrue(captured_values[0].execution_watch_task.done())
        self.assertEqual(lose_authority,cancelled.is_set())
        self.assertEqual(not lose_authority,control.calls[-1][2]["transportFinished"])
        if lose_authority:
            self.assertIn(SOURCE_UNAVAILABLE.encode(),messages[-1]["body"])
            self.assertNotIn(b"original stream completed",b"".join(m.get("body",b"") for m in messages))
        else:
            self.assertEqual(2,captured_values[0].execution_lease_sequence)
            self.assertEqual(b"original stream completed",messages[-1]["body"])
    async def test_original_stream_continues_past_old_key_deadline_after_actual_renewal_read(self):
        await self.run_renewed_stream()
    async def test_lost_renewal_source_closes_original_sse_and_retains_single_send(self):
        await self.run_renewed_stream(True)

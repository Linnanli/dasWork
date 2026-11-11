"""Session contract with the installed Router, real HTTPS, and a local synthetic provider."""
import asyncio
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading
import time
from datetime import datetime, timezone
import json
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

import litellm
from fastapi import HTTPException
from litellm.constants import LITELLM_PROXY_MASTER_KEY_ALIAS
from litellm.responses.main import base_llm_http_handler
from litellm.types.proxy.auth.user_api_key_auth import UserAPIKeyAuth

from daswork_native_policy.app import PolicyApplication
from daswork_native_policy.context import CaptureMiddleware, current_request
from daswork_native_policy.control import DenialConfiguration, DenialUnavailable, HttpsControlClient
from daswork_native_policy.session import AUTHENTICATION_REQUIRED, CONTRACT, PATH, SOURCE_UNAVAILABLE, SessionAdmission, SessionPolicy


KEY = "sk-explicit-local-fixture-never-a-provider-key"
FINGERPRINT = hashlib.sha256(KEY.encode()).hexdigest()


def native_virtual_key(fingerprint=FINGERPRINT):
    auth = UserAPIKeyAuth(api_key=fingerprint)
    auth.via_virtual_key = True
    return auth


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
    async def test_only_native_health_identity_without_responses_context_skips_session_check(self):
        from litellm.litellm_core_utils.health_check_helpers import HealthCheckHelpers

        control = ControlFixture()
        policy = SessionPolicy(control)
        kwargs = HealthCheckHelpers.update_model_params_with_health_check_tracking_information({"model": "openai/fixture"})
        for probe in (kwargs, {**kwargs, "background": False}):
            self.assertIs(probe, await policy.async_pre_call_deployment_hook(probe, "acompletion"))

        metadata = kwargs["litellm_metadata"]
        auth = metadata["user_api_key_auth"]
        invalid = {
            "missing": {},
            "tags-only": {"litellm_metadata": {"tags": metadata["tags"]}},
            "forged-dict": {"litellm_metadata": {**metadata, "user_api_key_auth": auth.model_dump()}},
            "background": {**kwargs, "background": True},
        }
        for field in ("api_key", "team_id", "key_alias"):
            other_auth = auth.model_copy(update={field: "other-identity"})
            invalid[field] = {"litellm_metadata": {**metadata, "user_api_key_auth": other_auth}}
        for name, probe in invalid.items():
            with self.subTest(name=name):
                with self.assertRaises(HTTPException) as error:
                    await policy.async_pre_call_deployment_hook(probe, "acompletion")
                self.assertEqual(401, error.exception.status_code)
                self.assertEqual(AUTHENTICATION_REQUIRED, error.exception.detail)
        self.assertEqual([], control.calls)

        async def employee_request():
            with self.assertRaises(HTTPException) as error:
                await policy.async_pre_call_deployment_hook(kwargs, "acompletion")
            self.assertEqual(401, error.exception.status_code)
            await policy.async_pre_call_hook(native_virtual_key(), None, {}, "aresponses")
            self.assertIs(kwargs, await policy.async_pre_call_deployment_hook(kwargs, "acompletion"))
            self.assertEqual([("POST", PATH, {"contract": CONTRACT, "presentedKeyFingerprint": FINGERPRINT,
                                             "requestId": current_request().request_id})], control.calls)

        await captured(employee_request)

    async def test_only_native_authenticated_fingerprint_can_reach_the_session_check(self):
        control = ControlFixture()
        policy = SessionPolicy(control)
        custom_auth = native_virtual_key()
        custom_auth.authenticated_by_custom_auth = True
        raw_key = native_virtual_key()
        raw_key.api_key = KEY
        invalid = {
            "missing": None,
            "lookalike": SimpleNamespace(api_key=FINGERPRINT, via_virtual_key=True),
            "unmarked": UserAPIKeyAuth(api_key=FINGERPRINT, via_virtual_key=True),
            "custom-auth": custom_auth,
            "ui-session": native_virtual_key().model_copy(update={"is_session_token": True}),
            "jwt-mapped-key": native_virtual_key().model_copy(update={"jwt_claims": {"sub": "fixture"}}),
            "master-alias": native_virtual_key(LITELLM_PROXY_MASTER_KEY_ALIAS),
            "raw-key": raw_key,
            "uppercase": native_virtual_key("F" * 64),
            "short": native_virtual_key("f" * 63),
        }
        for name, auth in invalid.items():
            async def run():
                # Routing metadata cannot establish the employee's authenticated identity.
                metadata = {"litellm_metadata": {"user_api_key_auth": native_virtual_key()}}
                with self.assertRaises(HTTPException) as error:
                    await policy.async_pre_call_deployment_hook(metadata, "aresponses")
                self.assertEqual(401, error.exception.status_code)
                with self.assertRaises(HTTPException) as error:
                    await policy.async_pre_call_hook(auth, None, {}, "aresponses")
                self.assertEqual(401, error.exception.status_code)
                self.assertEqual(AUTHENTICATION_REQUIRED, error.exception.detail)
                self.assertIsNone(current_request().fingerprint)
            with self.subTest(auth=name):
                await captured(run)
        self.assertEqual([], control.calls)

    async def test_responses_reject_duplicate_and_alternate_credentials(self):
        async def unexpected_dispatch():
            self.fail("Invalid credential transport reached the native app")

        bearer = (b"authorization", ("Bearer " + KEY).encode())
        # An active native override is read from effective settings after app creation.
        with patch("litellm.proxy.proxy_server.general_settings", {"litellm_key_header_name": "X-Configured-Key"}):
            for path in ("/responses", "/v1/responses"):
                for headers in ([bearer, (b"Authorization", bearer[1])],
                                [bearer, (b"x-litellm-api-key", b"sk-alternate")],
                                [bearer, (b"x-configured-key", b"sk-alternate")],
                                [(b"x-configured-key", b"sk-alternate")],
                                [(b"authorization", b"Basic invalid")]):
                    with self.subTest(path=path, header_names=[name for name, _ in headers]):
                        messages = await captured(unexpected_dispatch, headers, path)
                        self.assertEqual(400, messages[0]["status"])
                        self.assertIn(b"NATIVE_SESSION_KEY_TRANSPORT_INVALID", messages[1]["body"])

    async def test_each_send_rechecks_session_without_registration_permit_task_or_main(self):
        control = ControlFixture()
        policy = SessionPolicy(control)
        # Deliberately differ from the header's SHA-256 to verify the Hook's sole source.
        native_fingerprint = "f" * 64
        async def run():
            original = current_request()
            self.assertIsNone(original.fingerprint)
            await policy.async_pre_call_hook(native_virtual_key(native_fingerprint), None, {"model": "fixture"}, "aresponses")
            self.assertEqual([], control.calls)
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            await policy.async_pre_call_deployment_hook({}, "aresponses")
            for method, path, payload in control.calls:
                self.assertEqual(("POST", PATH), (method, path))
                self.assertEqual({"contract": CONTRACT, "presentedKeyFingerprint": native_fingerprint,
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


class SessionRouterHttpsTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix="native-policy-https-")
        cls.root = Path(cls.temporary.name)
        def openssl(*args):
            subprocess.run(["openssl", *args], cwd=cls.root, check=True, capture_output=True)
        openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.crt", "-days", "1", "-subj", "/CN=explicit-policy-fixture", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign", "-addext", "subjectKeyIdentifier=hash")
        openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "wrong-ca.key", "-out", "wrong-ca.crt", "-days", "1", "-subj", "/CN=untrusted-fixture")
        openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "server.key", "-out", "server.csr", "-subj", "/CN=server")
        (cls.root / "server.ext").write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nauthorityKeyIdentifier=keyid,issuer\nsubjectKeyIdentifier=hash\nsubjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n")
        openssl("x509", "-req", "-in", "server.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-out", "server.crt", "-days", "1", "-extfile", "server.ext")
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                cls.requests.append((self.command, self.path, payload))
                status, body = cls.respond(self.command, self.path, payload)
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                try:
                    self.wfile.write(body)
                except (BrokenPipeError, ssl.SSLEOFError):
                    pass
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cls.root / "server.crt", cls.root / "server.key")
        cls.server.socket = context.wrap_socket(cls.server.socket, server_side=True)
        cls.worker = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.worker.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.worker.join(timeout=5)
        cls.temporary.cleanup()

    def control(self, *, host="localhost", ca="ca.crt", timeout=2.0):
        return HttpsControlClient(DenialConfiguration(
            f"https://{host}:{self.server.server_port}", str(self.root / ca), timeout,
        ))

    async def asyncSetUp(self):
        type(self).requests = []
        type(self).respond = lambda method, path, payload: (200, reply(payload["requestId"]))

    async def run_router(self, *, first_status=200, stream=False, converted=False, control_options=None,
                         revoke_after_first=False, fallback=False):
        provider_calls, messages = [], []
        response = {"id": "resp_local", "object": "response", "created_at": 1700000000, "status": "completed",
            "model": "fixture", "output": [], "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}}
        chat = {"id": "chatcmpl_local", "object": "chat.completion", "created": 1700000000, "model": "fixture",
            "choices": [{"index": 0, "message": {"role": "assistant", "content": "hello"}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}}
        async def provider(reader, writer):
            try:
                headers = await reader.readuntil(b"\r\n\r\n")
                length = next(int(line.split(b":", 1)[1]) for line in headers.split(b"\r\n") if line.lower().startswith(b"content-length:"))
                path = headers.split(b" ", 2)[1].decode()
                payload = json.loads(await reader.readexactly(length))
                provider_calls.append((path, payload["model"], len(self.requests)))
                status = first_status if len(provider_calls) == 1 else 200
                body = json.dumps(chat if converted else response).encode()
                if status != 200:
                    body = json.dumps({"error": {"message": "local synthetic failure",
                        "type": "invalid_api_key" if status == 401 else "server_error",
                        "code": "invalid_api_key" if status == 401 else "server_error"}}).encode()
                elif stream and converted:
                    chunk = {"id": chat["id"], "object": "chat.completion.chunk", "created": chat["created"],
                        "model": chat["model"], "choices": [{"index": 0, "delta": chat["choices"][0]["message"],
                        "finish_reason": "stop"}]}
                    body = b"data: " + json.dumps(chunk).encode() + b"\n\ndata: [DONE]\n\n"
                elif stream:
                    body = b"event: response.completed\ndata: " + json.dumps({"type": "response.completed", "sequence_number": 0, "response": response}).encode() + b"\n\n"
                kind = b"text/event-stream" if stream and status == 200 else b"application/json"
                writer.write(b"HTTP/1.1 " + {200: b"200 OK", 401: b"401 Unauthorized", 500: b"500 Internal Server Error"}[status]
                    + b"\r\nContent-Type: " + kind + b"\r\nContent-Length: " + str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n" + body)
                if revoke_after_first:
                    type(self).respond = lambda method, path, payload: (403, b'{"errorCode":"SESSION_EXPIRED"}')
                await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()
        server = await asyncio.start_server(provider, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        control = self.control(**(control_options or {}))
        policy = SessionPolicy(control)
        previous = litellm.callbacks
        callbacks = [litellm.integrations.custom_logger.CustomLogger()]
        litellm.callbacks = callbacks
        model_names = ("fixture", "fallback") if fallback else ("fixture",)
        model_path = "openai/chat_completions/" if converted else "openai/"
        router = litellm.Router(model_list=[{"model_name": name, "litellm_params": {
            "model": model_path + name, "api_base": f"http://127.0.0.1:{port}/v1", "api_key": "sk-local-fixture"}}
            for name in model_names], num_retries=0 if fallback else 2, retry_after=0,
            fallbacks=[{"fixture": ["fallback"]}] if fallback else None)
        async def native(scope, receive, send):
            if scope["type"] == "lifespan":
                await send({"type": "lifespan.startup.complete"})
                return
            await receive()
            await policy.async_pre_call_hook(native_virtual_key(), None, {"model": "fixture"}, "aresponses")
            try:
                result = await router.aresponses(model="fixture", input="local fixture", stream=stream, timeout=3,
                    tools=[{"type": "function", "name": "local_tool", "parameters": {"type": "object"}}])
                await send({"type": "http.response.start", "status": 200})
                if stream:
                    async for event in result:
                        await send({"type": "http.response.body", "body": event.model_dump_json().encode(), "more_body": True})
                    body = b""
                else:
                    body = result.model_dump_json().encode()
                await send({"type": "http.response.body", "body": body, "more_body": False})
            except Exception as exc:
                await send({"type": "http.response.start", "status": getattr(exc, "status_code", 400)})
                await send({"type": "http.response.body", "body": b"rejected"})
        app = PolicyApplication(native, policy, lambda: callbacks, lambda: None)
        async def receive():
            return {"type": "http.request", "body": b"{}", "more_body": False}
        try:
            with policy.guard_native_responses(base_llm_http_handler):
                await app({"type": "lifespan"}, receive, lambda message: asyncio.sleep(0))
                await asyncio.wait_for(app({"type": "http", "method": "POST", "path": "/v1/responses",
                    "headers": [(b"authorization", ("Bearer " + KEY).encode())]}, receive,
                    lambda message: self.collect(messages, message)), 20)
            return provider_calls, messages
        finally:
            litellm.callbacks = previous
            await control.aclose()
            server.close()
            await server.wait_closed()

    @staticmethod
    async def collect(messages, message):
        messages.append(message)

    async def test_actual_router_json_and_sse_use_only_the_session_check(self):
        for converted, path in ((False, "/v1/responses"), (True, "/v1/chat/completions")):
            for stream in (False, True):
                with self.subTest(converted=converted, stream=stream):
                    type(self).requests = []
                    calls, messages = await self.run_router(stream=stream, converted=converted)
                    self.assertEqual([(path, "fixture", 1)], calls)
                    self.assertEqual([200], [item["status"] for item in messages if item["type"] == "http.response.start"])
                    if stream:
                        self.assertTrue(any(b'"response.completed"' in item.get("body", b"") for item in messages))
                    self.assertEqual([PATH], [item[1] for item in self.requests])
                    self.assertEqual({"contract", "presentedKeyFingerprint", "requestId"}, set(self.requests[0][2]))

    async def test_java_rejection_and_tls_errors_are_zero_upstream(self):
        for mode, status, options in (
            ("unknown", 403, {}),
            ("expired", 401, {}),
            ("unavailable", 503, {}),
            ("wrong-ca", 200, {"ca": "wrong-ca.crt"}),
            ("wrong-host", 200, {"host": "127.0.0.1"}),
            ("timeout", 200, {"timeout": 0.15}),
            ("oversize", 200, {}),
            ("malformed", 200, {}),
        ):
            with self.subTest(mode=mode):
                type(self).requests = []
                def respond(method, path, payload):
                    if mode == "timeout":
                        time.sleep(0.4)
                    body = b"x" * 2049 if mode == "oversize" else b"{}"
                    return status, body
                type(self).respond = respond
                calls, messages = await self.run_router(control_options=options)
                self.assertEqual([], calls)
                self.assertEqual(400, messages[0]["status"])
                self.assertEqual(0 if mode in ("wrong-ca", "wrong-host") else 1, len(self.requests))

    async def test_each_retry_or_fallback_rechecks_before_a_second_send(self):
        for converted, path in ((False, "/v1/responses"), (True, "/v1/chat/completions")):
            for fallback in (False, True):
                for revoke in (False, True):
                    with self.subTest(converted=converted, fallback=fallback, revoke=revoke):
                        await self.asyncSetUp()
                        calls, messages = await self.run_router(first_status=500, revoke_after_first=revoke,
                            converted=converted, fallback=fallback)
                        expected = [(path, "fixture", 1)]
                        if not revoke:
                            expected.append((path, "fallback" if fallback else "fixture", 2))
                        self.assertEqual(expected, calls)
                        self.assertEqual([PATH, PATH], [item[1] for item in self.requests])
                        self.assertEqual(self.requests[0][2], self.requests[1][2])
                        # The native Router reports the first provider error after failed fallback.
                        self.assertEqual((500 if fallback else 400) if revoke else 200, messages[0]["status"])

    async def test_native_authentication_failure_stops_retry_without_legacy_denial_commands(self):
        calls, messages = await self.run_router(first_status=401)
        self.assertEqual(1, len(calls))
        self.assertEqual(401, messages[0]["status"])
        self.assertEqual(b"rejected", messages[1]["body"])
        self.assertEqual([PATH], [item[1] for item in self.requests])

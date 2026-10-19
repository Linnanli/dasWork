"""Fixed installed LiteLLM hooks/Router; synthetic Key/control, local 401 only."""
import asyncio
import hashlib
import json
import unittest
from fastapi import HTTPException
from starlette.requests import Request
import litellm
from litellm.integrations.custom_logger import CustomLogger
from litellm.proxy.auth.auth_exception_handler import UserAPIKeyAuthExceptionHandler
from litellm.proxy._types import UserAPIKeyAuth
from litellm.proxy import proxy_server
from daswork_native_policy.hooks import NativePolicy, TERMINATED
from test_policy import AdmissionFixture, DenialFixture, FINGERPRINT, KEY, captured


class NativeIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.previous_callbacks = litellm.callbacks

    async def asyncTearDown(self):
        litellm.callbacks = self.previous_callbacks

    async def test_actual_native_validator_preserves_supplied_hash_but_policy_hashes_http_value(self):
        identity = UserAPIKeyAuth(api_key=FINGERPRINT)
        self.assertEqual(FINGERPRINT, identity.api_key)
        denial = DenialFixture()
        litellm.callbacks = [NativePolicy(denial)]
        async def run():
            scope = {"type": "http", "method": "POST", "path": "/v1/responses", "headers": []}
            with self.assertRaises(Exception) as failure:
                await UserAPIKeyAuthExceptionHandler.handle_authentication_error(
                    HTTPException(401, "explicit invalid-Key fixture"), Request(scope),
                    {"api_key": FINGERPRINT, "taskId": "caller-forged"}, "/v1/responses", None, FINGERPRINT,
                )
            self.assertEqual("400", str(failure.exception.code))
            self.assertIn(TERMINATED, str(failure.exception))
        await captured(run, [(b"authorization", ("Bearer " + FINGERPRINT).encode())])
        self.assertEqual([hashlib.sha256(FINGERPRINT.encode()).hexdigest()], denial.calls)

    async def test_actual_proxy_uses_first_http_exception_callback(self):
        class LaterCallback(CustomLogger):
            async def async_post_call_failure_hook(self, **kwargs):
                return HTTPException(401, "later callback must not reopen auth recovery")
        denial = DenialFixture()
        litellm.callbacks = [NativePolicy(denial), LaterCallback()]
        async def run():
            result = await proxy_server.proxy_logging_obj.post_call_failure_hook(
                request_data={}, original_exception=HTTPException(401),
                user_api_key_dict=UserAPIKeyAuth(api_key=KEY, request_route="/v1/responses"),
            )
            self.assertEqual(400, result.status_code)
            self.assertEqual(TERMINATED, result.detail)
        await captured(run)
        self.assertEqual([FINGERPRINT], denial.calls)

    async def test_actual_router_provider_401_cannot_send_retry_or_fallback(self):
        provider_requests = []
        async def provider(reader, writer):
            try:
                header = await reader.readuntil(b"\r\n\r\n")
                length = next(int(line.split(b":", 1)[1]) for line in header.split(b"\r\n") if line.lower().startswith(b"content-length:"))
                await reader.readexactly(length)
                provider_requests.append(header.split(b"\r\n", 1)[0])
                body = json.dumps({"error": {"message": "explicit local synthetic 401", "type": "invalid_api_key", "code": "invalid_api_key"}}).encode()
                writer.write(b"HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: " + str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n" + body)
                await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()
        server = await asyncio.start_server(provider, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        admission, denial = AdmissionFixture(), DenialFixture()
        policy = NativePolicy(denial, admission)
        litellm.callbacks = [policy]
        router = litellm.Router(
            model_list=[{"model_name": name, "litellm_params": {"model": "openai/fixture", "api_base": f"http://127.0.0.1:{port}/v1", "api_key": "sk-local-synthetic-provider"}} for name in ("fixture", "fallback")],
            num_retries=3, retry_after=0, fallbacks=[{"fixture": ["fallback"]}],
        )
        try:
            async def run():
                with self.assertRaises(Exception):
                    await router.aresponses(model="fixture", input="explicit local fixture", timeout=3)
                error = await policy.async_post_call_failure_hook({}, RuntimeError("final Router hint"), None)
                self.assertEqual(TERMINATED, error.detail)
            await asyncio.wait_for(captured(run), 15)
            self.assertEqual(1, len(provider_requests))
            self.assertEqual([FINGERPRINT], denial.calls)
            self.assertEqual(1, admission.claims)
        finally:
            server.close()
            await server.wait_closed()

"""Actual native startup/ASGI auth, no DB/provider/license substitute."""
import asyncio
import os
from pathlib import Path
import unittest
from tempfile import TemporaryDirectory
from uuid import UUID
from unittest.mock import patch
import httpx
import litellm
from litellm.proxy.shutdown.graceful_shutdown_manager import GracefulShutdownManager
from daswork_native_policy.app import create_app
from daswork_native_policy.session import SessionPolicy, SessionAdmission, CONTRACT
from daswork_native_policy.control import DenialUnavailable
import test_session


class NativeStartupTests(unittest.IsolatedAsyncioTestCase):
    def test_native_ignored_configuration_extension_is_refused_before_startup(self):
        with TemporaryDirectory() as directory:
            for name in ("proxy.json", "proxy.txt", "proxy.yaml.tmp"):
                with self.subTest(name=name):
                    config = Path(directory) / name
                    config.write_text('{"litellm_settings":{"timezone":"Asia/Shanghai"}}')
                    with patch.dict(os.environ, {"CONFIG_FILE_PATH": str(config)}):
                        with self.assertRaises(DenialUnavailable):
                            create_app()

    async def test_fixed_native_startup_and_http_auth_require_business_original(self):
        fixture = test_session.SessionRouterHttpsTests
        fixture.setUpClass()
        fixture.requests = []
        fixture.respond = lambda method, path, payload: (403, b"{}")
        previous_callbacks = litellm.callbacks
        task = None
        try:
            config = fixture.root / "proxy.yaml"
            config.write_text("model_list: []\ngeneral_settings: {}\n")
            environment = {
                "CONFIG_FILE_PATH": str(config),
                "LITELLM_MASTER_KEY": "sk-explicit-native-startup-fixture-with-strong-entropy-0123456789",
                "DASWORK_NATIVE_CONTROL_ORIGIN": "https://localhost:" + str(fixture.server.server_port),
                "DASWORK_NATIVE_CONTROL_CA_FILE": str(fixture.root / "ca.crt"),
            }
            with patch.dict(os.environ, environment):
                with patch.dict(os.environ, {"DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE": CONTRACT}):
                    self.assertIsInstance(create_app()._policy, SessionPolicy)
                for invalid in ("", "NATIVE_REQUEST_HOLD_STORE_V1", "NATIVE_REQUEST_ATOMIC_ADMISSION_V2", "NATIVE_REQUEST_REGISTRATION_V2", "unknown"):
                    with patch.dict(os.environ, {"DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE": invalid}):
                        with self.assertRaises(DenialUnavailable):
                            create_app()
                app = create_app()
                self.assertIs(type(app._policy._admission), SessionAdmission)
                scope = {"type": "lifespan", "asgi": {"version": "3.0", "spec_version": "2.0"}, "state": {}}
                # A failed native lifespan sets the process-wide shutdown flag.
                with (patch.dict(os.environ, {"LITELLM_DANGEROUSLY_PERMIT_WEAK_OR_UNSET_MASTER_KEY": "true"}),
                      patch.object(GracefulShutdownManager, "_is_shutting_down", False)):
                    os.environ.pop("LITELLM_MASTER_KEY", None)
                    denied_app = create_app()
                    signals = iter(({"type": "lifespan.startup"}, {"type": "lifespan.shutdown"}))
                    rejected = asyncio.Queue()
                    async def receive_signal():
                        return next(signals)

                    with self.assertRaises(DenialUnavailable):
                        await denied_app(dict(scope, state={}), receive_signal, rejected.put)
                    self.assertEqual("lifespan.startup.failed", rejected.get_nowait()["type"])
                incoming, outgoing = asyncio.Queue(), asyncio.Queue()
                task = asyncio.create_task(app(scope, incoming.get, outgoing.put))
                await incoming.put({"type": "lifespan.startup"})
                ready = await asyncio.wait_for(outgoing.get(), 30)
                self.assertEqual("lifespan.startup.complete", ready["type"], str(ready))
                await app({"type": "websocket", "path": "/v1/realtime"}, incoming.get, outgoing.put)
                self.assertEqual({"type": "websocket.close", "code": 1008}, outgoing.get_nowait())
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://explicit-native-fixture") as client:
                    missing = await client.post("/v1/responses", json={"model": "fixture", "input": "local only"})
                    self.assertEqual(401, missing.status_code, missing.text)
                    self.assertEqual([], fixture.requests)
                    admitted = await client.post("/v1/responses", headers={"Authorization": "Bearer " + environment["LITELLM_MASTER_KEY"]}, json={"model": "fixture", "input": "local only"})
                    self.assertEqual(401, admitted.status_code, admitted.text)
                    self.assertEqual([], fixture.requests)
                    # Empty native model catalog cannot route a model. Turn hints
                    # do not create routes or Java session ownership.
                    observed = await client.post("/v1/responses", headers={
                        "Authorization": "Bearer " + environment["LITELLM_MASTER_KEY"],
                        "x-codex-turn-metadata": '{"thread_id":"thread-fixture","turn_id":"turn-fixture"}',
                    }, json={"model": "fixture", "input": "local only"})
                    self.assertEqual(401, observed.status_code, observed.text)
                    self.assertEqual([], fixture.requests)
                    health = await client.get("/health/liveliness")
                    self.assertEqual(200, health.status_code, health.text)
                    denied = await client.get("/key/list")
                    self.assertEqual(401, denied.status_code, denied.text)
                    master_headers = {"Authorization": "Bearer " + environment["LITELLM_MASTER_KEY"]}
                    background = await client.post("/v1/responses", headers={**master_headers,
                        "x-litellm-call-id": "caller-controlled"},
                        json={"model": "fixture", "input": "local only", "background": True})
                    self.assertEqual(400, background.status_code, background.text)
                    self.assertIn("NATIVE_BACKGROUND_NOT_SUPPORTED", background.text)
                    self.assertNotEqual("caller-controlled", background.headers.get("x-litellm-call-id"))
                    self.assertEqual(str(UUID(background.headers["x-litellm-call-id"])), background.headers["x-litellm-call-id"])
                    for retired_path in ("/daswork/native-process:pricing-extensions",
                                         "/daswork/native-process:observe", "/daswork/native-process:cost-adoption",
                                         "/daswork/native-team-permission:ready", "/daswork/native-session-key-permission:ready"):
                        retired = await client.post(retired_path, headers=master_headers, json={})
                        self.assertEqual(404, retired.status_code, retired.text)
                    self.assertEqual(200, (await client.get("/health/liveliness")).status_code)
                    self.assertEqual([], fixture.requests)
                await incoming.put({"type": "lifespan.shutdown"})
                stopped = await asyncio.wait_for(outgoing.get(), 30)
                self.assertEqual("lifespan.shutdown.complete", stopped["type"])
                await task
        finally:
            if task is not None and not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
            litellm.callbacks = previous_callbacks
            fixture.tearDownClass()

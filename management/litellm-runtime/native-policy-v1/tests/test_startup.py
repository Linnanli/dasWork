"""Actual native startup/ASGI auth, no DB/provider/license substitute."""
import asyncio
import os
from pathlib import Path
import unittest
from tempfile import TemporaryDirectory
from uuid import UUID, uuid4
from unittest.mock import patch
import httpx
import litellm
from daswork_native_policy.app import create_app, _installed_key_permission_source
from daswork_native_policy.session import SessionPolicy, SessionAdmission, CONTRACT
from daswork_native_policy.control import DenialUnavailable
from daswork_native_policy.hooks import SOURCE_UNAVAILABLE, TERMINATED
import test_policy


class NativeStartupTests(unittest.IsolatedAsyncioTestCase):
    def test_live_health_requires_reviewed_imported_source_and_background_cache_disabled(self):
        from daswork_native_policy.app import _installed_live_health, HEALTH_SOURCES
        from litellm.proxy import proxy_server
        with patch.object(proxy_server, "use_background_health_checks", False):
            self.assertTrue(_installed_live_health())
            with patch.dict(HEALTH_SOURCES, {"litellm.proxy.health_check": "0" * 64}):
                self.assertFalse(_installed_live_health())
        for value in (True, None, 0, "false"):
            with patch.object(proxy_server, "use_background_health_checks", value):
                self.assertFalse(_installed_live_health())

    def test_session_key_writer_requires_exact_installed_native_handler_source(self):
        self.assertTrue(_installed_key_permission_source())
        with patch("daswork_native_policy.app.KEY_SOURCE_SHA256", "0" * 64):
            self.assertFalse(_installed_key_permission_source())
        with patch("daswork_native_policy.app.TEAM_SOURCE_SHA256", "0" * 64):
            self.assertFalse(_installed_key_permission_source())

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
        fixture = test_policy.MtlsTests
        fixture.setUpClass()
        previous_callbacks = litellm.callbacks
        task = None
        try:
            config = fixture.root / "proxy.yaml"
            config.write_text("model_list: []\ngeneral_settings: {}\n")
            environment = {
                "CONFIG_FILE_PATH": str(config),
                "LITELLM_MASTER_KEY": "sk-explicit-native-startup-fixture-with-strong-entropy-0123456789",
                "DASWORK_NATIVE_CONTROL_ORIGIN": "https://localhost:" + str(fixture.server.server_port),
                "DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256": fixture.pin,
                "DASWORK_NATIVE_CONTROL_CA_FILE": str(fixture.root / "ca.crt"),
                "DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE": str(fixture.root / "client.crt"),
                "DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE": str(fixture.root / "client.key"),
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
                incoming, outgoing = asyncio.Queue(), asyncio.Queue()
                task = asyncio.create_task(app({"type": "lifespan", "asgi": {"version": "3.0", "spec_version": "2.0"}, "state": {}}, incoming.get, outgoing.put))
                await incoming.put({"type": "lifespan.startup"})
                ready = await asyncio.wait_for(outgoing.get(), 30)
                self.assertEqual("lifespan.startup.complete", ready["type"], str(ready))
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://explicit-native-fixture") as client:
                    missing = await client.post("/v1/responses", json={"model": "fixture", "input": "local only"})
                    self.assertEqual(400, missing.status_code, missing.text)
                    self.assertIn(TERMINATED, missing.text)
                    self.assertEqual([], fixture.requests)
                    admitted = await client.post("/v1/responses", headers={"Authorization": "Bearer " + environment["LITELLM_MASTER_KEY"]}, json={"model": "fixture", "input": "local only"})
                    self.assertEqual(400, admitted.status_code, admitted.text)
                    self.assertEqual([], fixture.requests)
                    # Empty native model catalog cannot route a model. Turn hints
                    # do not create routes or Java session ownership.
                    observed = await client.post("/v1/responses", headers={
                        "Authorization": "Bearer " + environment["LITELLM_MASTER_KEY"],
                        "x-codex-turn-metadata": '{"thread_id":"thread-fixture","turn_id":"turn-fixture"}',
                    }, json={"model": "fixture", "input": "local only"})
                    self.assertEqual(400, observed.status_code, observed.text)
                    self.assertEqual([], fixture.requests)
                    health = await client.get("/health/liveliness")
                    self.assertEqual(200, health.status_code, health.text)
                    master_headers = {"Authorization": "Bearer " + environment["LITELLM_MASTER_KEY"]}
                    background = await client.post("/v1/responses", headers={**master_headers,
                        "x-litellm-call-id": "caller-controlled"},
                        json={"model": "fixture", "input": "local only", "background": True})
                    self.assertEqual(400, background.status_code, background.text)
                    self.assertIn("NATIVE_BACKGROUND_NOT_SUPPORTED", background.text)
                    self.assertNotEqual("caller-controlled", background.headers.get("x-litellm-call-id"))
                    self.assertEqual(str(UUID(background.headers["x-litellm-call-id"])), background.headers["x-litellm-call-id"])
                    for path in ("/v1/chat/completions", "/batches", "/responses/previous"):
                        closed = await client.post(path, headers=master_headers, json={"model": "fixture"})
                        self.assertEqual(404, closed.status_code, closed.text)
                    denied = await client.post("/daswork/native-process:observe", json={"schemaVersion": 1, "requestId": str(uuid4())})
                    self.assertEqual(401, denied.status_code, denied.text)
                    nonce = str(uuid4())
                    observed = await client.post("/daswork/native-process:observe", headers=master_headers, json={"schemaVersion": 1, "requestId": nonce})
                    # Exercise the real create_app closure and fixed native catalog source,
                    # with only the DB Router row supplied as an explicit fixture.
                    from litellm.proxy import proxy_server
                    from test_cost_adoption import DEPLOYMENT, router
                    actual_router = router()
                    with patch.object(proxy_server, "llm_router", actual_router):
                        cost = await client.post("/daswork/native-process:cost-adoption", headers=master_headers, json={
                            "schemaVersion": 1, "requestId": str(uuid4()),
                            "expectedProcessId": observed.json()["processId"], "deploymentId": DEPLOYMENT,
                        })
                    self.assertEqual(200, cost.status_code, cost.text)
                    self.assertEqual(0.000002, cost.json()["adoption"]["costObservation"]["pricing"]["input_cost_per_token"])
                    self.assertEqual("local", cost.json()["adoption"]["costObservation"]["catalog"]["source"])
                    self.assertEqual([], fixture.requests)
                    self.assertEqual(200, observed.status_code, observed.text)
                    original = observed.json()
                    key_ready = await client.post("/daswork/native-session-key-permission:ready", headers=master_headers,
                                                  json={"schemaVersion": 1, "requestId": str(uuid4())})
                    self.assertEqual(200, key_ready.status_code, key_ready.text)
                    self.assertEqual("DASWORK_NATIVE_SESSION_KEY_WRITE_V1", key_ready.json()["profile"])
                    self.assertEqual(original["processId"], key_ready.json()["processId"])
                    key_denied = await client.post("/daswork/native-session-key-permission:ready",
                                                   json={"schemaVersion": 1, "requestId": str(uuid4())})
                    self.assertEqual(401, key_denied.status_code, key_denied.text)
                    self.assertEqual(nonce, original["requestId"])
                    self.assertEqual("ACCEPTING", original["state"])
                    intent = str(uuid4())
                    stopped = await client.post("/daswork/native-process:quiesce", headers=master_headers, json={
                        "schemaVersion": 1, "requestId": str(uuid4()), "expectedProcessId": original["processId"], "quiesceId": intent,
                    })
                    self.assertEqual(200, stopped.status_code, stopped.text)
                    self.assertTrue(stopped.json()["handlerDrained"])
                    self.assertEqual(intent, stopped.json()["quiesceId"])
                    blocked = await client.post("/v1/responses", headers=master_headers, json={"model": "fixture", "input": "local only"})
                    self.assertEqual(503, blocked.status_code, blocked.text)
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

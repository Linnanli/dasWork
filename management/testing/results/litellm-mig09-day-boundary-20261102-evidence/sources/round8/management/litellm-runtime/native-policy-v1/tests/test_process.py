"""Actual owned ingress concurrency; downstream native handlers here are fixtures."""
import asyncio
import copy
import hashlib
import json
import os
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from daswork_native_policy.process import ProcessControl, ProcessIngress, READS, WRITES, OFF_PEAK_DATES_SOURCE_SHA256, PRICE_RETENTION
from daswork_native_policy.app import _router_model_adoption
from daswork_native_policy.control import DenialUnavailable
from daswork_native_policy.hooks import NativePolicy
from fastapi import HTTPException
from test_policy import AdmissionFixture, DenialFixture, FINGERPRINT, captured

KEY = "sk-explicit-process-control-fixture-0123456789"


def uuid():
    return str(uuid4())


class ProcessTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.control = ProcessControl()
        self.control.start(KEY)
        self.calls = []
        self.native = self.normal
        async def downstream(scope, receive, send):
            self.calls.append((scope["method"], scope["path"]))
            await self.native(scope, receive, send)
        self.app = ProcessIngress(downstream, self.control)

    async def normal(self, scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"native"})

    async def request(self, path, method="POST", value=None, key=KEY, headers=None, **extra):
        messages = []
        async def receive():
            return {"type": "http.request", "body": json.dumps(value).encode() if value is not None else b"{}"}
        async def send(message):
            messages.append(message)
        actual_headers = [(b"authorization", ("Bearer " + key).encode())] if key else []
        await self.app({"type": "http", "method": method, "path": path, "headers": headers if headers is not None else actual_headers, **extra}, receive, send)
        status = messages[0]["status"]
        self.response_headers = dict(messages[0].get("headers", ()))
        body = b"".join(x.get("body", b"") for x in messages)
        return status, json.loads(body) if path.startswith("/daswork/") else body

    async def test_targeted_health_requires_private_exact_target_and_live_receiving_worker(self):
        self.app = ProcessIngress(self.normal, self.control, live_health=lambda: True)
        target = ("model_id=" + uuid()).encode()
        for query in (b"", b"model=x", b"model_id=bad", target + b"&model=other", target + b"&" + target,
                      b"model_id=" + b"A" * 36, b"model_id=%30" + target[10:]):
            self.assertEqual(400, (await self.request("/health", "GET", query_string=query))[0])
        self.assertEqual(401, (await self.request("/health", "GET", key="sk-other", query_string=target))[0])
        for mode in (None, False, 1, "true"):
            self.app = ProcessIngress(self.normal, self.control, live_health=(None if mode is None else lambda: mode))
            self.assertEqual(409, (await self.request("/health", "GET", query_string=target))[0])
        self.assertEqual([], self.calls)

    async def test_live_health_delegates_native_auth_result_and_adds_only_scope_header(self):
        seen = []
        async def native(scope, receive, send):
            seen.append(scope["query_string"])
            await send({"type": "http.response.start", "status": 403, "headers": [(b"cache-control", b"max-age=60")]})
            await send({"type": "http.response.body", "body": b"native auth denial"})
        self.app = ProcessIngress(native, self.control, live_health=lambda: True)
        query = ("model_id=" + uuid()).encode()
        status, body = await self.request("/health", "GET", query_string=query)
        self.assertEqual((403, b"native auth denial"), (status, body))
        self.assertEqual([query], seen)
        self.assertEqual(b"LIVE_TARGETED_V1", self.response_headers[b"x-daswork-native-health-mode"])
        self.assertEqual(b"no-store", self.response_headers[b"cache-control"])
        self.assertEqual(0, self.control.snapshot(uuid())["activeNativeHandlers"])
        self.control.snapshot(uuid(), quiesce=uuid())
        self.assertEqual(503, (await self.request("/health", "GET", query_string=query))[0])
        self.assertEqual([query], seen)

    async def observe(self):
        nonce = uuid()
        status, body = await self.request("/daswork/native-process:observe", value={"schemaVersion": 1, "requestId": nonce})
        self.assertEqual(200, status)
        self.assertEqual(nonce, body["requestId"])
        return body

    async def test_pricing_extensions_are_fresh_private_optional_and_exact(self):
        self.app = ProcessIngress(self.normal, self.control, pricing_extensions=lambda: {})
        value = {"schemaVersion": 1, "requestId": uuid(), "includePricingExtensions": True}
        path = "/daswork/native-process:observe"
        status, body = await self.request(path, value=value)
        self.assertEqual(200, status)
        self.assertEqual({}, body["pricingExtensions"])
        self.assertEqual(value["requestId"], body["requestId"])
        self.assertNotIn("pricingExtensions", await self.observe())
        proof = {"offPeakDatesV1": OFF_PEAK_DATES_SOURCE_SHA256}
        self.app = ProcessIngress(self.normal, self.control, pricing_extensions=lambda: proof)
        self.assertEqual(proof, (await self.request(path, value=value))[1]["pricingExtensions"])
        self.assertEqual(401, (await self.request(path, value=value, key="sk-wrong"))[0])
        for invalid in (False, 1, "true", None):
            self.assertEqual(409, (await self.request(path, value={**value, "includePricingExtensions": invalid}))[0])
        for invalid in ({"offPeakDatesV1": "0" * 64}, {**proof, "extra": True}, None):
            self.app = ProcessIngress(self.normal, self.control, pricing_extensions=lambda: invalid)
            self.assertEqual(409, (await self.request(path, value=value))[0])
        self.assertEqual([], self.calls)

    async def test_model_date_write_checks_receiving_worker_and_preserves_exact_native_body(self):
        seen = []
        async def native(scope, receive, send):
            seen.append((scope["path"], (await receive())["body"]))
            await self.normal(scope, receive, send)
        proof = {}
        self.app = ProcessIngress(native, self.control, pricing_extensions=lambda: proof)
        path = "/model/" + uuid() + "/update"
        value = {"model_info": {"off_peak_pricing": {"off_peak_dates": ["2026-10-31"], "weekday_timezone": "UTC"}}}
        self.assertEqual(422, (await self.request(path, "PATCH", value))[0])
        self.assertEqual([], seen)
        proof["offPeakDatesV1"] = OFF_PEAK_DATES_SOURCE_SHA256
        self.assertEqual(200, (await self.request(path, "PATCH", value))[0])
        self.assertEqual([(path, json.dumps(value).encode())], seen)
        proof.clear()
        self.assertEqual(200, (await self.request("/model/new", value={"model_info": {}}))[0])
        self.assertEqual(422, (await self.request("/model/new", value={"litellm_params": value["model_info"]}))[0])
        self.assertEqual(401, (await self.request(path, "PATCH", value, key="sk-wrong"))[0])
        self.assertEqual(2, len(seen))

    async def test_cost_observation_requires_private_fresh_same_accepting_process(self):
        from test_cost_adoption import DEPLOYMENT, SOURCE, router
        from daswork_native_policy.app import _router_cost_adoption
        import litellm
        with patch.object(litellm, "model_cost", dict(litellm.model_cost)):
            actual = router()
            async def adopted(identity):
                return _router_cost_adoption(actual, identity, litellm.model_cost, SOURCE)
            self.app = ProcessIngress(self.normal, self.control, cost_adoption=adopted)
            process = (await self.observe())["processId"]
            value = {"schemaVersion": 1, "requestId": uuid(), "expectedProcessId": process, "deploymentId": DEPLOYMENT}
            status, body = await self.request("/daswork/native-process:cost-adoption", value=value)
            self.assertEqual(200, status)
            self.assertEqual(value["requestId"], body["requestId"])
            self.assertEqual("CNY", body["adoption"]["costObservation"]["declaredCurrency"])
            self.assertNotIn("sk-offline-never-send", str(body))
            self.assertEqual(401, (await self.request("/daswork/native-process:cost-adoption", value=value, key="sk-wrong"))[0])
            for change in ({"expectedProcessId": uuid()}, {"expectedPrices": {}}, {"schemaVersion": True}):
                self.assertEqual(409, (await self.request("/daswork/native-process:cost-adoption", value={**value, **change}))[0])
            async def quiescing(identity):
                self.control.snapshot(uuid(), process, uuid())
                return await adopted(identity)
            self.app = ProcessIngress(self.normal, self.control, cost_adoption=quiescing)
            self.assertEqual(409, (await self.request("/daswork/native-process:cost-adoption", value=value))[0])

    async def quiesce(self, process, original=None):
        return await self.request("/daswork/native-process:quiesce", value={
            "schemaVersion": 1, "requestId": uuid(), "expectedProcessId": process, "quiesceId": original or uuid(),
        })

    async def test_retention_proof_is_optional_but_supplied_proofs_must_be_exact(self):
        import litellm
        from test_cost_adoption import DEPLOYMENT, SOURCE, router
        from daswork_native_policy.app import _router_cost_adoption
        with patch.object(litellm, "model_cost", copy.deepcopy(litellm.model_cost)):
            actual = router()
            row = _router_cost_adoption(actual, DEPLOYMENT, litellm.model_cost, SOURCE)
            async def adopted(identity):
                return row
            self.app = ProcessIngress(self.normal, self.control, cost_adoption=adopted)
            process = (await self.observe())["processId"]
            value = {"schemaVersion": 1, "requestId": uuid(), "expectedProcessId": process, "deploymentId": DEPLOYMENT}
            for proof in (PRICE_RETENTION, None, {}, {**PRICE_RETENTION, "routerSha256": "0" * 64}, {**PRICE_RETENTION, "extra": True}):
                row["costObservation"]["priceRetention"] = proof
                self.assertEqual(200 if proof == PRICE_RETENTION else 409,
                                 (await self.request("/daswork/native-process:cost-adoption", value=value))[0])
            row["costObservation"].pop("priceRetention")
            self.assertEqual(200, (await self.request("/daswork/native-process:cost-adoption", value=value))[0])

    async def test_cost_date_extension_crosses_ingress_only_with_exact_native_proof(self):
        import litellm
        from litellm.litellm_core_utils.llm_cost_calc import utils
        from test_cost_adoption import DEPLOYMENT, SOURCE, router
        from daswork_native_policy.app import _router_cost_adoption
        with patch.object(litellm, "model_cost", copy.deepcopy(litellm.model_cost)):
            actual = router()
            legacy = _router_cost_adoption(actual, DEPLOYMENT, litellm.model_cost, SOURCE)
            dates = {"weekday_timezone": "Asia/Shanghai", "off_peak_dates": ["2026-10-01"], "input_cost_per_token": 0.000001}
            litellm.model_cost[DEPLOYMENT]["off_peak_pricing"] = dates
            async def observed(identity):
                return _router_cost_adoption(actual, identity, litellm.model_cost, SOURCE)
            self.app = ProcessIngress(self.normal, self.control, cost_adoption=observed)
            process = (await self.observe())["processId"]
            value = {"schemaVersion": 1, "requestId": uuid(), "expectedProcessId": process, "deploymentId": DEPLOYMENT}
            supported = hashlib.sha256(Path(utils.__file__).read_bytes()).hexdigest() == OFF_PEAK_DATES_SOURCE_SHA256
            status, body = await self.request("/daswork/native-process:cost-adoption", value=value)
            self.assertEqual(200 if supported else 409, status)
            if supported:
                self.assertEqual({"offPeakDatesV1": OFF_PEAK_DATES_SOURCE_SHA256}, body["adoption"]["costObservation"]["pricingExtensions"])
            # Explicit response mutations test the private ingress contract, not source qualification.
            for with_dates, proof in [(True, None), (True, {}), (True, {"offPeakDatesV1": "0" * 64}),
                                     (True, {"offPeakDatesV1": OFF_PEAK_DATES_SOURCE_SHA256, "extra": True}),
                                     (False, {"offPeakDatesV1": OFF_PEAK_DATES_SOURCE_SHA256})]:
                row = copy.deepcopy(legacy)
                if with_dates:
                    row["costObservation"]["pricing"]["off_peak_pricing"] = dates
                if proof is not None:
                    row["costObservation"]["pricingExtensions"] = proof
                async def mutated(identity):
                    return row
                self.app = ProcessIngress(self.normal, self.control, cost_adoption=mutated)
                self.assertEqual(409, (await self.request("/daswork/native-process:cost-adoption", value=value))[0])

    async def test_observation_is_fresh_metadata_and_never_stops_serving(self):
        first, second = await self.observe(), await self.observe()
        self.assertEqual(first["processId"], second["processId"])
        self.assertEqual(os.getpid(), first["namespacePid"])
        self.assertEqual(first["namespacePid"], second["namespacePid"])
        self.assertEqual(int(os.readlink("/proc/self/ns/pid")[5:-1]), first["pidNamespaceInode"])
        self.assertEqual(first["pidNamespaceInode"], second["pidNamespaceInode"])
        with open("/proc/self/stat", encoding="ascii") as stream:
            stat = stream.read()
        self.assertEqual(int(stat[stat.rfind(") ") + 2:].split()[19]), first["hostStartTicks"])
        self.assertEqual(first["hostStartTicks"], second["hostStartTicks"])
        self.assertNotEqual(first["requestId"], second["requestId"])
        self.assertEqual("ACCEPTING", first["state"])
        self.assertFalse(first["handlerDrained"])
        self.assertEqual(200, (await self.request("/v1/responses"))[0])
        self.assertNotIn(KEY, json.dumps(first))

    async def test_model_adoption_binds_one_router_row_to_this_actual_process(self):
        deployment = uuid()
        route = "dw-model-902-r1-p1"
        row = {"model_name": route, "model_info": {
            "id": deployment, "db_model": True, "blocked": False, "dw_contract": "LITELLM_NATIVE_V1",
            "dw_model_id": "902", "dw_model_revision": "1", "dw_price_revision": "1",
            "dw_effective_cost_digest": "a" * 64,
        }}
        class Router:
            def __init__(self):
                self.rows = [row]
            def get_model_info(self, identity):
                return next((item for item in self.rows if item["model_info"]["id"] == identity), None)
            def get_model_list(self, model_name):
                return [item for item in self.rows if item["model_name"] == model_name]
        router = Router()
        self.assertIsNone(_router_model_adoption(router, uuid()))
        async def adopted(identity):
            return _router_model_adoption(router, identity)
        self.app = ProcessIngress(self.normal, self.control, adopted)
        process = (await self.observe())["processId"]
        value = {"schemaVersion": 1, "requestId": uuid(), "expectedProcessId": process,
                 "deploymentId": deployment}
        status, body = await self.request("/daswork/native-process:model-adoption", value=value)
        self.assertEqual(200, status)
        self.assertEqual(process, body["processId"])
        self.assertEqual(value["requestId"], body["requestId"])
        self.assertEqual({"deploymentId": deployment, "route": route, "contractVersion": "LITELLM_NATIVE_V1",
                          "modelId": "902", "modelRevision": "1", "priceRevision": "1",
                          "effectiveCostDigest": "a" * 64}, body["adoption"])
        self.assertNotIn("litellm_params", json.dumps(body))
        self.assertEqual(409, (await self.request("/daswork/native-process:model-adoption",
                        value={**value, "expectedProcessId": uuid()}))[0])
        self.assertEqual(409, (await self.request("/daswork/native-process:model-adoption",
                        value={**value, "extra": "caller"}))[0])
        self.assertEqual(401, (await self.request("/daswork/native-process:model-adoption", value=value,
                        key="sk-wrong"))[0])
        router.rows.append({**row, "model_info": {**row["model_info"], "id": uuid()}})
        self.assertEqual(409, (await self.request("/daswork/native-process:model-adoption", value=value))[0])
        router.rows.pop()
        _, stopped = await self.quiesce(process)
        self.assertEqual(409, (await self.request("/daswork/native-process:model-adoption", value=value))[0])
        self.assertTrue(stopped["handlerDrained"])
        self.assertEqual([], self.calls)

    async def test_router_model_adoption_rejects_config_and_alias_instead_of_reporting_presence(self):
        deployment = uuid()
        route = "dw-model-902-r1-p1"
        row = {"model_name": route, "model_info": {"id": deployment, "db_model": False, "blocked": False}}
        router = SimpleNamespace(get_model_info=lambda identity: row,
                                 get_model_list=lambda model_name: [row])
        with self.assertRaises(DenialUnavailable):
            _router_model_adoption(router, deployment)
        row["model_info"]["db_model"] = True
        row["model_info"]["blocked"] = True
        with self.assertRaises(DenialUnavailable):
            _router_model_adoption(router, deployment)
        row["model_info"]["blocked"] = False
        router = SimpleNamespace(get_model_info=lambda identity: row,
                                 get_model_list=lambda model_name: [{**row}])
        with self.assertRaises(DenialUnavailable):
            _router_model_adoption(router, deployment)

    async def test_credential_proof_is_private_fresh_and_binds_actual_native_loader(self):
        import litellm
        from litellm.utils import load_credentials_from_list
        from daswork_native_policy.app import _router_credential_adoption
        from test_credential import DEPLOYMENT, GOLDEN, MATERIAL, PROOF, credential, intent, router
        actual = router()
        async def adopted(deployment, challenge):
            return _router_credential_adoption(actual, deployment, challenge, PROOF, load_credentials_from_list)
        self.app = ProcessIngress(self.normal, self.control, credential_adoption=adopted)
        process = (await self.observe())["processId"]
        value = {"schemaVersion": 1, "requestId": uuid(), "expectedProcessId": process,
                 "deploymentId": DEPLOYMENT, "contentProof": {"keyId": "v1", "intent": intent()}}
        self.assertLessEqual(len(json.dumps(value).encode()), 1024)
        with patch.object(litellm, "credential_list", [credential()]):
            status, body = await self.request("/daswork/native-process:credential-adoption", value=value)
            self.assertEqual(200, status)
            self.assertEqual(process, body["processId"])
            self.assertEqual(value["requestId"], body["requestId"])
            self.assertEqual(GOLDEN, body["adoption"]["credentialProof"]["hash"])
            self.assertNotIn(MATERIAL, json.dumps(body))
            self.assertNotIn("api_key", json.dumps(body))
            for changed in ({**value, "expectedProcessId": uuid()},
                            {**value, "contentProof": {"keyId": "missing", "intent": intent()}},
                            {**value, "contentProof": {**value["contentProof"], "hash": GOLDEN}}):
                status, denied = await self.request("/daswork/native-process:credential-adoption", value=changed)
                self.assertEqual(409, status)
                self.assertEqual({"error": "NATIVE_PROCESS_CONTROL_UNKNOWN"}, denied)
            self.assertEqual(401, (await self.request("/daswork/native-process:credential-adoption", value=value, key="wrong"))[0])
            await self.quiesce(process)
            self.assertEqual(409, (await self.request("/daswork/native-process:credential-adoption", value=value))[0])

    async def test_credential_proof_cannot_outlive_concurrent_process_quiesce(self):
        from test_credential import DEPLOYMENT, intent
        process = (await self.observe())["processId"]
        async def adopted(deployment, challenge):
            self.control.snapshot(uuid(), process, uuid())
            return None
        self.app = ProcessIngress(self.normal, self.control, credential_adoption=adopted)
        status, body = await self.request("/daswork/native-process:credential-adoption", value={
            "schemaVersion": 1, "requestId": uuid(), "expectedProcessId": process,
            "deploymentId": DEPLOYMENT, "contentProof": {"keyId": "v1", "intent": intent()},
        })
        self.assertEqual(409, status)
        self.assertEqual({"error": "NATIVE_PROCESS_CONTROL_UNKNOWN"}, body)

    async def test_pinned_litellm_router_exposes_the_same_selected_row_without_inference(self):
        from litellm import Router
        deployment = uuid()
        route = "dw-model-902-r1-p1"
        router = Router(model_list=[{
            "model_name": route,
            "litellm_params": {"model": "openai/gpt-4o-mini", "api_key": "sk-offline-fixture"},
            "model_info": {"id": deployment, "db_model": True, "blocked": False,
                           "dw_contract": "LITELLM_NATIVE_V1", "dw_model_id": "902",
                           "dw_model_revision": "1", "dw_price_revision": "1",
                           "dw_effective_cost_digest": "a" * 64},
        }])
        row = router.get_model_info(deployment)
        self.assertIs(row, router.get_model_list(model_name=route)[0])
        self.assertEqual(deployment, _router_model_adoption(router, deployment)["deploymentId"])

    async def test_model_adoption_does_not_report_after_concurrent_quiesce(self):
        process = (await self.observe())["processId"]
        deployment = uuid()
        async def quiesce_during_read(identity):
            self.control.snapshot(uuid(), process, uuid())
            return {"deploymentId": identity, "route": "dw-model-902-r1-p1",
                    "contractVersion": "LITELLM_NATIVE_V1", "modelId": "902",
                    "modelRevision": "1", "priceRevision": "1",
                    "effectiveCostDigest": "a" * 64}
        self.app = ProcessIngress(self.normal, self.control, quiesce_during_read)
        status, _ = await self.request("/daswork/native-process:model-adoption", value={
            "schemaVersion": 1, "requestId": uuid(), "expectedProcessId": process,
            "deploymentId": deployment,
        })
        self.assertEqual(409, status)
        self.assertEqual("QUIESCING", (await self.observe())["state"])

    async def test_one_way_quiesce_binds_original_process_and_intent(self):
        process = (await self.observe())["processId"]
        self.assertEqual(409, (await self.quiesce(uuid()))[0])
        self.assertEqual("ACCEPTING", (await self.observe())["state"])
        original = uuid()
        status, stopped = await self.quiesce(process, original)
        self.assertEqual(200, status)
        self.assertTrue(stopped["handlerDrained"])
        self.assertEqual("PROCESS_LOCAL_HANDLERS", stopped["scope"])
        self.assertEqual(200, (await self.quiesce(process, original))[0])
        self.assertEqual(409, (await self.quiesce(process))[0])
        self.assertEqual(503, (await self.request("/v1/responses"))[0])
        self.assertEqual(503, (await self.request("/model/new"))[0])
        self.assertEqual(503, (await self.request("/key/generate"))[0])
        self.assertEqual(503, (await self.request("/key/update"))[0])
        self.assertEqual(503, (await self.request("/team/update"))[0])
        self.assertEqual(503, (await self.request("/credentials"))[0])
        self.assertEqual(200, (await self.request("/model/info", "GET"))[0])
        self.assertEqual(200, (await self.request("/spend/logs/v2", "GET"))[0])
        self.assertEqual(200, (await self.request("/model/delete"))[0])
        self.assertEqual(200, (await self.request("/key/block"))[0])
        self.assertEqual(200, (await self.request("/credentials/dw-provider-42-c8", "DELETE"))[0])
        self.assertEqual(original, (await self.observe())["quiesceId"])

    async def test_team_permission_update_requires_private_key_and_accepting_process(self):
        self.assertEqual(200, (await self.request("/team/update", value={"team_id": "dw-team", "blocked": True}))[0])
        self.assertEqual([("POST", "/team/update")], self.calls)
        for method, path, key in (("POST", "/team/update", None), ("POST", "/team/update", "sk-wrong"),
                                  ("PATCH", "/team/update", KEY), ("POST", "/team/unblock", KEY)):
            self.assertNotEqual(200, (await self.request(path, method, key=key))[0])
        self.assertEqual([("POST", "/team/update")], self.calls)

    async def test_live_stream_and_original_create_are_counted_until_handler_returns(self):
        entered = asyncio.Queue()
        release = asyncio.Event()
        async def delayed(scope, receive, send):
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"keepalive", "more_body": True})
            await entered.put(scope["path"])
            await release.wait()
            await send({"type": "http.response.body", "body": b"end"})
        self.native = delayed
        requests = [asyncio.create_task(self.request(path)) for path in ("/responses", "/model/new")]
        try:
            await entered.get()
            await entered.get()
            live = await self.observe()
            self.assertEqual(2, live["activeNativeHandlers"])
            _, stopped = await self.quiesce(live["processId"])
            self.assertFalse(stopped["handlerDrained"])
            self.assertEqual(503, (await self.request("/responses"))[0])
            release.set()
            await asyncio.gather(*requests)
            done = await self.observe()
            self.assertEqual(0, done["activeNativeHandlers"])
            self.assertTrue(done["handlerDrained"])
        finally:
            release.set()
            await asyncio.gather(*requests, return_exceptions=True)

    async def test_disconnect_cancellation_and_incomplete_response_retain_unknown(self):
        async def broken(scope, receive, send):
            raise ConnectionError("explicit fixture")
        self.native = broken
        with self.assertRaises(ConnectionError):
            await self.request("/responses")
        async def cancelled(scope, receive, send):
            raise asyncio.CancelledError()
        self.native = cancelled
        with self.assertRaises(asyncio.CancelledError):
            await self.request("/model/new")
        async def unfinished(scope, receive, send):
            await send({"type": "http.response.start", "status": 200, "headers": []})
        self.native = unfinished
        await self.request("/responses")
        self.native = self.normal
        await self.request("/responses")
        status = await self.observe()
        self.assertEqual(0, status["activeNativeHandlers"])
        self.assertEqual(3, status["uncertainNativeHandlers"])
        _, stopped = await self.quiesce(status["processId"])
        self.assertFalse(stopped["handlerDrained"])
        await self.quiesce(status["processId"], stopped["quiesceId"])
        self.assertEqual(3, (await self.observe())["uncertainNativeHandlers"])

    async def test_native_background_cleanup_is_included_after_final_response_body(self):
        body_sent, release = asyncio.Event(), asyncio.Event()
        async def background(scope, receive, send):
            await self.normal(scope, receive, send)
            body_sent.set()
            await release.wait()
        self.native = background
        task = asyncio.create_task(self.request("/responses"))
        try:
            await body_sent.wait()
            status = await self.observe()
            _, stopped = await self.quiesce(status["processId"])
            self.assertEqual(1, stopped["activeNativeHandlers"])
            self.assertFalse(stopped["handlerDrained"])
            release.set()
            await task
            self.assertTrue((await self.observe())["handlerDrained"])
        finally:
            release.set()
            await asyncio.gather(task, return_exceptions=True)

    async def test_all_other_inference_and_async_entrypoints_are_closed_before_native(self):
        for method, path in (("POST", "/chat/completions"), ("POST", "/v1/chat/completions"), ("POST", "/completions"),
            ("POST", "/embeddings"), ("POST", "/batches"), ("POST", "/v1/responses/"), ("GET", "/responses/previous"),
            ("DELETE", "/responses/previous"), ("GET", "/model/health"),
            ("POST", "/model/test"), ("POST", "/agents"), ("POST", "/files"), ("GET", "/docs")):
            self.assertEqual(404, (await self.request(path, method))[0], (method, path))
        self.assertEqual([], self.calls)
        messages = []
        async def send(message):
            messages.append(message)
        await self.app({"type": "websocket", "path": "/v1/realtime"}, None, send)
        self.assertEqual([{"type": "websocket.close", "code": 1008}], messages)

    async def test_fixed_management_contracts_still_reach_native_auth(self):
        for method, path in READS | WRITES | {("GET", "/credentials/by_name/dw-provider-42-c8"), ("DELETE", "/credentials/dw-provider-42-c8")}:
            self.assertEqual(200, (await self.request(path, method))[0], (method, path))
        self.assertEqual(len(READS | WRITES) + 2, len(self.calls))

    async def test_direct_credentials_use_exact_native_routes_and_keep_native_auth(self):
        async def native(scope, receive, send):
            authorized = (b"authorization", ("Bearer " + KEY).encode()) in scope["headers"]
            await send({"type": "http.response.start", "status": 200 if authorized else 401, "headers": []})
            await send({"type": "http.response.body", "body": b"native"})
        self.native = native
        for suffix in ("managed", "c8"):
            for method, path in (("PATCH", "/credentials/dw-provider-42-" + suffix),
                                 ("GET", "/credentials/by_name/dw-provider-42-" + suffix)):
                self.assertEqual(200, (await self.request(path, method))[0])
                self.assertEqual(401, (await self.request(path, method, key="sk-wrong"))[0])
        self.assertEqual(8, len(self.calls))
        for path in ("/credentials/dw-provider-0-managed", "/credentials/dw-provider-42-c0",
                     "/credentials/dw-provider-42-managed/", "/credentials/dw-provider-42-managed/other",
                     "/credentials/other", "/credentials/dw-provider-42-MANAGED"):
            self.assertEqual(404, (await self.request(path, "PATCH"))[0])
        self.assertEqual(404, (await self.request("/credentials/dw-provider-42-managed", "PUT"))[0])
        self.assertEqual(404, (await self.request("/credentials/dw-provider-42-managed", "DELETE"))[0])
        self.assertEqual(8, len(self.calls))

    async def test_model_patch_is_private_uses_exact_uuid_path_and_preserves_native_rejection(self):
        async def native(scope, receive, send):
            authorized = (b"authorization", ("Bearer " + KEY).encode()) in scope["headers"]
            await send({"type": "http.response.start", "status": 200 if authorized else 401, "headers": []})
            await send({"type": "http.response.body", "body": b"native"})
        self.native = native
        path = "/model/" + uuid() + "/update"
        self.assertEqual(200, (await self.request(path, "PATCH"))[0])
        self.assertEqual(401, (await self.request(path, "PATCH", key="sk-wrong"))[0])
        for method, wrong in (("POST", path), ("PUT", path), ("PATCH", path + "/"),
                              ("PATCH", "/model/not-a-uuid/update"), ("PATCH", "/model/update")):
            self.assertEqual(404, (await self.request(wrong, method))[0])
        self.assertEqual(1, len(self.calls))
        async def native_reject(scope, receive, send):
            await send({"type": "http.response.start", "status": 403, "headers": []})
            await send({"type": "http.response.body", "body": b"native authorization rejected"})
        self.native = native_reject
        self.assertEqual(403, (await self.request(path, "PATCH"))[0])
        self.assertEqual(2, len(self.calls))
        await self.quiesce((await self.observe())["processId"])
        self.assertEqual(503, (await self.request(path, "PATCH"))[0])
        self.assertEqual(2, len(self.calls))

    async def test_direct_credential_update_stops_on_quiesce_while_observation_remains_read_only(self):
        await self.quiesce((await self.observe())["processId"])
        self.assertEqual(503, (await self.request("/credentials/dw-provider-42-managed", "PATCH"))[0])
        self.assertEqual(503, (await self.request("/credentials/dw-provider-42-c8", "PATCH"))[0])
        self.assertEqual(200, (await self.request("/credentials/by_name/dw-provider-42-managed", "GET"))[0])
        self.assertEqual([("GET", "/credentials/by_name/dw-provider-42-managed")], self.calls)

    async def test_organization_budget_update_uses_pinned_patch_and_native_authorization(self):
        path = "/organization/update"
        async def native(scope, receive, send):
            authorized = (b"authorization", ("Bearer " + KEY).encode()) in scope["headers"]
            await send({"type": "http.response.start", "status": 200 if authorized else 401, "headers": []})
            await send({"type": "http.response.body", "body": b"native"})
        self.native = native
        self.assertEqual(200, (await self.request(path, "PATCH"))[0])
        self.assertEqual(401, (await self.request(path, "PATCH", key="sk-wrong"))[0])
        self.assertEqual([("PATCH", path), ("PATCH", path)], self.calls)
        for method, alias in (("POST", path), ("PUT", path), ("PATCH", path + "/")):
            self.assertEqual(404, (await self.request(alias, method))[0])
        self.assertEqual(2, len(self.calls))
        await self.quiesce((await self.observe())["processId"])
        self.assertEqual(503, (await self.request(path, "PATCH"))[0])
        self.assertEqual(2, len(self.calls))

    async def test_spend_v2_is_an_exact_read_only_management_route(self):
        query = b"api_key=" + b"a" * 64 + b"&request_id=native-call&page=1&page_size=2"
        seen = []
        async def native(scope, receive, send):
            seen.append((scope["method"], scope["path"], scope.get("query_string")))
            await self.normal(scope, receive, send)
        self.native = native
        self.assertEqual(200, (await self.request("/spend/logs/v2", "GET", query_string=query))[0])
        self.assertEqual([("GET", "/spend/logs/v2", query)], seen)
        for headers in ([], [(b"authorization", b"Bearer sk-wrong")],
                        [(b"authorization", ("Bearer " + KEY).encode())] * 2):
            self.assertEqual(401, (await self.request("/spend/logs/v2", "GET", headers=headers,
                                                    query_string=query))[0])
        self.assertEqual([("GET", "/spend/logs/v2", query)], seen)
        for method, path in (("POST", "/spend/logs/v2"), ("GET", "/spend/logs"),
                             ("GET", "/spend/logs/ui"), ("GET", "/spend/logs/v2/")):
            self.assertEqual(404, (await self.request(path, method))[0], (method, path))
        self.assertEqual([("GET", "/spend/logs/v2", query)], seen)

    async def test_daily_statistics_and_csv_require_master_preserve_query_and_native_denial(self):
        seen = []
        async def denied(scope, receive, send):
            seen.append((scope["method"], scope["path"], scope["query_string"]))
            await send({"type": "http.response.start", "status": 403, "headers": []})
            await send({"type": "http.response.body", "body": b"native scope denied"})
        self.app = ProcessIngress(denied, self.control)
        paths = ("/organization/daily/activity/aggregated", "/tag/daily/activity", "/organization/daily/activity/export")
        query = b"start_date=2026-11-30&end_date=2026-12-01&organization_ids=dw-business"
        for path in paths:
            for headers in ([], [(b"authorization", b"Bearer sk-wrong")],
                            [(b"authorization", ("Bearer " + KEY).encode())] * 2):
                self.assertEqual(401, (await self.request(path, "GET", headers=headers, query_string=query))[0])
            self.assertEqual((403, b"native scope denied"), await self.request(path, "GET", query_string=query))
            for method, alias in (("POST", path), ("GET", path + "/"), ("GET", path + "/keys")):
                self.assertEqual(404, (await self.request(alias, method, query_string=query))[0])
        self.assertEqual([("GET", path, query) for path in paths], seen)
        self.assertEqual(0, self.control.snapshot(uuid())["activeNativeHandlers"])

    async def test_cost_reload_requires_master_and_accepting_process_and_preserves_native_auth(self):
        path = "/reload/model_cost_map"
        for headers in ([], [(b"authorization", b"Bearer sk-wrong")],
                        [(b"authorization", ("Bearer " + KEY).encode())] * 2):
            self.assertEqual(401, (await self.request(path, headers=headers))[0])
        self.assertEqual([], self.calls)
        for method, alias in (("GET", path), ("POST", path + "/"), ("POST", "/reload/model_cost_map/extra")):
            self.assertEqual(404, (await self.request(alias, method))[0])
        self.assertEqual(200, (await self.request(path))[0])
        self.assertEqual([("POST", path)], self.calls)
        process = (await self.observe())["processId"]
        await self.quiesce(process)
        self.assertEqual(503, (await self.request(path))[0])
        self.assertEqual([("POST", path)], self.calls)

    async def test_aliases_mounts_and_wrong_methods_do_not_reach_native(self):
        self.assertEqual(404, (await self.request("/v1/responses", raw_path=b"/v1/%72esponses"))[0])
        self.assertEqual(404, (await self.request("/v1/responses", root_path="/mounted"))[0])
        self.assertEqual(404, (await self.request("/v1/responses", method="PUT"))[0])
        self.assertEqual([], self.calls)

    async def test_control_requires_exact_master_header_and_strict_bounded_intent(self):
        path = "/daswork/native-process:observe"
        value = {"schemaVersion": 1, "requestId": uuid()}
        for headers in ([], [(b"authorization", b"Bearer sk-wrong")], [(b"authorization", ("Bearer " + KEY).encode())] * 2,
            [(b"authorization", ("Bearer " + KEY).encode()), (b"x-api-key", b"untrusted")]):
            self.assertEqual(401, (await self.request(path, value=value, headers=headers))[0])
        for bad in ({**value, "schemaVersion": True}, {**value, "requestId": "not-a-uuid"}, {**value, "resume": True}, {**value, "secret": "x" * 2048}):
            self.assertEqual(409, (await self.request(path, value=bad))[0])
        self.assertEqual(400, (await self.request(path, "GET", value=value))[0])
        self.assertEqual(400, (await self.request(path, value=value, query_string=b"resume=true"))[0])
        self.assertEqual("ACCEPTING", (await self.observe())["state"])
        self.assertEqual([], self.calls)

    async def test_different_workers_and_restart_never_share_identity_or_quiescence(self):
        first = await self.observe()
        _, stopped = await self.quiesce(first["processId"])
        replacement = ProcessControl()
        replacement.start(KEY)
        self.control = replacement
        self.app = ProcessIngress(self.normal, replacement)
        second = await self.observe()
        self.assertNotEqual(first["processId"], second["processId"])
        self.assertIsNone(second["quiesceId"])
        self.assertFalse(second["handlerDrained"])
        self.assertEqual(409, (await self.quiesce(first["processId"], stopped["quiesceId"]))[0])

    async def test_inherited_pre_fork_state_cannot_authorize_child_worker(self):
        with patch("daswork_native_policy.process.os.getpid", return_value=-1):
            self.assertEqual(401, (await self.request("/daswork/native-process:observe", value={"schemaVersion": 1, "requestId": uuid()}))[0])
            self.assertEqual(503, (await self.request("/responses"))[0])
        self.assertEqual([], self.calls)

    async def test_stopped_process_cannot_reopen_or_claim_drained(self):
        process = (await self.observe())["processId"]
        await self.quiesce(process)
        self.control.stop()
        self.assertEqual(503, (await self.request("/responses"))[0])
        self.assertFalse((await self.observe())["handlerDrained"])
        self.assertEqual(409, (await self.quiesce(process))[0])

    async def test_background_is_rejected_before_business_observation_or_dispatch(self):
        class Admission(AdmissionFixture):
            def __init__(self):
                super().__init__()
                self.observations = 0
            async def observe(self, *args):
                self.observations += 1
        admission = Admission()
        policy = NativePolicy(DenialFixture(), admission)
        async def run():
            for background in (True, "true", 1, None):
                with self.assertRaises(HTTPException) as failure:
                    await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {"background": background}, "responses")
                self.assertEqual("NATIVE_BACKGROUND_NOT_SUPPORTED", failure.exception.detail)
                with self.assertRaises(HTTPException):
                    await policy.async_pre_call_deployment_hook({"background": background}, "responses")
            await policy.async_pre_call_hook(SimpleNamespace(api_key=FINGERPRINT), None, {"background": False}, "responses")
        await captured(run)
        self.assertEqual(1, admission.observations)
        self.assertEqual(0, admission.claims)

    async def test_duplicate_json_fragment_exhaustion_and_slow_body_do_not_change_state(self):
        for body in (b'{"schemaVersion":1,"schemaVersion":1,"requestId":"' + uuid().encode() + b'"}',
            b'{"schemaVersion":1,"requestId":NaN}', b'\xff'):
            messages = []
            async def receive():
                return {"type": "http.request", "body": body}
            async def send(message):
                messages.append(message)
            await self.app({"type": "http", "method": "POST", "path": "/daswork/native-process:observe", "headers": [(b"authorization", ("Bearer " + KEY).encode())]}, receive, send)
            self.assertEqual(409, messages[0]["status"])
        for slow in (False, True):
            messages = []
            async def receive():
                if slow:
                    await asyncio.Event().wait()
                return {"type": "http.request", "body": b"", "more_body": True}
            await asyncio.wait_for(self.app({"type": "http", "method": "POST", "path": "/daswork/native-process:quiesce", "headers": [(b"authorization", ("Bearer " + KEY).encode())]}, receive, send), 3)
            self.assertEqual(409, messages[0]["status"])
        self.assertEqual("ACCEPTING", (await self.observe())["state"])

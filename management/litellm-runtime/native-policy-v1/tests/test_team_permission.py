"""Owned original-handler recovery; native handlers are explicit fixtures here."""
import asyncio
import hashlib
import json
import unittest
from uuid import uuid4

from daswork_native_policy.process import ProcessControl, ProcessIngress
from daswork_native_policy.team_permission import PREFIX, AUTH_PROFILE, AUTH_SOURCES, TeamPermissionWrites

KEY = "sk-explicit-team-write-fixture-0123456789"


class TeamPermissionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.control = ProcessControl()
        self.control.start(KEY)
        self.process = self.control.snapshot(str(uuid4()))["processId"]
        self.calls = []
        self.native = self.normal

        async def app(scope, receive, send):
            self.calls.append((scope["method"], scope["path"], scope.get("headers"), await receive()))
            await self.native(scope, receive, send)

        self.downstream = app
        self.app = ProcessIngress(app, self.control, team_permission_writes=True)
        self.value = {"schemaVersion": 1, "requestId": str(uuid4()), "expectedProcessId": self.process,
                      "intentId": str(uuid4()), "sendToken": str(uuid4()),
                      "scope": {"teamId": "dw-team", "organizationId": "dw-org", "routes": ["dw-model-42-r3-p2"]}}

    async def normal(self, scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b'{"team_id":"dw-team"}'})

    async def request(self, action, value=None, key=KEY, send_failure=False, **extra):
        messages = []

        async def receive():
            return {"type": "http.request", "body": json.dumps(self.value if value is None else value).encode()}

        async def send(message):
            if send_failure:
                raise ConnectionError("explicit lost caller response")
            messages.append(message)

        scope = {"type": "http", "method": "POST", "path": PREFIX + action,
                 "headers": [(b"authorization", ("Bearer " + key).encode())] if key else [], **extra}
        await self.app(scope, receive, send)
        return messages[0]["status"], json.loads(b"".join(m.get("body", b"") for m in messages))

    async def test_ready_is_private_and_disabled_extension_never_falls_back(self):
        ready = {"schemaVersion": 1, "requestId": str(uuid4())}
        status, result = await self.request(":ready", ready)
        self.assertEqual(200, status)
        self.assertEqual(self.process, result["processId"])
        self.assertEqual("READY", result["state"])
        self.assertEqual(401, (await self.request(":ready", ready, key="wrong"))[0])
        self.app = ProcessIngress(self.downstream, self.control)
        self.assertEqual(409, (await self.request(":ready", ready))[0])
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual([], self.calls)

    async def test_write_runs_native_auth_path_once_and_query_recovers_original_result(self):
        status, result = await self.request(":write")
        self.assertEqual(200, status)
        self.assertEqual("SUCCEEDED", result["state"])
        self.assertEqual(200, result["nativeStatus"])
        self.assertEqual(1, len(self.calls))
        method, path, headers, body = self.calls[0]
        self.assertEqual(("POST", "/team/update"), (method, path))
        self.assertIn((b"authorization", ("Bearer " + KEY).encode()), headers)
        self.assertEqual({"team_id": "dw-team", "blocked": False, "models": ["dw-model-42-r3-p2"]}, json.loads(body["body"]))
        expected = hashlib.sha256(json.dumps(self.value["scope"], sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        self.assertEqual(expected, result["scopeDigest"])
        for _ in range(3):
            self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
            self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual(1, len(self.calls))
        self.assertNotIn(KEY, json.dumps(result))

    async def test_empty_projection_omits_unrestricted_models(self):
        self.value["scope"]["routes"] = []
        self.assertEqual("SUCCEEDED", (await self.request(":write"))[1]["state"])
        self.assertEqual({"team_id": "dw-team", "blocked": True}, json.loads(self.calls[0][3]["body"]))

    async def test_stable_and_imported_routes_preserve_auth_and_single_original_handler(self):
        routes = ["dw-model-11-r1-p2", "dw-model-42"]
        self.value["scope"]["routes"] = routes
        self.assertEqual(401, (await self.request(":write", key="wrong"))[0])
        self.assertEqual([], self.calls)
        status, result = await self.request(":write")
        self.assertEqual((200, "SUCCEEDED"), (status, result["state"]))
        method, path, headers, body = self.calls[0]
        self.assertEqual(("POST", "/team/update"), (method, path))
        self.assertIn((b"authorization", ("Bearer " + KEY).encode()), headers)
        self.assertEqual({"team_id": "dw-team", "blocked": False, "models": routes}, json.loads(body["body"]))
        self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual(1, len(self.calls))

    async def team_read(self, **changes):
        value = {k: self.value[k] for k in ("schemaVersion", "requestId", "expectedProcessId")}
        value.update({"teamId": "dw-team", "organizationId": "dw-org", **changes})
        return await self.request(":read", value)

    async def native_team_info(self, scope, receive, send):
        value = {"team_info": {"team_id": "dw-team", "organization_id": "dw-org", "models": ["dw-model-42-r3-p2"],
                               "blocked": False, "members_with_roles": ["fixture-member"]},
                 "keys": [{"key": "fixture-material-must-never-be-returned"}], "team_model_aliases": {}}
        await send({"type": "http.response.start", "status": 200})
        await send({"type": "http.response.body", "body": json.dumps(value).encode()})

    async def test_process_read_uses_native_get_auth_and_omits_keys_and_members(self):
        self.native = self.native_team_info
        status, result = await self.team_read()
        self.assertEqual(200, status)
        self.assertEqual("DASWORK_NATIVE_TEAM_READ_V1", result["profile"])
        self.assertEqual(self.process, result["processId"])
        self.assertEqual(["dw-model-42-r3-p2"], result["teamInfo"]["models"])
        self.assertNotIn("fixture-material", json.dumps(result))
        self.assertNotIn("fixture-member", json.dumps(result))
        self.assertEqual(("GET", "/team/info"), self.calls[0][:2])
        self.assertIn((b"authorization", ("Bearer " + KEY).encode()), self.calls[0][2])
        self.assertEqual(b"", self.calls[0][3]["body"])
        self.assertEqual({}, self.app._team_permission._records)

    async def test_process_read_rejects_old_identity_after_restart_before_native_get(self):
        self.native = self.native_team_info
        replacement = ProcessControl()
        replacement.start(KEY)
        self.app = ProcessIngress(self.downstream, replacement, team_permission_writes=True)
        self.assertEqual(409, (await self.team_read())[0])
        self.assertEqual([], self.calls)
        current = replacement.snapshot(str(uuid4()))["processId"]
        self.assertEqual(current, (await self.team_read(expectedProcessId=current))[1]["processId"])

    async def test_process_read_wrong_owner_invalid_contract_and_native_errors_fail_closed(self):
        self.native = self.native_team_info
        for changes in ({"organizationId": "other"}, {"teamId": "other"}, {"schemaVersion": True},
                        {"extra": True}, {"teamId": "../team"}):
            self.assertEqual(409, (await self.team_read(**changes))[0])
        self.native = self.normal
        self.assertEqual(409, (await self.team_read())[0])
        self.assertEqual({}, self.app._team_permission._records)

    async def test_process_read_requires_management_key_and_accepting_state(self):
        value = {k: self.value[k] for k in ("schemaVersion", "requestId", "expectedProcessId")}
        value.update({"teamId": "dw-team", "organizationId": "dw-org"})
        self.assertEqual(401, (await self.request(":read", value, key="wrong"))[0])
        self.control.snapshot(str(uuid4()), quiesce=str(uuid4()))
        self.assertEqual(409, (await self.team_read())[0])
        self.assertEqual([], self.calls)

    async def test_socket_reply_loss_keeps_success_for_original_query(self):
        with self.assertRaises(ConnectionError):
            await self.request(":write", send_failure=True)
        self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
        self.assertEqual(1, len(self.calls))

    def authentication_fixture(self, getter=None):
        self.auth_calls = []

        async def cached(team):
            self.auth_calls.append(team)
            return {"team_id": team, "organization_id": "dw-org", "models": ["dw-model-42-r3-p2"],
                    "blocked": False, "members_with_roles": ["private-member"], "keys": ["private-material"]}

        self.app = ProcessIngress(self.downstream, self.control, team_permission_writes=True, team_auth_object=getter or cached)
        return {"schemaVersion": 1, "requestId": str(uuid4()), "expectedProcessId": self.process,
                "teamId": "dw-team", "organizationId": "dw-org"}

    async def test_authentication_object_returns_cache_snapshot_without_native_management_dispatch_or_secrets(self):
        value = self.authentication_fixture()
        status, result = await self.request(":auth-object", value)
        self.assertEqual(200, status)
        self.assertEqual(AUTH_PROFILE, result["profile"])
        self.assertEqual(AUTH_SOURCES, result["nativeSources"])
        self.assertEqual(self.process, result["processId"])
        self.assertEqual(["dw-model-42-r3-p2"], result["teamInfo"]["models"])
        self.assertEqual(["dw-team"], self.auth_calls)
        self.assertNotIn("private-", json.dumps(result))
        self.assertEqual([], self.calls)
        self.assertEqual({}, self.app._team_permission._records)
        self.assertEqual(0, self.control.snapshot(str(uuid4()))["uncertainNativeHandlers"])

    async def test_authentication_object_private_contract_process_and_accepting_checks_precede_getter(self):
        value = self.authentication_fixture()
        self.assertEqual(401, (await self.request(":auth-object", value, key="wrong"))[0])
        for change in ({"schemaVersion": True}, {"extra": True}, {"expectedProcessId": str(uuid4())}, {"teamId": "../team"}):
            self.assertEqual(409, (await self.request(":auth-object", {**value, **change}))[0])
        self.control.snapshot(str(uuid4()), quiesce=str(uuid4()))
        self.assertEqual(409, (await self.request(":auth-object", value))[0])
        self.assertEqual([], self.auth_calls)
        self.assertEqual([], self.calls)

    async def test_authentication_object_missing_capability_never_falls_back_to_management_read(self):
        value = self.authentication_fixture()
        self.app = ProcessIngress(self.downstream, self.control, team_permission_writes=True)
        self.assertEqual(409, (await self.request(":auth-object", value))[0])
        self.assertEqual([], self.calls)

    async def test_authentication_object_wrong_owner_failure_or_quiesce_during_getter_cannot_confirm(self):
        async def foreign(team):
            return {"team_id": team, "organization_id": "foreign"}

        async def failed(team):
            raise RuntimeError("private-source-error")

        async def quiesced(team):
            self.control.snapshot(str(uuid4()), quiesce=str(uuid4()))
            return {"team_id": team, "organization_id": "dw-org"}

        for getter in (foreign, failed, quiesced):
            value = self.authentication_fixture(getter)
            status, result = await self.request(":auth-object", value)
            self.assertEqual(409, status)
            self.assertNotIn("private-source-error", json.dumps(result))
            self.assertEqual({}, self.app._team_permission._records)
        self.assertEqual([], self.calls)

    async def test_authentication_object_timeout_cancels_getter_and_releases_inflight_accounting(self):
        cancelled = asyncio.Event()

        async def blocked(team):
            try:
                await asyncio.Future()
            finally:
                cancelled.set()

        value = self.authentication_fixture(blocked)
        self.assertEqual(409, (await asyncio.wait_for(self.request(":auth-object", value), 3))[0])
        self.assertTrue(cancelled.is_set())
        state = self.control.snapshot(str(uuid4()))
        self.assertEqual(0, state["activeNativeHandlers"])
        self.assertEqual(1, state["uncertainNativeHandlers"])

    async def test_last_body_alone_is_not_a_completed_handler_result(self):
        sent, release = asyncio.Event(), asyncio.Event()

        async def delayed(scope, receive, send):
            await self.normal(scope, receive, send)
            sent.set()
            await release.wait()

        self.native = delayed
        task = asyncio.create_task(self.request(":write"))
        try:
            await asyncio.wait_for(sent.wait(), 2)
            self.assertEqual("RUNNING", (await self.request(":observe"))[1]["state"])
            self.assertEqual(409, (await self.request(":write"))[0])
        finally:
            release.set()
        self.assertEqual("SUCCEEDED", (await task)[1]["state"])
        self.assertEqual(1, len(self.calls))

    async def test_cancelled_native_handler_never_becomes_recovered_success(self):
        started = asyncio.Event()

        async def blocked(scope, receive, send):
            started.set()
            await asyncio.Future()

        self.native = blocked
        task = asyncio.create_task(self.request(":write"))
        await asyncio.wait_for(started.wait(), 2)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertEqual("UNKNOWN", (await self.request(":observe"))[1]["state"])
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual(1, self.control.snapshot(str(uuid4()))["uncertainNativeHandlers"])

    async def test_failed_or_invalid_native_results_stay_unknown(self):
        for code, body in [(500, b'{}'), (200, b'[]'), (200, b'bad-json'), (200, b'{"a":1,"a":2}')]:
            self.value["intentId"] = str(uuid4())

            async def failed(scope, receive, send):
                await send({"type": "http.response.start", "status": code})
                await send({"type": "http.response.body", "body": body})

            self.native = failed
            await self.request(":write")
            self.assertEqual("UNKNOWN", (await self.request(":observe"))[1]["state"])

    async def test_wrong_process_identity_token_or_scope_cannot_reuse_result(self):
        await self.request(":write")
        for change in ({"expectedProcessId": str(uuid4())}, {"sendToken": str(uuid4())},
                       {"scope": {**self.value["scope"], "routes": []}}):
            changed = {**self.value, **change}
            self.assertEqual(409, (await self.request(":observe", changed))[0])
            self.assertEqual(409, (await self.request(":write", changed))[0])
        self.assertEqual(1, len(self.calls))

    async def test_absence_or_new_process_does_not_prove_old_request_was_not_sent(self):
        self.assertEqual("NOT_FOUND", (await self.request(":observe"))[1]["state"])
        await self.request(":write")
        replacement = ProcessControl()
        replacement.start(KEY)
        self.app = ProcessIngress(self.downstream, replacement, team_permission_writes=True)
        self.assertEqual(409, (await self.request(":observe"))[0])
        self.assertEqual(1, len(self.calls))

    async def test_capacity_rejects_new_writes_without_evicting_original_results(self):
        self.app._team_permission = TeamPermissionWrites(self.downstream, self.control, capacity=1)
        await self.request(":write")
        changed = {**self.value, "intentId": str(uuid4())}
        self.assertEqual(409, (await self.request(":write", changed))[0])
        self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
        self.assertEqual(1, len(self.calls))

    async def test_invalid_contract_query_alias_or_unmanaged_routes_never_reach_native(self):
        for change in ({"schemaVersion": True}, {"extra": True}, {"intentId": "bad"},
                       {"scope": {**self.value["scope"], "routes": ["*"]}},
                       {"scope": {**self.value["scope"], "routes": ["dw-model-42-r3-p2"] * 2}}):
            self.assertEqual(409, (await self.request(":write", {**self.value, **change}))[0])
        self.assertEqual(409, (await self.request(":write", query_string=b"x=1"))[0])
        self.assertEqual(404, (await self.request(":write", raw_path=b"/daswork/native-team-permission%3awrite"))[0])
        self.assertEqual([], self.calls)

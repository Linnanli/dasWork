"""ASGI management boundary fixtures; no claim of enterprise Key/DB/cache acceptance."""
import asyncio
import copy
import hashlib
import json
import unittest
from uuid import uuid4

from daswork_native_policy.process import ProcessControl, ProcessIngress
from daswork_native_policy.key_permission import PREFIX, PROFILE

KEY = "sk-explicit-key-write-fixture-0123456789"


class SessionKeyPermissionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.control = ProcessControl()
        self.control.start(KEY)
        self.process = self.control.snapshot(str(uuid4()))["processId"]
        self.calls = []
        self.paths = []
        self.member_calls = []
        self.members = []
        self.current_team = "dw-team"
        self.current_models = []
        self.current_blocked = False
        self.restrict_status = 200
        self.restrict_wait = None
        self.enforce_team_models = False
        self.member_status = 200
        self.member_wait = None
        self.status = 200
        self.wait = None

        async def native(scope, receive, send):
            self.paths.append(scope["path"])
            raw = (await receive())["body"]
            body = json.loads(raw) if (b"content-type", b"application/json") in scope["headers"] else None
            status = 200
            if scope["path"] == "/key/list":
                value = {"current_page": 1, "total_count": 1, "keys": [{"token": self.value["scope"]["key"],
                    "org_id": "dw-org", "team_id": self.current_team, "user_id": "dw-user",
                    "models": copy.deepcopy(self.current_models),
                    "key_alias": "dw-session-" + self.value["scope"]["metadata"]["dw_session_ref"]}]}
            elif scope["path"] == "/team/info":
                value = {"team_info": {"team_id": "dw-team", "organization_id": "dw-org",
                                       "members_with_roles": copy.deepcopy(self.members)}}
            elif scope["path"] == "/team/member_add":
                self.member_calls.append((scope, body))
                status = self.member_status
                if status == 200:
                    self.members.append(body["member"])
                if self.member_wait is not None:
                    await self.member_wait.wait()
                value = {"fixture": "no-secret"}
            else:
                self.calls.append((scope, body))
                if self.wait is not None:
                    await self.wait.wait()
                if set(body) == {"key", "models", "blocked"}:
                    if self.restrict_wait is not None:
                        await self.restrict_wait.wait()
                    status = self.restrict_status
                else:
                    status = self.status
                    if self.enforce_team_models and body["team_id"] != self.current_team \
                            and any(model not in body["models"] for model in self.current_models):
                        status = 403
                if status == 200:
                    self.current_models = copy.deepcopy(body["models"])
                    self.current_blocked = body["blocked"]
                    self.current_team = body.get("team_id", self.current_team)
                value = {"fixture": "no-secret"}
            await send({"type": "http.response.start", "status": status})
            await send({"type": "http.response.body", "body": json.dumps(value).encode()})

        self.native = native
        self.app = ProcessIngress(native, self.control, key_permission_writes=True)
        tags = ["dw-tag-root", "dw-tag-child"]
        self.value = {"schemaVersion": 1, "requestId": str(uuid4()), "expectedProcessId": self.process,
                      "intentId": str(uuid4()), "sendToken": str(uuid4()), "scope": {
                          "key": "a" * 64, "models": ["dw-model-42-r3-p2"], "blocked": False,
                          "team_id": "dw-team", "organization_id": "dw-org", "tags": tags,
                          "metadata": {"dw_contract": "LITELLM_SESSION_V1", "dw_session_ref": str(uuid4()),
                                       "dw_organization_version": 2, "dw_policy_epoch": 3, "tags": tags}}}

    async def request(self, action, value=None, key=KEY, lost=False):
        messages = []

        async def receive():
            return {"type": "http.request", "body": json.dumps(value or self.value).encode()}

        async def send(message):
            if lost:
                raise ConnectionError("explicit socket response loss")
            messages.append(message)

        await self.app({"type": "http", "method": "POST", "path": PREFIX + action,
                        "headers": [(b"authorization", ("Bearer " + key).encode())]}, receive, send)
        return messages[0]["status"], json.loads(b"".join(m.get("body", b"") for m in messages))

    async def test_native_key_update_preserves_auth_and_exact_payload_without_expiry_or_replacement(self):
        status, receipt = await self.request(":write")
        self.assertEqual((200, PROFILE, "SUCCEEDED", 200), (status, receipt["profile"], receipt["state"], receipt["nativeStatus"]))
        scope, body = self.calls[0]
        self.assertEqual("/key/update", scope["path"])
        self.assertIn((b"authorization", ("Bearer " + KEY).encode()), scope["headers"])
        self.assertEqual(self.value["scope"], body)
        digest = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        self.assertEqual(digest, receipt["scopeDigest"])
        self.assertNotIn("a" * 64, json.dumps(receipt))
        self.assertNotIn(KEY, json.dumps(receipt))
        self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual(1, len(self.calls))

    async def test_response_loss_still_queries_original_success_without_second_write(self):
        with self.assertRaises(ConnectionError):
            await self.request(":write", lost=True)
        self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
        self.assertEqual(1, len(self.calls))

    async def test_team_transfer_confirms_new_membership_before_original_key_update(self):
        self.current_team = "dw-old-team"
        status, receipt = await self.request(":write")
        self.assertEqual((200, "SUCCEEDED"), (status, receipt["state"]))
        self.assertEqual(["/key/list", "/team/info", "/team/member_add", "/team/info", "/key/update"], self.paths)
        scope, member = self.member_calls[0]
        self.assertIn((b"authorization", ("Bearer " + KEY).encode()), scope["headers"])
        self.assertEqual({"team_id": "dw-team", "member": {"role": "user", "user_id": "dw-user"}}, member)
        self.assertEqual(self.value["scope"], self.calls[0][1])
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
        self.assertEqual(1, len(self.member_calls))
        self.assertEqual(1, len(self.calls))

    async def test_existing_membership_and_manual_retry_after_known_key_rejection_do_not_add_twice(self):
        self.current_team = "dw-old-team"
        self.status = 403
        self.assertEqual("REJECTED", (await self.request(":write"))[1]["state"])
        self.assertEqual(1, len(self.member_calls))
        self.value.update(intentId=str(uuid4()), sendToken=str(uuid4()))
        self.status = 200
        self.assertEqual("SUCCEEDED", (await self.request(":write"))[1]["state"])
        self.assertEqual(1, len(self.member_calls))
        self.assertEqual(2, len(self.calls))

    async def test_disjoint_models_transfer_restricts_before_native_team_validation_without_replacement(self):
        self.current_team = "dw-old-team"
        self.current_models = ["dw-model-8"]
        self.enforce_team_models = True
        status, receipt = await self.request(":write")
        self.assertEqual((200, "SUCCEEDED"), (status, receipt["state"]))
        self.assertEqual([
            {"key": self.value["scope"]["key"], "models": [], "blocked": True},
            self.value["scope"],
        ], [body for _, body in self.calls])
        self.assertEqual(self.value["scope"]["models"], self.current_models)
        self.assertFalse(self.current_blocked)
        self.assertEqual(self.value["scope"]["team_id"], self.current_team)
        self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual(2, len(self.calls))
        self.assertTrue(all({"duration", "expires", "new_key", "max_budget"}.isdisjoint(body)
                            for _, body in self.calls))

    async def test_unconfirmed_restriction_never_attempts_team_move_or_retries_original(self):
        for native_status, state in ((403, "REJECTED"), (503, "UNKNOWN")):
            self.current_team, self.current_models = "dw-old-team", ["dw-model-8"]
            self.value.update(intentId=str(uuid4()), sendToken=str(uuid4()))
            self.calls.clear()
            self.restrict_status = native_status
            receipt = (await self.request(":write"))[1]
            self.assertEqual((state, native_status), (receipt["state"], receipt["nativeStatus"]))
            self.assertEqual([{"key": self.value["scope"]["key"], "models": [], "blocked": True}],
                             [body for _, body in self.calls])
            self.assertEqual(state, (await self.request(":observe"))[1]["state"])
            self.assertEqual(409, (await self.request(":write"))[0])
            self.assertEqual(1, len(self.calls))

    async def test_final_rejection_keeps_key_restricted_until_explicit_latest_reconciliation(self):
        self.current_team, self.current_models = "dw-old-team", ["dw-model-8"]
        self.status = 403
        self.assertEqual("REJECTED", (await self.request(":write"))[1]["state"])
        self.assertEqual(([], True, "dw-old-team"),
                         (self.current_models, self.current_blocked, self.current_team))
        self.assertEqual(2, len(self.calls))
        self.assertEqual("REJECTED", (await self.request(":observe"))[1]["state"])
        self.value.update(intentId=str(uuid4()), sendToken=str(uuid4()))
        self.value["scope"]["models"] = ["dw-model-99"]
        self.status = 200
        self.assertEqual("SUCCEEDED", (await self.request(":write"))[1]["state"])
        self.assertEqual(3, len(self.calls))
        self.assertEqual(self.value["scope"], self.calls[-1][1])
        self.assertEqual((["dw-model-99"], False, "dw-team"),
                         (self.current_models, self.current_blocked, self.current_team))
        self.assertEqual(1, len(self.member_calls))

    async def test_cancelled_restriction_keeps_original_unknown_and_does_not_move_team(self):
        self.current_team, self.current_models = "dw-old-team", ["dw-model-8"]
        self.restrict_wait = asyncio.Event()
        task = asyncio.create_task(self.request(":write"))
        try:
            for _ in range(100):
                if self.calls:
                    break
                await asyncio.sleep(0)
            self.assertEqual("RUNNING", (await self.request(":observe"))[1]["state"])
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            self.assertEqual("UNKNOWN", (await self.request(":observe"))[1]["state"])
            self.assertEqual(409, (await self.request(":write"))[0])
            self.assertEqual([{"key": self.value["scope"]["key"], "models": [], "blocked": True}],
                             [body for _, body in self.calls])
            self.assertEqual("dw-old-team", self.current_team)
        finally:
            if not task.done():
                task.cancel()
            self.restrict_wait.set()

    async def test_failed_membership_never_moves_or_replaces_the_key(self):
        self.current_team = "dw-old-team"
        self.member_status = 503
        self.assertEqual("UNKNOWN", (await self.request(":write"))[1]["state"])
        self.assertEqual("UNKNOWN", (await self.request(":observe"))[1]["state"])
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual([], self.calls)
        self.assertEqual(1, len(self.member_calls))

    async def test_cancelled_membership_keeps_original_result_unknown_without_key_update(self):
        self.current_team = "dw-old-team"
        self.member_wait = asyncio.Event()
        task = asyncio.create_task(self.request(":write"))
        try:
            for _ in range(100):
                if self.member_calls:
                    break
                await asyncio.sleep(0)
            self.assertEqual(1, len(self.member_calls))
            self.assertEqual("RUNNING", (await self.request(":observe"))[1]["state"])
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            self.assertEqual("UNKNOWN", (await self.request(":observe"))[1]["state"])
            self.assertEqual(409, (await self.request(":write"))[0])
            self.assertEqual([], self.calls)
        finally:
            if not task.done():
                task.cancel()
            self.member_wait.set()

    async def test_stable_routes_update_the_original_key_with_native_auth_and_no_expiry_fields(self):
        original = copy.deepcopy(self.value["scope"])
        self.value["scope"]["models"] = ["dw-model-11-r1-p2", "dw-model-42"]
        self.assertEqual(401, (await self.request(":write", key="wrong"))[0])
        self.assertEqual([], self.calls)
        status, receipt = await self.request(":write")
        self.assertEqual((200, "SUCCEEDED"), (status, receipt["state"]))
        scope, body = self.calls[0]
        self.assertEqual("/key/update", scope["path"])
        self.assertIn((b"authorization", ("Bearer " + KEY).encode()), scope["headers"])
        self.assertEqual(self.value["scope"], body)
        self.assertEqual(original["key"], body["key"])
        self.assertEqual(original["metadata"], body["metadata"])
        self.assertTrue({"duration", "expires", "new_key", "max_budget"}.isdisjoint(body))
        self.assertEqual("SUCCEEDED", (await self.request(":observe"))[1]["state"])
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual(1, len(self.calls))

    async def test_no_grants_blocks_the_same_key(self):
        self.value["scope"].update(models=[], blocked=True)
        self.assertEqual("SUCCEEDED", (await self.request(":write"))[1]["state"])
        self.assertEqual([], self.calls[0][1]["models"])
        self.assertTrue(self.calls[0][1]["blocked"])

    async def test_completed_denial_is_not_success_and_5xx_remains_unknown(self):
        for status in (400, 401, 403, 404, 422, 429, 500, 503):
            self.value["intentId"], self.value["sendToken"] = str(uuid4()), str(uuid4())
            self.status = status
            receipt = (await self.request(":write"))[1]
            self.assertEqual("REJECTED" if status < 500 else "UNKNOWN", receipt["state"])
            self.assertEqual(status, receipt["nativeStatus"])
            self.assertEqual(receipt["state"], (await self.request(":observe"))[1]["state"])

    async def test_inflight_original_excludes_duplicate_and_wrong_sender_queries(self):
        self.wait = asyncio.Event()
        task = asyncio.create_task(self.request(":write"))
        try:
            for _ in range(100):
                if self.calls:
                    break
                await asyncio.sleep(0)
            self.assertEqual("RUNNING", (await self.request(":observe"))[1]["state"])
            self.assertEqual(409, (await self.request(":write"))[0])
            for field in ("sendToken", "expectedProcessId"):
                other = {**self.value, field: str(uuid4())}
                self.assertEqual(409, (await self.request(":observe", other))[0])
            self.assertEqual(1, len(self.calls))
        finally:
            self.wait.set()
            await task

    async def test_private_ready_and_disabled_extension_do_not_dispatch_native(self):
        ready = {"schemaVersion": 1, "requestId": str(uuid4())}
        self.assertEqual(self.process, (await self.request(":ready", ready))[1]["processId"])
        self.assertEqual(401, (await self.request(":ready", ready, key="wrong"))[0])
        self.app = ProcessIngress(self.native, self.control)
        self.assertEqual(409, (await self.request(":write"))[0])
        self.assertEqual([], self.calls)

    async def test_strict_scope_rejects_expiry_replacement_budget_and_broader_authority(self):
        changes = [{"duration": None}, {"expires": "2099-01-01T00:00:00Z"}, {"new_key": "sk-forged"},
                   {"max_budget": 1}, {"user_id": "other"}, {"models": ["*"]}, {"blocked": True},
                   {"tags": []}, {"tags": ["same", "same"]}, {"tags": [["bad"]]}, {"metadata": {}},
                   {"key": "sk-forged"}] + [{"models": [route]} for route in (
                       "dw-model-0", "dw-model-042", "dw-model-42-r1", "dw-model-42-r1-p0", "dw-model-42/other")]
        for change in changes:
            other = copy.deepcopy(self.value)
            other["scope"].update(change)
            self.assertEqual(409, (await self.request(":write", other))[0], str(change))
        self.assertEqual([], self.calls)

import json
from types import SimpleNamespace
from typing import Final
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from daswork_enterprise.proxy.codex_archive import PLUGIN_TAG
from daswork_enterprise.proxy.management_endpoints.market_endpoints import router
from fastapi import FastAPI

from litellm.proxy import proxy_server
from litellm.proxy._types import LitellmUserRoles, UserAPIKeyAuth
from litellm.proxy.auth.user_api_key_auth import user_api_key_auth
from litellm.proxy.deps.database import get_database
from litellm.repositories.database import Database

MARKET: Final = "/skill-hub/daswork"
TARGET: Final = {"name": "demo", "expected_updated_at": "2026-12-23T00:00:00Z"}
REVOKE: Final = {**TARGET, "operation_id": "00000000-0000-4000-8000-000000000001"}
LIST: Final = {**TARGET, "visibility": "public"}


def plugin(name: str, *keywords: str, public: bool = True, scanned: bool = True) -> SimpleNamespace:
    return SimpleNamespace(
        id=name,
        name=name,
        enabled=public,
        version="1.0.0",
        description="Demo",
        created_by="owner",
        created_at=None,
        updated_at=None,
        manifest_json=json.dumps(
            {
                "keywords": keywords,
                "source": {"source": "archive", "sha256": "a" * 64},
                "_litellm_review": {"approved_by": "reviewer", "security_scan_passed": scanned},
            }
        ),
    )


def policy(name: str, *, revoked: bool = False, listed: bool = False) -> dict[str, object]:
    return {
        "item_id": name,
        "name": name,
        "version": "1.0.0",
        "source_sha256": "a" * 64,
        "revocation_revision": "9007199254740993",
        "operation_id": REVOKE["operation_id"],
        "force_disabled": revoked,
        "can_install": listed,
        "updated_at": TARGET["expected_updated_at"],
    }


class MarketTest(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db = MagicMock()
        self.db.tx.return_value.__aenter__.return_value = self.db
        self.db.query_raw = AsyncMock(return_value=[])
        self.db.execute_raw = AsyncMock(return_value=0)
        self.plugins = self.db.litellm_claudecodeplugintable
        self.plugins.find_many = AsyncMock(return_value=[])
        self.plugins.find_unique = AsyncMock()
        prisma = MagicMock(writer_db=self.db, db=self.db)
        self.enterContext(patch.object(proxy_server, "prisma_client", prisma))
        self.app = FastAPI()
        self.app.include_router(router)
        self.app.dependency_overrides[get_database] = lambda: Database(prisma=prisma, native=None)
        self.app.dependency_overrides[user_api_key_auth] = lambda: UserAPIKeyAuth(
            user_role=LitellmUserRoles.PROXY_ADMIN
        )
        self.client = await self.enterAsyncContext(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test")
        )

    async def test_only_administrators_can_use_market_routes(self):
        self.app.dependency_overrides[user_api_key_auth] = lambda: UserAPIKeyAuth(
            user_role=LitellmUserRoles.INTERNAL_USER
        )
        responses = (
            await self.client.get(f"{MARKET}/catalog", params={"visibility": "public"}),
            await self.client.post(f"{MARKET}/items/demo/visibility", json=LIST),
            await self.client.post(f"{MARKET}/items/demo/revoke", json=REVOKE),
            await self.client.post(f"{MARKET}/policies/check", json={"item_ids": ["demo"]}),
            await self.client.get(f"{MARKET}/items/demo/media/icon", params={"sha256": "a" * 64}),
        )
        self.assertEqual([response.status_code for response in responses], [403] * len(responses))
        self.db.query_raw.assert_not_awaited()
        self.db.execute_raw.assert_not_awaited()

    async def test_catalog_filters_before_paging_and_reads_icons_only_for_this_page(self):
        names = [f"item-{n:02}" for n in range(21)]
        self.plugins.find_many.return_value = [
            plugin("a", PLUGIN_TAG, "Other"),
            plugin("b", PLUGIN_TAG + "-extra", "Design"),
            plugin("c", PLUGIN_TAG, "Design", scanned=False),
            plugin("d", PLUGIN_TAG, "Design", public=False),
            *(plugin(name, PLUGIN_TAG, "Design") for name in reversed(names)),
        ]
        self.db.query_raw.side_effect = [[], [{"id": names[0]}], [], []]
        params = {"visibility": "public", "type": "PLUGIN", "limit": 20, "tag": "design", "query": "DEMO"}
        first = (await self.client.get(f"{MARKET}/catalog", params=params)).json()
        last = (await self.client.get(f"{MARKET}/catalog", params={**params, "offset": 20})).json()
        self.assertEqual((first["count"], first["next_offset"], last["count"], last["next_offset"]), (21, 20, 21, None))
        self.assertEqual([row["id"] for row in first["skills"] + last["skills"]], names)
        self.assertTrue(first["skills"][0]["has_icon"])
        self.assertFalse(first["skills"][1]["has_icon"])
        self.assertEqual([len(call.args[1]) for call in self.db.query_raw.await_args_list], [20, 20, 1, 1])

    async def test_private_skills_include_untagged_items_and_sort_by_download_count(self):
        self.plugins.find_many.return_value = [
            plugin("archived", public=False),
            plugin("new", PLUGIN_TAG + "-extra", public=False),
            plugin("plugin", PLUGIN_TAG, public=False),
            plugin("public"),
            plugin("failed", public=False, scanned=False),
        ]
        self.db.query_raw.return_value = [{"id": "new", "download_count": 8}]
        params = {
            "visibility": "private",
            "type": "SKILL",
            "query": "ownER",
            "sort_by": "download_count",
            "sort_order": "desc",
        }
        result = (await self.client.get(f"{MARKET}/catalog", params=params)).json()
        self.assertEqual([row["id"] for row in result["skills"]], ["new", "archived"])
        self.assertEqual(result["skills"][0]["download_count"], 8)

    async def test_policy_discloses_install_metadata_only_for_current_releases(self):
        self.db.query_raw.return_value = [policy("a"), policy("b", revoked=True), policy("c", listed=True)]
        path = f"{MARKET}/policies/check"
        result = await self.client.post(path, json={"item_ids": ["a", "b", "c", "b", "missing"]})
        self.assertEqual(self.db.query_raw.await_args.args[1], ["a", "b", "c", "missing"])
        items = result.json()["items"]
        self.assertEqual(
            [(i["can_use"], i["can_install"]) for i in items], [(True, False), (False, False), (True, True)]
        )
        self.assertTrue(all(i["revocation_revision"] == "9007199254740993" for i in items))
        self.assertTrue(all("source_sha256" not in i and "version" not in i for i in items[:2]))
        self.assertEqual(items[2]["source_sha256"], "a" * 64)
        for ids in ([], ["../bad"], ["a"] * 257):
            self.assertEqual((await self.client.post(path, json={"item_ids": ids})).status_code, 422)
        self.db.query_raw.assert_awaited_once()

    async def test_stale_relist_and_revoke_conflict_but_active_revocation_can_be_retried(self):
        path = f"{MARKET}/items/demo"
        naive = {**REVOKE, "expected_updated_at": "2026-12-23T00:00:00"}
        self.assertEqual((await self.client.post(f"{path}/revoke", json=naive)).status_code, 400)
        self.db.execute_raw.assert_not_awaited()
        self.db.query_raw.return_value = [policy("demo", revoked=True)]
        self.assertEqual((await self.client.post(f"{path}/visibility", json=LIST)).status_code, 409)
        retry = await self.client.post(f"{path}/revoke", json=REVOKE)
        self.assertEqual(retry.json()["revocation_revision"], "9007199254740993")
        self.db.query_raw.return_value = [policy("demo", listed=True)]
        self.assertEqual((await self.client.post(f"{path}/revoke", json=REVOKE)).status_code, 409)

    async def test_media_rejects_hidden_or_stale_content_before_archive_lookup(self):
        for row in (policy("demo"), {**policy("demo", listed=True), "source_sha256": "b" * 64}):
            self.db.query_raw.return_value = [row]
            result = await self.client.get(f"{MARKET}/items/demo/media/icon", params={"sha256": "a" * 64})
            self.assertEqual(result.status_code, 404)
        self.plugins.find_unique.assert_not_awaited()

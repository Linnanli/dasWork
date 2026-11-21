from collections.abc import Mapping
from hashlib import sha256
from typing import Final

import httpx
import pytest
from psycopg.rows import tuple_row
from pydantic import JsonValue, TypeAdapter

from daswork_enterprise.tests.native_key_database import native_key_postgres
from litellm.proxy import proxy_server

_REQUEST_JSON: Final = TypeAdapter(Mapping[str, JsonValue])


@pytest.mark.asyncio
async def test_native_organizations_still_require_license_on_postgres(monkeypatch: pytest.MonkeyPatch) -> None:
    master_key: Final = "synthetic-native-master"
    headers: Final = {"Authorization": f"Bearer {master_key}"}
    monkeypatch.setattr(proxy_server, "premium_user", False)
    async with (
        native_key_postgres(monkeypatch, master_key, tuple_row, include_daswork_schema=False) as (connection, _, _),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=proxy_server.app), base_url="http://test") as client,
    ):
        await connection.execute(
            """INSERT INTO "LiteLLM_BudgetTable" (budget_id, max_budget, created_by, updated_by)
            VALUES ('stock-budget', 100, 'test', 'test')"""
        )
        await connection.execute(
            """INSERT INTO "LiteLLM_OrganizationTable"
            (organization_id, organization_alias, budget_id, models, created_by, updated_by)
            VALUES ('stock-org', 'Stock', 'stock-budget', '{}', 'test', 'test')"""
        )
        created: Final = await client.post(
            "/organization/new",
            headers=headers,
            json={"organization_id": "denied-org", "organization_alias": "Denied", "budget_id": "stock-budget"},
        )
        read: Final = await client.get("/organization/info?organization_id=stock-org", headers=headers)
        changed: Final = await client.patch(
            "/organization/update", headers=headers, json={"organization_id": "stock-org", "max_budget": 0}
        )
        for rejected in (created, read, changed):
            assert rejected.status_code == 403, rejected.text
            assert "Organizations are only available for LiteLLM Enterprise users" in rejected.text
        rows: Final = await connection.execute(
            'SELECT organization_id,max_budget FROM "LiteLLM_OrganizationTable" JOIN "LiteLLM_BudgetTable" USING (budget_id)'
        )
        assert await rows.fetchall() == [("stock-org", 100)]


@pytest.mark.asyncio
async def test_native_key_lifecycle_without_daswork_on_postgres(monkeypatch: pytest.MonkeyPatch) -> None:
    master_key: Final = "synthetic-native-master"
    master: Final = {"Authorization": f"Bearer {master_key}"}
    alias: Final = "native-disabled-key"
    tag: Final = "native-disabled-tag"
    metadata: Final = {"validation_marker": "native-only", "labels": ["synthetic"]}
    monkeypatch.setattr(proxy_server, "premium_user", False)
    async with (
        native_key_postgres(monkeypatch, master_key, tuple_row, include_daswork_schema=False) as (
            connection,
            _database,
            _cache,
        ),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=proxy_server.app), base_url="http://test") as client,
    ):
        rejected: Final = await client.post("/key/generate", headers=master, json={"key_alias": alias, "tags": [tag]})
        assert rejected.status_code == 403, rejected.text
        assert "This feature is only available for LiteLLM Enterprise users: tags" in rejected.text
        denied_row: Final = await connection.execute(
            'SELECT count(*) FROM "LiteLLM_VerificationToken" WHERE key_alias = %s', (alias,)
        )
        assert await denied_row.fetchone() == (0,)
        denied_tag: Final = await connection.execute(
            'SELECT count(*) FROM "LiteLLM_TagTable" WHERE tag_name = %s', (tag,)
        )
        assert await denied_tag.fetchone() == (0,)

        generated: Final = await client.post(
            "/key/generate",
            headers=master,
            json={"key_alias": alias, "duration": "1h", "rpm_limit": 12, "tpm_limit": 52, "metadata": metadata},
        )
        assert generated.status_code == 200, generated.text
        plain: Final = _REQUEST_JSON.validate_json(generated.content)["key"]
        assert isinstance(plain, str)
        digest: Final = sha256(plain.encode()).hexdigest()
        before: Final = await connection.execute(
            "SELECT token, expires, rpm_limit, jsonb_typeof(metadata), metadata, settings_updated_at "
            'FROM "LiteLLM_VerificationToken" '
            "WHERE key_alias = %s",
            (alias,),
        )
        original: Final = await before.fetchone()
        assert original is not None and original[0] == digest and original[1] is not None and original[2] == 12
        assert original[3:] == ("object", metadata, None)

        updated: Final = await client.post("/key/update", headers=master, json={"key": digest, "rpm_limit": 24})
        assert updated.status_code == 200, updated.text
        readback: Final = await client.get("/key/info", headers=master, params={"key": digest})
        assert readback.status_code == 200, readback.text
        info: Final = _REQUEST_JSON.validate_python(_REQUEST_JSON.validate_json(readback.content)["info"])
        assert (info["key_alias"], info["status"], info["rpm_limit"]) == (alias, "active", 24)
        assert "token" not in info and plain not in readback.text
        after: Final = await connection.execute(
            "SELECT token, expires, rpm_limit, jsonb_typeof(metadata), metadata, settings_updated_at "
            'FROM "LiteLLM_VerificationToken" '
            "WHERE key_alias = %s",
            (alias,),
        )
        (saved,) = await after.fetchall()
        assert saved[:-1] == (digest, original[1], 24, "object", metadata)
        assert saved[-1] is not None

        cleared: Final = await client.post("/key/update", headers=master, json={"key": digest, "rpm_limit": None})
        assert cleared.status_code == 200, cleared.text
        cleared_key: Final = _REQUEST_JSON.validate_json(cleared.content)
        assert cleared_key["rpm_limit"] is None and cleared_key["tpm_limit"] == 52
        persisted: Final = await connection.execute(
            "SELECT token, expires, rpm_limit, tpm_limit, metadata "
            'FROM "LiteLLM_VerificationToken" WHERE key_alias = %s',
            (alias,),
        )
        assert await persisted.fetchone() == (digest, original[1], None, 52, metadata)

        revoked: Final = await client.post("/key/delete", headers=master, json={"keys": [digest]})
        assert revoked.status_code == 200, revoked.text
        active: Final = await connection.execute(
            'SELECT count(*) FROM "LiteLLM_VerificationToken" WHERE token = %s', (digest,)
        )
        assert await active.fetchone() == (0,)
        archived: Final = await connection.execute(
            'SELECT key_alias, expires, rpm_limit, tpm_limit FROM "LiteLLM_DeletedVerificationToken" WHERE token = %s',
            (digest,),
        )
        assert await archived.fetchall() == [(alias, original[1], None, 52)]

from asyncio import gather
from collections.abc import AsyncGenerator, Callable, Mapping
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from hashlib import sha256
from importlib.resources import files
from logging import DEBUG
from os import environ
from pathlib import Path
from subprocess import run
from sys import executable
from textwrap import dedent
from types import FunctionType
from typing import Final
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import uuid4

import anyio
import httpx
import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute
from prisma import Prisma
from prisma._async_http import Response as PrismaResponse
from prisma.engine import utils as prisma_engine_utils
from prisma.errors import DataError, UniqueViolationError
from prisma.types import DatasourceOverride
from psycopg import AsyncConnection, Connection, sql
from psycopg.conninfo import make_conninfo
from psycopg.rows import TupleRow, tuple_row
from pydantic import JsonValue, SecretStr, TypeAdapter
from redis.asyncio import Redis

import litellm
from daswork_enterprise.app import create_app, ledger_dep, subjects_dep
from daswork_enterprise.contracts import JsonObject, PublicError, month_start, next_month
from daswork_enterprise.inference import (
    RequestHookError,
    cache_log_record,
    checked_hook_edits,
    estimate_input,
    parse_responses_request,
)
from daswork_enterprise.ledger import Ledger
from daswork_enterprise.model_management import ManagedModelInfo
from daswork_enterprise.models import Deployment
from daswork_enterprise.response_ids import ResponseIDSecurity
from daswork_enterprise.security import fingerprint
from daswork_enterprise.settings import Settings
from daswork_enterprise.storage import Database, install_prisma_error_parser
from daswork_enterprise.subjects import Subjects
from daswork_enterprise.tests.daily_spend import daily_tables
from daswork_enterprise.tests.native_key_database import native_key_postgres
from litellm import Router
from litellm.caching.caching import Cache
from litellm.integrations.custom_logger import CustomLogger
from litellm.litellm_core_utils.llm_cost_calc.utils import generic_cost_per_token
from litellm.proxy import proxy_server
from litellm.proxy._types import UserAPIKeyAuth
from litellm.proxy.common_utils.callback_utils import (
    initialize_callbacks_on_proxy,  # pyright: ignore[reportUnknownVariableType]  # OSS YAML loader accepts untyped configuration
)
from litellm.proxy.common_utils.encrypt_decrypt_utils import encrypt_value_helper
from litellm.proxy.common_utils.user_api_key_cache import UserApiKeyCache
from litellm.proxy.db.prisma_client import PrismaWrapper
from litellm.proxy.hooks.responses_id_security import ResponsesIDSecurity as NativeResponsesIDSecurity
from litellm.proxy.management_endpoints.organization_endpoints import (
    build_organization_actions_router,
)
from litellm.proxy.shutdown.graceful_shutdown_manager import GracefulShutdownManager
from litellm.types.integrations.slack_alerting import VirtualKeyEvent
from litellm.types.llms.openai import ResponsesAPIResponse
from litellm.types.utils import ModelInfo as PricingInfo
from litellm.types.utils import PromptTokensDetailsWrapper, Usage

RATES: Final = {
    "input_cost_per_token": 0.000002,
    "output_cost_per_token": 0.000008,
    "cache_read_input_token_cost": 0.00000004,
}
OFF_PEAK: Final = {
    "input_cost_per_token": 0.000001,
    "output_cost_per_token": 0.000004,
    "cache_read_input_token_cost": 0.00000002,
    "hours_utc": ("10:00-01:00", "04:00-06:00"),
    "windows": ({"hours_utc": "00:00-00:00", "weekdays": (6, 7)},),
    "weekday_timezone": "Asia/Shanghai",
    "off_peak_dates": ("2026-10-01",),
}
_REQUEST_JSON: Final = TypeAdapter(Mapping[str, JsonValue])
_RESPONSES_BODY: Final = {"model": "synthetic-model", "input": "hello", "stream": True}
_STARTUP_TABLES: Final = """
CREATE TABLE "LiteLLM_BudgetTable" (budget_id text, max_budget double precision,
    budget_reset_at timestamp, allowed_models text[]);
CREATE TABLE "LiteLLM_OrganizationTable" (organization_id text PRIMARY KEY, budget_id text);
CREATE TABLE "LiteLLM_UserTable" (user_id text, organization_id text, max_budget double precision, rpm_limit bigint,
 tpm_limit bigint);
CREATE TABLE "LiteLLM_TeamTable" (team_id text, organization_id text, blocked boolean, models text[], rpm_limit bigint,
 tpm_limit bigint, updated_at timestamp(3) NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'UTC'));
CREATE TABLE "LiteLLM_TagTable" (tag_name text, budget_id text);
CREATE TABLE "LiteLLM_TeamMembership" (user_id text, team_id text, budget_id text);
CREATE TABLE "LiteLLM_VerificationToken" (token text, key_alias text, organization_id text, metadata jsonb,
 rpm_limit bigint, tpm_limit bigint, max_parallel_requests integer);
CREATE TABLE "LiteLLM_ProxyModelTable" (model_id text, litellm_params jsonb, model_info jsonb);
CREATE TABLE "LiteLLM_CredentialsTable" (credential_name text, credential_values jsonb);
CREATE TABLE "LiteLLM_SpendLogs" (request_id text, litellm_call_id text, "startTime" timestamp, "endTime" timestamp,
    request_tags jsonb, organization_id text, cache_hit text, cache_key text);
CREATE TABLE "LiteLLM_BudgetWindowSpend" (entity_type text, entity_id text, window_duration text,
    window_start timestamp, spend double precision);
"""


@pytest.mark.parametrize(
    ("code", "meta", "error_type", "parsed_meta"),
    (
        ("P1017", None, DataError, {}),
        ("P1017", {"reason": "synthetic"}, DataError, {"reason": "synthetic"}),
        ("P2002", {"target": ["request_id"]}, UniqueViolationError, {"target": ["request_id"]}),
    ),
)
def test_prisma_engine_errors_preserve_typed_errors(
    monkeypatch: pytest.MonkeyPatch,
    code: str,
    meta: JsonValue,
    error_type: type[DataError],
    parsed_meta: JsonValue,
) -> None:
    monkeypatch.setattr(prisma_engine_utils, "handle_response_errors", prisma_engine_utils.handle_response_errors)
    install_prisma_error_parser()
    install_prisma_error_parser()
    response: Final = PrismaResponse(httpx.Response(200))
    detail: Final = {"error_code": code, "message": "synthetic query error", "meta": meta}
    with pytest.raises(error_type, match="synthetic query error") as raised:
        prisma_engine_utils.handle_response_errors(response, [{"user_facing_error": detail}])
    data: Final[object] = raised.value.data  # pyright: ignore[reportAny]  # Prisma exposes engine JSON as Any
    assert data == {"user_facing_error": {**detail, "meta": parsed_meta}}
    assert detail["meta"] is meta


@pytest.mark.asyncio
async def test_public_health_during_dependency_outages(monkeypatch: pytest.MonkeyPatch) -> None:
    from litellm.proxy import proxy_server
    from litellm.proxy.health_endpoints import _health_endpoints

    database_paused: Final = anyio.Event()
    database_resumed: Final = anyio.Event()
    redis_paused: Final = anyio.Event()

    class ProbeClock:
        def __init__(self) -> None:
            self.current = datetime(2026, 11, 14, tzinfo=UTC)

        def now(self) -> datetime:
            return self.current

    class DatabaseProbe:
        async def health_check(self) -> None:
            if database_paused.is_set():
                await database_resumed.wait()

    class CoordinationProbe:
        async def ping(self) -> bool:
            if redis_paused.is_set():
                await anyio.sleep_forever()
            return True

    clock: Final = ProbeClock()
    monkeypatch.setattr(_health_endpoints, "datetime", clock)
    monkeypatch.setattr(_health_endpoints, "db_health_cache", {"status": "unknown", "last_updated": clock.now()})
    monkeypatch.setattr(proxy_server, "prisma_client", DatabaseProbe())
    monkeypatch.setattr(proxy_server, "redis_usage_cache", CoordinationProbe())
    monkeypatch.setattr(proxy_server, "general_settings", {})
    master: Final = "synthetic-master"
    monkeypatch.setattr(proxy_server, "master_key", master)
    app: Final = create_app(
        Settings.model_validate(
            {
                "config": {"general_settings": {"coordination_redis": {"host": "localhost"}}},
                "database_url": "postgresql://localhost/synthetic",
                "master_key": master,
                "admission_endpoint": "https://localhost/admission",
                "admission_ca": "/synthetic-ca.pem",
            }
        )
    )
    json: Final[TypeAdapter[JsonValue]] = TypeAdapter(JsonValue)

    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = Ledger(Database(PrismaWrapper(Prisma())), redis, clock.now)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger

        async def assert_probes(db: str, status: int) -> None:
            with anyio.fail_after(5):
                liveness, readiness = await gather(client.get("/health/liveliness"), client.get("/health/readiness"))
            assert (liveness.status_code, json.validate_json(liveness.content)) == (200, "I'm alive!")
            assert (readiness.status_code, json.validate_json(readiness.content)) == (
                status,
                {"status": "healthy", "db": db},
            )
            with anyio.fail_after(5):
                details: Final = await client.get(
                    "/health/readiness/details", headers={"Authorization": f"Bearer {master}"}
                )
            body: Final = json.validate_json(details.content)
            assert isinstance(body, dict)
            assert details.status_code == status
            assert (body["status"], body["db"]) == ("healthy", db)
            assert "litellm_version" in body and "success_callbacks" in body

        missing: Final = await client.get("/health/readiness/details")
        assert (missing.status_code, json.validate_json(missing.content)) == (
            401,
            {
                "error": {
                    "message": "Authentication Error, No api key passed in.",
                    "type": "auth_error",
                    "param": None,
                    "code": "401",
                }
            },
        )
        duplicate: Final = await client.get(
            "/health/readiness/details",
            headers=[("Authorization", f"Bearer {master}"), ("Authorization", f"Bearer {master}")],
        )
        assert duplicate.status_code == 401
        assert (await client.post("/health/readiness/details")).status_code == 404

        await assert_probes("connected", 200)
        database_paused.set()
        await assert_probes("connected", 200)
        clock.current += timedelta(seconds=17)
        await assert_probes("disconnected", 503)
        database_resumed.set()
        await assert_probes("connected", 200)
        clock.current += timedelta(seconds=17)
        redis_paused.set()
        await assert_probes("connected", 200)

        ledger.ready = False
        GracefulShutdownManager.start_shutdown()
        try:
            shutdown: Final = await client.get("/health/readiness")
            assert (shutdown.status_code, json.validate_json(shutdown.content)) == (503, {"status": "shutting_down"})
        finally:
            GracefulShutdownManager.reset()


@pytest.mark.parametrize(
    ("time", "amount", "native_amount"),
    (
        ("01T09", "0.001204", "0.002408"),
        ("01T14", "0.001204", "0.002408"),
        ("02T09", "0.002408", "0.002408"),
        ("21T09", "0.002408", "0.002408"),
        ("21T12", "0.001204", "0.001204"),
        ("21T14", "0.002408", "0.002408"),
        ("21T18", "0.001204", "0.001204"),
        ("24T10", "0.001204", "0.001204"),
    ),
)
def test_all_day_rates_and_existing_windows(time: str, amount: str, native_amount: str) -> None:
    info: Final = ManagedModelInfo.model_validate({"off_peak_pricing": OFF_PEAK})
    price: Final = PricingInfo(
        key="openai/gpt-5.2",
        max_tokens=16384,
        max_input_tokens=16384,
        max_output_tokens=4096,
        mode="responses",
        litellm_provider="openai",
        supported_openai_params=None,
        input_cost_per_token=RATES["input_cost_per_token"],
        output_cost_per_token=RATES["output_cost_per_token"],
        cache_read_input_token_cost=RATES["cache_read_input_token_cost"],
        off_peak_pricing=info.off_peak_pricing,
    )
    deployment: Final = Deployment(Router(model_list=[]), "test", "test", "gpt-5.2", "openai", price)
    instant: Final = datetime.fromisoformat(f"2026-10-{time}:00:00+08:00")
    usage: Final = Usage(
        prompt_tokens=1000,
        completion_tokens=100,
        total_tokens=1100,
        prompt_tokens_details=PromptTokensDetailsWrapper(cached_tokens=200),
    )
    assert deployment.cost(usage, instant) == Decimal(amount)
    native_inputs, native_outputs = generic_cost_per_token(
        deployment.provider_model, usage, deployment.provider, model_info=price, current_time=instant
    )
    assert Decimal(format(native_inputs + native_outputs, ".15g")) == Decimal(native_amount)


@pytest.mark.parametrize(
    ("zone", "midnight"),
    (("UTC", "2026-10-01T00:00:00+00:00"), ("Asia/Shanghai", "2026-09-30T16:00:00+00:00")),
)
def test_date_pricing_boundaries_do_not_modify_the_shared_schedule(zone: str, midnight: str) -> None:
    managed_schedule: Final = ManagedModelInfo.model_validate(
        {
            "off_peak_pricing": {
                "weekday_timezone": zone,
                "off_peak_dates": ("2026-10-01",),
                "input_cost_per_token": 0.001,
                "output_cost_per_token": 0.002,
            }
        }
    ).off_peak_pricing
    price: Final = PricingInfo(
        key="synthetic-price",
        max_tokens=16384,
        max_input_tokens=16384,
        max_output_tokens=4096,
        mode="responses",
        litellm_provider="openai",
        supported_openai_params=None,
        input_cost_per_token=0.002,
        output_cost_per_token=0.004,
        off_peak_pricing=managed_schedule,
    )
    deployment: Final = Deployment(Router(model_list=[]), "test", "test", "gpt-5.2", "openai", price)
    first: Final = datetime.fromisoformat(midnight)
    second: Final = timedelta(seconds=1)
    next_day: Final = first + timedelta(days=1)
    usage: Final = Usage(prompt_tokens=20, completion_tokens=3, total_tokens=23)

    assert deployment.cost(usage, first - second) == Decimal("0.052")
    assert deployment.cost(usage, first) == Decimal("0.026")
    assert deployment.cost(usage, next_day - second) == Decimal("0.026")
    assert deployment.cost(usage, next_day) == Decimal("0.052")
    schedule: Final = price.get("off_peak_pricing")
    assert schedule is not None and "hours_utc" not in schedule


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("method", "path", "location"),
    (
        ("POST", "/model/new", ("body",)),
        ("PATCH", "/model/calendar-model/update", ("body", "model_info")),
        ("POST", "/model/update", ("body", "model_info")),
    ),
)
@pytest.mark.parametrize(
    ("model_info", "error_type", "field"),
    (
        ({"off_peak_pricing": {**OFF_PEAK, "off_peak_dates": ("2026-02-30",)}}, "value_error", ("off_peak_pricing",)),
        (
            {"off_peak_pricing": {**OFF_PEAK, "off_peak_dates": ("2026-10-01", "2026-10-01")}},
            "value_error",
            ("off_peak_pricing",),
        ),
        (
            {"off_peak_pricing": {**OFF_PEAK, "weekday_timezone": None}},
            "string_type",
            ("off_peak_pricing", "weekday_timezone"),
        ),
        ({"organization_id": {"id": "untrusted-organization"}}, "string_type", ("organization_id",)),
    ),
)
async def test_invalid_managed_model_info(
    method: str,
    path: str,
    location: tuple[str, ...],
    model_info: Mapping[str, object],
    error_type: str,
    field: tuple[str, ...],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    master: Final = "synthetic-calendar-master"
    monkeypatch.setattr(proxy_server, "master_key", master)
    monkeypatch.setattr(proxy_server, "prisma_client", None)
    gateway: Final = create_app(
        Settings.model_validate(
            {
                "config": {"general_settings": {"coordination_redis": {"host": "localhost"}}},
                "database_url": "postgresql://localhost/synthetic",
                "master_key": master,
                "admission_endpoint": "https://localhost/admission",
                "admission_ca": "/synthetic-ca.pem",
            }
        )
    )
    body: Final = {
        "model_name": "synthetic-model",
        "litellm_params": {"model": "openai/gpt-4o-mini"},
        "model_info": {"id": "calendar-model", **model_info},
    }
    headers: Final = {"Authorization": f"Bearer {master}"}
    detail: Final = TypeAdapter(tuple[Mapping[str, JsonValue], ...])
    async with (
        httpx.AsyncClient(transport=httpx.ASGITransport(app=gateway), base_url="http://test") as product,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=proxy_server.app), base_url="http://test") as native,
    ):
        rejected: Final = await product.request(method, path, headers=headers, json=body)
        assert rejected.status_code == 422
        (error,) = detail.validate_python(_REQUEST_JSON.validate_json(rejected.content)["detail"])
        assert (error["type"], error["loc"]) == (error_type, [*location, *field])
        assert rejected.headers["x-content-type-options"] == "nosniff"

        closed: Final = await native.request(method, path, headers=headers, json=body)
        assert closed.status_code == 500  # Native body decoding reaches the write operation with no database.


def test_shanghai_budget_boundary() -> None:
    before: Final = datetime.fromisoformat("2026-11-30T15:59:59+00:00")
    after: Final = datetime.fromisoformat("2026-11-30T16:00:00+00:00")
    assert next_month(before) == month_start(after) == after
    assert month_start(before) < month_start(after) < next_month(after)


@pytest.mark.asyncio
async def test_team_rate_limit_updates_persist_and_read_back_on_postgres() -> None:
    dsn: Final = environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for Team limit updates")

    schema: Final = f"team_limit_{uuid4().hex}"
    namespace: Final = sql.Identifier(schema)
    parsed: Final = urlsplit(dsn)
    options: Final = tuple(
        (key, value) for key, value in parse_qsl(parsed.query, keep_blank_values=True) if key != "schema"
    )
    database_url: Final = urlunsplit(parsed._replace(query=urlencode((*options, ("schema", schema)))))
    app: Final = create_app(
        Settings.model_validate(
            {
                "config": {"general_settings": {"coordination_redis": {"host": "localhost"}}},
                "database_url": database_url,
                "master_key": "synthetic-master",
                "admission_endpoint": "https://localhost/admission",
                "admission_ca": "/synthetic-ca.pem",
            }
        )
    )
    headers: Final = {"Authorization": "Bearer synthetic-master"}
    async with await AsyncConnection.connect(dsn, autocommit=True) as connection:
        await connection.execute(sql.SQL("CREATE SCHEMA {}").format(namespace))
        try:
            await connection.execute(
                sql.SQL("""
                    CREATE TABLE {team} (
                        team_id text PRIMARY KEY, team_alias text, organization_id text, models text[],
                        blocked boolean, max_budget double precision, access_group_ids text[],
                        rpm_limit bigint, tpm_limit bigint,
                        updated_at timestamp(3) NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'UTC')
                    );
                    INSERT INTO {team} (team_id,team_alias,organization_id,models,blocked,max_budget,
                        access_group_ids,rpm_limit,tpm_limit)
                        VALUES ('team-a','a','org-a',ARRAY['model-a'],false,NULL,'{{}}',1,30),
                        ('team-b','b','org-b',ARRAY['model-b'],false,NULL,'{{}}',5,50);
                    CREATE TABLE {members} (team_id text, user_id text);
                """).format(
                    team=sql.Identifier(schema, "LiteLLM_TeamTable"),
                    members=sql.Identifier(schema, "LiteLLM_TeamMembership"),
                )
            )
            async with (
                Prisma(datasource=DatasourceOverride(url=database_url)) as prisma,
                httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://test", headers=headers
                ) as client,
            ):
                subjects: Final = Subjects(Database(PrismaWrapper(prisma)), lambda: datetime.now(UTC))
                app.dependency_overrides[subjects_dep] = lambda: subjects
                unauthorized: Final = await client.post(
                    "/team/update",
                    headers={"Authorization": "Bearer ordinary"},
                    json={"team_id": "team-a", "rpm_limit": 9},
                )
                assert unauthorized.status_code == 403

                response_json: Final = TypeAdapter(JsonObject)

                async def verify_update(fields: JsonObject, expected: tuple[int | None, int | None]) -> None:
                    response: Final = await client.post("/team/update", json={"team_id": "team-a", **fields})
                    assert response.status_code == 200, response.text
                    body: Final = response_json.validate_json(response.content)
                    assert body["team_id"] == "team-a"
                    assert body["models"] == ["model-a"]
                    data: Final = body["data"]
                    assert isinstance(data, dict)
                    assert (data["rpm_limit"], data["tpm_limit"]) == expected
                    readback: Final = await client.get("/team/info", params={"team_id": "team-a"})
                    assert readback.status_code == 200
                    row: Final = response_json.validate_json(readback.content)["team_info"]
                    assert isinstance(row, dict)
                    assert (row["rpm_limit"], row["tpm_limit"], row["models"]) == (*expected, ["model-a"])

                await verify_update({"rpm_limit": 0}, (0, 30))
                await verify_update({"rpm_limit": None, "tpm_limit": "180"}, (None, 180))
                await verify_update({"blocked": True}, (None, 180))
                await verify_update({"tpm_limit": None}, (None, None))
                invalid: Final = await client.post(
                    "/team/update", json={"team_id": "team-a", "rpm_limit": -1, "tpm_limit": 10}
                )
                assert invalid.status_code == 422
                missing: Final = await client.post("/team/update", json={"team_id": "missing", "rpm_limit": 12})
                assert missing.status_code == 404
            stored: Final = await connection.execute(
                sql.SQL("SELECT team_id,blocked,rpm_limit,tpm_limit FROM {} ORDER BY team_id").format(
                    sql.Identifier(schema, "LiteLLM_TeamTable")
                )
            )
            assert await stored.fetchall() == [("team-a", True, None, None), ("team-b", False, 5, 50)]
        finally:
            await connection.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(namespace))


@pytest.mark.asyncio
@pytest.mark.parametrize("daswork_enabled", (True, False))
async def test_spend_log_dates_and_java_readback_on_postgres(
    monkeypatch: pytest.MonkeyPatch, daswork_enabled: bool
) -> None:
    master: Final = "synthetic-master"
    headers: Final = {"Authorization": f"Bearer {master}"}
    digest: Final = sha256(b"synthetic-spend-key").hexdigest()
    deployment: Final = "10000000-0000-4000-8000-000000000001"
    route: Final = "synthetic-model"
    path: Final = "/spend/logs/v2"
    window: Final = {"start_date": "2026-11-21 00:00:00", "end_date": "2026-11-21 00:00:01"}
    object_json: Final = TypeAdapter(JsonObject)
    rows_json: Final = TypeAdapter(tuple[JsonObject, ...])
    async with native_key_database(monkeypatch, master) as (app, connection, _):
        await connection.execute(
            """INSERT INTO "LiteLLM_SpendLogs"
                (request_id,call_type,api_key,spend,"startTime","endTime","user",model_id,model_group,organization_id,status)
               VALUES ('inside','aresponses',%s,0.026,'2026-11-21 00:00:00','2026-11-21 00:00:01',
                       'synthetic-user',%s,%s,'historical-org','success'),
                      ('outside','aresponses',%s,0.026,'2026-11-20 23:59:59','2026-11-21 00:00:00',
                       'synthetic-user',%s,%s,'historical-org','success')""",
            (digest, deployment, route, digest, deployment, route),
        )
        ingress: Final = app if daswork_enabled else proxy_server.app
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=ingress), base_url="http://test") as client:
            listing: Final = await client.get(
                path,
                headers=headers,
                params={
                    **window,
                    "sort_by": "startTime",
                    "sort_order": "desc",
                    "page": 1,
                    "page_size": 20,
                    "user_id": "synthetic-user",
                    "model_group": route,
                    "status_filter": "success",
                },
            )
            assert listing.status_code == 200, listing.text
            page: Final = object_json.validate_json(listing.content)
            assert (page["total"], page["total_pages"], page["page_size"], page["total_is_capped"]) == (
                1,
                1,
                20,
                False,
            )
            (record,) = rows_json.validate_python(page["data"])
            assert (record["request_id"], record["spend"], record["organization_id"]) == (
                "inside",
                0.026,
                "historical-org",
            )
            lookup: Final = await client.get(
                path,
                headers=headers,
                params={
                    **window,
                    "api_key": digest,
                    "request_id": "inside",
                    "model_id": deployment,
                    "model_group": route,
                    "page": 1,
                    "page_size": 2,
                },
            )
            assert lookup.status_code == 200, lookup.text
            result: Final = object_json.validate_json(lookup.content)
            assert (result["total"], result["page_size"], result["data"]) == (1, 2, [record])
            date_only: Final = await client.get(
                path, headers=headers, params={"start_date": "2026-11-21", "end_date": "2026-11-22"}
            )
            assert date_only.status_code == 200, date_only.text
            assert object_json.validate_json(date_only.content)["total"] == 1
            rejected: Final = await client.get(
                path, headers=headers, params={**window, "start_date": "2026-11-21T08:00:00+08:00"}
            )
            assert rejected.status_code == 400, rejected.text
            assert "Expected: 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM:SS'" in rejected.text


@pytest.mark.asyncio
async def test_budget_creation_rejects_duplicate_ids_on_postgres(monkeypatch: pytest.MonkeyPatch) -> None:
    master: Final = "synthetic-master"
    headers: Final = {"Authorization": f"Bearer {master}"}
    payload: Final = {
        "budget_id": "duplicate-budget",
        "budget_duration": "1mo",
        "budget_reset_at": "2026-12-01T08:00:00.125+08:00",
    }
    async with native_key_database(monkeypatch, master) as (app, connection, _):
        await connection.execute('ALTER TABLE "LiteLLM_BudgetTable" ADD UNIQUE (max_budget)')
        async with (
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=proxy_server.app), base_url="http://test") as native,
        ):
            first, second = await gather(
                client.post("/budget/new", headers=headers, json={**payload, "max_budget": 10}),
                client.post("/budget/new", headers=headers, json={**payload, "max_budget": 20}),
            )
            accepted, rejected = sorted((first, second), key=lambda response: response.status_code)
            assert (accepted.status_code, rejected.status_code) == (200, 400)
            response_json: Final = TypeAdapter(JsonObject)
            conflict: Final = {"error": {"message": "budget_already_exists", "type": "budget_already_exists"}}
            assert response_json.validate_json(rejected.content) == conflict
            duplicate: Final = await client.post("/budget/new", headers=headers, json={**payload, "max_budget": 30})
            assert duplicate.status_code == 400
            assert response_json.validate_json(duplicate.content) == conflict

            winning_amount: Final = 10 if accepted is first else 20
            budget: Final = {
                "budget_id": payload["budget_id"],
                "max_budget": winning_amount,
                "budget_reset_at": "2026-12-01T00:00:00.125000Z",
                "budget_duration": "1mo",
            }
            assert response_json.validate_json(accepted.content) == {"budget": budget}
            lookup: Final = {"budgets": [payload["budget_id"], "missing-budget"]}
            read: Final = await client.post("/budget/info", headers=headers, json=lookup)
            assert read.status_code == 200
            budget_list: Final = TypeAdapter(tuple[JsonObject, ...])
            assert budget_list.validate_json(read.content) == (budget,)
            native_read: Final = await native.post("/budget/info", headers=headers, json=lookup)
            assert native_read.status_code == 200
            (native_budget,) = budget_list.validate_json(native_read.content)
            assert {field: native_budget[field] for field in budget} == budget
            cursor: Final = await connection.execute('SELECT budget_id, max_budget FROM "LiteLLM_BudgetTable"')
            assert await cursor.fetchall() == [(payload["budget_id"], winning_amount)]

            unavailable: Final = await client.post(
                "/budget/new",
                headers=headers,
                json={**payload, "budget_id": "different-budget", "max_budget": winning_amount},
            )
            assert unavailable.status_code == 503
            assert response_json.validate_json(unavailable.content) == {
                "error": {"message": "database_unavailable", "type": "database_unavailable"}
            }


@asynccontextmanager
async def native_key_database(
    monkeypatch: pytest.MonkeyPatch, master_key: str, *, clock: Callable[[], datetime] | None = None
) -> AsyncGenerator[tuple[FastAPI, AsyncConnection[TupleRow], UserApiKeyCache]]:
    async with native_key_postgres(monkeypatch, master_key, tuple_row) as (connection, database, cache):
        app: Final = create_app(
            Settings.model_validate(
                {
                    "config": {"general_settings": {"coordination_redis": {"host": "localhost"}}},
                    "database_url": "postgresql://localhost/synthetic",
                    "master_key": master_key,
                    "admission_endpoint": "https://localhost/admission",
                    "admission_ca": "/synthetic-ca.pem",
                }
            )
        )
        subjects: Final = Subjects(Database(database.prisma.writer_db), clock or (lambda: datetime.now(UTC)))
        app.dependency_overrides[subjects_dep] = lambda: subjects
        yield app, connection, cache


@pytest.mark.asyncio
async def test_organization_management_preserves_budget_and_monthly_spend_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    master: Final = "synthetic-master"
    headers: Final = {"Authorization": f"Bearer {master}"}
    now: Final = datetime(2026, 10, 31, 16, 5, tzinfo=UTC)
    create: Final = {"organization_id": "synthetic-org", "organization_alias": "Synthetic", "budget_id": "owned-budget"}
    read: Final = "/organization/info?organization_id=synthetic-org"
    update: Final = "/organization/update"
    budget: Final = {"budget_duration": "1mo", "budget_reset_at": "2026-11-30T16:00:00Z", "max_budget": 100}
    async with (
        native_key_database(monkeypatch, master, clock=lambda: now) as (app, connection, _),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        product_routes: Final = {
            (route.path, frozenset(route.methods or ())): route.endpoint.__code__
            for route in app.routes
            if isinstance(route, APIRoute)
            and route.path.startswith("/organization/")
            and not route.path.startswith("/organization/daily/")
            and isinstance(route.endpoint, FunctionType)
        }
        native_routes: Final = {
            (route.path, frozenset(route.methods or ())): route.endpoint.__code__
            for route in build_organization_actions_router().routes
            if isinstance(route, APIRoute) and isinstance(route.endpoint, FunctionType)
        }
        assert len(product_routes) == 3
        assert product_routes == native_routes
        unauthenticated: Final = await client.post("/organization/new", json=create)
        assert unauthenticated.status_code == 401
        nonmaster: Final = {"Authorization": "Bearer synthetic-non-master"}
        forbidden: Final = (
            await client.post("/organization/new", headers=nonmaster, json=create),
            await client.get(read, headers=nonmaster),
            await client.patch(update, headers=nonmaster, json={"organization_id": "synthetic-org", "max_budget": 0}),
        )
        response_json: Final = TypeAdapter(JsonObject)
        for rejection in forbidden:
            assert rejection.status_code == 403
            assert response_json.validate_json(rejection.content) == {
                "error": {"message": "master_key_required", "type": "master_key_required"}
            }
        listing: Final = await client.get("/organization/list", headers=headers)
        assert listing.status_code == 404
        invalid_create: Final = await client.post(
            "/organization/new", headers=headers, json={**create, "models": ["unsupported"]}
        )
        assert invalid_create.status_code == 400
        assert response_json.validate_json(invalid_create.content) == {
            "error": {"message": "invalid_request", "type": "invalid_request"}
        }
        invalid_update: Final = await client.patch(
            update, headers={**headers, "Content-Type": "application/json"}, content=b'{"organization_id":'
        )
        assert invalid_update.status_code == 400
        assert invalid_update.content == invalid_create.content
        missing_budget: Final = await client.post("/organization/new", headers=headers, json=create)
        assert missing_budget.status_code == 503
        for identity in ("owned-budget", "other-budget"):
            provisioned = await client.post("/budget/new", headers=headers, json={**budget, "budget_id": identity})
            assert provisioned.status_code == 200, provisioned.text

        created: Final = await client.post("/organization/new", headers=headers, json=create)
        assert created.status_code == 200, created.text
        assert response_json.validate_json(created.content) == create
        duplicate: Final = await client.post(
            "/organization/new", headers=headers, json={**create, "organization_alias": "Duplicate"}
        )
        assert duplicate.status_code == 503

        await connection.execute(
            """
            INSERT INTO "LiteLLM_BudgetWindowSpend"
                (entity_type, entity_id, window_duration, window_start, spend, updated_at)
            VALUES ('organization', 'synthetic-org', '1mo', TIMESTAMP '2026-09-30 16:00:00', 9, CURRENT_TIMESTAMP)
            """
        )
        expired: Final = await client.get(read, headers=headers)
        assert expired.status_code == 200
        assert response_json.validate_json(expired.content)["spend"] == 0
        await connection.execute(
            """UPDATE "LiteLLM_BudgetWindowSpend" SET window_start=TIMESTAMP '2026-10-31 16:00:00', spend=5"""
        )
        invalid: Final = await client.patch(
            update, headers=headers, json={"organization_id": "synthetic-org", "max_budget": None}
        )
        assert invalid.status_code == 400
        absent: Final = await client.patch(
            update, headers=headers, json={"organization_id": "absent-organization", "max_budget": 1}
        )
        assert absent.status_code == 404
        for amount in (0, 50):
            changed = await client.patch(
                update, headers=headers, json={"organization_id": "synthetic-org", "max_budget": amount}
            )
            assert changed.status_code == 200, changed.text
            assert response_json.validate_json(changed.content) == {
                "organization_id": "synthetic-org",
                "budget_id": "owned-budget",
                "max_budget": amount,
            }
            current = await client.get(read, headers=headers)
            assert current.status_code == 200
            expected = {**budget, "budget_id": "owned-budget", "max_budget": amount}
            assert response_json.validate_json(current.content) == {
                **create,
                "spend": 5,
                "litellm_budget_table": expected,
            }
            external = await client.post("/budget/info", headers=headers, json={"budgets": ["owned-budget"]})
            assert external.status_code == 200
            assert TypeAdapter(tuple[JsonObject, ...]).validate_json(external.content) == (expected,)

        other: Final = await connection.execute(
            'SELECT max_budget FROM "LiteLLM_BudgetTable" WHERE budget_id=%s', ("other-budget",)
        )
        assert await other.fetchone() == (100,)


@pytest.mark.asyncio
async def test_organization_adjustment_uses_budget_link_committed_while_waiting_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    master: Final = "synthetic-master"
    headers: Final = {"Authorization": f"Bearer {master}"}
    async with native_key_database(monkeypatch, master) as (app, connection, _):
        await connection.execute(
            """INSERT INTO "LiteLLM_BudgetTable" (budget_id, max_budget, created_by, updated_by)
            VALUES ('old-budget', 100, 'test', 'test'), ('new-budget', 70, 'test', 'test')"""
        )
        await connection.execute(
            """INSERT INTO "LiteLLM_OrganizationTable"
            (organization_id, organization_alias, budget_id, models, created_by, updated_by)
            VALUES ('synthetic-org', 'Synthetic', 'old-budget', '{}', 'test', 'test')"""
        )
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            results: Final = list[httpx.Response]()

            async def adjust() -> None:
                results.append(
                    await client.patch(
                        "/organization/update",
                        headers=headers,
                        json={"organization_id": "synthetic-org", "max_budget": 25},
                    )
                )

            async with anyio.create_task_group() as tasks, connection.transaction():
                await connection.execute(
                    """UPDATE "LiteLLM_OrganizationTable" SET budget_id='new-budget'
                    WHERE organization_id='synthetic-org'"""
                )
                tasks.start_soon(adjust)
                with anyio.fail_after(4):
                    while True:
                        waiting = await connection.execute(
                            """
                            SELECT EXISTS (SELECT FROM pg_stat_activity
                                WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid)))
                            """
                        )
                        if await waiting.fetchone() == (True,) or results:
                            break
                        await anyio.sleep(0.02)
            (updated,) = results
            assert updated.status_code == 200, updated.text
            assert TypeAdapter(JsonObject).validate_json(updated.content) == {
                "organization_id": "synthetic-org",
                "budget_id": "new-budget",
                "max_budget": 25,
            }
        rows: Final = await connection.execute(
            'SELECT budget_id, max_budget FROM "LiteLLM_BudgetTable" ORDER BY budget_id'
        )
        assert await rows.fetchall() == [("new-budget", 25), ("old-budget", 100)]


@pytest.mark.asyncio
async def test_tag_adjustment_uses_budget_link_committed_while_waiting_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    master: Final = "synthetic-master"
    headers: Final = {"Authorization": f"Bearer {master}"}
    create: Final = {"name": "department", "budget_id": "old-budget"}
    budget: Final = {"budget_duration": "1mo", "budget_reset_at": "2026-11-30T16:00:00Z", "max_budget": 100}
    response_json: Final = TypeAdapter(JsonObject)
    async with (
        native_key_database(monkeypatch, master) as (app, connection, _),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        missing: Final = await client.post("/tag/new", headers=headers, json=create)
        assert missing.status_code == 503
        for identity in ("old-budget", "new-budget"):
            provisioned = await client.post("/budget/new", headers=headers, json={**budget, "budget_id": identity})
            assert provisioned.status_code == 200, provisioned.text
        for identity in ("department", "sibling"):
            created = await client.post("/tag/new", headers=headers, json={**create, "name": identity})
            assert created.status_code == 200, created.text
            assert response_json.validate_json(created.content) == {**create, "name": identity}
        duplicate: Final = await client.post("/tag/new", headers=headers, json=create)
        assert duplicate.status_code == 503

        await connection.execute("""INSERT INTO "LiteLLM_TagTable" (tag_name,models) VALUES ('unbound','{}')""")
        for identity in ("unbound", "unknown"):
            unbound = await client.post("/tag/update", headers=headers, json={"name": identity, "max_budget": 5})
            assert unbound.status_code == 404

        results: Final = list[httpx.Response]()

        async def clear_limit() -> None:
            results.append(
                await client.post("/tag/update", headers=headers, json={"name": "department", "max_budget": None})
            )

        async with anyio.create_task_group() as tasks, connection.transaction():
            await connection.execute(
                """UPDATE "LiteLLM_TagTable" SET budget_id='new-budget' WHERE tag_name='department'"""
            )
            tasks.start_soon(clear_limit)
            with anyio.fail_after(4):
                while True:
                    waiting = await connection.execute(
                        "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid)))"
                    )
                    if await waiting.fetchone() == (True,) or results:
                        break
                    await anyio.sleep(0.02)
        (updated,) = results
        assert updated.status_code == 200, updated.text
        assert response_json.validate_json(updated.content) == {
            "name": "department",
            "budget_id": "new-budget",
            "max_budget": None,
        }
        current: Final = await client.post(
            "/tag/info", headers=headers, json={"names": ["department", "sibling", "unbound", "unknown"]}
        )
        assert current.status_code == 200, current.text
        assert response_json.validate_json(current.content) == {
            "department": {
                "name": "department",
                "litellm_budget_table": {**budget, "budget_id": "new-budget", "max_budget": None},
            },
            "sibling": {"name": "sibling", "litellm_budget_table": {**budget, "budget_id": "old-budget"}},
        }
        rows: Final = await connection.execute(
            'SELECT budget_id, max_budget FROM "LiteLLM_BudgetTable" ORDER BY budget_id'
        )
        assert await rows.fetchall() == [("new-budget", None), ("old-budget", 100)]


@pytest.mark.asyncio
async def test_user_budget_write_preserves_month_and_evicts_native_cache_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    master: Final = "synthetic-master"
    identity: Final = "synthetic-user"
    headers: Final = {"Authorization": f"Bearer {master}"}
    now: Final = datetime(2026, 11, 30, 16, 5, tzinfo=UTC)
    payload: Final = {
        "user_id": identity,
        "user_role": "internal_user",
        "max_budget": None,
        "budget_duration": "1mo",
        "auto_create_key": False,
        "send_invite_email": False,
    }
    response_json: Final = TypeAdapter(JsonObject)
    async with (
        native_key_database(monkeypatch, master, clock=lambda: now) as (app, connection, cache),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test", headers=headers) as client,
    ):
        created: Final = await client.post("/user/new", json=payload)
        assert created.status_code == 200, created.text
        assert response_json.validate_json(created.content) == {"user_id": identity}
        duplicate: Final = await client.post("/user/new", json=payload)
        assert duplicate.status_code == 503
        auto_create: Final = await client.post(
            "/user/new", json={**payload, "user_id": "no-auto-key", "auto_create_key": True}
        )
        assert auto_create.status_code == 400
        absent: Final = await client.post("/user/update", json={"user_id": "missing-user", "max_budget": 2})
        assert absent.status_code == 404

        await connection.execute(
            """
            INSERT INTO "LiteLLM_BudgetWindowSpend"
                (entity_type, entity_id, window_duration, window_start, spend, updated_at)
            VALUES ('user', %s, '1mo', TIMESTAMP '2026-10-31 16:00:00', 12, CURRENT_TIMESTAMP)
            """,
            (identity,),
        )
        expired: Final = await client.get("/user/info", params={"user_id": identity})
        assert expired.status_code == 200, expired.text
        prior_window: Final = response_json.validate_json(expired.content)["user_info"]
        assert isinstance(prior_window, dict) and prior_window["spend"] == 0
        await connection.execute(
            """
            UPDATE "LiteLLM_BudgetWindowSpend" SET window_start=TIMESTAMP '2026-11-30 16:00:00', spend=3
            WHERE entity_type='user' AND entity_id=%s AND window_duration='1mo'
            """,
            (identity,),
        )
        for before, amount in ((None, 0), (0, 15), (15, None)):
            await cache.async_set_cache(
                key=identity, value={"user_id": identity, "max_budget": before}, local_only=True
            )
            assert await cache.async_get_cache(key=identity, local_only=True) is not None
            changed = await client.post("/user/update", json={"user_id": identity, "max_budget": amount})
            assert changed.status_code == 200, changed.text
            assert response_json.validate_json(changed.content) == {"user_id": identity, "max_budget": amount}
            assert await cache.async_get_cache(key=identity, local_only=True) is None
            read = await client.get("/user/info", params={"user_id": identity})
            assert read.status_code == 200, read.text
            assert response_json.validate_json(read.content) == {
                "user_info": {
                    "user_id": identity,
                    "spend": 3,
                    "max_budget": amount,
                    "budget_duration": "1mo",
                    "budget_reset_at": "2026-12-31T16:00:00Z",
                    "teams": [],
                }
            }
        rows: Final = await connection.execute('SELECT user_id, user_role FROM "LiteLLM_UserTable"')
        assert await rows.fetchall() == [(identity, "internal_user")]
        keys: Final = await connection.execute('SELECT COUNT(*) FROM "LiteLLM_VerificationToken"')
        assert await keys.fetchone() == (0,)


@pytest.mark.asyncio
async def test_team_creation_preserves_java_organization_readback_on_postgres(monkeypatch: pytest.MonkeyPatch) -> None:
    master: Final = "synthetic-master"
    headers: Final = {"Authorization": f"Bearer {master}"}
    create: Final = {"team_id": "synthetic-team", "team_alias": "Synthetic", "organization_id": "org"}
    response_json: Final = TypeAdapter(JsonObject)
    async with (
        native_key_database(monkeypatch, master) as (app, connection, _),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test", headers=headers) as client,
    ):
        absent: Final = await client.post("/team/new", json=create)
        assert absent.status_code == 503
        await connection.execute(
            """
            INSERT INTO "LiteLLM_BudgetTable" (budget_id, created_by, updated_by) VALUES ('budget', 'test', 'test');
            INSERT INTO "LiteLLM_OrganizationTable"
                (organization_id, organization_alias, budget_id, models, created_by, updated_by)
            VALUES ('org', 'Org', 'budget', '{}', 'test', 'test');
            """
        )
        created: Final = await client.post("/team/new", json=create)
        assert created.status_code == 200, created.text
        assert response_json.validate_json(created.content) == {**create, "models": [], "blocked": False}
        duplicate: Final = await client.post("/team/new", json={**create, "team_alias": "Duplicate", "blocked": True})
        assert duplicate.status_code == 503
        read: Final = await client.get("/team/info", params={"team_id": create["team_id"]})
        assert read.status_code == 200, read.text
        assert response_json.validate_json(read.content) == {
            "team_info": {
                **create,
                "models": [],
                "blocked": False,
                "max_budget": None,
                "model_aliases": None,
                "rpm_limit": None,
                "tpm_limit": None,
                "access_group_ids": [],
                "members_with_roles": [],
            }
        }


@pytest.mark.asyncio
async def test_key_block_and_unblock_reuse_native_admin_routes_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    master_key: Final = "synthetic-master"
    master: Final = {"Authorization": f"Bearer {master_key}"}

    async with (
        native_key_database(monkeypatch, master_key) as (app, connection, _),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as gateway,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=proxy_server.app), base_url="http://test") as native,
    ):
        generated: Final = await native.post(
            "/key/generate",
            headers=master,
            json={"key_alias": "synthetic-key-control", "duration": "1h", "rpm_limit": 42},
        )
        assert generated.status_code == 200
        plain: Final = _REQUEST_JSON.validate_json(generated.content)["key"]
        assert isinstance(plain, str)
        digest: Final = fingerprint(plain)
        session: Final = {"Authorization": f"Bearer {plain}"}
        payload: Final = {"key": digest}
        await connection.execute('UPDATE "LiteLLM_VerificationToken" SET spend = 0.026 WHERE token = %s', (digest,))

        admin_user: Final = await native.post(
            "/user/new",
            headers=master,
            json={"user_id": "synthetic-key-admin", "user_role": "proxy_admin", "auto_create_key": False},
        )
        assert admin_user.status_code == 200
        admin_key: Final = await native.post(
            "/key/generate", headers=master, json={"user_id": "synthetic-key-admin", "duration": "1h"}
        )
        assert admin_key.status_code == 200
        admin_plain: Final = _REQUEST_JSON.validate_json(admin_key.content)["key"]
        assert isinstance(admin_plain, str)
        admin: Final = {"Authorization": f"Bearer {admin_plain}"}

        async def saved_key() -> TupleRow:
            row: Final = await connection.execute(
                'SELECT blocked, settings_updated_at, spend, expires, rpm_limit FROM "LiteLLM_VerificationToken" WHERE token = %s',
                (digest,),
            )
            saved: Final = await row.fetchone()
            assert saved is not None
            return saved

        assert (await native.get("/v1/models", headers=session)).status_code == 200
        for actor in (master, admin):
            for path, blocked in (("/key/block", True), ("/key/unblock", False)):
                before = await saved_key()
                anonymous = await gateway.post(path, json=payload)
                refused = await gateway.post(path, headers=session, json=payload)
                native_refused = await native.post(path, headers=session, json=payload)
                invalid = await gateway.post(path, headers=actor, json={})
                missing = await gateway.post(path, headers=actor, json={"key": fingerprint("missing-key")})
                assert (anonymous.status_code, invalid.status_code, missing.status_code) == (401, 422, 404)
                assert refused.status_code in (401, 403)
                assert refused.status_code == native_refused.status_code
                assert _REQUEST_JSON.validate_json(refused.content) == _REQUEST_JSON.validate_json(
                    native_refused.content
                )
                assert await saved_key() == before

                updated = await gateway.post(path, headers=actor, json=payload)
                assert updated.status_code == 200
                assert _REQUEST_JSON.validate_json(updated.content)["blocked"] is blocked
                assert all(secret not in updated.text for secret in (plain, admin_plain, master_key))
                after = await saved_key()
                assert after[0] is blocked and after[1] is not None and after[1] != before[1]
                assert after[2:] == before[2:]
                assert (await native.get("/v1/models", headers=session)).status_code == (401 if blocked else 200)
        assert await (await connection.execute('SELECT count(*) FROM "LiteLLM_SpendLogs"')).fetchone() == (0,)
        assert await (
            await connection.execute('SELECT count(*) FROM "LiteLLM_DeletedVerificationToken"')
        ).fetchone() == (0,)


@pytest.mark.asyncio
async def test_key_delete_reuses_native_revocation_on_postgres(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    master_key: Final = "synthetic-master"
    master: Final = {"Authorization": f"Bearer {master_key}"}
    plain: Final = "sk-synthetic-revocation-plain"
    plain_hash: Final = fingerprint(plain)
    digests: Final = (plain_hash, *(fingerprint(label) for label in ("hash", "alias", "fallback", "keep")))
    duplicate_hash: Final = digests[1]
    keeper_hash: Final = digests[-1]
    missing: Final = fingerprint("synthetic-missing")
    unmatched_plain: Final = "synthetic-unmatched-plaintext"
    key_aliases: Final = tuple(f"dw-session-{index}" for index in range(len(digests)))
    group: Final = "synthetic-access-group"
    alerts: Final = list[JsonObject]()
    caplog.set_level(DEBUG, logger="LiteLLM Proxy")

    async def capture_alert(key_event: VirtualKeyEvent, event_name: str, alert_type: object) -> None:
        alerts.append(_REQUEST_JSON.validate_json(key_event.model_dump_json()))

    monkeypatch.setattr(
        proxy_server.proxy_logging_obj.slack_alerting_instance, "send_virtual_key_event_slack", capture_alert
    )
    async with native_key_database(monkeypatch, master_key) as (app, connection, cache):
        await connection.execute(
            """INSERT INTO "LiteLLM_VerificationToken" (token, key_alias, access_group_ids)
               SELECT token, key_alias, ARRAY[%s] FROM unnest(%s::text[], %s::text[]) AS keys(token, key_alias)""",
            (group, list(digests), list(key_aliases)),
        )
        await connection.execute(
            """INSERT INTO "LiteLLM_AccessGroupTable" (access_group_id, access_group_name, assigned_key_ids, updated_at)
               VALUES (%s, %s, %s, now())""",
            (group, group, list(digests)),
        )
        await connection.execute(
            """INSERT INTO "LiteLLM_SpendLogs" (request_id, call_type, api_key, spend, "startTime", "endTime")
               VALUES ('before-delete', 'aresponses', %s, 0.026, now(), now())""",
            (plain_hash,),
        )
        await cache.async_set_cache(key=plain_hash, value={"token": plain_hash}, local_only=True)

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            denied: Final = await client.post(
                "/key/delete", headers={"Authorization": f"Bearer {plain}"}, json={"keys": [plain_hash]}
            )
            assert denied.status_code == 403
            assert _REQUEST_JSON.validate_json(denied.content)["error"] == {
                "message": "master_key_required",
                "type": "master_key_required",
            }
            malformed: Final = await client.post(
                "/key/delete", headers={"Authorization": f"Bearer {plain} extra"}, json={"keys": [plain_hash]}
            )
            assert malformed.is_client_error
            assert plain not in malformed.text
            non_object: Final = await client.post("/key/delete", headers=master, json=[plain])
            assert non_object.is_client_error
            assert plain not in non_object.text
            key_info: Final = await client.get("/key/info", headers=master, params={"key": plain_hash})
            assert key_info.status_code == 200, key_info.text
            key_body: Final = _REQUEST_JSON.validate_json(key_info.content)
            live: Final = _REQUEST_JSON.validate_python(key_body["info"])
            assert key_body["key"] == plain_hash
            assert (live["key_alias"], live["status"]) == (key_aliases[0], "active")
            assert "token" not in live and plain not in key_info.text and master_key not in key_info.text
            anonymous: Final = await client.get("/key/info", params={"key": plain_hash})
            session: Final = await client.get(
                "/key/info", headers={"Authorization": f"Bearer {plain}"}, params={"key": plain_hash}
            )
            assert (anonymous.status_code, session.status_code) == (401, 403)
            for query in ((), (("key", missing),), (("key", plain),), (("key", plain_hash), ("key", plain))):
                not_found = await client.get("/key/info", headers=master, params=query)
                assert not_found.status_code == 404, not_found.text
                error_info = _REQUEST_JSON.validate_python(_REQUEST_JSON.validate_json(not_found.content)["error"])
                assert (error_info["message"], error_info["type"], error_info["param"]) == (
                    "Key not found in database",
                    "not_found_error",
                    "key",
                )
                assert plain not in not_found.text and master_key not in not_found.text
            invalid_payloads: Final[tuple[JsonObject, ...]] = ({}, {"keys": [False]}, {"key_aliases": [{}]})
            for payload in invalid_payloads:
                response = await client.post("/key/delete", headers=master, json=payload)
                assert response.status_code == 422, response.text

            for payload, expected in (
                (
                    {
                        "keys": [plain, plain_hash, missing, unmatched_plain],
                        "key_aliases": [key_aliases[-1]],
                        "extra": True,
                    },
                    [plain, plain_hash, missing, unmatched_plain],
                ),
                ({"keys": [duplicate_hash, duplicate_hash]}, [duplicate_hash, duplicate_hash]),
                ({"key_aliases": [key_aliases[2]]}, [key_aliases[2]]),
                ({"keys": [], "key_aliases": [key_aliases[3]]}, [key_aliases[3]]),
            ):
                response = await client.post("/key/delete", headers=master, json=payload)
                assert response.status_code == 200, response.text
                assert _REQUEST_JSON.validate_json(response.content) == {"deleted_keys": expected}

            for payload in ({"keys": [plain_hash, missing]}, {"key_aliases": ["dw-session-missing"]}):
                response = await client.post("/key/delete", headers=master, json=payload)
                assert response.status_code == 404, response.text
                error = _REQUEST_JSON.validate_python(_REQUEST_JSON.validate_json(response.content)["error"])
                assert (error["type"], str(error["code"]), error["param"]) == (
                    "invalid_request_error",
                    "404",
                    None,
                )

            archived: Final = await client.get("/key/info", headers=master, params={"key": plain_hash})
            assert archived.status_code == 200, archived.text
            archived_body: Final = _REQUEST_JSON.validate_json(archived.content)
            archived_info: Final = _REQUEST_JSON.validate_python(archived_body["info"])
            assert (archived_body["key"], archived_info["status"]) == (plain_hash, "deleted")
            assert archived_info["deleted_at"] is not None and "token" not in archived_info

            active: Final = await client.get("/key/list", headers=master, params={"key_alias": key_aliases[0]})
            assert active.status_code == 200, active.text
            assert _REQUEST_JSON.validate_json(active.content)["keys"] == []

        remaining: Final = await connection.execute('SELECT token FROM "LiteLLM_VerificationToken"')
        assert await remaining.fetchall() == [(keeper_hash,)]
        revoked: Final = await connection.execute(
            """SELECT token, key_alias FROM "LiteLLM_DeletedVerificationToken" ORDER BY key_alias"""
        )
        assert await revoked.fetchall() == list(zip(digests[:-1], key_aliases[:-1], strict=True))
        spend: Final = await connection.execute('SELECT api_key, spend FROM "LiteLLM_SpendLogs"')
        assert await spend.fetchall() == [(plain_hash, 0.026)]
        groups: Final = await connection.execute('SELECT assigned_key_ids FROM "LiteLLM_AccessGroupTable"')
        assert await groups.fetchall() == [([keeper_hash],)]
        assert await cache.async_get_cache(key=plain_hash, local_only=True) is None
        assert tuple(event["request_kwargs"] for event in alerts) == (
            {"key_count": 4, "key_alias_count": 1},
            {"key_count": 2, "key_alias_count": 0},
            {"key_count": 0, "key_alias_count": 1},
            {"key_count": 0, "key_alias_count": 1},
        )
        assert "requested_revocations=4" in caplog.text
        assert plain not in caplog.text
        assert unmatched_plain not in caplog.text


@pytest.mark.asyncio
async def test_master_key_list_scopes_and_orders_pages_on_postgres(monkeypatch: pytest.MonkeyPatch) -> None:
    master_key: Final = "synthetic-master"
    master: Final = {"Authorization": f"Bearer {master_key}"}
    async with (
        native_key_database(monkeypatch, master_key) as (app, connection, _),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(
            """INSERT INTO "LiteLLM_BudgetTable" (budget_id, created_by, updated_by)
               VALUES ('test-budget', 'test', 'test')"""
        )
        await connection.execute("""INSERT INTO "LiteLLM_OrganizationTable"
               (organization_id,organization_alias,budget_id,created_by,updated_by,updated_at)
               SELECT value,value,'test-budget','test','test',now()
               FROM unnest(ARRAY['org','other-org','default-size']) AS organizations(value)""")
        await connection.execute(
            """INSERT INTO "LiteLLM_VerificationToken"
               (token,key_alias,organization_id,team_id,user_id,created_at,tpm_limit) VALUES
               ('b','z-old','org','team','user','2026-11-11',3),
               ('c','c-middle','org','team','user','2026-11-12 01:00',NULL),
               ('a','a-middle','org','team','user','2026-11-12',1),
               ('d','b-new','org','team','user','2026-11-13',2),
               ('other-org','other-org','other-org','team','user','2026-11-14',4),
               ('other-user','other-user','org','team','someone','2026-11-14',4),
               ('other-team','other-team','org','other-team','user','2026-11-14',4)"""
        )
        filters: Final = {
            "organization_id": "org",
            "team_id": "team",
            "user_id": "user",
            "size": "3",
        }

        async def query(
            params: Mapping[str, str],
        ) -> tuple[tuple[object, ...], object, object, object]:
            response: Final = await client.get(
                "/key/list",
                headers=master,
                params={**filters, **params, "return_full_object": "true"},
            )
            assert response.status_code == 200, response.text
            document: Final = _REQUEST_JSON.validate_json(response.content)
            keys: Final = TypeAdapter(tuple[JsonObject, ...]).validate_python(document["keys"])
            assert all(row["spend"] == 0 and row["api_key"] is None for row in keys)
            assert master_key not in response.text
            return (
                tuple(row["key_alias"] for row in keys),
                document["total_count"],
                document.get("total_pages"),
                document["current_page"],
            )

        assert await query({}) == (("b-new", "c-middle", "a-middle"), 4, 2, 1)
        assert await query({"page": "2"}) == (("z-old",), 4, 2, 2)
        assert await query({"page": "3"}) == ((), 4, 2, 3)
        assert await query({"organization_id": "missing"}) == ((), 0, 0, 1)
        assert await query({"organization_id": "other-org"}) == (
            ("other-org",),
            1,
            1,
            1,
        )
        assert await query({"sort_by": "created_at", "sort_order": "ASC", "size": "4"}) == (
            ("z-old", "a-middle", "c-middle", "b-new"),
            4,
            1,
            1,
        )
        assert await query({"sort_by": "created_at", "sort_order": "desc", "size": "4"}) == (
            ("b-new", "c-middle", "a-middle", "z-old"),
            4,
            1,
            1,
        )
        assert await query({"sort_by": "tpm_limit", "sort_order": "desc", "size": "4"}) == (
            ("z-old", "b-new", "a-middle", "c-middle"),
            4,
            1,
            1,
        )
        fuzzy: Final = {"substring_matching": "true"}
        assert await query({"key_alias": "MIDDLE"}) == ((), 0, 0, 1)
        assert await query({**fuzzy, "key_alias": "MIDDLE", "user_id": "USE"}) == (
            ("c-middle", "a-middle"),
            2,
            1,
            1,
        )
        assert await query({**fuzzy, "key_alias": "%"}) == (
            ("b-new", "c-middle", "a-middle"),
            4,
            2,
            1,
        )
        assert await query({**fuzzy, "key_alias": "_"}) == (
            ("b-new", "c-middle", "a-middle"),
            4,
            2,
            1,
        )
        assert await query({**fuzzy, "key_alias": r"\%"}) == ((), 0, 0, 1)
        assert await query({**fuzzy, "key_alias": "MIDDLE", "team_id": "other-team"}) == ((), 0, 0, 1)
        assert await query({**fuzzy, "key_alias": "MIDDLE", "organization_id": "other-org"}) == ((), 0, 0, 1)
        assert await query({"key_hash": "b"}) == (("z-old",), 1, 1, 1)
        assert await query({"key_hash": "b", "organization_id": "other-org"}) == (
            (),
            0,
            0,
            1,
        )
        assert await query({"search": "b", "size": "4"}) == (
            ("b-new", "z-old"),
            2,
            1,
            1,
        )
        assert await query({"search": "MIDDLE", "key_hash": "a"}) == (
            ("a-middle",),
            1,
            1,
            1,
        )
        assert await query({"search": "MISSING"}) == ((), 0, 0, 1)
        await connection.execute(
            """INSERT INTO "LiteLLM_VerificationToken" (token, key_alias, organization_id)
               SELECT 'page-test-' || n, 'page-test-' || n, 'default-size'
               FROM generate_series(1, 12) AS n"""
        )
        default_size: Final = await client.get("/key/list", headers=master, params={"organization_id": "default-size"})
        assert default_size.status_code == 200, default_size.text
        data: Final = _REQUEST_JSON.validate_json(default_size.content)
        assert len(TypeAdapter(tuple[str, ...]).validate_python(data["keys"])) == 10
        assert (data["total_count"], data["total_pages"]) == (12, 2)
        for field, value, bound, message in (
            ("page", 0, "greater_than_equal", "Input should be greater than or equal to 1"),
            ("size", 101, "less_than_equal", "Input should be less than or equal to 100"),
        ):
            bad_page = await client.get("/key/list", headers=master, params={field: value})
            assert bad_page.status_code == 422
            assert _REQUEST_JSON.validate_json(bad_page.content) == {
                "detail": [{"type": bound, "loc": ["query", field], "msg": message}]
            }
        malformed_page: Final = await client.get("/key/list", headers=master, params={"page": "sk-synthetic-value"})
        assert malformed_page.status_code == 422
        assert "sk-synthetic-value" not in malformed_page.text
        invalid_sort: Final = await client.get("/key/list", headers=master, params={"sort_by": "unknown_sort"})
        assert invalid_sort.status_code == 400, invalid_sort.text
        no_master: Final = await client.get("/key/list", params=filters)
        assert no_master.status_code == 401, no_master.text
        assert _REQUEST_JSON.validate_json(no_master.content) == {
            "error": {
                "message": "Authentication Error, No api key passed in.",
                "type": "auth_error",
                "param": None,
                "code": "401",
            }
        }


@pytest.mark.parametrize(
    "client_metadata",
    (
        pytest.param({"session_id": "desktop-correlation-only"}, id="session-only"),
        pytest.param(
            {
                "session_id": "desktop-correlation-only",
                "thread_id": "desktop-thread",
                "turn_id": "desktop-turn",
                "x-codex-installation-id": "desktop-installation",
                "x-codex-window-id": "desktop-window",
                "x-codex-turn-metadata": '{"turn":"synthetic"}',
            },
            id="desktop",
        ),
    ),
)
def test_client_metadata_does_not_enter_provider_options_or_budget_input(client_metadata: JsonObject) -> None:
    baseline, baseline_options, _ = parse_responses_request(_RESPONSES_BODY, ())
    request, options, body = parse_responses_request({**_RESPONSES_BODY, "client_metadata": dict(client_metadata)}, ())
    assert body["client_metadata"] == client_metadata
    assert request == baseline
    assert options == baseline_options == {"input": "hello", "stream": True}
    assert estimate_input(request.input, options) == estimate_input(baseline.input, baseline_options)


@pytest.mark.parametrize("cache_control", ({"no-cache": "true", "ttl": 2, "namespace": "café"}, None, ["no-cache"]))
def test_responses_cache_controls_keep_native_json_types(cache_control: JsonValue) -> None:
    baseline, baseline_options, _ = parse_responses_request(_RESPONSES_BODY, ())
    request, options, _ = parse_responses_request({**_RESPONSES_BODY, "cache": cache_control, "caching": False}, ())
    assert options == {**baseline_options, "cache": cache_control, "caching": False}
    assert estimate_input(request.input, options) == estimate_input(baseline.input, baseline_options)


@pytest.mark.parametrize(
    "order",
    (
        ("input", "stream", "max_output_tokens"),
        ("input", "max_output_tokens", "stream"),
        ("max_output_tokens", "stream", "input"),
        ("max_output_tokens", "input"),
    ),
)
def test_responses_provider_fields_keep_request_order(order: tuple[str, ...]) -> None:
    values: Final[JsonObject] = {"input": "hello", "stream": False, "max_output_tokens": 64}
    raw: Final = {**{name: values[name] for name in order}, "model": "synthetic-model"}
    _, options, _ = parse_responses_request(raw, ())
    assert tuple(options) == order
    assert options == {name: values[name] for name in order}


@pytest.mark.parametrize("preset", (None, "synthetic-preset"))
def test_spend_cache_key_does_not_change_request_params(monkeypatch: pytest.MonkeyPatch, preset: str | None) -> None:
    monkeypatch.setattr(litellm, "cache", Cache())
    params: Final = {"preset_cache_key": preset} if preset is not None else {}
    fields: Final = {"model": "synthetic-model", "input": "hello", "litellm_params": params}

    record: Final = cache_log_record(fields, "synthetic-call")

    assert record is not None and not record.hit
    assert record.key == (preset or sha256(b"model: synthetic-modelinput: hello").hexdigest())
    assert params == ({"preset_cache_key": preset} if preset is not None else {})


_UNTRUSTED_GUARDRAIL_CONTROL_CASES: Final[tuple[JsonObject, ...]] = (
    {"guardrails": None},
    {"guardrails": "parity-selected-pre"},
    {"guardrails": [1]},
    {"guardrails": [{"parity-selected-pre": {"extra_body": {}}}]},
    {"metadata": {"guardrails": ["parity-selected-pre"]}},
    {"metadata": {"user_api_key_metadata": {"disable_global_guardrails": True}}},
    {"metadata": {"_guardrail_pipelines": []}},
    {"metadata": {"callbacks": ["untrusted"]}},
    {"metadata": {"session_id": "untrusted"}},
    {"metadata": {"dd_site": "untrusted"}},
    {"client_metadata": {"policies": "untrusted"}},
    {"litellm_metadata": {"user_api_key_org_id": "untrusted"}},
)


@pytest.mark.parametrize("fields", _UNTRUSTED_GUARDRAIL_CONTROL_CASES)
def test_responses_rejects_untrusted_guardrail_controls(fields: JsonObject) -> None:
    with pytest.raises(PublicError) as exc_info:
        parse_responses_request({**_RESPONSES_BODY, **fields}, ())
    assert exc_info.value.status == 400


@pytest.mark.parametrize("timeout", (0.05, 5, None, 0, -1, "5", True))
def test_responses_timeout_is_a_transport_option(timeout: JsonValue) -> None:
    timeouts: Final = {name: timeout for name in ("timeout", "request_timeout", "stream_timeout")}
    request, options, _ = parse_responses_request({**_RESPONSES_BODY, **timeouts}, ())
    assert _REQUEST_JSON.dump_json(
        {
            "timeout": request.timeout,
            "request_timeout": request.request_timeout,
            "stream_timeout": request.stream_timeout,
        }
    ) == _REQUEST_JSON.dump_json(timeouts)
    assert options == {"input": "hello", "stream": True}


@pytest.mark.parametrize(
    ("fields", "message"),
    (
        ({"client_metadata": {"x-litellm-team-id": "foreign-team"}}, "NATIVE_SESSION_ATTRIBUTION_INVALID"),
        ({"client_metadata": {"tags": ["foreign-tag"]}}, "NATIVE_SESSION_ATTRIBUTION_INVALID"),
        ({"client_metadata": {"trace": 123}}, "invalid_responses_request"),
        ({"client_metadata": "synthetic"}, "invalid_responses_request"),
        ({"key_alias": "untrusted"}, "unsupported_responses_parameter"),
        ({"api_base": "https://untrusted.test/v1", "top_logprobs": 2}, "unsupported_responses_parameter"),
        ({"client": "untrusted", "stream_options": None}, "unsupported_responses_parameter"),
        ({"fallbacks": ["untrusted"], "context_management": []}, "unsupported_responses_parameter"),
        ({"metadata": {"user_api_key_alias": "untrusted"}}, "unsupported_responses_metadata"),
        ({"client_metadata": {"user_api_key_alias": "untrusted"}}, "unsupported_responses_metadata"),
        ({"future_option": True}, "unsupported_responses_parameter"),
        ({"client_metadata": {"session_id": 123}}, "invalid_responses_request"),
        (
            {"session_id": "untrusted", "client_metadata": {"session_id": "desktop"}},
            "unsupported_responses_parameter",
        ),
        (
            {"metadata": {"session_id": "untrusted"}, "client_metadata": {"session_id": "desktop"}},
            "unsupported_responses_metadata",
        ),
        ({"client_metadata": {"session_id": "desktop", "trace_id": "untrusted"}}, "unsupported_responses_metadata"),
        ({"client_metadata": {"session_id": "desktop", "policies": "untrusted"}}, "unsupported_responses_metadata"),
    ),
)
def test_responses_rejects_unsafe_metadata_and_unknown_options(fields: Mapping[str, JsonValue], message: str) -> None:
    with pytest.raises(PublicError, match=message) as rejection:
        parse_responses_request({**_RESPONSES_BODY, **fields}, ())
    assert rejection.value.status == 400


def test_callback_source_is_published_only_for_new_successful_registrations(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    class RetiredCallback(CustomLogger):
        pass

    config: Final = proxy_server.ProxyConfig()
    previous: Final = CustomLogger()
    pending: Final = RetiredCallback()
    scalar: Final = CustomLogger()
    observed: Final = list[tuple[CustomLogger, ...]]()
    config_path: Final = str(tmp_path / "config.yaml")
    monkeypatch.setattr(litellm, "callbacks", [previous])

    def load_callback(value: str, config_file_path: str) -> object:
        assert config_file_path == config_path
        if value == "fixture.scalar":
            return scalar
        if value == "fixture.function":
            return load_callback
        return object()

    def observe(callbacks: tuple[CustomLogger, ...]) -> None:
        observed.append(callbacks)
        config.sync_configured_custom_callbacks(callbacks)

    monkeypatch.setattr("litellm.proxy.common_utils.callback_utils.get_instance_fn", load_callback)
    with pytest.raises(ValueError, match=r"fixture\.invalid"):
        initialize_callbacks_on_proxy(
            [pending, "fixture.invalid"], False, config_path, {}, on_custom_callbacks_registered=observe
        )
    assert litellm.callbacks == [previous]
    assert not observed
    assert not config.is_configured_custom_callback(pending)

    initialize_callbacks_on_proxy(
        [previous, pending, pending], False, config_path, {}, on_custom_callbacks_registered=observe
    )
    assert observed == [(pending,)]
    assert config.is_configured_custom_callback(pending)
    assert not config.is_configured_custom_callback(previous)

    initialize_callbacks_on_proxy("fixture.scalar", False, config_path, {}, on_custom_callbacks_registered=observe)
    assert litellm.callbacks == [scalar]
    assert observed == [(pending,), (scalar,)]
    assert config.is_configured_custom_callback(scalar)
    litellm.logging_callback_manager.add_litellm_callback(pending)
    assert litellm.callbacks == [scalar, pending]
    assert not config.is_configured_custom_callback(pending)

    initialize_callbacks_on_proxy("fixture.function", False, config_path, {}, on_custom_callbacks_registered=observe)
    assert litellm.callbacks == [load_callback]
    assert observed == [(pending,), (scalar,), ()]
    assert not config.is_configured_custom_callback(scalar)


@pytest.mark.parametrize(
    "resource",
    (
        {"type": "input_file", "file_id": "file-other-org"},
        {"type": "input_image", "file_id": "file-other-org"},
        {"type": "item_reference", "id": "item-other-org"},
    ),
)
def test_responses_checks_nested_resource_ownership_before_request_and_after_hook(resource: JsonObject) -> None:
    fields: Final[JsonObject] = {**_RESPONSES_BODY, "input": [{"role": "user", "content": [dict(resource)]}]}
    with pytest.raises(PublicError, match="unverified_responses_resource"):
        parse_responses_request(fields, ())
    with pytest.raises(RequestHookError, match="unverified_responses_resource"):
        checked_hook_edits(fields, _RESPONSES_BODY, "call-owned")


@pytest.mark.parametrize(
    "tool",
    (
        {"type": "file_search", "vector_store_ids": ["vs-other-org"]},
        {"type": "code_interpreter", "container": "cntr-other-org"},
        {"type": "code_interpreter", "container": {"type": "auto", "file_ids": ["file-other-org"]}},
        {"type": "shell", "environment": {"type": "container_reference", "container_id": "cntr-other-org"}},
    ),
)
def test_responses_checks_hosted_tool_resource_ownership(tool: JsonObject) -> None:
    with pytest.raises(PublicError, match="unverified_responses_resource"):
        parse_responses_request({**_RESPONSES_BODY, "tools": [dict(tool)]}, ())


def test_inline_content_and_function_schema_do_not_reference_hosted_resources() -> None:
    body: Final[JsonObject] = {
        **_RESPONSES_BODY,
        "input": [{"role": "user", "content": [{"type": "input_file", "file_data": "inline"}]}],
        "tools": [
            {
                "type": "function",
                "name": "lookup",
                "parameters": {"type": "object", "properties": {"file_id": {"type": "string"}}},
            }
        ],
    }
    _, _, accepted = parse_responses_request(body, ())
    assert accepted["input"] == body["input"]
    assert accepted["tools"] == body["tools"]


@pytest.mark.parametrize(
    ("mutation", "expected_status"),
    (
        pytest.param("", 0, id="healthy"),
        pytest.param(None, 1, id="empty"),
        pytest.param('ALTER TABLE "LiteLLM_BudgetWindowSpend" ALTER COLUMN spend TYPE text', 1, id="wrong-spend-type"),
        pytest.param('ALTER TABLE "LiteLLM_BudgetWindowSpend" DROP COLUMN spend', 1, id="missing-spend"),
        pytest.param('DROP TABLE "Daswork_SettlementReceipt"', 1, id="missing-receipts"),
        pytest.param('DROP TABLE "LiteLLM_DailyTagSpend"', 1, id="missing-tag-report-storage"),
        pytest.param('DROP TABLE "LiteLLM_DailyTeamSpend"', 1, id="missing-team-report-storage"),
        pytest.param(
            'ALTER TABLE "LiteLLM_DailyTagSpend" DROP CONSTRAINT "LiteLLM_DailyTagSpend_daily_bucket"; '
            'CREATE UNIQUE INDEX wrong_bucket ON "LiteLLM_DailyTagSpend" (tag, date)',
            1,
            id="incorrect-tag-report-index",
        ),
        pytest.param(
            'ALTER TABLE "LiteLLM_DailyOrganizationSpend" ALTER COLUMN api_requests TYPE integer',
            1,
            id="wrong-report-counter-type",
        ),
        pytest.param('ALTER TABLE "Daswork_SettlementReceipt" SET UNLOGGED', 1, id="unlogged-receipts"),
        pytest.param(
            'ALTER TABLE "Daswork_SettlementReceipt" DROP CONSTRAINT "Daswork_SettlementReceipt_pkey"',
            1,
            id="missing-receipt-primary-key",
        ),
        pytest.param("DROP INDEX daswork_session_alias", 1, id="missing-index"),
        pytest.param(
            "DROP INDEX daswork_session_alias; "
            'CREATE UNIQUE INDEX daswork_session_alias ON "LiteLLM_VerificationToken" (key_alias) '
            "WHERE key_alias LIKE 'different-%'",
            1,
            id="wrong-predicate",
        ),
        pytest.param(
            "DROP INDEX daswork_session_alias; "
            'CREATE UNIQUE INDEX daswork_session_alias ON "LiteLLM_VerificationToken" (token) '
            "WHERE key_alias LIKE 'dw-session-%'",
            1,
            id="wrong-column",
        ),
        pytest.param(
            "DROP INDEX daswork_session_alias; CREATE TABLE unrelated (key_alias text); "
            "CREATE UNIQUE INDEX daswork_session_alias ON unrelated (key_alias) WHERE key_alias LIKE 'dw-session-%'",
            1,
            id="wrong-table",
        ),
    ),
)
def test_startup_schema_check_rejects_incompatible_metadata(mutation: str | None, expected_status: int) -> None:
    dsn: Final = environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for schema startup checks")

    schema: Final = f"schema_test_{uuid4().hex}"
    namespace: Final = sql.Identifier(schema)
    with Connection.connect(dsn, autocommit=True) as connection:
        connection.execute(sql.SQL("CREATE SCHEMA {}").format(namespace))
        try:
            if mutation is not None:
                with connection.transaction():
                    connection.execute(sql.SQL("SET LOCAL search_path TO {}").format(namespace))
                    connection.execute(_STARTUP_TABLES + daily_tables(""))
                    extension: Final = files("daswork_enterprise").joinpath("schema.sql").read_text(encoding="utf-8")
                    connection.execute(sql.SQL(extension), prepare=False)  # pyright: ignore[reportArgumentType]  # package-owned static DDL
                    if mutation:
                        connection.execute(sql.SQL(mutation))  # pyright: ignore[reportArgumentType]  # test-owned static DDL
            result: Final = run(
                (executable, "-P", "-m", "daswork_enterprise", "--check-schema"),
                env={
                    **environ,
                    "DATABASE_URL": make_conninfo(
                        dsn, options=f"-c search_path={schema} -c default_transaction_read_only=on"
                    ),
                    "PYTHONPATH": str(Path(__file__).resolve().parents[2]),
                },
                capture_output=True,
                check=False,
                text=True,
                timeout=15,
            )
            assert result.returncode == expected_status, result.stderr
            assert result.stderr == ("Daswork startup check failed (ValueError)\n" if expected_status else "")
        finally:
            connection.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(namespace))


def test_empty_license_skips_remote_validation_at_startup() -> None:
    result: Final = run(
        (
            executable,
            "-c",
            dedent("""
                from sys import addaudithook

                destinations = []

                def deny_network(event, args):
                    if event == "socket.getaddrinfo":
                        destinations.append(args[0])
                    if event in {"socket.getaddrinfo", "socket.connect"}:
                        raise OSError("Network disabled in the startup test")

                addaudithook(deny_network)
                from daswork_enterprise.app import create_app
                from daswork_enterprise.settings import Settings

                create_app(Settings.model_validate({
                    "config": {"general_settings": {"coordination_redis": {"host": "localhost"}}},
                    "database_url": "postgresql://localhost/synthetic",
                    "master_key": "synthetic-master",
                    "admission_endpoint": "https://localhost/admission",
                    "admission_ca": "/synthetic-ca.pem",
                }))
                assert "license.litellm.ai" not in destinations, destinations
                """),
        ),
        env={
            **environ,
            "LITELLM_LICENSE": "",
            "LITELLM_LOCAL_MODEL_COST_MAP": "true",
            "NO_PROXY": "*",
            "no_proxy": "*",
        },
        capture_output=True,
        check=False,
        text=True,
        timeout=150,
    )
    assert result.returncode == 0, result.stderr


@pytest.mark.asyncio
@pytest.mark.parametrize("cipher", ("xsalsa20-poly1305", "aes-256-gcm"))
async def test_responses_id_policy_accepts_native_managed_ids_and_respects_opt_out(
    monkeypatch: pytest.MonkeyPatch, cipher: str
) -> None:
    monkeypatch.setattr(proxy_server, "general_settings", {"encryption_algorithm": cipher})
    salt: Final = SecretStr("synthetic-key")
    monkeypatch.setenv("LITELLM_SALT_KEY", salt.get_secret_value())
    upstream_id: Final = "resp_provider_turn"
    plaintext: Final = f"litellm_proxy:responses_api:response_id:{upstream_id};user_id:employee;team_id:team"
    public_id: Final = f"resp_{encrypt_value_helper(plaintext, new_encryption_key=salt.get_secret_value())}"
    auth: Final = UserAPIKeyAuth(user_id="employee", team_id="team")
    native: Final = NativeResponsesIDSecurity()
    emitted: Final = await native.async_post_call_success_hook(  # pyright: ignore[reportUnknownMemberType]  # native callback accepts an untyped request dict
        {}, auth, ResponsesAPIResponse(id=upstream_id, created_at=0, output=[])
    )
    assert isinstance(emitted, ResponsesAPIResponse)
    assert emitted.id != upstream_id
    compatible: Final = ResponseIDSecurity(salt, allow_unmanaged=True)
    disabled: Final = ResponseIDSecurity(salt, disabled=True)
    assert native.authorize_response_id(public_id, auth) == upstream_id
    assert compatible.authorize(public_id, "employee", "team") == upstream_id
    assert compatible.authorize(emitted.id, "employee", "team") == upstream_id
    assert compatible.authorize(upstream_id, "other-employee", "team") == upstream_id
    with pytest.raises(PublicError, match="user who owns this key") as rejection:
        compatible.authorize(public_id, "other-employee", "team")
    assert rejection.value.status == 403
    with pytest.raises(PublicError, match="team associated with this key") as team_rejection:
        compatible.authorize(public_id, "employee", "other-team")
    assert team_rejection.value.status == 403
    assert disabled.authorize(public_id, "other-employee", "team") == upstream_id
    assert disabled.seal(upstream_id, "employee", "team") == upstream_id
    sealed: Final = compatible.seal(upstream_id, "employee", "team")
    assert compatible.authorize(sealed, "employee", "team") == upstream_id
    assert native.authorize_response_id(sealed, auth) == upstream_id

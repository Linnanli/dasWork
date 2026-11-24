import asyncio
import os
import socket
from base64 import b64encode
from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping, Sequence
from contextlib import AbstractAsyncContextManager, asynccontextmanager, nullcontext
from csv import DictReader
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from io import StringIO
from itertools import product
from logging import DEBUG
from pathlib import Path
from re import sub
from textwrap import dedent
from types import SimpleNamespace
from typing import Final, Literal, LiteralString, TypedDict, cast  # noqa: TID251  # Redis omits the pipeline reply type
from uuid import UUID, uuid4

import anyio
import httpx
import pytest
from aiohttp import ClientSession, web
from anyio.lowlevel import checkpoint_if_cancelled
from fastapi import FastAPI, HTTPException, Request
from opentelemetry.trace import Span
from prisma import Json
from prisma.errors import PrismaError
from prisma.types import LiteLLM_VerificationTokenCreateInput
from psycopg import AsyncConnection, sql
from psycopg.errors import CheckViolation, UniqueViolation
from psycopg.rows import DictRow, dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, JsonValue, SecretStr, TypeAdapter, ValidationError
from redis.asyncio import Redis
from redis.asyncio.client import Pipeline
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import RedisError
from redis.exceptions import TimeoutError as RedisTimeoutError
from starlette.types import Message, Receive, Scope, Send
from typing_extensions import ReadOnly
from yaml import safe_load

import litellm
from daswork_enterprise.app import (
    admission_dep,
    create_app,
    ledger_dep,
    rate_limiter_dep,
    report_reader,
    subjects_dep,
    utc_now,
)
from daswork_enterprise.batching import Batcher
from daswork_enterprise.contracts import (
    BudgetExceededError,
    JsonObject,
    KeyAliasConflict,
    KeyUpdateNotFound,
    PublicError,
    month_start,
)
from daswork_enterprise.inference import settled
from daswork_enterprise.ledger import Binding, FailedAttemptCharge, Fee, Ledger, Reservation
from daswork_enterprise.models import Deployment, DeploymentPlan, ResponseCacheRecord, ResponseUsage
from daswork_enterprise.reporting import ReportingReader
from daswork_enterprise.response_ids import ResponseIDSecurity
from daswork_enterprise.security import Admission, fingerprint
from daswork_enterprise.settings import Settings
from daswork_enterprise.storage import Database
from daswork_enterprise.subjects import Subjects
from daswork_enterprise.tests.daily_spend import DAILY_TABLES
from daswork_enterprise.tests.native_key_database import native_key_postgres
from litellm import APIConnectionError, AuthenticationError, BadRequestError, RateLimitError, Router
from litellm.caching.caching import Cache
from litellm.caching.dual_cache import DualCache
from litellm.caching.in_memory_cache import InMemoryCache
from litellm.caching.llm_caching_handler import LLMClientCache
from litellm.caching.redis_cache import RedisCache, RedisCircuitBreakerOpenError
from litellm.constants import (
    LITELLM_CLIENT_DISCONNECT_DETAIL,
    RETURN_RAW_MODEL_NAME_METADATA_KEY,
    UNKNOWN_MODEL_SPEND_LOG_MODEL,
)
from litellm.exceptions import Timeout
from litellm.integrations.custom_guardrail import CustomGuardrail
from litellm.integrations.custom_logger import CustomLogger
from litellm.litellm_core_utils.litellm_logging import Logging
from litellm.llms.custom_httpx.http_handler import UPLOAD_COMPLETED_BEFORE_TIMEOUT, AsyncHTTPHandler
from litellm.llms.openai.responses.transformation import OpenAIResponsesAPIConfig
from litellm.models.credentials import CredentialItem
from litellm.models.model import LiteLLM_ProxyModelTable
from litellm.proxy import proxy_server
from litellm.proxy._types import (
    GenerateKeyRequest,
    LitellmUserRoles,
    ProxyException,
    ReconcileOutcome,
    UpdateKeyRequest,
    UserAPIKeyAuth,
)
from litellm.proxy.auth.auth_checks import delete_cache_key_objects
from litellm.proxy.auth.user_api_key_auth import user_api_key_auth
from litellm.proxy.common_request_processing import await_routed_proxy_call
from litellm.proxy.common_utils.callback_utils import (
    initialize_callbacks_on_proxy,  # pyright: ignore[reportUnknownVariableType]  # OSS YAML loader accepts untyped configuration
)
from litellm.proxy.common_utils.user_api_key_cache import UserApiKeyCache
from litellm.proxy.credential_endpoints.endpoints import CredentialHelperUtils
from litellm.proxy.guardrails.guardrail_registry import InMemoryGuardrailHandler
from litellm.proxy.guardrails.init_guardrails import (
    init_guardrails_v2,  # pyright: ignore[reportUnknownVariableType]  # OSS loader accepts the parsed YAML shape
)
from litellm.proxy.hooks.parallel_request_limiter_v3 import (
    PARALLEL_ACQUIRE_SCRIPT,
    PARALLEL_RELEASE_SCRIPT,
    RATE_LIMIT_UNVERIFIABLE_MESSAGE,
    PROXY_MaxParallelRequestsHandler_v3,
    RateLimitDescriptor,
)
from litellm.proxy.hooks.proxy_track_cost_callback import (
    _general_setting_enabled,  # pyright: ignore[reportPrivateUsage]  # exercise the same settings predicate as gateway startup
)
from litellm.proxy.management_endpoints import model_management_endpoints
from litellm.proxy.response_api_endpoints.endpoints import responses_api, responses_input_tokens
from litellm.proxy.route_llm_request import ProxyModelNotFoundError
from litellm.proxy.utils import InternalUsageCache, ProxyLogging, ProxyUpdateSpend
from litellm.responses.streaming_iterator import ResponsesAPIStreamingIterator
from litellm.responses.utils import ResponsesAPIRequestUtils
from litellm.router_api import ChangeSet, ResponsesDeploymentScope, RoutingContext
from litellm.router_python_core import PythonCore
from litellm.types.guardrails import GuardrailEventHooks
from litellm.types.llms.openai import ResponseAPIUsage, ResponseCompletedEvent, ResponsesAPIResponse
from litellm.types.repositories.daily_activity import KeyMetadataRow, SpendLogsWindow
from litellm.types.responses.main import DecodedResponseId
from litellm.types.router import Deployment as RouterDeployment
from litellm.types.router import DeploymentTypedDict, LiteLLM_Params
from litellm.types.utils import CallTypes, CallTypesLiteral, LLMResponseTypes, ModelInfo, Usage
from litellm.utils import acredential_updates

_NOW: Final = datetime(2026, 11, 25, tzinfo=UTC)
_MODEL: Final = "synthetic-model"
_STREAM_EOF_MESSAGE: Final = (
    "litellm.APIConnectionError: openai closed the responses stream before any terminal event "
    "(response.completed, response.incomplete or response.failed)"
)
_PRICE: Final = ModelInfo(
    key=_MODEL,
    max_tokens=16,
    max_input_tokens=8,
    max_output_tokens=8,
    input_cost_per_token=1,
    output_cost_per_token=1,
    litellm_provider="openai",
    mode="responses",
    supported_openai_params=None,
)
_RESPONSE_PRICE: Final[ModelInfo] = {
    **_PRICE,
    "input_cost_per_token": 0.001,
    "output_cost_per_token": 0.002,
    "input_cost_per_token_priority": 0.004,
    "output_cost_per_token_priority": 0.006,
    "cache_read_input_token_cost_priority": 0.0004,
    "cache_creation_input_token_cost_priority": 0.005,
    "output_cost_per_reasoning_token_priority": 0.007,
}


class BudgetReadPayload(TypedDict):
    token: ReadOnly[str]
    window_start: ReadOnly[str]
    reserved_tags: ReadOnly[JsonValue]


_REQUESTS: Final = TypeAdapter(tuple[BudgetReadPayload, ...])
_OBJECT: Final = TypeAdapter(JsonObject)
_ASGI_MESSAGE: Final = TypeAdapter(Mapping[str, object])
_ASGI_HEADERS: Final = TypeAdapter(tuple[tuple[bytes, bytes], ...])
_FEES: Final = TypeAdapter(tuple[Fee, ...])
_ROWS: Final = TypeAdapter(tuple[dict[str, str | int | float], ...])
_JSON_ROWS: Final = TypeAdapter(tuple[JsonObject, ...])
_SETTLEMENT_KEYS: Final = """
CREATE TEMP TABLE IF NOT EXISTS "LiteLLM_VerificationToken" (
 token text PRIMARY KEY, spend double precision NOT NULL DEFAULT 0.0, expires timestamp, blocked boolean, allowed_routes text[],
 organization_id text, user_id text, team_id text, metadata jsonb, rpm_limit bigint, tpm_limit bigint,
 max_parallel_requests integer, key_alias text,
 models text[], project_id text, max_budget double precision, budget_duration text, budget_id text, auto_rotate boolean,
 created_at timestamp DEFAULT (clock_timestamp() AT TIME ZONE 'UTC')
);
"""
_SETTLEMENT_TABLES: Final = (
    DAILY_TABLES
    + _SETTLEMENT_KEYS
    + """
CREATE TEMP TABLE "Daswork_SettlementReceipt" (call_id text PRIMARY KEY);
CREATE TEMP TABLE "LiteLLM_SpendLogs" (
 request_id text PRIMARY KEY, litellm_call_id text, call_type text, api_key text, "startTime" timestamp,
 "endTime" timestamp, spend double precision, prompt_tokens integer, completion_tokens integer,
 total_tokens integer, organization_id text, "user" text, team_id text, request_tags jsonb, model text,
 model_id text, model_group text, custom_llm_provider text, request_duration_ms integer, status text, metadata jsonb,
 cache_hit text, cache_key text, end_user text, session_id text
);
CREATE TEMP TABLE "LiteLLM_BudgetWindowSpend" (
 entity_type text, entity_id text, window_duration text, window_start timestamp, spend double precision,
 updated_at timestamp, PRIMARY KEY(entity_type, entity_id, window_duration)
);
"""
)
_SETTLEMENT_BINDINGS: Final = (
    _SETTLEMENT_KEYS
    + """
CREATE UNIQUE INDEX daswork_session_alias ON "LiteLLM_VerificationToken"(key_alias)
 WHERE key_alias LIKE 'dw-session-%';
CREATE TEMP TABLE "LiteLLM_OrganizationTable" (
    organization_id text, budget_id text, models text[] DEFAULT '{}', organization_alias text
);
CREATE TEMP TABLE "LiteLLM_UserTable" (
 user_id text, organization_id text, max_budget double precision, rpm_limit bigint, tpm_limit bigint, models text[] DEFAULT '{}'
);
CREATE TEMP TABLE "LiteLLM_TeamTable" (
 team_id text, organization_id text, blocked boolean, models text[], rpm_limit bigint, tpm_limit bigint,
 updated_at timestamp(3) NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'UTC')
);
CREATE TEMP TABLE "LiteLLM_TeamMembership" (team_id text, user_id text, daswork_allowed_models text[]);
CREATE TEMP TABLE "LiteLLM_TagTable" (tag_name text, budget_id text, daswork_organization_id text);
CREATE TEMP TABLE "LiteLLM_BudgetTable" (budget_id text, max_budget double precision);
INSERT INTO "LiteLLM_BudgetTable" VALUES ('organization-budget',3), ('parent-budget',3), ('leaf-budget',3);
INSERT INTO "LiteLLM_OrganizationTable" VALUES ('org','organization-budget');
INSERT INTO "LiteLLM_UserTable" (user_id,organization_id,max_budget) VALUES ('first','org',3);
INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id,blocked,models) VALUES ('team','org',false,ARRAY['synthetic-model']);
INSERT INTO "LiteLLM_TeamMembership" VALUES ('team','first',ARRAY[]::text[]);
INSERT INTO "LiteLLM_TagTable" VALUES ('parent','parent-budget','org'), ('leaf-first','leaf-budget','org');
INSERT INTO "LiteLLM_VerificationToken" (token,expires,blocked,allowed_routes,organization_id,user_id,team_id,metadata) VALUES (
 'key-first','2026-11-26',false,ARRAY['/v1/responses'],'org','first','team',
 '{"dw_contract":"LITELLM_SESSION_V1","dw_session_ref":"test","dw_organization_version":1,
   "dw_policy_epoch":1,"tags":["parent","leaf-first"]}'
);
"""
)


class Gate:
    def __init__(self) -> None:
        self.entered: Final = anyio.Event()
        self.resume: Final = anyio.Event()

    async def wait(self) -> None:
        self.entered.set()
        await self.resume.wait()


class SettlementDatabase(Database):
    def __init__(self, connection: AsyncConnection[DictRow]) -> None:
        self.connection = connection
        self.writes = 0

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator["SettlementDatabase", None]:
        async with self.connection.transaction():
            yield self

    async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
        if len(parameters) == 1:
            self.writes += 1
        return _JSON_ROWS.validate_python(await self.query(statement, *parameters))

    async def create_verification_token(self, data: LiteLLM_VerificationTokenCreateInput) -> None:
        # These fixtures observe locks on the known psycopg connection and use a reduced table schema.
        fields: Final = dict[str, object](data)
        statement: Final = sql.SQL('INSERT INTO "LiteLLM_VerificationToken" ({}) VALUES ({})').format(
            sql.SQL(", ").join(map(sql.Identifier, fields)), sql.SQL(", ").join(sql.Placeholder() for _ in fields)
        )
        try:
            await self.connection.execute(statement, self._token_parameters(fields))  # pyright: ignore[reportArgumentType]  # typed fixture values use psycopg's registered adapters
        except UniqueViolation as error:
            if error.diag.constraint_name == "daswork_session_alias":
                raise KeyAliasConflict() from error
            raise

    async def update_verification_token(self, token: str, data: Mapping[str, object]) -> JsonObject:
        fields: Final = dict[str, object](data)
        statement: Final = sql.SQL(
            'UPDATE "LiteLLM_VerificationToken" SET {} WHERE token=%s'
            " RETURNING token AS key,rpm_limit,tpm_limit,max_parallel_requests"
        ).format(sql.SQL(", ").join(sql.SQL("{}=%s").format(sql.Identifier(name)) for name in fields))
        cursor: Final = await self.connection.execute(statement, (*self._token_parameters(fields), token))  # pyright: ignore[reportArgumentType]  # typed fixture values use psycopg's registered adapters
        stored: Final = await cursor.fetchone()
        if stored is None:
            raise KeyUpdateNotFound()
        return _OBJECT.validate_python(stored)

    @staticmethod
    def _token_parameters(fields: Mapping[str, object]) -> tuple[object, ...]:
        return tuple(
            Jsonb(value.data) if isinstance(value, Json) else value  # pyright: ignore[reportUnknownMemberType]  # Prisma's recursive JSON type includes an untyped branch
            for value in fields.values()
        )

    async def query(self, statement: str, *parameters: object) -> Sequence[DictRow]:
        query: Final = sub(r"\$(\d+)", r"%(parameter_\1)s", statement.replace("%", "%%"))
        bindings: Final = {f"parameter_{index}": value for index, value in enumerate(parameters, start=1)}
        cursor: Final = await self.connection.execute(query, bindings)  # pyright: ignore[reportArgumentType]  # synthetic fee JSON and pending ID arrays
        return await cursor.fetchall()


class BudgetDatabase(Database):
    def __init__(self, maximum: str | None, gate: Gate | None) -> None:
        self.maximum = maximum
        self.gate = gate
        self.balance = Decimal(0)
        self.reads = 0
        self.blocked = False

    def snapshot(self, token: str, window: str) -> JsonObject:
        spend: Final = str(self.balance)
        return {
            "token": token,
            "key_alias": f"dw-session-{token}",
            "window_start": window,
            "expires": (_NOW + timedelta(days=1)).isoformat(),
            "blocked": self.blocked,
            "allowed_routes": ["/v1/responses"],
            "organization_id": "org",
            "user_id": token,
            "team_id": f"team-{token}",
            "metadata": {
                "dw_contract": "LITELLM_SESSION_V1",
                "dw_session_ref": token,
                "dw_organization_version": 1,
                "dw_policy_epoch": 1,
                "tags": ["parent", f"leaf-{token}"],
            },
            "team_blocked": False,
            "models": [_MODEL],
            "daswork_allowed_models": [_MODEL],
            "limits": [
                {"kind": "organization", "identity": "org", "maximum": None, "spend": "0"},
                {"kind": "user", "identity": token, "maximum": None, "spend": "0"},
                {"kind": "tag", "identity": "parent", "maximum": self.maximum, "spend": spend},
                {"kind": "tag", "identity": f"leaf-{token}", "maximum": None, "spend": "0"},
            ],
            "settled": [],
        }

    async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
        payload: Final = parameters[0]
        assert isinstance(payload, str)
        if len(parameters) == 2:
            self.reads += 1
            requests: Final = _REQUESTS.validate_json(payload)
            snapshots: Final = tuple(
                {**self.snapshot(item["token"], item["window_start"]), "reserved_tags": item["reserved_tags"]}
                for item in requests
            )
            if self.gate is not None and any(item["token"] == "sibling" for item in requests):
                await self.gate.wait()
            return snapshots
        self.balance += sum((fee.amount for fee in _FEES.validate_json(payload, extra="ignore")), Decimal(0))
        return ()


class CoordinatedLedger(Ledger):
    gate: Gate | None = None
    redis_ok: bool = True

    async def check_coordination(self) -> bool:
        if self.gate is not None:
            await self.gate.wait()
        return self.redis_ok


class RecordingDatabase(BudgetDatabase):
    def __init__(self, maximum: str | None = "1") -> None:
        super().__init__(maximum, None)
        self.fees: Final = list[Fee]()

    async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
        if len(parameters) == 1:
            payload: Final = parameters[0]
            assert isinstance(payload, str)
            self.fees.extend(_FEES.validate_json(payload, extra="ignore"))
        return await super().rows(statement, parameters)


@pytest.mark.parametrize(
    ("team", "member", "allowed"),
    (
        ([], [_MODEL], True),
        ([_MODEL], [], True),
        ([], [], False),
        ([], None, False),
        ([], ["other-model"], False),
        (["other-model"], [_MODEL], False),
        ([_MODEL], ["other-model"], False),
    ),
)
def test_empty_model_scope_inherits_only_explicit_team_or_member_grant(
    team: JsonValue, member: JsonValue, allowed: bool
) -> None:
    snapshot: Final = BudgetDatabase("1", None).snapshot("synthetic", month_start(_NOW).isoformat())
    binding: Final = Binding.model_validate({**snapshot, "models": team, "daswork_allowed_models": member})
    assert binding.allows_model(_MODEL) is allowed


class SyntheticResponse(BaseModel):
    model_config = ConfigDict(frozen=True)
    id: str | None = None
    status: str
    usage: JsonObject | None = None
    service_tier: str | None = None


class SyntheticEvent(BaseModel):
    model_config = ConfigDict(frozen=True)
    type: str
    response: JsonObject


def failed_provider_stream(code: str) -> ResponsesAPIStreamingIterator:
    model: Final = "gpt-4o"
    response: Final[dict[str, JsonValue]] = {  # mutable-ok: nested JsonValue uses a dict
        "id": "resp_synthetic",
        "model": model,
        "created_at": 10,
        "output": [],
    }
    frames: Final[tuple[JsonObject, ...]] = (
        {"type": "response.created", "response": response},
        {
            "type": "response.failed",
            "response": {
                **response,
                "status": "failed",
                "error": {"code": code, "message": "private-provider-credential"},
                "usage": {"input_tokens": 3, "output_tokens": 2, "total_tokens": 5},
            },
        },
    )
    adapter: Final = TypeAdapter(JsonObject)
    body: Final = b"".join(b"data: " + adapter.dump_json(frame) + b"\n\n" for frame in frames)
    return ResponsesAPIStreamingIterator(
        response=httpx.Response(200, content=body),
        model=model,
        responses_api_provider_config=OpenAIResponsesAPIConfig(),
        logging_obj=Logging(model, "hello", True, "aresponses", _NOW, "synthetic-call", "synthetic-function"),
        custom_llm_provider="openai",
        request_data={"input": "hello"},
    )


class PausedProviderStream(httpx.AsyncByteStream):
    def __init__(
        self, frames: tuple[JsonObject, ...], *, terminal_allowed: anyio.Event | None = None, coalesced: bool = False
    ) -> None:
        self.frames = frames
        self.terminal_allowed = terminal_allowed
        self.coalesced = coalesced
        self.closed: Final = anyio.Event()
        self.read_past_frames: Final = anyio.Event()

    async def __aiter__(self) -> AsyncGenerator[bytes, None]:
        if self.coalesced:
            yield b"".join(b"data: " + _OBJECT.dump_json(frame) + b"\n\n" for frame in self.frames)
        else:
            for frame in self.frames:
                if self.terminal_allowed is not None and frame["type"] == "response.completed":
                    await self.terminal_allowed.wait()
                yield b"data: " + _OBJECT.dump_json(frame) + b"\n\n"
        self.read_past_frames.set()
        await anyio.sleep_forever()

    async def aclose(self) -> None:
        self.closed.set()


def synthetic_app(*, clock: Callable[[], datetime] = utc_now) -> FastAPI:
    return create_app(
        Settings.model_validate(
            {
                "config": {"general_settings": {"coordination_redis": {"host": "localhost"}}},
                "database_url": "postgresql://localhost/synthetic",
                "master_key": "synthetic-master",
                "admission_endpoint": "https://localhost/admission",
                "admission_ca": "/synthetic-ca.pem",
            }
        ),
        clock=clock,
    )


@pytest.mark.asyncio
async def test_spend_logs_rejects_missing_and_ambiguous_authorization() -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=synthetic_app()), base_url="http://test") as client:
        missing: Final = await client.get("/spend/logs/v2")
        assert missing.status_code == 401
        assert _OBJECT.validate_json(missing.content) == {
            "error": {
                "message": "Authentication Error, No api key passed in.",
                "type": "auth_error",
                "code": "401",
                "param": None,
            }
        }
        wrong_scheme: Final = await client.get("/spend/logs/v2", headers={"authorization": "Basic invalid"})
        assert wrong_scheme.status_code == 401
        assert _OBJECT.validate_json(wrong_scheme.content) == {
            "error": {
                "message": "LiteLLM Virtual Key expected. Received=****, expected to start with 'sk-'.",
                "type": "auth_error",
                "code": "401",
                "param": None,
            }
        }
        for headers in (
            (("x-api-key", "synthetic-master"),),
            (("authorization", "Bearer synthetic-session"), ("x-api-key", "synthetic-master")),
            (("authorization", "Bearer synthetic-master"), ("authorization", "Bearer synthetic-session")),
        ):
            assert (denied := await client.get("/spend/logs/v2", headers=headers)).status_code == 401
            assert _OBJECT.validate_json(denied.content) == {
                "error": {"message": "invalid_authorization", "type": "invalid_authorization"}
            }


@pytest.mark.asyncio
async def test_spend_logs_uses_only_canonical_master_for_native_forwarding(monkeypatch: pytest.MonkeyPatch) -> None:
    from litellm.proxy import proxy_server

    native: Final = FastAPI()

    @native.get("/spend/logs/v2")
    async def spend(request: Request) -> Mapping[str, str]:  # pyright: ignore[reportUnusedFunction]  # FastAPI handler
        assert request.headers.getlist("authorization") == ["Bearer synthetic-master"]
        assert "x-api-key" not in request.headers
        return {"result": "native"}

    monkeypatch.setattr(proxy_server, "app", native)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=synthetic_app()), base_url="http://test") as client:
        headers: Final = (("authorization", "Bearer synthetic-master"), ("x-api-key", "synthetic-session"))
        accepted: Final = await client.get("/spend/logs/v2", headers=headers)
        assert accepted.status_code == 200
        assert _OBJECT.validate_json(accepted.content) == {"result": "native"}
        assert (await client.get("/model/info", headers=headers)).status_code == 401
        conflicting: Final = (
            (*headers, ("x-api-key", "other")),
            (*headers, ("api-key", "other")),
            (*headers, ("authorization", "Bearer other")),
        )
        for extra in conflicting:
            assert (await client.get("/spend/logs/v2", headers=extra)).status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "route",
    (
        "/tag/daily/activity?start_date=2026-11-13&end_date=2026-11-15",
        "/organization/daily/activity/aggregated?organization_ids=org&start_date=2026-11-13&end_date=2026-11-15",
    ),
)
async def test_daily_activity_requires_canonical_master_authorization(route: str) -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=synthetic_app()), base_url="http://test") as client:
        missing: Final = await client.get(route)
        assert missing.status_code == 401
        assert _OBJECT.validate_json(missing.content) == {
            "error": {
                "message": "Authentication Error, No api key passed in.",
                "type": "auth_error",
                "code": "401",
                "param": None,
            }
        }
        for headers in (
            (("authorization", "Basic invalid"),),
            (("x-api-key", "synthetic-master"),),
            (("authorization", "Bearer synthetic-master"), ("x-api-key", "synthetic-session")),
            (("authorization", "Bearer synthetic-master"), ("authorization", "Bearer synthetic-session")),
        ):
            assert (denied := await client.get(route, headers=headers)).status_code == 401
            assert _OBJECT.validate_json(denied.content) == {
                "error": {"message": "invalid_authorization", "type": "invalid_authorization"}
            }
        session: Final = await client.get(route, headers={"authorization": "Bearer synthetic-session"})
        assert session.status_code == 403
        assert _OBJECT.validate_json(session.content) == {
            "error": {"message": "master_key_required", "type": "master_key_required"}
        }


def approve_session(request: httpx.Request) -> httpx.Response:
    data: Final = TypeAdapter(Mapping[str, str]).validate_json(request.content)
    return httpx.Response(
        200,
        json={
            "code": 200,
            "msg": "success",
            "data": {
                "contract": "LITELLM_SESSION_ADMISSION_V1",
                "requestId": data["requestId"],
                "checkedAt": _NOW.isoformat().replace("+00:00", "Z"),
            },
        },
    )


class InvalidBindingDatabase(BudgetDatabase):
    def snapshot(self, token: str, window: str) -> JsonObject:
        row: Final = super().snapshot(token, window)
        return {**row, "metadata": {}} if token == "invalid" else row


class UnavailableWriter(BudgetDatabase):
    def __init__(self, gate: Gate) -> None:
        super().__init__("2", None)
        self.write_gate = gate
        self.writes: Final = list[tuple[str, ...]]()

    async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
        if len(parameters) == 2:
            return await super().rows(statement, parameters)
        payload: Final = parameters[0]
        assert isinstance(payload, str)
        self.writes.append(tuple(fee.call_id for fee in _FEES.validate_json(payload, extra="ignore")))
        await self.write_gate.wait()
        raise PrismaError("synthetic settlement failure")


class SelectiveJournal(CoordinatedLedger):
    saved: Final = list[Fee]()

    async def save_pending(self, fees: tuple[Fee, ...]) -> bool:
        self.saved.extend(fees)
        return tuple(fee.call_id for fee in fees) == ("durable",)


class FixedDeployment(Deployment):
    def estimate(self, request: str, completion: int | None, instant: datetime) -> Decimal:
        return Decimal(1)


def fixed_deployment(
    organization_id: str, team_id: str, model: str, origin: DecodedResponseId | None = None, *, ordered: bool = False
) -> DeploymentPlan:
    deployment: Final = FixedDeployment(Router(model_list=[]), "deployment", model, "synthetic", "openai", _PRICE)
    return DeploymentPlan(deployment, (deployment,), deployment.router.registry().version)


def response_deployment(
    organization_id: str, team_id: str, model: str, origin: DecodedResponseId | None = None, *, ordered: bool = False
) -> DeploymentPlan:
    deployment: Final = FixedDeployment(
        Router(model_list=[]), "deployment", model, "synthetic", "openai", _RESPONSE_PRICE
    )
    return DeploymentPlan(deployment, (deployment,), deployment.router.registry().version)


def measured(prompt: int, completion: int) -> ResponseUsage:
    return ResponseUsage(Usage(prompt_tokens=prompt, completion_tokens=completion, total_tokens=prompt + completion))


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("scenario", "http_status", "failure_code", "amount"),
    (
        ("rate_limit", 429, "429", 0),
        ("bad_request", 400, "400", 0),
        ("credentials", 401, "401", 0),
        ("connection", 502, "502", 0),
        ("connection_type_error", 502, "502", 0),
        ("local_numeric_input", 500, "500", 0),
        ("failed_response", 200, None, 0),
        ("failed_with_usage", 200, None, 5),
        ("before_first_frame", 429, "429", 0),
        ("after_first_frame", 200, "429", 0),
        ("native_failed_frame", 200, "429", 5),
        ("native_server_failed_frame", 200, "server_error", 5),
    ),
)
async def test_responses_failure_status_and_accounting(
    monkeypatch: pytest.MonkeyPatch, scenario: str, http_status: int, failure_code: str | None, amount: int
) -> None:
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    provider_message: Final = "private-provider-credential"
    exceptions: Final = {
        "rate_limit": RateLimitError(provider_message, "openai", _MODEL),
        "bad_request": BadRequestError(provider_message, "openai", _MODEL),
        "credentials": AuthenticationError(provider_message, "openai", _MODEL),
        "connection": APIConnectionError(provider_message, "openai", _MODEL),
    }

    async def stream() -> AsyncGenerator[SyntheticEvent, None]:
        if scenario == "after_first_frame":
            yield SyntheticEvent(
                type="response.created", response={"id": "resp_synthetic", "model": _MODEL, "created_at": 10}
            )
        raise exceptions["rate_limit"]

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            **options: object,  # kwargs-ok: match the router endpoint accepting provider parameters
        ) -> SyntheticResponse | AsyncGenerator[SyntheticEvent, None] | ResponsesAPIStreamingIterator:
            if scenario in {"connection_type_error", "local_numeric_input"}:
                raise APIConnectionError("invalid request input", "openai", _MODEL) from TypeError("invalid input")
            if scenario in exceptions:
                raise exceptions[scenario]
            if scenario in {"before_first_frame", "after_first_frame"}:
                return stream()
            if scenario == "native_failed_frame":
                return failed_provider_stream("rate_limit_exceeded")
            if scenario == "native_server_failed_frame":
                return failed_provider_stream("server_error")
            usage: Final = {"input_tokens": 3, "output_tokens": 2} if scenario == "failed_with_usage" else None
            return SyntheticResponse(status="failed", usage=usage)

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    database: Final = RecordingDatabase()
    app: Final = synthetic_app()
    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
        response: Final = await client.post(
            "/v1/responses",
            json={
                "model": _MODEL,
                "input": 12 if scenario == "local_numeric_input" else "hello",
                "stream": scenario.endswith("_frame"),
            },
            headers={"authorization": "Bearer synthetic-key"},
        )
        assert response.status_code == http_status
        assert provider_message not in response.text
        if scenario == "local_numeric_input":
            assert "invalid request input" in response.text
        if scenario in {"after_first_frame", "native_failed_frame", "native_server_failed_frame"}:
            payloads: Final = TypeAdapter(JsonObject)
            created, failed = (
                payloads.validate_json(line.removeprefix("data: "))
                for line in response.text.splitlines()
                if line.startswith("data: ") and line != "data: [DONE]"
            )
            initial: Final = created["response"]
            terminal: Final = failed["response"]
            assert isinstance(initial, dict) and isinstance(terminal, dict)
            assert initial["id"] == terminal["id"]
            assert "event: response.failed" in response.text
            assert (
                "server_error" if scenario == "native_server_failed_frame" else "rate_limit_exceeded"
            ) in response.text
        (fee,) = database.fees
        assert fee.call_id == response.headers["x-litellm-call-id"]
        assert fee.status == ("success" if failure_code is None else "failure")
        assert fee.error_code == failure_code
        assert fee.error_class == ("APIConnectionError" if scenario == "local_numeric_input" else None)
        if scenario in {"native_failed_frame", "native_server_failed_frame"}:
            assert fee.cache_key == "Cache OFF" and not fee.cache_hit
        assert fee.amount == amount
        assert fee.prompt + fee.completion == amount
        assert fee.organization_id == "org"
        assert fee.tags == ("parent", f"leaf-{fee.user_id}")
        assert database.balance == amount
        assert not ledger.reserved


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
@pytest.mark.parametrize(
    ("status", "category", "stream"),
    (
        *(
            (status, category, stream)
            for (status, category), stream in product(
                (
                    (400, "invalid_request_error"),
                    (401, "authentication_error"),
                    (403, "permission_error"),
                    (404, "invalid_request_error"),
                    (408, "invalid_request_error"),
                    (429, "throttling_error"),
                    (499, "invalid_request_error"),
                    (500, "internal_server_error"),
                    (503, "internal_server_error"),
                ),
                (False, True),
            )
        ),
        (200, None, True),
    ),
)
async def test_responses_provider_http_failures_and_empty_stream(
    monkeypatch: pytest.MonkeyPatch, path: str, stream: bool, status: int, category: str | None
) -> None:
    monkeypatch.setattr(litellm, "disable_add_user_agent_to_request_tags", False)
    user_agent: Final = "synthetic-diagnostics/1.0"
    provider_secret: Final = "synthetic-upstream-secret"
    provider_url: Final = "https://synthetic-provider.test/v1"
    provider_message: Final = f"synthetic-response-detail {provider_secret} {provider_url}"
    upstream_calls: Final = list[httpx.Request]()
    router_cooldown: Final = 11

    def upstream(request: httpx.Request) -> httpx.Response:
        upstream_calls.append(request)
        if status == 200:
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=b"")
        return httpx.Response(
            status,
            headers={
                "retry-after": "41",
                "x-request-id": "upstream-fixture-request",
                "x-ratelimit-remaining-requests": "17",
                "set-cookie": f"upstream={provider_secret}",
                "authorization": f"Bearer {provider_secret}",
            },
            json={"error": {"message": provider_message}},
        )

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {
            "model": "openai/gpt-4o",
            "api_base": provider_url,
            "api_key": provider_secret,
            "cooldown_time": router_cooldown,
            "timeout": 8,
        },
        "model_info": {"id": _MODEL},
    }
    router: Final = Router(model_list=[deployment], num_retries=0, cooldown_time=router_cooldown)
    monkeypatch.setattr("litellm.proxy.proxy_server.llm_router", router)

    class SeededDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {
                **super().snapshot(token, window),
                "key_spend": 7.25,
                "allowed_routes": ["/responses", "/v1/responses"],
            }

    database: Final = SeededDatabase()
    database.maximum = "100"
    app: Final = synthetic_app()
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")

        async def send() -> httpx.Response:
            return await client.post(
                path,
                json={"model": _MODEL, "input": "synthetic-private-input", "stream": stream, "max_output_tokens": 8},
                headers={"authorization": "Bearer synthetic-key", "user-agent": user_agent},
            )

        response: Final = await send()
        assert response.status_code == status, response.text
        assert all(
            private not in response.text for private in (provider_secret, provider_url, "synthetic-private-input")
        )
        assert "retry-after" not in response.headers
        if status == 200:
            assert response.headers["content-type"].startswith("text/event-stream")
            event, data_line, separator, done, end = response.text.splitlines()
            assert (event, separator, done, end) == ("event: response.failed", "", "data: [DONE]", "")
            payload: Final = _OBJECT.validate_json(data_line.removeprefix("data: "))
            terminal: Final = payload["response"]
            assert payload["type"] == "response.failed"
            assert isinstance(terminal, dict) and terminal["status"] == "failed"
            assert terminal["error"] == {"message": _STREAM_EOF_MESSAGE, "code": "server_error"}
        else:
            assert response.headers["content-type"].startswith("application/json")
            assert response.headers["x-litellm-response-cost"] == "0"
            assert response.headers["x-litellm-model-id"] == _MODEL
            assert response.headers["x-litellm-timeout"] == "8.0"
            assert response.headers["x-litellm-key-spend"] == "7.25"
            assert response.headers["x-ratelimit-remaining-requests"] == "17"
            assert response.headers["request-id"] == "upstream-fixture-request"
            assert response.headers["llm_provider-retry-after"] == "41"
            assert all(
                name not in response.headers
                for name in ("set-cookie", "llm_provider-set-cookie", "authorization", "llm_provider-authorization")
            )
            error: Final = _OBJECT.validate_json(response.content)["error"]
            assert isinstance(error, dict)
            assert {name: value for name, value in error.items() if name != "message"} == {
                "type": category,
                "code": str(status),
                "param": None,
            }
            assert isinstance(error["message"], str) and "synthetic-response-detail" in error["message"]
        (fee,) = database.fees
        assert fee.call_id == response.headers["x-litellm-call-id"]
        assert fee.status == "failure" and fee.amount == 0
        assert fee.end_user == "" and fee.session_id is not None
        assert UUID(fee.session_id).version == 4 and fee.session_id != fee.call_id
        if status == 400:
            assert fee.error_message is not None and "synthetic-response-detail" in fee.error_message
            assert provider_secret not in fee.error_message and provider_url not in fee.error_message
        else:
            assert fee.error_message is None
        if status == 200:
            assert (fee.error_class, fee.error_code) == ("APIConnectionError", "500")
        assert fee.diagnostic_tags == ("User-Agent: synthetic-diagnostics", f"User-Agent: {user_agent}")
        assert fee.tags == ("parent", f"leaf-{fee.user_id}")
        if status == 401:
            cooled: Final = await send()
            assert cooled.status_code == 429
            assert cooled.headers["retry-after"] == str(router_cooldown)
            cooled_error: Final = _OBJECT.validate_json(cooled.content)["error"]
            assert isinstance(cooled_error, dict)
            assert {name: value for name, value in cooled_error.items() if name != "message"} == {
                "type": "all_deployments_in_cooldown",
                "code": "429",
                "param": None,
            }
            assert isinstance(cooled_error["message"], str) and "cooldown" in cooled_error["message"].lower()
            _, cooldown_fee = database.fees
            assert cooldown_fee.call_id == cooled.headers["x-litellm-call-id"]
            assert cooldown_fee.status == "failure" and cooldown_fee.amount == 0
            assert cooldown_fee.diagnostic_tags == ()
        (call,) = upstream_calls
        assert call.url == httpx.URL(f"{provider_url}/responses")
        assert not ledger.reserved


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
@pytest.mark.parametrize(
    ("stream", "fields"),
    (
        (False, {"stream_options": {"include_obfuscation": False}}),
        (False, {"stream_options": None}),
        (False, {"top_logprobs": 2, "include": ["message.output_text.logprobs"]}),
        (False, {"context_management": [{"type": "compaction", "compact_threshold": 4096}]}),
        (True, {"stream_options": {"include_obfuscation": False}}),
        (False, {"ttl": 6}),
        (False, {"ttl": None}),
        (True, {"ttl": "6"}),
    ),
)
async def test_session_responses_forward_public_options(
    monkeypatch: pytest.MonkeyPatch, path: str, stream: bool, fields: JsonObject
) -> None:
    class KeyDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {**super().snapshot(token, window), "allowed_routes": ["/responses", "/v1/responses"]}

    provider_url: Final = "https://synthetic-provider.test/v1"
    provider_body: Final[dict[str, JsonValue]] = {  # mutable-ok: the stream response is a nested JsonValue
        "id": "resp_synthetic_options",
        "object": "response",
        "model": "gpt-4o",
        "created_at": 10,
        "output": [],
        "status": "completed",
        "usage": {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23},
    }
    upstream_calls: Final = list[httpx.Request]()

    def upstream(request: httpx.Request) -> httpx.Response:
        upstream_calls.append(request)
        if stream:
            frame: Final = _OBJECT.dump_json({"type": "response.completed", "response": provider_body})
            return httpx.Response(
                200, headers={"content-type": "text/event-stream"}, content=b"data: " + frame + b"\n\ndata: [DONE]\n\n"
            )
        return httpx.Response(200, json=provider_body)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": "openai/gpt-4o", "api_base": provider_url, "api_key": "synthetic-provider-key"},
        "model_info": {"id": _MODEL, "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0))
    database: Final = KeyDatabase()
    app: Final = synthetic_app()
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        response: Final = await client.post(
            path,
            headers={"authorization": "Bearer synthetic-key"},
            json={"model": _MODEL, "input": "fixture", "stream": stream, "max_output_tokens": 16, **fields},
        )
        assert response.status_code == 200, response.text
        if stream:
            assert response.headers["content-type"].startswith("text/event-stream")
            assert '"type":"response.completed"' in response.text
            assert response.text.endswith("data: [DONE]\n\n")
        else:
            assert _OBJECT.validate_json(response.content)["status"] == "completed"
        (upstream_call,) = upstream_calls
        assert upstream_call.url == httpx.URL(f"{provider_url}/responses")
        sent: Final = _OBJECT.validate_json(upstream_call.content)
        assert sent["input"] == "fixture" and sent["max_output_tokens"] == 16
        assert "ttl" not in sent
        assert {name: sent[name] for name in fields if name in sent} == {
            name: value for name, value in fields.items() if value is not None and name != "ttl"
        }
        (fee,) = database.fees
        assert (fee.status, fee.prompt, fee.completion, fee.amount) == ("success", 20, 3, Decimal("0.026"))
        assert not ledger.reserved


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
@pytest.mark.parametrize("stream", (False, True))
@pytest.mark.parametrize("scenario", ("direct", "retry", "fallback"))
async def test_native_routing_response_headers(
    monkeypatch: pytest.MonkeyPatch, path: str, stream: bool, scenario: str
) -> None:
    class RoutingDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {
                **super().snapshot(token, window),
                "allowed_routes": ["/responses", "/v1/responses"],
                "models": [_MODEL, "backup-group"],
                "daswork_allowed_models": [],
            }

    primary: Final = "routing-primary"
    backup: Final = "routing-backup"
    sent: Final = list[str]()
    body: Final[dict[str, JsonValue]] = {  # mutable-ok: the SSE frame nests the JSON response
        "id": "resp_routing_headers",
        "object": "response",
        "model": "gpt-4o",
        "created_at": 10,
        "output": [],
        "status": "completed",
        "usage": {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23},
    }

    def upstream(request: httpx.Request) -> httpx.Response:
        host: Final = request.url.host
        sent.append(host)
        if host == primary and (scenario == "fallback" or scenario == "retry" and len(sent) == 1):
            return httpx.Response(503, headers={"retry-after": "0"}, json={"error": {"message": "synthetic failure"}})
        headers: Final = {
            "x-litellm-attempted-retries": "999",
            "x-litellm-model-group": "spoofed-provider-group",
            "x-litellm-response-duration-ms": "spoofed-provider-duration",
            "x-litellm-callback-duration-ms": "spoofed-provider-duration",
            "set-cookie": "synthetic-provider-session=private",
            "authorization": "Bearer synthetic-provider-session",
            "server": f"fixture-{host}",
            "date": "Mon, 01 Jan 2024 00:00:00 GMT",
        }
        if stream:
            frame: Final = _OBJECT.dump_json({"type": "response.completed", "response": body})
            return httpx.Response(
                200,
                headers={**headers, "content-type": "text/event-stream"},
                content=b"data: " + frame + b"\n\ndata: [DONE]\n\n",
            )
        return httpx.Response(200, headers=headers, json=body)

    def deployment(host: str, group: str) -> DeploymentTypedDict:
        return {
            "model_name": group,
            "litellm_params": {
                "model": "openai/gpt-4o",
                "api_base": f"https://{host}/v1",
                "api_key": "synthetic-provider-key",
            },
            "model_info": {"id": host, "order": 1, "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
        }

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None, params: Mapping[str, object] | None = None, shared_session: object = None
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    router: Final = Router(
        model_list=[deployment(primary, _MODEL), deployment(backup, "backup-group")],
        fallbacks=[{_MODEL: ["backup-group"]}],
        num_retries=2 if scenario == "retry" else 0,
        retry_after=0,
        disable_cooldowns=True,
    )
    monkeypatch.setattr(proxy_server, "llm_router", router)
    database: Final = RoutingDatabase()
    app: Final = synthetic_app()
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        response: Final = await client.post(
            path,
            headers={"authorization": "Bearer synthetic-routing-key"},
            json={"model": _MODEL, "input": "fixture", "stream": stream, "max_output_tokens": 16},
        )
        assert response.status_code == 200, response.text
        assert sent == [primary] + ([primary] if scenario == "retry" else [backup] if scenario == "fallback" else [])
        assert response.headers.get("x-litellm-attempted-retries") == ("1" if scenario == "retry" else "0")
        assert response.headers.get("x-litellm-attempted-fallbacks") == ("1" if scenario == "fallback" else "0")
        assert response.headers.get("x-litellm-max-retries") == ("2" if scenario == "retry" else None)
        assert response.headers.get("x-litellm-model-group") == ("backup-group" if scenario == "fallback" else _MODEL)
        assert response.headers.get("llm_provider-server") == f"fixture-{backup if scenario == 'fallback' else primary}"
        assert response.headers.get("llm_provider-date") == "Mon, 01 Jan 2024 00:00:00 GMT"
        assert response.headers.get("llm_provider-content-type") == (
            "text/event-stream" if stream else "application/json"
        )
        assert int(response.headers["llm_provider-content-length"]) > 0
        durations: Final = tuple(
            Decimal(response.headers[f"x-litellm-{name}-duration-ms"]) for name in ("response", "overhead", "callback")
        )
        assert all(duration.is_finite() and duration >= 0 for duration in durations)
        assert (
            not {
                "set-cookie",
                "llm_provider-set-cookie",
                "authorization",
                "llm_provider-authorization",
                "x-litellm-model-api-base",
            }
            & response.headers.keys()
        )
        (fee,) = database.fees
        assert (fee.status, fee.prompt, fee.completion, fee.amount) == ("success", 20, 3, Decimal("0.026"))
        assert fee.model_id == (backup if scenario == "fallback" else primary)
        assert not ledger.active and not ledger.reserved and not ledger.undelivered


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("primary_answers", "second_allowed", "stream", "expected", "served_by", "status", "deny_check"),
    (
        ((200,), True, False, ("primary",), "primary", 200, None),
        ((503, 200), True, False, ("primary", "primary"), "primary", 200, None),
        ((503, 503, 200), True, False, ("primary", "primary", "primary"), "primary", 200, None),
        ((503, 503), True, False, ("primary", "primary", "secondary"), "secondary", 200, None),
        ((503, 503), False, False, ("primary", "primary"), "primary", 503, None),
        ((503, 500), True, False, ("primary", "primary", "secondary"), "secondary", 200, None),
        pytest.param(
            (429, 429), True, False, ("primary", "primary", "secondary"), "secondary", 200, None, id="vendor-rate-limit"
        ),
        pytest.param(
            (429, 429), False, False, ("primary", "primary"), "primary", 429, None, id="vendor-rate-limit-no-backup"
        ),
        pytest.param((429, 200), True, False, ("primary",), "primary", 400, 2, id="vendor-rate-limit-session-closed"),
        pytest.param(
            ("cooldown",),
            True,
            False,
            ("primary", "secondary"),
            "secondary",
            200,
            None,
            id="vendor-rate-limit-cooled-tier",
        ),
        pytest.param(
            ("cooldown",),
            False,
            False,
            ("primary",),
            "primary",
            429,
            None,
            id="vendor-rate-limit-cooled-tier-no-backup",
        ),
        pytest.param(
            ("connect", 500),
            True,
            False,
            ("primary", "primary", "secondary"),
            "secondary",
            200,
            None,
            id="connection-refused-followed-by-http-500",
        ),
        pytest.param(
            ("connect",) * 4,
            True,
            False,
            ("primary",) * 4 + ("secondary",),
            "secondary",
            200,
            None,
            id="connection-refused",
        ),
        pytest.param(
            ("connect",) * 4, False, False, ("primary",) * 4, "primary", 500, None, id="connection-refused-no-backup"
        ),
        ((404,), True, True, ("primary", "secondary", "secondary"), "primary", 503, None),
        ((503, 200), True, False, (), "primary", 400, 1),
        ((503, 200), True, False, ("primary",), "primary", 400, 2),
        pytest.param((503, 200), True, False, ("primary",), "primary", 400, "key", id="key-blocked-before-retry"),
        pytest.param((503, 200), True, True, ("primary",), "primary", 400, "key", id="key-blocked-before-stream-retry"),
        ((307, 200), True, False, ("primary", "primary"), "primary", 200, None),
        ((307, 200), True, False, ("primary",), "primary", 400, 2),
    ),
)
async def test_responses_ordered_attempts_and_actual_deployment_spend(
    monkeypatch: pytest.MonkeyPatch,
    primary_answers: tuple[int | Literal["connect", "cooldown"], ...],
    second_allowed: bool,
    stream: bool,
    expected: tuple[str, ...],
    served_by: str,
    status: int,
    deny_check: int | Literal["key"] | None,
) -> None:
    calls: Final = list[str]()
    answers: Final = iter(primary_answers)
    hook_calls: Final = list[Mapping[str, str]]()
    identity: Final = fingerprint("synthetic-ordered-session")

    def java_hook(request: httpx.Request) -> httpx.Response:
        hook_calls.append(TypeAdapter(Mapping[str, str]).validate_json(request.content))
        if len(hook_calls) == deny_check:
            return httpx.Response(403, json={"errorCode": "SESSION_KEY_NOT_ACTIVE", "msg": "private hook detail"})
        return approve_session(request)

    def upstream(request: httpx.Request) -> httpx.Response:
        name: Final = request.url.host.removesuffix(".test")
        calls.append(name)
        assert len(hook_calls) == len(calls)
        body: Final = _OBJECT.validate_json(request.content)
        assert body["model"] == "gpt-4o"
        assert not {"_responses_deployment_scope", "_target_order", "deployment_scope"} & body.keys()
        answer: Final = next(answers) if name == "primary" else 503 if stream else 200
        if answer == 307:
            return httpx.Response(307, headers={"location": "/v1/redirected/responses"})
        if answer == "connect":
            raise httpx.ConnectError("synthetic connection failure", request=request) from ConnectionRefusedError(
                "synthetic connection refused"
            )
        if answer == "cooldown":
            RoutingContext(router).health().cooldowns.add_deployment_to_cooldown(
                model_id="ordered-primary",
                original_exception=RateLimitError("synthetic upstream failure", "openai", _MODEL),
                exception_status=429,
                cooldown_time=60,
            )
        database.blocked = deny_check == "key"
        if answer != 200:
            provider_status: Final = 429 if answer == "cooldown" else answer
            return httpx.Response(
                provider_status,
                headers={"retry-after": "0"} if provider_status == 429 else {},
                json={"error": {"message": "synthetic upstream failure"}},
            )
        return httpx.Response(
            200,
            json={
                "object": "response",
                "id": f"resp_{name}",
                "model": "gpt-4o",
                "created_at": 10,
                "output": [],
                "status": "completed",
                "metadata": {"user_api_key_alias": "provider-claimed-alias"},
                "usage": {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23},
            },
        )

    def deployment(name: str, order: int, rate: float, owner: str) -> DeploymentTypedDict:
        return {
            "model_name": _MODEL,
            "litellm_params": {"model": "openai/gpt-4o", "api_base": f"https://{name}.test/v1", "api_key": "fixture"},
            "model_info": {
                "id": f"ordered-{name}",
                "order": order,
                "organization_id": owner,
                "input_cost_per_token": rate,
                "output_cost_per_token": 2 * rate,
            },
        }

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    router: Final = Router(
        model_list=[
            deployment("secondary", 2, 0.01, "org" if second_allowed else "foreign-organization"),
            deployment("forbidden", 0, 0.01, "foreign-organization"),
            deployment("primary", 1, 0.001, "org"),
        ],
        num_retries=2 if len(primary_answers) == 3 else 1,
        disable_cooldowns=True,
    )
    monkeypatch.setattr(proxy_server, "llm_router", router)
    database: Final = RecordingDatabase()
    database.maximum = "0.10" if not stream else "1"
    app: Final = synthetic_app()
    affinity: Final = ResponseIDSecurity(SecretStr("synthetic-salt"))
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(java_hook)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW, response_ids=affinity)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")

        async def send() -> httpx.Response:
            return await client.post(
                "/v1/responses",
                json={
                    "model": _MODEL,
                    "input": "hello",
                    "stream": stream,
                    "max_output_tokens": 8,
                    "metadata": {"key_alias": "client-claimed-alias"},
                },
                headers={"authorization": "Bearer synthetic-ordered-session"},
            )

        response: Final = await send()
        assert tuple(calls) == expected
        assert response.status_code == status, response.text
        assert "retry-after" not in response.headers
        (fee,) = database.fees
        assert fee.call_id == response.headers["x-litellm-call-id"]
        assert fee.key_alias == f"dw-session-{identity}"
        assert tuple(hook_calls) == (
            {
                "contract": "LITELLM_SESSION_ADMISSION_V1",
                "presentedKeyFingerprint": identity,
                "requestId": fee.call_id,
            },
        ) * (len(expected) + (deny_check is not None))
        if deny_check is not None:
            assert _OBJECT.validate_json(response.content)["error"] == {
                "message": "NATIVE_SESSION_CHECK_UNAVAILABLE",
                "type": "daswork_policy_rejected",
            }
        elif status == 429:
            error: Final = _OBJECT.validate_json(response.content)["error"]
            assert isinstance(error, dict)
            assert (
                error["message"] == "provider_request_failed"
                if primary_answers[0] == "cooldown"
                else "synthetic upstream failure" in str(error["message"])
            )
            assert {name: value for name, value in error.items() if name != "message"} == {
                "type": "throttling_error",
                "code": "429",
                "param": None,
            }
        assert fee.model == _MODEL and fee.model_id == f"ordered-{served_by}"
        if status == 200:
            assert fee.status == "success" and (fee.prompt, fee.completion) == (20, 3)
            assert fee.amount == Decimal("0.26" if served_by == "secondary" else "0.026")
            public_id: Final = _OBJECT.validate_json(response.content)["id"]
            assert isinstance(public_id, str)
            routing_id: Final = affinity.authorize(public_id, identity, f"team-{identity}")
            assert routing_id is not None
            assert ResponsesAPIRequestUtils.decode_responses_api_response_id(routing_id).get("model_id") == fee.model_id
            if served_by == "secondary":
                denied: Final = await send()
                assert denied.status_code == 422
                assert tuple(calls) == expected and len(database.fees) == 2
        else:
            expected_error: Final = (
                "provider_request_failed"
                if primary_answers[0] == "cooldown"
                else "synthetic connection"
                if primary_answers[0] == "connect"
                else "synthetic upstream failure"
            )
            assert deny_check is not None or expected_error in response.text
            assert (fee.status, fee.amount, fee.error_code) == ("failure", Decimal(0), str(status))
            assert (fee.error_class == "InternalServerError") == (status == 500)
        assert not ledger.active and not ledger.reserved


def response_search_item(
    index: int, status: str = "completed"
) -> dict[str, JsonValue]:  # mutable-ok: nested JSON values use a dict
    return {"type": "web_search_call", "id": f"ws_{index}", "status": status}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("change", "stream", "expected"),
    (
        ("none", False, "0.026"),
        ("raw", False, "0.026"),
        ("raw", True, "0.072"),
        ("price", False, "0.072"),
        ("price", True, "0.118"),
        ("router-replaced", False, "0.072"),
        ("deleted", False, "0.118"),
        ("different-id", False, "0.026"),
        ("different-model", False, "0.026"),
        ("different-provider", False, "0.026"),
        ("unknown-provider", False, "0.026"),
        ("next-day", False, "0.013"),
        ("next-day", True, "0.013"),
    ),
)
async def test_responses_settle_with_the_current_price_of_the_sent_deployment(
    monkeypatch: pytest.MonkeyPatch, change: str, stream: bool, expected: str
) -> None:
    sent_id: Final = f"sent-deployment-{change}-{stream}"
    provider_model: Final = "openai/gpt-4o"
    before_midnight: Final = _NOW.replace(hour=15, minute=59)
    after_midnight: Final = before_midnight + timedelta(minutes=2)
    upstream_received: Final = anyio.Event()
    final_response: Final = anyio.Event()
    usage: Final[dict[str, JsonValue]] = {  # mutable-ok: nested provider JSON uses dictionaries
        "input_tokens": 20,
        "output_tokens": 3,
        "total_tokens": 23,
    }
    body: Final[dict[str, JsonValue]] = {  # mutable-ok: nested provider JSON uses dictionaries
        "id": "resp_pricing",
        "object": "response",
        "created_at": 10,
        "model": "gpt-4o",
        "status": "completed",
        "output": [],
        "usage": usage,
    }
    first_event: Final = _OBJECT.dump_json(
        {
            "type": "response.output_text.delta",
            "delta": "hello",
            "item_id": "msg_pricing",
            "output_index": 0,
            "content_index": 0,
        }
    )

    class ProviderStream(httpx.AsyncByteStream):
        async def __aiter__(self) -> AsyncGenerator[bytes, None]:
            yield b"data: " + first_event + b"\n\n"
            upstream_received.set()
            await final_response.wait()
            terminal: Final = _OBJECT.dump_json({"type": "response.completed", "response": body})
            yield b"data: " + terminal + b"\n\ndata: " + terminal + b"\n\n"

    async def upstream(request: httpx.Request) -> httpx.Response:
        sent: Final = _OBJECT.validate_json(request.content)
        assert sent["model"] == "gpt-4o" and sent["input"] == "hello"
        if stream:
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=ProviderStream())
        upstream_received.set()
        await final_response.wait()
        return httpx.Response(200, json=body)

    def deployment(
        model_id: str, model: str, rates: tuple[float, float], custom_provider: str | None = None
    ) -> RouterDeployment:
        return RouterDeployment.model_validate(
            {
                "model_name": _MODEL,
                "litellm_params": {
                    "model": model,
                    "api_base": "https://synthetic-pricing.test/v1",
                    "api_key": "synthetic-provider",
                    "custom_llm_provider": custom_provider,
                },
                "model_info": {
                    "id": model_id,
                    "input_cost_per_token": rates[0],
                    "output_cost_per_token": rates[1],
                    **(
                        {
                            "off_peak_pricing": {
                                "weekday_timezone": "Asia/Shanghai",
                                "off_peak_dates": (before_midnight.date().isoformat(),),
                                "input_cost_per_token": 0.0005,
                                "output_cost_per_token": 0.001,
                            }
                        }
                        if change == "next-day"
                        else {}
                    ),
                },
            }
        )

    initial: Final = (0.005, 0.006) if change == "deleted" else (0.003, 0.004) if stream else (0.001, 0.002)
    router: Final = Router(model_list=[], num_retries=0)
    router.apply(ChangeSet(upsert=(deployment(sent_id, provider_model, initial),)))
    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr(proxy_server, "llm_router", router)
    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", transport)
    database: Final = RecordingDatabase()
    app: Final = synthetic_app()
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):

        def clock() -> datetime:
            return after_midnight if final_response.is_set() else before_midnight

        ledger: Final = CoordinatedLedger(database, redis, clock)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        headers: Final = {"authorization": "Bearer synthetic-key"}
        request: Final = {
            "model": _MODEL,
            "input": "hello",
            "stream": stream,
            "max_output_tokens": 8,
            **({"metadata": {RETURN_RAW_MODEL_NAME_METADATA_KEY: True}} if change == "raw" else {}),
        }
        results: Final = list[httpx.Response]()

        async def send() -> None:
            results.append(await client.post("/v1/responses", json=request, headers=headers))

        with anyio.fail_after(5):
            async with anyio.create_task_group() as tasks:
                tasks.start_soon(send)
                await upstream_received.wait()
                assert len(ledger.active) == 1 and database.fees == []
                if change not in ("none", "raw", "next-day"):
                    rates: Final = (0.005, 0.006) if stream else (0.003, 0.004)
                    replacement: Final = deployment(
                        "replacement-deployment" if change == "different-id" else sent_id,
                        "openai/gpt-4o-mini" if change == "different-model" else provider_model,
                        rates,
                        "azure" if change == "different-provider" else None,
                    )
                    if change == "router-replaced":
                        new_router: Final = Router(model_list=[], num_retries=0)
                        renamed: Final = replacement.model_copy(update={"model_name": "renamed-pricing-model"})
                        new_router.apply(ChangeSet(upsert=(renamed,)))
                        monkeypatch.setattr(proxy_server, "llm_router", new_router)
                    else:
                        router.apply(
                            ChangeSet(
                                upsert=(replacement,),
                                delete=(sent_id,) if change in ("deleted", "different-id") else (),
                            )
                        )
                if change == "unknown-provider":
                    monkeypatch.setattr(
                        litellm, "provider_list", tuple(p for p in litellm.provider_list if p != "openai")
                    )
                final_response.set()
        (response,) = results
        assert response.status_code == 200, response.text
        frames: Final = response.text.split("\n\n")
        if stream:
            delta, terminal, done, end = frames
            assert _OBJECT.validate_json(delta.removeprefix("data: "))["delta"] == "hello"
            assert _OBJECT.validate_json(terminal.removeprefix("data: "))["type"] == "response.completed"
            assert done == "data: [DONE]" and not end
        payload: Final = (
            _OBJECT.validate_python(_OBJECT.validate_json(frames[1].removeprefix("data: "))["response"])
            if stream
            else _OBJECT.validate_json(response.content)
        )
        public_usage: Final = _OBJECT.validate_python(payload["usage"])
        assert payload["status"] == "completed" and payload["output"] == []
        assert payload["model"] == (body["model"] if change == "raw" else _MODEL)
        if stream:
            public_frames: Final = tuple(_OBJECT.validate_json(frame.removeprefix("data: ")) for frame in frames[:2])
            if change != "raw":
                assert all(frame["model"] == _MODEL for frame in public_frames)
        assert {key: public_usage.get(key) for key in usage} == usage
        (fee,) = database.fees
        assert (fee.call_id, fee.model, fee.model_id, fee.configured_model, fee.provider) == (
            response.headers["x-litellm-call-id"],
            _MODEL,
            sent_id,
            provider_model,
            "openai",
        )
        assert (fee.prompt, fee.completion, fee.amount) == (20, 3, Decimal(expected))
        assert not ledger.active and not ledger.reserved
        if change == "next-day":
            next_day: Final = await client.post("/v1/responses", json=request, headers=headers)
            assert next_day.status_code == 200, next_day.text
            later_amount: Final = Decimal("0.072" if stream else "0.026")
            assert [row.amount for row in database.fees] == [Decimal("0.013"), later_amount]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("scenario", "searches", "expected"),
    (
        ("unused", (), "0.026"),
        ("function", (), "0.026"),
        ("one", ("completed",), "0.043"),
        ("two", ("completed", "completed"), "0.060"),
        ("unfinished", ("in_progress", "failed"), "0.026"),
        ("reported-count", ("completed",), "0.060"),
        ("reported-zero", ("completed",), "0.026"),
        ("reported-cost", (), "0.026"),
        ("context", ("completed",), "0.035"),
        ("sse", ("completed",), "0.043"),
        ("sse-price-edit", ("completed",), "0.103"),
    ),
)
async def test_responses_search_cost_uses_provider_output(
    monkeypatch: pytest.MonkeyPatch, scenario: str, searches: tuple[str, ...], expected: str
) -> None:
    stream: Final = scenario in ("sse", "sse-price-edit")
    output: Final[JsonValue] = (
        [{"type": "function_call", "name": "search", "call_id": "call_1", "arguments": "{}"}]
        if scenario == "function"
        else list[JsonValue](response_search_item(index, status) for index, status in enumerate(searches))
    )
    response: Final[dict[str, JsonValue]] = {  # mutable-ok: nested JSON values use a dict
        "id": "resp_search",
        "object": "response",
        "created_at": 10,
        "model": "gpt-4o",
        "status": "completed",
        "output": output,
        "usage": {
            "input_tokens": 20,
            "output_tokens": 3,
            "total_tokens": 23,
            **({"cost": {"total_cost": 0.731}} if scenario == "reported-cost" else {}),
        },
        **(
            {"tool_usage": {"web_search": {"num_requests": 2 if scenario == "reported-count" else 0}}}
            if scenario in ("reported-count", "reported-zero")
            else {}
        ),
    }

    class SplitStream(httpx.AsyncByteStream):
        async def __aiter__(self) -> AsyncGenerator[bytes, None]:
            delta: Final = _OBJECT.dump_json(
                {"type": "response.web_search_call.completed", "item_id": "ws_0", "output_index": 0}
            )
            terminal: Final = _OBJECT.dump_json({"type": "response.completed", "response": response})
            frames: Final = b"data: " + delta + b"\n\ndata: " + terminal + b"\n\ndata: " + terminal + b"\n\n"
            for index in range(0, len(frames), 13):
                if scenario == "sse-price-edit" and index == 0:
                    update_price(0.003, 0.004, 0.031)
                yield frames[index : index + 13]

    class RewriteTerminal(CustomLogger):
        async def async_post_call_streaming_deployment_hook(
            self, request_data: Mapping[str, object], response_chunk: object, call_type: CallTypes | None
        ) -> None:
            if isinstance(response_chunk, ResponseCompletedEvent):
                if scenario == "sse-price-edit":
                    update_price(0.005, 0.006, 0.037)
                response_chunk.response.output = []  # rebind-ok: simulate an in-place stream hook
                response_chunk.response.usage = ResponseAPIUsage(  # rebind-ok: simulate an in-place stream hook
                    input_tokens=1, output_tokens=1, total_tokens=2
                )

    def upstream(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/responses"
        forwarded: Final = _OBJECT.validate_json(request.content)
        assert not {"cost", "tool_usage", "usage"} & forwarded.keys()
        if stream:
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=SplitStream())
        return httpx.Response(200, json=response)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {
            "model": "openai/gpt-4o",
            "api_base": "https://search.test/v1",
            "api_key": "synthetic-provider",
        },
        "model_info": {
            "id": "search-deployment",
            "input_cost_per_token": 0.001,
            "output_cost_per_token": 0.002,
            "search_context_cost_per_query": {"search_context_size_medium": 0.017, "search_context_size_low": 0.009},
        },
    }
    router: Final = Router(model_list=[deployment], num_retries=0)

    def update_price(input_rate: float, output_rate: float, search_rate: float) -> None:
        updated: Final = RouterDeployment.model_validate(
            {
                **deployment,
                "model_info": {
                    "id": "search-deployment",
                    "input_cost_per_token": input_rate,
                    "output_cost_per_token": output_rate,
                    "search_context_cost_per_query": {"search_context_size_medium": search_rate},
                },
            }
        )
        router.apply(ChangeSet(upsert=(updated,)))

    monkeypatch.setattr(proxy_server, "llm_router", router)
    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", transport)
    monkeypatch.setattr(litellm, "callbacks", [RewriteTerminal()] if stream else [])
    database: Final = RecordingDatabase()
    app: Final = synthetic_app()
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # synthetic Redis is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        result: Final = await client.post(
            "/v1/responses",
            headers={"authorization": "Bearer synthetic-session"},
            json={
                "model": _MODEL,
                "input": "search",
                "stream": stream,
                "max_output_tokens": 8,
                "tools": [
                    {"type": "web_search_preview", **({"search_context_size": "low"} if scenario == "context" else {})}
                ],
            },
        )
        assert result.status_code == 200, result.text
        if stream:
            (terminal,) = tuple(
                payload
                for frame in result.text.splitlines()
                if frame.startswith("data: {")
                and (payload := _OBJECT.validate_json(frame.removeprefix("data: "))).get("type") == "response.completed"
            )
            assert _OBJECT.validate_python(terminal["response"])["output"] == []
        (fee,) = database.fees
        assert fee.call_id == result.headers["x-litellm-call-id"]
        assert (fee.amount, fee.prompt, fee.completion) == (Decimal(expected), 20, 3)


def assert_read_timeout_fees(
    response: httpx.Response, fee: Fee, extras: Sequence[Fee], expected_deployments: tuple[str, ...]
) -> None:
    assert response.headers["x-litellm-model-id"] == "fallback-secondary"
    assert response.headers["x-litellm-timeout"] == "0.25"
    assert Decimal(response.headers["x-litellm-response-cost"]) == 0
    assert (fee.status, fee.error_code, fee.error_class, fee.model_id) == (
        "failure",
        "408",
        "Timeout",
        "fallback-primary",
    )
    assert fee.prompt > 0 and fee.amount == fee.prompt * Decimal("0.01")
    assert tuple(extra.model_id for extra in extras) == expected_deployments
    for index, extra in enumerate(extras):
        assert extra.call_id == f"{fee.call_id}-attempt-{index}"
        assert extra.billed_retry_attempt and extra.error_code == "408" and extra.prompt == fee.prompt
        assert extra.error_class == "Timeout" and extra.diagnostic_tags == fee.diagnostic_tags
        rate = Decimal("0.001" if extra.model_id == "fallback-primary" else "0.01")
        assert extra.amount == extra.prompt * rate


def simulate_read_timeout(request: httpx.Request, case: str, deployment: str) -> None:
    if case.startswith("timeout-") and (
        deployment == "primary" or case in {"timeout-cross", "timeout-one-retry", "timeout-retries"}
    ):
        request.extensions[UPLOAD_COMPLETED_BEFORE_TIMEOUT] = True  # rebind-ok: simulate the transport upload marker
        raise httpx.ReadTimeout("synthetic private failure", request=request)


def assert_fallback_revocation(response: httpx.Response, fee: Fee, *, revoked: bool) -> None:
    if revoked:
        assert _OBJECT.validate_json(response.content)["error"] == {
            "message": "NATIVE_SESSION_CHECK_UNAVAILABLE",
            "type": "daswork_policy_rejected",
        }
        assert fee.model == _MODEL and fee.model_id == "fallback-primary"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("case", "path", "calls_expected", "status"),
    (
        ("authorized", "/responses", ("primary", "secondary"), 200),
        ("authorized", "/v1/responses", ("primary", "secondary"), 200),
        ("unconfigured", "/v1/responses", ("primary",), 503),
        ("key_models", "/v1/responses", ("primary",), 503),
        ("user_models", "/v1/responses", ("primary",), 503),
        ("organization_models", "/v1/responses", ("primary",), 503),
        ("models", "/v1/responses", ("primary",), 503),
        ("daswork_allowed_models", "/v1/responses", ("primary",), 503),
        ("foreign-org", "/v1/responses", ("primary",), 503),
        ("foreign-team", "/v1/responses", ("primary",), 503),
        ("blocked", "/v1/responses", ("primary",), 503),
        ("invalidated", "/v1/responses", ("primary",), 503),
        ("revoked", "/v1/responses", ("primary",), 400),
        ("bounded", "/v1/responses", ("primary", "standby"), 503),
        ("ordered", "/v1/responses", ("primary", "standby"), 503),
        ("ordered-errors", "/v1/responses", ("primary", "standby"), 400),
        ("ordered-revoked", "/v1/responses", ("primary",), 400),
        ("team-ordered", "/responses", ("primary", "standby"), 503),
        ("team-ordered", "/v1/responses", ("primary", "standby"), 503),
        ("team-ordered-revoked", "/responses", ("primary",), 400),
        ("team-ordered-revoked", "/v1/responses", ("primary",), 400),
        ("repeated", "/v1/responses", ("primary", "standby", "secondary"), 200),
        ("non-503", "/v1/responses", ("primary", "secondary"), 200),
        ("different-errors", "/responses", ("primary", "secondary"), 503),
        ("same-errors", "/v1/responses", ("primary", "secondary"), 503),
        ("stream", "/v1/responses", ("primary", "secondary"), 404),
        ("history", "/v1/responses", ("primary",), 503),
        ("timeout-cross", "/responses", ("primary", "secondary"), 408),
        ("timeout-one-retry", "/responses", ("primary", "primary", "secondary", "secondary"), 408),
        ("timeout-one-retry", "/v1/responses", ("primary", "primary", "secondary", "secondary"), 408),
        ("timeout-ordered", "/v1/responses", ("primary", "standby"), 400),
        ("timeout-revoked", "/responses", ("primary",), 400),
        ("timeout-retries", "/v1/responses", ("primary",) * 3 + ("secondary",) * 3, 408),
        ("timeout-retries-fallback-400", "/v1/responses", ("primary",) * 3 + ("secondary",), 408),
    ),
)
async def test_responses_configured_fallback_is_scoped_and_settled(
    monkeypatch: pytest.MonkeyPatch, case: str, path: str, calls_expected: tuple[str, ...], status: int
) -> None:
    key: Final = "synthetic-fallback-session"
    identity: Final = fingerprint(key)
    team: Final = f"team-{identity}"
    secondary: Final = "backup-responses-group"
    standby: Final = "standby-responses-group"
    groups: Final = [_MODEL, secondary, standby]
    calls: Final = list[str]()
    java_calls: Final = list[Mapping[str, str]]()
    timeout: Final = case.startswith("timeout-")
    team_owned: Final = case.startswith("team-ordered")

    def upstream(request: httpx.Request) -> httpx.Response:
        name: Final = request.url.host.removesuffix(".test")
        calls.append(name)
        assert len(java_calls) == len(calls)
        wire: Final = _OBJECT.validate_json(request.content)
        assert request.url.path == "/v1/responses"
        assert wire["model"] == ("gpt-4o-mini" if name == "secondary" else "gpt-4o")
        assert not {"_responses_deployment_scope", "fallbacks", "attempted_fallbacks", "max_fallbacks"} & wire.keys()
        simulate_read_timeout(request, case, name)
        if name != "secondary" or case in {"different-errors", "same-errors", "stream", "timeout-retries-fallback-400"}:
            failed_status: Final = {
                ("non-503", "primary"): 500,
                ("stream", "primary"): 404,
                ("stream", "secondary"): 400,
                ("different-errors", "secondary"): 400,
                ("ordered-errors", "standby"): 400,
                ("timeout-ordered", "standby"): 400,
                ("timeout-retries-fallback-400", "secondary"): 400,
            }.get((case, name), 503)
            return httpx.Response(
                failed_status,
                headers={"x-request-id": f"synthetic-{name}"},
                json={"error": {"message": f"synthetic private failure synthetic-{name}-credential-value"}},
            )
        return httpx.Response(
            200,
            json={
                "object": "response",
                "id": "resp_secondary",
                "model": "gpt-4o-mini",
                "created_at": 10,
                "output": [response_search_item(0)],
                "status": "completed",
                "usage": {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23},
            },
        )

    def deployment(name: str, group: str, order: int | None = None) -> DeploymentTypedDict:
        rate: Final = 0.01 if name == "secondary" else 0.001
        return {
            "model_name": f"{group}-{name}" if team_owned and group == _MODEL else group,
            "litellm_params": {
                "model": "openai/gpt-4o-mini" if name == "secondary" else "openai/gpt-4o",
                "api_base": f"https://{name}.test/v1",
                "api_key": f"synthetic-{name}-credential-value",
            },
            "model_info": {
                "id": f"fallback-{name}",
                "order": order,
                "organization_id": "foreign-organization" if name == "secondary" and case == "foreign-org" else "org",
                "team_id": (
                    team
                    if team_owned and group == _MODEL
                    else "foreign-team"
                    if name == "secondary" and case == "foreign-team"
                    else None
                ),
                "team_public_model_name": group if team_owned and group == _MODEL else None,
                "blocked": name == "secondary" and case == "blocked",
                "input_cost_per_token": rate,
                "output_cost_per_token": 2 * rate,
                "search_context_cost_per_query": {
                    "search_context_size_medium": 0.071 if name == "secondary" else 0.017
                },
            },
        }

    backup: Final = deployment("secondary", secondary)
    targets: Final = [_MODEL, standby, standby, secondary] if case in {"bounded", "repeated"} else [secondary]
    ordered: Final = team_owned or case in {"ordered", "ordered-errors", "ordered-revoked", "timeout-ordered"}
    revoked: Final = case in {"revoked", "ordered-revoked", "team-ordered-revoked", "timeout-revoked"}
    router: Final = Router(
        model_list=[
            deployment("primary", _MODEL, 1 if ordered else None),
            deployment("standby", _MODEL if ordered else standby, 2 if ordered else None),
            backup,
        ],
        fallbacks=[{_MODEL: targets}] if case != "unconfigured" else [],
        max_fallbacks=1 if case == "bounded" or ordered else 2,
        num_retries={"timeout-one-retry": 1, "timeout-retries": 2, "timeout-retries-fallback-400": 2}.get(case, 0),
        disable_cooldowns=True,
    )
    monkeypatch.setattr(proxy_server, "llm_router", router)

    if case == "invalidated":
        deployment_slot: Final = cast(  # cast-ok: retain the native slot and inject after acquiring it
            Callable[
                [PythonCore, DeploymentTypedDict, Mapping[str, object], Span | None], AbstractAsyncContextManager[None]
            ],
            PythonCore._deployment_slot,  # pyright: ignore[reportUnknownMemberType, reportPrivateUsage]  # native slot
        )

        @asynccontextmanager
        async def invalidate_before_send(
            core: PythonCore,
            deployment: DeploymentTypedDict,
            kwargs: Mapping[str, object],
            parent_otel_span: Span | None,
        ) -> AsyncGenerator[None, None]:
            async with deployment_slot(core, deployment, kwargs, parent_otel_span):
                if RouterDeployment.model_validate(deployment).model_info.id == "fallback-secondary":
                    updated: Final = RouterDeployment.model_validate(
                        {
                            **backup,
                            "litellm_params": {**backup["litellm_params"], "api_base": "https://changed.test/v1"},
                        }
                    )
                    router.apply(ChangeSet(upsert=(updated,)))
                yield

        monkeypatch.setattr(PythonCore, "_deployment_slot", invalidate_before_send)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)

    class SessionDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            restricted: Final[JsonObject] = (
                {case: [_MODEL]}
                if case in {"models", "daswork_allowed_models", "key_models", "user_models", "organization_models"}
                else {}
            )
            return {
                **super().snapshot(token, window),
                "allowed_routes": ["/responses", "/v1/responses"],
                "models": list[JsonValue](groups),
                "daswork_allowed_models": [],
                **restricted,
            }

    def java_hook(request: httpx.Request) -> httpx.Response:
        java_calls.append(TypeAdapter(Mapping[str, str]).validate_json(request.content))
        if revoked and len(java_calls) == 2:
            return httpx.Response(403, json={"errorCode": "SESSION_KEY_NOT_ACTIVE", "msg": "private hook detail"})
        return approve_session(request)

    database: Final = SessionDatabase()
    database.maximum = "0.10"
    app: Final = synthetic_app()
    affinity: Final = ResponseIDSecurity(SecretStr("synthetic-key"))
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(java_hook)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW, response_ids=affinity)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        body: Final = {
            "model": _MODEL,
            "input": "hello",
            "max_output_tokens": 8,
            **({"stream": True} if case == "stream" else {}),
            **({"timeout": 0.25} if timeout else {}),
            **({"previous_response_id": affinity.seal("resp_primary", identity, team)} if case == "history" else {}),
        }

        async def send(**changes: JsonValue) -> httpx.Response:  # kwargs-ok: test variants overlay JSON fields
            return await client.post(path, json={**body, **changes}, headers={"authorization": f"Bearer {key}"})

        response: Final = await send()
        assert tuple(calls) == calls_expected
        assert response.status_code == status, response.text
        assert all(f"synthetic-{name}-credential-value" not in response.text for name in calls_expected), response.text
        fee, *extras = database.fees
        assert fee.call_id == response.headers["x-litellm-call-id"]
        expected_checks: Final = (
            {
                "contract": "LITELLM_SESSION_ADMISSION_V1",
                "presentedKeyFingerprint": identity,
                "requestId": fee.call_id,
            },
        ) * (len(calls_expected) + revoked)
        assert tuple(java_calls) == expected_checks
        assert_fallback_revocation(response, fee, revoked=revoked)
        assert (fee.organization_id, fee.user_id, fee.team_id, fee.tags) == (
            "org",
            identity,
            team,
            ("parent", f"leaf-{identity}"),
        )
        if status == 200:
            assert _OBJECT.validate_json(response.content)["model"] == "gpt-4o-mini"
            assert response.headers["x-litellm-model-id"] == "fallback-secondary"
            assert response.headers["x-litellm-model-name"] == "openai/gpt-4o-mini"
            assert (fee.status, fee.model, fee.model_id, fee.provider) == (
                "success",
                secondary,
                "fallback-secondary",
                "openai",
            )
            assert (fee.amount, fee.prompt, fee.completion) == (Decimal("0.331"), 20, 3)
            payload: Final = _OBJECT.validate_json(response.content)
            assert payload["model"] == "gpt-4o-mini"
            response_id: Final = payload["id"]
            assert isinstance(response_id, str)
            decoded: Final = affinity.authorize(response_id, identity, team)
            assert decoded is not None
            assert ResponsesAPIRequestUtils.decode_responses_api_response_id(decoded).get("model_id") == fee.model_id
            denied: Final = await send()
            assert denied.status_code == 422
            assert len(database.fees) == 2
        elif status == 408:
            expected_deployments: Final = {
                "timeout-cross": ("fallback-primary",),
                "timeout-one-retry": ("fallback-primary", "fallback-secondary"),
                "timeout-retries": ("fallback-primary", "fallback-secondary", "fallback-secondary"),
                "timeout-retries-fallback-400": ("fallback-primary",) * 3,
            }[case]
            assert_read_timeout_fees(response, fee, extras, expected_deployments)
        else:
            assert (fee.status, fee.amount, fee.error_code) == ("failure", Decimal(0), str(status))
            assert ("synthetic private failure" in response.text) == (not revoked)
            vendor: Final = "standby" if ordered else "primary"
            assert response.headers.get("llm_provider-x-request-id") == (None if revoked else f"synthetic-{vendor}")
            expected_model_id: Final = None if revoked else f"fallback-{calls_expected[-1]}"
            assert response.headers.get("x-litellm-model-id") == expected_model_id
            assert fee.model_id == "fallback-primary"
            assert bool(fee.prompt) == (not revoked)
            if case in {"models", "daswork_allowed_models", "key_models", "user_models", "organization_models"}:
                forbidden: Final = await send(model=secondary)
                assert forbidden.status_code == 403
                rejected_fee: Final = database.fees[-1]
                assert rejected_fee.call_id != fee.call_id
                assert (
                    rejected_fee.status,
                    rejected_fee.amount,
                    rejected_fee.error_code,
                    rejected_fee.error_class,
                ) == (
                    "failure",
                    Decimal(0),
                    "403",
                    "ModelAccessDeniedProxyException",
                )
                assert len(database.fees) == 2
            else:
                assert len(database.fees) == 1
        assert tuple(calls) == calls_expected and tuple(java_calls) == expected_checks
        assert not ledger.active and not ledger.reserved


@pytest.mark.asyncio
async def test_native_credential_paths_preserve_crud_and_master_boundary(monkeypatch: pytest.MonkeyPatch) -> None:
    name: Final = "fixture/child/grandchild"
    secret: Final = "synthetic-provider-secret"
    master: Final = {"authorization": "Bearer synthetic-master"}
    session: Final = {"authorization": "Bearer synthetic-session"}
    encoded: Final = "/credentials/fixture%2Fchild%2Fgrandchild"
    read_path: Final = f"/credentials/by_name/{name}"
    patch: Final[JsonObject] = {"display_name": "Updated name", "credential_info": {}}

    credential: Final = CredentialItem(
        credential_name=name, credential_values={"api_key": secret}, credential_info={"custom_llm_provider": "openai"}
    )
    monkeypatch.setenv("LITELLM_SALT_KEY", "synthetic-credential-test-key")
    encrypted: Final = CredentialHelperUtils.encrypt_credential_values(credential)

    class CredentialTable:
        def __init__(self) -> None:
            self.row: Mapping[str, object] | None = encrypted.model_dump()

        async def find_unique(self, *, where: Mapping[str, str]) -> Mapping[str, object] | None:
            return self.row if where["credential_name"] == name else None

        async def update(self, *, where: Mapping[str, str], data: Mapping[str, object]) -> None:
            assert where["credential_name"] == name and self.row is not None
            info: Final = data["credential_info"]
            values: Final = data["credential_values"]
            assert isinstance(info, str) and isinstance(values, str)
            # Prisma decodes these JSON columns before returning a row.
            self.row = {
                **self.row,
                **data,
                "credential_info": _OBJECT.validate_json(info),
                "credential_values": _OBJECT.validate_json(values),
            }

        async def delete(self, *, where: Mapping[str, str]) -> Mapping[str, object] | None:
            deleted: Final = await self.find_unique(where=where)
            self.row = None
            return deleted

    class EmptyConnections:
        async def find_many(self, *, where: Mapping[str, str]) -> tuple[()]:
            assert where == {"credential_name": name}
            return ()

        async def delete_many(self, *, where: Mapping[str, str]) -> None:
            assert where == {"credential_name": name}

    table: Final = CredentialTable()
    monkeypatch.setattr(litellm, "credential_list", [credential])
    monkeypatch.setattr(
        proxy_server,
        "prisma_client",
        SimpleNamespace(
            db=SimpleNamespace(litellm_credentialstable=table, litellm_userprovidercredentials=EmptyConnections())
        ),
    )
    monkeypatch.setitem(
        proxy_server.app.dependency_overrides,
        user_api_key_auth,
        lambda: UserAPIKeyAuth(user_role=LitellmUserRoles.PROXY_ADMIN, user_id="synthetic-admin"),
    )

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=synthetic_app()), base_url="http://test") as client:
        for method, route, body in (("GET", read_path, None), ("PATCH", encoded, patch), ("DELETE", encoded, None)):
            missing, forbidden = (
                await client.request(method, route, json=body),
                await client.request(method, route, headers=session, json=body),
            )
            assert (missing.status_code, forbidden.status_code) == (401, 403)

        first: Final = await client.get(read_path, headers=master)
        assert first.status_code == 200 and secret not in first.text
        assert _OBJECT.validate_json(first.content)["credential_name"] == name
        changed: Final = await client.patch(encoded, headers=master, json=patch)
        assert changed.status_code == 200 and secret not in changed.text
        updated: Final = await client.get("/credentials/by_name/fixture%2Fchild%2Fgrandchild", headers=master)
        assert updated.status_code == 200 and secret not in updated.text
        assert _OBJECT.validate_json(updated.content)["display_name"] == "Updated name"

        for method, route in (
            ("GET", f"{encoded}/jwks"),
            ("POST", f"{encoded}/user_connection/start"),
            ("DELETE", f"{encoded}/user_connection"),
        ):
            assert (hidden := await client.request(method, route, headers=master)).status_code == 404
            assert _OBJECT.validate_json(hidden.content) == {"detail": "Not Found"}

        wrong_method: Final = await client.put(encoded, headers=master)
        trailing_slash: Final = await client.get("/credentials/", headers=master)
        assert (wrong_method.status_code, trailing_slash.status_code) == (405, 405)
        deleted: Final = await client.delete(encoded, headers=master)
        assert deleted.status_code == 200 and secret not in deleted.text
        assert table.row is None
        assert (await client.get(read_path, headers=master)).status_code == 404


@pytest.mark.asyncio
async def test_master_can_block_and_unblock_session_model(monkeypatch: pytest.MonkeyPatch) -> None:
    model_id: Final = "fixture-model-id"
    config_id: Final = "fixture-config-id"
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": "openai/gpt-4o", "api_base": "https://synthetic.test/v1", "api_key": "fake"},
        "model_info": {"id": model_id, "db_model": True},
    }
    config_deployment: Final[DeploymentTypedDict] = {
        **deployment,
        "model_name": "config-only",
        "model_info": {"id": config_id},
    }
    router: Final = Router(model_list=[deployment, config_deployment], num_retries=0)

    class ModelTable:
        def __init__(self) -> None:
            self.row = LiteLLM_ProxyModelTable.model_validate({**deployment, "model_id": model_id})

        async def find_unique(self, *, where: Mapping[str, str]) -> LiteLLM_ProxyModelTable | None:
            return self.row if where["model_id"] == model_id else None

        async def update(self, *, where: Mapping[str, str], data: Mapping[str, object]) -> LiteLLM_ProxyModelTable:
            assert where["model_id"] == model_id
            self.row = self.row.model_copy(update=data)
            return self.row

    table: Final = ModelTable()

    async def reload_models() -> ReconcileOutcome:
        updated: Final = RouterDeployment.model_validate(
            {**deployment, "model_info": {"id": model_id, "db_model": True, "blocked": table.row.blocked}}
        )
        router.apply(ChangeSet(upsert=(updated,)))
        ids: Final = frozenset(router.registry().names(kind="ids"))
        return ReconcileOutcome(still_desired=frozenset({model_id, config_id}), live_after=ids)

    upstream_calls: Final = list[httpx.Request]()

    def upstream(request: httpx.Request) -> httpx.Response:
        upstream_calls.append(request)
        return httpx.Response(
            200,
            json={"id": "resp_synthetic", "object": "response", "created_at": 10, "model": "gpt-4o", "output": []},
        )

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    monkeypatch.setattr(proxy_server, "llm_router", router)
    monkeypatch.setattr(
        proxy_server, "prisma_client", SimpleNamespace(db=SimpleNamespace(litellm_proxymodeltable=table))
    )
    monkeypatch.setattr(proxy_server, "store_model_in_db", True)
    monkeypatch.setattr(model_management_endpoints, "clear_cache", reload_models)
    monkeypatch.setitem(
        proxy_server.app.dependency_overrides,
        user_api_key_auth,
        lambda: UserAPIKeyAuth(user_role=LitellmUserRoles.PROXY_ADMIN, user_id="synthetic-admin"),
    )
    app: Final = synthetic_app()
    database: Final = RecordingDatabase()
    master: Final = {"authorization": "Bearer synthetic-master"}
    session: Final = {"authorization": "Bearer synthetic-session"}
    model: Final = {"model_id": model_id}

    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")

        async def infer() -> httpx.Response:
            return await client.post(
                "/v1/responses", json={"model": _MODEL, "input": "hello", "max_output_tokens": 8}, headers=session
            )

        before: Final = await infer()
        assert before.status_code == 200, before.text
        blocked: Final = await client.post("/model/block", headers=master, json=model)
        denied: Final = await infer()
        assert (blocked.status_code, denied.status_code, len(upstream_calls)) == (200, 403, 1)
        assert _OBJECT.validate_json(blocked.content)["blocked"] is True

        unauthorized: Final = await client.post("/model/unblock", headers=session, json=model)
        assert unauthorized.status_code == 403
        assert _OBJECT.validate_json(unauthorized.content)["error"] == {
            "message": "master_key_required",
            "type": "master_key_required",
        }
        assert table.row.blocked is True
        unblocked: Final = await client.post("/model/unblock", headers=master, json=model)
        assert unblocked.status_code == 200
        assert _OBJECT.validate_json(unblocked.content)["blocked"] is False

        no_key: Final = await client.post("/model/block", json=model)
        assert no_key.status_code == 401
        for method, path in (("GET", "/model/block"), ("GET", "/model/unblock"), ("POST", "/model/block/extra")):
            assert (await client.request(method, path, headers=master, json=model)).status_code == 404
        invalid: Final = await client.post("/model/block", headers=master, json={})
        assert invalid.status_code == 422
        unknown: Final = await client.post("/model/block", headers=master, json={"model_id": "unknown"})
        assert unknown.status_code == 404
        config_only: Final = await client.post("/model/block", headers=master, json={"model_id": config_id})
        assert config_only.status_code == 400
        restored: Final = await infer()
        assert (restored.status_code, len(upstream_calls)) == (200, 2)


@pytest.mark.asyncio
@pytest.mark.parametrize("transport", ("aiohttp", "httpx"))
@pytest.mark.parametrize(
    ("scenario", "stream", "label", "status", "prompt", "completion", "amount"),
    (
        ("read_timeout", False, "delay-first-text-a", 408, 11, 0, "0.011"),
        ("read_timeout", True, "delay-first-text-b", 408, 11, 0, "0.011"),
        ("stream_read_timeout", True, "delay-first-text-b", 200, 11, 0, "0.011"),
        ("status_408", False, "explicit-http-408-sync", 408, 12, 0, "0"),
        ("status_408", True, "explicit-http-408-stream", 408, 12, 0, "0"),
        ("status_499", False, "explicit-http-499-sync", 499, 12, 0, "0"),
        ("refused", False, "refused-connection-sync", 500, 12, 0, "0"),
        ("refused", True, "refused-connection-stream", 500, 12, 0, "0"),
        ("slow_error_body", False, "explicit-http-408-sync", 408, 12, 0, "0"),
        ("slow_success_body", False, "explicit-http-408-sync", 408, 12, 0, "0"),
        ("control", False, "control", 200, 20, 3, "0.026"),
    ),
)
async def test_responses_failure_accounts_for_upstream_request(
    monkeypatch: pytest.MonkeyPatch,
    transport: str,
    scenario: str,
    stream: bool,
    label: str,
    status: int,
    prompt: int,
    completion: int,
    amount: str,
) -> None:
    monkeypatch.setenv("DISABLE_AIOHTTP_TRANSPORT", str(transport == "httpx"))
    monkeypatch.setattr(litellm, "in_memory_llm_clients_cache", LLMClientCache())
    upstream_calls: Final = list[JsonObject]()
    release_upstream: Final = anyio.Event()

    async def upstream(request: web.Request) -> web.StreamResponse:
        upstream_calls.append(_OBJECT.validate_json(await request.read()))
        if scenario == "control":
            return web.json_response(
                {
                    "id": "resp_synthetic",
                    "object": "response",
                    "model": "gpt-4o-mini",
                    "created_at": 10,
                    "output": [],
                    "status": "completed",
                    "usage": {"input_tokens": prompt, "output_tokens": completion, "total_tokens": prompt + completion},
                }
            )
        if scenario == "read_timeout":
            await release_upstream.wait()
        if scenario == "stream_read_timeout":
            response: Final = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
            await response.prepare(request)
            await response.write(b"data: " + _OBJECT.dump_json(responses_frames()[0]) + b"\n\n")
            await release_upstream.wait()
            return response
        if scenario in ("slow_error_body", "slow_success_body"):
            stalled: Final = web.StreamResponse(
                status=408 if scenario == "slow_error_body" else 200,
                headers={"Content-Type": "application/json"},
            )
            await stalled.prepare(request)
            await release_upstream.wait()
            return stalled
        return web.json_response({"error": {"message": "synthetic upstream failure"}}, status=status)

    provider: Final = web.Application()
    provider.router.add_post("/v1/responses", upstream)
    runner: Final = web.AppRunner(provider)
    listener: Final = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    await runner.setup()
    try:
        listener.bind(("127.0.0.1", 0))
        if scenario != "refused":
            await web.SockSite(runner, listener).start()
        deployment: Final[DeploymentTypedDict] = {
            "model_name": _MODEL,
            "litellm_params": {
                "model": "openai/gpt-4o-mini",
                "api_base": f"http://127.0.0.1:{listener.getsockname()[1]}/v1",
                "api_key": "synthetic-provider-key",
                "timeout": 0.25,
            },
            "model_info": {"id": _MODEL, "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
        }
        monkeypatch.setattr(
            proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0, disable_cooldowns=True)
        )
        database: Final = RecordingDatabase()
        database.maximum = "100"
        app: Final = synthetic_app()
        async with (
            Redis(decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
            httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
        ):
            ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
            result: Final = await client.post(
                "/v1/responses",
                json={"model": _MODEL, "input": label, "stream": stream, "max_output_tokens": 16},
                headers={"authorization": "Bearer synthetic-key"},
            )
            assert result.status_code == status, result.text
            if scenario == "read_timeout":
                error: Final = _OBJECT.validate_json(result.content)["error"]
                assert isinstance(error, dict) and "litellm.Timeout" in str(error["message"])
                assert {name: value for name, value in error.items() if name != "message"} == {
                    "type": "invalid_request_error",
                    "code": "408",
                    "param": None,
                }
            if scenario == "stream_read_timeout":
                assert result.headers["content-type"] == "text/event-stream; charset=utf-8"
                events: Final = [
                    _OBJECT.validate_json(line[6:])["type"]
                    for line in result.text.splitlines()
                    if line.startswith("data: {")
                ]
                assert events == ["response.created", "response.failed"]
            (fee,) = database.fees
            assert fee.call_id == result.headers["x-litellm-call-id"]
            error_code: Final = "408" if scenario == "stream_read_timeout" else str(status)
            assert (fee.status, fee.error_code) == (
                ("success", None) if scenario == "control" else ("failure", error_code)
            )
            assert (fee.prompt, fee.completion, fee.amount) == (prompt, completion, Decimal(amount))
            assert database.balance == Decimal(amount)
            assert not ledger.reserved
            assert [call.get("input") for call in upstream_calls] == ([] if scenario == "refused" else [label])
    finally:
        release_upstream.set()
        await runner.cleanup()
        listener.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("path", "cause", "lose_reply", "message"),
    (
        (
            "/responses",
            "leaf-estimate",
            False,
            "Budget has been exceeded! Tag=leaf-first Current cost: 0.0, Estimated request cost: 0.018, Max budget: 0.005",
        ),
        (
            "/responses",
            "leaf-estimate",
            True,
            "Budget has been exceeded! Tag=leaf-first Current cost: 0.0, Estimated request cost: 0.018, Max budget: 0.005",
        ),
        (
            "/v1/responses",
            "leaf-exhausted",
            False,
            "Budget has been exceeded! Tag=leaf-first Current cost: 0.023, Max budget: 0.005",
        ),
        (
            "/responses",
            "user",
            False,
            "Budget has been exceeded! User=first Current cost: 0.0, Estimated request cost: 0.018, Max budget: 0.005",
        ),
        ("/v1/responses", "organization-zero", False, "budget_exceeded"),
    ),
)
async def test_responses_budget_denials_are_audited_without_spend(  # noqa: C901  # coordinates database, provider and reports
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    path: str,
    cause: str,
    lose_reply: bool,
    message: str,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for gateway accounting")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)

    class InterruptedReply(SettlementDatabase):
        async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
            rows: Final = await super().rows(statement, parameters)
            if len(parameters) == 1 and self.writes == 1:
                raise PrismaError("synthetic connection failure after PostgreSQL commit")
            return rows

    async def configure_budget(connection: AsyncConnection[DictRow]) -> None:
        if cause == "user":
            await connection.execute('UPDATE "LiteLLM_UserTable" SET max_budget=0.005')
            return
        budget_id: Final = "organization-budget" if cause == "organization-zero" else "leaf-budget"
        maximum: Final = 0 if cause == "organization-zero" else 0.005
        await connection.execute(
            'UPDATE "LiteLLM_BudgetTable" SET max_budget=%s WHERE budget_id=%s', (maximum, budget_id)
        )
        if cause != "leaf-exhausted":
            return
        await connection.execute(
            """INSERT INTO "LiteLLM_BudgetWindowSpend" VALUES ('tag','leaf-first','1mo',%s,0.005,now())""",
            (month_start(_NOW).astimezone(UTC).replace(tzinfo=None),),
        )

    key: Final = "synthetic-budget-session"
    token: Final = fingerprint(key)
    alias: Final = "dw-session-budget-test"
    provider_key: Final = "synthetic-budget-provider-key"
    deployment_id: Final = "budget-audit-deployment"
    provider_model: Final = "openai/gpt-4o"
    calls: Final = list[str]()

    def upstream(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        return httpx.Response(
            200,
            json={
                "id": "resp_budget_audit",
                "object": "response",
                "model": "gpt-4o",
                "created_at": 10,
                "output": [],
                "status": "completed",
                "usage": {"input_tokens": 1, "output_tokens": 2, "total_tokens": 3},
            },
        )

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {
            "model": provider_model,
            "api_base": "https://synthetic-provider.test/v1",
            "api_key": provider_key,
        },
        "model_info": {"id": deployment_id, "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0))
    app: Final = synthetic_app()
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
        handler.client,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        await connection.execute(
            """UPDATE "LiteLLM_VerificationToken"
               SET token=%s, key_alias=%s, allowed_routes=ARRAY['/responses','/v1/responses']""",
            (token, alias),
        )
        await configure_budget(connection)
        database: Final = InterruptedReply(connection) if lose_reply else SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
        app.dependency_overrides[report_reader] = lambda: ReportingReader(database.query, _settlement_key_metadata)

        async def invoke(model: str = _MODEL, secret: str = key) -> httpx.Response:
            return await client.post(
                path,
                json={"model": model, "input": "private input", "max_output_tokens": 8},
                headers={"authorization": f"Bearer {secret}"},
            )

        async def report(endpoint: str, entity: str, identity: str) -> JsonObject:
            date: Final = _NOW.date().isoformat()
            response: Final = await client.get(
                endpoint,
                params={entity: identity, "start_date": date, "end_date": date},
                headers={"authorization": "Bearer synthetic-master"},
            )
            assert response.status_code == 200, response.text
            return _OBJECT.validate_python(_OBJECT.validate_json(response.content)["metadata"])

        async def organization_activity() -> JsonObject:
            return await report("/organization/daily/activity/aggregated", "organization_ids", "org")

        async def tag_activity() -> JsonObject:
            return await report("/tag/daily/activity", "tags", "parent")

        async def monthly() -> Sequence[DictRow]:
            return await database.query(
                'SELECT entity_type,entity_id,spend FROM "LiteLLM_BudgetWindowSpend" ORDER BY 1,2'
            )

        async def denied() -> None:
            failure: Final = await invoke()
            assert failure.status_code == 422 and "x-litellm-call-id" not in failure.headers
            assert _OBJECT.validate_json(failure.content) == {
                "error": {"message": message, "type": "budget_exceeded", "code": "422", "param": None}
            }

        async def verify_concurrent_denials() -> None:
            try:
                async with anyio.create_task_group() as tasks:
                    tasks.start_soon(denied)
                    tasks.start_soon(denied)
                if lose_reply:
                    assert await redis.exists(pending) == 1  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands
                    restarted: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
                    await restarted.recover()
                    app.dependency_overrides[ledger_dep] = lambda: restarted
                assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands
            finally:
                await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands
            for private in (key, token, provider_key, alias, "leaf-first", "private input"):
                assert private not in caplog.text

        before: Final = await monthly()
        await verify_concurrent_denials()
        assert calls == []
        rows: Final = await database.query(
            '''SELECT status, spend, prompt_tokens, completion_tokens, total_tokens, organization_id, "user", team_id,
                      api_key, request_tags, model, model_id, model_group, custom_llm_provider,
                      metadata -> 'error_information' AS error, metadata ->> 'user_api_key_alias' AS key_alias
               FROM "LiteLLM_SpendLogs"'''
        )
        assert (
            rows
            == [
                {
                    "status": "failure",
                    "spend": 0,
                    "prompt_tokens": 0,
                    "completion_tokens": 0,
                    "total_tokens": 0,
                    "organization_id": "org",
                    "user": "first",
                    "team_id": "team",
                    "api_key": token,
                    "key_alias": alias,
                    "request_tags": [],
                    "model": provider_model,
                    "model_id": deployment_id,
                    "model_group": _MODEL,
                    "custom_llm_provider": "openai",
                    "error": {"error_code": "422", "error_class": "BudgetExceededError"},
                }
            ]
            * 2
        )
        assert (await invoke(secret="wrong-key")).status_code == 401
        assert (await invoke(model="unauthorized-model")).status_code == 403
        assert calls == []
        audits: Final = await database.query(
            '''SELECT count(*) AS total, count(*) FILTER (WHERE api_key=$1 AND organization_id=''
                     AND "user"='' AND team_id='' AND spend=0 AND total_tokens=0
                     AND metadata->'error_information'->>'error_code'='401') AS unknown_key,
                     count(*) FILTER (WHERE api_key=$2 AND organization_id='org' AND "user"='first'
                     AND team_id='team' AND spend=0 AND total_tokens=0 AND model='unauthorized-model'
                     AND metadata->'error_information'->>'error_code'='403'
                     AND metadata->'error_information'->>'error_class'='ModelAccessDeniedProxyException') AS denied_model
               FROM "LiteLLM_SpendLogs"''',
            fingerprint("wrong-key"),
            token,
        )
        assert audits == [{"total": 4, "unknown_key": 1, "denied_model": 1}]
        assert await monthly() == before
        organization: Final = await organization_activity()
        assert organization["total_api_requests"] == organization["total_failed_requests"] == 3
        assert (
            organization["total_successful_requests"]
            == organization["total_spend"]
            == organization["total_tokens"]
            == 0
        )
        assert (await tag_activity())["total_api_requests"] == 0

        await connection.execute('UPDATE "LiteLLM_BudgetTable" SET max_budget=3')
        await connection.execute('UPDATE "LiteLLM_UserTable" SET max_budget=3')
        success: Final = await invoke()
        assert success.status_code == 200, success.text
        assert calls == ["/v1/responses"]
        updated_org: Final = await organization_activity()
        updated_tag: Final = await tag_activity()
        assert updated_org["total_api_requests"] == 4 and updated_org["total_failed_requests"] == 3
        assert updated_tag["total_api_requests"] == 1 and updated_tag["total_failed_requests"] == 0
        assert updated_org["total_spend"] == updated_tag["total_spend"] == 0.005
        assert updated_org["total_tokens"] == updated_tag["total_tokens"] == 3


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
@pytest.mark.parametrize(
    ("terminal", "fields", "prompt", "completion", "spend"),
    (
        ("completed", {}, 0, 0, 0.0),
        ("completed", {"usage": None}, 0, 0, 0.0),
        ("incomplete", {"incomplete_details": {"reason": "max_output_tokens"}}, 0, 0, 0.0),
        (
            "failed",
            {
                "error": {"code": "server_error", "message": "Synthetic provider error"},
                "usage": {
                    "input_tokens": 20,
                    "input_tokens_details": {"cached_tokens": 0},
                    "output_tokens": 3,
                    "output_tokens_details": {"reasoning_tokens": 0},
                    "total_tokens": 23,
                },
            },
            20,
            3,
            0.026,
        ),
    ),
)
async def test_non_stream_responses_keep_native_shape_and_count_http_success(
    monkeypatch: pytest.MonkeyPatch,
    path: str,
    terminal: str,
    fields: JsonObject,
    prompt: int,
    completion: int,
    spend: float,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for gateway accounting")

    api_base: Final = "https://synthetic-provider.test/v1"
    provider_key: Final = "synthetic-provider-credential"
    upstream_id: Final = "resp_synthetic_terminal"
    key_alias: Final = "dw-session-at-admission"
    provider_body: Final[JsonObject] = {
        "id": upstream_id,
        "object": "response",
        "model": "gpt-4o",
        "created_at": 10,
        "output": [],
        "status": terminal,
        "provider_extension": {"note": None},
        **fields,
    }

    async def upstream(request: httpx.Request) -> httpx.Response:
        assert request.url == httpx.URL(f"{api_base}/responses")
        assert request.headers["authorization"] == f"Bearer {provider_key}"
        await connection.execute('UPDATE "LiteLLM_VerificationToken" SET key_alias=%s', ("dw-session-renamed",))
        return httpx.Response(200, json=provider_body)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": "openai/gpt-4o", "api_base": api_base, "api_key": provider_key},
        "model_info": {"id": _MODEL, "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0))
    app: Final = synthetic_app()
    session_key: Final = "synthetic-session"
    response_ids: Final = ResponseIDSecurity(SecretStr("synthetic-salt"))
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
        handler.client,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        await connection.execute(
            """UPDATE "LiteLLM_VerificationToken"
               SET token=%s, key_alias=%s, allowed_routes=ARRAY['/responses','/v1/responses']""",
            (fingerprint(session_key), key_alias),
        )
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW, response_ids=response_ids)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

        app.dependency_overrides[report_reader] = lambda: ReportingReader(database.query, _settlement_key_metadata)
        response: Final = await client.post(
            path,
            json={"model": _MODEL, "input": "hello", "max_output_tokens": 8},
            headers={"authorization": f"Bearer {session_key}"},
        )
        assert response.status_code == 200, response.text
        body: Final = _OBJECT.validate_json(response.content)
        public_id: Final = body["id"]
        assert isinstance(public_id, str) and public_id != upstream_id
        routing_id: Final = response_ids.authorize(public_id, "first", "team")
        assert routing_id is not None
        assert ResponsesAPIRequestUtils.decode_previous_response_id_to_original_previous_response_id(routing_id) == (
            upstream_id
        )
        native: Final = ResponsesAPIResponse.model_validate({**provider_body, "id": public_id, "model": _MODEL})
        assert body == _OBJECT.validate_json(native.model_dump_json())
        assert body["metadata"] is body["previous_response_id"] is None
        if fields.get("usage") is None:
            assert body["usage"] is None
        assert provider_key not in response.text and api_base not in response.text

        rows: Final = await connection.execute(
            '''SELECT request_id, litellm_call_id, status, end_user, session_id, metadata ->> 'status' AS metadata_status,
                      metadata ->> 'user_api_key_alias' AS key_alias,
                      metadata -> 'error_information' AS error, spend, prompt_tokens, completion_tokens, total_tokens
               FROM "LiteLLM_SpendLogs"'''
        )
        (row,) = _JSON_ROWS.validate_python(await rows.fetchall())
        session_id: Final = row["session_id"]
        assert isinstance(session_id, str) and UUID(session_id).version == 4
        assert session_id != response.headers["x-litellm-call-id"]
        assert row == {
            "request_id": public_id,
            "litellm_call_id": response.headers["x-litellm-call-id"],
            "status": "success",
            "end_user": "",
            "session_id": session_id,
            "metadata_status": "success",
            "key_alias": key_alias,
            "error": None,
            "spend": spend,
            "prompt_tokens": prompt,
            "completion_tokens": completion,
            "total_tokens": prompt + completion,
        }
        date: Final = _NOW.date().isoformat()
        activity: Final = await client.get(
            "/organization/daily/activity/aggregated",
            params={"organization_ids": "org", "start_date": date, "end_date": date},
            headers={"authorization": "Bearer synthetic-master"},
        )
        assert activity.status_code == 200, activity.text
        totals: Final = _OBJECT.validate_python(_OBJECT.validate_json(activity.content)["metadata"])
        assert totals["total_api_requests"] == totals["total_successful_requests"] == 1
        assert totals["total_failed_requests"] == 0
        assert totals["total_spend"] == spend
        assert totals["total_tokens"] == prompt + completion
        assert not ledger.reserved


_NATIVE_MEMBER_REMOVAL_FIXTURES: Final = """
DELETE FROM "LiteLLM_TeamMembership";
INSERT INTO "LiteLLM_UserTable" (user_id,organization_id,max_budget,models) VALUES ('other','org',3,'{}');
INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id,blocked,models)
 VALUES ('next-team','org',false,ARRAY['synthetic-model']);
"""
_MASTER: Final = {"Authorization": "Bearer synthetic-master"}
_MEMBER: Final = {"user_id": "first", "team_id": "team"}


def removal_key_policy(team_id: str, session: str) -> JsonObject:
    return {
        "organization_id": "org",
        "team_id": team_id,
        "models": ["all-team-models"],
        "blocked": False,
        "allowed_routes": ["/v1/responses", "/responses"],
        "tags": ["parent", "leaf-first"],
        "metadata": {
            "dw_contract": "LITELLM_SESSION_V1",
            "dw_session_ref": session,
            "dw_organization_version": 1,
            "dw_policy_epoch": 1,
            "tags": ["parent", "leaf-first"],
        },
    }


async def add_removal_member(client: httpx.AsyncClient, team: str, user: str) -> None:
    added: Final = await client.post(
        "/team/member_add", headers=_MASTER, json={"team_id": team, "member": {"role": "user", "user_id": user}}
    )
    assert added.status_code == 200, added.text


async def issue_removal_key(client: httpx.AsyncClient, team: str, user: str, session: str) -> str:
    key: Final = await client.post(
        "/key/generate",
        headers=_MASTER,
        json={**removal_key_policy(team, session), "user_id": user, "key_alias": f"dw-session-{session}"},
    )
    assert key.status_code == 200, key.text
    return TypeAdapter(str).validate_python(_OBJECT.validate_json(key.content)["key"])


@pytest.mark.asyncio
@pytest.mark.parametrize("stream", (False, True), ids=("json", "sse"))
async def test_member_removal_revokes_exact_keys_and_never_restores_them(
    monkeypatch: pytest.MonkeyPatch,
    stream: bool,
) -> None:  # the end-to-end flow spans management, generation, and accounting
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for member removal")

    api_base: Final = "https://synthetic-provider.test/v1"
    provider_calls: Final = list[str]()

    def upstream(request: httpx.Request) -> httpx.Response:
        provider_calls.append(request.url.path)
        sent: Final = _OBJECT.validate_json(request.content)
        assert (sent.get("stream") is True) is stream
        result: Final[JsonObject] = {
            "id": "resp_synthetic_removal",
            "object": "response",
            "model": "gpt-4o",
            "created_at": 10,
            "output": [],
            "status": "completed",
            "usage": {"input_tokens": 3, "output_tokens": 2, "total_tokens": 5},
        }
        if stream:
            frames: Final[tuple[JsonObject, ...]] = (
                {"type": "response.created", "response": {**result, "status": "in_progress", "usage": None}},
                {"type": "response.completed", "response": dict(result)},
            )
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                content=b"".join(b"data: " + _OBJECT.dump_json(frame) + b"\n\n" for frame in frames),
            )
        return httpx.Response(200, json=result)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None, params: Mapping[str, object] | None = None, shared_session: object = None
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": "openai/gpt-4o", "api_base": api_base, "api_key": "synthetic-provider"},
        "model_info": {"id": _MODEL, "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0))
    app: Final = synthetic_app()
    coordination: Final = RedisCache(url=redis_url, namespace=f"test-member-removal-{uuid4().hex}")
    auth_cache: Final = UserApiKeyCache(redis_cache=coordination)

    @asynccontextmanager
    async def close_coordination() -> AsyncGenerator[None, None]:
        try:
            yield
        finally:
            await coordination.disconnect()

    async with (
        close_coordination(),
        native_key_postgres(monkeypatch, "synthetic-master", dict_row, auth_cache=auth_cache) as (connection, _, _),
        Redis.from_url(redis_url, decode_responses=False) as redis,
        handler.client,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_NATIVE_SUBJECT_BINDINGS + _NATIVE_MEMBER_REMOVAL_FIXTURES)
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(
            database,
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
            response_ids=ResponseIDSecurity(SecretStr("synthetic-salt")),
        )
        ledger.ready = True
        app.dependency_overrides[subjects_dep] = lambda: Subjects(database, lambda: _NOW)
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

        async def generate(secret: str) -> httpx.Response:
            return await client.post(
                "/v1/responses",
                headers={"Authorization": f"Bearer {secret}"},
                json={"model": _MODEL, "input": "hello", "max_output_tokens": 8, "stream": stream},
            )

        await add_removal_member(client, "team", "first")
        await add_removal_member(client, "next-team", "first")
        await add_removal_member(client, "team", "other")
        active: Final = await issue_removal_key(client, "team", "first", "active")
        expired: Final = await issue_removal_key(client, "team", "first", "expired")
        other_team: Final = await issue_removal_key(client, "next-team", "first", "other-team")
        other_user: Final = await issue_removal_key(client, "team", "other", "other-user")
        active_hash: Final = fingerprint(active)
        control_hash: Final = fingerprint(other_user)
        mapping_key: Final = f"jwt_key_mapping:sub:{uuid4().hex}"
        await connection.execute(
            'INSERT INTO "LiteLLM_JWTKeyMapping" (id,token,jwt_claim_name,jwt_claim_value,jwt_issuer)'
            " VALUES (%s,%s,%s,%s,%s)",
            (uuid4().hex, active_hash, "sub", mapping_key.rsplit(":", 1)[1], ""),
        )
        for key in (active_hash, control_hash, mapping_key):
            await auth_cache.async_set_cache(key, {"marker": key}, ttl=60)
        assert (await coordination.async_get_cache(active_hash)) is not None  # pyright: ignore[reportUnknownMemberType]  # native RedisCache read has untyped key/options
        await connection.execute(
            "UPDATE \"LiteLLM_VerificationToken\" SET expires=%s AT TIME ZONE 'UTC' WHERE token=%s",
            (_NOW - timedelta(seconds=1), fingerprint(expired)),
        )
        success: Final = await generate(active)
        assert success.status_code == 200, success.text
        if stream:
            assert_stream_events(success, ("response.created", "response.completed"))
        expired_reply: Final = await generate(expired)
        assert expired_reply.status_code == 401
        assert _OBJECT.validate_json(expired_reply.content)["error"] == {
            "message": (
                f"Authentication Error - Expired Key. Key Expiry time {_NOW - timedelta(seconds=1)} "
                f"and current time {_NOW}"
            ),
            "type": "expired_key",
            "param": f"sk-...{fingerprint(expired)[-4:]}",
            "code": "401",
        }
        assert expired not in expired_reply.text and fingerprint(expired) not in expired_reply.text
        assert "x-litellm-call-id" not in expired_reply.headers
        denied: Final = await client.post(
            "/team/member_delete", headers={"Authorization": f"Bearer {active}"}, json=_MEMBER
        )
        assert denied.status_code == 403

        removed: Final = await client.post("/team/member_delete", headers=_MASTER, json=_MEMBER)
        assert removed.status_code == 200, removed.text
        assert active not in removed.text and active_hash not in removed.text
        assert (await coordination.async_get_cache(active_hash)) is None  # pyright: ignore[reportUnknownMemberType]  # native RedisCache read has untyped key/options
        assert (await coordination.async_get_cache(mapping_key)) is None  # pyright: ignore[reportUnknownMemberType]  # native RedisCache read has untyped key/options
        assert (await coordination.async_get_cache(control_hash)) is not None  # pyright: ignore[reportUnknownMemberType]  # native RedisCache read has untyped key/options
        reply: Final = await generate(active)
        assert reply.status_code == 401, reply.text
        assert _OBJECT.validate_json(reply.content) == {
            "error": {
                "message": "Authentication Error, Invalid API key provided.",
                "type": "token_not_found_in_db",
                "param": "key",
                "code": "401",
            }
        }
        assert active not in reply.text and active_hash not in reply.text
        assert "x-litellm-call-id" not in reply.headers
        assert len(provider_calls) == 1
        usage: Final = await connection.execute(
            'SELECT COUNT(*) AS requests,SUM(spend) AS spend,SUM(total_tokens) AS tokens FROM "LiteLLM_SpendLogs"'
        )
        assert await usage.fetchone() == {"requests": 3, "spend": 0.007, "tokens": 5}
        successful_calls: Final = await connection.execute(
            "SELECT litellm_call_id FROM \"LiteLLM_SpendLogs\" WHERE status = 'success'"
        )
        assert await successful_calls.fetchall() == [{"litellm_call_id": success.headers["x-litellm-call-id"]}]
        failures: Final = await connection.execute(
            """
            SELECT api_key, organization_id, "user", team_id, request_tags, spend, total_tokens
            FROM "LiteLLM_SpendLogs" WHERE status = 'failure'
            """
        )
        assert {
            row["api_key"]: (
                row["organization_id"],
                row["user"],
                row["team_id"],
                row["request_tags"],
                row["spend"],
                row["total_tokens"],
            )
            for row in await failures.fetchall()
        } == {
            fingerprint(expired): ("org", "first", "team", [], 0, 0),
            active_hash: ("", "", "", [], 0, 0),
        }
        archived: Final = await connection.execute(
            'SELECT token,expires,team_id,user_id,deleted_by_api_key FROM "LiteLLM_DeletedVerificationToken"'
        )
        assert {
            (
                row["token"],
                row["expires"] < _NOW.replace(tzinfo=None),
                row["team_id"],
                row["user_id"],
                row["deleted_by_api_key"],
            )
            for row in await archived.fetchall()
        } == {
            (fingerprint(active), False, "team", "first", "litellm_proxy_master_key"),
            (fingerprint(expired), True, "team", "first", "litellm_proxy_master_key"),
        }
        associations: Final = await connection.execute(
            'SELECT teams FROM "LiteLLM_UserTable" WHERE user_id=%s', ("first",)
        )
        assert await associations.fetchone() == {"teams": ["next-team"]}
        assert (await generate(other_team)).status_code == 200
        assert (await generate(other_user)).status_code == 200
        repeated: Final = await client.post("/team/member_delete", headers=_MASTER, json=_MEMBER)
        assert repeated.status_code == 400
        assert _OBJECT.validate_json(repeated.content) == {"detail": {"error": "User not found in team"}}
        missing: Final = await client.post(
            "/team/member_delete", headers=_MASTER, json={**_MEMBER, "team_id": "absent"}
        )
        assert missing.status_code == 400
        assert _OBJECT.validate_json(missing.content) == {"detail": {"error": "Team id=absent does not exist in db"}}

        await add_removal_member(client, "team", "first")
        assert (await generate(active)).status_code == 401
        assert (await generate(expired)).status_code == 401
        fresh: Final = await issue_removal_key(client, "team", "first", "active")
        assert fresh != active
        assert (await generate(fresh)).status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("membership", ("membership-only", "legacy-roster", "encoded-roster", "user-association"))
async def test_member_removal_rolls_back_on_failed_archive_and_cleans_old_rows(
    monkeypatch: pytest.MonkeyPatch, membership: str
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for member-removal rollback")
    app: Final = synthetic_app()
    async with (
        native_key_postgres(monkeypatch, "synthetic-master", dict_row) as (connection, _, _),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_NATIVE_SUBJECT_BINDINGS + _NATIVE_MEMBER_REMOVAL_FIXTURES)
        database: Final = SettlementDatabase(connection)
        app.dependency_overrides[subjects_dep] = lambda: Subjects(database, lambda: _NOW)
        await add_removal_member(client, "team", "first")
        key: Final = await issue_removal_key(client, "team", "first", "rollback")
        if membership != "user-association":
            await connection.execute('UPDATE "LiteLLM_UserTable" SET teams=%s WHERE user_id=%s', ([], "first"))
        if membership != "membership-only":
            await connection.execute('DELETE FROM "LiteLLM_TeamMembership"')
        if membership in ("legacy-roster", "encoded-roster"):
            await connection.execute(
                """UPDATE "LiteLLM_TeamTable" SET members=ARRAY['first','other'], admins=ARRAY['first'],
                members_with_roles='[{"user_id":"first","role":"admin"},{"user_id":"other","role":"user"}]'
                WHERE team_id='team';"""
            )
        if membership == "encoded-roster":
            await connection.execute(
                'UPDATE "LiteLLM_TeamTable" SET members_with_roles=to_jsonb(members_with_roles::text) WHERE team_id=%s',
                ("team",),
            )
        await connection.execute(
            'ALTER TABLE "LiteLLM_DeletedVerificationToken" ADD CONSTRAINT reject_archive CHECK (false)'
        )
        with pytest.raises(CheckViolation):
            await client.post("/team/member_delete", headers=_MASTER, json=_MEMBER)
        stored: Final = await connection.execute('SELECT token FROM "LiteLLM_VerificationToken"')
        assert await stored.fetchone() == {"token": fingerprint(key)}
        await connection.execute('ALTER TABLE "LiteLLM_DeletedVerificationToken" DROP CONSTRAINT reject_archive')
        removed: Final = await client.post("/team/member_delete", headers=_MASTER, json=_MEMBER)
        assert removed.status_code == 200, removed.text
        remaining: Final = await connection.execute('SELECT token FROM "LiteLLM_VerificationToken"')
        assert await remaining.fetchall() == []
        if membership in ("legacy-roster", "encoded-roster"):
            roster: Final = await connection.execute(
                'SELECT members,admins,members_with_roles FROM "LiteLLM_TeamTable" WHERE team_id=%s', ("team",)
            )
            assert await roster.fetchone() == {
                "members": ["other"],
                "admins": [],
                "members_with_roles": [{"user_id": "other", "role": "user"}],
            }


async def member_lock_waits(holder: AsyncConnection[DictRow], waiter_pid: int) -> bool:
    lock: Final = await holder.execute("SELECT pg_backend_pid()=ANY(pg_blocking_pids(%s)) AS blocked", (waiter_pid,))
    return await lock.fetchone() != {"blocked": True}


async def share_key_test_schema(holder: AsyncConnection[DictRow], *writers: AsyncConnection[DictRow]) -> None:
    cursor: Final = await holder.execute("SELECT current_schema() AS name")
    row: Final = await cursor.fetchone()
    assert row is not None and isinstance(row["name"], str)
    namespace: Final = sql.Identifier(row["name"])
    for writer in writers:
        await writer.execute(sql.SQL("SET search_path TO {}").format(namespace))


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("binding", "binding_first"),
    (
        pytest.param("issue", True, id="issue-wins"),
        pytest.param("issue", False, id="removal-before-issue"),
        pytest.param("move", True, id="move-wins"),
        pytest.param("move", False, id="removal-before-move"),
        pytest.param("rejoin", False, id="removal-before-rejoin"),
    ),
)
async def test_member_removal_serializes_with_binding(
    monkeypatch: pytest.MonkeyPatch, binding: str, binding_first: bool
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for the binding overlap")
    async with (
        native_key_postgres(monkeypatch, "synthetic-master", dict_row) as (holder, _, _),
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as waiter,
        key_race_client(holder) as first,
        key_race_client(waiter) as second,
    ):
        await share_key_test_schema(holder, waiter)
        await holder.execute(_NATIVE_SUBJECT_BINDINGS)
        await holder.execute(
            """DELETE FROM "LiteLLM_TeamMembership";
               INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id,blocked,models)
               VALUES ('next-team','org',false,ARRAY['synthetic-model']);"""
        )
        await add_removal_member(first, "team", "first")
        await add_removal_member(first, "next-team", "first")
        control: Final = await issue_removal_key(first, "next-team", "first", "overlap-control")
        revoked: Final = await issue_removal_key(first, "team", "first", "overlap") if binding == "rejoin" else None
        pending: Final = await issue_removal_key(first, "next-team", "first", "overlap") if binding == "move" else None
        policy: Final = removal_key_policy("team", "overlap")
        bind: Final[tuple[str, JsonObject]] = (
            ("/team/member_add", {"team_id": "team", "member": {"role": "user", "user_id": "first"}})
            if revoked is not None
            else ("/key/update", {**policy, "key": fingerprint(pending)})
            if pending is not None
            else ("/key/generate", {**policy, "user_id": "first", "key_alias": "dw-session-overlap"})
        )
        remove: Final = ("/team/member_delete", _MEMBER)
        (first_path, first_body), (next_path, next_body) = (bind, remove) if binding_first else (remove, bind)
        responses: Final = list[httpx.Response]()

        async def waiting_request() -> None:
            responses.append(await second.post(next_path, headers=_MASTER, json=next_body))

        async with anyio.create_task_group() as tasks, holder.transaction():
            own_reply: Final = await first.post(first_path, headers=_MASTER, json=first_body)
            assert own_reply.status_code == 200, own_reply.text
            tasks.start_soon(waiting_request)
            with anyio.fail_after(3):
                while await member_lock_waits(holder, waiter.info.backend_pid):
                    await anyio.sleep(0.01)

        (reply,) = responses
        assert reply.status_code == (200 if binding_first or revoked else 404), reply.text
        rows: Final = await holder.execute('SELECT token, team_id FROM "LiteLLM_VerificationToken"')
        archived: Final = await holder.execute('SELECT token, team_id, user_id FROM "LiteLLM_DeletedVerificationToken"')
        expected: Final = ((fingerprint(pending), "next-team"),) if pending and not binding_first else ()
        assert {(row["token"], row["team_id"]) for row in await rows.fetchall()} == {
            (fingerprint(control), "next-team"),
            *expected,
        }
        archives: Final = await archived.fetchall()
        assert [(row["team_id"], row["user_id"]) for row in archives] == (
            [("team", "first")] if binding_first or revoked else []
        )
        if revoked is not None:
            assert archives[0]["token"] == fingerprint(revoked)
            fresh: Final = await issue_removal_key(second, "team", "first", "overlap")
            assert fresh != revoked
            memberships: Final = await holder.execute(
                'SELECT count(*) AS total FROM "LiteLLM_TeamMembership" WHERE team_id=%s AND user_id=%s',
                ("team", "first"),
            )
            assert await memberships.fetchone() == {"total": 1}


_TAG_RACE_FIXTURES: Final = """
INSERT INTO "LiteLLM_OrganizationTable" (organization_id,organization_alias,budget_id,created_by,updated_by)
 VALUES ('other-org','other-org','organization-budget','test','test');
INSERT INTO "LiteLLM_UserTable" (user_id,organization_id) VALUES ('second','other-org');
INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id) VALUES
 ('same-org-team','org'), ('other-org-team','other-org'), ('previous-team','other-org');
INSERT INTO "LiteLLM_TeamMembership" (team_id,user_id) VALUES
 ('same-org-team','first'), ('other-org-team','second'), ('previous-team','second');
INSERT INTO "LiteLLM_TagTable" (tag_name,budget_id,daswork_organization_id) VALUES
 ('a-shared','parent-budget','org'), ('b-shared','parent-budget','org'),
 ('left-only','leaf-budget','org'), ('right-only','leaf-budget','other-org'),
 ('previous-tag','leaf-budget','other-org');
"""


@asynccontextmanager
async def key_race_client(connection: AsyncConnection[DictRow]) -> AsyncGenerator[httpx.AsyncClient]:
    app: Final = synthetic_app()
    app.dependency_overrides[subjects_dep] = lambda: Subjects(SettlementDatabase(connection), lambda: _NOW)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        yield client


def tag_race_policy(org: str, team: str, session: str, tags: Sequence[str]) -> JsonObject:
    base: Final = removal_key_policy(team, session)
    metadata: Final = _OBJECT.validate_python(base["metadata"])
    names: Final[JsonValue] = list(tags)
    return {**base, "organization_id": org, "tags": names, "metadata": {**metadata, "tags": names}}


async def issue_tag_key(client: httpx.AsyncClient, policy: JsonObject, user: str, session: str) -> httpx.Response:
    return await client.post(
        "/key/generate", headers=_MASTER, json={**policy, "user_id": user, "key_alias": f"dw-session-{session}"}
    )


async def issue_key_before_move(client: httpx.AsyncClient, organization: str, user: str) -> str:
    policy: Final = tag_race_policy(organization, "previous-team", "right", ("previous-tag",))
    created: Final = await issue_tag_key(client, policy, user, "right")
    assert created.status_code == 200, created.text
    return TypeAdapter(str).validate_python(_OBJECT.validate_json(created.content)["key"])


async def wait_for_database_blockers(observer: AsyncConnection[DictRow], *pids: int) -> None:
    async def all_blocked() -> bool:
        rows: Final = await observer.execute(
            "SELECT bool_and(cardinality(pg_blocking_pids(pid)) > 0) AS blocked FROM unnest(%s::int[]) AS pid",
            (list(pids),),
        )
        return await rows.fetchone() == {"blocked": True}

    with anyio.fail_after(3):
        while not await all_blocked():
            await anyio.sleep(0.01)


@pytest.mark.asyncio
@pytest.mark.parametrize("same_org", (False, True))
async def test_concurrent_session_keys_respect_existing_tag_owners_on_postgres(
    monkeypatch: pytest.MonkeyPatch, same_org: bool
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for concurrent session Tag checks")
    async with (
        native_key_postgres(monkeypatch, "synthetic-master", dict_row) as (holder, _, _),
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as first,
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as second,
        key_race_client(first) as first_client,
        key_race_client(second) as second_client,
    ):
        await share_key_test_schema(holder, first, second)
        await holder.execute(_NATIVE_SESSION_BINDINGS + _TAG_RACE_FIXTURES)
        other_org, other_team, other_user = (
            ("org", "same-org-team", "first") if same_org else ("other-org", "other-org-team", "second")
        )
        if same_org:
            await holder.execute(
                'UPDATE "LiteLLM_TagTable" SET daswork_organization_id=%s WHERE tag_name=%s', (other_org, "right-only")
            )
        left_tags: Final = ["a-shared", "b-shared", "left-only"]
        right_tags: Final = ["right-only", "b-shared", "a-shared"]
        left_policy: Final = tag_race_policy("org", "team", "left", left_tags)
        right_policy: Final = tag_race_policy(other_org, other_team, "right", right_tags)
        responses: Final = list[httpx.Response]()

        async def left_request() -> None:
            responses.append(await issue_tag_key(first_client, left_policy, "first", "left"))

        async def right_request() -> None:
            responses.append(await issue_tag_key(second_client, right_policy, other_user, "right"))

        async with anyio.create_task_group() as tasks, holder.transaction():
            await holder.execute(
                'SELECT tag_name FROM "LiteLLM_TagTable" WHERE tag_name=%s FOR NO KEY UPDATE', ("a-shared",)
            )
            tasks.start_soon(left_request)
            await wait_for_database_blockers(holder, first.info.backend_pid)
            tasks.start_soon(right_request)
            await wait_for_database_blockers(holder, first.info.backend_pid, second.info.backend_pid)

        assert sorted(response.status_code for response in responses) == ([200, 200] if same_org else [200, 404])
        tags: Final = await holder.execute('SELECT tag_name,daswork_organization_id FROM "LiteLLM_TagTable"')
        owners: Final = {row["tag_name"]: row["daswork_organization_id"] for row in await tags.fetchall()}
        keys: Final = await holder.execute(
            'SELECT token,key_alias,team_id,organization_id,metadata FROM "LiteLLM_VerificationToken"'
        )
        entries: Final = await keys.fetchall()
        (legacy,) = (row for row in entries if row["key_alias"] is None)
        assert legacy["token"] == "key-first" and legacy["team_id"] == "team"
        sessions: Final = tuple(row for row in entries if row["key_alias"] is not None)
        assert len(sessions) == (2 if same_org else 1)
        for row in _JSON_ROWS.validate_python(sessions):
            metadata = _OBJECT.validate_python(row["metadata"])
            names = TypeAdapter(tuple[str, ...]).validate_python(metadata["tags"])
            assert all(owners[name] == row["organization_id"] for name in names)
        assert owners["a-shared"] == owners["b-shared"] == "org"
        assert owners["left-only"] == "org"
        assert owners["right-only"] == other_org


@pytest.mark.asyncio
async def test_session_key_rebind_preserves_identity_without_locking_tag_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for session Key rebind")
    async with (
        native_key_postgres(monkeypatch, "synthetic-master", dict_row) as (holder, _, _),
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as writer,
        key_race_client(writer) as client,
    ):
        await share_key_test_schema(holder, writer)
        await holder.execute(_NATIVE_SESSION_BINDINGS + _TAG_RACE_FIXTURES)
        token: Final = fingerprint(await issue_key_before_move(client, "other-org", "second"))
        query: Final = 'SELECT token,team_id,expires,metadata FROM "LiteLLM_VerificationToken" WHERE key_alias=%s'
        before: Final = await (await holder.execute(query, ("dw-session-right",))).fetchone()
        assert before is not None and before["team_id"] == "previous-team" and before["expires"] is not None
        async with holder.transaction():
            await holder.execute(
                'SELECT tag_name FROM "LiteLLM_TagTable" WHERE tag_name=%s FOR NO KEY UPDATE', ("right-only",)
            )
            with anyio.fail_after(3):
                policy: Final = tag_race_policy("other-org", "other-org-team", "right", ["right-only"])
                updated: Final = await client.post("/key/update", headers=_MASTER, json={**policy, "key": token})
                assert updated.status_code == 200, updated.text
        after: Final = await (await holder.execute(query, ("dw-session-right",))).fetchone()
        assert after is not None and after["token"] == before["token"] == token
        assert after["expires"] == before["expires"] and after["team_id"] == "other-org-team"
        assert after["metadata"]["tags"] == ["right-only"]


@pytest.mark.asyncio
async def test_duplicate_session_alias_preserves_department_tag_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for duplicate session aliases")
    async with (
        native_key_postgres(monkeypatch, "synthetic-master", dict_row) as (holder, _, _),
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as waiter,
        key_race_client(holder) as first,
        key_race_client(waiter) as second,
    ):
        await share_key_test_schema(holder, waiter)
        await holder.execute(_NATIVE_SESSION_BINDINGS + _TAG_RACE_FIXTURES)
        accepted_policy: Final = tag_race_policy("org", "team", "duplicate", ["a-shared", "left-only"])
        duplicate_policy: Final = tag_race_policy("other-org", "other-org-team", "duplicate", ["right-only"])
        responses: Final = list[httpx.Response]()

        async def duplicate_request() -> None:
            responses.append(await issue_tag_key(second, duplicate_policy, "second", "duplicate"))

        async with anyio.create_task_group() as tasks, holder.transaction():
            responses.append(await issue_tag_key(first, accepted_policy, "first", "duplicate"))
            assert responses[0].status_code == 200, responses[0].text
            tasks.start_soon(duplicate_request)
            await wait_for_database_blockers(holder, waiter.info.backend_pid)

        accepted, rejected = responses
        repeated: Final = await issue_tag_key(second, duplicate_policy, "second", "duplicate")
        for response in (rejected, repeated):
            assert response.status_code == 400, response.text
            assert _OBJECT.validate_json(response.content) == {
                "error": {
                    "message": "key_alias_already_exists",
                    "type": "bad_request_error",
                    "code": "400",
                    "param": "key_alias",
                }
            }
        missing_policy: Final = tag_race_policy("other-org", "other-org-team", "missing", ("right-only", "absent"))
        missing: Final = await issue_tag_key(second, missing_policy, "second", "missing")
        assert missing.status_code == 404, missing.text
        assert _OBJECT.validate_json(missing.content) == {
            "error": {"message": "record_not_found", "type": "record_not_found"}
        }
        owners: Final = await holder.execute(
            'SELECT daswork_organization_id FROM "LiteLLM_TagTable" WHERE tag_name=%s', ("right-only",)
        )
        assert await owners.fetchone() == {"daswork_organization_id": "other-org"}
        original: Final = TypeAdapter(str).validate_python(_OBJECT.validate_json(accepted.content)["key"])
        keys: Final = await holder.execute(
            'SELECT token,team_id FROM "LiteLLM_VerificationToken" WHERE key_alias IS NOT NULL'
        )
        assert await keys.fetchall() == [{"token": fingerprint(original), "team_id": "team"}]


_NATIVE_SUBJECT_BINDINGS: Final = """
INSERT INTO "LiteLLM_BudgetTable" (budget_id, max_budget, created_by, updated_by)
VALUES ('organization-budget',3,'test','test'), ('parent-budget',3,'test','test'), ('leaf-budget',3,'test','test');
INSERT INTO "LiteLLM_OrganizationTable" (organization_id,organization_alias,budget_id,created_by,updated_by,models)
VALUES ('org','org','organization-budget','test','test',ARRAY[]::text[]);
INSERT INTO "LiteLLM_UserTable" (user_id,organization_id,max_budget,models)
VALUES ('first','org',3,ARRAY[]::text[]);
INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id,blocked,models)
VALUES ('team','org',false,ARRAY['synthetic-model']);
INSERT INTO "LiteLLM_TeamMembership" (team_id,user_id) VALUES ('team','first');
INSERT INTO "LiteLLM_TagTable" (tag_name,budget_id,daswork_organization_id)
VALUES ('parent','parent-budget','org'), ('leaf-first','leaf-budget','org');
"""
_NATIVE_SESSION_BINDINGS: Final = (
    _NATIVE_SUBJECT_BINDINGS
    + """
INSERT INTO "LiteLLM_VerificationToken" (token,expires,blocked,allowed_routes,organization_id,user_id,team_id,metadata)
VALUES ('key-first','2026-11-26',false,ARRAY['/v1/responses'],'org','first','team',
 '{"dw_contract":"LITELLM_SESSION_V1","dw_session_ref":"test","dw_organization_version":1,
   "dw_policy_epoch":1,"tags":["parent","leaf-first"]}');
"""
)


@pytest.mark.asyncio
async def test_session_key_write_failure_preserves_department_ownership_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app: Final = synthetic_app()

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"database": native}}, receive, send)

    async with (
        native_key_postgres(monkeypatch, "synthetic-master", dict_row) as (connection, native, _),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
    ):
        await connection.execute(_NATIVE_SESSION_BINDINGS)
        await connection.execute(
            """INSERT INTO "LiteLLM_TagTable" (tag_name,budget_id,daswork_organization_id) VALUES
            ('accepted','leaf-budget','org'), ('rebind','leaf-budget','org'), ('unowned','leaf-budget',NULL)"""
        )
        app.dependency_overrides[subjects_dep] = lambda: Subjects(Database(native.prisma.writer_db), lambda: _NOW)
        alias: Final = "dw-session-native-write"
        policy: Final = tag_race_policy("org", "team", "native-write", ("parent", "accepted"))

        async def reject_issuance(request: GenerateKeyRequest) -> Mapping[str, object]:
            assert request.metadata == policy["metadata"]
            assert request.tags is None
            assert request.key is None
            return {"decision": False, "message": "synthetic private policy reason"}

        with monkeypatch.context() as native_policy:
            native_policy.setattr(proxy_server, "user_custom_key_generate", reject_issuance)
            denied: Final = await issue_tag_key(client, policy, "first", "native-write")
        assert denied.status_code == 403
        assert _OBJECT.validate_json(denied.content) == {
            "error": {"message": "key_generation_rejected", "type": "key_generation_rejected"}
        }
        accepted: Final = await connection.execute(
            "SELECT daswork_organization_id FROM \"LiteLLM_TagTable\" WHERE tag_name='accepted'"
        )
        assert await accepted.fetchone() == {"daswork_organization_id": "org"}

        async def edit_hook_copy(request: GenerateKeyRequest) -> Mapping[str, object]:
            monkeypatch.setattr(request, "key", "sk-synthetic-policy-mutation")
            monkeypatch.setattr(request, "soft_budget", 100.0)
            return {"decision": True}

        # Prisma must preserve the product's signed 64-bit limits as well as the JSON object shape.
        rpm: Final = (1 << 63) - 1
        with monkeypatch.context() as native_policy:
            native_policy.setattr(proxy_server, "user_custom_key_generate", edit_hook_copy)
            native_policy.setattr(
                litellm, "default_key_generate_params", {"max_budget": 1.0, "object_permission": {"agents": ["test"]}}
            )
            created: Final = await issue_tag_key(
                client, {**policy, "duration": "37s", "rpm_limit": rpm}, "first", "native-write"
            )
        assert created.status_code == 200, created.text
        body: Final = _OBJECT.validate_json(created.content)
        plain: Final = TypeAdapter(str).validate_python(body["key"])
        assert plain.startswith("sk-") and len(plain) == 46 and plain != "sk-synthetic-policy-mutation"
        token: Final = fingerprint(plain)
        assert body == {
            "key_alias": alias,
            "key": plain,
            "rpm_limit": rpm,
            "tpm_limit": None,
            "max_parallel_requests": None,
        }
        ancillary_rows: Final = await connection.execute(
            'SELECT (SELECT count(*) FROM "LiteLLM_BudgetTable") AS budgets,'
            ' (SELECT count(*) FROM "LiteLLM_ObjectPermissionTable") AS object_permissions'
        )
        assert await ancillary_rows.fetchone() == {"budgets": 3, "object_permissions": 0}

        listed: Final = await client.get("/key/list", headers=_MASTER, params={"key_alias": alias})
        assert listed.status_code == 200, listed.text
        assert _OBJECT.validate_json(listed.content)["keys"] == [token]
        assert plain not in listed.text

        duplicate: Final = tag_race_policy("org", "team", "native-write", ("rebind",))
        rejected: Final = await issue_tag_key(client, duplicate, "first", "native-write")
        assert rejected.status_code == 400, rejected.text
        assert _OBJECT.validate_json(rejected.content) == {
            "error": {
                "message": "key_alias_already_exists",
                "type": "bad_request_error",
                "code": "400",
                "param": "key_alias",
            }
        }
        invalid: Final = tag_race_policy("org", "team", "invalid", ("rebind", "missing"))
        assert (await issue_tag_key(client, invalid, "first", "invalid")).status_code == 404
        unowned: Final = tag_race_policy("org", "team", "unowned", ("unowned",))
        assert (await issue_tag_key(client, unowned, "first", "unowned")).status_code == 404
        collision: Final = tag_race_policy("org", "team", "fingerprint-collision", ("rebind",))

        def repeated_token(*, entropy_bytes: int) -> str:
            assert entropy_bytes == 32
            return plain

        with monkeypatch.context() as token_source:
            token_source.setattr(
                "litellm.proxy.management_endpoints.key_management_endpoints._generate_virtual_key", repeated_token
            )
            reused: Final = await issue_tag_key(client, collision, "first", "fingerprint-collision")
        assert reused.status_code == 409
        assert _OBJECT.validate_json(reused.content) == {
            "error": {"message": "subject_conflict", "type": "subject_conflict"}
        }
        await connection.execute(
            'ALTER TABLE "LiteLLM_VerificationToken" ADD CONSTRAINT reject_blocked_key CHECK (blocked IS NOT TRUE)'
        )
        rejected_policy: Final = tag_race_policy("org", "team", "blocked-write", ("rebind",))
        failed_create: Final = await issue_tag_key(
            client, {**rejected_policy, "blocked": True}, "first", "blocked-write"
        )
        assert failed_create.status_code == 503, failed_create.text
        failed_update: Final = await client.post(
            "/key/update", headers=_MASTER, json={**duplicate, "key": token, "blocked": True, "rpm_limit": None}
        )
        assert failed_update.status_code == 503, failed_update.text
        tags: Final = await connection.execute(
            """SELECT tag_name,daswork_organization_id FROM "LiteLLM_TagTable"
            WHERE tag_name IN ('accepted','rebind','unowned') ORDER BY tag_name"""
        )
        assert await tags.fetchall() == [
            {"tag_name": "accepted", "daswork_organization_id": "org"},
            {"tag_name": "rebind", "daswork_organization_id": "org"},
            {"tag_name": "unowned", "daswork_organization_id": None},
        ]
        keys: Final = await connection.execute(
            "SELECT token,key_alias,expires,metadata,rpm_limit,settings_updated_at,max_budget,budget_id,object_permission_id "
            'FROM "LiteLLM_VerificationToken" WHERE key_alias IS NOT NULL'
        )
        assert await keys.fetchall() == [
            {
                "token": token,
                "key_alias": alias,
                "expires": (_NOW + timedelta(seconds=37)).replace(tzinfo=None),
                "metadata": policy["metadata"],
                "rpm_limit": rpm,
                "settings_updated_at": None,
                "max_budget": None,
                "budget_id": None,
                "object_permission_id": None,
            }
        ]


@pytest.mark.asyncio
async def test_master_key_updates_preserve_omitted_limits_and_session_on_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app: Final = synthetic_app(clock=lambda: _NOW)
    master_key: Final = "synthetic-master"
    master: Final = {"Authorization": f"Bearer {master_key}"}
    plain: Final = "sk-synthetic-update"
    key: Final = fingerprint(plain)
    ordinary_key: Final = fingerprint("sk-synthetic-ordinary")
    alias: Final = "dw-session-test"
    monkeypatch.setattr(proxy_server, "llm_router", None)

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"database": native}}, receive, send)

    async with (
        native_key_postgres(monkeypatch, master_key, dict_row) as (connection, native, cache),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
    ):
        await connection.execute(_NATIVE_SESSION_BINDINGS)
        await connection.execute(
            """UPDATE "LiteLLM_VerificationToken" SET token=%s,key_alias=%s,rpm_limit=7,tpm_limit=19,
               max_parallel_requests=3,models=ARRAY['all-team-models'],allowed_routes=ARRAY['/v1/responses','/responses']
               WHERE token='key-first' """,
            (key, alias),
        )
        await connection.execute(
            """INSERT INTO "LiteLLM_VerificationToken" (token,organization_id,user_id,team_id,metadata)
               VALUES (%s,'org','first','team','{"dw_session_ref":"test"}')""",
            (ordinary_key,),
        )
        await connection.execute(
            """INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id,blocked,models)
                   VALUES ('next-team','org',false,ARRAY['synthetic-model']);
               INSERT INTO "LiteLLM_TeamMembership" (team_id,user_id) VALUES ('next-team','first');"""
        )
        database: Final = Database(native.prisma.writer_db)
        app.dependency_overrides[subjects_dep] = lambda: Subjects(database, lambda: _NOW)

        async def stored() -> JsonObject:
            response: Final = await client.get(
                "/key/list", headers=master, params={"key_alias": alias, "return_full_object": "true"}
            )
            assert response.status_code == 200, response.text
            (row,) = _JSON_ROWS.validate_python(_OBJECT.validate_json(response.content)["keys"])
            return row

        async def update(fields: JsonObject, status: int = 200) -> JsonObject:
            response: Final = await client.post("/key/update", headers=master, json={"key": key, **fields})
            assert response.status_code == status, response.text
            assert plain not in response.text
            return _OBJECT.validate_json(response.content)

        original: Final = await stored()
        for projection in ({"key_alias": alias}, {"key_alias": alias, "return_full_object": "false"}):
            reduced = await client.get("/key/list", headers=master, params=projection)
            assert reduced.status_code == 200, reduced.text
            assert plain not in reduced.text
            assert _OBJECT.validate_json(reduced.content) == {
                "keys": [key],
                "total_count": 1,
                "total_pages": 1,
                "current_page": 1,
            }
        denied_projection: Final = await client.get(
            "/key/list", headers={"Authorization": f"Bearer {plain}"}, params={"key_alias": alias}
        )
        assert denied_projection.status_code == 403
        changed: Final = {"rpm_limit": None, "tpm_limit": 19, "max_parallel_requests": -1}
        metadata: Final = _OBJECT.validate_python(original["metadata"])

        async def after_native_read(request: UpdateKeyRequest) -> Mapping[str, object]:
            assert request.key == key
            if request.rpm_limit == 77:
                return {"decision": False, "message": "synthetic internal policy reason"}
            monkeypatch.setattr(request, "soft_budget", 1.0)
            await connection.execute(
                "UPDATE \"LiteLLM_VerificationToken\" SET metadata=jsonb_set(metadata, '{test_revision}', 'true')"
                " WHERE token=%s",
                (key,),
            )
            return {"decision": True}

        await cache.async_set_cache(key=key, value={"token": key}, local_only=True)
        with monkeypatch.context() as native_policy:
            native_policy.setattr(proxy_server, "user_custom_key_update", after_native_read)
            assert await update({"rpm_limit": 77}, 403) == {
                "error": {"message": "key_update_rejected", "type": "key_update_rejected"}
            }
            assert await stored() == original
            assert await cache.async_get_cache(key=key, local_only=True) is not None
            assert await update({"rpm_limit": None, "max_parallel_requests": -1}) == {"key": key, **changed}
        assert await cache.async_get_cache(key=key, local_only=True) is None
        current: Final = await stored()
        timestamp: Final = TypeAdapter(datetime)
        assert timestamp.validate_python(current["updated_at"]) >= timestamp.validate_python(original["updated_at"])
        assert original["settings_updated_at"] is None
        updated_setting: Final = timestamp.validate_python(current["settings_updated_at"])
        assert current == {
            **original,
            **changed,
            "metadata": {**metadata, "test_revision": True},
            "updated_at": current["updated_at"],
            "settings_updated_at": current["settings_updated_at"],
        }

        policy: Final[JsonObject] = {
            "organization_id": original["org_id"],
            "team_id": "next-team",
            "models": original["models"],
            "allowed_routes": original["allowed_routes"],
            "blocked": True,
            "tags": metadata["tags"],
            "metadata": {**metadata, "dw_policy_epoch": 2},
        }

        async def reject_binding(request: UpdateKeyRequest) -> Mapping[str, object]:
            assert request.team_id == "next-team"
            assert request.metadata == policy["metadata"]
            return {"decision": False, "message": "synthetic binding policy"}

        async def change_stored_binding_after_read(_request: UpdateKeyRequest) -> Mapping[str, object]:
            await connection.execute(
                """UPDATE "LiteLLM_VerificationToken"
                SET metadata=metadata || '{"service_account_id":"retained"}'::jsonb,
                    allowed_routes=ARRAY['/responses']
                WHERE token=%s""",
                (key,),
            )
            return {"decision": True}

        await cache.async_set_cache(key=key, value={"token": key}, local_only=True)
        with monkeypatch.context() as native_policy:
            native_policy.setattr(proxy_server, "user_custom_key_update", reject_binding)
            assert await update({**policy, "tpm_limit": 21}, 403) == {
                "error": {"message": "key_update_rejected", "type": "key_update_rejected"}
            }
            assert await stored() == current
            assert await cache.async_get_cache(key=key, local_only=True) is not None
        with monkeypatch.context() as native_policy:
            native_policy.setattr(proxy_server, "user_custom_key_update", change_stored_binding_after_read)
            assert await update({**policy, "tpm_limit": 21}) == {"key": key, **changed, "tpm_limit": 21}
        assert await cache.async_get_cache(key=key, local_only=True) is None
        rebound: Final = await stored()
        assert timestamp.validate_python(rebound["updated_at"]) >= timestamp.validate_python(current["updated_at"])
        assert timestamp.validate_python(rebound["settings_updated_at"]) >= updated_setting
        expected: Final = {
            **original,
            **changed,
            "tpm_limit": 21,
            "team_id": "next-team",
            "blocked": True,
            "metadata": {**_OBJECT.validate_python(policy["metadata"]), "service_account_id": "retained"},
            "updated_at": rebound["updated_at"],
            "settings_updated_at": rebound["settings_updated_at"],
        }
        assert rebound == expected

        await update({}, 400)
        await update({"tpm_limit": 1, "blocked": False}, 400)
        await update({"tpm_limit": 1, "unknown": 2}, 400)
        await update({**policy, "tags": ["other"], "tpm_limit": 1}, 400)
        await update({"rpm_limit": -1}, 422)
        await update({**policy, "tpm_limit": -1}, 422)
        await update({"max_parallel_requests": 1.5}, 422)
        missing: Final = {
            "error": {"message": "record_not_found", "type": "not_found_error", "code": "404", "param": None}
        }
        assert await update({"key": fingerprint("missing"), "tpm_limit": 1}, 404) == missing
        assert await update({"key": ordinary_key, "tpm_limit": 1}, 404) == missing
        assert await update({**policy, "key": ordinary_key}, 404) == missing
        assert await update({**policy, "team_id": "absent-team"}, 404) == missing
        denied: Final = await client.post(
            "/key/update", headers={"Authorization": f"Bearer {plain}"}, json={"key": key, "tpm_limit": 1}
        )
        assert denied.status_code == 403
        assert await stored() == expected


@pytest.mark.asyncio
@pytest.mark.parametrize("imported", (False, True), ids=("created", "imported"))
async def test_session_key_rpm_applies_to_both_responses_aliases(
    monkeypatch: pytest.MonkeyPatch, imported: bool
) -> None:
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("Redis is required for session Key RPM")

    upstream_calls: Final = list[str]()

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            litellm_call_id: str,
            **options: object,  # kwargs-ok: matches provider routing
        ) -> SyntheticResponse:
            upstream_calls.append(litellm_call_id)
            return SyntheticResponse(status="completed", usage={"input_tokens": 3, "output_tokens": 2})

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    monkeypatch.setenv("LITELLM_RATE_LIMIT_WINDOW_SIZE", "60")
    coordination: Final = RedisCache(url=redis_url, namespace=f"test-key-rpm-{uuid4().hex}")
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(InternalUsageCache(DualCache(redis_cache=coordination)))
    app: Final = synthetic_app()
    master_key: Final = "synthetic-master"

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"rate_limiter": limiter}}, receive, send)

    try:
        async with (
            native_key_postgres(monkeypatch, master_key, dict_row) as (connection, native, _),
            Redis.from_url(redis_url, decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
        ):
            await connection.execute(_NATIVE_SESSION_BINDINGS)
            database: Final = SettlementDatabase(connection)
            ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
            app.dependency_overrides[subjects_dep] = lambda: Subjects(Database(native.prisma.writer_db), lambda: _NOW)

            master: Final = {"authorization": f"Bearer {master_key}"}
            alias: Final = "dw-session-test"
            metadata: Final = {
                "dw_contract": "LITELLM_SESSION_V1",
                "dw_session_ref": "test",
                "dw_organization_version": 1,
                "dw_policy_epoch": 1,
                "tags": ["parent", "leaf-first"],
            }
            paths: Final = ("/v1/responses", "/responses")
            policy: Final = {
                "organization_id": "org",
                "team_id": "team",
                "models": ["all-team-models"],
                "blocked": False,
                "allowed_routes": paths,
                "metadata": metadata,
                "tags": metadata["tags"],
            }
            creation: Final = {**policy, "user_id": "first", "key_alias": alias}
            imported_key: Final = f"sk-{uuid4().hex}"

            async def infer(secret: str, path: str, *, stream: bool = False) -> httpx.Response:
                return await client.post(
                    path,
                    headers={"authorization": f"Bearer {secret}"},
                    json={"model": _MODEL, "input": "hello", "max_output_tokens": 8, "stream": stream},
                )

            async def read_key() -> JsonObject:
                result: Final = await client.get(
                    "/key/list", headers=master, params={"key_alias": alias, "return_full_object": "true"}
                )
                assert result.status_code == 200, result.text
                (record,) = _JSON_ROWS.validate_python(_OBJECT.validate_json(result.content)["keys"])
                return record

            async def limited_key() -> str:
                if imported:
                    await connection.execute(
                        """UPDATE "LiteLLM_VerificationToken" SET token=%s,key_alias=%s,rpm_limit=1,
                           models=ARRAY['all-team-models'],
                           allowed_routes=ARRAY['/v1/responses','/responses'] WHERE token='key-first' """,
                        (fingerprint(imported_key), alias),
                    )
                    return imported_key
                created: Final = await client.post("/key/generate", headers=master, json={**creation, "rpm_limit": 1})
                assert created.status_code == 200, created.text
                generated: Final = _OBJECT.validate_json(created.content)
                assert generated["rpm_limit"] == 1
                generated_key: Final = generated["key"]
                assert isinstance(generated_key, str)
                return generated_key

            secret: Final = await limited_key()
            success: Final = await infer(secret, paths[0])
            denied: Final = await infer(secret, paths[1], stream=True)
            assert (success.status_code, denied.status_code, len(upstream_calls)) == (200, 429, 1)
            assert success.headers["x-ratelimit-api_key-limit-requests"] == "1"
            assert success.headers["x-ratelimit-api_key-remaining-requests"] == "0"
            assert denied.headers["retry-after"] == "60"
            assert denied.headers["rate_limit_type"] == "requests"
            reset_at: Final = datetime.strptime(denied.headers["reset_at"], "%Y-%m-%d %H:%M:%S UTC").replace(tzinfo=UTC)
            assert abs((reset_at - datetime.now(UTC)).total_seconds() - 60) <= 5
            error: Final = _OBJECT.validate_python(_OBJECT.validate_json(denied.content)["error"])
            assert (error["type"], error["code"], error["param"]) == ("throttling_error", "429", None)
            assert isinstance(error["message"], str)
            assert error["message"].startswith(
                "Rate limit exceeded for api_key: [REDACTED]. Limit type: requests. Current limit: 1, Remaining: 0."
            )
            assert secret not in denied.text and fingerprint(secret) not in denied.text

            log: Final = await connection.execute(
                """SELECT litellm_call_id,status,spend,prompt_tokens,completion_tokens,
                          metadata #>> '{error_information,error_class}' AS error_class FROM "LiteLLM_SpendLogs"
                """
            )
            assert {
                row["litellm_call_id"]: (
                    row["status"],
                    row["spend"],
                    row["prompt_tokens"],
                    row["completion_tokens"],
                    row["error_class"],
                )
                for row in await log.fetchall()
            } == {
                success.headers["x-litellm-call-id"]: ("success", 0.007, 3, 2, None),
                denied.headers["x-litellm-call-id"]: ("failure", 0, 0, 0, "ProxyRateLimitError"),
            }
            original: Final = await read_key()
            assert original["rpm_limit"] == 1
            update: Final = {**policy, "key": fingerprint(secret)}
            timestamp: Final = TypeAdapter(datetime)

            async def change_limit(fields: JsonObject, expected_limit: int | None, expected_status: int) -> None:
                written: Final = await client.post("/key/update", headers=master, json={**update, **fields})
                assert written.status_code == 200, written.text
                current: Final = await read_key()
                assert timestamp.validate_python(current["updated_at"]) >= timestamp.validate_python(
                    original["updated_at"]
                )
                assert current["settings_updated_at"] is not None
                assert current == {
                    **original,
                    "rpm_limit": expected_limit,
                    "updated_at": current["updated_at"],
                    "settings_updated_at": current["settings_updated_at"],
                }
                reply: Final = await infer(secret, paths[0])
                assert reply.status_code == expected_status, reply.text

            await change_limit({"rpm_limit": 2}, 2, 429)
            await change_limit({}, 2, 429)
            await change_limit({"rpm_limit": None}, None, 200)
            assert (await infer(secret, paths[1])).status_code == 200

            control: Final = await client.post(
                "/key/generate",
                headers=master,
                json={
                    **creation,
                    "key_alias": "dw-session-control",
                    "metadata": {**metadata, "dw_session_ref": "control"},
                },
            )
            assert control.status_code == 200, control.text
            control_key: Final = _OBJECT.validate_json(control.content)["key"]
            assert isinstance(control_key, str)

            async def unrestricted(path: str) -> None:
                reply: Final = await infer(control_key, path)
                assert reply.status_code == 200, reply.text
                assert "x-ratelimit-api_key-limit-requests" not in reply.headers

            await unrestricted(paths[0])
            await unrestricted(paths[1])
            if not imported:
                denied_write: Final = await client.post(
                    "/key/update",
                    headers={"authorization": f"Bearer {secret}"},
                    json={**update, "rpm_limit": 0},
                )
                assert denied_write.status_code == 403
                negative: Final = await client.post("/key/generate", headers=master, json={**creation, "rpm_limit": -1})
                assert negative.status_code == 422
                zero: Final = await client.post(
                    "/key/generate",
                    headers=master,
                    json={
                        **creation,
                        "rpm_limit": 0,
                        "key_alias": "dw-session-zero",
                        "metadata": {**metadata, "dw_session_ref": "zero"},
                    },
                )
                assert zero.status_code == 200, zero.text
                zero_body: Final = _OBJECT.validate_json(zero.content)
                zero_key: Final = zero_body["key"]
                assert zero_body["rpm_limit"] == 0 and isinstance(zero_key, str)
                zero_first: Final = await infer(zero_key, paths[0])
                zero_second: Final = await infer(zero_key, paths[1])
                assert (zero_first.status_code, zero_second.status_code) == (429, 429)
            assert len(upstream_calls) == 5
            assert not ledger.active and not ledger.reserved and not ledger.undelivered
    finally:
        await coordination.disconnect()


def verify_scoped_rate_limit_headers(
    replies: Sequence[httpx.Response],
    rate_type: Literal["requests", "tokens"],
    limits: Sequence[tuple[str, int | None]],
) -> None:
    for scope, limit in limits:
        if limit is None:
            continue
        assert replies[0].headers[f"x-ratelimit-{scope}-limit-{rate_type}"] == str(limit)
        assert replies[0].headers[f"x-ratelimit-{scope}-remaining-{rate_type}"] == str(
            limit - (1 if rate_type == "requests" else 21)
        )
    for reply in replies:
        if reply.status_code != 429:
            continue
        assert (reply.headers["rate_limit_type"], reply.headers["retry-after"]) == (rate_type, "60")
        reset_at = datetime.strptime(reply.headers["reset_at"], "%Y-%m-%d %H:%M:%S UTC").replace(tzinfo=UTC)
        assert abs((reset_at - datetime.now(UTC)).total_seconds() - 60) <= 5
        assert all(
            f"x-ratelimit-{scope}-limit-{rate_type}" not in reply.headers for scope in ("api_key", "user", "team")
        )
        assert {
            key: value
            for key, value in _OBJECT.validate_python(_OBJECT.validate_json(reply.content)["error"]).items()
            if key != "message"
        } == {"type": "throttling_error", "code": "429", "param": None}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("rate_type", "team_limit", "user_limit", "key_limit", "expected"),
    (
        pytest.param("requests", 1, None, None, (200, 429, 200, 200), id="team-rpm"),
        pytest.param("requests", None, 1, None, (200, 429, 429, 200), id="user-rpm"),
        pytest.param("requests", 4, 2, 1, (200, 429, 429, 429, 200), id="combined-rpm"),
        pytest.param("tokens", 30, None, None, (200, 429, 200, 200), id="team-tpm"),
        pytest.param("tokens", None, 30, None, (200, 429, 429, 200), id="user-tpm"),
        pytest.param("tokens", 30, 100, 100, (200, 429, 200, 200, 503, 200), id="combined-tpm"),
    ),
)
async def test_session_scoped_rate_limits_apply_to_both_responses_aliases(
    monkeypatch: pytest.MonkeyPatch,
    rate_type: Literal["requests", "tokens"],
    team_limit: int | None,
    user_limit: int | None,
    key_limit: int | None,
    expected: tuple[int, ...],
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for scoped session limits")

    upstream_calls: Final = list[str]()
    usage: Final[JsonObject] = {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23}

    async def completed_stream() -> AsyncGenerator[SyntheticEvent, None]:
        yield SyntheticEvent(
            type="response.completed", response={"id": "resp_test", "status": "completed", "usage": dict(usage)}
        )

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            input: JsonValue,
            litellm_call_id: str,
            stream: bool,
            **options: object,  # kwargs-ok: matches provider routing
        ) -> SyntheticResponse | AsyncGenerator[SyntheticEvent, None]:
            upstream_calls.append(litellm_call_id)
            if input == "scope-token-failure!":
                raise PublicError(503, "synthetic_provider_unavailable")
            if rate_type == "tokens":
                metadata: Final = _OBJECT.validate_python(options["litellm_metadata"])
                await limiter.async_log_success_event(  # pyright: ignore[reportUnknownMemberType]  # OSS callback parameters are untyped
                    {
                        "litellm_call_id": litellm_call_id,
                        "litellm_params": {"litellm_metadata": options["litellm_metadata"]},
                        "standard_logging_object": {
                            "metadata": {"user_api_key_team_id": metadata["user_api_key_team_id"]}
                        },
                        "combined_usage_object": measured(20, 3).usage,
                    },
                    None,
                    _NOW,
                    _NOW,
                )
            return completed_stream() if stream else SyntheticResponse(status="completed", usage=usage)

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    monkeypatch.setenv("LITELLM_RATE_LIMIT_WINDOW_SIZE", "60")
    monkeypatch.setenv("LITELLM_TPM_TOKEN_RESERVATION_ENABLED", "true")
    coordination: Final = RedisCache(url=redis_url, namespace=f"test-session-limit-{uuid4().hex}")
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(InternalUsageCache(DualCache(redis_cache=coordination)))
    app: Final = synthetic_app()

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"rate_limiter": limiter}}, receive, send)

    secrets: Final = ("scope-first", "scope-second", "scope-third", "scope-fourth")
    users: Final = ("first", "first", "first", "second")
    teams: Final = ("team", "team", "second-team", "second-team")
    try:
        async with (
            await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
            Redis.from_url(redis_url, decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
        ):
            await connection.execute(_SETTLEMENT_TABLES)
            await connection.execute(_SETTLEMENT_BINDINGS)
            await connection.execute(
                """INSERT INTO "LiteLLM_UserTable" (user_id,organization_id,max_budget) VALUES ('second','org',3);
                   INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id,blocked,models)
                       VALUES ('second-team','org',false,ARRAY['synthetic-model']);
                   INSERT INTO "LiteLLM_TeamMembership" VALUES
                       ('second-team','first',ARRAY[]::text[]), ('second-team','second',ARRAY[]::text[]);"""
            )
            capped_keys: Final = tuple(map(fingerprint, secrets[:1] if rate_type == "requests" else secrets[:2]))
            await connection.execute(
                'UPDATE "LiteLLM_TeamTable" SET rpm_limit=%s,tpm_limit=%s WHERE team_id=%s',
                (team_limit, None, teams[0]) if rate_type == "requests" else (None, team_limit, teams[0]),
            )
            await connection.execute(
                'UPDATE "LiteLLM_UserTable" SET rpm_limit=%s,tpm_limit=%s WHERE user_id=%s',
                (user_limit, None, users[0]) if rate_type == "requests" else (None, user_limit, users[0]),
            )
            await connection.execute(
                """INSERT INTO "LiteLLM_VerificationToken"
                       (token,expires,blocked,allowed_routes,organization_id,user_id,team_id,metadata,rpm_limit,tpm_limit)
                   SELECT session.token,source.expires,false,ARRAY['/responses','/v1/responses'],'org',
                       session.user_id,session.team_id,source.metadata,
                       CASE WHEN session.token=ANY(%s) THEN %s::bigint END,
                       CASE WHEN session.token=ANY(%s) THEN %s::bigint END
                   FROM unnest(%s::text[],%s::text[],%s::text[]) AS session(token,user_id,team_id)
                   CROSS JOIN "LiteLLM_VerificationToken" AS source WHERE source.token='key-first'""",
                (
                    list(capped_keys),
                    key_limit if rate_type == "requests" else None,
                    list(capped_keys),
                    key_limit if rate_type == "tokens" else None,
                    list(map(fingerprint, secrets)),
                    list(users),
                    list(teams),
                ),
            )
            ledger: Final = Ledger(SettlementDatabase(connection), redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

            async def infer(index: int, stream: bool, input_text: str = "scope-token-request!") -> httpx.Response:
                return await client.post(
                    "/v1/responses" if stream else "/responses",
                    headers={"authorization": f"Bearer {secrets[index]}"},
                    json={"model": _MODEL, "input": input_text, "max_output_tokens": 16, "stream": stream},
                )

            if rate_type == "tokens":
                forged: Final = await client.post(
                    "/responses",
                    headers={"authorization": f"Bearer {secrets[0]}"},
                    json={
                        "model": _MODEL,
                        "input": "hello",
                        "metadata": {"user_api_key_tpm_settlement_owner": "external"},
                    },
                )
                assert forged.status_code == 400
                assert _OBJECT.validate_json(forged.content)["error"] == {
                    "message": "NATIVE_SESSION_ATTRIBUTION_INVALID",
                    "type": "daswork_policy_rejected",
                }

            def token_key(scope: str, identity: str) -> str:
                return coordination.check_and_fix_namespace(limiter.create_rate_limit_keys(scope, identity, "tokens"))

            sequence: Final = (
                ((0, False), (0, True), (1, False), (2, True), (3, True))
                if rate_type == "requests" and key_limit is not None
                else ((0, False), (1, True), (2, False), (3, True))
            )
            initial: Final = tuple([await infer(index, stream) for index, stream in sequence])

            async def verify_token_counters() -> None:
                assert await redis.mget(
                    token_key("team", teams[0]),
                    token_key("team", teams[2]),
                    token_key("user", users[0]),
                    token_key("user", users[3]),
                ) == ([b"23", b"23", b"23", b"23"] if team_limit is None else [b"23", b"46", b"46", b"23"])
                assert await redis.mget(*(token_key("api_key", fingerprint(secret)) for secret in secrets)) == (
                    [b"23", None, None, b"23"] if team_limit is None else [b"23", None, b"23", b"23"]
                )
                rolled_back_key_window: Final = coordination.check_and_fix_namespace(
                    f"{{api_key:{fingerprint(secrets[1])}}}:window"
                )
                assert await redis.get(rolled_back_key_window) is None
                assert "x-ratelimit-team-limit-tokens" not in initial[-1].headers

            async def verify_refund() -> tuple[httpx.Response, httpx.Response]:
                guarded_counters: Final = (
                    token_key("api_key", fingerprint(secrets[0])),
                    token_key("user", users[0]),
                    token_key("team", teams[0]),
                )
                await connection.execute('UPDATE "LiteLLM_TeamTable" SET tpm_limit=45 WHERE team_id=%s', (teams[0],))
                failure: Final = await infer(0, False, "scope-token-failure!")
                assert await redis.mget(guarded_counters) == [b"23", b"46", b"23"]
                recovered: Final = await infer(0, False)
                assert await redis.mget(guarded_counters) == [b"46", b"69", b"46"]
                return failure, recovered

            if rate_type == "tokens":
                await verify_token_counters()
            trailing: Final = await verify_refund() if rate_type == "tokens" and key_limit is not None else ()
            replies: Final = initial + trailing
            assert tuple(reply.status_code for reply in replies) == expected
            assert upstream_calls == [
                reply.headers["x-litellm-call-id"] for reply in replies if reply.status_code != 429
            ]
            assert "response.completed" in initial[-1].text

            verify_scoped_rate_limit_headers(
                replies, rate_type, (("api_key", key_limit), ("user", user_limit), ("team", team_limit))
            )

            stored: Final = await connection.execute(
                """SELECT litellm_call_id,status,spend,prompt_tokens,completion_tokens,
                          metadata #>> '{error_information,error_code}' AS code FROM "LiteLLM_SpendLogs"
                """
            )
            assert {
                row["litellm_call_id"]: (
                    row["status"],
                    row["spend"],
                    row["prompt_tokens"],
                    row["completion_tokens"],
                    row["code"],
                )
                for row in await stored.fetchall()
            } == {
                reply.headers["x-litellm-call-id"]: ("success", 0.026, 20, 3, None)
                if reply.status_code == 200
                else ("failure", 0, 0, 0, str(reply.status_code))
                for reply in replies
            }
            assert not ledger.active and not ledger.reserved and not ledger.undelivered
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize(("limit_field", "high", "low"), (("rpm_limit", 30, 1), ("tpm_limit", 480, 30)))
async def test_team_rate_limit_update_reuses_the_original_hot_key_value_once(
    monkeypatch: pytest.MonkeyPatch, limit_field: str, high: int, low: int
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for Team limit updates")

    sends: Final = list[str]()

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            litellm_call_id: str,
            **options: object,  # kwargs-ok: matches provider routing
        ) -> SyntheticResponse:
            sends.append(litellm_call_id)
            return SyntheticResponse(status="completed", usage={"input_tokens": 20, "output_tokens": 3})

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    monkeypatch.setenv("LITELLM_RATE_LIMIT_WINDOW_SIZE", "60")
    monkeypatch.setenv("LITELLM_TPM_TOKEN_RESERVATION_ENABLED", "true")
    coordination: Final = RedisCache(url=redis_url, namespace=f"test-team-limit-update-{uuid4().hex}")
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(InternalUsageCache(DualCache(redis_cache=coordination)))
    proxy_logging: Final = ProxyLogging(UserApiKeyCache())
    app: Final = synthetic_app()

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"rate_limiter": limiter, "proxy_logging": proxy_logging}}, receive, send)

    try:
        async with (
            await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
            Redis.from_url(redis_url, decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
        ):
            await connection.execute(_SETTLEMENT_TABLES)
            await connection.execute(_SETTLEMENT_BINDINGS)
            await connection.execute(
                """INSERT INTO "LiteLLM_VerificationToken"
                       (token,expires,blocked,allowed_routes,organization_id,user_id,team_id,metadata)
                   SELECT session.token,source.expires,false,ARRAY['/responses','/v1/responses'],
                       source.organization_id,source.user_id,source.team_id,source.metadata
                   FROM unnest(%s::text[]) AS session(token)
                   CROSS JOIN "LiteLLM_VerificationToken" AS source WHERE source.token='key-first'""",
                ([fingerprint("hot-team-key"), fingerprint("cold-team-key")],),
            )
            database: Final = SettlementDatabase(connection)
            ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
            app.dependency_overrides[subjects_dep] = lambda: Subjects(database, lambda: _NOW)

            async def update(fields: JsonObject, expected: int) -> None:
                response: Final = await client.post(
                    "/team/update",
                    headers={"authorization": "Bearer synthetic-master"},
                    json={"team_id": "team", **fields},
                )
                assert response.status_code == 200, response.text
                assert _OBJECT.validate_python(_OBJECT.validate_json(response.content)["data"])[limit_field] == expected

            async def infer(key: str, path: str) -> httpx.Response:
                return await client.post(
                    path,
                    headers={"authorization": f"Bearer {key}"},
                    json={"model": _MODEL, "input": "scope-token-request!", "max_output_tokens": 16},
                )

            await update({limit_field: high}, high)
            warm: Final = await infer("hot-team-key", "/responses")
            await update({limit_field: low}, low)
            first: Final = await infer("hot-team-key", "/v1/responses")
            current: Final = await infer("hot-team-key", "/responses")
            await update({"blocked": False}, low)
            # A cold Key uses the persisted limit even when it is first after a Team write.
            cold: Final = await infer("cold-team-key", "/v1/responses")
            after_cold: Final = await infer("hot-team-key", "/responses")
            await update({"blocked": False}, low)
            original: Final = await infer("hot-team-key", "/v1/responses")
            denied: Final = await infer("hot-team-key", "/responses")
            replies: Final = (warm, first, current, cold, after_cold, original, denied)
            assert tuple(reply.status_code for reply in replies) == (200, 200, 429, 429, 429, 200, 429)
            assert sends == [reply.headers["x-litellm-call-id"] for reply in (warm, first, original)]

            stored: Final = await connection.execute(
                'SELECT litellm_call_id,team_id,status,spend,total_tokens FROM "LiteLLM_SpendLogs"'
            )
            assert {
                row["litellm_call_id"]: (row["team_id"], row["status"], row["spend"], row["total_tokens"])
                for row in await stored.fetchall()
            } == {
                reply.headers["x-litellm-call-id"]: ("team", "success", 0.026, 23)
                if reply.status_code == 200
                else ("team", "failure", 0, 0)
                for reply in replies
            }
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("limit_field", "tpm_reservation_enabled"),
    (
        ("rpm_limit", True),
        ("team_rpm_limit", True),
        ("user_rpm_limit", True),
        ("tpm_limit", True),
        ("team_tpm_limit", True),
        ("user_tpm_limit", True),
        ("tpm_limit", False),
        ("max_parallel_requests", True),
    ),
)
@pytest.mark.parametrize("failure", ("script_error", "invalid_reply", "cancelled"))
async def test_session_limits_release_budget_when_counter_is_unverified(
    monkeypatch: pytest.MonkeyPatch, failure: str, limit_field: str, tpm_reservation_enabled: bool
) -> None:
    class LimitedDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {**super().snapshot(token, window), limit_field: 1}

    class UnverifiedRedis(RedisCache):
        def async_register_script(self, script: str) -> Callable[..., Awaitable[object]]:
            if script == PARALLEL_RELEASE_SCRIPT:
                return self.release
            return self.run

        async def release(self, *, keys: Sequence[str], args: Sequence[object]) -> object:
            return [0] * len(keys)

        async def run(self, *, keys: Sequence[str], args: Sequence[object]) -> object:
            redis_called.set()
            if failure == "cancelled":
                await anyio.sleep_forever()
            if failure == "script_error":
                raise RedisError("synthetic rate-limit counter unavailable")
            return [None] * len(keys)

    redis_called: Final = anyio.Event()
    coordination: Final = UnverifiedRedis(host="localhost", port=1, socket_timeout=0.05)
    monkeypatch.setenv("LITELLM_TPM_TOKEN_RESERVATION_ENABLED", str(tpm_reservation_enabled))
    if failure == "invalid_reply":
        monkeypatch.setattr(proxy_server, "general_settings", {"fail_closed_rate_limit_enforcement": True})
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(
        InternalUsageCache(DualCache(redis_cache=coordination)), fail_closed_resolver=lambda: False
    )
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)

    def unexpected_routing(router: Router) -> None:
        pytest.fail("Unverified session reached its provider")

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", unexpected_routing)
    database: Final = LimitedDatabase()
    app: Final = synthetic_app()

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"rate_limiter": limiter}}, receive, send)

    try:
        async with (
            Redis(decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
        ):
            ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

            async def infer() -> httpx.Response:
                return await client.post(
                    "/v1/responses",
                    headers={"authorization": "Bearer synthetic-session"},
                    json={"model": _MODEL, "input": "hello", "max_output_tokens": 8},
                )

            if failure == "cancelled":
                with anyio.fail_after(3):
                    async with anyio.create_task_group() as tasks:
                        tasks.start_soon(infer)
                        await redis_called.wait()
                        tasks.cancel_scope.cancel()
                assert not database.fees
            else:
                response: Final = await infer()
                assert response.status_code == 503, response.text
                error: Final = _OBJECT.validate_json(response.content)["error"]
                if failure == "invalid_reply":
                    assert error == {
                        "message": RATE_LIMIT_UNVERIFIABLE_MESSAGE,
                        "type": "internal_server_error",
                        "param": None,
                        "code": "503",
                    }
                    (fee,) = database.fees
                    assert (fee.call_id, fee.amount, fee.prompt, fee.completion, fee.error_code) == (
                        response.headers["x-litellm-call-id"],
                        Decimal(0),
                        0,
                        0,
                        "503",
                    )
                else:
                    assert error == {
                        "message": "rate_limit_enforcement_unavailable",
                        "type": "rate_limit_enforcement_unavailable",
                    }
                    assert not database.fees
            assert redis_called.is_set()
            assert not ledger.active and not ledger.reserved and not ledger.undelivered
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("failure", "reconnected", "expected_attempts"),
    (
        (httpx.ConnectError("interrupted query transport"), True, 1),
        (httpx.ConnectError("interrupted query transport"), False, 1),
        (ValueError("invalid row"), False, 0),
    ),
)
async def test_budget_read_reuses_native_reconnect_for_transport_failure(
    failure: Exception, reconnected: bool, expected_attempts: int
) -> None:
    reads: Final = list[tuple[str, Sequence[object]]]()
    reasons: Final = list[str]()

    class RecoverableRead(BudgetDatabase):
        async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
            reads.append((statement, parameters))
            if len(reads) == 1:
                raise failure
            return await super().rows(statement, parameters)

    class ConnectionOwner:
        async def attempt_db_reconnect(
            self,
            *,
            reason: str,
            timeout_seconds: float | None = None,
            lock_timeout_seconds: float | None = None,
        ) -> bool:
            assert timeout_seconds is not None and timeout_seconds > 0
            assert lock_timeout_seconds is not None and lock_timeout_seconds >= 0
            reasons.append(reason)
            return reconnected

    key: Final = ("synthetic-reconnected", month_start(_NOW).isoformat(), None)
    async with Redis(decode_responses=False) as redis:
        ledger: Final = Ledger(
            RecoverableRead(None, None),
            redis,  # pyright: ignore[reportArgumentType]  # Redis client is invariant
            lambda: _NOW,
            prisma_client=ConnectionOwner(),
        )
        if reconnected:
            binding: Final = (await ledger.read_budgets((key,))).bindings[key]
            assert isinstance(binding, Binding) and binding.token == key[0]
            assert len(reads) == 2 and reads[0] == reads[1]
        else:
            with pytest.raises(type(failure)) as caught:
                await ledger.read_budgets((key,))
            assert caught.value is failure and len(reads) == 1
    assert reasons == ["auth_responses_budget_lookup_failure"] * expected_attempts


@pytest.mark.asyncio
@pytest.mark.parametrize("scope", ("cold", "warm", "revoked", "revoked_during_read"))
@pytest.mark.parametrize(
    ("path", "outage"),
    (("/v1/responses", TimeoutError("synthetic stalled read")), ("/responses", httpx.ConnectError("synthetic outage"))),
)
async def test_postgres_admission_failure_is_audited(path: str, outage: Exception, scope: str) -> None:
    from litellm.proxy.db.db_lookup_gate import db_lookup_stall_tracker
    from litellm.proxy.db.exception_handler import PrismaDBExceptionHandler

    class UnavailableBudgetRead(RecordingDatabase):
        unavailable: bool = False

        async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
            if len(parameters) == 2 and self.unavailable:
                raise outage
            rows: Final = await super().rows(statement, parameters)
            if len(parameters) == 2 and scope == "revoked_during_read":
                await outstanding_read.wait()
            return rows

    app: Final = synthetic_app()
    database: Final = UnavailableBudgetRead()
    outstanding_read: Final = Gate()
    key: Final = "synthetic-unavailable-session"
    token: Final = fingerprint(key)
    try:
        async with (
            Redis(decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        ):
            ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
            if scope.startswith("revoked"):
                cache: Final = UserApiKeyCache()
                logging: Final = ProxyLogging(cache)
                logging.on_key_cache_invalidation = ledger.invalidate_responses_audit_identities
                if scope == "revoked_during_read":
                    with anyio.fail_after(2):
                        async with anyio.create_task_group() as tasks:
                            tasks.start_soon(
                                ledger.authorize_unrouted_responses, token, _MODEL, "/v1/responses", "initial"
                            )
                            await outstanding_read.entered.wait()
                            await delete_cache_key_objects((token,), cache, logging)
                            outstanding_read.resume.set()
                else:
                    await ledger.authorize_unrouted_responses(token, _MODEL, "/v1/responses", "initial")
                    await delete_cache_key_objects((token,), cache, logging)
            elif scope == "warm":
                await ledger.authorize_unrouted_responses(token, _MODEL, "/v1/responses", "initial")
            database.unavailable = True
            result: Final = await client.post(
                path,
                headers={"Authorization": f"Bearer {key}"},
                json={"model": _MODEL, "input": "hello"},
            )
            assert result.status_code == 503
            assert _OBJECT.validate_json(result.content)["error"] == {
                "message": PrismaDBExceptionHandler.database_unavailable_message(outage),
                "type": "no_db_connection",
                "param": None,
                "code": "503",
            }
            (fee,) = database.fees
            assert (fee.token, fee.amount, fee.prompt, fee.completion) == (token, Decimal(0), 0, 0)
            expected_scope: Final = (
                ("org", token, f"team-{token}", f"dw-session-{token}") if scope == "warm" else ("", "", "", None)
            )
            assert (fee.organization_id, fee.user_id, fee.team_id, fee.key_alias) == expected_scope
            assert fee.tags == ()
            assert (fee.status, fee.usage_object) == ("failure", {})
            assert not ledger.active and not ledger.reserved and not ledger.undelivered
    finally:
        db_lookup_stall_tracker.clear()


@pytest.mark.asyncio
async def test_coordination_admission_waits_for_the_redis_client(monkeypatch: pytest.MonkeyPatch) -> None:
    def skip_startup_ping(_: RedisCache) -> None:
        pass

    async def ping(_: object) -> bool:
        await anyio.sleep(0.5)
        return True

    monkeypatch.setattr(RedisCache, "_setup_health_pings", skip_startup_ping)
    monkeypatch.setattr(Redis, "ping", ping)
    coordination: Final = RedisCache(host="localhost", port=1, socket_timeout=1)
    try:
        async with Redis(decode_responses=False) as redis:
            ledger: Final = Ledger(
                RecordingDatabase(),
                redis,  # pyright: ignore[reportArgumentType]  # Redis client is invariant
                lambda: _NOW,
                coordination=coordination,
            )
            with anyio.fail_after(3):
                assert await ledger.check_coordination()
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize(("outcome", "available"), (("recovered", True), ("offline", False), ("stalled", False)))
async def test_coordination_admission_rechecks_after_read_timeout(
    outcome: str, available: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    def skip_startup_ping(_: RedisCache) -> None:
        pass

    attempts: Final = list[None]()

    async def ping(_: object) -> bool:
        attempts.append(None)
        if len(attempts) == 1:
            raise RedisTimeoutError("synthetic stale connection")
        if outcome == "offline":
            raise RedisConnectionError("synthetic coordination outage")
        if outcome == "stalled":
            await anyio.sleep_forever()
        return True

    monkeypatch.setattr(RedisCache, "_setup_health_pings", skip_startup_ping)
    monkeypatch.setattr(Redis, "ping", ping)
    coordination: Final = RedisCache(host="localhost", port=1, socket_timeout=1)
    try:
        async with Redis(decode_responses=False) as redis:
            ledger: Final = Ledger(
                RecordingDatabase(),
                redis,  # pyright: ignore[reportArgumentType]  # Redis client is invariant
                lambda: _NOW,
                coordination=coordination,
            )
            with anyio.fail_after(2):
                assert await ledger.check_coordination() is available
            assert len(attempts) == 2
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("maximum", "balance", "redis_ok", "status"),
    (
        ("200", "0", False, 503),
        ("0.005", "0", False, 503),
        ("0.010", "0.026", False, 422),
        ("0", "0", False, 400),
        (None, "0", False, 400),
        ("200", "0", True, 400),
        ("0.005", "0", True, 422),
    ),
)
async def test_missing_responses_input_respects_coordination_and_positive_caps(
    maximum: str | None, balance: str, redis_ok: bool, status: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    app: Final = synthetic_app()
    database: Final = RecordingDatabase(maximum)
    database.balance = Decimal(balance)
    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis client is invariant
        ledger.ready = True
        ledger.redis_ok = redis_ok
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

        result: Final = await client.post(
            "/v1/responses",
            json={"model": _MODEL, "max_output_tokens": 2},
            headers={"Authorization": "Bearer sk-synthetic-missing-input"},
        )
        assert result.status_code == status, result.text
        error: Final = _OBJECT.validate_python(_OBJECT.validate_json(result.content)["error"])
        if status == 503:
            assert error["type"] == "auth_error" and error["param"] is None
            assert "budget reservation could not be written" in str(error["message"])
            assert "x-litellm-call-id" not in result.headers
        if Decimal(balance) > 0:
            assert error["type"] == "budget_exceeded" and "Current cost: 0.026" in str(error["message"])
        (fee,) = database.fees
        assert fee.token == fingerprint("sk-synthetic-missing-input")
        assert (fee.status, fee.amount, fee.prompt, fee.completion) == ("failure", Decimal(0), 0, 0)
        assert not ledger.active and not ledger.reserved and not ledger.undelivered


@pytest.mark.asyncio
@pytest.mark.parametrize(("maximum", "recovering"), ((None, False), ("1", False), (None, True)))
async def test_coordination_outage_respects_budget_scope_and_fee_recovery(
    maximum: str | None, recovering: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    database: Final = RecordingDatabase(maximum)
    async with Redis(decode_responses=False) as redis:
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis client is invariant
        ledger.ready = True
        ledger.redis_ok = False
        if recovering:
            ledger.volatile.add("unconfirmed-receipt")
            with pytest.raises(PublicError, match="budget_enforcement_unavailable") as denied:
                await ledger.reserve("test", _MODEL, "/v1/responses", "test", "hello", 1)
            assert denied.value.status == 503
            assert not database.fees
        elif maximum is not None:
            with pytest.raises(ProxyException, match="Budget enforcement unavailable") as denied:
                await ledger.reserve("test", _MODEL, "/v1/responses", "test", "hello", 1)
            assert denied.value.code in (503, "503")
            (fee,) = database.fees
            assert (fee.amount, fee.prompt, fee.completion) == (Decimal(0), 0, 0)
        else:
            entry: Final = await ledger.reserve("test", _MODEL, "/v1/responses", "test", "hello", 1)
            assert ledger.release(entry.call_id)
        assert not ledger.active and not ledger.reserved


@pytest.mark.asyncio
@pytest.mark.parametrize("redis_ok", (True, False))
async def test_responses_pre_reservation_rechecks_a_locally_invalidated_key(
    redis_ok: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    database: Final = RecordingDatabase()
    token: Final = fingerprint("sk-synthetic-coordination")

    def skip_startup_ping(_: RedisCache) -> None:
        pass

    monkeypatch.setattr(RedisCache, "_setup_health_pings", skip_startup_ping)
    coordination: Final = RedisCache(host="localhost", port=1)
    monkeypatch.setattr(proxy_server, "spend_counter_cache", DualCache(redis_cache=coordination))

    class InvalidatingLedger(CoordinatedLedger):
        async def _check_responses_coordination(self, binding: Binding, now: datetime) -> bool:
            database.blocked = True
            self.invalidate_responses_audit_identities((token,))
            return redis_ok

    try:
        async with Redis(decode_responses=False) as redis:
            ledger: Final = InvalidatingLedger(
                database,
                redis,  # pyright: ignore[reportArgumentType]  # Redis client is invariant
                lambda: _NOW,
                coordination=coordination,
            )
            ledger.ready = True
            with pytest.raises(PublicError, match="key_blocked") as denied:
                await ledger.reserve(token, _MODEL, "/v1/responses", "local-invalidation", "hello", 1)
            assert denied.value.status == 401
            assert database.reads == 2
            (fee,) = database.fees
            assert (fee.status, fee.amount, fee.prompt, fee.completion) == ("failure", Decimal(0), 0, 0)
            assert not ledger.active and not ledger.reserved
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize(("stored", "parse_error"), ((b"\xff", UnicodeDecodeError), (b"broken-syntax(", SyntaxError)))
async def test_redis_admission_get_preserves_raw_counter_bytes(
    stored: bytes, parse_error: type[Exception], monkeypatch: pytest.MonkeyPatch
) -> None:
    def skip_startup_ping(_: RedisCache) -> None:
        pass

    keys: Final = list[str]()

    async def get(_: object, key: str) -> bytes:
        keys.append(key)
        return stored

    monkeypatch.setattr(RedisCache, "_setup_health_pings", skip_startup_ping)
    monkeypatch.setattr(Redis, "get", get)
    coordination: Final = RedisCache(host="localhost", port=1, namespace="test")
    try:
        key: Final = "spend:user:synthetic"
        await coordination.read_key_for_admission(key)
        with pytest.raises(parse_error):
            await coordination.async_get_cache(key=key, raise_on_error=True)  # pyright: ignore[reportUnknownMemberType]  # native cache has untyped parameters
        assert keys == ["test:spend:user:synthetic", "test:spend:user:synthetic"]
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize("recover_cancelled_probe", (False, True), ids=("native", "daswork"))
async def test_coordination_recovery_after_cancelled_probe(
    monkeypatch: pytest.MonkeyPatch, recover_cancelled_probe: bool
) -> None:
    monkeypatch.setattr("litellm.caching.redis_cache.REDIS_CIRCUIT_BREAKER_FAILURE_THRESHOLD", 1)
    entered: Final = anyio.Event()
    recovery: Final = ("healthy", "healthy") if recover_cancelled_probe else ()
    probe_results: Final = iter(("offline", "healthy", "wait", *recovery))

    def skip_startup_ping(_: RedisCache) -> None:
        pass

    async def ping(_: object) -> bool:
        result: Final = next(probe_results)
        if result == "offline":
            raise RedisConnectionError("synthetic coordination outage")
        if result == "wait":
            entered.set()
            await anyio.sleep_forever()
        return True

    monkeypatch.setattr(RedisCache, "_setup_health_pings", skip_startup_ping)
    monkeypatch.setattr(Redis, "ping", ping)
    coordination: Final = RedisCache(host="localhost", port=1, socket_timeout=0.05)
    mode: Final = coordination.recover_cancelled_probes() if recover_cancelled_probe else nullcontext()
    try:
        async with mode:
            with pytest.raises(RedisConnectionError):
                await coordination.ping_for_admission()
            assert await coordination.ping()
            with pytest.raises(RedisCircuitBreakerOpenError):
                await coordination.ping_for_admission()

            breaker: Final = coordination._circuit_breaker  # pyright: ignore[reportPrivateUsage]  # elapse the cooldown
            breaker.recovery_timeout = 0
            with anyio.fail_after(2):
                async with anyio.create_task_group() as tasks:
                    tasks.start_soon(coordination.ping_for_admission)
                    await entered.wait()
                    with pytest.raises(RedisCircuitBreakerOpenError):
                        await coordination.ping_for_admission()
                    tasks.cancel_scope.cancel()

            if recover_cancelled_probe:
                assert await coordination.ping_for_admission()
                assert await coordination.ping_for_admission()
            else:
                with pytest.raises(RedisCircuitBreakerOpenError):
                    await coordination.ping_for_admission()
            assert next(probe_results, None) is None
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize("lost", ("acquire", "release"))
async def test_session_parallel_slot_recovers_when_redis_reply_is_lost(
    monkeypatch: pytest.MonkeyPatch, lost: Literal["acquire", "release"]
) -> None:
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("Redis is required for the lost slot reply")

    class KeyDatabase(RecordingDatabase):
        def __init__(self) -> None:
            super().__init__()
            self.maximum = "10"

        def snapshot(self, token: str, window: str) -> JsonObject:
            return {
                **super().snapshot(token, window),
                "allowed_routes": ["/responses", "/v1/responses"],
                "max_parallel_requests": 1,
            }

    replies: Final = list[object]()
    sent: Final = list[str]()
    script_with_lost_reply: Final = PARALLEL_ACQUIRE_SCRIPT if lost == "acquire" else PARALLEL_RELEASE_SCRIPT

    class LostReplyRedis(RedisCache):
        def async_register_script(self, script: str) -> Callable[..., Awaitable[object]]:
            execute: Final[Callable[..., Awaitable[object]]] = super().async_register_script(script)
            if script != script_with_lost_reply:
                return execute

            async def observe(*, keys: Sequence[str], args: Sequence[object]) -> object:
                result: Final[object] = await execute(keys=keys, args=args)
                if not replies:
                    replies.append(result)
                    raise RedisError("synthetic loss after Redis executed the slot script")
                return result

            return observe

    class RoutingBoundary:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            litellm_call_id: str,
            **options: object,  # kwargs-ok: provider options
        ) -> SyntheticResponse:
            sent.append(litellm_call_id)
            return SyntheticResponse(status="completed", usage={"input_tokens": 1, "output_tokens": 1})

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", RoutingBoundary)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    coordination: Final = LostReplyRedis(url=redis_url, namespace=f"test-lost-slot-reply-{uuid4().hex}")
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(InternalUsageCache(DualCache(redis_cache=coordination)))
    database: Final = KeyDatabase()
    app: Final = synthetic_app()

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"rate_limiter": limiter}}, receive, send)

    try:
        async with (
            Redis.from_url(redis_url, decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
        ):
            ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
            secret: Final = "synthetic-lost-slot-key"
            gauge: Final = coordination.check_and_fix_namespace(
                limiter.create_rate_limit_keys("api_key", fingerprint(secret), "max_parallel_requests")
            )

            async def infer(path: str) -> httpx.Response:
                return await client.post(
                    path,
                    headers={"authorization": f"Bearer {secret}"},
                    json={"model": _MODEL, "input": "hello", "max_output_tokens": 16},
                )

            first: Final = await infer("/responses")
            assert first.status_code == (503 if lost == "acquire" else 200), first.text
            assert replies == ([[0, 1]] if lost == "acquire" else [[0]])
            assert not await redis.exists(gauge)
            second: Final = await infer("/v1/responses")
            assert second.status_code == 200, second.text
            expected: Final = [
                reply.headers["x-litellm-call-id"] for reply in (first, second) if reply.status_code == 200
            ]
            assert sent == expected
            assert {row.call_id: row.amount for row in database.fees} == dict.fromkeys(expected, Decimal("0.003"))
            assert not await redis.exists(gauge)
            assert not ledger.active and not ledger.reserved and not ledger.undelivered
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
async def test_native_limiter_keeps_local_fallback_without_external_redis_requirement() -> None:
    class UnavailableRedis(RedisCache):
        def async_register_script(self, script: str) -> Callable[..., Awaitable[object]]:
            return self.run

        async def run(self, *, keys: Sequence[str], args: Sequence[object]) -> object:
            raise RedisError("synthetic rate-limit counter unavailable")

    coordination: Final = UnavailableRedis(host="localhost", port=1, socket_timeout=0.05)
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(
        InternalUsageCache(DualCache(redis_cache=coordination)), fail_closed_resolver=lambda: False
    )
    requests: Final = RateLimitDescriptor(key="api_key", value="native-rpm", rate_limit={"requests_per_unit": 1})
    parallel: Final = RateLimitDescriptor(
        key="api_key", value="native-parallel", rate_limit={"max_parallel_requests": 1}
    )
    try:
        assert (await limiter.should_rate_limit((requests,)))["overall_code"] == "OK"
        assert (await limiter.should_rate_limit((requests,)))["overall_code"] == "OVER_LIMIT"
        assert (await limiter.should_rate_limit((parallel,), parallel_slot_id="first"))["overall_code"] == "OK"
        assert (await limiter.should_rate_limit((parallel,), parallel_slot_id="second"))["overall_code"] == "OVER_LIMIT"
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
async def test_session_key_tpm_without_reservations_counts_actual_usage(monkeypatch: pytest.MonkeyPatch) -> None:
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("Redis is required for session Key TPM")

    class LimitedDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {
                **super().snapshot(token, window),
                "tpm_limit": 1,
                "allowed_routes": ["/v1/responses", "/responses"],
            }

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            litellm_call_id: str,
            stream: bool = False,
            **options: object,  # kwargs-ok: provider endpoint options
        ) -> SyntheticResponse | AsyncGenerator[SyntheticEvent, None]:
            provider_calls.append(litellm_call_id)
            if not stream:
                return SyntheticResponse(status="completed", usage={"input_tokens": 1, "output_tokens": 1})

            async def stream_response() -> AsyncGenerator[SyntheticEvent, None]:
                yield SyntheticEvent(
                    type="response.completed",
                    response={"status": "completed", "usage": {"input_tokens": 1, "output_tokens": 1}},
                )

            return stream_response()

    provider_calls: Final = list[str]()
    monkeypatch.setenv("LITELLM_TPM_TOKEN_RESERVATION_ENABLED", "false")
    monkeypatch.setenv("LITELLM_RATE_LIMIT_WINDOW_SIZE", "12")
    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    coordination: Final = RedisCache(url=redis_url, namespace=f"test-key-tpm-post-call-{uuid4().hex}")
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(InternalUsageCache(DualCache(redis_cache=coordination)))
    database: Final = LimitedDatabase()
    database.maximum = "100"
    app: Final = synthetic_app()
    secret: Final = "synthetic-tpm-post-call"
    counter: Final = coordination.check_and_fix_namespace(
        limiter.create_rate_limit_keys("api_key", fingerprint(secret), "tokens")
    )

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"rate_limiter": limiter}}, receive, send)

    try:
        async with (
            Redis.from_url(redis_url, decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
        ):
            ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

            async def invoke(path: str, *, stream: bool) -> httpx.Response:
                return await client.post(
                    path,
                    headers={"authorization": f"Bearer {secret}"},
                    json={"model": _MODEL, "input": "hello", "max_output_tokens": 8, "stream": stream},
                )

            first: Final = await invoke("/v1/responses", stream=False)
            assert first.status_code == 200, first.text
            assert first.headers["x-ratelimit-api_key-limit-tokens"] == "1"
            assert first.headers["x-ratelimit-api_key-remaining-tokens"] == "0"
            assert await redis.get(counter) == b"3"
            denial: Final = await invoke("/responses", stream=True)
            assert (denial.status_code, denial.headers["rate_limit_type"], denial.headers["retry-after"]) == (
                429,
                "tokens",
                "12",
            )
            assert provider_calls == [first.headers["x-litellm-call-id"]]
            assert await redis.get(counter) == b"4"
            fresh: Final = await client.post(
                "/responses",
                headers={"authorization": "Bearer synthetic-tpm-streaming"},
                json={"model": _MODEL, "input": "hello", "max_output_tokens": 8, "stream": True},
            )
            fresh_counter: Final = coordination.check_and_fix_namespace(
                limiter.create_rate_limit_keys("api_key", fingerprint("synthetic-tpm-streaming"), "tokens")
            )
            assert fresh.status_code == 200, fresh.text
            assert "response.completed" in fresh.text
            assert "[DONE]" in fresh.text
            assert await redis.get(fresh_counter) == b"3"
            assert {fee.call_id: (fee.status, fee.amount) for fee in database.fees} == {
                first.headers["x-litellm-call-id"]: ("success", Decimal("0.003")),
                denial.headers["x-litellm-call-id"]: ("failure", Decimal(0)),
                fresh.headers["x-litellm-call-id"]: ("success", Decimal("0.003")),
            }
            assert not ledger.active and not ledger.reserved and not ledger.undelivered
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize("imported", (False, True), ids=("created", "imported"))
async def test_session_key_tpm_reserves_and_settles_in_the_same_window(
    monkeypatch: pytest.MonkeyPatch, imported: bool
) -> None:
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("Redis is required for session Key TPM")

    provider_calls: Final = list[str]()

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            input: JsonValue,
            litellm_call_id: str,
            **options: object,  # kwargs-ok: router endpoint options
        ) -> SyntheticResponse:
            provider_calls.append(litellm_call_id)
            if input == "q-failure":
                raise PublicError(503, "synthetic_provider_unavailable")
            if input == "q-lower":
                return SyntheticResponse(
                    status="completed", usage={"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}
                )
            return SyntheticResponse(
                status="completed", usage={"input_tokens": 20, "output_tokens": 3, "total_tokens": 23}
            )

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    monkeypatch.setenv("LITELLM_RATE_LIMIT_WINDOW_SIZE", "60")
    monkeypatch.setenv("LITELLM_TPM_TOKEN_RESERVATION_ENABLED", "true")
    coordination: Final = RedisCache(url=redis_url, namespace=f"test-key-tpm-{uuid4().hex}")
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(InternalUsageCache(DualCache(redis_cache=coordination)))
    app: Final = synthetic_app()
    master_key: Final = "synthetic-master"

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"rate_limiter": limiter}}, receive, send)

    try:
        async with (
            native_key_postgres(monkeypatch, master_key, dict_row) as (connection, native, _),
            Redis.from_url(redis_url, decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
        ):
            await connection.execute(_NATIVE_SESSION_BINDINGS)
            database: Final = SettlementDatabase(connection)
            ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
            app.dependency_overrides[subjects_dep] = lambda: Subjects(Database(native.prisma.writer_db), lambda: _NOW)
            master: Final = {"authorization": f"Bearer {master_key}"}
            policy: Final[JsonObject] = {
                "organization_id": "org",
                "team_id": "team",
                "models": ["all-team-models"],
                "blocked": False,
                "allowed_routes": ["/v1/responses", "/responses"],
                "tags": ["parent", "leaf-first"],
                "metadata": {
                    "dw_contract": "LITELLM_SESSION_V1",
                    "dw_session_ref": "test",
                    "dw_organization_version": 1,
                    "dw_policy_epoch": 1,
                    "tags": ["parent", "leaf-first"],
                },
            }
            creation: Final = {**policy, "user_id": "first", "key_alias": "dw-session-test"}

            async def limited_key() -> str:
                if imported:
                    imported_key: Final = f"sk-{uuid4().hex}"
                    await connection.execute(
                        """UPDATE "LiteLLM_VerificationToken" SET token=%s,key_alias='dw-session-test',tpm_limit=30,
                           models=ARRAY['all-team-models'],allowed_routes=ARRAY['/v1/responses','/responses']""",
                        (fingerprint(imported_key),),
                    )
                    return imported_key
                written: Final = await client.post("/key/generate", headers=master, json={**creation, "tpm_limit": 30})
                assert written.status_code == 200, written.text
                created: Final = _OBJECT.validate_json(written.content)
                assert (created["tpm_limit"], created["max_parallel_requests"]) == (30, None)
                generated: Final = created["key"]
                assert isinstance(generated, str)
                return generated

            secret: Final = await limited_key()
            update: Final = {**policy, "key": fingerprint(secret)}

            async def stored() -> tuple[JsonValue, JsonValue]:
                response: Final = await client.get(
                    "/key/list", headers=master, params={"key_alias": "dw-session-test", "return_full_object": "true"}
                )
                assert response.status_code == 200, response.text
                (record,) = _JSON_ROWS.validate_python(_OBJECT.validate_json(response.content)["keys"])
                return record["tpm_limit"], record["max_parallel_requests"]

            async def invoke(
                path: str, *, stream: bool = False, key: str = secret, input_text: str = "tpm-bounded-1"
            ) -> httpx.Response:
                return await client.post(
                    path,
                    headers={"authorization": f"Bearer {key}"},
                    json={"model": _MODEL, "input": input_text, "max_output_tokens": 16, "stream": stream},
                )

            async def set_limits(fields: JsonObject, expected: tuple[JsonValue, JsonValue], status: int = 200) -> None:
                written: Final = await client.post("/key/update", headers=master, json={**update, **fields})
                assert written.status_code == status, written.text
                assert await stored() == expected

            assert await stored() == (30, None)
            original: Final = await invoke("/v1/responses")
            denial: Final = await invoke("/responses", stream=True)
            assert (original.status_code, denial.status_code, provider_calls) == (
                200,
                429,
                [original.headers["x-litellm-call-id"]],
            )
            assert (denial.headers["rate_limit_type"], denial.headers["retry-after"]) == ("tokens", "60")
            consumed: Final = 30 - int(original.headers["x-ratelimit-api_key-remaining-tokens"])
            assert original.headers["x-ratelimit-api_key-limit-tokens"] == "30"
            assert 16 < consumed < 23
            counter_key: Final = coordination.check_and_fix_namespace(
                limiter.create_rate_limit_keys("api_key", fingerprint(secret), "tokens")
            )
            window_key: Final = coordination.check_and_fix_namespace(f"{{api_key:{fingerprint(secret)}}}:window")
            assert await redis.get(counter_key) == b"23"
            error: Final = _OBJECT.validate_python(_OBJECT.validate_json(denial.content)["error"])
            assert (error["type"], error["code"], error["param"]) == ("throttling_error", "429", None)
            rows: Final = await connection.execute(
                '''SELECT litellm_call_id,status,spend,prompt_tokens,completion_tokens FROM "LiteLLM_SpendLogs"'''
            )
            assert {
                row["litellm_call_id"]: (row["status"], row["spend"], row["prompt_tokens"], row["completion_tokens"])
                for row in await rows.fetchall()
            } == {
                original.headers["x-litellm-call-id"]: ("success", 0.026, 20, 3),
                denial.headers["x-litellm-call-id"]: ("failure", 0, 0, 0),
            }
            assert await redis.pexpire(counter_key, 30_000)
            assert await redis.pexpire(window_key, 45_000)
            assert 0 < await redis.pttl(counter_key) <= 30_000
            await set_limits({"tpm_limit": 50}, (50, None))
            enlarged: Final = await invoke("/v1/responses")
            assert enlarged.status_code == 200, enlarged.text
            assert await redis.get(counter_key) == b"46"
            assert 0 < await redis.pttl(counter_key) <= 30_000
            assert 0 < await redis.pttl(window_key) <= 45_000
            await set_limits({"tpm_limit": None}, (None, None))
            uncapped: Final = await invoke("/responses")
            assert uncapped.status_code == 200, uncapped.text
            assert "x-ratelimit-api_key-limit-tokens" not in uncapped.headers
            assert await redis.get(counter_key) == b"69"
            assert 0 < await redis.pttl(counter_key) <= 30_000
            await set_limits({"tpm_limit": 70}, (70, None))
            restored: Final = await invoke("/responses", stream=True)
            assert restored.status_code == 429, restored.text
            assert restored.headers["rate_limit_type"] == "tokens"
            assert await redis.get(counter_key) == b"69"
            assert provider_calls == [
                response.headers["x-litellm-call-id"] for response in (original, enlarged, uncapped)
            ]
            restored_row: Final = await connection.execute(
                """SELECT status, spend FROM "LiteLLM_SpendLogs" WHERE request_id = %s""",
                (restored.headers["x-litellm-call-id"],),
            )
            assert await restored_row.fetchone() == {"status": "failure", "spend": 0}
            await set_limits({"tpm_limit": True, "max_parallel_requests": "2"}, (1, 2))
            await set_limits({}, (1, 2))
            await set_limits({"tpm_limit": -1}, (1, 2), 422)
            await set_limits({"max_parallel_requests": 1.5}, (1, 2), 422)
            assert (await invoke("/v1/responses")).status_code == 429
            assert (await invoke("/responses", stream=True)).status_code == 429
            await set_limits({"tpm_limit": 0}, (0, 2))
            assert (await invoke("/responses")).status_code == 429
            await set_limits({"tpm_limit": None, "max_parallel_requests": -1}, (None, -1))
            assert (await invoke("/v1/responses")).headers["rate_limit_type"] == "max_parallel_requests"
            await set_limits({"max_parallel_requests": 0}, (None, 0))
            assert (await invoke("/responses")).status_code == 429
            assert len(provider_calls) == 3
            await set_limits({"max_parallel_requests": None}, (None, None))
            control: Final = await invoke("/v1/responses")
            assert control.status_code == 200 and len(provider_calls) == 4
            assert "x-ratelimit-api_key-limit-tokens" not in control.headers
            low_write: Final = await client.post(
                "/key/generate",
                headers=master,
                json={
                    **creation,
                    "key_alias": "dw-session-low",
                    "metadata": {
                        **_OBJECT.validate_python(policy["metadata"]),
                        "dw_session_ref": "low",
                    },
                },
            )
            low_key: Final = _OBJECT.validate_json(low_write.content)["key"]
            assert low_write.status_code == 200 and isinstance(low_key, str)
            low_counter: Final = coordination.check_and_fix_namespace(
                limiter.create_rate_limit_keys("api_key", fingerprint(low_key), "tokens")
            )
            low_window: Final = coordination.check_and_fix_namespace(f"{{api_key:{fingerprint(low_key)}}}:window")
            assert (await invoke("/responses", key=low_key)).status_code == 200
            assert await redis.get(low_counter) == b"23"
            assert await redis.get(low_window) is None
            assert 0 < await redis.ttl(low_counter) <= 60
            low_update: Final = await client.post(
                "/key/update",
                headers=master,
                json={
                    **update,
                    "key": fingerprint(low_key),
                    "tpm_limit": 30,
                    "metadata": {**_OBJECT.validate_python(policy["metadata"]), "dw_session_ref": "low"},
                },
            )
            assert low_update.status_code == 200, low_update.text
            assert (await invoke("/responses", key=low_key, input_text="q-lower")).status_code == 200
            assert await redis.get(low_counter) == b"2"
            assert await redis.pexpire(low_counter, 30_000)
            assert await redis.pexpire(low_window, 45_000)
            assert (await invoke("/v1/responses", key=low_key, input_text="q-failure")).status_code == 503
            assert await redis.get(low_counter) == b"2"
            assert 30_000 < await redis.pttl(low_counter) <= 60_000
            assert 0 < await redis.pttl(low_window) <= 45_000
            assert (await invoke("/responses", key=low_key, input_text="q-lower")).status_code == 200
            assert await redis.get(low_counter) == b"4"
            assert not ledger.active and not ledger.reserved and not ledger.undelivered
    finally:
        await coordination.disconnect()


class ResponseScopeDatabase(RecordingDatabase):
    def __init__(self) -> None:
        super().__init__()
        self.maximum = "100"

    def snapshot(self, token: str, window: str) -> JsonObject:
        employee, team = {
            fingerprint("owner-first"): ("employee-a", "team-a"),
            fingerprint("owner-second"): ("employee-a", "team-a"),
            fingerprint("different-employee"): ("employee-b", "team-a"),
            fingerprint("different-team"): ("employee-a", "team-b"),
        }[token]
        return {
            **super().snapshot(token, window),
            "user_id": employee,
            "team_id": team,
            "allowed_routes": ["/v1/responses", "/responses"],
        }


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("path", "stream_terminal", "allow_unmanaged"),
    (
        ("/responses", None, False),
        ("/v1/responses", None, False),
        ("/responses", "completed", True),
        ("/v1/responses", "incomplete", False),
    ),
)
async def test_responses_enforce_id_scope_and_keep_routing_affinity(
    monkeypatch: pytest.MonkeyPatch, path: str, stream_terminal: str | None, allow_unmanaged: bool
) -> None:
    upstream_id: Final = "resp_synthetic_private"
    origin_model_id: Final = "auth06-origin"
    wrapped_id: Final = (
        "resp_"
        + b64encode(
            f"litellm:custom_llm_provider:openai;model_id:{origin_model_id};response_id:{upstream_id}".encode()
        ).decode()
    )
    competing: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": "openai/gpt-4o"},
        "model_info": {"id": "auth06-competing"},
    }
    origin: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": "openai/gpt-4o-mini"},
        "model_info": {"id": origin_model_id},
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[competing, origin]))
    calls: Final = list[tuple[str, str | None]]()
    result: Final = SyntheticResponse(id=wrapped_id, status="completed", usage={"input_tokens": 3, "output_tokens": 2})

    async def stream_response(terminal: str) -> AsyncGenerator[SyntheticEvent, None]:
        for status in ("created", "in_progress", terminal):
            yield SyntheticEvent(
                type=f"response.{status}",
                response={
                    "id": wrapped_id,
                    "output": [],
                    "previous_response_id": "provider-echo",
                    "usage": {"input_tokens": 3, "output_tokens": 2},
                },
            )

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            self.routing: Final = RoutingContext(router)

        async def aresponses(
            self,
            model: str,
            previous_response_id: str | None = None,
            stream: bool = False,
            **options: object,  # kwargs-ok: match the router endpoint accepting provider parameters
        ) -> SyntheticResponse | AsyncGenerator[SyntheticEvent, None]:
            restored: Final = (
                ResponsesAPIRequestUtils.decode_previous_response_id_to_original_previous_response_id(
                    previous_response_id
                )
                if previous_response_id is not None
                else None
            )
            deployment: Final = RouterDeployment.model_validate(await self.routing.select(model, options))
            selected: Final = deployment.model_info.id
            assert selected is not None
            scope: Final = options.get("_responses_deployment_scope")
            if isinstance(scope, ResponsesDeploymentScope):
                scope.on_dispatch(selected)
            calls.append((selected, restored))
            return stream_response(stream_terminal) if stream and stream_terminal else result

    def response_id(response: httpx.Response, terminal: str | None) -> JsonValue:
        payloads: Final = TypeAdapter(JsonObject)
        if terminal is None:
            return payloads.validate_json(response.content)["id"]
        frames: Final = tuple(
            payloads.validate_json(line.removeprefix("data: "))
            for line in response.text.splitlines()
            if line.startswith("data: ") and line != "data: [DONE]"
        )
        assert tuple(frame["type"] for frame in frames) == tuple(
            f"response.{status}" for status in ("created", "in_progress", terminal)
        )
        responses: Final = tuple(payloads.validate_python(frame["response"]) for frame in frames)
        stream_id: Final = responses[0]["id"]
        assert all(
            response["id"] == stream_id and response["previous_response_id"] == "provider-echo"
            for response in responses
        )
        return stream_id

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    database: Final = ResponseScopeDatabase()
    app: Final = create_app(
        Settings.model_validate(
            {
                "config": {"general_settings": {"coordination_redis": {"host": "localhost"}}},
                "database_url": "postgresql://localhost/synthetic",
                "master_key": "synthetic-master",
                "admission_endpoint": "https://localhost/admission",
                "admission_ca": "/synthetic-ca.pem",
            }
        )
    )
    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
    ):
        ledger: Final = CoordinatedLedger(
            database,
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
            response_ids=ResponseIDSecurity(SecretStr("synthetic-salt"), allow_unmanaged=allow_unmanaged),
        )
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")

        async def request(key: str, **body: JsonValue) -> httpx.Response:  # kwargs-ok: arbitrary Responses fields
            return await client.post(
                path, json={"model": _MODEL, "input": "hello", **body}, headers={"authorization": f"Bearer {key}"}
            )

        created: Final = await request("owner-first", stream=stream_terminal is not None)
        assert created.status_code == 200
        assert upstream_id not in created.text and wrapped_id not in created.text
        payloads: Final = TypeAdapter(JsonObject)
        public_id: Final = response_id(created, stream_terminal)
        assert isinstance(public_id, str) and public_id.startswith("resp_")

        mismatches: Final = (
            ("different-employee", public_id, "user who owns this key", "disable_responses_id_security"),
            ("different-team", public_id, "team associated with this key", "disable_responses_id_security"),
        )
        unmanaged: Final = tuple(
            ("owner-first", candidate, "not issued by this proxy", "allow_unmanaged_response_ids")
            for candidate in (upstream_id, wrapped_id, "resp_constructed_invalid_id")
        )
        for key, rejected_id, reason, setting in (*mismatches, *(() if allow_unmanaged else unmanaged)):
            denied = await request(key, previous_response_id=rejected_id)
            assert denied.status_code == 403
            error = payloads.validate_python(payloads.validate_json(denied.content)["error"])
            message = error["message"]
            assert isinstance(message, str) and reason in message and setting in message
            assert error == {"message": message, "type": "permission_error", "code": "403", "param": None}
            assert rejected_id not in message
        invalid_auth: Final = await client.post(path, json={"model": _MODEL, "input": "hello"})
        assert invalid_auth.status_code == 401
        assert payloads.validate_json(invalid_auth.content)["error"] == {
            "message": "Authentication Error, No api key passed in.",
            "type": "auth_error",
            "param": None,
            "code": "401",
        }
        assert "x-litellm-call-id" not in invalid_auth.headers
        duplicate: Final = await client.post(
            path,
            json={"model": _MODEL, "input": "hello"},
            headers=[("authorization", "Bearer owner-first"), ("authorization", "Bearer owner-second")],
        )
        assert duplicate.status_code == 401
        assert payloads.validate_json(duplicate.content)["error"] == {
            "message": "invalid_authorization",
            "type": "invalid_authorization",
        }
        assert calls == [("auth06-competing", None)]
        assert len(database.fees) == 2
        anonymous: Final = database.fees[1]
        assert anonymous.status == "failure" and anonymous.token == ""
        assert anonymous.organization_id == anonymous.user_id == anonymous.team_id == ""
        assert anonymous.error_code == "401" and anonymous.tags == ()
        assert anonymous.amount == anonymous.prompt == anonymous.completion == 0

        continued: Final = await request("owner-second", previous_response_id=public_id)
        assert continued.status_code == 200
        assert calls == [("auth06-competing", None), (origin_model_id, upstream_id)]
        assert tuple(fee.model_id for fee in database.fees if fee.status == "success") == (
            "auth06-competing",
            origin_model_id,
        )
        assert not ledger.reserved


class AllowAdmission(Admission):
    async def check(self, presented: str, call_id: str) -> None:
        pass


@pytest.mark.asyncio
@pytest.mark.parametrize("stream", (False, True))
@pytest.mark.parametrize("deny_after_pre_call", (False, True))
async def test_responses_checks_session_after_configured_pre_call(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, stream: bool, deny_after_pre_call: bool
) -> None:
    pre_call: Final = Gate()
    revoked: Final = anyio.Event()
    presented: Final = "synthetic-session"
    identity: Final = fingerprint(presented)
    hook_calls: Final = list[Mapping[str, str]]()
    upstream_calls: Final = list[httpx.Request]()

    class PreCall(CustomLogger):
        async def async_pre_call_hook(
            self,
            user_api_key_dict: UserAPIKeyAuth,
            cache: DualCache,
            data: Mapping[str, object],
            call_type: CallTypesLiteral,
        ) -> None:
            assert user_api_key_dict.user_id == identity
            await pre_call.wait()

    def java_hook(request: httpx.Request) -> httpx.Response:
        hook_calls.append(TypeAdapter(Mapping[str, str]).validate_json(request.content))
        return (
            httpx.Response(403, json={"errorCode": "SESSION_KEY_NOT_ACTIVE", "msg": "private hook detail"})
            if revoked.is_set()
            else approve_session(request)
        )

    def upstream(request: httpx.Request) -> httpx.Response:
        assert len(hook_calls) == 1 and not revoked.is_set()
        upstream_calls.append(request)
        frames: Final = responses_frames()
        if stream:
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                content=b"".join(b"data: " + _OBJECT.dump_json(frame) + b"\n\n" for frame in frames),
            )
        return httpx.Response(200, json=frames[-1]["response"])

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))
    router: Final = Router(
        model_list=[
            {
                "model_name": _MODEL,
                "litellm_params": {
                    "model": "openai/gpt-4o",
                    "api_base": "https://provider.test/v1",
                    "api_key": "synthetic-provider-key",
                },
                "model_info": {"id": "pre-call", "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
            }
        ],
        num_retries=1,
        disable_cooldowns=True,
    )

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        assert shared_session is shared_pool
        return handler

    monkeypatch.setattr(proxy_server, "llm_router", router)
    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    monkeypatch.setattr(litellm, "callbacks", [])
    initialize_callbacks_on_proxy(
        [PreCall()],
        False,
        str(tmp_path / "config.yaml"),
        {},
        on_custom_callbacks_registered=proxy_server.proxy_config.sync_configured_custom_callbacks,
    )
    proxy_logging: Final = ProxyLogging(UserApiKeyCache())
    app: Final = synthetic_app()
    database: Final = RecordingDatabase()
    responses: Final = list[httpx.Response]()

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"proxy_logging": proxy_logging}}, receive, send)

    async with (
        handler.client,
        ClientSession() as shared_pool,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.MockTransport(java_hook)) as java,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
    ):
        monkeypatch.setattr(proxy_server, "shared_aiohttp_session", shared_pool)
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")

        async def send() -> None:
            responses.append(
                await client.post(
                    "/v1/responses",
                    headers={"authorization": f"Bearer {presented}"},
                    json={"model": _MODEL, "input": "hello", "stream": stream, "max_output_tokens": 8},
                )
            )

        with anyio.fail_after(5):
            async with anyio.create_task_group() as tasks:
                tasks.start_soon(send)
                await pre_call.entered.wait()
                assert not hook_calls and not upstream_calls
                if deny_after_pre_call:
                    revoked.set()
                pre_call.resume.set()
        (response,) = responses
        (fee,) = database.fees
        (checked,) = hook_calls
        assert fee.call_id == response.headers["x-litellm-call-id"]
        assert checked == {
            "contract": "LITELLM_SESSION_ADMISSION_V1",
            "presentedKeyFingerprint": identity,
            "requestId": fee.call_id,
        }
        if deny_after_pre_call:
            assert response.status_code == 400
            assert _OBJECT.validate_json(response.content)["error"] == {
                "message": "NATIVE_SESSION_CHECK_UNAVAILABLE",
                "type": "daswork_policy_rejected",
            }
            assert not upstream_calls
            assert (fee.status, fee.error_code, fee.amount, fee.prompt, fee.completion) == ("failure", "400", 0, 0, 0)
        else:
            assert response.status_code == 200, response.text
            assert ("response.completed" if stream else '"status":"completed"') in response.text
            assert len(upstream_calls) == 1
            assert fee.status == "success" and fee.amount > 0
        assert not ledger.active and not ledger.reserved and not ledger.undelivered


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
@pytest.mark.parametrize("stream", (False, True))
async def test_responses_runs_only_configured_request_hooks(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, path: str, stream: bool
) -> None:
    (tmp_path / "request_hook.py").write_text(
        dedent(
            """
            from fastapi import HTTPException
            from litellm.integrations.custom_logger import CustomLogger
            from litellm.proxy._types import ProxyException

            class RequestHook(CustomLogger):
                def __init__(self, marker):
                    super().__init__()
                    self.marker = marker
                    self.calls = []

                async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
                    input_text = data.get("input")
                    self.calls.append((call_type, input_text, user_api_key_dict.user_id,
                                       user_api_key_dict.team_id, user_api_key_dict.org_id))
                    if self.marker == "rewrite" and data.get("instructions") == "model-from-hook":
                        return {**data, "model": "synthetic-model", "input": input_text or "provided-by-hook"}
                    if input_text is None:
                        if self.marker == "rewrite" and data.get("instructions") != "leave-input-missing":
                            return {**data, "input": "provided-by-hook"}
                        return None
                    if self.marker == "rewrite" and data["input"] == "rewrite-input":
                        return {**data, "input": "rewritten-by-hook"}
                    if self.marker != "check":
                        return None
                    if data["input"] == "deny":
                        raise HTTPException(422, "synthetic hook denial",
                                            headers={"x-hook": "public-marker",
                                                     "Set-Cookie": "session=synthetic-private"})
                    if data["input"] == "proxy-error":
                        raise ProxyException("synthetic proxy error", "hook_invalid_input", "input", 400)
                    if data["input"] == "return-string":
                        return "synthetic string denial"
                    if data["input"] == "raise-error":
                        raise ValueError("synthetic failure master_key=synthetic-debug-secret")
                    if data["input"] == "runtime-error":
                        raise RuntimeError("synthetic runtime failure")
                    if data["input"] == "change-model":
                        data["model"] = "outside-deployment"
                    if data["input"] == "authorized-model-edit":
                        data["model"] = "hook-backup"
                    if data["input"] == "drop-model":
                        del data["model"]
                    if data["input"] == "change-attribution":
                        data["metadata"]["tags"] = ["forged"]
                    if data["input"] == "change-previous":
                        data["previous_response_id"] = "resp_unchecked"
                    if data["input"] == "add-api-base":
                        data["api_base"] = "https://untrusted.test/v1"
                    if data["input"] == "large-original":
                        return {**data, "input": "over-budget" * 2000}
                    return None

            rewrite = RequestHook("rewrite")
            check = RequestHook("check")
            """
        ),
        encoding="utf-8",
    )

    class BuiltInCallback(CustomLogger):
        async def async_pre_call_hook(
            self,
            user_api_key_dict: UserAPIKeyAuth,
            cache: DualCache,
            data: Mapping[str, object],
            call_type: CallTypesLiteral,
        ) -> None:
            pytest.fail("A callback registered outside litellm_settings.callbacks ran")

    class KeyDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {
                **super().snapshot(token, window),
                "allowed_routes": ["/responses", "/v1/responses"],
                "models": [_MODEL, "hook-backup"],
                "daswork_allowed_models": [_MODEL, "hook-backup"],
            }

    calls: Final = list[tuple[JsonValue, str, str]]()
    key: Final = fingerprint("synthetic-key")
    provider_model: Final = "gpt-4o"
    public_options: Final[JsonObject] = {
        "stream_options": {"include_obfuscation": False},
        "top_logprobs": 2,
        "context_management": [{"type": "compaction", "compact_threshold": 4096}],
    }

    def deployment(
        organization_id: str,
        team_id: str,
        model: str,
        origin: DecodedResponseId | None = None,
        *,
        ordered: bool = False,
    ) -> DeploymentPlan:
        deployment_id: Final = "backup-deployment" if model == "hook-backup" else "deployment"
        candidate: Final = Deployment(
            Router(model_list=[]), deployment_id, model, provider_model, "openai", _RESPONSE_PRICE
        )
        return DeploymentPlan(candidate, (candidate,), candidate.router.registry().version)

    class RoutingBoundary:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            input: JsonValue,
            model: str,
            litellm_metadata: Mapping[str, str],
            stream: bool,
            **options: object,  # kwargs-ok: router endpoint options
        ) -> SyntheticResponse | AsyncGenerator[SyntheticEvent, None]:
            scope: Final = options.get("_responses_deployment_scope")
            deployments: Final = scope.deployment_ids if isinstance(scope, ResponsesDeploymentScope) else (model,)
            (selected,) = deployments
            routed_group: Final = _MODEL if selected == "deployment" else "hook-backup"
            assert model in (selected, routed_group)
            calls.append((input, selected, litellm_metadata["user_api_key_team_id"]))
            assert {name: options[name] for name in public_options} == public_options
            usage: Final[dict[str, JsonValue]] = {  # mutable-ok: nested Pydantic JSON field requires a dict
                "input_tokens": 1,
                "output_tokens": 2,
            }

            async def events() -> AsyncGenerator[SyntheticEvent, None]:
                yield SyntheticEvent(type="response.completed", response={"status": "completed", "usage": usage})

            return events() if stream else SyntheticResponse(status="completed", usage=usage)

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", RoutingBoundary)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", deployment)
    monkeypatch.setattr(litellm, "callbacks", [BuiltInCallback()])
    initialize_callbacks_on_proxy(
        ["request_hook.rewrite", "request_hook.check"],
        False,
        str(tmp_path / "config.yaml"),
        {},
        on_custom_callbacks_registered=proxy_server.proxy_config.sync_configured_custom_callbacks,
    )
    rewrite, check = tuple(callback for callback in litellm.callbacks if not isinstance(callback, BuiltInCallback))
    observed: Final = TypeAdapter(tuple[tuple[str, str, str, str, str], ...])
    database: Final = KeyDatabase()
    app: Final = synthetic_app()
    proxy_logging: Final = ProxyLogging(UserApiKeyCache())

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"proxy_logging": proxy_logging}}, receive, send)

    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the synthetic Redis type is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

        async def invoke(input_text: str) -> httpx.Response:
            return await client.post(
                path,
                headers={"authorization": "Bearer synthetic-key"},
                json={
                    "model": _MODEL,
                    "input": input_text,
                    "stream": stream,
                    "max_output_tokens": 16,
                    "metadata": {},
                    **public_options,
                },
            )

        blocked_cases: Final = (
            ("deny", 422, "synthetic hook denial"),
            ("return-string", 400, "synthetic string denial"),
            ("raise-error", 500, "synthetic failure"),
            ("runtime-error", 500, "synthetic runtime failure"),
            ("change-attribution", 400, "unsupported_request_hook_edit"),
            ("change-previous", 400, "unsupported_request_hook_edit"),
            ("add-api-base", 400, "unsupported_request_hook_edit"),
        )
        for input_text, expected, message in blocked_cases:
            response = await invoke(input_text)
            assert response.status_code == expected, response.text
            assert response.headers.get("x-hook") == ("public-marker" if input_text == "deny" else None)
            assert "set-cookie" not in response.headers and "synthetic-debug-secret" not in response.text
            error = _OBJECT.validate_python(_OBJECT.validate_json(response.content)["error"])
            assert (error["type"], error["code"], error["param"]) == (
                "internal_server_error" if expected == 500 else "invalid_request_error",
                str(expected),
                None,
            )
            assert isinstance(error["message"], str) and error["message"].startswith(message)
            if input_text == "return-string":
                assert error["provider_specific_fields"] == {"error": message}
            fee = database.fees[-1]
            assert (fee.call_id, fee.status, fee.amount, fee.prompt, fee.completion) == (
                response.headers["x-litellm-call-id"],
                "failure",
                0,
                0,
                0,
            )
            assert not calls and not ledger.active and not ledger.reserved

        no_model: Final = await client.post(
            path,
            headers={"authorization": "Bearer synthetic-key"},
            json={"input": "proxy-error", "stream": stream},
        )
        assert no_model.status_code == 400 and _OBJECT.validate_json(no_model.content)["error"] == {
            "message": "synthetic proxy error",
            "type": "hook_invalid_input",
            "param": "input",
            "code": "400",
        }
        rejected: Final = database.fees[-1]
        assert (rejected.call_id, rejected.error_class, rejected.configured_model, rejected.amount) == (
            no_model.headers["x-litellm-call-id"],
            "ProxyException",
            None,
            0,
        )
        assert not calls and not ledger.active and not ledger.reserved

        over_budget: Final = await invoke("large-original")
        assert over_budget.status_code == 422 and "x-litellm-call-id" not in over_budget.headers
        assert _OBJECT.validate_json(over_budget.content)["error"] == {
            "message": "budget_exceeded",
            "type": "budget_exceeded",
            "code": "422",
            "param": None,
        }
        denial: Final = database.fees[-1]
        assert (denial.status, denial.error_code, denial.error_class, denial.tags) == (
            "failure",
            "422",
            "BudgetExceededError",
            (),
        )
        assert (denial.amount, denial.prompt, denial.completion) == (0, 0, 0)
        assert (
            denial.token,
            denial.key_alias,
            denial.organization_id,
            denial.user_id,
            denial.team_id,
            denial.model_id,
        ) == (
            key,
            f"dw-session-{key}",
            "org",
            key,
            f"team-{key}",
            "deployment",
        )
        assert not calls and not ledger.active and not ledger.reserved

        for input_text, rewritten in (("rewrite-input", "rewritten-by-hook"), ("pass", "pass")):
            response = await invoke(input_text)
            assert response.status_code == 200, response.text
            assert calls[-1] == (rewritten, "deployment", f"team-{key}")
            fee = database.fees[-1]
            assert (fee.call_id, fee.status, fee.user_id, fee.team_id, fee.organization_id, fee.tags) == (
                response.headers["x-litellm-call-id"],
                "success",
                key,
                f"team-{key}",
                "org",
                ("parent", f"leaf-{key}"),
            )

        original: Final = tuple(input_text for input_text, _, _ in blocked_cases) + (
            "proxy-error",
            "large-original",
            "rewrite-input",
            "pass",
        )
        transformed: Final = (*original[:-2], "rewritten-by-hook", "pass")
        for callback, inputs in ((rewrite, original), (check, transformed)):
            assert observed.validate_python(getattr(callback, "calls", ())) == tuple(
                ("aresponses", input_text, key, f"team-{key}", "org") for input_text in inputs
            )
        assert len(calls) == 2 and len(database.fees) == len(original)

        repaired: Final = await client.post(
            path,
            headers={"authorization": "Bearer synthetic-key"},
            json={"model": _MODEL, "stream": stream, "max_output_tokens": 16, "metadata": {}, **public_options},
        )
        assert repaired.status_code == 200, repaired.text
        assert calls[-1] == ("provided-by-hook", "deployment", f"team-{key}")
        assert database.fees[-1].call_id == repaired.headers["x-litellm-call-id"]
        unresolved: Final = await client.post(
            path,
            headers={"authorization": "Bearer synthetic-key"},
            json={"model": _MODEL, "input": None, "instructions": "leave-input-missing", "metadata": {}},
        )
        assert unresolved.status_code == 400, unresolved.text
        assert _OBJECT.validate_python(_OBJECT.validate_json(unresolved.content)["error"])["param"] == "input"
        missing_fee: Final = database.fees[-1]
        assert (missing_fee.call_id, missing_fee.status, missing_fee.amount, missing_fee.error_class) == (
            unresolved.headers["x-litellm-call-id"],
            "failure",
            0,
            "ProxyMissingRequiredParamError",
        )
        assert len(calls) == 3 and len(database.fees) == len(original) + 2
        assert not ledger.active and not ledger.reserved and not ledger.undelivered

        denied_model: Final = await invoke("change-model")
        assert denied_model.status_code == 403
        model_error: Final = _OBJECT.validate_python(_OBJECT.validate_json(denied_model.content)["error"])
        assert (model_error["type"], model_error["param"]) == ("team_model_access_denied", "model")
        assert database.fees[-1].error_class == "ModelAccessDeniedProxyException"
        dropped: Final = await invoke("drop-model")
        assert dropped.status_code == 400
        assert _OBJECT.validate_python(_OBJECT.validate_json(dropped.content)["error"])["param"] == "model"
        assert database.fees[-1].call_id == dropped.headers["x-litellm-call-id"]
        assert database.fees[-1].error_class == "ProxyMissingRequiredParamError"
        assert len(calls) == 3

        model_from_hook: Final = await client.post(
            path,
            headers={"authorization": "Bearer synthetic-key"},
            json={
                "instructions": "model-from-hook",
                "stream": stream,
                "max_output_tokens": 16,
                "metadata": {},
                **public_options,
            },
        )
        assert model_from_hook.status_code == 200, model_from_hook.text
        assert calls[-1] == ("provided-by-hook", "deployment", f"team-{key}")
        switched: Final = await invoke("authorized-model-edit")
        assert switched.status_code == 200, switched.text
        assert calls[-1] == ("authorized-model-edit", "backup-deployment", f"team-{key}")
        assert database.fees[-1].call_id == switched.headers["x-litellm-call-id"]
        assert database.fees[-1].model_id == "backup-deployment"
        assert len(calls) == 5 and len(database.fees) == len(original) + 6
        assert not ledger.active and not ledger.reserved and not ledger.undelivered


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
@pytest.mark.parametrize("stream", (False, True))
async def test_responses_pre_call_guardrail_selection_and_accounting(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, path: str, stream: bool
) -> None:
    trace: Final = tmp_path / "calls.txt"
    (tmp_path / "parity_guardrail.py").write_text(
        dedent(
            """
            from pathlib import Path

            from fastapi import HTTPException
            from litellm.exceptions import ModifyResponseException, SensitiveDataRouteException
            from litellm.integrations.custom_guardrail import CustomGuardrail
            from litellm.integrations.custom_logger import CustomLogger

            def record(name):
                with Path(__file__).with_name("calls.txt").open("a", encoding="utf-8") as trace:
                    trace.write(name + "\\n")

            class PreCallGuardrail(CustomGuardrail):
                async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
                    assert call_type == "aresponses"
                    assert user_api_key_dict.user_id == data["litellm_metadata"]["user_api_key_user_id"]
                    assert user_api_key_dict.team_id == data["litellm_metadata"]["user_api_key_team_id"]
                    assert user_api_key_dict.org_id == data["litellm_metadata"]["user_api_key_org_id"]
                    record(self.guardrail_name)
                    if data["input"] == "blocked-" + self.guardrail_name.split("-")[1]:
                        raise HTTPException(422, {"error": "blocked by policy",
                                                  "provider_detail": "synthetic-debug-secret"})
                    if data["input"] == "reroute":
                        raise SensitiveDataRouteException("other-model", user_api_key_dict.user_id)
                    if data["input"] == "modify-response":
                        raise ModifyResponseException("private-message", data["model"], data)

            class AuditHook(CustomLogger):
                enforces_request_content = True

                def __init__(self, label):
                    super().__init__()
                    self.label = label

                async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
                    assert "litellm_call_id" not in data and "litellm_metadata" not in data
                    assert data["metadata"] == {"trace": "caller-context"}
                    record(self.label)
                    if data["input"] == "rewrite-to-selected":
                        return {**data, "input": "blocked-selected"}

            audit = AuditHook("generic")
            late = AuditHook("late")
            """
        ),
        encoding="utf-8",
    )
    config: Final = tmp_path / "config.yaml"
    config.write_text(
        dedent(
            """
            litellm_settings:
              callbacks: [parity_guardrail.audit]
            guardrails:
              - guardrail_name: parity-default-pre
                litellm_params:
                  guardrail: parity_guardrail.PreCallGuardrail
                  mode: pre_call
                  default_on: true
              - guardrail_name: parity-selected-pre
                litellm_params:
                  guardrail: parity_guardrail.PreCallGuardrail
                  mode: pre_call
            """
        ),
        encoding="utf-8",
    )
    config_data: Final = _OBJECT.validate_python(safe_load(config.read_text(encoding="utf-8")))
    callback_args: Final = TypeAdapter(tuple[list[str], list[dict[str, JsonValue]]]).validate_python(
        (_OBJECT.validate_python(config_data["litellm_settings"])["callbacks"], config_data["guardrails"])
    )
    monkeypatch.setattr(litellm, "callbacks", [])
    monkeypatch.setattr(
        "litellm.proxy.guardrails.guardrail_registry.IN_MEMORY_GUARDRAIL_HANDLER", InMemoryGuardrailHandler()
    )
    init_guardrails_v2(callback_args[1], config_file_path=str(config))  # pyright: ignore[reportArgumentType,reportUnknownArgumentType]  # YAML objects use the loader's mutable list contract

    class KeyDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {**super().snapshot(token, window), "allowed_routes": ["/responses", "/v1/responses"]}

    provider_inputs: Final = list[JsonValue]()

    def deployment(
        organization_id: str,
        team_id: str,
        model: str,
        origin: DecodedResponseId | None = None,
        *,
        ordered: bool = False,
    ) -> DeploymentPlan:
        resolved: Final = Deployment(Router(model_list=[]), "deployment", model, "gpt-4o", "openai", _RESPONSE_PRICE)
        return DeploymentPlan(resolved, (resolved,), 0)

    class RoutingBoundary:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            input: JsonValue,
            stream: bool,
            **options: object,  # kwargs-ok: router endpoint options
        ) -> SyntheticResponse | AsyncGenerator[SyntheticEvent, None]:
            assert "guardrails" not in options and options["metadata"] == {"trace": "caller-context"}
            provider_inputs.append(input)
            usage: Final[dict[str, JsonValue]] = {  # mutable-ok: nested JSON values use a dict
                "input_tokens": 20,
                "output_tokens": 3,
            }

            async def events() -> AsyncGenerator[SyntheticEvent, None]:
                yield SyntheticEvent(type="response.completed", response={"status": "completed", "usage": usage})

            return events() if stream else SyntheticResponse(status="completed", usage=usage)

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", RoutingBoundary)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", deployment)
    database: Final = KeyDatabase()
    app: Final = synthetic_app()
    proxy_logging: Final = ProxyLogging(UserApiKeyCache())
    key: Final = fingerprint("synthetic-key")

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"proxy_logging": proxy_logging}}, receive, send)

    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the synthetic Redis type is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
        selected: Final = "parity-selected-pre"
        base_hooks: Final = ("generic", "parity-default-pre")
        cases: Final[tuple[tuple[str, Sequence[str] | None, int, tuple[str, ...]], ...]] = (
            ("pass", None, 200, base_hooks),
            ("pass", (selected, selected), 200, (*base_hooks, selected)),
            ("blocked-default", None, 422, base_hooks),
            ("blocked-default", (), 422, base_hooks),
            ("blocked-default", (selected,), 422, base_hooks),
            ("blocked-selected", None, 200, base_hooks),
            ("blocked-selected", (selected,), 422, (*base_hooks, selected)),
            ("rewrite-to-selected", (selected,), 422, (*base_hooks, selected)),
            ("reroute", None, 422, base_hooks),
            ("modify-response", None, 422, base_hooks),
        )

        async def assert_case(
            input_text: str, names: Sequence[str] | None, expected: int, hooks: tuple[str, ...]
        ) -> None:
            trace.write_text("", encoding="utf-8")
            attempts: Final = len(provider_inputs)
            fees: Final = len(database.fees)
            response: Final = await client.post(
                path,
                headers={"authorization": "Bearer synthetic-key"},
                json={
                    "model": _MODEL,
                    "input": input_text,
                    "stream": stream,
                    "max_output_tokens": 16,
                    "metadata": {"trace": "caller-context"},
                    **({"guardrails": names} if names is not None else {}),
                },
            )
            assert response.status_code == expected, response.text
            assert tuple(trace.read_text(encoding="utf-8").splitlines()) == hooks
            assert len(database.fees) == fees + 1
            fee: Final = database.fees[-1]
            assert (fee.call_id, fee.user_id, fee.team_id, fee.organization_id, fee.tags) == (
                response.headers["x-litellm-call-id"],
                key,
                f"team-{key}",
                "org",
                ("parent", f"leaf-{key}"),
            )
            if expected == 200:
                assert provider_inputs[attempts:] == [input_text]
                assert (fee.status, fee.amount, fee.prompt, fee.completion) == ("success", Decimal("0.026"), 20, 3)
            else:
                assert len(provider_inputs) == attempts
                assert (fee.status, fee.amount, fee.prompt, fee.completion, fee.error_code) == (
                    "failure",
                    0,
                    0,
                    0,
                    "422",
                )
                error: Final = _OBJECT.validate_python(_OBJECT.validate_json(response.content)["error"])
                assert error == {
                    "message": (
                        "unsupported_guardrail_action"
                        if input_text in {"reroute", "modify-response"}
                        else "blocked by policy"
                    ),
                    "type": "invalid_request_error",
                    "code": "422",
                    "param": None,
                }

        await assert_case("blocked-default", None, 422, ("parity-default-pre",))
        guardrail_callbacks: Final = tuple(litellm.callbacks)
        monkeypatch.setattr(litellm, "callbacks", [])
        initialize_callbacks_on_proxy(
            callback_args[0],
            False,
            str(config),
            {},
            on_custom_callbacks_registered=proxy_server.proxy_config.sync_configured_custom_callbacks,
        )
        monkeypatch.setattr(litellm, "callbacks", [*litellm.callbacks, *guardrail_callbacks])
        for case in cases:
            await assert_case(*case)

        initialize_callbacks_on_proxy(
            ["parity_guardrail.late"],
            False,
            str(config),
            {},
            on_custom_callbacks_registered=proxy_server.proxy_config.sync_configured_custom_callbacks,
        )
        await assert_case("pass", (selected,), 200, (*base_hooks, selected, "late"))
        await assert_case("blocked-default", None, 422, base_hooks)
        assert not ledger.active and not ledger.reserved and not ledger.undelivered


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("scenario", "path", "status", "error_code", "expected_hooks"),
    (
        ("no-op", "/responses", 200, None, ("default-post",)),
        ("rewrite", "/v1/responses", 200, None, ("default-post", "selected-post")),
        ("deny", "/responses", 422, "422", ("default-post",)),
        ("unselected", "/v1/responses", 200, None, ("default-post",)),
        ("deployment", "/v1/responses", 200, None, ("default-post", "deployment-post")),
        ("cross-model", "/v1/responses", 200, None, ("default-post", "deployment-post")),
        ("upstream-error", "/responses", 400, "400", ()),
        ("upstream-failed", "/responses", 200, None, ()),
        ("stream", "/v1/responses", 200, None, ()),
        ("crash", "/v1/responses", 500, "500", ("default-post",)),
        ("invalid-response", "/responses", 500, "500", ("default-post",)),
        ("cancel", "/v1/responses", None, "499", ("default-post",)),
    ),
)
async def test_responses_post_call_guardrail_accounting(  # noqa: C901  # ties provider, hook, client and ledger outcomes together
    monkeypatch: pytest.MonkeyPatch,
    scenario: str,
    path: str,
    status: int | None,
    error_code: str | None,
    expected_hooks: tuple[str, ...],
) -> None:
    provider_calls: Final = list[str]()
    hook_calls: Final = list[str]()
    gate: Final = Gate()
    key: Final = fingerprint("synthetic-session")
    backup_model: Final = "backup-responses-group"
    cross_model: Final = scenario == "cross-model"
    uses_secondary: Final = scenario in {"deployment", "cross-model"}
    original_text: Final = "provider text"
    expected_model_id: Final = "secondary" if uses_secondary else "primary"
    desktop_session: Final = "desktop-correlation-only"
    client_metadata: Final = {"session_id": desktop_session, "trace": "client context"}
    provider_metadata: Final = {"trace": "provider context", **({"model_id": "forged"} if cross_model else {})}
    wire_response: Final[dict[str, JsonValue]] = {  # mutable-ok: nested JSON values use a dict
        "object": "response",
        "id": "resp_provider",
        "model": "gpt-4o-mini" if cross_model else "gpt-4o",
        "created_at": 10,
        "output": [
            {
                "type": "message",
                "id": "msg_1",
                "status": "completed",
                "role": "assistant",
                "content": [{"type": "output_text", "text": original_text, "annotations": []}],
            },
            response_search_item(0),
        ],
        "status": "failed" if scenario == "upstream-failed" else "completed",
        "usage": {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23},
    }

    class ResponseGuardrail(CustomGuardrail):
        async def async_post_call_success_hook(
            self, data: Mapping[str, object], user_api_key_dict: UserAPIKeyAuth, response: LLMResponseTypes
        ) -> object:
            assert isinstance(response, ResponsesAPIResponse)
            lift: Final = TypeAdapter(Mapping[str, object]).validate_python(data["litellm_metadata"])
            assert lift["user_api_key_user_id"] == user_api_key_dict.user_id == key
            assert lift["user_api_key_team_id"] == user_api_key_dict.team_id == f"team-{key}"
            assert lift["user_api_key_org_id"] == user_api_key_dict.org_id == "org"
            assert user_api_key_dict.api_key == key
            assert data["client_metadata"] == client_metadata
            assert _OBJECT.validate_python(data["metadata"])["model_info"] == {"id": expected_model_id}
            assert self.guardrail_name is not None
            hook_calls.append(self.guardrail_name)
            if scenario == "deny":
                raise HTTPException(422, {"error": "blocked by policy", "detail": original_text})
            if scenario == "crash":
                raise RuntimeError(original_text)
            if scenario == "invalid-response":
                return object()
            if scenario == "cancel":
                await gate.wait()
            if self.guardrail_name == "default-post":
                return None
            response.id = "resp_forged"  # rebind-ok: simulate an in-place callback changing provider provenance
            response.usage = ResponseAPIUsage(  # rebind-ok: simulate a callback mutating provider-reported usage
                input_tokens=1, output_tokens=1, total_tokens=2
            )
            return response.model_copy(
                update={
                    "output": [
                        {
                            "type": "message",
                            "id": "msg_1",
                            "status": "completed",
                            "role": "assistant",
                            "content": [{"type": "output_text", "text": "rewritten", "annotations": []}],
                        }
                    ]
                }
            )

    class OtherSuccessHook(CustomLogger):
        async def async_post_call_success_hook(
            self, data: Mapping[str, object], user_api_key_dict: UserAPIKeyAuth, response: LLMResponseTypes
        ) -> None:
            pytest.fail("General success hook received the response")

    def upstream(request: httpx.Request) -> httpx.Response:
        provider_calls.append(request.url.host)
        body: Final = _OBJECT.validate_json(request.content)
        assert "client_metadata" not in body and "session_id" not in body
        assert "guardrails" not in body and body["metadata"] == provider_metadata
        assert request.headers["authorization"] == "Bearer synthetic-provider"
        if scenario == "upstream-error":
            return httpx.Response(400, json={"error": {"message": "synthetic upstream failure"}})
        if uses_secondary and request.url.host == "primary.test":
            return httpx.Response(503, json={"error": {"message": "synthetic upstream unavailable"}})
        if cross_model:
            assert body["model"] == "gpt-4o-mini"
            router.apply(ChangeSet(upsert=(deployment("secondary", group=backup_model, guardrail="not-actual-post"),)))
        if scenario == "stream":
            event: Final = _OBJECT.dump_json({"type": "response.completed", "response": wire_response})
            return httpx.Response(
                200, headers={"content-type": "text/event-stream"}, content=b"data: " + event + b"\n\n"
            )
        return httpx.Response(200, json=wire_response)

    def deployment(
        name: str, *, group: str = _MODEL, order: int | None = None, guardrail: str | None = None
    ) -> RouterDeployment:
        rate: Final = 0.01 if group == backup_model else 0.001
        return RouterDeployment(
            model_name=group,
            litellm_params=LiteLLM_Params(
                model="openai/gpt-4o-mini" if group == backup_model else "openai/gpt-4o",
                api_base=f"https://{name}.test/v1",
                api_key="synthetic-provider",
                **({"guardrails": [guardrail]} if guardrail is not None else {}),
            ),
            model_info={
                "id": name,
                "order": order,
                "input_cost_per_token": rate,
                "output_cost_per_token": 2 * rate,
                "search_context_cost_per_query": {"search_context_size_medium": 0.017},
            },
        )

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    primary: Final = deployment(
        "primary",
        order=1 if scenario == "deployment" else None,
        guardrail="not-actual-post" if uses_secondary else None,
    )
    secondary: Final = deployment(
        "secondary",
        group=backup_model if cross_model else _MODEL,
        order=2 if scenario == "deployment" else None,
        guardrail="deployment-post",
    )
    deployments: Final = (primary, secondary) if uses_secondary else (primary,)
    router: Final = Router(
        model_list=[candidate.to_json() for candidate in deployments],  # pyright: ignore[reportUnknownMemberType,reportUnknownArgumentType]  # emit validated router config with deployment extras
        fallbacks=[{_MODEL: [backup_model]}] if cross_model else [],
        num_retries=0,
        disable_cooldowns=True,
    )
    monkeypatch.setattr(proxy_server, "llm_router", router)
    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", transport)
    monkeypatch.setattr(
        litellm,
        "callbacks",
        [
            ResponseGuardrail(
                guardrail_name=name, event_hook=GuardrailEventHooks.post_call, default_on=name == "default-post"
            )
            for name in ("default-post", "selected-post", "not-actual-post", "deployment-post")
        ]
        + [OtherSuccessHook()],
    )

    class KeyDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            models: Final = [_MODEL, backup_model] if cross_model else [_MODEL]
            return {
                **super().snapshot(token, window),
                "allowed_routes": ["/responses", "/v1/responses"],
                "models": list[JsonValue](models),
                "daswork_allowed_models": list[JsonValue](models),
            }

    database: Final = KeyDatabase()
    affinity: Final = ResponseIDSecurity(SecretStr("synthetic-salt"))
    app: Final = synthetic_app()
    proxy_logging: Final = ProxyLogging(UserApiKeyCache())

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"proxy_logging": proxy_logging}}, receive, send)

    def java_admission(request: httpx.Request) -> httpx.Response:
        data: Final = _OBJECT.validate_json(request.content)
        assert data["presentedKeyFingerprint"] == key and desktop_session.encode() not in request.content
        return approve_session(request)

    def assert_public_response(response: httpx.Response, status: int) -> None:
        if status >= 400:
            assert original_text not in response.text
            if status == 422:
                assert _OBJECT.validate_json(response.content)["error"] == {
                    "message": "blocked by policy",
                    "type": "invalid_request_error",
                    "code": "422",
                    "param": None,
                }
            return
        rewritten: Final = scenario == "rewrite" or uses_secondary
        assert ("rewritten" in response.text, original_text in response.text) == (rewritten, not rewritten)
        if scenario != "stream":
            body: Final = _OBJECT.validate_json(response.content)
            assert body["model"] == (wire_response["model"] if uses_secondary else _MODEL)
            response_id: Final = body["id"]
            assert isinstance(response_id, str)
            routing_id: Final = affinity.authorize(response_id, key, f"team-{key}")
            assert routing_id is not None
            decoded: Final = ResponsesAPIRequestUtils.decode_responses_api_response_id(routing_id)
            assert decoded.get("response_id") == "resp_provider"
            assert decoded.get("model_id") == expected_model_id
            usage: Final = _OBJECT.validate_python(body["usage"])
            assert (usage["input_tokens"], usage["output_tokens"]) == ((1, 1) if rewritten else (20, 3))

    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.MockTransport(java_admission)) as java,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW, response_ids=affinity)  # pyright: ignore[reportArgumentType]  # synthetic Redis is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")

        async def invoke() -> httpx.Response:
            return await client.post(
                path,
                headers={"authorization": "Bearer synthetic-session"},
                json={
                    "model": _MODEL,
                    "input": "prompt",
                    "stream": scenario == "stream",
                    "max_output_tokens": 8,
                    "client_metadata": client_metadata,
                    "metadata": provider_metadata,
                    "guardrails": ["selected-post", "selected-post"] if scenario in {"rewrite", "stream"} else [],
                },
            )

        if status is None:
            with anyio.fail_after(3):
                async with anyio.create_task_group() as tasks:
                    tasks.start_soon(invoke)
                    await gate.entered.wait()
                    tasks.cancel_scope.cancel()
        else:
            response: Final = await invoke()
            assert response.status_code == status, response.text
            assert response.headers["x-litellm-call-id"] == database.fees[-1].call_id
            assert_public_response(response, status)
        assert tuple(hook_calls) == expected_hooks
        assert tuple(provider_calls) == (("primary.test", "secondary.test") if uses_secondary else ("primary.test",))
        (fee,) = database.fees
        assert (fee.token, fee.user_id, fee.team_id, fee.organization_id, fee.tags) == (
            key,
            key,
            f"team-{key}",
            "org",
            ("parent", f"leaf-{key}"),
        )
        assert desktop_session not in fee.model_dump_json()
        assert (fee.status, fee.error_code, fee.model_id) == (
            "failure" if error_code else "success",
            error_code,
            expected_model_id,
        )
        assert fee.error_class == ("BadRequestError" if scenario == "upstream-error" else None)
        assert fee.model == (backup_model if cross_model else _MODEL)
        charge: Final = (
            Decimal("0.277") if cross_model else Decimal("0.026" if scenario == "upstream-failed" else "0.043")
        )
        assert (fee.prompt, fee.completion, fee.amount) == (
            (8, 0, Decimal(0)) if scenario == "upstream-error" else (20, 3, charge)
        )
        assert not ledger.active and not ledger.reserved and not ledger.undelivered


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
async def test_responses_timeout_dispatch_and_public_error(monkeypatch: pytest.MonkeyPatch, path: str) -> None:
    deployment_timeout: Final = 0.25
    provider_delay: Final = 1.5
    provider_detail: Final = "synthetic-private-provider-detail"
    dispatched: Final = list[tuple[float | None, float | None, float | None]]()

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            timeout: float | None = None,
            request_timeout: float | None = None,
            stream_timeout: float | None = None,
            **options: object,  # kwargs-ok: match the router endpoint accepting provider parameters
        ) -> SyntheticResponse:
            dispatched.append((timeout, request_timeout, stream_timeout))
            if (timeout or request_timeout or deployment_timeout) < provider_delay:
                raise Timeout(provider_detail, _MODEL, "openai")
            return SyntheticResponse(status="completed")

    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    app: Final = synthetic_app()
    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(ResponseScopeDatabase(), redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

        async def assert_response(request_options: JsonObject, expected_status: int) -> None:
            response: Final = await client.post(
                path,
                json={"model": _MODEL, "input": "hello", **request_options},
                headers={"authorization": "Bearer owner-first"},
            )
            assert response.status_code == expected_status
            payload: Final = _OBJECT.validate_json(response.content)
            if expected_status == 408:
                assert payload["error"] == {
                    "message": "provider_request_failed",
                    "type": "invalid_request_error",
                    "code": "408",
                    "param": None,
                }
                assert provider_detail not in response.text
            else:
                assert payload["status"] == "completed"

        await assert_response({}, 408)
        await assert_response({"timeout": None}, 408)
        await assert_response({"timeout": 0.05}, 408)
        await assert_response({"timeout": 5.0}, 200)
        await assert_response({"request_timeout": 0.05}, 408)
        await assert_response({"request_timeout": 5.0}, 200)
        await assert_response({"timeout": 5.0, "request_timeout": 0.05}, 200)
        await assert_response({"stream_timeout": 0.05}, 408)
        assert dispatched == [
            (None, None, None),
            (None, None, None),
            (0.05, None, None),
            (5.0, None, None),
            (None, 0.05, None),
            (None, 5.0, None),
            (5.0, 0.05, None),
            (None, None, 0.05),
        ]


@pytest.mark.asyncio
@pytest.mark.parametrize("adjusted", [False, True])
@pytest.mark.parametrize(
    ("requested", "served", "usage", "amount"),
    (
        (None, "default", {"input_tokens": 20, "output_tokens": 3}, "0.026"),
        ("priority", "priority", {"input_tokens": 20, "output_tokens": 3}, "0.098"),
        ("priority", "default", {"input_tokens": 20, "output_tokens": 3}, "0.026"),
        ("priority", "standard", {"input_tokens": 20, "output_tokens": 3}, "0.026"),
        ("priority", None, {"input_tokens": 20, "output_tokens": 3}, "0.098"),
        (
            "priority",
            "priority",
            {
                "input_tokens": 20,
                "output_tokens": 3,
                "total_tokens": 23,
                "input_tokens_details": {"cached_tokens": 4, "cache_write_tokens": 2},
                "output_tokens_details": {"reasoning_tokens": 2},
            },
            "0.0876",
        ),
    ),
)
async def test_responses_bill_served_tier_and_provider_usage(
    monkeypatch: pytest.MonkeyPatch,
    requested: str | None,
    served: str | None,
    usage: JsonObject,
    amount: str,
    adjusted: bool,
) -> None:
    if adjusted:
        monkeypatch.setattr(litellm, "cost_discount_config", {"openai": 0.25})
        monkeypatch.setattr(litellm, "cost_margin_config", {"openai": {"percentage": 0.2, "fixed_amount": 0.003}})

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            **options: object,  # kwargs-ok: match the router endpoint accepting provider parameters
        ) -> SyntheticResponse:
            assert options.get("service_tier") == requested
            return SyntheticResponse(status="completed", usage=usage, service_tier=served)

    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    database: Final = RecordingDatabase()
    app: Final = synthetic_app()
    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
        request_opts: Final = {} if requested is None else {"service_tier": requested}
        response: Final = await client.post(
            "/v1/responses",
            json={"model": _MODEL, "input": "hello", **request_opts},
            headers={"authorization": "Bearer synthetic-key"},
        )
        assert response.status_code == 200
        body: Final = _OBJECT.validate_json(response.content)
        assert body.get("service_tier") == served
        assert body["usage"] == usage
        (fee,) = database.fees
        assert (fee.call_id, fee.status) == (response.headers["x-litellm-call-id"], "success")
        expected: Final = Decimal(amount) * Decimal("0.9") + Decimal("0.003") if adjusted else Decimal(amount)
        assert (fee.prompt, fee.completion, fee.amount) == (20, 3, expected)
        assert Decimal(response.headers["x-litellm-response-cost"]) == fee.amount
        assert database.balance == fee.amount
        assert fee.usage_object is not None
        if "input_tokens_details" in usage:
            details: Final = _OBJECT.validate_python(fee.usage_object["prompt_tokens_details"])
            assert details["cached_tokens"] == 4
            assert details["cache_write_tokens"] == 2
            completion: Final = _OBJECT.validate_python(fee.usage_object["completion_tokens_details"])
            assert completion["reasoning_tokens"] == 2
        assert not ledger.reserved


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("streaming", "input_rate", "output_rate", "amount"),
    (
        (False, 1e308, 1e308, "0"),
        (True, 1e308, 1e308, "0"),
        (False, 1e308, -1e308, "0"),
        (False, -1e-300, -1e-300, "-2.3e-299"),
    ),
    ids=("overflow", "stream-overflow", "nan", "small-negative"),
)
async def test_responses_nonfinite_fee_settlement(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    streaming: bool,
    input_rate: float,
    output_rate: float,
    amount: str,
) -> None:
    pricing: Final[ModelInfo] = {
        **_RESPONSE_PRICE,
        "output_cost_per_token": 0.001,
        "input_cost_per_token_priority": input_rate,
        "output_cost_per_token_priority": output_rate,
    }

    def deployments(
        organization_id: str,
        team_id: str,
        model: str,
        origin: DecodedResponseId | None = None,
        *,
        ordered: bool = False,
    ) -> DeploymentPlan:
        actual: Final = Deployment(Router(model_list=[]), "billed-deployment", model, "gpt-4o", "openai", pricing)
        return DeploymentPlan(actual, (actual,), actual.router.registry().version)

    usage: Final[JsonObject] = {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23}

    async def completed_event(response: SyntheticResponse) -> AsyncGenerator[SyntheticEvent, None]:
        yield SyntheticEvent(type="response.completed", response=_OBJECT.validate_json(response.model_dump_json()))

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            input: JsonValue,
            stream: bool = False,
            **options: object,  # kwargs-ok: router endpoint options
        ) -> SyntheticResponse | AsyncGenerator[SyntheticEvent, None]:
            tier: Final = "priority" if input == "priority response" else "default"
            response: Final = SyntheticResponse(status="completed", usage=usage, service_tier=tier)
            return completed_event(response) if stream else response

    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", deployments)
    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    database: Final = RecordingDatabase()
    app: Final = synthetic_app()
    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test"
        ) as client,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
        headers: Final = {"authorization": "Bearer synthetic-key"}
        response: Final = await client.post(
            "/v1/responses", json={"model": _MODEL, "input": "priority response", "stream": streaming}, headers=headers
        )
        assert response.status_code == 200, response.text
        if streaming:
            assert response.text.endswith("\n\ndata: [DONE]\n\n")
        frame: Final = response.text.removeprefix("data: ").split("\n\n", 1)[0] if streaming else response.text
        body: Final = _OBJECT.validate_json(frame)
        if streaming:
            assert body["type"] == "response.completed"
        result: Final = _OBJECT.validate_python(body["response"]) if streaming else body
        assert (result["status"], result["service_tier"], result["usage"]) == ("completed", "priority", usage)

        (fee,) = database.fees
        assert (fee.call_id, fee.status, fee.model_id) == (
            response.headers["x-litellm-call-id"],
            "success",
            "billed-deployment",
        )
        assert (fee.prompt, fee.completion, fee.amount) == (20, 3, Decimal(amount))
        assert database.balance == fee.amount
        checkpoints: Final = [
            message for message in caplog.messages if message.startswith("checkpoint=fee_calculation")
        ]
        assert checkpoints == (
            [f"checkpoint=fee_calculation call={fee.call_id} category=nonfinite_amount"] if not fee.amount else []
        )

        following: Final = await client.post(
            "/v1/responses", json={"model": _MODEL, "input": "default response"}, headers=headers
        )
        assert following.status_code == 200, following.text
        assert [(row.call_id, row.amount) for row in database.fees] == [
            (fee.call_id, Decimal(amount)),
            (following.headers["x-litellm-call-id"], Decimal("0.023")),
        ]
        assert not ledger.active and not ledger.reserved and not ledger.undelivered


def responses_frames(*, service_tier: str = "priority", terminal: str = "completed") -> tuple[JsonObject, ...]:
    response: Final[dict[str, JsonValue]] = {  # mutable-ok: nested SSE response uses JsonValue
        "id": "resp_synthetic",
        "model": "gpt-4o",
        "created_at": 10,
        "output": [],
    }
    part_ref: Final = {"item_id": "msg_synthetic", "output_index": 0, "content_index": 0}
    return (
        {"type": "response.created", "response": response},
        {
            "type": "response.output_item.added",
            "output_index": 0,
            "item": {"id": "msg_synthetic", "type": "message", "role": "assistant", "content": []},
        },
        {"type": "response.content_part.added", **part_ref, "part": {"type": "output_text", "text": ""}},
        {"type": "response.output_text.delta", **part_ref, "delta": "A nonempty partial response."},
        {
            "type": f"response.{terminal}",
            "response": {
                **response,
                "status": terminal,
                "service_tier": service_tier,
                "usage": {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23},
            },
        },
    )


class FiniteProviderStream(httpx.AsyncByteStream):
    def __init__(self, frames: tuple[JsonObject, ...], error: httpx.HTTPError | None = None) -> None:
        self.frames: Final = frames
        self.error: Final = error
        self.closed: Final = anyio.Event()

    async def __aiter__(self) -> AsyncGenerator[bytes, None]:
        for event in self.frames:
            yield b"data: " + _OBJECT.dump_json(event) + b"\n\n"
        if self.error is not None:
            raise self.error

    async def aclose(self) -> None:
        self.closed.set()


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
@pytest.mark.parametrize(
    ("end", "input_value", "prompt"),
    (
        ("empty", "stream-before-first-frame", 11),
        ("created", "stream-single-created", 10),
        ("timeout-empty", "stream-before-first-frame", 11),
        ("timeout-created", "stream-single-created", 10),
        ("item", "stream-after-item", 10),
        ("part", "stream-content-part-only", 11),
        ("failed", "stream-failed-no-output", 12),
        ("error", "stream-error-no-output", 11),
        ("first-error", "stream-error-no-output", 11),
        ("tool-item", "stream-tool-item-only", 11),
        ("empty", "stream-input-long-eof " + "add several words to measure the input estimate. " * 11, 112),
        (
            "empty",
            [
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "input_text",
                            "text": "stream-input-object-eof additional words prove forwarded structure",
                        }
                    ],
                }
            ],
            0,
        ),
    ),
    ids=(
        "empty",
        "created",
        "timeout-empty",
        "timeout-created",
        "item",
        "part",
        "failed",
        "error",
        "first-error",
        "tool-item",
        "long",
        "structured",
    ),
)
async def test_responses_no_output_stream_failure_keeps_sent_prompt_tokens(
    monkeypatch: pytest.MonkeyPatch, path: str, end: str, input_value: JsonValue, prompt: int
) -> None:
    monkeypatch.setattr(litellm, "disable_add_user_agent_to_request_tags", False)
    user_agent: Final = "synthetic-stream-audit/1.0"
    provider_secret: Final = 'synthetic/provider-"quoted"-\\credential'
    provider_url: Final = "https://synthetic-stream.test/v1"
    provider_message: Final = f"synthetic upstream failure {provider_secret} {provider_url}"
    created, item, part, _, _ = responses_frames()
    response_data: Final = _OBJECT.validate_python(created["response"])
    failed: Final[JsonObject] = {
        "type": "response.failed",
        "response": {
            **response_data,
            "status": "failed",
            "error": {"code": "server_error", "message": provider_message},
        },
    }
    error: Final[JsonObject] = {
        "type": "error",
        "sequence_number": 1,
        "code": "server_error",
        "message": provider_message,
    }
    tool: Final[JsonObject] = {
        "type": "response.output_item.added",
        "output_index": 0,
        "item": {"type": "function_call", "id": "fc_test", "call_id": "call_test", "name": "lookup", "arguments": ""},
    }
    frames: Final = {
        "empty": (),
        "created": (created,),
        "timeout-empty": (),
        "timeout-created": ({**created, "sequence_number": 0},),
        "item": (created, item),
        "part": (created, item, part),
        "failed": (created, failed),
        "error": (created, error),
        "first-error": (error,),
        "tool-item": (created, tool),
    }[end]
    timed_out: Final = end.startswith("timeout-")
    timeout_message: Final = f"synthetic accepted read timeout {provider_secret} {provider_url}"
    upstream_body: Final = FiniteProviderStream(frames, httpx.ReadTimeout(timeout_message) if timed_out else None)
    sent: Final = list[JsonObject]()

    def upstream(request: httpx.Request) -> httpx.Response:
        sent.append(_OBJECT.validate_json(request.content))
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=upstream_body)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None, params: Mapping[str, object] | None = None, shared_session: object = None
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {
            "model": "openai/gpt-4o-mini",
            "api_base": provider_url,
            "api_key": provider_secret,
        },
        "model_info": {"id": "synthetic-stream", "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
    }
    monkeypatch.setattr(
        proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0, disable_cooldowns=True)
    )

    class RouteDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {**super().snapshot(token, window), "allowed_routes": ["/responses", "/v1/responses"]}

    database: Final = RouteDatabase()
    app: Final = synthetic_app()
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(approve_session)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis stub
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        response: Final = await client.post(
            path,
            json={"model": _MODEL, "input": input_value, "stream": True, "max_output_tokens": 16},
            headers={"authorization": "Bearer synthetic-key", "user-agent": user_agent},
        )
        if end == "first-error":
            assert response.status_code == 500
            assert _OBJECT.validate_json(response.content)["error"] == {
                "message": "provider_request_failed",
                "type": "internal_server_error",
                "code": "500",
            }
        else:
            assert response.status_code == 200, response.text
            emitted: Final = tuple(
                frame["type"] for frame in frames if frame["type"] not in ("response.failed", "error")
            )
            public_events: Final = assert_stream_events(response, (*emitted, "response.failed"))
            assert all(event["model"] == _MODEL for event in public_events[:-1])
            terminal: Final = _OBJECT.validate_python(public_events[-1]["response"])
            if emitted:
                assert terminal["model"] == _MODEL
            assert terminal.get("usage") is None
            error_body: Final = _OBJECT.validate_python(terminal["error"])
            if timed_out:
                assert error_body["code"] == "request_timeout"
                assert "synthetic accepted read timeout [REDACTED] [REDACTED]" in str(error_body["message"])
                assert public_events[-1]["sequence_number"] == int(bool(emitted))
            else:
                assert error_body == {
                    "message": "synthetic upstream failure [REDACTED] [REDACTED]"
                    if end in ("failed", "error")
                    else _STREAM_EOF_MESSAGE,
                    "code": "server_error",
                }
        assert provider_secret not in response.text and provider_url not in response.text
        (call,) = sent
        assert (call["input"], call["model"], call["stream"]) == (input_value, "gpt-4o-mini", True)
        (fee,) = database.fees
        assert fee.call_id == response.headers["x-litellm-call-id"]
        amount: Final = Decimal("0.001") * prompt if timed_out else Decimal(0)
        assert (fee.status, fee.model_id, fee.prompt, fee.completion, fee.amount) == (
            "failure",
            "synthetic-stream",
            prompt,
            0,
            amount,
        )
        if end != "first-error":
            expected_error: Final = {
                "failed": ("InternalServerError", "server_error"),
                "error": ("InternalServerError", "server_error"),
                "timeout-empty": ("Timeout", "408"),
                "timeout-created": ("Timeout", "408"),
            }.get(end, ("APIConnectionError", "500"))
            assert (fee.error_class, fee.error_code) == expected_error
            assert fee.diagnostic_tags == ("User-Agent: synthetic-stream-audit", f"User-Agent: {user_agent}")
            assert fee.tags == ("parent", f"leaf-{fee.user_id}")
        assert upstream_body.closed.is_set()
        assert database.balance == amount and not ledger.active and not ledger.reserved and not ledger.undelivered


def assert_backup_response_ids(
    public_events: tuple[JsonObject, ...], affinity: ResponseIDSecurity, identity: str
) -> None:
    for event in (public_events[0], public_events[-1]):
        public_id = _OBJECT.validate_python(event["response"])["id"]
        assert isinstance(public_id, str)
        decoded = affinity.authorize(public_id, identity, f"team-{identity}")
        assert decoded is not None
        origin = ResponsesAPIRequestUtils.decode_responses_api_response_id(decoded)
        assert (origin.get("model_id"), origin.get("response_id")) == ("stream-backup", "resp_backup")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("initial", "backup", "repeat", "expected"),
    (
        (0, "ordered", 0, ("primary", "backup")),
        (1, "ordered", 1, ("primary", "backup")),
        (1, "empty", 0, ("primary", "backup")),
        ("lifecycle", "ordered", 0, ("primary", "backup")),
        ("cap", "ordered", 0, ("primary",)),
        (2, "ordered", 0, ("primary",)),
        (4, "ordered", 0, ("primary",)),
        (1, "missing", 0, ("primary",)),
        (1, "forbidden", 0, ("primary",)),
        (1, "cross-model", 0, ("primary", "backup")),
        (1, "revoked", 0, ("primary",)),
        (400, "ordered", 1, ("primary", "backup")),
        (400, "cross-model", 1, ("primary", "backup")),
        (400, "missing", 1, ("primary",)),
        (401, "ordered", 1, ("primary", "primary", "backup")),
        (401, "missing", 1, ("primary",)),
        (401, "forbidden", 1, ("primary",)),
        (401, "cross-model", 1, ("primary", "backup")),
        (403, "ordered", 1, ("primary", "primary", "backup")),
        (403, "missing", 1, ("primary", "primary")),
        (403, "forbidden", 1, ("primary", "primary")),
        (403, "cross-model", 1, ("primary", "primary", "backup")),
        (408, "ordered", 1, ("primary", "primary", "backup")),
        (408, "missing", 1, ("primary", "primary")),
        (408, "forbidden", 1, ("primary", "primary")),
        (408, "cross-model", 1, ("primary", "primary", "backup")),
        (429, "ordered", 1, ("primary", "primary", "backup")),
        (429, "missing", 1, ("primary", "primary")),
        (499, "ordered", 1, ("primary", "backup")),
        (499, "missing", 1, ("primary",)),
        (499, "forbidden", 1, ("primary",)),
        (499, "cross-model", 1, ("primary", "backup")),
        (500, "ordered", 1, ("primary", "primary", "backup")),
        (500, "missing", 1, ("primary", "primary")),
        (500, "forbidden", 1, ("primary", "primary")),
        (500, "cross-model", 1, ("primary", "primary", "backup")),
        (500, "revoked", 1, ("primary",)),
        (503, "cross-model", 1, ("primary", "primary", "backup")),
        (503, "missing", 1, ("primary", "primary")),
    ),
)
async def test_responses_stream_fallback_preserves_public_events_and_single_fee(
    monkeypatch: pytest.MonkeyPatch, initial: int | str, backup: str, repeat: int, expected: tuple[str, ...]
) -> None:
    key: Final = "synthetic-stream-fallback"
    identity: Final = fingerprint(key)
    backup_model: Final = "backup-group" if backup in {"cross-model", "forbidden"} else _MODEL
    calls: Final = list[str]()
    checks: Final = list[str]()
    bodies: Final = list[FiniteProviderStream]()
    fixture: Final = responses_frames()
    backup_input: Final = "stream-input-long-eof " + "add several words to measure the input estimate. " * 11

    def java_hook(request: httpx.Request) -> httpx.Response:
        checks.append(str(_OBJECT.validate_json(request.content)["requestId"]))
        if backup == "revoked" and len(checks) == 2:
            return httpx.Response(403, json={"errorCode": "SESSION_KEY_NOT_ACTIVE"})
        return approve_session(request)

    def upstream(request: httpx.Request) -> httpx.Response:
        name: Final = request.url.host.removesuffix(".test")
        assert len(checks) == len(calls) + 1
        if name == "backup":
            assert all(body.closed.is_set() for body in bodies)
        sent: Final = _OBJECT.validate_json(request.content)
        assert sent["input"] == (backup_input if name == "backup" and backup == "empty" else "partial-stream")
        calls.append(name)
        assert request.url.path == "/v1/responses"
        if name == "primary" and isinstance(initial, int) and initial >= 400:
            return httpx.Response(
                initial, headers={"retry-after": "0"}, json={"error": {"message": "synthetic provider detail"}}
            )
        created: Final = _OBJECT.validate_python(fixture[0]["response"])
        completed: Final = _OBJECT.validate_python(fixture[-1]["response"])
        frames: Final[tuple[JsonObject, ...]] = (
            {"type": "response.created", "response": {**created, "id": f"resp_{name}", "status": "in_progress"}},
            *fixture[1:-1],
            {"type": "response.completed", "response": {**completed, "id": f"resp_{name}", "service_tier": None}},
        )
        pending: Final[tuple[JsonObject, ...]] = (
            frames[0],
            {"type": "response.in_progress", "response": frames[0]["response"]},
        )
        primary: Final = (
            frames[:initial]
            if isinstance(initial, int)
            else pending
            if initial == "lifecycle"
            else (pending[-1],) * 201
        )
        selected: Final = primary if name == "primary" else () if backup == "empty" else frames
        failure: Final = httpx.RemoteProtocolError("synthetic truncated response body") if name == "primary" else None
        body: Final = FiniteProviderStream(selected, failure)
        bodies.append(body)
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=body)

    def deployment(name: str, group: str, order: int, rate: float) -> DeploymentTypedDict:
        return {
            "model_name": group,
            "litellm_params": {
                "model": "openai/gpt-4o",
                "api_base": f"https://{name}.test/v1",
                "api_key": "synthetic-provider-key",
            },
            "model_info": {
                "id": f"stream-{name}",
                "order": order,
                "input_cost_per_token": rate,
                "output_cost_per_token": rate * 2,
            },
        }

    class ModelDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            allowed: Final = list[JsonValue]((_MODEL, backup_model) if backup == "cross-model" else (_MODEL,))
            return {
                **super().snapshot(token, window),
                "models": allowed,
                "daswork_allowed_models": allowed,
                "max_parallel_requests": 1 if os.environ.get("DASWORK_TEST_REDIS_URL") else None,
            }

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str | None = None, params: Mapping[str, object] | None = None, shared_session: object = None
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    router: Final = Router(
        model_list=[
            *([deployment("backup", backup_model, 2, 0.01)] if backup not in {"missing", "empty"} else []),
            deployment("primary", _MODEL, 1, 0.001),
        ],
        fallbacks=[{_MODEL: [backup_model]}] if backup_model != _MODEL else [],
        num_retries=repeat,
        disable_cooldowns=True,
    )
    router.apply(
        ChangeSet(
            upsert=tuple(
                RouterDeployment.model_validate(
                    {
                        **candidate,
                        "litellm_params": {**candidate["litellm_params"], "extra_body": {"input": backup_input}},
                    }
                )
                for candidate in ((deployment("backup", backup_model, 2, 0.01),) if backup == "empty" else ())
            )
        )
    )
    monkeypatch.setattr(proxy_server, "llm_router", router)
    database: Final = ModelDatabase()
    app: Final = synthetic_app()
    affinity: Final = ResponseIDSecurity(SecretStr("synthetic-signing-key"))
    async with (
        handler.client,
        stream_fallback_limit_cache() as coordination,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(java_hook)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW, response_ids=affinity)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        limiter: Final = (
            PROXY_MaxParallelRequestsHandler_v3(InternalUsageCache(DualCache(redis_cache=coordination)))
            if coordination is not None
            else None
        )
        app.dependency_overrides[rate_limiter_dep] = lambda: limiter
        response: Final = await client.post(
            "/v1/responses",
            json={"model": _MODEL, "input": "partial-stream", "stream": True, "max_output_tokens": 16},
            headers={"authorization": f"Bearer {key}"},
        )
        (fee,) = database.fees
        assert fee.call_id == response.headers["x-litellm-call-id"]
        assert tuple(calls) == expected
        assert checks == [fee.call_id] * (len(calls) + (backup == "revoked"))
        assert all(body.closed.is_set() for body in bodies)
        assert not ledger.active and not ledger.reserved and not ledger.undelivered
        if limiter is not None:
            available: Final = await limiter.should_rate_limit(
                (RateLimitDescriptor(key="api_key", value=identity, rate_limit={"max_parallel_requests": 1}),),
                parallel_slot_id="after-stream",
                require_redis=True,
            )
            assert available["overall_code"] == "OK"
            await limiter.release_key_parallel_slot(identity, "after-stream")
        if backup == "empty":
            assert response.status_code == 200, response.text
            assert_stream_events(response, ("response.failed",))
            assert (fee.status, fee.model_id, fee.amount, fee.prompt, fee.completion) == (
                "failure",
                "stream-backup",
                0,
                112,
                0,
            )
            return
        if expected[-1] == "backup":
            assert response.status_code == 200, response.text
            assert (fee.status, fee.model_id, fee.model, fee.amount, fee.prompt, fee.completion) == (
                "success",
                "stream-backup",
                backup_model,
                Decimal("0.26"),
                20,
                3,
            )
            public_events: Final = assert_stream_events(response, tuple(frame["type"] for frame in fixture))
            assert all(event["model"] == backup_model for event in public_events)
            assert all(
                _OBJECT.validate_python(event["response"])["model"] == backup_model
                for event in (public_events[0], public_events[-1])
            )
            assert_backup_response_ids(public_events, affinity, identity)
        else:
            assert fee.status == "failure" and fee.model_id == "stream-primary"
            if backup == "revoked" and isinstance(initial, int) and initial >= 400:
                assert (response.status_code, fee.amount, fee.error_code) == (400, Decimal(0), "400")
                assert _OBJECT.validate_json(response.content)["error"] == {
                    "message": "NATIVE_SESSION_CHECK_UNAVAILABLE",
                    "type": "daswork_policy_rejected",
                }
            elif isinstance(initial, int) and initial >= 400:
                assert response.status_code == initial and fee.amount == 0 and fee.error_code == str(initial)
                category: Final = {
                    401: "authentication_error",
                    403: "permission_error",
                    429: "throttling_error",
                    500: "internal_server_error",
                    503: "internal_server_error",
                }.get(initial, "invalid_request_error")
                error: Final = _OBJECT.validate_json(response.content)["error"]
                assert isinstance(error, dict) and "synthetic provider detail" in str(error["message"])
                assert "x-litellm-response-cost-original" not in response.headers
                assert {name: value for name, value in error.items() if name != "message"} == {
                    "type": category,
                    "code": str(initial),
                    "param": None,
                }
            else:
                assert response.status_code == 200, response.text
                types: Final = (
                    ("response.in_progress",) * 201
                    if initial == "cap"
                    else tuple(frame["type"] for frame in fixture[: initial if isinstance(initial, int) else 0])
                )
                assert_stream_events(response, (*types, "response.failed"))
                if initial == 4:
                    assert fee.completion == 6
                    assert fee.amount == Decimal(fee.prompt + 2 * fee.completion) / 1000
                else:
                    assert (fee.amount, fee.completion) == (0, 0)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "case", ("before-text", "before-text-backup-failed", "after-text", "backup-failed", "revoked", "tool-started")
)
async def test_responses_in_band_rate_limit_continues_only_with_admission(
    monkeypatch: pytest.MonkeyPatch, case: str
) -> None:
    fixture: Final = responses_frames()
    response_data: Final = _OBJECT.validate_python(fixture[0]["response"])
    measured: Final[JsonObject] = {"input_tokens": 10, "output_tokens": 8, "total_tokens": 18}
    sent: Final = list[tuple[str, JsonObject]]()
    checks: Final = list[str]()
    streams: Final = list[FiniteProviderStream]()
    before_text: Final = case.startswith("before-text")
    backup_failed: Final = case.endswith("backup-failed")

    def java_hook(request: httpx.Request) -> httpx.Response:
        checks.append(str(_OBJECT.validate_json(request.content)["requestId"]))
        if case == "revoked" and len(checks) == 2:
            return httpx.Response(403, json={"errorCode": "SESSION_KEY_NOT_ACTIVE"})
        return approve_session(request)

    def upstream(request: httpx.Request) -> httpx.Response:
        name: Final = request.url.host.removesuffix(".test")
        assert len(checks) == len(sent) + 1
        assert all(stream.closed.is_set() for stream in streams)
        sent.append((name, _OBJECT.validate_json(request.content)))
        failure: Final = name == "primary" or backup_failed
        terminal: Final = "failed" if failure else "completed"
        response: Final = {**response_data, "id": f"resp_{name}"}
        terminal_response: Final[JsonObject] = {
            **response,
            "status": terminal,
            "usage": dict(measured),
            "error": {"code": "rate_limit_exceeded", "message": "synthetic rate limit"} if failure else None,
        }
        tool: Final[JsonObject] = {
            "type": "response.output_item.added",
            "output_index": 0,
            "item": {
                "type": "function_call",
                "id": "fc_test",
                "call_id": "call_test",
                "name": "lookup",
                "arguments": "",
            },
        }
        output: Final = (
            (tool,) if case == "tool-started" else fixture[1:-1] if name == "primary" and not before_text else ()
        )
        frames: Final[tuple[JsonObject, ...]] = (
            {"type": "response.created", "response": {**response, "status": "in_progress"}},
            *output,
            {"type": f"response.{terminal}", "response": dict(terminal_response)},
        )
        stream: Final = FiniteProviderStream(frames)
        streams.append(stream)
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=stream)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str, params: Mapping[str, object] | None = None, shared_session: object = None
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    deployments: Final = list[DeploymentTypedDict]()
    for name, order, input_rate, output_rate in (("primary", 1, 0.001, 0.002), ("backup", 2, 0.003, 0.004)):
        deployments.append(
            {
                "model_name": _MODEL,
                "litellm_params": {"model": "openai/gpt-4o", "api_base": f"https://{name}.test/v1", "api_key": "test"},
                "model_info": {
                    "id": name,
                    "order": order,
                    "input_cost_per_token": input_rate,
                    "output_cost_per_token": output_rate,
                },
            }
        )
    monkeypatch.setattr(
        proxy_server, "llm_router", Router(model_list=deployments, num_retries=0, disable_cooldowns=True)
    )
    app: Final = synthetic_app()
    database: Final = RecordingDatabase()
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(java_hook)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # invariant Redis stub
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        response: Final = await client.post(
            "/v1/responses",
            json={"model": _MODEL, "input": "partial-stream", "stream": True, "max_output_tokens": 64},
            headers={"authorization": "Bearer synthetic-stream-fallback"},
        )
    (fee,) = database.fees
    hopped: Final = case not in ("revoked", "tool-started")
    failed: Final = backup_failed or case in ("revoked", "tool-started")
    assert response.status_code == 200 and response.headers["content-type"] == "text/event-stream; charset=utf-8"
    assert tuple(name for name, _ in sent) == (("primary", "backup") if hopped else ("primary",))
    assert checks == [fee.call_id] * (1 if case == "tool-started" else 2)
    assert (fee.model_id, fee.amount, fee.prompt, fee.completion) == (
        "primary",
        Decimal("0.088" if hopped else "0.026"),
        20 if hopped else 10,
        16 if hopped else 8,
    )
    assert (fee.status, fee.error_code) == (("failure", "429") if failed else ("success", None))
    assert response.headers["x-litellm-model-id"] == ("backup" if before_text else "primary")
    if backup_failed or not before_text:
        expected_breakdown: Final = {
            "original": "0.062" if before_text else "0.0",
            "input": "0.03" if before_text else "0.0",
            "output": "0.032" if before_text else "0.0",
            "discount-amount": "0.0",
            "margin-amount": "0.0",
            "margin-percent": "0.0",
            "tool-usage": "0.0",
        }
        assert {name: response.headers.get(f"x-litellm-response-cost-{name}") for name in expected_breakdown} == (
            expected_breakdown
        )
        assert "x-litellm-response-cost" not in response.headers
    assert all(stream.closed.is_set() for stream in streams)
    assert not ledger.active and not ledger.reserved and not ledger.undelivered
    lifecycle: Final = ("response.created",)
    preceding: Final = (
        ()
        if before_text
        else (*lifecycle, "response.output_item.added")
        if case == "tool-started"
        else tuple(frame["type"] for frame in fixture[:-1])
    )
    events: Final = assert_stream_events(
        response, (*preceding, *(lifecycle if hopped else ()), "response.failed" if failed else "response.completed")
    )
    if not failed:
        assert _OBJECT.validate_python(events[-1]["response"])["usage"] == {
            "input_tokens": 20,
            "output_tokens": 16,
            "total_tokens": 36,
        }
    if hopped:
        backup_body: Final = sent[1][1]
        if before_text:
            assert (backup_body["input"], backup_body["max_output_tokens"]) == ("partial-stream", 64)
        else:
            assert backup_body["max_output_tokens"] == 58
            assert isinstance(backup_body["input"], list)
            assert "A nonempty partial response." in _OBJECT.dump_json(backup_body).decode()


@pytest.mark.asyncio
@pytest.mark.parametrize("primary_emits_text", (False, True))
async def test_responses_cached_stream_fallback_rechecks_session(
    monkeypatch: pytest.MonkeyPatch, primary_emits_text: bool
) -> None:
    backup_model: Final = "backup-group"
    backup_text: Final = "response from the warm backup"
    checks: Final = list[str]()
    sends: Final = list[str]()
    streams: Final = list[FiniteProviderStream]()
    revoke_after_primary: Final = anyio.Event()
    primary_started: Final = anyio.Event()

    def java_hook(request: httpx.Request) -> httpx.Response:
        checks.append(str(_OBJECT.validate_json(request.content)["requestId"]))
        if revoke_after_primary.is_set() and primary_started.is_set():
            return httpx.Response(403, json={"errorCode": "SESSION_KEY_NOT_ACTIVE"})
        return approve_session(request)

    def provider_events(host: str) -> tuple[JsonObject, ...]:
        frames: Final = responses_frames()
        terminal: Final = _OBJECT.validate_python(frames[-1]["response"])
        if host == "primary.test":
            if revoke_after_primary.is_set():
                primary_started.set()
            emitted: Final = frames[:-1] if primary_emits_text else frames[:1]
            failed: Final[JsonValue] = {
                **terminal,
                "status": "failed",
                "error": {"code": "rate_limit_exceeded", "message": "synthetic rate limit"},
            }
            return (*emitted, {"type": "response.failed", "response": failed})
        message: Final[JsonValue] = {
            "type": "message",
            "id": "msg_backup",
            "status": "completed",
            "role": "assistant",
            "content": [{"type": "output_text", "text": backup_text, "annotations": []}],
        }
        completed: Final[JsonValue] = {**terminal, "id": "resp_warm_backup", "output": [message]}
        return (*frames[:3], {**frames[3], "delta": backup_text}, {**frames[-1], "response": completed})

    def upstream(request: httpx.Request) -> httpx.Response:
        assert all(stream.closed.is_set() for stream in streams)
        host: Final = request.url.host
        assert host in ("primary.test", "backup.test")
        sends.append(host)
        stream: Final = FiniteProviderStream(provider_events(host))
        streams.append(stream)
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=stream)

    class ModelDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {
                **super().snapshot(token, window),
                "models": [_MODEL, backup_model],
                "daswork_allowed_models": [_MODEL, backup_model],
            }

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(
        llm_provider: str, params: Mapping[str, object] | None = None, shared_session: object = None
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    app_cache: Final = Cache(supported_call_types=["aresponses"])
    cache_backend: Final = app_cache.cache
    assert isinstance(cache_backend, InMemoryCache)
    monkeypatch.setattr(litellm, "cache", app_cache)
    deployments: Final[tuple[DeploymentTypedDict, ...]] = tuple(
        {
            "model_name": group,
            "litellm_params": {"model": "openai/gpt-4o", "api_base": f"https://{host}.test/v1", "api_key": "synthetic"},
            "model_info": {"id": host, "input_cost_per_token": 0.001, "output_cost_per_token": 0.002},
        }
        for host, group in (("primary", _MODEL), ("backup", backup_model))
    )
    monkeypatch.setattr(
        proxy_server,
        "llm_router",
        Router(
            model_list=list(deployments),
            fallbacks=[{_MODEL: [backup_model]}],
            num_retries=0,
            disable_cooldowns=True,
            cache_responses=True,
        ),
    )
    app: Final = synthetic_app()
    database: Final = ModelDatabase()
    async with (
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(java_hook)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # invariant Redis stub
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")

        async def run() -> httpx.Response:
            return await client.post(
                "/v1/responses",
                headers={"authorization": "Bearer synthetic"},
                json={"model": _MODEL, "input": "cache-fallback", "stream": True, "max_output_tokens": 64},
            )

        warm: Final = await run()
        assert warm.status_code == 200 and backup_text in warm.text
        assert sends == ["primary.test", "backup.test"]
        # The native stream persists the terminal response in a background task.
        with anyio.fail_after(2):
            while not await cache_backend.async_get_oldest_n_keys(1):
                await anyio.sleep(0.01)
        hot: Final = await run()
        assert hot.status_code == 200 and backup_text in hot.text
        assert sends == ["primary.test", "backup.test", "primary.test"]
        revoke_after_primary.set()
        denied: Final = await run()
        assert sends == ["primary.test", "backup.test", "primary.test", "primary.test"]
        assert backup_text not in denied.text
        assert "NATIVE_SESSION_CHECK_UNAVAILABLE" in denied.text
        assert "response.completed" not in denied.text
        assert denied.status_code == (200 if primary_emits_text else 400)
        assert checks.count(denied.headers["x-litellm-call-id"]) == 2
        (_, hot_fee, fee) = database.fees
        assert hot_fee.cache_hit and hot_fee.cache_key
        assert (fee.status, fee.error_code, fee.model_id) == ("failure", "400", "primary")
        assert (fee.prompt, fee.completion, fee.amount) == (20, 3, Decimal("0.026"))
        assert not fee.cache_hit and fee.cache_key is None
        assert not ledger.active and not ledger.reserved and not ledger.undelivered
        assert all(stream.closed.is_set() for stream in streams)


@asynccontextmanager
async def stream_fallback_limit_cache() -> AsyncGenerator[RedisCache | None, None]:
    url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    cache: Final = RedisCache(url=url, namespace=f"test-stream-fallback-{uuid4().hex}") if url else None
    try:
        yield cache
    finally:
        if cache is not None:
            await cache.disconnect()


def assert_stream_events(response: httpx.Response, expected: tuple[JsonValue, ...]) -> tuple[JsonObject, ...]:
    data: Final = tuple(line.removeprefix("data: ") for line in response.text.splitlines() if line.startswith("data: "))
    assert data[-1] == "[DONE]" and data.count("[DONE]") == 1
    events: Final = tuple(_OBJECT.validate_json(line) for line in data[:-1])
    assert tuple(event["type"] for event in events) == expected
    return events


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("last_event", "tokens_and_amount", "change_price", "coalesced"),
    (
        ("response.created", None, False, False),
        ("response.failed", (9, 0, "0.009"), False, False),
        ("response.content_part.added", None, False, False),
        ("response.output_text.delta", (9, 6, "0.021"), False, False),
        ("response.completed", (20, 3, "0.098"), False, False),
        ("response.completed", (20, 3, "0.072"), True, False),
        ("response.incomplete", (20, 3, "0.098"), False, False),
        ("response.output_text.delta", (9, 6, "0.021"), False, True),
        ("response.completed", (20, 3, "0.098"), False, True),
        ("response.incomplete", (20, 3, "0.098"), False, True),
    ),
)
async def test_responses_disconnect_releases_stream_and_settles_once(
    monkeypatch: pytest.MonkeyPatch,
    last_event: str,
    tokens_and_amount: tuple[int, int, str] | None,
    change_price: bool,
    coalesced: bool,
) -> None:
    frames: Final = responses_frames(
        service_tier="default" if change_price else "priority",
        terminal="incomplete" if last_event == "response.incomplete" else "completed",
    )
    timed_out: Final = last_event in ("response.created", "response.failed")
    end: Final = (
        1 if timed_out else next(index for index, frame in enumerate(frames, start=1) if frame["type"] == last_event)
    )
    terminal_allowed: Final = anyio.Event() if change_price else None
    upstream: Final = (
        FiniteProviderStream(frames[:end], httpx.ReadTimeout("synthetic accepted stream timeout"))
        if timed_out
        else PausedProviderStream(frames[:end], terminal_allowed=terminal_allowed, coalesced=coalesced)
    )
    disconnect_event: Final = "response.output_text.delta" if coalesced else last_event
    model_id: Final = "disconnect-price-edit"
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {
            "model": "openai/gpt-4o",
            "api_base": "https://synthetic-disconnect.test/v1",
            "api_key": "synthetic-provider",
        },
        "model_info": {
            "id": model_id,
            "input_cost_per_token": 0.001,
            "output_cost_per_token": 0.002,
        },
    }
    router: Final = Router(model_list=[], num_retries=0) if change_price or timed_out else None

    async def provider(request: httpx.Request) -> httpx.Response:
        sent: Final = _OBJECT.validate_json(request.content)
        assert sent["model"] == "gpt-4o" and sent["stream"] is True
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=upstream)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(provider))

    def transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    class SyntheticRouting:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            **options: object,  # kwargs-ok: match the router endpoint accepting provider parameters
        ) -> ResponsesAPIStreamingIterator:
            call_id: Final = options.get("litellm_call_id")
            assert isinstance(call_id, str)
            model: Final = "gpt-4o"
            return ResponsesAPIStreamingIterator(
                response=httpx.Response(200, stream=upstream, request=httpx.Request("POST", "https://test/upstream")),
                model=model,
                responses_api_provider_config=OpenAIResponsesAPIConfig(),
                logging_obj=Logging(model, "partial-stream", True, "aresponses", _NOW, call_id, "synthetic-function"),
                custom_llm_provider="openai",
                request_data={"input": options["input"]},
            )

    if router is None:
        monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
        monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", SyntheticRouting)
    else:
        router.apply(ChangeSet(upsert=(RouterDeployment.model_validate(deployment),)))
        monkeypatch.setattr(proxy_server, "llm_router", router)
        monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", transport)
    monkeypatch.setattr(proxy_server, "general_settings", {"cancel_on_disconnect": True})
    database: Final = RecordingDatabase()
    app: Final = synthetic_app()
    disconnect: Final = anyio.Event()
    sent_headers: Final = list[tuple[bytes, bytes]]()
    sent_bodies: Final = list[bytes]()
    requested: Final = anyio.Event()
    request_body: Final = _OBJECT.dump_json(
        {"model": _MODEL, "input": "partial-stream", "stream": True, "max_output_tokens": 8}
    )
    scope: Final[Scope] = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "scheme": "http",
        "method": "POST",
        "path": "/v1/responses",
        "root_path": "",
        "query_string": b"",
        "headers": [(b"authorization", b"Bearer synthetic-key"), (b"content-type", b"application/json")],
    }

    async def receive() -> Message:
        if not requested.is_set():
            requested.set()
            return {"type": "http.request", "body": request_body, "more_body": False}
        await disconnect.wait()
        return {"type": "http.disconnect"}

    async def send(message: Message) -> None:
        event: Final = _ASGI_MESSAGE.validate_python(message)
        if event["type"] == "http.response.start":
            assert event["status"] == 200
            sent_headers.extend(_ASGI_HEADERS.validate_python(event["headers"]))
        body: Final = event.get("body")
        if (
            router is not None
            and terminal_allowed is not None
            and not terminal_allowed.is_set()
            and isinstance(body, bytes)
            and b"response.output_text.delta" in body
        ):
            updated: Final = RouterDeployment.model_validate(
                {
                    **deployment,
                    "model_info": {
                        "id": model_id,
                        "input_cost_per_token": 0.003,
                        "output_cost_per_token": 0.004,
                    },
                }
            )
            router.apply(ChangeSet(upsert=(updated,)))
            terminal_allowed.set()
        if isinstance(body, bytes):
            sent_bodies.append(body)
            if disconnect_event.encode() in body:
                disconnect.set()
                if coalesced:
                    await anyio.sleep_forever()

    async with handler.client, Redis(decode_responses=False) as redis, httpx.AsyncClient() as client:
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
        with anyio.fail_after(2):
            await app(scope, receive, send)
        assert disconnect.is_set()
        assert upstream.closed.is_set()
        assert not coalesced or (isinstance(upstream, PausedProviderStream) and not upstream.read_past_frames.is_set())
        assert not ledger.active and not ledger.reserved and not ledger.undelivered
        if last_event == "response.created":
            assert len(sent_bodies) == 1 and b"response.created" in sent_bodies[0]
        assert_disconnected_stream_fee(database, sent_headers, last_event, timed_out, tokens_and_amount)


@pytest.mark.asyncio
async def test_routed_proxy_call_cancels_provider_when_parallel_hook_rejects() -> None:
    started: Final = anyio.Event()
    closed: Final = anyio.Event()

    async def provider_call() -> None:
        started.set()
        try:
            await anyio.sleep_forever()
        finally:
            closed.set()

    async def moderate() -> None:
        await started.wait()
        raise HTTPException(status_code=403, detail="synthetic moderation rejection")

    tasks: Final = (asyncio.create_task(moderate()), asyncio.create_task(provider_call()))
    with anyio.fail_after(2), pytest.raises(HTTPException) as error:
        await await_routed_proxy_call(
            Request({"type": "http"}),
            asyncio.gather(*tasks),
            cancel_on_disconnect=False,
            tasks=tasks,
        )
    assert error.value.status_code == 403 and closed.is_set()


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
async def test_responses_disconnect_cancels_provider_open(monkeypatch: pytest.MonkeyPatch, path: str) -> None:
    requested: Final = anyio.Event()
    sent_to_provider: Final = anyio.Event()
    cancelled: Final = anyio.Event()
    request_body: Final = _OBJECT.dump_json({"model": _MODEL, "input": "waiting-for-headers", "stream": True})
    messages: Final = list[JsonObject]()
    starts: Final = list[tuple[bytes, bytes]]()

    async def upstream(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/responses" and not sent_to_provider.is_set()
        sent_to_provider.set()
        try:
            await anyio.sleep_forever()
        except anyio.get_cancelled_exc_class():
            cancelled.set()
            raise
        raise AssertionError("provider should be cancelled before sending headers")

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    router: Final = Router(
        model_list=[
            {
                "model_name": _MODEL,
                "litellm_params": {
                    "model": "openai/gpt-4o",
                    "api_base": "https://synthetic-disconnect.test/v1",
                    "api_key": "synthetic-provider",
                },
                "model_info": {"id": "disconnect-before-headers"},
            }
        ],
        num_retries=0,
    )
    monkeypatch.setattr(proxy_server, "llm_router", router)
    monkeypatch.setattr(proxy_server, "general_settings", {"cancel_on_disconnect": True})
    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", transport)

    scope: Final[Scope] = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "scheme": "http",
        "method": "POST",
        "path": path,
        "root_path": "",
        "query_string": b"",
        "headers": [(b"authorization", b"Bearer synthetic-key"), (b"content-type", b"application/json")],
    }

    async def receive() -> Message:
        if not requested.is_set():
            requested.set()
            return {"type": "http.request", "body": request_body, "more_body": False}
        await sent_to_provider.wait()
        return {"type": "http.disconnect"}

    async def send(message: Message) -> None:
        event: Final = _ASGI_MESSAGE.validate_python(message)
        if event["type"] == "http.response.start":
            assert event["status"] == 499
            starts.extend(_ASGI_HEADERS.validate_python(event["headers"]))
        if event["type"] == "http.response.body":
            body: Final = event["body"]
            assert isinstance(body, bytes)
            messages.append(_OBJECT.validate_json(body))

    class BothRoutesDatabase(RecordingDatabase):
        def snapshot(self, token: str, window: str) -> JsonObject:
            return {**super().snapshot(token, window), "allowed_routes": ["/responses", "/v1/responses"]}

    database: Final = BothRoutesDatabase()
    app: Final = synthetic_app()
    async with handler.client, Redis(decode_responses=False) as redis, httpx.AsyncClient() as client:
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")
        with anyio.fail_after(2):
            await app(scope, receive, send)

    assert cancelled.is_set()
    (message,) = messages
    error: Final = _OBJECT.validate_python(message["error"])
    assert error["message"] == LITELLM_CLIENT_DISCONNECT_DETAIL
    (fee,) = database.fees
    assert (fee.status, fee.error_code, fee.amount) == ("failure", "499", Decimal(0))
    assert (b"x-litellm-call-id", fee.call_id.encode()) in starts
    assert not ledger.active and not ledger.reserved and not ledger.undelivered


def assert_disconnected_stream_fee(
    database: RecordingDatabase,
    sent_headers: Sequence[tuple[bytes, bytes]],
    last_event: str,
    timed_out: bool,
    tokens_and_amount: tuple[int, int, str] | None,
) -> None:
    if tokens_and_amount is None:
        assert database.fees == []
        assert database.balance == 0
    else:
        prompt, completion, amount = tokens_and_amount
        (fee,) = database.fees
        assert (b"x-litellm-call-id", fee.call_id.encode()) in sent_headers
        if last_event in ("response.incomplete", "response.output_text.delta"):
            assert fee.request_id is not None
            assert (
                ResponsesAPIRequestUtils.decode_previous_response_id_to_original_previous_response_id(fee.request_id)
                == "resp_synthetic"
            )
        assert (fee.status, fee.prompt, fee.completion, fee.amount) == (
            "failure" if timed_out else "success",
            prompt,
            completion,
            Decimal(amount),
        )
        if timed_out:
            assert (fee.error_code, fee.error_class) == ("408", "Timeout")
        assert database.balance == fee.amount


@pytest.mark.asyncio
@pytest.mark.parametrize("end", ("complete", "provider_error", "disconnect"))
async def test_session_key_parallel_limit_frees_the_original_slot(  # noqa: C901  # the scenario coordinates provider and ASGI lifetimes
    monkeypatch: pytest.MonkeyPatch, end: str
) -> None:
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("Redis is required for session Key concurrency")

    class KeyDatabase(RecordingDatabase):
        capped_token: Final = fingerprint("synthetic-capped")

        def __init__(self) -> None:
            super().__init__()
            self.maximum = "20"
            self.parallel_limit: int | None = 1

        def snapshot(self, token: str, window: str) -> JsonObject:
            return {
                **super().snapshot(token, window),
                "allowed_routes": ["/v1/responses", "/responses"],
                "user_id": "shared-user",
                "team_id": "shared-team",
                "max_parallel_requests": self.parallel_limit if token == self.capped_token else 1,
            }

    provider_entered: Final = anyio.Event()
    provider_closed: Final = anyio.Event()
    allow_provider: Final = anyio.Event()
    first_text: Final = anyio.Event()
    requests: Final = list[str]()
    frames: Final = responses_frames()

    class StreamEvent(BaseModel):
        model_config = ConfigDict(frozen=True, extra="allow")

        type: str

    async def provider_stream() -> AsyncGenerator[StreamEvent, None]:
        try:
            for frame in frames[:-1]:
                yield StreamEvent.model_validate(frame)
            await allow_provider.wait()
            yield StreamEvent.model_validate(frames[-1])
        finally:
            provider_closed.set()

    class RoutingBoundary:
        def __init__(self, router: Router) -> None:
            pass

        async def aresponses(
            self,
            *,
            input: JsonValue,
            **options: object,  # kwargs-ok: router endpoint options
        ) -> AsyncGenerator[object, None] | SyntheticResponse:
            assert isinstance(input, str)
            requests.append(input)
            if input != "held":
                return SyntheticResponse(status="completed", usage={"input_tokens": 1, "output_tokens": 1})
            provider_entered.set()
            if end == "provider_error":
                await allow_provider.wait()
                raise PublicError(503, "synthetic_provider_unavailable")
            return provider_stream()

    monkeypatch.setattr("litellm.proxy.route_llm_request.RoutingContext", RoutingBoundary)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", response_deployment)
    monkeypatch.setenv("LITELLM_RATE_LIMIT_WINDOW_SIZE", "60")
    coordination: Final = RedisCache(url=redis_url, namespace=f"test-key-parallel-{uuid4().hex}")
    limiter: Final = PROXY_MaxParallelRequestsHandler_v3(InternalUsageCache(DualCache(redis_cache=coordination)))
    app: Final = synthetic_app()
    database: Final = KeyDatabase()
    disconnect: Final = anyio.Event()
    request_read: Final = anyio.Event()
    status_codes: Final = list[int]()
    body: Final = _OBJECT.dump_json(
        {"model": _MODEL, "input": "held", "max_output_tokens": 16, "stream": end != "provider_error"}
    )
    scope: Final[Scope] = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "scheme": "http",
        "method": "POST",
        "path": "/v1/responses",
        "root_path": "",
        "query_string": b"",
        "headers": [(b"authorization", b"Bearer synthetic-capped"), (b"content-type", b"application/json")],
    }

    async def asgi(scope: Scope, receive: Receive, send: Send) -> None:
        await app({**scope, "state": {"rate_limiter": limiter}}, receive, send)

    async def receive() -> Message:
        if not request_read.is_set():
            request_read.set()
            return {"type": "http.request", "body": body, "more_body": False}
        await disconnect.wait()
        return {"type": "http.disconnect"}

    async def send(message: Message) -> None:
        event: Final = _ASGI_MESSAGE.validate_python(message)
        if event["type"] == "http.response.start":
            status: Final = event["status"]
            assert isinstance(status, int)
            status_codes.append(status)
        payload: Final = event.get("body")
        if isinstance(payload, bytes) and b"response.output_text.delta" in payload:
            first_text.set()

    try:
        async with (
            Redis(decode_responses=False) as redis,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=asgi), base_url="http://test") as client,
        ):
            ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            ledger.ready = True
            app.dependency_overrides[ledger_dep] = lambda: ledger
            app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

            async def invoke(key: str, input_text: str) -> httpx.Response:
                return await client.post(
                    "/responses",
                    headers={"authorization": f"Bearer {key}"},
                    json={"model": _MODEL, "input": input_text, "max_output_tokens": 16},
                )

            with anyio.fail_after(8):
                async with anyio.create_task_group() as tasks:
                    tasks.start_soon(asgi, scope, receive, send)
                    await provider_entered.wait()
                    if end != "provider_error":
                        await first_text.wait()
                    denied: Final = await invoke("synthetic-capped", "denied")
                    assert denied.status_code == 429, denied.text
                    assert (denied.headers["rate_limit_type"], denied.headers["retry-after"]) == (
                        "max_parallel_requests",
                        "60",
                    )
                    rejected: Final = tuple(
                        fee for fee in database.fees if fee.call_id == denied.headers["x-litellm-call-id"]
                    )
                    (fee,) = rejected
                    assert (fee.error_code, fee.amount, fee.prompt, fee.completion) == ("429", 0, 0, 0)
                    assert requests == ["held"]
                    other: Final = await invoke("synthetic-other", "other")
                    assert other.status_code == 200, other.text
                    assert (await invoke("synthetic-capped", "still-held")).status_code == 429
                    database.parallel_limit = None
                    if end == "disconnect":
                        disconnect.set()
                    else:
                        allow_provider.set()
                assert status_codes == ([503] if end == "provider_error" else [200])
                if end != "provider_error":
                    assert provider_closed.is_set()
                database.parallel_limit = 1
                after: Final = await invoke("synthetic-capped", "after")
                assert after.status_code == 200, after.text
            assert requests == ["held", "other", "after"]
            assert len({fee.call_id for fee in database.fees}) == len(database.fees)
            assert not ledger.active and not ledger.reserved and not ledger.undelivered
    finally:
        await coordination.disconnect()


@pytest.mark.asyncio
async def test_batch_seals_before_query_and_survives_leader_cancellation() -> None:
    first: Final = Gate()
    entered: Final = anyio.Event()
    late_entered: Final = anyio.Event()
    last_done: Final = anyio.Event()
    results: Final = dict[str, tuple[str, ...]]()
    leader: Final = anyio.CancelScope()

    async def query(items: tuple[str, ...]) -> tuple[str, ...]:
        if items == ("leader", "follower"):
            await first.wait()
        return items

    batcher: Final = Batcher(query, 1, 2)

    async def submit_leader() -> None:
        with leader:
            entered.set()
            await batcher.submit("leader")
            await checkpoint_if_cancelled()

    async def submit(name: str) -> None:
        if name == "late":
            late_entered.set()
        results[name] = await batcher.submit(name)
        if name == "last":
            last_done.set()

    with anyio.fail_after(2):
        async with anyio.create_task_group() as tasks:
            tasks.start_soon(submit_leader)
            await entered.wait()
            tasks.start_soon(submit, "follower")
            await first.entered.wait()
            leader.cancel()
            tasks.start_soon(submit, "late")
            await late_entered.wait()
            tasks.start_soon(submit, "last")
            await last_done.wait()
            first.resume.set()

    assert leader.cancelled_caught
    assert results == {
        "follower": ("leader", "follower"),
        "late": ("late", "last"),
        "last": ("late", "last"),
    }


@pytest.mark.asyncio
async def test_competing_keys_share_one_read_and_hold_shared_budget(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    monkeypatch.setattr("daswork_enterprise.ledger._BATCH_SIZE", 2)
    database: Final = BudgetDatabase("1", None)
    admitted: Final = list[str]()
    denied: Final = dict[str, tuple[int, str]]()
    async with Redis(decode_responses=False) as redis:
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True

        async def admit(token: str) -> None:
            try:
                await ledger.reserve(token, _MODEL, "/v1/responses", token, "hello", 1)
            except PublicError as error:
                denied[token] = (error.status, error.category)
            else:
                admitted.append(token)

        async with anyio.create_task_group() as tasks:
            tasks.start_soon(admit, "first")
            tasks.start_soon(admit, "sibling")
        assert database.reads == 1
        assert {*admitted, *denied} == {"first", "sibling"}
        assert len(admitted) == len(denied) == 1
        rejected: Final = next(iter(denied))
        assert denied[rejected] == (422, "budget_exceeded")
        await ledger.finish(ledger.active[admitted[0]], None)
        retry: Final = await ledger.reserve(rejected, _MODEL, "/v1/responses", "retry", "hello", 1)
        await ledger.finish(retry, None)
        assert not ledger.active
        assert not ledger.reserved


@pytest.mark.asyncio
async def test_bad_binding_does_not_poison_other_keys_in_batch(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    monkeypatch.setattr("daswork_enterprise.ledger._BATCH_SIZE", 2)
    monkeypatch.setattr("daswork_enterprise.ledger._BATCH_DELAY", 1)
    database: Final = InvalidBindingDatabase("2", None)
    async with Redis(decode_responses=False) as redis:
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True

        async def valid() -> None:
            entry: Final = await ledger.reserve("valid", _MODEL, "/v1/responses", "valid", "hello", 1)
            await ledger.finish(entry, None)

        async def invalid() -> None:
            with pytest.raises(PublicError, match="budget_enforcement_unavailable") as rejection:
                await ledger.reserve("invalid", _MODEL, "/v1/responses", "invalid", "hello", 1)
            assert rejection.value.status == 503

        async with anyio.create_task_group() as tasks:
            tasks.start_soon(valid)
            tasks.start_soon(invalid)
        assert database.reads == 1


@pytest.mark.asyncio
async def test_batched_failure_keeps_each_fee_through_cancellation(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    monkeypatch.setattr("daswork_enterprise.ledger._BATCH_SIZE", 2)
    monkeypatch.setattr("daswork_enterprise.ledger._BATCH_DELAY", 1)
    write: Final = Gate()
    database: Final = UnavailableWriter(write)
    cancelled: Final = anyio.CancelScope()
    entered: Final = anyio.Event()
    async with Redis(decode_responses=False) as redis:
        ledger: Final = SelectiveJournal(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        ledger.ready = True
        first: Final = await ledger.reserve("first", _MODEL, "/v1/responses", "durable", "hello", 1)
        second: Final = await ledger.reserve("sibling", _MODEL, "/v1/responses", "volatile", "hello", 1)

        async def finish_first() -> None:
            with cancelled:
                entered.set()
                await ledger.finish(first, measured(1, 1))
                await checkpoint_if_cancelled()

        async def finish_second() -> None:
            with pytest.raises(PublicError, match="budget_enforcement_unavailable") as rejection:
                await ledger.finish(second, measured(2, 1))
            assert rejection.value.status == 503

        with anyio.fail_after(2):
            async with anyio.create_task_group() as tasks:
                tasks.start_soon(finish_first)
                await entered.wait()
                tasks.start_soon(finish_second)
                await write.entered.wait()
                assert set(ledger.undelivered) == {"durable", "volatile"}
                assert not ledger.reserved
                cancelled.cancel()
                write.resume.set()

        assert cancelled.cancelled_caught
        assert database.writes == [("durable", "volatile")]
        assert {fee.call_id: fee.amount for fee in ledger.saved} == {"durable": Decimal(2), "volatile": Decimal(3)}
        assert set(ledger.undelivered) == ledger.retryable == {"durable", "volatile"}
        assert ledger.volatile == {"volatile"}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("call_id", "status", "body"),
    (
        ("durable", 200, {"status": "healthy", "db": "Not connected"}),
        ("volatile", 503, {"status": "unhealthy", "checkpoint": "fee_recovery"}),
    ),
)
async def test_public_readiness_uses_settlement_durability(
    monkeypatch: pytest.MonkeyPatch, call_id: str, status: int, body: JsonObject
) -> None:
    monkeypatch.setattr(proxy_server, "prisma_client", None)
    monkeypatch.setattr(proxy_server, "general_settings", {})
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    app: Final = synthetic_app()
    gate: Final = Gate()
    gate.resume.set()
    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        ledger: Final = SelectiveJournal(UnavailableWriter(gate), redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        app.dependency_overrides[ledger_dep] = lambda: ledger

        ledger.ready = True
        entry: Final = await ledger.reserve("first", _MODEL, "/v1/responses", call_id, "hello", 1)
        if call_id == "volatile":
            with pytest.raises(PublicError, match="budget_enforcement_unavailable"):
                await ledger.finish(entry, measured(1, 1))
        else:
            await ledger.finish(entry, measured(1, 1))

        readiness: Final = await client.get("/health/readiness")
        assert (readiness.status_code, _OBJECT.validate_json(readiness.content)) == (status, body)
        assert (await client.get("/health/liveliness")).status_code == 200


def settlement_fee(call_id: str, user: str, amount: int, instant: datetime) -> Fee:
    return Fee(
        call_id=call_id,
        token=f"key-{user}",
        organization_id="org",
        user_id=user,
        team_id="team",
        tags=("parent", f"leaf-{user}"),
        started=instant - timedelta(seconds=1),
        ended=instant,
        amount=Decimal(amount),
        prompt=amount,
        completion=0,
        model=_MODEL,
        model_id="deployment",
        provider="openai",
        duration_ms=1000,
        status="success",
        cached=0,
    )


async def _settlement_key_metadata(
    keys: frozenset[str], window: SpendLogsWindow | None
) -> Mapping[str, KeyMetadataRow]:
    assert keys and window is not None
    return {}


def settlement_report_app(database: SettlementDatabase) -> FastAPI:
    async def query(statement: str, *values: object) -> tuple[JsonObject, ...]:
        return await database.rows(statement, values)

    def reader() -> ReportingReader:
        return ReportingReader(query, _settlement_key_metadata)

    app: Final = synthetic_app()
    app.dependency_overrides[report_reader] = reader
    return app


def assert_settled_tag_report(response: httpx.Response, day: str, model: str, spend: float) -> JsonObject:
    payload: Final = _OBJECT.validate_json(response.content)
    metadata: Final = _OBJECT.validate_python(payload["metadata"])
    assert metadata["total_api_requests"] == 2
    assert metadata["total_prompt_tokens"] == 40
    assert metadata["total_completion_tokens"] == 6
    assert metadata["total_tokens"] == 46
    assert metadata["total_cache_read_input_tokens"] == 8
    assert metadata["total_cache_creation_input_tokens"] == 4
    assert metadata["total_response_time_ms"] == 2000
    assert metadata["total_timed_requests"] == 2
    assert metadata["total_spend"] == spend
    (daily,) = _JSON_ROWS.validate_python(payload["results"])
    assert daily["date"] == day
    breakdown: Final = _OBJECT.validate_python(daily["breakdown"])
    assert tuple(_OBJECT.validate_python(breakdown["models"])) == (model,)
    assert tuple(_OBJECT.validate_python(breakdown["model_groups"])) == (_MODEL,)
    assert tuple(_OBJECT.validate_python(breakdown["endpoints"])) == ("/responses",)
    return metadata


@pytest.mark.asyncio
async def test_reports_keep_settled_usage_after_raw_log_retention() -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for durable reporting")

    start: Final = datetime.fromisoformat("2026-11-30T19:59:59-04:00")
    end: Final = start + timedelta(seconds=2)
    model: Final = "openai/gpt-4o-mini"
    params: Final = {"start_date": "2026-11-30", "end_date": "2026-11-30"}
    fee: Final = settlement_fee("durable-report", "first", 1, end).model_copy(
        update={
            "started": start,
            "amount": Decimal("0.026"),
            "prompt": 20,
            "completion": 3,
            "configured_model": model,
            "tags": ("parent", "middle", "leaf-first"),
            "diagnostic_tags": ("User-Agent: leaf-first", "User-Agent: leaf-first/1.0"),
            "usage_object": {"prompt_tokens_details": {"cached_tokens": 4, "cache_write_tokens": 2}},
        }
    )
    repeated: Final = fee.model_copy(update={"call_id": "second-on-same-day"})
    legacy: Final = settlement_fee("durable-legacy", "second", 0, end)
    legacy_fee: Final = Fee.model_validate_json(legacy.model_dump_json(exclude_none=True)).model_copy(
        update={"started": start, "model": "legacy-public-alias", "status": "failure"}
    )

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis(decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute("SET TIME ZONE 'Asia/Shanghai'")
        await connection.execute(
            'CREATE TEMP TABLE "LiteLLM_OrganizationTable" (organization_id text, organization_alias text)'
        )
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: end)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        await ledger.commit((fee, fee, repeated, legacy_fee))
        # Same-day pages follow persisted row IDs, so seed a deterministic first parent row.
        await connection.execute(
            """UPDATE "LiteLLM_DailyTagSpend"
                SET id = CASE WHEN model = %s THEN 'parent-first' ELSE 'parent-second' END
                WHERE tag = 'parent'""",
            (model,),
        )
        raw_models: Final = await connection.execute(
            'SELECT model, model_group, request_tags FROM "LiteLLM_SpendLogs" WHERE request_id = %s',
            (fee.call_id,),
        )
        assert await raw_models.fetchall() == [
            {
                "model": model,
                "model_group": _MODEL,
                "request_tags": [
                    "parent",
                    "middle",
                    "leaf-first",
                    "User-Agent: leaf-first",
                    "User-Agent: leaf-first/1.0",
                ],
            }
        ]
        tag_budget: Final = await connection.execute(
            """SELECT entity_id FROM "LiteLLM_BudgetWindowSpend" WHERE entity_type='tag' ORDER BY entity_id"""
        )
        assert await tag_budget.fetchall() == [{"entity_id": tag} for tag in ("leaf-first", "middle", "parent")]
        diagnostic_rows: Final = await connection.execute(
            """SELECT tag FROM "LiteLLM_DailyTagSpend" WHERE tag LIKE 'User-Agent: %'"""
        )
        assert await diagnostic_rows.fetchall() == []

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=settlement_report_app(database)), base_url="http://test"
        ) as client:
            headers: Final = {"authorization": "Bearer synthetic-master"}
            org: Final = "/organization/daily/activity/aggregated"
            tag: Final = "/tag/daily/activity"
            export: Final = "/organization/daily/activity/export"
            requests: Final = (
                (org, {**params, "organization_ids": "org"}),
                (tag, {**params, "tags": "parent", "page_size": "1"}),
                (tag, {**params, "tags": "middle"}),
                (tag, {**params, "tags": "leaf-first"}),
                (export, {**params, "organization_ids": "org", "export_type": "daily_with_models"}),
            )
            before: Final = [await client.get(path, params=options, headers=headers) for path, options in requests]
            assert all(response.status_code == 200 for response in before)
            aggregate: Final = _OBJECT.validate_json(before[0].content)
            metadata: Final = _OBJECT.validate_python(aggregate["metadata"])
            assert metadata["total_api_requests"] == 3
            assert metadata["total_successful_requests"] == 2
            assert metadata["total_failed_requests"] == 1
            assert metadata["total_api_keys"] == 2
            parent_meta, _, _ = (
                assert_settled_tag_report(response, params["start_date"], model, float(fee.amount + repeated.amount))
                for response in before[1:4]
            )
            assert parent_meta["total_pages"] == 2 and parent_meta["has_more"] is True
            export_rows: Final = tuple(DictReader(StringIO(before[-1].text, newline="")))
            assert {row["model"]: row["api_requests"] for row in export_rows} == {model: "2", legacy_fee.model: "1"}

            deleted: Final = await connection.execute('DELETE FROM "LiteLLM_SpendLogs" RETURNING request_id')
            assert {row["request_id"] for row in _ROWS.validate_python(await deleted.fetchall())} == {
                fee.call_id,
                repeated.call_id,
                legacy_fee.call_id,
            }
            await ledger.commit((fee, repeated, legacy_fee))
            retained: Final = await connection.execute('SELECT request_id FROM "LiteLLM_SpendLogs"')
            assert await retained.fetchall() == []
            after: Final = [await client.get(path, params=options, headers=headers) for path, options in requests]
            assert [(response.status_code, response.content) for response in after] == [
                (response.status_code, response.content) for response in before
            ]


@pytest.mark.asyncio
@pytest.mark.parametrize("committed", (False, True))
async def test_replay_timeout_fees_preserves_one_request_and_all_spend(
    monkeypatch: pytest.MonkeyPatch, committed: bool
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    monkeypatch.setattr("daswork_enterprise.ledger._BATCH_SIZE", 1)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)

    class InterruptedWrite(SettlementDatabase):
        failed = False

        async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
            if len(parameters) != 1 or self.failed:
                return await super().rows(statement, parameters)
            self.failed = True
            if committed:
                await super().rows(statement, parameters)
            raise PrismaError("injected timeout fee write interruption")

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        database: Final = InterruptedWrite(connection)
        writer: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
        writer.ready = True
        entry: Final = await writer.reserve("key-first", _MODEL, "/v1/responses", "timeout-call", "input", 1)
        charges: Final = tuple(FailedAttemptCharge(entry.deployment, measured(tokens, 0)) for tokens in (2, 3))
        try:
            assert await writer.finish(entry, measured(1, 0), error_code="408", failed_attempts=charges) == 1
            assert not writer.active and not writer.reserved
            assert await redis.hlen(pending) == 3  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares sync and async methods
            assert await database.query('SELECT COUNT(*) AS rows FROM "LiteLLM_SpendLogs"') == [
                {"rows": 3 if committed else 0}
            ]
            restarted: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
            await restarted.recover()
            await restarted.recover()
            assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub is invariant
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub is invariant

        assert database.writes == (2 if committed else 1)
        assert await database.query(
            """SELECT request_id, spend, metadata->>'billed_retry_attempt' AS attempt
               FROM "LiteLLM_SpendLogs" ORDER BY request_id"""
        ) == [
            {"request_id": "timeout-call", "spend": 1, "attempt": None},
            {"request_id": "timeout-call-attempt-0", "spend": 2, "attempt": "true"},
            {"request_id": "timeout-call-attempt-1", "spend": 3, "attempt": "true"},
        ]
        assert await database.query('SELECT DISTINCT spend FROM "LiteLLM_BudgetWindowSpend"') == [{"spend": 6}]
        assert await database.query('SELECT spend FROM "LiteLLM_VerificationToken"') == [{"spend": 6}]
        totals: Final = {"spend": 6, "prompt": 6, "calls": 1, "failures": 1}
        assert await database.query(
            """SELECT sum(spend) AS spend, sum(prompt_tokens) AS prompt,
               sum(api_requests) AS calls, sum(failed_requests) AS failures
               FROM "LiteLLM_DailyOrganizationSpend" """
        ) == [totals]
        assert await database.query(
            """SELECT user_id, sum(spend) AS spend, sum(prompt_tokens) AS prompt,
               sum(api_requests) AS calls, sum(failed_requests) AS failures
               FROM "LiteLLM_DailyUserSpend" GROUP BY user_id"""
        ) == [{"user_id": "first", **totals}]
        assert await database.query(
            """SELECT team_id, sum(spend) AS spend, sum(prompt_tokens) AS prompt,
               sum(api_requests) AS calls, sum(failed_requests) AS failures
               FROM "LiteLLM_DailyTeamSpend" GROUP BY team_id"""
        ) == [{"team_id": "team", **totals}]
        assert await database.query(
            """SELECT sum(spend) AS spend, sum(prompt_tokens) AS prompt,
               sum(api_requests) AS calls, sum(failed_requests) AS failures
               FROM "LiteLLM_DailyTagSpend" GROUP BY tag"""
        ) == [totals, totals]


@pytest.mark.asyncio
async def test_disable_spend_logs_preserves_budget_and_daily_accounting(monkeypatch: pytest.MonkeyPatch) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for spend log settings")

    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis(decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        database: Final = SettlementDatabase(connection)
        ledger: Final = CoordinatedLedger(
            database,
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
            disable_spend_logs=True,
        )
        ledger.ready = True
        entry: Final = await ledger.reserve("key-first", _MODEL, "/v1/responses", "hidden", "input", 1)
        usage: Final = ResponseUsage(Usage(prompt_tokens=1, completion_tokens=1, total_tokens=2))
        await ledger.finish(entry, usage)
        await ledger.record_count_auth_failure("count", _NOW, None)
        assert not ledger.active

        # Replaying the same call after enabling logs cannot charge it or recreate a raw row.
        replay: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        await replay.commit((settlement_fee(entry.call_id, "first", 2, _NOW),))
        raw: Final = await connection.execute('SELECT request_id FROM "LiteLLM_SpendLogs"')
        assert await raw.fetchall() == []
        receipts: Final = await connection.execute('SELECT call_id FROM "Daswork_SettlementReceipt"')
        assert await receipts.fetchall() == [{"call_id": entry.call_id}]

        balances: Final = await connection.execute(
            'SELECT entity_type,entity_id,spend FROM "LiteLLM_BudgetWindowSpend"'
        )
        assert {
            (row["entity_type"], row["entity_id"], row["spend"])
            for row in _ROWS.validate_python(await balances.fetchall())
        } == {("organization", "org", 2), ("user", "first", 2), ("tag", "parent", 2), ("tag", "leaf-first", 2)}
        daily: Final = await connection.execute('SELECT spend,api_requests FROM "LiteLLM_DailyOrganizationSpend"')
        assert await daily.fetchall() == [{"spend": 2, "api_requests": 1}]
        tags: Final = await connection.execute(
            'SELECT tag,spend,api_requests FROM "LiteLLM_DailyTagSpend" ORDER BY tag'
        )
        assert await tags.fetchall() == [
            {"tag": "leaf-first", "spend": 2, "api_requests": 1},
            {"tag": "parent", "spend": 2, "api_requests": 1},
        ]


@pytest.mark.asyncio
async def test_disable_spend_updates_releases_budgets_and_recovers_previously_accepted_fees(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and AOF-enabled Redis are required for spend update settings")

    monkeypatch.setattr(proxy_server, "general_settings", {"disable_spend_updates": "true"})
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        database: Final = SettlementDatabase(connection)
        writer: Final = Ledger(
            database,
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
            spend_updates_disabled=ProxyUpdateSpend.disable_spend_updates,
        )
        await writer.recover()
        # A quoted YAML value leaves updates on. This fee was accepted before the setting changed.
        entry: Final = await writer.reserve("key-first", _MODEL, "/v1/responses", "previous", "input", 1)
        usage: Final = ResponseUsage(Usage(prompt_tokens=1, completion_tokens=0, total_tokens=1))
        await writer.finish(entry, usage)
        prior: Final = settlement_fee(f"pending-{uuid4()}", "first", 1, _NOW)
        assert await writer.save_pending((prior,))

        monkeypatch.setattr(proxy_server, "general_settings", {"disable_spend_updates": True})
        await writer.record_count_auth_failure("count-auth-failure-before-restart", _NOW, None)
        replay: Final = Ledger(
            database,
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
            spend_updates_disabled=ProxyUpdateSpend.disable_spend_updates,
        )
        await replay.recover()
        paid: Final = await replay.reserve("key-first", _MODEL, "/v1/responses", "paid", "input", 1)
        with pytest.raises(BudgetExceededError):
            await replay.reserve("key-first", _MODEL, "/v1/responses", "budget-denied-before-hold", "input", 1)
        await replay.finish(paid, usage)
        failed: Final = await replay.reserve("key-first", _MODEL, "/v1/responses", "failed", "input", 1)
        await replay.finish(failed, None, error_code="503")
        denied: Final = await replay.reserve(
            "key-first", _MODEL, "/v1/responses", "budget-denied-after-hold", "input", 1
        )
        await replay.finish_budget_denial(denied)
        await replay.record_count_auth_failure("count-auth-failure", _NOW, None)
        await replay.recover()
        assert not replay.active
        assert not replay.reserved
        assert not replay.undelivered
        assert not replay.retryable
        assert database.writes == 2

        raw: Final = await connection.execute('SELECT request_id FROM "LiteLLM_SpendLogs" ORDER BY request_id')
        assert await raw.fetchall() == [{"request_id": prior.call_id}, {"request_id": "previous"}]
        receipts: Final = await connection.execute('SELECT call_id FROM "Daswork_SettlementReceipt" ORDER BY call_id')
        assert await receipts.fetchall() == [{"call_id": prior.call_id}, {"call_id": "previous"}]
        balances: Final = await connection.execute(
            'SELECT entity_type,entity_id,spend FROM "LiteLLM_BudgetWindowSpend"'
        )
        assert {
            (row["entity_type"], row["entity_id"], row["spend"])
            for row in _ROWS.validate_python(await balances.fetchall())
        } == {("organization", "org", 2), ("user", "first", 2), ("tag", "parent", 2), ("tag", "leaf-first", 2)}
        daily: Final = await connection.execute(
            'SELECT sum(spend) AS spend, sum(api_requests) AS requests FROM "LiteLLM_DailyOrganizationSpend"'
        )
        assert await daily.fetchall() == [{"spend": 2, "requests": 2}]
        tags: Final = await connection.execute(
            'SELECT tag,sum(spend) AS spend,sum(api_requests) AS requests FROM "LiteLLM_DailyTagSpend" GROUP BY tag ORDER BY tag'
        )
        assert await tags.fetchall() == [
            {"tag": "leaf-first", "spend": 2, "requests": 2},
            {"tag": "parent", "spend": 2, "requests": 2},
        ]


@pytest.mark.asyncio
async def test_disable_error_logs_releases_reservations_and_preserves_completed_provider_cost(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for error log settings")

    monkeypatch.setattr(proxy_server, "general_settings", {"disable_error_logs": "true"})
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(
            database,
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
            spend_updates_disabled=ProxyUpdateSpend.disable_spend_updates,
            error_logs_disabled=lambda: _general_setting_enabled("disable_error_logs"),
        )
        await ledger.recover()

        async def reserve(call_id: str) -> Reservation:
            return await ledger.reserve("key-first", _MODEL, "/v1/responses", call_id, "input", 1)

        await settled(ledger, await reserve("quoted-true"), None, error_code="503")
        monkeypatch.setattr(proxy_server, "general_settings", {"disable_error_logs": True})
        failed: Final = await reserve("http-error")
        partial: Final = await reserve("partial-stream")
        denied: Final = await reserve("budget-denied-after-hold")
        with pytest.raises(BudgetExceededError):
            await reserve("budget-denied-before-hold")
        await settled(ledger, failed, None, error_code="503")
        usage: Final = ResponseUsage(Usage(prompt_tokens=1, completion_tokens=1, total_tokens=2))
        await settled(ledger, partial, usage, error_code="502")
        await ledger.finish_budget_denial(denied)
        await settled(ledger, await reserve("provider-failed-terminal"), usage, error_code="502")
        await ledger.record_count_auth_failure("count-auth-failure", _NOW, None)
        assert database.writes == 1

        # Both switches apply to completed costs when spend updates are disabled.
        monkeypatch.setattr(
            proxy_server, "general_settings", {"disable_error_logs": True, "disable_spend_updates": True}
        )
        await settled(ledger, await reserve("both-disabled"), usage, error_code="400", provider_completed=True)
        monkeypatch.setattr(proxy_server, "general_settings", {"disable_error_logs": True})
        completed: Final = await reserve("completed-then-blocked")
        await settled(ledger, completed, usage, error_code="400", provider_completed=True)
        entry: Final = await reserve("successful")
        await settled(ledger, entry, ResponseUsage(Usage(prompt_tokens=1, completion_tokens=0, total_tokens=1)))
        assert not ledger.active
        assert not ledger.reserved
        assert not ledger.undelivered
        assert database.writes == 3

        raw: Final = await connection.execute(
            'SELECT request_id,spend,status FROM "LiteLLM_SpendLogs" ORDER BY request_id'
        )
        assert await raw.fetchall() == [
            {"request_id": "completed-then-blocked", "spend": 2, "status": "failure"},
            {"request_id": "quoted-true", "spend": 0, "status": "failure"},
            {"request_id": "successful", "spend": 1, "status": "success"},
        ]
        receipts: Final = await connection.execute('SELECT call_id FROM "Daswork_SettlementReceipt" ORDER BY call_id')
        assert await receipts.fetchall() == [
            {"call_id": "completed-then-blocked"},
            {"call_id": "quoted-true"},
            {"call_id": "successful"},
        ]
        budgets: Final = await connection.execute(
            'SELECT count(*) AS count, min(spend) AS min_spend, max(spend) AS max_spend FROM "LiteLLM_BudgetWindowSpend"'
        )
        assert await budgets.fetchall() == [{"count": 4, "min_spend": 3, "max_spend": 3}]
        organization: Final = await connection.execute(
            'SELECT sum(spend) AS spend, sum(api_requests) AS requests FROM "LiteLLM_DailyOrganizationSpend"'
        )
        assert await organization.fetchall() == [{"spend": 3, "requests": 3}]


@pytest.mark.asyncio
async def test_disable_pre_routing_error_logs_keeps_failures_after_request_setup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for pre-routing error log settings")

    def estimate(_deployment: FixedDeployment, request: str, _completion: int | None, _instant: datetime) -> Decimal:
        return Decimal(request)

    monkeypatch.setattr(FixedDeployment, "estimate", estimate)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    monkeypatch.setattr(proxy_server, "general_settings", {"disable_pre_routing_error_logs": "true"})
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(
            database,
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
            pre_routing_error_logs_disabled=lambda: _general_setting_enabled("disable_pre_routing_error_logs"),
        )
        await ledger.recover()
        path: Final = "/v1/responses"

        with pytest.raises(BudgetExceededError):
            await ledger.reserve("key-first", _MODEL, path, "quoted-budget", "4", 1)
        await ledger.record_count_auth_failure("quoted-auth", _NOW, None)
        monkeypatch.setattr(proxy_server, "general_settings", {"disable_pre_routing_error_logs": True})
        with pytest.raises(BudgetExceededError):
            await ledger.reserve("key-first", _MODEL, path, "initial-budget", "4", 1)
        await ledger.record_count_auth_failure("count-auth", _NOW, None)
        assert database.writes == 2

        denied: Final = await ledger.reserve("key-first", _MODEL, path, "extended-budget", "1", 1)
        with pytest.raises(BudgetExceededError):
            await ledger.extend(denied, "4", 1, path)
        await ledger.finish_budget_denial(denied)
        interrupted: Final = await ledger.reserve("key-first", _MODEL, path, "partial-stream", "1", 1)
        usage: Final = ResponseUsage(Usage(prompt_tokens=1, completion_tokens=0, total_tokens=1))
        await settled(ledger, interrupted, usage, error_code="502")
        assert not ledger.active
        assert not ledger.reserved
        assert not ledger.undelivered
        assert database.writes == 4

        raw: Final = await connection.execute(
            'SELECT request_id,spend,status FROM "LiteLLM_SpendLogs" ORDER BY request_id'
        )
        assert await raw.fetchall() == [
            {"request_id": "extended-budget", "spend": 0, "status": "failure"},
            {"request_id": "partial-stream", "spend": 1, "status": "failure"},
            {"request_id": "quoted-auth", "spend": 0, "status": "failure"},
            {"request_id": "quoted-budget", "spend": 0, "status": "failure"},
        ]
        receipts: Final = await connection.execute('SELECT call_id FROM "Daswork_SettlementReceipt" ORDER BY call_id')
        assert await receipts.fetchall() == [
            {"call_id": "extended-budget"},
            {"call_id": "partial-stream"},
            {"call_id": "quoted-auth"},
            {"call_id": "quoted-budget"},
        ]
        budgets: Final = await connection.execute(
            'SELECT count(*) AS count, min(spend) AS min_spend, max(spend) AS max_spend FROM "LiteLLM_BudgetWindowSpend"'
        )
        assert await budgets.fetchall() == [{"count": 4, "min_spend": 1, "max_spend": 1}]
        organization: Final = await connection.execute(
            'SELECT sum(spend) AS spend, sum(api_requests) AS requests FROM "LiteLLM_DailyOrganizationSpend"'
        )
        assert await organization.fetchall() == [{"spend": 1, "requests": 3}]


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
async def test_responses_blocked_key_or_team_records_native_failure(monkeypatch: pytest.MonkeyPatch, path: str) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for blocked Key and Team auditing")
    key: Final = "sk-synthetic-blocked"
    token: Final = fingerprint(key)
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": "openai/gpt-4o-mini"},
        "model_info": {"id": "blocked-session-model"},
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0))
    app: Final = synthetic_app()

    class RejectAdmission(Admission):
        async def check(self, presented: str, call_id: str) -> None:
            pytest.fail("A blocked identity reached Java")

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_SETTLEMENT_TABLES + _SETTLEMENT_BINDINGS)
        await connection.execute('UPDATE "LiteLLM_VerificationToken" SET token=%s', (token,))
        ledger: Final = Ledger(
            SettlementDatabase(connection),
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
        )
        await ledger.recover()
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: RejectAdmission(client, "https://test/admission")
        key_error: Final = "Authentication Error, Key is blocked. Update via `/key/unblock` if you're an admin."
        team_error: Final = "Team=team is blocked. Update via `/team/unblock` if you're an admin."
        await connection.execute('UPDATE "LiteLLM_TeamTable" SET blocked=true')
        request: Final = {"model": _MODEL, "input": "probe"}
        headers: Final = {"authorization": f"Bearer {key}"}
        for blocked_key, routes, message in (
            (True, ["/models"], key_error),
            (False, ["openai_routes"], f"Authentication Error, {team_error}"),
            (False, [], f"Authentication Error, {team_error}"),
        ):
            await connection.execute(
                'UPDATE "LiteLLM_VerificationToken" SET blocked=%s,allowed_routes=%s', (blocked_key, routes)
            )
            result = await client.post(path, json=request, headers=headers)
            assert result.status_code == 401
            assert _OBJECT.validate_json(result.content)["error"] == {
                "message": message,
                "type": "auth_error",
                "param": None,
                "code": "401",
            }
            assert "x-litellm-call-id" not in result.headers and key not in result.text
        await connection.execute('UPDATE "LiteLLM_VerificationToken" SET allowed_routes=%s', (["/models"],))
        denied: Final = await client.post(path, json=request, headers=headers)
        assert denied.status_code == 403
        assert _OBJECT.validate_json(denied.content) == {
            "detail": "Virtual key is not allowed to call this route. Only allowed to call routes: "
            f"['/models']. Tried to call route: {path}"
        }
        assert "x-litellm-call-id" not in denied.headers
        raw: Final = await connection.execute(
            """
            SELECT status,total_tokens,spend,api_key,organization_id,"user",team_id,request_tags,
              metadata->'error_information' AS error FROM "LiteLLM_SpendLogs"
            ORDER BY metadata->'error_information'->>'error_class'
            """
        )
        rows: Final = await raw.fetchall()
        assert len(rows) == 3
        for row, error in zip(
            rows,
            (
                {"error_code": "", "error_class": "Exception", "error_message": team_error},
                {"error_code": "", "error_class": "Exception", "error_message": team_error},
                {"error_code": "401", "error_class": "ProxyException", "error_message": key_error},
            ),
            strict=True,
        ):
            assert row == {
                "status": "failure",
                "total_tokens": 0,
                "spend": 0,
                "api_key": token,
                "organization_id": "org",
                "user": "first",
                "team_id": "team",
                "request_tags": [],
                "error": error,
            }
        assert not ledger.active and not ledger.reserved


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
async def test_responses_parse_error_has_one_native_audit(monkeypatch: pytest.MonkeyPatch, path: str) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for Responses parse-error auditing")

    presented: Final = "sk-synthetic-parse-error"
    unknown: Final = "sk-synthetic-no-match"
    token: Final = fingerprint(presented)
    monkeypatch.setattr(proxy_server, "llm_router", None)
    app: Final = synthetic_app()

    class RejectAdmission(Admission):
        async def check(self, presented: str, call_id: str) -> None:
            pytest.fail("A request with a parse error reached Java")

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_SETTLEMENT_TABLES + _SETTLEMENT_BINDINGS)
        await connection.execute(
            'UPDATE "LiteLLM_VerificationToken" SET token=%s,allowed_routes=%s', (token, ["/models"])
        )
        await connection.execute('UPDATE "LiteLLM_TeamTable" SET blocked=true')
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        await ledger.recover()

        def session_ledger(request: Request) -> Ledger:
            assert request.scope.get("endpoint") is responses_api
            return ledger

        app.dependency_overrides[ledger_dep] = session_ledger
        app.dependency_overrides[admission_dep] = lambda: RejectAdmission(client, "https://test/admission")

        async def check_rejection(payload: bytes, message: str, key: str | None) -> None:
            headers: Final = {"authorization": f"Bearer {key}"} if key is not None else {}
            reply: Final = await client.post(path, content=payload, headers=headers)
            assert reply.status_code == 400
            assert "x-litellm-call-id" not in reply.headers
            assert _OBJECT.validate_json(reply.content) == {
                "error": {"type": "invalid_request_error", "param": "request_body", "code": "400", "message": message}
            }

        truncated: Final = b'{"model":'
        unexpected_end: Final = "Invalid JSON payload: unexpected end of data: line 1 column 10 (char 9)"
        unsupported: Final = await client.post("/openai/v1/responses", content=truncated)
        assert unsupported.status_code == 404
        await check_rejection(truncated, unexpected_end, None)
        await check_rejection(truncated, unexpected_end, unknown)
        await check_rejection(b"null", "Invalid JSON payload: expected an object", presented)
        await connection.execute('UPDATE "LiteLLM_VerificationToken" SET blocked=true')
        await check_rejection(truncated, unexpected_end, presented)

        assert await database.query(
            """SELECT api_key, organization_id, team_id, "user", status, spend, total_tokens, model,
                      model_group, model_id, custom_llm_provider, request_tags, metadata->'error_information' AS error
               FROM "LiteLLM_SpendLogs" ORDER BY (metadata->'error_information'->>'error_code'), team_id, api_key"""
        ) == [
            {
                **identity,
                "status": "failure",
                "spend": 0,
                "total_tokens": 0,
                "model": "",
                "model_group": "",
                "model_id": "",
                "custom_llm_provider": "",
                "request_tags": [],
                "error": error,
            }
            for identity, error in (
                (
                    {"api_key": token, "organization_id": "org", "team_id": "team", "user": "first"},
                    {
                        "error_code": "400",
                        "error_class": "ProxyException",
                        "error_message": "Invalid JSON payload: expected an object",
                    },
                ),
                (
                    {"api_key": "", "organization_id": "", "team_id": "", "user": ""},
                    {
                        "error_code": "401",
                        "error_class": "ProxyException",
                        "error_message": "Authentication Error, No api key passed in.",
                    },
                ),
                (
                    {"api_key": fingerprint(unknown), "organization_id": "", "team_id": "", "user": ""},
                    {
                        "error_code": "401",
                        "error_class": "KeyNotFoundError",
                        "error_message": "Authentication Error, Invalid API key provided.",
                    },
                ),
                (
                    {"api_key": token, "organization_id": "org", "team_id": "team", "user": "first"},
                    {
                        "error_code": "401",
                        "error_class": "ProxyException",
                        "error_message": "Authentication Error, Key is blocked. Update via `/key/unblock` if you're an admin.",
                    },
                ),
            )
        ]
        assert await database.query('SELECT count(*) AS rows FROM "Daswork_SettlementReceipt"') == [{"rows": 4}]
        assert await database.query('SELECT count(*) AS rows FROM "LiteLLM_BudgetWindowSpend"') == [{"rows": 0}]
        assert not ledger.active and not ledger.reserved


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ("/responses", "/v1/responses"))
@pytest.mark.parametrize("routes", ((), ("/responses", "/v1/responses")))
async def test_responses_missing_input_checks_auth_then_audits_before_send(
    monkeypatch: pytest.MonkeyPatch, path: str, routes: tuple[str, ...]
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for missing input accounting")

    presented: Final = "sk-synthetic-missing-input"
    token: Final = fingerprint(presented)
    headers: Final = {"authorization": f"Bearer {presented}", "user-agent": "parity-probe/1.0"}
    monkeypatch.setattr(litellm, "disable_add_user_agent_to_request_tags", False)
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": "openai/gpt-4o-mini"},
        "model_info": {
            "id": "missing-input-estimate",
            "input_cost_per_token": 0.001,
            "output_cost_per_token": 0.002,
            "max_input_tokens": 128000,
        },
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0))
    app: Final = synthetic_app()

    class RejectAdmission(Admission):
        async def check(self, presented: str, call_id: str) -> None:
            pytest.fail("A request missing input reached Java")

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_SETTLEMENT_TABLES + _SETTLEMENT_BINDINGS)
        await connection.execute(
            'UPDATE "LiteLLM_VerificationToken" SET token=%s,allowed_routes=%s', (token, list(routes))
        )
        await connection.execute('UPDATE "LiteLLM_BudgetTable" SET max_budget=200')
        await connection.execute('UPDATE "LiteLLM_UserTable" SET max_budget=200')
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        await ledger.recover()
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: RejectAdmission(client, "https://test/admission")

        missing: Final = {"model": _MODEL}
        expired_or_invalid: Final = await client.post(
            path, json=missing, headers={"authorization": "Bearer sk-synthetic-unissued"}
        )
        assert expired_or_invalid.status_code == 401
        assert "x-litellm-call-id" not in expired_or_invalid.headers
        await connection.execute('UPDATE "LiteLLM_TeamTable" SET blocked=true')
        blocked: Final = await client.post(path, json=missing, headers=headers)
        assert blocked.status_code == 401
        assert "x-litellm-call-id" not in blocked.headers
        await connection.execute('UPDATE "LiteLLM_TeamTable" SET blocked=false')

        denied_model: Final = await client.post(path, json={"model": "undeployed-model"}, headers=headers)
        assert denied_model.status_code == 403
        assert "x-litellm-call-id" not in denied_model.headers
        model_error: Final = _OBJECT.validate_python(_OBJECT.validate_json(denied_model.content)["error"])
        assert (model_error["type"], model_error["param"]) == ("team_model_access_denied", "model")

        missing_message: Final = "/responses: Missing required parameter: 'input'."
        for body in (missing, {**missing, "input": None}, {}):
            reply = await client.post(path, json=body, headers=headers)
            assert reply.status_code == 400
            assert _OBJECT.validate_json(reply.content) == {
                "error": {
                    "code": "400",
                    "type": "invalid_request_error",
                    "param": "input",
                    "message": missing_message,
                }
            }
            call_id = reply.headers["x-litellm-call-id"]
            assert await database.query(
                """SELECT request_id,api_key,organization_id,"user",team_id,status,total_tokens,spend,
                          request_tags,metadata->'error_information' AS error
                   FROM "LiteLLM_SpendLogs" WHERE litellm_call_id=$1""",
                call_id,
            ) == [
                {
                    "request_id": call_id,
                    "api_key": token,
                    "organization_id": "org",
                    "user": "first",
                    "team_id": "team",
                    "status": "failure",
                    "total_tokens": 0,
                    "spend": 0,
                    "request_tags": [
                        "parent",
                        "leaf-first",
                        "User-Agent: parity-probe",
                        "User-Agent: parity-probe/1.0",
                    ],
                    "error": {
                        "error_code": "400",
                        "error_class": "ProxyMissingRequiredParamError",
                        "error_message": missing_message,
                    },
                }
            ]
        assert await database.query('SELECT count(*) AS rows FROM "LiteLLM_BudgetWindowSpend"') == [{"rows": 0}]

        count_reply: Final = await client.post(f"{path}/input_tokens", json=missing, headers=headers)
        assert count_reply.status_code == 400
        assert _OBJECT.validate_json(count_reply.content) == {
            "error": {
                "message": "Missing required parameter: 'input'.",
                "type": "invalid_request_error",
                "param": "input",
                "code": "missing_required_parameter",
            }
        }

        for model_fields, model_name in (({}, "None"), ({"model": None}, "None"), ({"model": ""}, "")):
            missing_model_reply = await client.post(path, json={**model_fields, "input": "control"}, headers=headers)
            assert missing_model_reply.status_code == 400
            message = (
                f"/responses: Invalid model name passed in model={model_name}. "
                "Call `/v1/models` to view available models for your key."
            )
            assert _OBJECT.validate_json(missing_model_reply.content) == {
                "error": {
                    "code": "400",
                    "message": message,
                    "param": None,
                    "type": "invalid_request_error",
                    "provider_specific_fields": {"error": message},
                }
            }
            assert await database.query(
                """SELECT model, spend, total_tokens, metadata->'error_information'->>'error_class' AS error_class
                   FROM "LiteLLM_SpendLogs" WHERE litellm_call_id=$1""",
                missing_model_reply.headers["x-litellm-call-id"],
            ) == [
                {
                    "model": UNKNOWN_MODEL_SPEND_LOG_MODEL,
                    "spend": 0,
                    "total_tokens": 0,
                    "error_class": "ProxyModelNotFoundError",
                }
            ]
        invalid_model_list: Final = await client.post(path, json={"model": [_MODEL]}, headers=headers)
        assert invalid_model_list.status_code == 400 and "x-litellm-call-id" in invalid_model_list.headers
        assert _OBJECT.validate_json(invalid_model_list.content) == {
            "error": {
                "code": "400",
                "message": "'model' must be a string.",
                "type": "bad_request_error",
                "param": "model",
            }
        }
        invalid_model_number: Final = await client.post(path, json={"model": 42}, headers=headers)
        assert invalid_model_number.status_code == 403 and "x-litellm-call-id" not in invalid_model_number.headers
        number_error: Final = _OBJECT.validate_python(_OBJECT.validate_json(invalid_model_number.content)["error"])
        assert (number_error["type"], number_error["param"]) == ("team_model_access_denied", "model")

        for maximum, request_body, estimate in (
            (Decimal("0.22"), {**missing, "max_output_tokens": 16}, "128.032"),
            (Decimal("0.031"), {**missing, "max_output_tokens": 16, "input": None}, "0.032"),
        ):
            await connection.execute(
                """UPDATE "LiteLLM_BudgetTable" SET max_budget=%s WHERE budget_id='leaf-budget'""",
                (maximum,),
            )
            estimated_denial = await client.post(path, json=request_body, headers=headers)
            assert estimated_denial.status_code == 422 and "x-litellm-call-id" not in estimated_denial.headers
            assert _OBJECT.validate_json(estimated_denial.content) == {
                "error": {
                    "type": "budget_exceeded",
                    "param": None,
                    "code": "422",
                    "message": (
                        "Budget has been exceeded! Tag=leaf-first Current cost: 0.0, "
                        f"Estimated request cost: {estimate}, Max budget: {maximum}"
                    ),
                }
            }
        assert await database.query('SELECT count(*) AS rows FROM "LiteLLM_BudgetWindowSpend"') == [{"rows": 0}]
        await connection.execute('UPDATE "LiteLLM_BudgetTable" SET max_budget=3')
        await connection.execute(
            """INSERT INTO "LiteLLM_BudgetWindowSpend" VALUES ('tag','leaf-first','1mo',%s,4,now())""",
            (month_start(_NOW).replace(tzinfo=None),),
        )
        over_budget: Final = await client.post(path, json=missing, headers=headers)
        assert over_budget.status_code == 422
        assert "x-litellm-call-id" not in over_budget.headers
        assert _OBJECT.validate_json(over_budget.content) == {
            "error": {
                "code": "422",
                "param": None,
                "type": "budget_exceeded",
                "message": "Budget has been exceeded! Tag=leaf-first Current cost: 4.0, Max budget: 3.0",
            }
        }
        assert await database.query('SELECT count(*) AS rows FROM "Daswork_SettlementReceipt"') == [{"rows": 14}]
        assert await database.query('SELECT spend FROM "LiteLLM_BudgetWindowSpend"') == [{"spend": 4}]
        assert not ledger.active and not ledger.reserved


@pytest.mark.asyncio
async def test_responses_removed_deployment_returns_native_error_and_settles_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for missing deployment accounting")

    key: Final = "synthetic-deployment-session"
    token: Final = fingerprint(key)
    path: Final = "/v1/responses"
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {
            "model": "openai/gpt-4o",
            "api_base": "https://synthetic-provider.test/v1",
            "api_key": "synthetic-provider-key",
        },
        "model_info": {"id": "retired", "blocked": True},
    }
    router: Final = Router(model_list=[deployment], num_retries=0)
    monkeypatch.setattr(proxy_server, "llm_router", router)
    upstream: Final = list[str]()

    def reject_unexpected_send(request: httpx.Request) -> httpx.Response:
        upstream.append(request.url.path)
        return httpx.Response(503)

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(reject_unexpected_send))

    def inject_transport(
        llm_provider: str | None = None,
        params: Mapping[str, object] | None = None,
        shared_session: object = None,
    ) -> AsyncHTTPHandler:
        return handler

    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", inject_transport)
    app: Final = synthetic_app()
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
        handler.client,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        await connection.execute('UPDATE "LiteLLM_VerificationToken" SET token=%s', (token,))
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(
            database,
            redis,  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            lambda: _NOW,
            response_ids=ResponseIDSecurity(SecretStr("synthetic-response-id-key")),
            spend_updates_disabled=ProxyUpdateSpend.disable_spend_updates,
            error_logs_disabled=lambda: _general_setting_enabled("disable_error_logs"),
            pre_routing_error_logs_disabled=lambda: _general_setting_enabled("disable_pre_routing_error_logs"),
        )
        await ledger.recover()
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: AllowAdmission(client, "https://test/admission")

        async def invoke(model: str = _MODEL, *, previous_response_id: str | None = None) -> httpx.Response:
            return await client.post(
                path,
                json={"model": model, "input": "synthetic private input", "previous_response_id": previous_response_id},
                headers={"authorization": f"Bearer {key}"},
            )

        monkeypatch.setattr(proxy_server, "general_settings", {})
        assert (await invoke()).status_code == 403
        assert (await invoke("unauthorized-model")).status_code == 403
        router.apply(ChangeSet(delete=("retired",)))
        assert not router.registry().has_deployment("retired")
        assert (await invoke(previous_response_id="unmanaged")).status_code == 403

        message: Final = f"/responses: Invalid model name passed in model={_MODEL}. Call `/v1/models` to view available models for your key."
        logged_ids: Final = list[str]()
        for settings, log in (
            ({}, True),
            ({"disable_pre_routing_error_logs": "true"}, True),
            ({"disable_pre_routing_error_logs": True}, False),
            ({"disable_error_logs": True}, False),
            ({"disable_spend_updates": True}, False),
        ):
            monkeypatch.setattr(proxy_server, "general_settings", settings)
            result = await invoke()
            assert result.status_code == 400
            assert _OBJECT.validate_json(result.content) == {
                "error": {
                    "code": "400",
                    "message": message,
                    "type": "invalid_request_error",
                    "param": None,
                    "provider_specific_fields": {"error": message},
                }
            }, result.text
            call_id = result.headers["x-litellm-call-id"]
            if log:
                logged_ids.append(call_id)

        assert upstream == []
        assert not ledger.active
        assert not ledger.reserved
        assert not ledger.undelivered
        assert database.writes == 3
        rows: Final = await database.query(
            """SELECT request_id,litellm_call_id,spend,total_tokens,status,model,model_group,model_id,custom_llm_provider,
                      organization_id,team_id,"user",api_key,request_tags,metadata -> 'error_information' AS error
               FROM "LiteLLM_SpendLogs" ORDER BY request_id"""
        )
        assert [row for row in rows if row["request_id"] in logged_ids] == [
            {
                "request_id": call_id,
                "litellm_call_id": call_id,
                "spend": 0,
                "total_tokens": 0,
                "status": "failure",
                "model": UNKNOWN_MODEL_SPEND_LOG_MODEL,
                "model_group": "",
                "model_id": "",
                "custom_llm_provider": "",
                "organization_id": "org",
                "team_id": "team",
                "user": "first",
                "api_key": token,
                "request_tags": ["parent", "leaf-first"],
                "error": {
                    "error_code": "400",
                    "error_class": ProxyModelNotFoundError.__name__,
                    "error_message": "/responses: Invalid model name passed in. Call `/v1/models` to view available models for your key.",
                },
            }
            for call_id in sorted(logged_ids)
        ]
        extra: Final = [row for row in rows if row["request_id"] not in logged_ids]
        assert len(extra) == 1
        denial: Final = extra[0]
        assert denial["request_id"] == denial["litellm_call_id"]
        assert denial["status"] == "failure" and denial["spend"] == denial["total_tokens"] == 0
        assert denial["model"] == "unauthorized-model" and denial["api_key"] == token
        error: Final = _OBJECT.validate_python(denial["error"])
        assert (error["error_code"], error["error_class"]) == ("403", "ModelAccessDeniedProxyException")
        assert await database.query('SELECT call_id FROM "Daswork_SettlementReceipt" ORDER BY call_id') == [
            {"call_id": row["request_id"]} for row in rows
        ]
        assert not await database.query('SELECT spend FROM "LiteLLM_BudgetWindowSpend"')
        assert await database.query(
            "SELECT sum(spend) AS spend,sum(api_requests) AS api_requests,sum(failed_requests) AS failed_requests "
            "FROM \"LiteLLM_DailyOrganizationSpend\" WHERE organization_id='org'"
        ) == [{"spend": 0, "api_requests": 3, "failed_requests": 3}]


@pytest.mark.asyncio
@pytest.mark.parametrize(("retired_limit", "destination_limit"), ((3, 0), (0, 3)))
async def test_budget_extension_respects_original_scopes_after_rebind(
    monkeypatch: pytest.MonkeyPatch, retired_limit: int, destination_limit: int
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for budget scope reads")

    def estimate(_deployment: FixedDeployment, request: str, _completion: int | None, _instant: datetime) -> Decimal:
        return Decimal(request)

    monkeypatch.setattr(FixedDeployment, "estimate", estimate)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis(decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        ledger: Final = CoordinatedLedger(SettlementDatabase(connection), redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # Redis stub is invariant
        ledger.ready = True
        path: Final = "/v1/responses"
        original: Final = await ledger.reserve("key-first", _MODEL, path, "pending", "1", 1)
        early: Final = await ledger.authorize_unrouted_responses("key-first", None, path, "model-before-rebind")
        await connection.execute(
            """UPDATE "LiteLLM_BudgetTable" SET max_budget=%s WHERE budget_id='leaf-budget'""", (retired_limit,)
        )
        await connection.execute(
            """INSERT INTO "LiteLLM_BudgetTable" VALUES ('new-leaf-budget',%s)""", (destination_limit,)
        )
        await connection.execute("""
            INSERT INTO "LiteLLM_TagTable" VALUES ('leaf-new','new-leaf-budget','org');
            INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id,blocked,models)
                SELECT 'new-team',organization_id,blocked,models FROM "LiteLLM_TeamTable" WHERE team_id='team';
            INSERT INTO "LiteLLM_TeamMembership" VALUES ('new-team','first',ARRAY[]::text[]);
            UPDATE "LiteLLM_VerificationToken" SET team_id='new-team',
                metadata=jsonb_set(metadata,'{tags}','["parent","leaf-new"]'::jsonb) WHERE token='key-first';
        """)

        if retired_limit:
            extended: Final = await ledger.extend(original, "2", 1, path)
            assert extended.estimate == Decimal(2)
            assert extended.binding is original.binding
            assert ledger.reserved[("tag", "leaf-first")] == Decimal(2)
        else:
            with pytest.raises(PublicError, match="budget_exceeded") as rejection:
                await ledger.extend(original, "2", 1, path)
            assert rejection.value.status == 422
            assert ledger.active[original.call_id] is original
        assert ("tag", "leaf-new") not in ledger.reserved
        assert ledger.release(original.call_id)
        assert not ledger.reserved

        window: Final = month_start(_NOW).isoformat()
        current: Final = ("key-first", window, None)
        pinned: Final = ("key-first", window, original.binding.metadata.tags)
        snapshot: Final = await ledger.read_budgets((current, pinned))
        fresh_binding: Final = ledger.check_binding(snapshot.bindings[current], _MODEL, path, _NOW)
        old_scopes: Final = ledger.check_binding(snapshot.bindings[pinned], _MODEL, path, _NOW)
        assert fresh_binding.team_id == old_scopes.team_id == "new-team"
        assert {limit.identity: limit.maximum for limit in fresh_binding.limits}["leaf-new"] == destination_limit
        assert {limit.identity: limit.maximum for limit in old_scopes.limits}["leaf-first"] == retired_limit

        if retired_limit:
            held: Final = await ledger.reserve(
                "key-first", _MODEL, path, "model-before-rebind", "2", 1, early_admission=early
            )
            assert held.binding.team_id == early.binding.team_id == "team"
            assert held.binding.metadata.tags == ("parent", "leaf-first")
            assert ledger.reserved[("tag", "leaf-first")] == Decimal(2)
            assert ledger.release(held.call_id)
        else:
            with pytest.raises(BudgetExceededError):
                await ledger.reserve("key-first", _MODEL, path, "model-before-rebind", "2", 1, early_admission=early)
        assert not ledger.active and not ledger.reserved


@pytest.mark.asyncio
async def test_replay_batches_persisted_duplicate_and_mixed_months(monkeypatch: pytest.MonkeyPatch) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    current: Final = month_start(_NOW)
    prior: Final = month_start(current - timedelta(seconds=1))
    persisted: Final = settlement_fee("current-already-persisted", "first", 2, current)
    failed: Final = settlement_fee("failed-request", "failed-user", 0, current).model_copy(
        update={"status": "failure", "error_code": "429"}
    )
    old_first: Final = settlement_fee("old-first", "first", 9, prior)
    old_third: Final = settlement_fee("old-third", "third", 7, prior)
    current_first: Final = settlement_fee("current-first", "first", 3, current)
    current_second: Final = settlement_fee("current-second", "second", 5, current).model_copy(
        update={
            "key_alias": "dw-session-at-admission",
            "prompt": 3,
            "completion": 2,
            "cached": 1,
            "usage_object": {
                "prompt_tokens": 3,
                "completion_tokens": 2,
                "total_tokens": 5,
                "prompt_tokens_details": {"cached_tokens": 1, "cache_write_tokens": 2},
                "completion_tokens_details": {"reasoning_tokens": 1},
            },
        }
    )
    legacy_retry: Final = persisted.model_copy(update={"amount": Decimal(20), "key_alias": "dw-session-renamed"})
    entries: Final = (legacy_retry, old_first, current_first, old_third, current_second, failed)

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        await ledger.commit((persisted, persisted))
        # A deployment from before receipts has a raw log and budget writes.
        await connection.execute('DELETE FROM "Daswork_SettlementReceipt" WHERE call_id=%s', (persisted.call_id,))
        ledger.note_fee(legacy_retry)
        key: Final = (persisted.token, current.isoformat(), None)
        snapshot: Final = await ledger.read_budgets((key,))
        binding: Final = snapshot.bindings[key]
        assert isinstance(binding, Binding)
        assert binding.settled == (persisted.call_id,)
        assert all(limit.spend == persisted.amount for limit in binding.limits)
        await connection.execute(
            'UPDATE "LiteLLM_VerificationToken" SET key_alias=%s WHERE token=%s',
            (legacy_retry.key_alias, persisted.token),
        )
        try:
            await redis.hset(  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares async and sync commands
                pending, mapping={fee.call_id: fee.model_dump_json(exclude_none=True) for fee in entries}
            )
            await ledger.recover()
            await ledger.recover()
            remaining: Final[object] = await redis.exists(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands

        cursor: Final = await connection.execute('SELECT request_id,spend FROM "LiteLLM_SpendLogs"')
        spend: Final = {row["request_id"]: row["spend"] for row in _ROWS.validate_python(await cursor.fetchall())}
        receipts: Final = await connection.execute('SELECT call_id FROM "Daswork_SettlementReceipt"')
        assert {row["call_id"] for row in _ROWS.validate_python(await receipts.fetchall())} == {
            fee.call_id for fee in entries
        }
        failure: Final = await connection.execute(
            """SELECT status, metadata #>> '{error_information,error_code}' AS code
               FROM "LiteLLM_SpendLogs" WHERE request_id = %s""",
            (failed.call_id,),
        )
        assert await failure.fetchone() == {"status": "failure", "code": "429"}
        logged_usage: Final = await connection.execute(
            """SELECT request_id, metadata -> 'usage_object' AS usage,
                      metadata ? 'user_api_key_alias' AS has_alias,
                      metadata ->> 'user_api_key_alias' AS alias
               FROM "LiteLLM_SpendLogs" WHERE request_id IN (%s, %s, %s)""",
            (persisted.call_id, current_first.call_id, current_second.call_id),
        )
        logged_rows: Final = TypeAdapter(tuple[JsonObject, ...]).validate_python(await logged_usage.fetchall())
        usage_by_call: Final = {str(row["request_id"]): row["usage"] for row in logged_rows}
        assert {row["request_id"]: (row["has_alias"], row["alias"]) for row in logged_rows} == {
            persisted.call_id: (False, None),
            current_first.call_id: (False, None),
            current_second.call_id: (True, "dw-session-at-admission"),
        }
        assert usage_by_call[current_first.call_id] == {
            "prompt_tokens": current_first.prompt,
            "completion_tokens": current_first.completion,
            "total_tokens": current_first.prompt + current_first.completion,
            "prompt_tokens_details": {"cached_tokens": current_first.cached},
        }
        assert usage_by_call[current_second.call_id] == current_second.usage_object
        window_query: Final = """
        SELECT entity_id,window_start::text AS month,spend FROM "LiteLLM_BudgetWindowSpend"
        WHERE entity_type='tag' OR entity_type='organization'
        """
        window_cursor: Final = await connection.execute(window_query)
        balances: Final = {
            row["entity_id"]: (row["month"], row["spend"])
            for row in _ROWS.validate_python(await window_cursor.fetchall())
        }
        assert remaining == 0
        assert database.writes == 2
        assert spend == {fee.call_id: fee.amount for fee in (persisted, *entries[1:])}
        current_stamp: Final = str(current.astimezone(UTC).replace(tzinfo=None))
        prior_stamp: Final = str(prior.astimezone(UTC).replace(tzinfo=None))
        assert balances == {
            "org": (current_stamp, 10),
            "parent": (current_stamp, 10),
            "leaf-first": (current_stamp, 5),
            "leaf-second": (current_stamp, 5),
            "leaf-third": (prior_stamp, 7),
        }


@pytest.mark.asyncio
async def test_replay_legacy_count_audit_without_attribution(monkeypatch: pytest.MonkeyPatch) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    audit: Final = settlement_fee("legacy-count-audit", "first", 0, _NOW).model_copy(
        update={
            "token": "",
            "organization_id": None,
            "user_id": None,
            "team_id": None,
            "tags": (),
            "status": "failure",
            "error_code": "401",
            "count_only": True,
        }
    )
    legacy: Final = audit.model_dump_json(exclude_none=True, exclude={"omit_spend_log"})
    fields: Final = _OBJECT.validate_json(legacy)
    invalid: Final = (
        _OBJECT.dump_json({**fields, "count_only": False}),
        _OBJECT.dump_json({**fields, "amount": "1"}),
        _OBJECT.dump_json({**fields, "team_id": "unexpected"}),
    )
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        try:
            for record in invalid:
                await redis.hset(pending, audit.call_id, record)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares sync and async commands
                with pytest.raises(ValidationError, match="Field required"):
                    await ledger.recover()
                assert ledger.readiness_checkpoint() == "journal_startup"
                assert await redis.hget(pending, audit.call_id) == record  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands
            assert database.writes == 0

            for replay in (ledger, Ledger(database, redis, lambda: _NOW)):  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
                await redis.hset(pending, audit.call_id, legacy)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares sync and async commands
                await replay.recover()
                assert replay.readiness_checkpoint() is None
                assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands

        cursor: Final = await connection.execute(
            """SELECT request_id,spend,organization_id,team_id,"user",metadata ->> 'count_only' AS count_only
               FROM "LiteLLM_SpendLogs"
            """
        )
        assert await cursor.fetchall() == [
            {
                "request_id": audit.call_id,
                "spend": 0,
                "organization_id": None,
                "team_id": None,
                "user": None,
                "count_only": "true",
            }
        ]
        receipts: Final = await connection.execute('SELECT call_id FROM "Daswork_SettlementReceipt"')
        assert await receipts.fetchall() == [{"call_id": audit.call_id}]
        summary: Final = await connection.execute("""
            SELECT (SELECT COUNT(*) FROM "LiteLLM_BudgetWindowSpend") AS budget_windows,
                   (SELECT COUNT(*) FROM "LiteLLM_DailyOrganizationSpend") AS organization_days,
                   (SELECT COUNT(*) FROM "LiteLLM_DailyTagSpend") AS tag_days
        """)
        assert await summary.fetchone() == {"budget_windows": 0, "organization_days": 0, "tag_days": 0}


@pytest.mark.asyncio
async def test_public_readiness_recovers_after_malformed_pending_fee(monkeypatch: pytest.MonkeyPatch) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    monkeypatch.setattr(proxy_server, "prisma_client", None)
    monkeypatch.setattr(proxy_server, "general_settings", {})
    app: Final = synthetic_app()
    settled: Final = settlement_fee("already-settled", "first", 1, _NOW)
    waiting: Final = settlement_fee("waiting-to-settle", "first", 1, _NOW)
    malformed: Final = '{"token":"synthetic-sensitive-token"}'

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        ledger: Final = Ledger(SettlementDatabase(connection), redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        app.dependency_overrides[ledger_dep] = lambda: ledger
        await ledger.commit((settled,))
        rows: Final = {
            settled.call_id: settled.model_dump_json(),
            waiting.call_id: waiting.model_dump_json(),
            "malformed": malformed,
        }
        try:
            await redis.hset(pending, mapping=rows)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType, reportArgumentType]  # Redis stub shares sync and async commands and treats mapping keys as invariant
            with anyio.fail_after(5):
                async with anyio.create_task_group() as tasks:
                    await tasks.start(ledger.recovery_worker)
                    readiness: Final = await client.get("/health/readiness")
                    assert (readiness.status_code, _OBJECT.validate_json(readiness.content)) == (
                        503,
                        {"status": "unhealthy", "checkpoint": "journal_startup"},
                    )
                    assert (await client.get("/health/liveliness")).status_code == 200
                    for call_id in ("first-blocked", "second-blocked"):
                        with pytest.raises(PublicError, match="budget_enforcement_unavailable") as rejected:
                            await ledger.reserve("key-first", _MODEL, "/v1/responses", call_id, "hello", 1)
                        assert rejected.value.status == 503
                    preserved: Final[object] = await redis.hgetall(pending)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares async and sync commands
                    assert preserved == {key.encode(): value.encode() for key, value in rows.items()}
                    await redis.hdel(pending, "malformed")  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares async and sync commands
                    while (await client.get("/health/readiness")).status_code != 200:
                        await anyio.sleep(0.02)
                    entry: Final = await ledger.reserve("key-first", _MODEL, "/v1/responses", "new", "hello", 1)
                    await ledger.finish(entry, measured(1, 0))
                    while await redis.exists(pending):  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands
                        await anyio.sleep(0.02)
                    tasks.cancel_scope.cancel()
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands

        logs: Final = await connection.execute('SELECT request_id, spend FROM "LiteLLM_SpendLogs" ORDER BY request_id')
        assert await logs.fetchall() == [
            {"request_id": settled.call_id, "spend": 1},
            {"request_id": "new", "spend": 1},
            {"request_id": waiting.call_id, "spend": 1},
        ]


@pytest.mark.asyncio
async def test_recovery_retries_redis_cleanup_after_postgres_commits(monkeypatch: pytest.MonkeyPatch) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    fee: Final = settlement_fee("committed-before-cleanup", "first", 7, _NOW)
    cleaned: Final = anyio.Event()

    class InterruptedCleanup(Ledger):
        attempts = 0

        async def remove_pending(self, identities: tuple[str, ...]) -> None:
            self.attempts += 1
            if self.attempts <= 2:
                raise RedisError("injected journal deletion failure after commit")
            await super().remove_pending(identities)
            cleaned.set()

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        database: Final = SettlementDatabase(connection)
        ledger: Final = InterruptedCleanup(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        try:
            await redis.hset(pending, fee.call_id, fee.model_dump_json())  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares async and sync commands
            with anyio.fail_after(5):
                async with anyio.create_task_group() as tasks:
                    await tasks.start(ledger.recovery_worker)
                    await cleaned.wait()
                    tasks.cancel_scope.cancel()
            assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands

        assert database.writes == 1
        cursor: Final = await connection.execute(
            """SELECT spend FROM "LiteLLM_BudgetWindowSpend" WHERE entity_type='organization'"""
        )
        assert await cursor.fetchall() == [{"spend": fee.amount}]


@pytest.mark.asyncio
async def test_response_log_id_collision_and_journal_replay(monkeypatch: pytest.MonkeyPatch) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    request_id: Final = "resp_c3ludGhldGljLXN1cHBsaWVyLWlk"
    cache_key: Final = "a" * 64
    first: Final = settlement_fee("call-a", "first", 2, _NOW).model_copy(update={"request_id": request_id})
    same_batch: Final = settlement_fee("call-b", "first", 3, _NOW).model_copy(update={"request_id": request_id})
    later: Final = settlement_fee("call-c", "second", 5, _NOW).model_copy(
        update={"request_id": request_id, "cache_key": cache_key}
    )
    old_format: Final = settlement_fee("call-d", "first", 7, _NOW)
    cached: Final = settlement_fee("call-e", "first", 0, _NOW).model_copy(
        update={"request_id": request_id, "cache_hit": True, "cache_key": cache_key, "prompt": 10, "completion": 8}
    )
    logs_sql: Final = 'SELECT request_id,litellm_call_id,spend FROM "LiteLLM_SpendLogs" ORDER BY litellm_call_id'
    budget_sql: Final = "SELECT spend FROM \"LiteLLM_BudgetWindowSpend\" WHERE entity_type='organization'"
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES + _SETTLEMENT_BINDINGS)
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        await ledger.commit((same_batch, first))
        assert await database.query(logs_sql) == [
            {"request_id": request_id, "litellm_call_id": first.call_id, "spend": 2},
            {"request_id": same_batch.call_id, "litellm_call_id": same_batch.call_id, "spend": 3},
        ]

        await connection.execute('DELETE FROM "Daswork_SettlementReceipt" WHERE call_id=%s', (first.call_id,))
        ledger.note_fee(first)
        ledger.note_fee(later)
        key: Final = (first.token, month_start(_NOW).isoformat(), None)
        binding: Final = (await ledger.read_budgets((key,))).bindings[key]
        assert isinstance(binding, Binding)
        assert binding.settled == (first.call_id,)

        entries: Final = (first, same_batch, later, old_format, cached)
        assert '"request_id"' not in old_format.model_dump_json(exclude_defaults=True)
        assert '"cache_hit"' not in old_format.model_dump_json(exclude_defaults=True)

        async def restore_pending() -> None:
            await redis.hset(  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares async and sync commands
                pending, mapping={fee.call_id: fee.model_dump_json(exclude_defaults=True) for fee in entries}
            )

        restarted: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        try:
            await restore_pending()
            await restarted.recover()
            await restore_pending()
            replay: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            await replay.recover()
            assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares async and sync commands

        assert await database.query(logs_sql) == [
            {"request_id": request_id, "litellm_call_id": first.call_id, "spend": 2},
            {"request_id": same_batch.call_id, "litellm_call_id": same_batch.call_id, "spend": 3},
            {"request_id": later.call_id, "litellm_call_id": later.call_id, "spend": 5},
            {"request_id": old_format.call_id, "litellm_call_id": old_format.call_id, "spend": 7},
            {"request_id": cached.call_id, "litellm_call_id": cached.call_id, "spend": 0},
        ]
        assert await database.query(
            """
            SELECT cache_hit,cache_key,spend FROM "LiteLLM_SpendLogs"
            WHERE litellm_call_id=ANY($1) ORDER BY litellm_call_id
            """,
            [later.call_id, old_format.call_id, cached.call_id],
        ) == [
            {"cache_hit": "None", "cache_key": cache_key, "spend": 5},
            {"cache_hit": "", "cache_key": "", "spend": 7},
            {"cache_hit": "True", "cache_key": cache_key, "spend": 0},
        ]
        assert await database.query(
            'SELECT prompt_tokens,completion_tokens FROM "LiteLLM_SpendLogs" WHERE litellm_call_id=$1',
            cached.call_id,
        ) == [{"prompt_tokens": 10, "completion_tokens": 8}]
        assert await database.query(budget_sql) == [{"spend": 17}]
        assert await database.query('SELECT call_id FROM "Daswork_SettlementReceipt" ORDER BY call_id') == [
            {"call_id": fee.call_id} for fee in entries
        ]
        assert await database.query(
            'SELECT SUM("api_requests") AS calls, SUM(spend) AS spend FROM "LiteLLM_DailyOrganizationSpend"'
        ) == [
            {"calls": 5, "spend": 17},
        ]


@pytest.mark.asyncio
async def test_replay_cached_fees_after_lost_redis_aof_reply(monkeypatch: pytest.MonkeyPatch) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    cache_key: Final = "b" * 64

    class InterruptedWrite(SettlementDatabase):
        async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
            if len(parameters) == 1:
                raise PrismaError("injected failure before PostgreSQL write")
            return await super().rows(statement, parameters)

    execute: Final = cast(  # cast-ok: retain the real Redis method and validate its reply below
        "Callable[[Pipeline[bytes]], Awaitable[object]]",
        Pipeline.execute,  # pyright: ignore[reportUnknownMemberType]  # Redis omits the reply type
    )

    async def lose_reply(pipeline: "Pipeline[bytes]") -> object:
        reply: Final = await execute(pipeline)
        _, (local, _) = TypeAdapter(tuple[int, tuple[int, int]]).validate_python(reply)
        assert local == 1
        raise RedisError("injected lost reply after WAITAOF")

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES + _SETTLEMENT_BINDINGS)
        await connection.execute(
            """
            INSERT INTO "LiteLLM_BudgetTable" VALUES ('other-budget', 3);
            INSERT INTO "LiteLLM_OrganizationTable" VALUES ('other','other-budget');
            INSERT INTO "LiteLLM_UserTable" (user_id,organization_id,max_budget) VALUES ('second','other',3);
            INSERT INTO "LiteLLM_TeamTable" (team_id,organization_id,blocked,models)
                VALUES ('other-team','other',false,ARRAY['synthetic-model']);
            INSERT INTO "LiteLLM_TeamMembership" VALUES ('other-team','second',ARRAY[]::text[]);
            INSERT INTO "LiteLLM_TagTable" VALUES ('other-leaf','other-budget','other');
            INSERT INTO "LiteLLM_VerificationToken" (token,expires,blocked,allowed_routes,organization_id,user_id,team_id,metadata)
            VALUES ('key-second','2026-11-26',false,ARRAY['/v1/responses'],'other','second','other-team',
                    '{"dw_contract":"LITELLM_SESSION_V1","dw_session_ref":"test-other","dw_organization_version":1,
                      "dw_policy_epoch":1,"tags":["other-leaf"]}');
            """
        )
        database: Final = SettlementDatabase(connection)
        writer: Final = Ledger(InterruptedWrite(connection), redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        restarted: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        await writer.recover()
        try:
            primary: Final = await writer.reserve("key-first", _MODEL, "/v1/responses", "cold", "input", 1)
            cache_hit: Final = await writer.reserve("key-second", _MODEL, "/v1/responses", "hot", "input", 1)
            with monkeypatch.context() as fault:
                fault.setattr(Pipeline, "execute", lose_reply)
                with pytest.raises(PublicError, match="budget_enforcement_unavailable") as unavailable:
                    await writer.finish(primary, measured(1, 1), response_cache=ResponseCacheRecord(cache_key, False))
                assert unavailable.value.status == 503
            await writer.finish(cache_hit, measured(1, 1), response_cache=ResponseCacheRecord(cache_key, True))
            assert writer.readiness_checkpoint() == "fee_recovery"
            with pytest.raises(PublicError, match="budget_enforcement_unavailable"):
                await writer.reserve("key-first", _MODEL, "/v1/responses", "during-recovery", "input", 1)
            assert await database.query('SELECT request_id FROM "LiteLLM_SpendLogs"') == []

            entries: Final[object] = await redis.hgetall(pending)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # validated before replay
            backlog: Final = TypeAdapter(dict[bytes, bytes]).validate_python(entries)
            assert set(backlog) == {b"cold", b"hot"}
            await restarted.recover()
            assert restarted.readiness_checkpoint() is None
            assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands
            await redis.hset(pending, mapping=backlog)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType, reportArgumentType]  # Redis stub shares sync and async commands and treats mapping keys as invariant
            replay: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            await replay.recover()
            assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands
            accepted: Final = await replay.reserve("key-second", _MODEL, "/v1/responses", "after-recovery", "input", 1)
            await replay.finish(accepted, None)
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands

        assert await database.query(
            """SELECT request_id,organization_id,"user",team_id,model_id,cache_hit,cache_key,spend
               FROM "LiteLLM_SpendLogs" ORDER BY request_id"""
        ) == [
            {
                "request_id": "cold",
                "organization_id": "org",
                "user": "first",
                "team_id": "team",
                "model_id": "deployment",
                "cache_hit": "None",
                "cache_key": cache_key,
                "spend": 2,
            },
            {
                "request_id": "hot",
                "organization_id": "other",
                "user": "second",
                "team_id": "other-team",
                "model_id": "deployment",
                "cache_hit": "True",
                "cache_key": cache_key,
                "spend": 0,
            },
        ]
        assert await database.query('SELECT call_id FROM "Daswork_SettlementReceipt" ORDER BY call_id') == [
            {"call_id": "cold"},
            {"call_id": "hot"},
        ]
        assert await database.query(
            """SELECT tag,sum(spend) AS spend,sum(api_requests) AS calls
               FROM "LiteLLM_DailyTagSpend" GROUP BY tag ORDER BY tag"""
        ) == [
            {"tag": "leaf-first", "spend": 2, "calls": 1},
            {"tag": "other-leaf", "spend": 0, "calls": 1},
            {"tag": "parent", "spend": 2, "calls": 1},
        ]
        assert await database.query(
            """SELECT entity_id,spend FROM "LiteLLM_BudgetWindowSpend" WHERE entity_type='organization'"""
        ) == [{"entity_id": "org", "spend": 2}]
        assert await database.query('SELECT spend FROM "LiteLLM_VerificationToken" ORDER BY token') == [
            {"spend": 2},
            {"spend": 0},
        ]


@pytest.mark.asyncio
@pytest.mark.parametrize("startup", (True, False))
async def test_ledger_replays_disconnected_settlement_without_stopping_worker(
    monkeypatch: pytest.MonkeyPatch, startup: bool
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    call_id: Final = "remote-protocol-fee"

    class InterruptedReply(SettlementDatabase):
        failed_before_write: bool = False

        async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
            if len(parameters) == 1 and not startup and not self.failed_before_write:
                self.failed_before_write = True
                raise httpx.RemoteProtocolError("query engine disconnected before the write")
            rows: Final = await super().rows(statement, parameters)
            if len(parameters) == 1 and self.writes == 1:
                raise httpx.RemoteProtocolError("query engine disconnected after committing")
            return rows

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES + _SETTLEMENT_BINDINGS)
        database: Final = InterruptedReply(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        try:
            if startup:
                fee: Final = settlement_fee(call_id, "first", 2, _NOW)
                await redis.hset(pending, call_id, fee.model_dump_json())  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares sync and async commands
            with anyio.fail_after(6):
                async with anyio.create_task_group() as tasks:
                    await tasks.start(ledger.recovery_worker)
                    if not startup:
                        entry: Final = await ledger.reserve("key-first", _MODEL, "/v1/responses", call_id, "input", 1)
                        await ledger.finish(entry, measured(1, 1))
                    while await redis.exists(pending):  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands
                        await anyio.sleep(0.02)
                    tasks.cancel_scope.cancel()
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares sync and async commands

        assert database.writes == 2
        assert await database.query('SELECT litellm_call_id,spend FROM "LiteLLM_SpendLogs"') == [
            {"litellm_call_id": call_id, "spend": 2},
        ]
        assert await database.query('SELECT call_id FROM "Daswork_SettlementReceipt"') == [{"call_id": call_id}]
        assert await database.query('SELECT spend FROM "LiteLLM_VerificationToken"') == [{"spend": 2}]


@pytest.mark.asyncio
async def test_replay_after_log_retention_and_lost_sql_reply(monkeypatch: pytest.MonkeyPatch) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    redis_url: Final = os.environ.get("DASWORK_TEST_REDIS_URL")
    if not dsn or not redis_url:
        pytest.skip("PostgreSQL and Redis are required for settlement replay")

    pending: Final = f"daswork:test:{uuid4()}"
    monkeypatch.setattr("daswork_enterprise.ledger._PENDING", pending)
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    request_id: Final = "resp_c3ludGhldGljLXJldGFpbmVk"
    fee: Final = settlement_fee("retained-pending", "first", 2, _NOW).model_copy(update={"request_id": request_id})
    reply: Final = Gate()

    class InterruptedReply(SettlementDatabase):
        async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
            rows: Final = await super().rows(statement, parameters)
            if len(parameters) == 1 and self.writes == 1:
                await reply.wait()
                raise PrismaError("injected reply loss after settlement")
            return rows

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis.from_url(redis_url, decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        database: Final = InterruptedReply(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant

        async def recover_with_lost_reply() -> None:
            with pytest.raises(PrismaError, match="injected reply loss after settlement"):
                await ledger.recover()

        async def restore_pending() -> None:
            await redis.hset(pending, fee.call_id, fee.model_dump_json(exclude_none=True))  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis stub shares async and sync commands

        try:
            await restore_pending()
            with anyio.fail_after(5):
                async with anyio.create_task_group() as tasks:
                    tasks.start_soon(recover_with_lost_reply)
                    await reply.entered.wait()
                    deleted: Final = await connection.execute(
                        'DELETE FROM "LiteLLM_SpendLogs" WHERE request_id=%s RETURNING request_id', (request_id,)
                    )
                    assert await deleted.fetchone() == {"request_id": request_id}
                    accepted: Final = await ledger.reserve("key-first", _MODEL, "/v1/responses", "fits", "hello", 1)
                    with pytest.raises(BudgetExceededError) as rejected:
                        await ledger.reserve("key-first", _MODEL, "/v1/responses", "over", "hello", 1)
                    assert (rejected.value.status, rejected.value.category) == (422, "budget_exceeded")
                    await ledger.finish(accepted, None)
                    reply.resume.set()

            assert await redis.exists(pending) == 1  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands
            restarted: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            await restarted.recover()
            await restarted.recover()
            assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands

            await restore_pending()
            replay: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
            await replay.recover()
            assert await redis.exists(pending) == 0  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands
        finally:
            await redis.delete(pending)  # pyright: ignore[reportGeneralTypeIssues]  # Redis stub shares async and sync commands

        assert database.writes == 4
        logs: Final = await connection.execute('SELECT request_id, status, spend FROM "LiteLLM_SpendLogs"')
        assert await logs.fetchall() == [{"request_id": "over", "status": "failure", "spend": 0}]
        balances: Final = await connection.execute(
            'SELECT entity_type,entity_id,spend FROM "LiteLLM_BudgetWindowSpend"'
        )
        assert {
            (row["entity_type"], row["entity_id"]): row["spend"]
            for row in _ROWS.validate_python(await balances.fetchall())
        } == {
            ("organization", "org"): 2,
            ("user", "first"): 2,
            ("tag", "parent"): 2,
            ("tag", "leaf-first"): 2,
        }


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("table", "check"),
    (
        ("LiteLLM_BudgetWindowSpend", "spend < 2"),
        ("LiteLLM_DailyUserSpend", "api_requests = 0"),
        ("LiteLLM_DailyTeamSpend", "api_requests = 0"),
        ("LiteLLM_DailyTagSpend", "api_requests = 0"),
    ),
)
async def test_settlement_rolls_back_all_writes_on_failure(table: LiteralString, check: LiteralString) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for settlement rollback")

    fee: Final = settlement_fee("rolled-back", "first", 2, _NOW)
    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        Redis(decode_responses=False) as redis,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(f'ALTER TABLE "{table}" ADD CONSTRAINT rejected_write CHECK ({check})')
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        with pytest.raises(CheckViolation, match="rejected_write"):
            await ledger.commit((fee,))

        receipts: Final = await connection.execute('SELECT call_id FROM "Daswork_SettlementReceipt"')
        assert await receipts.fetchall() == []
        logs: Final = await connection.execute('SELECT request_id FROM "LiteLLM_SpendLogs"')
        assert await logs.fetchall() == []
        balances: Final = await connection.execute('SELECT spend FROM "LiteLLM_BudgetWindowSpend"')
        assert await balances.fetchall() == []
        for query in (
            'SELECT api_requests FROM "LiteLLM_DailyUserSpend"',
            'SELECT api_requests FROM "LiteLLM_DailyTeamSpend"',
            'SELECT api_requests FROM "LiteLLM_DailyOrganizationSpend"',
            'SELECT api_requests FROM "LiteLLM_DailyTagSpend"',
        ):
            daily = await connection.execute(query)
            assert await daily.fetchall() == []
        await connection.execute(f'ALTER TABLE "{table}" DROP CONSTRAINT rejected_write')
        await ledger.commit((fee,))
        await ledger.commit((fee,))
        receipt: Final = await connection.execute('SELECT call_id FROM "Daswork_SettlementReceipt"')
        assert await receipt.fetchall() == [{"call_id": fee.call_id}]
        log: Final = await connection.execute('SELECT request_id,spend FROM "LiteLLM_SpendLogs"')
        assert await log.fetchall() == [{"request_id": fee.call_id, "spend": 2}]
        budget: Final = await connection.execute('SELECT spend FROM "LiteLLM_BudgetWindowSpend"')
        assert await budget.fetchall() == [{"spend": 2}] * 4


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("wait_at", "redis_ok", "maximum", "status", "reads"),
    (
        ("ping", True, "2", 422, 2),
        ("sql", True, "2", 422, 3),
        ("ping", False, "2", 422, 2),
        ("ping", False, "3", 503, 2),
    ),
)
async def test_sibling_admission_after_concurrent_settlement(
    monkeypatch: pytest.MonkeyPatch,
    wait_at: Literal["ping", "sql"],
    redis_ok: bool,
    maximum: str,
    status: int,
    reads: int,
) -> None:
    monkeypatch.setattr("daswork_enterprise.ledger.resolve_deployments", fixed_deployment)
    gate: Final = Gate()
    database: Final = RecordingDatabase()
    database.maximum = maximum
    database.gate = gate if wait_at == "sql" else None
    async with Redis(decode_responses=False) as redis:
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant; coordination is injected in this test
        ledger.ready = True
        first: Final = await ledger.reserve("first", _MODEL, "/v1/responses", "first-call", "hello", 1)
        ledger.gate = gate if wait_at == "ping" else None
        ledger.redis_ok = redis_ok

        async def admit_sibling() -> None:
            with pytest.raises((BudgetExceededError, ProxyException)) as rejection:
                await ledger.reserve("sibling", _MODEL, "/v1/responses", "sibling-call", "hello", 1)
            error: Final = rejection.value
            if isinstance(error, ProxyException):
                assert (error.code, error.type) == (str(status), "auth_error")
                assert error.message.startswith(
                    "Budget enforcement unavailable: the budget reservation could not be written"
                )
            else:
                assert (error.status, error.category) == (status, "budget_exceeded")

        with anyio.fail_after(2):
            async with anyio.create_task_group() as tasks:
                tasks.start_soon(admit_sibling)
                await gate.entered.wait()
                await ledger.finish(first, measured(1, 1))
                gate.resume.set()

        assert database.balance == Decimal(2)
        assert database.reads == reads
        assert not ledger.active
        failed: Final = next(fee for fee in database.fees if fee.call_id == "sibling-call")
        assert (failed.status, failed.amount, failed.prompt, failed.completion) == ("failure", Decimal(0), 0, 0)
        if status == 503:
            assert (failed.error_code, failed.error_class, failed.organization_id, failed.team_id, failed.user_id) == (
                "503",
                "HTTPException",
                "org",
                "team-sibling",
                "sibling",
            )
            assert not failed.tags


_COUNT_PATHS: Final = ("/responses/input_tokens", "/v1/responses/input_tokens", "/openai/v1/responses/input_tokens")
_COUNT_UPSTREAM: Final = "/v1/responses/input_tokens"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status", "input_tokens"), ((200, 19), (200, "invalid"), (200, None), (400, None), (429, None), (503, None))
)
async def test_responses_input_tokens_uses_count_only(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, status: int, input_tokens: int | str | None
) -> None:
    caplog.set_level(DEBUG, logger="LiteLLM")
    upstream_calls: Final = list[tuple[str, str | None, JsonObject]]()
    prompt: Final = "synthetic-private-count-prompt"
    provider_error: Final = {
        "error": {
            "message": f"count provider refusal for {prompt} using synthetic-provider-key",
            "type": "count_fixture_error",
            "param": "input",
            "code": f"provider-{status}",
        }
    }

    async def upstream(request: web.Request) -> web.StreamResponse:
        upstream_calls.append(
            (request.path, request.headers.get("authorization"), _OBJECT.validate_json(await request.read()))
        )
        if status == 200 and input_tokens is None:
            return web.json_response([prompt], status=200)
        return web.json_response(
            {"object": "response.input_tokens", "input_tokens": input_tokens, "debug_echo": prompt}
            if status == 200
            else provider_error,
            status=status,
            headers={"Retry-After": "11"},
        )

    provider: Final = web.Application()
    provider.router.add_post("/{tail:.*}", upstream)
    runner: Final = web.AppRunner(provider)
    await runner.setup()
    try:
        async with local_count_gateway(runner, monkeypatch) as (client, database):
            replies: Final = [
                await client.post(
                    path,
                    json={"model": _MODEL, "input": value},
                    headers={"authorization": "Bearer synthetic-master"},
                )
                for path, value in product(_COUNT_PATHS, (prompt, 123))
            ]
            for reply in replies:
                if status == 200 and input_tokens == 19:
                    assert reply.status_code == status
                    assert _OBJECT.validate_json(reply.content) == {
                        "object": "response.input_tokens",
                        "input_tokens": 19,
                        "litellm_count_source": "provider",
                    }
                elif status == 200:
                    assert reply.status_code == 500
                    assert _OBJECT.validate_json(reply.content)["error"] == {
                        "message": "Token counting failed",
                        "type": "internal_server_error",
                        "param": None,
                        "code": None,
                    }
                else:
                    assert reply.status_code == status
                    assert _OBJECT.validate_json(reply.content) == provider_error
                assert "retry-after" not in reply.headers
                assert "x-litellm-call-id" not in reply.headers
            assert upstream_calls == [
                (_COUNT_UPSTREAM, "Bearer synthetic-provider-key", {"model": "gpt-4o-mini", "input": value})
                for value in (prompt, 123)
            ] * len(_COUNT_PATHS)
            assert not database.fees
            assert prompt not in caplog.text
            assert "synthetic-provider-key" not in caplog.text
            assert "synthetic-master" not in caplog.text
    finally:
        await runner.cleanup()


class CountDatabase(RecordingDatabase):
    def __init__(self) -> None:
        super().__init__()
        self.allowed_routes: tuple[str, ...] = ("/responses", "/v1/responses")

    def snapshot(self, token: str, window: str) -> JsonObject:
        return {
            **super().snapshot(token, window),
            "allowed_routes": list[JsonValue](self.allowed_routes),
            "key_models": ["all-team-models"],
            "user_models": [_MODEL],
            "organization_models": [_MODEL],
        }

    async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
        if len(parameters) == 2:
            payload: Final = parameters[0]
            assert isinstance(payload, str)
            return tuple(
                {**self.snapshot(item["token"], item["window_start"]), "reserved_tags": item["reserved_tags"]}
                for item in _REQUESTS.validate_json(payload)
                if item["token"] in {fingerprint("synthetic-key"), fingerprint("other-team")}
            )
        return await super().rows(statement, parameters)


@asynccontextmanager
async def local_count_gateway(
    runner: web.AppRunner,
    monkeypatch: pytest.MonkeyPatch,
    java_hook: Callable[[httpx.Request], httpx.Response] = approve_session,
) -> AsyncGenerator[tuple[httpx.AsyncClient, CountDatabase], None]:
    monkeypatch.setenv("DISABLE_AIOHTTP_TRANSPORT", "True")
    monkeypatch.setattr(litellm, "in_memory_llm_clients_cache", LLMClientCache())
    app: Final = synthetic_app()
    database: Final = CountDatabase()
    database.maximum = "0"
    site: Final = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    _, port = TypeAdapter(tuple[str, int]).validate_python(runner.addresses[0])
    address: Final = f"http://127.0.0.1:{port}"
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {
            "model": "openai/gpt-4o-mini",
            "api_base": f"{address}/v1",
            "api_key": "synthetic-provider-key",
        },
        "model_info": {
            "id": "count-team-deployment",
            "team_id": f"team-{fingerprint('synthetic-key')}",
            "organization_id": "org",
            "team_public_model_name": _MODEL,
        },
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0))
    async with (
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(java_hook)) as java,
    ):
        ledger: Final = CoordinatedLedger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant

        def count_ledger(request: Request) -> Ledger:
            assert request.scope.get("endpoint") is responses_input_tokens
            return ledger

        app.dependency_overrides[ledger_dep] = count_ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        yield client, database
        assert not ledger.active
        assert not ledger.reserved
        assert database.balance == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("path", _COUNT_PATHS[:2])
@pytest.mark.parametrize(
    "change",
    (
        "revoke_during_body",
        "revoke_during_credentials",
        "block_key_during_credentials",
        "restrict_routes_during_credentials",
        "delete_deployment",
    ),
)
async def test_responses_input_tokens_checks_authority_at_provider_send(
    monkeypatch: pytest.MonkeyPatch,
    path: str,
    change: Literal[
        "revoke_during_body",
        "revoke_during_credentials",
        "block_key_during_credentials",
        "restrict_routes_during_credentials",
        "delete_deployment",
    ],
) -> None:
    gate: Final = Gate()
    revoked: Final = anyio.Event()
    hook_calls: Final = list[Mapping[str, str]]()
    upstream_calls: Final = list[str]()
    payload: Final = _OBJECT.dump_json({"model": _MODEL, "input": "hello"})

    def java_hook(request: httpx.Request) -> httpx.Response:
        hook_calls.append(TypeAdapter(Mapping[str, str]).validate_json(request.content))
        if revoked.is_set():
            return httpx.Response(403, json={"errorCode": "SESSION_KEY_NOT_ACTIVE", "msg": "private hook detail"})
        return approve_session(request)

    async def upstream(request: web.Request) -> web.StreamResponse:
        upstream_calls.append(request.path)
        return web.json_response({"input_tokens": 19})

    async def upload() -> AsyncGenerator[bytes, None]:
        yield payload[:1]
        if change == "revoke_during_body":
            await gate.wait()
        yield payload[1:]

    async def prepare_credentials(options: Mapping[str, object]) -> Mapping[str, object]:
        if change != "revoke_during_body":
            await gate.wait()
        return await acredential_updates(options)

    async def update_scope() -> None:
        await gate.entered.wait()
        if change == "delete_deployment":
            router: Final = proxy_server.llm_router
            assert isinstance(router, Router)
            router.apply(ChangeSet(delete=("count-team-deployment",)))
            assert not router.registry().has_deployment("count-team-deployment")
        elif change == "block_key_during_credentials":
            database.blocked = True
        elif change == "restrict_routes_during_credentials":
            database.allowed_routes = ("/models",)
        else:
            revoked.set()
        gate.resume.set()

    monkeypatch.setattr("daswork_enterprise.input_tokens.acredential_updates", prepare_credentials)
    provider: Final = web.Application()
    provider.router.add_post(_COUNT_UPSTREAM, upstream)
    runner: Final = web.AppRunner(provider)
    await runner.setup()
    try:
        async with local_count_gateway(runner, monkeypatch, java_hook) as (client, database):
            with anyio.fail_after(5):
                async with anyio.create_task_group() as tasks:
                    tasks.start_soon(update_scope)
                    reply: Final = await client.post(
                        path,
                        content=upload(),
                        headers={
                            "authorization": "Bearer synthetic-key",
                            "content-type": "application/json",
                            "content-length": str(len(payload)),
                        },
                    )
                    if change == "delete_deployment":
                        assert reply.status_code == 503
                        assert _OBJECT.validate_json(reply.content) == {
                            "error": {
                                "message": "provider_count_unavailable",
                                "type": "provider_count_unavailable",
                                "param": None,
                                "code": "503",
                            }
                        }
                    else:
                        assert reply.status_code == 400
                        assert _OBJECT.validate_json(reply.content) == {
                            "error": {
                                "message": "NATIVE_SESSION_CHECK_UNAVAILABLE",
                                "type": "daswork_policy_rejected",
                                "param": None,
                                "code": "400",
                            }
                        }
                        assert reply.headers["x-litellm-call-id"] == hook_calls[0]["requestId"]
                    assert len(hook_calls) == 1
                    assert hook_calls[0]["presentedKeyFingerprint"] == fingerprint("synthetic-key")
            assert not upstream_calls
            assert not database.fees
    finally:
        await runner.cleanup()


@pytest.mark.asyncio
async def test_responses_input_tokens_authenticates_then_validates_and_scopes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: Final = list[str]()
    hook_calls: Final = list[httpx.Request]()

    def java_hook(request: httpx.Request) -> httpx.Response:
        hook_calls.append(request)
        return approve_session(request)

    async def upstream(request: web.Request) -> web.StreamResponse:
        calls.append(request.path)
        return web.json_response({"input_tokens": 19})

    provider: Final = web.Application()
    provider.router.add_post("/{tail:.*}", upstream)
    runner: Final = web.AppRunner(provider)
    await runner.setup()
    try:
        async with local_count_gateway(runner, monkeypatch, java_hook) as (client, database):
            await assert_count_error(client, _COUNT_PATHS[0], {}, {}, 401, "auth_error", None, "401")
            await assert_count_error(
                client,
                _COUNT_PATHS[0],
                {"authorization": "Bearer unknown"},
                {},
                401,
                "token_not_found_in_db",
                "key",
                "401",
            )
            master_headers: Final = {"authorization": "Bearer synthetic-master"}
            for path in _COUNT_PATHS:
                await assert_count_error(
                    client,
                    path,
                    master_headers,
                    {"input": "hello"},
                    400,
                    "invalid_request_error",
                    "model",
                    "missing_required_parameter",
                )
                await assert_count_error(
                    client,
                    path,
                    master_headers,
                    {"model": _MODEL},
                    400,
                    "invalid_request_error",
                    "input",
                    "missing_required_parameter",
                )
            empty_replies: Final = [
                await client.post(path, json={"model": _MODEL, "input": value}, headers=master_headers)
                for path, value in product(_COUNT_PATHS, ("", []))
            ]
            message: Final = (
                """One of "input" or "previous_response_id" or 'prompt' or 'conversation' must be provided."""
            )
            assert all(reply.status_code == 400 for reply in empty_replies)
            assert all(
                _OBJECT.validate_json(reply.content)
                == {
                    "error": {
                        "type": "invalid_request_error",
                        "code": "missing_required_parameter",
                        "param": None,
                        "message": message,
                    }
                }
                for reply in empty_replies
            )
            assert len(database.fees) == 2
            assert all(
                not (fee.token or fee.organization_id or fee.team_id or fee.user_id or fee.tags or fee.model)
                and fee.status == "failure"
                for fee in database.fees
            )
            assert not calls
            assert not hook_calls
            session: Final = {"authorization": "Bearer synthetic-key"}
            body: Final = {"model": _MODEL, "input": "hello"}
            await assert_count_error(
                client,
                _COUNT_PATHS[0],
                session,
                {"model": _MODEL},
                400,
                "invalid_request_error",
                "input",
                "missing_required_parameter",
            )
            accepted: Final = [await client.post(path, json=body, headers=session) for path in _COUNT_PATHS[:2]]
            assert all(answer.status_code == 200 for answer in accepted)
            assert all(_OBJECT.validate_json(answer.content)["input_tokens"] == 19 for answer in accepted)
            assert len(hook_calls) == len(calls) == 2
            wrong_route: Final = await client.post(_COUNT_PATHS[2], json=body, headers=session)
            assert wrong_route.status_code == 403
            wrong_model: Final = await client.post(
                _COUNT_PATHS[0], json={**body, "model": "different-model"}, headers=session
            )
            assert wrong_model.status_code == 403
            wrong_team: Final = await client.post(
                _COUNT_PATHS[0], json=body, headers={"authorization": "Bearer other-team"}
            )
            assert wrong_team.status_code == 403
            spoofed_team: Final = await client.post(
                _COUNT_PATHS[0], json={**body, "team_id": "injection"}, headers=session
            )
            assert spoofed_team.status_code == 400
            assert calls == [_COUNT_UPSTREAM, _COUNT_UPSTREAM]
            assert len(hook_calls) == len(calls)
            assert len(database.fees) == 2
    finally:
        await runner.cleanup()


async def assert_count_error(
    client: httpx.AsyncClient,
    path: str,
    headers: Mapping[str, str],
    body: JsonObject,
    status: int,
    error_type: str,
    param: str | None,
    code: str,
) -> None:
    response: Final = await client.post(path, json=body, headers=headers)
    error: Final = _OBJECT.validate_python(_OBJECT.validate_json(response.content)["error"])
    assert response.status_code == status
    assert (error["type"], error["param"], error["code"]) == (error_type, param, code)


@pytest.mark.asyncio
async def test_input_count_auth_failures_have_one_raw_row_per_call_and_no_budget_or_daily_spend(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dsn: Final = os.environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for checking persisted count authentication failures")
    configured_model: Final = "openai/gpt-4o-mini"
    deployment: Final[DeploymentTypedDict] = {
        "model_name": _MODEL,
        "litellm_params": {"model": configured_model, "api_key": "synthetic-provider-key"},
        "model_info": {"id": "count-shared-deployment"},
    }
    monkeypatch.setattr(proxy_server, "llm_router", Router(model_list=[deployment], num_retries=0))
    app: Final = synthetic_app()

    upstream_calls: Final = list[JsonObject]()
    upstream_failures: Final = {"bad_status": 400, "rate_limit": 429, "unavailable": 503, "bad_count": 200}

    def upstream(request: httpx.Request) -> httpx.Response:
        body: Final = _OBJECT.validate_json(request.content)
        upstream_calls.append(body)
        count_input: Final = body["input"]
        assert isinstance(count_input, str)
        status: Final = upstream_failures[count_input]
        return httpx.Response(
            status, json={"input_tokens": "bad"} if status == 200 else {"error": {"message": "fixture failure"}}
        )

    handler: Final = AsyncHTTPHandler(transport=httpx.MockTransport(upstream))

    def inject_transport(*, llm_provider: str) -> AsyncHTTPHandler:
        assert llm_provider == "openai"
        return handler

    monkeypatch.setattr("litellm.llms.openai.responses.count_tokens.handler.get_async_httpx_client", inject_transport)

    def reject_unexpected_admission(_request: httpx.Request) -> httpx.Response:
        pytest.fail("Early count failures must not be sent for session admission")

    async with (
        await AsyncConnection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection,
        handler.client,
        Redis(decode_responses=False) as redis,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
        httpx.AsyncClient(transport=httpx.MockTransport(reject_unexpected_admission)) as java,
    ):
        await connection.execute(_SETTLEMENT_TABLES)
        await connection.execute(_SETTLEMENT_BINDINGS)
        database: Final = SettlementDatabase(connection)
        ledger: Final = Ledger(database, redis, lambda: _NOW)  # pyright: ignore[reportArgumentType]  # the Redis stub is invariant
        app.dependency_overrides[ledger_dep] = lambda: ledger
        app.dependency_overrides[admission_dep] = lambda: Admission(java, "https://test/admission")
        master: Final = {"authorization": "Bearer synthetic-master"}
        missing: Final = tuple([await client.post(path, content=b"broken json") for path in _COUNT_PATHS])
        unknown: Final = tuple(
            [
                await client.post(path, content=b"broken json", headers={"authorization": "Bearer unknown"})
                for path in _COUNT_PATHS
            ]
        )
        assert all(
            response.status_code == 401
            and _OBJECT.validate_json(response.content)["error"]
            == {"message": "invalid_authorization", "type": "auth_error", "param": None, "code": "401"}
            for response in missing
        )
        assert all(
            response.status_code == 401
            and _OBJECT.validate_json(response.content)["error"]
            == {"message": "token_not_found_in_db", "type": "token_not_found_in_db", "param": "key", "code": "401"}
            for response in unknown
        )

        malformed: Final = tuple(
            [await client.post(path, headers={"authorization": "Basic unknown"}, json={}) for path in _COUNT_PATHS]
        )
        invalid_bodies: Final[tuple[JsonObject, ...]] = (
            {"input": "hello"},
            {"model": _MODEL},
            {"model": _MODEL, "input": ""},
            {"model": _MODEL, "input": []},
        )
        invalid: Final = tuple(
            [await client.post(path, headers=master, json=body) for path, body in product(_COUNT_PATHS, invalid_bodies)]
        )
        assert all(response.status_code == 401 for response in malformed)
        assert all(response.status_code == 400 for response in invalid)
        assert not upstream_calls

        provider_failures: Final = tuple(product(_COUNT_PATHS, upstream_failures.items()))
        replies: Final = tuple(
            [
                await client.post(path, headers=master, json={"model": _MODEL, "input": count_input})
                for path, (count_input, _) in provider_failures
            ]
        )
        assert tuple(response.status_code for response in replies) == tuple(
            500 if status == 200 else status for _, (_, status) in provider_failures
        )
        assert upstream_calls == [
            {"model": "gpt-4o-mini", "input": count_input} for _, (count_input, _) in provider_failures
        ]

        recorded: Final = await database.rows(
            'SELECT status,spend,prompt_tokens,completion_tokens,total_tokens,organization_id,team_id,"user",'
            "call_type,api_key,request_tags,model,model_group,model_id,custom_llm_provider,litellm_call_id,"
            "metadata ? 'user_api_key_alias' AS has_alias "
            'FROM "LiteLLM_SpendLogs"'
        )
        assert len(recorded) == 2 * len(_COUNT_PATHS)
        assert len({str(row["litellm_call_id"]) for row in recorded}) == len(recorded)
        assert all(
            {field: value for field, value in row.items() if field != "litellm_call_id"}
            == {
                "status": "failure",
                "spend": 0,
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "total_tokens": 0,
                "organization_id": None,
                "team_id": None,
                "user": None,
                "call_type": "aresponses",
                "api_key": "",
                "has_alias": False,
                "request_tags": [],
                "model": configured_model,
                "model_group": deployment["model_name"],
                "model_id": "count-shared-deployment",
                "custom_llm_provider": "openai",
            }
            for row in recorded
        )
        balances: Final = await database.rows(
            'SELECT (SELECT COUNT(*) FROM "LiteLLM_BudgetWindowSpend") AS budgets, '
            '(SELECT COUNT(*) FROM "LiteLLM_DailyOrganizationSpend") AS organizations, '
            '(SELECT COUNT(*) FROM "LiteLLM_DailyTagSpend") AS tags'
        )
        assert balances == ({"budgets": 0, "organizations": 0, "tags": 0},)
        assert not ledger.active
        assert not ledger.reserved


@pytest.mark.asyncio
async def test_responses_input_tokens_forwards_safe_count_options(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    requests: Final = list[tuple[str, str | None, JsonObject]]()

    async def upstream(request: web.Request) -> web.StreamResponse:
        requests.append(
            (request.path, request.headers.get("authorization"), _OBJECT.validate_json(await request.read()))
        )
        return web.json_response({"input_tokens": 19})

    provider: Final = web.Application()
    provider.router.add_post("/{tail:.*}", upstream)
    runner: Final = web.AppRunner(provider)
    await runner.setup()

    tools: Final[JsonValue] = [
        {"type": "function", "name": "lookup", "parameters": {"type": "object", "properties": {}}},
        {"type": "future_tool"},
    ]
    items: Final[JsonValue] = [{"role": "user", "content": [{"type": "input_text", "text": "hello"}]}]
    examples: Final[tuple[JsonObject, ...]] = (
        {"input": "plain"},
        {"input": items, "instructions": "count this"},
        {"input": "tools", "tools": tools, "tool_choice": "auto", "parallel_tool_calls": False},
        {
            "input": "structured",
            "text": {"format": {"type": "json_schema", "name": "sample", "schema": {"type": "object"}}},
        },
        {"input": "options", "max_output_tokens": 12, "reasoning": {"effort": "low"}, "temperature": 0.4},
        {"input": "history", "previous_response_id": "resp_fixture"},
    )
    try:
        async with local_count_gateway(runner, monkeypatch) as (client, database):
            replies: Final = [
                await client.post(
                    path,
                    json={
                        "model": _MODEL,
                        **sample,
                        "api_base": "https://untrusted.invalid",
                        "api_key": "untrusted-secret",
                        "model_id": "untrusted-deployment",
                        "model_file_id_mapping": {"model": {"file_input": "file_injection"}},
                        "drop_params": True,
                        "stream": True,
                    },
                    headers={"authorization": "Bearer synthetic-master"},
                )
                for path, sample in product(_COUNT_PATHS, examples)
            ]
            assert all(reply.status_code == 200 for reply in replies), [reply.text for reply in replies]
            assert all(
                _OBJECT.validate_json(reply.content)
                == {"object": "response.input_tokens", "input_tokens": 19, "litellm_count_source": "provider"}
                for reply in replies
            )
            assert requests == [
                (_COUNT_UPSTREAM, "Bearer synthetic-provider-key", {"model": "gpt-4o-mini", **sample})
                for sample in examples
            ] * len(_COUNT_PATHS)
            rejected: Final[tuple[JsonObject, ...]] = (
                {"input": [{"type": "input_file", "file_id": "file_fixture"}]},
                {"input": [{"type": "item_reference", "id": "item_fixture"}]},
                {"input": "hello", "tools": [{"type": "file_search", "vector_store_ids": ["vs_fixture"]}]},
                {"input": "hello", "tools": [{"type": "mcp", "server_url": "https://untrusted.invalid"}]},
                {
                    "input": "hello",
                    "tools": [
                        {
                            "type": "shell",
                            "environment": {"type": "container_reference", "container_id": "cntr_fixture"},
                        }
                    ],
                },
            )
            denied: Final = [
                await client.post(
                    path,
                    json={"model": _MODEL, **sample},
                    headers={"authorization": "Bearer synthetic-key"},
                )
                for path, sample in product(_COUNT_PATHS[:2], rejected)
            ]
            assert all(reply.status_code == 400 for reply in denied), [reply.status_code for reply in denied]
            assert len(requests) == len(replies)
            assert not database.fees
    finally:
        await runner.cleanup()

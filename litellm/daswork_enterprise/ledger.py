import asyncio
import json
import logging
from collections import defaultdict
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import suppress
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from functools import partial
from itertools import chain
from math import isfinite
from typing import TYPE_CHECKING, Annotated, Final, Literal, Never, TypeAlias
from uuid import uuid4

import anyio
from anyio.abc import TaskStatus
from anyio.lowlevel import checkpoint_if_cancelled
from fastapi import HTTPException
from httpx import RemoteProtocolError
from prisma.errors import PrismaError
from pydantic import AwareDatetime, BeforeValidator, JsonValue, TypeAdapter, ValidationError
from redis.asyncio import Redis
from redis.exceptions import NoPermissionError, RedisError
from redis.exceptions import TimeoutError as RedisTimeoutError

from litellm.caching.in_memory_cache import InMemoryCache
from litellm.caching.redis_batch import request_redis_batch_scope
from litellm.caching.redis_cache import RedisCache, RedisCircuitBreakerOpenError
from litellm.constants import DEFAULT_MANAGEMENT_OBJECT_IN_MEMORY_CACHE_TTL, UNKNOWN_MODEL_SPEND_LOG_MODEL
from litellm.cost_calculator import BaseTokenUsageProcessor
from litellm.exceptions import BudgetExceededError as NativeBudgetExceededError
from litellm.litellm_core_utils.litellm_logging import StandardLoggingPayloadSetup, is_valid_sha256_hash
from litellm.proxy._types import (
    DB_CONNECTION_ERROR_TYPES,
    ModelAccessDeniedProxyException,
    ProxyErrorTypes,
    ProxyException,
    UserAPIKeyAuth,
)
from litellm.proxy.auth.auth_exception_handler import (
    _as_proxy_exception,  # pyright: ignore[reportPrivateUsage]  # share native auth exception serialization
)
from litellm.proxy.auth.auth_utils import (
    abbreviate_api_key,
    get_model_from_request,  # pyright: ignore[reportUnknownVariableType]  # native helper returns typed model names
)
from litellm.proxy.auth.model_access_denied import model_access_denied_client_message
from litellm.proxy.auth.resolvers.exceptions import KeyNotFoundError
from litellm.proxy.auth.route_checks import RouteChecks
from litellm.proxy.db.db_lookup_gate import DBLookupDeadlineExceeded, db_lookup_stall_tracker
from litellm.proxy.db.exception_handler import PrismaDBExceptionHandler, call_with_db_reconnect_retry
from litellm.proxy.litellm_pre_call_utils import redact_credential_headers
from litellm.proxy.route_llm_request import (
    ROUTE_ENDPOINT_MAPPING,
    ProxyModelNotFoundError,
)
from litellm.proxy.spend_tracking.budget_reservation import (
    budget_reservation_unavailable_error,
    estimate_max_cost_for_model_info,
)
from litellm.proxy.spend_tracking.spend_counter_batch import spend_counter_batch_scope
from litellm.responses.utils import ResponsesAPIRequestUtils
from litellm.types.utils import Usage

from .batching import Batcher
from .contracts import (
    BudgetExceededError,
    Contract,
    JsonObject,
    KeyParallelLimit,
    KeyRPM,
    KeyTPM,
    Money,
    PublicError,
    SessionMetadata,
    month_start,
)
from .models import (
    AuditModel,
    Deployment,
    DeploymentNotFound,
    DeploymentPlan,
    ResponseCacheRecord,
    ResponseUsage,
    resolve_deployments,
    responses_audit_model,
)
from .reporting_sql import DAILY_REPORT_WRITES
from .response_ids import ResponseIDSecurity
from .security import AdmissionError
from .storage import Database

if TYPE_CHECKING:
    from litellm.proxy.db.exception_handler import (
        _DBReconnectClient,  # pyright: ignore[reportPrivateUsage]  # use the reconnect helper's existing client protocol
    )

_LOG: Final = logging.getLogger(__name__)
_SETTLEMENT_DB_ERRORS: Final = (PrismaError, TimeoutError, *DB_CONNECTION_ERROR_TYPES, RemoteProtocolError)
_PENDING: Final = "daswork:session:uncommitted-fees:v1"
_TAG_RESEED: Final = "daswork:budget:tag-reseed"
_REDIS_REPLIES: Final = TypeAdapter(tuple[object, ...])
_AOF_WAIT_MS: Final = 1500
_COORDINATION_TIMEOUT: Final = 0.4
_UNAVAILABLE: Final = "budget_enforcement_unavailable"
_BATCH_SIZE: Final = 16
_BATCH_DELAY: Final = 0.006
_FIND: Final = """
WITH requests AS (
 SELECT DISTINCT token,window_start,reserved_tags
 FROM jsonb_to_recordset($1::text::jsonb) AS item(token text,window_start text,reserved_tags jsonb)
), pending AS (
 SELECT call_id,token FROM jsonb_to_recordset($2::text::jsonb) AS fee(call_id text,token text)
), settled AS (
 SELECT pending.call_id FROM pending JOIN "Daswork_SettlementReceipt" USING (call_id)
 UNION
 SELECT pending.call_id FROM pending JOIN "LiteLLM_SpendLogs" log ON log.request_id=pending.call_id
 UNION
 SELECT pending.call_id FROM pending JOIN "LiteLLM_SpendLogs" log ON log.litellm_call_id=pending.call_id
 AND log.api_key=pending.token AND log.call_type='aresponses'
), binding AS (
 SELECT k.token,k.key_alias,k.spend AS key_spend,k.expires,k.blocked,k.allowed_routes,k.organization_id,k.user_id,k.team_id,k.metadata,
        k.rpm_limit,k.tpm_limit,k.max_parallel_requests,t.rpm_limit AS team_rpm_limit,u.rpm_limit AS user_rpm_limit,
        t.tpm_limit AS team_tpm_limit,u.tpm_limit AS user_tpm_limit,t.updated_at AS team_updated_at,
        o.budget_id,t.blocked AS team_blocked,t.models,k.models AS key_models,u.models AS user_models,
        o.models AS organization_models,u.max_budget,m.daswork_allowed_models,r.window_start,r.reserved_tags
 FROM requests r JOIN "LiteLLM_VerificationToken" k ON k.token=r.token
 JOIN "LiteLLM_OrganizationTable" o ON o.organization_id=k.organization_id
 JOIN "LiteLLM_UserTable" u ON u.user_id=k.user_id AND u.organization_id=k.organization_id
 JOIN "LiteLLM_TeamTable" t ON t.team_id=k.team_id AND t.organization_id=k.organization_id
 LEFT JOIN "LiteLLM_TeamMembership" m ON m.team_id=k.team_id AND m.user_id=k.user_id
 WHERE k.metadata->>'dw_contract'='LITELLM_SESSION_V1'
), limits AS (
 SELECT a.token,a.window_start,a.reserved_tags,'organization' AS kind,a.organization_id AS identity,b.max_budget
 FROM binding a JOIN "LiteLLM_BudgetTable" b ON b.budget_id=a.budget_id
 UNION ALL SELECT token,window_start,reserved_tags,'user',user_id,max_budget FROM binding
 UNION ALL SELECT a.token,a.window_start,a.reserved_tags,'tag',t.tag_name,b.max_budget FROM binding a
 JOIN "LiteLLM_TagTable" t ON COALESCE(a.reserved_tags,a.metadata->'tags') ? t.tag_name
    AND t.daswork_organization_id=a.organization_id
 JOIN "LiteLLM_BudgetTable" b ON b.budget_id=t.budget_id
)
SELECT a.token,a.key_alias,a.key_spend,a.window_start,a.reserved_tags,to_jsonb(a.expires AT TIME ZONE 'UTC') AS expires,a.blocked,a.allowed_routes,
       a.organization_id,a.user_id,a.team_id,a.metadata,a.team_blocked,a.models,
       COALESCE(a.key_models,ARRAY[]::text[]) AS key_models,
       COALESCE(a.user_models,ARRAY[]::text[]) AS user_models,
       COALESCE(a.organization_models,ARRAY[]::text[]) AS organization_models,
       a.daswork_allowed_models,a.rpm_limit,a.tpm_limit,a.max_parallel_requests,
       a.team_rpm_limit,a.user_rpm_limit,a.team_tpm_limit,a.user_tpm_limit,
       to_jsonb(a.team_updated_at AT TIME ZONE 'UTC') AS team_updated_at,
       (SELECT jsonb_agg(jsonb_build_object('kind',l.kind,'identity',l.identity,
          'maximum',l.max_budget::text,'spend',COALESCE(w.spend,0)::text))
        FROM limits l LEFT JOIN "LiteLLM_BudgetWindowSpend" w ON w.entity_type=l.kind AND w.entity_id=l.identity
        AND w.window_duration='1mo' AND w.window_start=(a.window_start::timestamptz AT TIME ZONE 'UTC')
        WHERE l.token=a.token AND l.window_start=a.window_start
          AND l.reserved_tags IS NOT DISTINCT FROM a.reserved_tags) AS limits,
       CASE WHEN EXISTS (SELECT 1 FROM pending) THEN ARRAY(SELECT call_id FROM settled)
            ELSE ARRAY[]::text[] END AS settled
FROM binding a
"""
_SPEND_LOG_COLUMNS: Final = """
 request_id,litellm_call_id,call_type,api_key,"startTime","endTime",spend,prompt_tokens,completion_tokens,
 total_tokens,organization_id,"user",team_id,request_tags,model,model_id,model_group,custom_llm_provider,
 request_duration_ms,status,metadata,cache_hit,cache_key,end_user,session_id
"""
# A receipt is permanent across raw log retention. A legacy log visible to this
# statement still proves settlement and seeds a receipt without applying the fee.
# Budget and daily rows depend on the claimed fee even when raw logging is disabled.
_SETTLE: Final = f"""
WITH fees AS (
 SELECT * FROM jsonb_to_recordset($1::text::jsonb) AS fee(
  call_id text, token text, started timestamptz, ended timestamptz, amount double precision,
  prompt int, completion int, organization_id text, user_id text, team_id text, tags jsonb,
  model text, model_id text, window_start timestamptz, provider text, duration_ms int, status text, cached int,
  error_code text, error_class text, error_message text, usage_object jsonb, configured_model text, count_only boolean,
  key_alias text,
  omit_spend_log boolean, diagnostic_tags jsonb, request_id text, cache_hit boolean, cache_key text,
  billed_retry_attempt boolean, end_user text, session_id text
 )
), claimed AS (
 INSERT INTO "Daswork_SettlementReceipt"(call_id)
 SELECT call_id FROM fees ORDER BY call_id
 ON CONFLICT (call_id) DO NOTHING RETURNING call_id
), eligible_fee AS (
 SELECT fee.*, COALESCE(configured_model,model) AS logged_model,
 COALESCE(NULLIF(usage_object,'null'::jsonb),jsonb_build_object(
 'prompt_tokens',prompt,'completion_tokens',completion,'total_tokens',prompt+completion,
 'prompt_tokens_details',jsonb_build_object('cached_tokens',cached))) AS usage_details
 FROM fees fee JOIN claimed USING (call_id)
 WHERE NOT EXISTS (SELECT 1 FROM "LiteLLM_SpendLogs" log WHERE log.request_id=fee.call_id
 OR (log.litellm_call_id=fee.call_id AND log.api_key=fee.token AND log.call_type='aresponses'))
), log_values AS (
 SELECT request_id,call_id,'aresponses' AS call_type,token,started AT TIME ZONE 'UTC' AS started,
 ended AT TIME ZONE 'UTC' AS ended,amount,prompt,completion,prompt+completion AS total,organization_id,user_id,team_id,
 tags || COALESCE(diagnostic_tags,'[]'::jsonb) AS request_tags,
 logged_model,model_id,model,provider,duration_ms,status,
 jsonb_build_object('status',status,'usage_object',usage_details)
 || CASE WHEN count_only THEN '{{"count_only":true}}'::jsonb ELSE '{{}}'::jsonb END
 || CASE WHEN billed_retry_attempt THEN '{{"billed_retry_attempt":true}}'::jsonb ELSE '{{}}'::jsonb END
 || CASE WHEN error_code IS NULL THEN '{{}}'::jsonb
         ELSE jsonb_build_object('error_information',jsonb_strip_nulls(jsonb_build_object(
             'error_code',error_code,'error_class',error_class,'error_message',error_message))) END
 || CASE WHEN key_alias IS NULL THEN '{{}}'::jsonb
         ELSE jsonb_build_object('user_api_key_alias',key_alias) END AS metadata,
 CASE WHEN cache_hit THEN 'True' WHEN cache_key IS NULL THEN ''
      WHEN status='failure' THEN 'False' ELSE 'None' END AS cache_hit, COALESCE(cache_key,'') AS cache_key,
 end_user,session_id
 FROM eligible_fee WHERE omit_spend_log IS NOT TRUE
), response_log AS (
 INSERT INTO "LiteLLM_SpendLogs"({_SPEND_LOG_COLUMNS})
 SELECT * FROM log_values WHERE request_id IS NOT NULL
 ORDER BY request_id,call_id ON CONFLICT (request_id) DO NOTHING
 RETURNING litellm_call_id
), call_log AS (
 -- A provider can reuse its response ID across distinct calls. Retain each call's log and fee.
 INSERT INTO "LiteLLM_SpendLogs"({_SPEND_LOG_COLUMNS})
 SELECT call_id,call_id,call_type,token,started,ended,amount,prompt,completion,total,organization_id,user_id,team_id,
 request_tags,logged_model,model_id,model,provider,duration_ms,status,metadata,cache_hit,cache_key,end_user,session_id
 FROM log_values WHERE NOT EXISTS (SELECT 1 FROM response_log WHERE litellm_call_id=call_id)
 ORDER BY call_id ON CONFLICT (request_id) DO NOTHING
 RETURNING litellm_call_id
), new_fee AS (
 SELECT fee.* FROM eligible_fee fee WHERE fee.omit_spend_log IS TRUE
 OR EXISTS (SELECT 1 FROM response_log WHERE litellm_call_id=fee.call_id)
 OR EXISTS (SELECT 1 FROM call_log WHERE litellm_call_id=fee.call_id)
), key_write AS (
 UPDATE "LiteLLM_VerificationToken" AS key_record SET spend=key_record.spend+charges.spend
 FROM (SELECT token,SUM(amount) AS spend FROM new_fee WHERE amount>0 AND token<>'' GROUP BY token) charges
 WHERE key_record.token=charges.token
), entities AS (
 SELECT scope.kind,scope.identity,fee.window_start,fee.amount
 FROM new_fee fee
 CROSS JOIN LATERAL (
  SELECT 'organization' AS kind,fee.organization_id AS identity UNION ALL SELECT 'user',fee.user_id
  UNION ALL SELECT 'tag',jsonb_array_elements_text(fee.tags)
 ) AS scope
 WHERE fee.amount > 0
), windows AS (
 SELECT kind,identity,window_start,SUM(amount) AS spend FROM entities GROUP BY kind,identity,window_start
), latest AS (
 SELECT DISTINCT ON (kind,identity) kind,identity,window_start,spend
 FROM windows ORDER BY kind,identity,window_start DESC
), budget_write AS (
 INSERT INTO "LiteLLM_BudgetWindowSpend" AS balance(entity_type,entity_id,window_duration,window_start,spend,updated_at)
 SELECT kind,identity,'1mo',window_start AT TIME ZONE 'UTC',spend,now() FROM latest ORDER BY kind,identity
 ON CONFLICT(entity_type,entity_id,window_duration) DO UPDATE SET
  window_start=EXCLUDED.window_start,spend=CASE WHEN balance.window_start=EXCLUDED.window_start
  THEN balance.spend + EXCLUDED.spend ELSE EXCLUDED.spend END,updated_at=now()
 WHERE balance.window_start <= EXCLUDED.window_start
 RETURNING entity_id
)
{DAILY_REPORT_WRITES}
SELECT entity_id FROM budget_write
"""


class Limit(Contract):
    kind: str
    identity: str
    maximum: Money | None
    spend: Decimal

    @property
    def scope(self) -> tuple[str, str]:
        return (self.kind, self.identity)


@dataclass(frozen=True, slots=True)
class BudgetShortfall:
    limit: Limit
    maximum: Decimal
    spend: Decimal
    reserved: Decimal


def _cached_tag_reseed(value: object) -> Decimal:
    number: Final = value.decode("ascii", errors="replace") if isinstance(value, bytes) else value
    if isinstance(number, (str, int, float)):
        with suppress(InvalidOperation):
            amount: Final = Decimal(str(number))
            if amount.is_finite() and amount > 0:
                return amount
    return Decimal(0)


def counter_budget_message(limit: Limit, spend: float, maximum: float, estimate: float | None = None) -> str:
    detail: Final = "" if estimate is None else f"Estimated request cost: {estimate}, "
    return (
        f"Budget has been exceeded! {limit.kind.capitalize()}={limit.identity} "
        f"Current cost: {spend}, {detail}Max budget: {maximum}"
    )


def settled_budget_message(limit: Limit, spend: float, maximum: float) -> str:
    if limit.kind == "user":
        return f"ExceededBudget: User={limit.identity} over budget. Spend={spend}, Budget={maximum}"
    return counter_budget_message(limit, spend, maximum)


class Binding(Contract):
    token: str
    key_alias: str | None = None
    key_spend: float = 0.0
    window_start: str
    expires: AwareDatetime
    blocked: bool
    allowed_routes: tuple[str, ...]
    organization_id: str
    user_id: str
    team_id: str
    metadata: SessionMetadata
    team_blocked: bool
    models: tuple[str, ...]
    daswork_allowed_models: tuple[str, ...] | None
    limits: tuple[Limit, ...]
    settled: tuple[str, ...]
    reserved_tags: tuple[str, ...] | None = None
    key_models: tuple[str, ...] = ()
    user_models: tuple[str, ...] = ()
    organization_models: tuple[str, ...] = ()
    rpm_limit: KeyRPM | None = None
    team_rpm_limit: KeyRPM | None = None
    user_rpm_limit: KeyRPM | None = None
    tpm_limit: KeyTPM | None = None
    team_tpm_limit: KeyTPM | None = None
    user_tpm_limit: KeyTPM | None = None
    max_parallel_requests: KeyParallelLimit | None = None
    team_updated_at: AwareDatetime | None = None

    def allows_model(self, model: str) -> bool:
        return self.model_denial_type(model) is None

    def model_denial_type(self, model: str) -> ProxyErrorTypes | None:
        member_models: Final = self.daswork_allowed_models
        if self.key_models and "all-team-models" not in self.key_models and model not in self.key_models:
            return ProxyErrorTypes.key_model_access_denied
        if (
            member_models is None
            or (self.models and model not in self.models)
            or model not in (member_models or self.models)
        ):
            return ProxyErrorTypes.team_model_access_denied
        if self.user_models and model not in self.user_models:
            return ProxyErrorTypes.user_model_access_denied
        if self.organization_models and model not in self.organization_models:
            return ProxyErrorTypes.org_model_access_denied
        return None

    def tpm_scopes(self, team_limit: KeyTPM | None) -> tuple[tuple[str, str, int | None], ...]:
        return (
            ("api_key", self.token, self.tpm_limit),
            ("user", self.user_id, self.user_tpm_limit),
            ("team", self.team_id, team_limit),
        )

    @property
    def budget_scopes(self) -> frozenset[tuple[str, str]]:
        return frozenset(limit.scope for limit in self.limits)


class SessionAuthenticationError(PublicError):
    def __init__(
        self,
        binding: Binding | None,
        checked_at: datetime,
        category: Literal["token_not_found_in_db", "token_expired", "key_blocked", "team_blocked"],
    ) -> None:
        super().__init__(401, category)
        self.binding: Final = binding
        self.checked_at: Final = checked_at

    def original_error(self, presented: str) -> Exception:
        if self.binding is None:
            return KeyNotFoundError(presented)
        if self.category == "key_blocked":
            return blocked_key_error()
        if self.category == "team_blocked":
            return Exception(f"Team={self.binding.team_id} is blocked. Update via `/team/unblock` if you're an admin.")
        return expired_key_error(self.binding.expires, self.checked_at, presented)


def blocked_key_error() -> ProxyException:
    return ProxyException(
        "Authentication Error, Key is blocked. Update via `/key/unblock` if you're an admin.",
        ProxyErrorTypes.auth_error,
        None,
        401,
    )


def expired_key_error(expiry: datetime, now: datetime, presented: str) -> ProxyException:
    return ProxyException(
        f"Authentication Error - Expired Key. Key Expiry time {expiry.astimezone(UTC)} "
        f"and current time {now.astimezone(UTC)}",
        ProxyErrorTypes.expired_key,
        abbreviate_api_key(presented),
        401,
    )


@dataclass(frozen=True, slots=True)
class ResponsesAdmission:
    binding: Binding
    started: datetime


@dataclass(frozen=True, slots=True)
class Reservation:
    binding: Binding
    deployment_plan: DeploymentPlan
    started: datetime
    estimate: Decimal
    call_id: str
    previous_response_id: str | None
    diagnostic_tags: tuple[str, ...] = ()
    session_id: str = field(default_factory=lambda: str(uuid4()))

    @property
    def deployment(self) -> Deployment:
        return self.deployment_plan.primary


def require_model_access(binding: Binding, model: str) -> None:
    if (denial := binding.model_denial_type(model)) is not None:
        raise ModelAccessDeniedProxyException(
            message=model_access_denied_client_message(model=model),
            internal_message=f"Responses model denied by {denial.value}",
            type=denial,
            param="model",
            code=403,
        )


def missing_input_estimate(body: Mapping[str, object], path: str, plan: DeploymentPlan) -> Decimal | None:
    request: Final = dict(body)
    with suppress(OverflowError):
        costs: Final = (
            estimate_max_cost_for_model_info(request, path, deployment.model_name, deployment.pricing)
            for deployment in plan.candidates
        )
        estimate: Final = max((cost for cost in costs if cost is not None and isfinite(cost)), default=None)
        if estimate is not None:
            return Decimal(str(estimate))
    return None


class Fee(Contract):
    call_id: str
    request_id: str | None = None
    token: str
    key_alias: str | None = None
    organization_id: str | None
    user_id: str | None
    team_id: str | None
    tags: tuple[str, ...]
    started: AwareDatetime
    ended: AwareDatetime
    amount: Decimal
    prompt: int
    completion: int
    model: str
    model_id: str
    provider: str
    duration_ms: int
    status: str
    cached: int
    error_code: str | None = None
    error_class: str | None = None
    error_message: str | None = None
    usage_object: JsonObject | None = None
    configured_model: str | None = None
    count_only: bool = False
    omit_spend_log: bool = False
    diagnostic_tags: tuple[str, ...] = ()
    cache_hit: bool = False
    cache_key: str | None = None
    billed_retry_attempt: bool = False
    end_user: str | None = None
    session_id: str | None = None


@dataclass(frozen=True, slots=True)
class FailedAttemptCharge:
    deployment: Deployment
    usage: ResponseUsage


def combined_attempt_usage(prior: tuple[FailedAttemptCharge, ...], current: ResponseUsage | None) -> Usage:
    attempts: Final = [charge.usage.usage for charge in prior]
    if current is not None:
        attempts.append(current.usage)
    return BaseTokenUsageProcessor.combine_usage_objects(attempts)


BudgetReadKey: TypeAlias = tuple[str, str, tuple[str, ...] | None]


@dataclass(frozen=True, slots=True)
class BudgetSnapshot:
    revision: int
    bindings: Mapping[BudgetReadKey, Binding | ValidationError]


_BINDING_KEY: Final = TypeAdapter(BudgetReadKey)
_PENDING_VALUES: Final = TypeAdapter(dict[str, bytes])
_AOF_ACK: Final = TypeAdapter(tuple[object, tuple[int, int]])
_NO_RESPONSE_ID_KEY: Final = ResponseIDSecurity(None)
_USAGE_OBJECT: Final = TypeAdapter(JsonObject)
_USAGE_FIELDS: Final = frozenset(
    {"prompt_tokens", "completion_tokens", "total_tokens", "prompt_tokens_details", "completion_tokens_details"}
)
_COUNT_AUDIT_IDENTITIES: Final = ("organization_id", "user_id", "team_id")


def _restore_pending_count_audit(value: JsonValue) -> JsonValue:
    match value:
        case {
            "count_only": True,
            "token": "",
            "status": "failure",
            "error_code": "401",
            "amount": "0",
            "tags": [],
            "prompt": 0,
            "completion": 0,
            "cached": 0,
        } if all(field not in value for field in _COUNT_AUDIT_IDENTITIES):
            return {**value, **dict.fromkeys(_COUNT_AUDIT_IDENTITIES)}
        case _:
            return value


_PENDING_FEE: Final[TypeAdapter[Fee]] = TypeAdapter(Annotated[Fee, BeforeValidator(_restore_pending_count_audit)])


@dataclass(frozen=True, slots=True)
class ResponsesAuditIdentity:
    organization_id: str
    user_id: str
    team_id: str
    key_alias: str | None
    expires: datetime


class Ledger:
    def __init__(
        self,
        db: Database,
        redis: "Redis[str | bytes]",
        clock: Callable[[], datetime],
        *,
        coordination: RedisCache | None = None,
        prisma_client: "_DBReconnectClient | None" = None,
        response_ids: ResponseIDSecurity = _NO_RESPONSE_ID_KEY,
        disable_spend_logs: bool = False,
        responses_audit_ttl: float = DEFAULT_MANAGEMENT_OBJECT_IN_MEMORY_CACHE_TTL,
        spend_updates_disabled: Callable[[], bool] | None = None,
        error_logs_disabled: Callable[[], bool] | None = None,
        pre_routing_error_logs_disabled: Callable[[], bool] | None = None,
    ) -> None:
        self.db = db
        self.redis = redis
        self.clock = clock
        self.coordination = coordination
        self.prisma_client = prisma_client
        self.response_ids = response_ids
        self.disable_spend_logs = disable_spend_logs
        self.responses_audit_ttl = responses_audit_ttl
        self.responses_audit_identities: Final = InMemoryCache()
        self.responses_audit_revision = 0
        self.spend_updates_disabled = spend_updates_disabled
        self.error_logs_disabled = error_logs_disabled
        self.pre_routing_error_logs_disabled = pre_routing_error_logs_disabled
        self.active: Final = dict[str, Reservation]()
        self.reserved: Final = defaultdict[tuple[str, str], Decimal](Decimal)
        self.undelivered: Final = dict[str, Fee]()
        self.retryable: Final = set[str]()
        self.journal_cleanup: Final = set[str]()
        self.volatile: Final = set[str]()
        self.wake: Final = asyncio.Event()
        self.ready = False
        self.revision = 0
        self.reads: Final = Batcher(self.read_budgets, _BATCH_DELAY, _BATCH_SIZE)
        self.writes: Final = Batcher(self.commit_requests, _BATCH_DELAY, _BATCH_SIZE)

    def readiness_checkpoint(self) -> Literal["journal_startup", "fee_recovery"] | None:
        if not self.ready:
            return "journal_startup"
        return "fee_recovery" if self.volatile else None

    def invalidate_responses_audit_identities(self, tokens: Sequence[str]) -> None:
        if not tokens:
            return
        self.responses_audit_revision += 1
        for token in tokens:
            self.responses_audit_identities.delete_cache(token)

    def _responses_audit_identity(self, token: str, now: datetime) -> ResponsesAuditIdentity | None:
        cached: Final[object] = self.responses_audit_identities.get_cache(token)  # pyright: ignore[reportUnknownVariableType, reportUnknownMemberType]  # cache payload is narrowed below
        return cached if isinstance(cached, ResponsesAuditIdentity) and cached.expires > now else None

    async def read_budgets(self, requests: tuple[BudgetReadKey, ...]) -> BudgetSnapshot:
        revision: Final = self.revision
        params: Final = json.dumps(
            tuple({"token": token, "window_start": window, "reserved_tags": tags} for token, window, tags in requests)
        )
        pending: Final = json.dumps(
            tuple({"call_id": fee.call_id, "token": fee.token} for fee in self.undelivered.values())
        )
        deadline: Final = 2
        read: Final = partial(self.db.rows, _FIND, (params, pending))
        try:
            with anyio.fail_after(deadline):
                rows: Final = (
                    await read()
                    if self.prisma_client is None
                    else await call_with_db_reconnect_retry(
                        self.prisma_client,
                        read,
                        reason="auth_responses_budget_lookup_failure",
                    )
                )
        except TimeoutError as exc:
            db_lookup_stall_tracker.record_hit()
            raise DBLookupDeadlineExceeded("responses admission", deadline) from exc
        bindings: Final = dict[BudgetReadKey, Binding | ValidationError]()
        for row in rows:
            key = _BINDING_KEY.validate_python((row.get("token"), row.get("window_start"), row.get("reserved_tags")))
            try:
                bindings[key] = Binding.model_validate(row)
            except ValidationError as exc:
                bindings[key] = exc
        return BudgetSnapshot(revision, bindings)

    def check_binding(
        self, binding: Binding | ValidationError | None, model: str | None, path: str, now: datetime
    ) -> Binding:
        active: Final = self.check_responses_key(binding, now)
        if active.allowed_routes and path not in active.allowed_routes:
            RouteChecks.is_virtual_key_allowed_to_call_route(
                route=path, valid_token=UserAPIKeyAuth(allowed_routes=list(active.allowed_routes))
            )
        if active.team_blocked:
            raise SessionAuthenticationError(active, now, "team_blocked")
        if model is not None:
            self.check_model(active, model)
        if len(active.limits) != 2 + len(active.reserved_tags or active.metadata.tags):
            raise PublicError(503, _UNAVAILABLE)
        return active

    def check_responses_key(self, binding: Binding | ValidationError | None, now: datetime) -> Binding:
        if isinstance(binding, Binding) and binding.blocked:
            raise SessionAuthenticationError(binding, now, "key_blocked")
        return self.check_session(binding, now)

    @staticmethod
    def check_session(binding: Binding | ValidationError | None, now: datetime) -> Binding:
        if isinstance(binding, ValidationError):
            raise binding
        if binding is None:
            raise SessionAuthenticationError(None, now, "token_not_found_in_db")
        if binding.expires <= now:
            raise SessionAuthenticationError(binding, now, "token_expired")
        return binding

    @staticmethod
    def check_model(binding: Binding, model: str) -> None:
        if not binding.allows_model(model):
            raise PublicError(403, "model_not_allowed")

    async def check_retry_binding(self, entry: Reservation, path: str, model: str) -> None:
        original: Final = entry.binding
        key: Final = (original.token, month_start(self.clock()).isoformat(), None)
        try:
            with anyio.fail_after(3):
                snapshot: Final = await self.reads.submit(key)
            current: Final = self.check_binding(
                snapshot.bindings.get(key), entry.deployment.model_name, path, self.clock()
            )
            if (current.organization_id, current.team_id, current.user_id) != (
                original.organization_id,
                original.team_id,
                original.user_id,
            ):
                raise AdmissionError()
            if model != entry.deployment.model_name:
                self.check_model(current, model)
        except (PublicError, HTTPException, ProxyException, PrismaError, ValidationError, TimeoutError) as exc:
            _LOG.warning("checkpoint=retry_admission call=%s category=%s", entry.call_id, type(exc).__name__)
            raise AdmissionError() from None

    async def count_session(self, presented: str, path: str, call_id: str) -> Binding:
        key: Final = (presented, month_start(self.clock()).isoformat(), None)
        try:
            snapshot: Final = await self.reads.submit(key)
            active: Final = self.check_session(snapshot.bindings.get(key), self.clock())
        except (PrismaError, ValidationError, TimeoutError) as exc:
            _LOG.warning("checkpoint=count_admission call=%s category=%s", call_id, type(exc).__name__)
            raise PublicError(503, _UNAVAILABLE) from exc
        if active.blocked or active.team_blocked:
            raise PublicError(403, "session_blocked")
        RouteChecks.is_virtual_key_allowed_to_call_route(
            route=path, valid_token=UserAPIKeyAuth(allowed_routes=list(active.allowed_routes))
        )
        return active

    async def check_count_binding(self, original: Binding, path: str, model: str, call_id: str) -> None:
        try:
            current: Final = await self.count_session(original.token, path, call_id)
            self.check_model(current, model)
            if (current.organization_id, current.team_id, current.user_id, current.metadata.dw_session_ref) != (
                original.organization_id,
                original.team_id,
                original.user_id,
                original.metadata.dw_session_ref,
            ):
                raise AdmissionError(call_id)
        except PublicError as error:
            if error.status == 503:
                raise
            _LOG.warning("checkpoint=count_send_admission call=%s category=%s", call_id, error.category)
            raise AdmissionError(call_id) from None
        except HTTPException:
            _LOG.warning("checkpoint=count_send_admission call=%s category=route_not_allowed", call_id)
            raise AdmissionError(call_id) from None

    async def reserve(
        self,
        presented: str,
        model: str,
        path: str,
        call_id: str,
        request: str,
        completion: int | None,
        *,
        previous_response_id: str | None = None,
        ordered: bool = False,
        missing_input_body: Mapping[str, object] | None = None,
        early_admission: ResponsesAdmission | None = None,
        request_headers: Mapping[str, str] | None = None,
        diagnostic_tags: tuple[str, ...] = (),
    ) -> Reservation:
        reserved_tags: Final = early_admission.binding.metadata.tags if early_admission is not None else None
        authorization_model: Final = None if early_admission is not None else model
        coordination: Final = self._responses_coordination_cache()
        unscoped_redis_ok: Final = await self.check_coordination() if coordination is None else None
        audit_revision: Final = self.responses_audit_revision
        snapshot, snapshot_at = await self._authorize_responses(
            presented, authorization_model, path, call_id, reserved_tags=reserved_tags
        )
        revision: Final = self.revision
        loop: Final = asyncio.get_running_loop()
        before_coordination: Final = loop.time()
        needs_coordination: Final = any(limit.maximum is not None for limit in snapshot.limits)
        redis_ok: Final = (
            await self._check_responses_coordination(snapshot, snapshot_at)
            if coordination is not None and needs_coordination
            else unscoped_redis_ok is not False
        )
        current_time: Final = self.clock()
        snapshot_may_have_changed: Final = (
            self.revision != revision
            or self.responses_audit_revision != audit_revision
            or loop.time() - before_coordination > _COORDINATION_TIMEOUT
            or current_time >= snapshot.expires
            or month_start(current_time) != month_start(snapshot_at)
        )
        binding, now = (
            await self._authorize_responses(presented, authorization_model, path, call_id, reserved_tags=reserved_tags)
            if coordination is not None and needs_coordination and snapshot_may_have_changed
            else (snapshot, snapshot_at)
        )
        initial: Final = early_admission.binding if early_admission is not None else binding
        if early_admission is not None and (
            initial.window_start != binding.window_start or initial.budget_scopes != binding.budget_scopes
        ):
            _LOG.warning("checkpoint=responses_admission call=%s category=budget_scope_changed", call_id)
            raise PublicError(503, _UNAVAILABLE)
        started: Final = early_admission.started if early_admission is not None else now
        retained: Final = (
            initial.model_copy(update={"limits": binding.limits, "settled": binding.settled})
            if early_admission is not None
            else binding
        )
        try:
            entry: Final = self.estimate_reservation(
                retained,
                model,
                call_id,
                request,
                completion,
                started,
                previous_response_id,
                path,
                ordered=ordered,
                missing_input_body=missing_input_body,
                diagnostic_tags=diagnostic_tags,
            )
            if early_admission is not None:
                require_model_access(initial, model)
                if binding != initial:
                    require_model_access(binding, model)
        except DeploymentNotFound:
            not_found: Final = ProxyModelNotFoundError(ROUTE_ENDPOINT_MAPPING["aresponses"], model)
            await self.record_responses_auth_failure(
                call_id,
                started,
                model,
                not_found,
                presented=presented,
                binding=retained,
                request_headers=request_headers,
            )
            raise not_found from None
        except ModelAccessDeniedProxyException as error:
            await self.record_responses_auth_failure(
                call_id, started, model, error, presented=presented, binding=retained
            )
            raise
        if missing_input_body is not None:
            await self._check_responses_budget(binding, model, now, call_id, entry.estimate, redis_ok=redis_ok)
        confirmed: Final[Mapping[tuple[str, str], Decimal]] = (
            self.confirmed_spend(binding.settled, month_start(now)) if entry.estimate else {}
        )
        shortfalls: Final = tuple(self._budget_shortfalls(binding, entry.estimate, confirmed))
        if shortfalls:
            await self._record_budget_denial(entry, phase="pre_routing")
            raise self._responses_budget_denial(binding, shortfalls, entry.estimate)
        if self.readiness_checkpoint() is not None:
            raise PublicError(503, _UNAVAILABLE)
        if not redis_ok and any(limit.maximum is not None for limit in binding.limits):
            await self._reject_unavailable_responses_budget(retained, model, started, call_id)
        # Hold against the authoritative balances before awaiting Redis so another
        # request cannot spend the headroom this request already passed against.
        self.hold(entry)
        try:
            tag_shortfalls: Final = await self._tag_reseed_shortfalls(entry, confirmed)
        except BaseException:
            self.release(call_id)
            raise
        if tag_shortfalls:
            self.release(call_id)
            await self._record_budget_denial(entry, phase="pre_routing")
            raise self._responses_budget_denial(binding, tag_shortfalls, entry.estimate)
        return entry

    async def _tag_reseed_shortfalls(
        self, entry: Reservation, confirmed: Mapping[tuple[str, str], Decimal]
    ) -> tuple[BudgetShortfall, ...]:
        cache: Final = self.coordination
        if cache is None or entry.estimate <= 0:
            return ()
        binding: Final = entry.binding
        limited_tags: Final = tuple(
            limit for limit in binding.limits if limit.kind == "tag" and limit.maximum is not None and limit.maximum > 0
        )
        if not limited_tags:
            return ()
        reserved: Final = {limit.scope: self.reserved[limit.scope] - entry.estimate for limit in limited_tags}
        reseeds: Final = tuple(f"{_TAG_RESEED}:{binding.window_start}:{limit.identity}" for limit in limited_tags)
        shortfalls: Final = list[BudgetShortfall]()
        try:
            with anyio.fail_after(_COORDINATION_TIMEOUT):
                async with self.redis.pipeline(transaction=False) as pipeline:
                    for limit, reseed in zip(limited_tags, reseeds, strict=True):
                        pipeline.get(cache.check_and_fix_namespace(f"spend:tag:{limit.identity}"))  # pyright: ignore[reportUnknownMemberType]  # Redis stub lacks pipeline types
                        pipeline.get(cache.check_and_fix_namespace(reseed))  # pyright: ignore[reportUnknownMemberType]  # Redis stub lacks pipeline types
                    replies: Final = _REDIS_REPLIES.validate_python(
                        await pipeline.execute(raise_on_error=False)  # pyright: ignore[reportUnknownMemberType]  # Redis stub lacks its response type
                    )
                for limit, reseed, (counter, adjustment) in zip(
                    limited_tags, reseeds, zip(replies[::2], replies[1::2], strict=True), strict=True
                ):
                    maximum = limit.maximum
                    assert maximum is not None
                    if isinstance(adjustment, RedisError):
                        raise adjustment
                    denied = isinstance(counter, NoPermissionError)
                    if isinstance(counter, RedisError) and not denied:
                        raise counter
                    if denied and limit.spend > 0:
                        # A denied Tag read triggers another seed from settled spend.
                        # Keep that addition in Redis, scoped to this Tag and budget month.
                        adjustment = await cache.async_increment(  # pyright: ignore[reportUnknownMemberType]  # native cache decorator is untyped
                            key=reseed, value=float(limit.spend), refresh_ttl=True
                        )
                    offset = _cached_tag_reseed(adjustment)
                    if not offset:
                        continue
                    spend = limit.spend + confirmed.get(limit.scope, Decimal(0)) + offset
                    held = reserved[limit.scope]
                    if spend + held + entry.estimate > maximum:
                        shortfalls.append(BudgetShortfall(limit, maximum, spend, held))
                    if not denied:
                        await cache.async_refresh_ttl(key=reseed)  # pyright: ignore[reportUnknownMemberType]  # native cache decorator is untyped
        except (RedisError, RedisCircuitBreakerOpenError, ValidationError, TimeoutError) as exc:
            _LOG.warning("checkpoint=tag_budget_reseed call=%s category=%s", entry.call_id, type(exc).__name__)
        return tuple(shortfalls)

    async def _authorize_responses(
        self, presented: str, model: object, path: str, call_id: str, *, reserved_tags: tuple[str, ...] | None = None
    ) -> tuple[Binding, datetime]:
        started: Final = self.clock()
        audit_revision: Final = self.responses_audit_revision
        try:
            with anyio.fail_after(3):
                while True:
                    key = (presented, month_start(self.clock()).isoformat(), reserved_tags)
                    snapshot = await self.reads.submit(key)
                    await checkpoint_if_cancelled()
                    now = self.clock()
                    if self.revision == snapshot.revision and key[1] == month_start(now).isoformat():
                        break
                binding: Final = self.check_binding(snapshot.bindings.get(key), None, path, now)
        except SessionAuthenticationError as auth_error:
            if self._responses_audit_identity(presented, now=auth_error.checked_at) is not None:
                self.invalidate_responses_audit_identities((presented,))
            await self.record_responses_auth_failure(
                call_id,
                auth_error.checked_at,
                model,
                auth_error.original_error(presented),
                presented=presented,
                binding=auth_error.binding,
            )
            raise
        except (PrismaError, ValidationError, TimeoutError, *DB_CONNECTION_ERROR_TYPES) as exc:
            _LOG.warning("checkpoint=admission call=%s category=%s", call_id, type(exc).__name__)
            if isinstance(exc, (PrismaError, DBLookupDeadlineExceeded, *DB_CONNECTION_ERROR_TYPES)):
                outage: Final = PrismaDBExceptionHandler.find_database_service_unavailable_error_in_chain(exc)
                if outage is not None:
                    await self.record_responses_auth_failure(
                        call_id,
                        started,
                        model,
                        outage,
                        presented=presented,
                        binding=self._responses_audit_identity(presented, self.clock()),
                        usage_object={},
                    )
                    raise PrismaDBExceptionHandler.service_unavailable_proxy_exception(outage) from exc
            raise PublicError(503, _UNAVAILABLE) from exc
        if self.responses_audit_revision == audit_revision and is_valid_sha256_hash(presented):
            identity: Final = ResponsesAuditIdentity(
                binding.organization_id, binding.user_id, binding.team_id, binding.key_alias, binding.expires
            )
            if self._responses_audit_identity(presented, now) != identity:
                self.responses_audit_identities.set_cache(  # pyright: ignore[reportUnknownMemberType]  # native cache lacks parameter types
                    presented, identity, ttl=self.responses_audit_ttl
                )
        targets: Final = model if isinstance(model, str) and model else get_model_from_request({"model": model}, path)
        try:
            for target in (targets,) if isinstance(targets, str) else targets or ():
                require_model_access(binding, target)
        except ModelAccessDeniedProxyException as error:
            await self.record_responses_auth_failure(call_id, now, model, error, presented=presented, binding=binding)
            raise
        return binding, now

    async def authorize_unrouted_responses(
        self, presented: str, model: object, path: str, call_id: str
    ) -> ResponsesAdmission:
        binding, now = await self._authorize_responses(presented, model, path, call_id)
        await self._check_responses_budget(binding, model, now, call_id, Decimal(0))
        return ResponsesAdmission(binding, now)

    async def authorize_missing_responses_input(
        self,
        presented: str,
        body: Mapping[str, object],
        path: str,
        call_id: str,
    ) -> ResponsesAdmission:
        model: Final = body.get("model")
        binding, now = await self._authorize_responses(presented, model, path, call_id)
        estimate = Decimal(0)  # rebind-ok: a deployable model may have an estimated charge
        if isinstance(model, str):
            with suppress(PublicError):
                plan: Final = resolve_deployments(binding.organization_id, binding.team_id, model, ordered=True)
                scoped_estimate: Final = missing_input_estimate(body, path, plan)
                estimate = scoped_estimate or Decimal(0)  # rebind-ok: use available scoped pricing
        await self._check_responses_budget(binding, model, now, call_id, estimate)
        return ResponsesAdmission(binding, now)

    async def _check_responses_budget(
        self,
        binding: Binding,
        model: object,
        now: datetime,
        call_id: str,
        estimate: Decimal,
        *,
        redis_ok: bool | None = None,
    ) -> None:
        needs_coordination: Final = estimate > 0 and any(
            limit.maximum is not None and limit.maximum > 0 for limit in binding.limits
        )
        can_estimate: Final = not needs_coordination or (
            await self._check_responses_coordination(binding, now) if redis_ok is None else redis_ok
        )
        # Confirmed exhaustion precedes a missing spend counter; only the estimate needs Redis.
        budget_error: Final = self._current_responses_budget_error(
            binding, now, estimate if can_estimate else Decimal(0)
        )
        if budget_error is not None:
            await self.record_responses_auth_failure(
                call_id, now, model, budget_error, presented=binding.token, binding=binding
            )
            raise budget_error
        if not can_estimate:
            await self._reject_unavailable_responses_budget(binding, model, now, call_id)

    async def _reject_unavailable_responses_budget(
        self, binding: Binding, model: object, started: datetime, call_id: str
    ) -> Never:
        unavailable: Final = budget_reservation_unavailable_error()
        await self.record_responses_auth_failure(
            call_id, started, model, unavailable, presented=binding.token, binding=binding
        )
        raise _as_proxy_exception(unavailable) from None

    def _current_responses_budget_error(
        self, binding: Binding, now: datetime, estimate: Decimal
    ) -> NativeBudgetExceededError | None:
        confirmed: Final = self.confirmed_spend(binding.settled, month_start(now))
        limits: Final = {limit.scope: limit for limit in binding.limits}
        user: Final = limits[("user", binding.user_id)]
        organization: Final = limits[("organization", binding.organization_id)]
        tags: Final = tuple(limits[("tag", tag)] for tag in binding.metadata.tags)
        spending: Final = {scope: limit.spend + confirmed.get(scope, Decimal(0)) for scope, limit in limits.items()}
        for limit in (user, organization, *tags):
            if limit.maximum is None:
                continue
            spend = spending[limit.scope]
            if spend < limit.maximum or (limit.kind == "tag" and spend == limit.maximum):
                continue
            cost, maximum = float(spend), float(limit.maximum)
            return NativeBudgetExceededError(
                current_cost=cost,
                max_budget=maximum,
                message=settled_budget_message(limit, cost, maximum),
                entity_type=limit.kind,
                entity_id=limit.identity,
            )
        if estimate <= 0:
            return None
        for limit in (user, *tags, organization):
            if limit.maximum is None or limit.maximum <= 0:
                continue
            spend = spending[limit.scope] + self.reserved.get(limit.scope, Decimal(0))
            if spend + estimate <= limit.maximum:
                continue
            has_headroom = spend < limit.maximum
            cost, maximum = float(spend if has_headroom else spend + estimate), float(limit.maximum)
            return NativeBudgetExceededError(
                current_cost=cost,
                max_budget=maximum,
                message=counter_budget_message(limit, cost, maximum, float(estimate) if has_headroom else None),
                entity_type=limit.kind,
                entity_id=limit.identity,
            )
        return None

    def _responses_coordination_cache(self) -> RedisCache | None:
        from litellm.proxy import proxy_server

        cache: Final = self.coordination
        return cache if cache is proxy_server.spend_counter_cache.redis_cache else None

    async def _check_responses_coordination(self, binding: Binding, now: datetime) -> bool:
        from litellm.proxy import proxy_server

        cache: Final = self._responses_coordination_cache()
        scope_priority: Final = {"tag": 0, "user": 1, "organization": 2}
        target: Final = min(
            (limit for limit in binding.limits if limit.maximum is not None and limit.maximum > 0),
            key=lambda limit: (scope_priority[limit.kind], limit.identity),
            default=None,
        )
        if cache is None or target is None:
            return await self.check_coordination()

        prefix: Final = "org" if target.kind == "organization" else target.kind
        key: Final = f"spend:{prefix}:{target.identity}"
        try:
            await cache.read_key_for_admission(key)
        except NoPermissionError:
            # The scoped ACL compatibility path is handled during reservation.
            return await self.check_coordination()
        except RedisCircuitBreakerOpenError:
            return False
        except (RedisError, OSError):
            if self._current_responses_budget_error(binding, now, Decimal(0)) is not None:
                return False
        else:
            return True

        # Rewarm the native spend cache after a connection failure. Admission
        # and settlement continue to use the PostgreSQL budget window.
        try:
            with request_redis_batch_scope():
                await proxy_server.get_current_spend(
                    counter_key=key,
                    fallback_spend=0.0,
                )
                with spend_counter_batch_scope(cache, counter_keys=frozenset({key})):
                    await proxy_server.ensure_spend_counter_initialized(counter_key=key, source_cache_key=[])
            await cache.read_key_for_admission(key)
        except NoPermissionError:
            return await self.check_coordination()
        except (RedisError, OSError, RedisCircuitBreakerOpenError) as exc:
            _LOG.warning("checkpoint=budget_coordination category=%s", type(exc).__name__)
            return False
        return True

    async def check_coordination(self) -> bool:
        try:
            if self.coordination is not None:
                try:
                    return await self.coordination.ping_for_admission()
                except RedisTimeoutError:
                    # The Redis client drops the timed-out connection. Check its replacement once.
                    with anyio.fail_after(_COORDINATION_TIMEOUT):
                        return await self.coordination.ping_for_admission()
            with anyio.fail_after(_COORDINATION_TIMEOUT):
                reply: Final[object] = await self.redis.ping()  # pyright: ignore[reportAny, reportGeneralTypeIssues, reportUnknownMemberType]  # Redis unions sync and async
                return reply is True
        except (RedisError, RedisCircuitBreakerOpenError, TimeoutError) as exc:
            _LOG.warning("checkpoint=coordination category=%s", type(exc).__name__)
            return False

    def estimate_reservation(
        self,
        binding: Binding,
        model: str,
        call_id: str,
        request: str,
        completion: int | None,
        now: datetime,
        previous_response_id: str | None,
        path: str,
        *,
        ordered: bool,
        missing_input_body: Mapping[str, object] | None,
        diagnostic_tags: tuple[str, ...] = (),
    ) -> Reservation:
        routing_id: Final = self.response_ids.authorize(previous_response_id, binding.user_id, binding.team_id)
        origin: Final = ResponsesAPIRequestUtils.decode_responses_api_response_id(routing_id) if routing_id else None
        deployments: Final = resolve_deployments(
            binding.organization_id, binding.team_id, model, origin, ordered=ordered
        )
        missing: Final = missing_input_estimate(missing_input_body, path, deployments) if missing_input_body else None
        estimate: Final = deployments.primary.estimate(request, completion, now) if missing is None else missing
        return Reservation(binding, deployments, now, estimate, call_id, routing_id, diagnostic_tags)

    def hold(self, entry: Reservation) -> Reservation:
        self.active[entry.call_id] = entry
        for limit in entry.binding.limits:
            self.reserved[limit.scope] += entry.estimate
        return entry

    def _budget_shortfalls(
        self, binding: Binding, increase: Decimal, confirmed: Mapping[tuple[str, str], Decimal]
    ) -> Iterator[BudgetShortfall]:
        if not increase:
            return
        for limit in binding.limits:
            if limit.maximum is None:
                continue
            spend = limit.spend + confirmed.get(limit.scope, Decimal(0))
            reserved = self.reserved.get(limit.scope, Decimal(0))
            if spend + reserved + increase > limit.maximum:
                yield BudgetShortfall(limit, limit.maximum, spend, reserved)

    @staticmethod
    def _responses_budget_denial(
        binding: Binding, shortfalls: tuple[BudgetShortfall, ...], increase: Decimal
    ) -> BudgetExceededError:
        by_scope: Final = {shortfall.limit.scope: shortfall for shortfall in shortfalls}
        tags: Final = tuple(by_scope[("tag", name)] for name in binding.metadata.tags if ("tag", name) in by_scope)
        user: Final = by_scope.get(("user", binding.user_id))
        spent: Final = next((tag for tag in tags if tag.spend > tag.maximum), None)
        if spent is not None:
            return BudgetExceededError(settled_budget_message(spent.limit, float(spent.spend), float(spent.maximum)))
        if user is not None and user.spend >= user.maximum:
            return BudgetExceededError(settled_budget_message(user.limit, float(user.spend), float(user.maximum)))
        estimated: Final = user or next((tag for tag in tags if tag.maximum > 0), None)
        if estimated is None:
            return BudgetExceededError()
        consumed: Final = estimated.spend + estimated.reserved
        proposed: Final = float(consumed) + float(increase)
        maximum: Final = float(estimated.maximum)
        message: Final = (
            counter_budget_message(estimated.limit, proposed, maximum)
            if consumed >= estimated.maximum
            else counter_budget_message(estimated.limit, proposed - float(increase), maximum, float(increase))
        )
        return BudgetExceededError(message)

    async def extend(
        self, entry: Reservation, request: str, completion: int | None, path: str, *, model: str | None = None
    ) -> Reservation:
        selected: Final = model or entry.deployment.model_name
        retarget: Final = selected != entry.deployment.model_name
        quote: Final = None if retarget else entry.deployment.estimate(request, completion, entry.started)
        if quote is not None and quote <= entry.estimate:
            return entry
        try:
            with anyio.fail_after(3):
                while True:
                    window = month_start(self.clock())
                    # A request keeps its original budget scopes when the Key is rebound.
                    # Read their current limits and the current Key authorization together.
                    key = (entry.binding.token, window.isoformat(), entry.binding.metadata.tags)
                    snapshot = await self.reads.submit(key)
                    await checkpoint_if_cancelled()
                    now = self.clock()
                    if self.revision != snapshot.revision or month_start(now) != window:
                        continue
                    binding = self.check_binding(
                        snapshot.bindings.get(key), None if retarget else entry.deployment.model_name, path, now
                    )
                    if (
                        self.readiness_checkpoint() is not None
                        or self.active.get(entry.call_id) is not entry
                        or window != month_start(entry.started)
                        or binding.budget_scopes != entry.binding.budget_scopes
                    ):
                        raise PublicError(503, _UNAVAILABLE)
                    plan = self._retarget(entry, binding, selected) if retarget else entry.deployment_plan
                    cost = plan.primary.estimate(request, completion, entry.started) if quote is None else quote
                    increase = max(Decimal(0), cost - entry.estimate)
                    if increase:
                        confirmed = self.confirmed_spend(binding.settled, window)
                        if next(self._budget_shortfalls(binding, increase, confirmed), None) is not None:
                            raise BudgetExceededError
                    updated = replace(entry, deployment_plan=plan, estimate=entry.estimate + increase)
                    self.active[entry.call_id] = updated
                    for limit in binding.limits:
                        self.reserved[limit.scope] += increase
                    return updated
        except (PrismaError, ValidationError, TimeoutError) as exc:
            _LOG.warning("checkpoint=budget_extension call=%s category=%s", entry.call_id, type(exc).__name__)
            raise PublicError(503, _UNAVAILABLE) from exc

    def _retarget(self, entry: Reservation, current_binding: Binding, model: str) -> DeploymentPlan:
        original: Final = entry.binding
        origin: Final = (
            ResponsesAPIRequestUtils.decode_responses_api_response_id(entry.previous_response_id)
            if entry.previous_response_id
            else None
        )
        try:
            plan: Final = resolve_deployments(original.organization_id, original.team_id, model, origin, ordered=True)
        except DeploymentNotFound:
            raise ProxyModelNotFoundError(ROUTE_ENDPOINT_MAPPING["aresponses"], model) from None
        require_model_access(original, model)
        if current_binding != original:
            require_model_access(current_binding, model)
        return plan

    def confirmed_spend(
        self, settled: tuple[str, ...], window: datetime
    ) -> defaultdict[tuple[str, str], Decimal]:  # mutable-ok: short-lived private accumulator
        # A writer can commit while its reply is in flight. The binding's
        # snapshot records which pending IDs its balances already include.
        confirmed: Final = defaultdict[tuple[str, str], Decimal](Decimal)
        settled_ids: Final = frozenset(settled)
        for fee in self.undelivered.values():
            if not fee.count_only and fee.call_id not in settled_ids and month_start(fee.ended) == window:
                if fee.organization_id is not None:
                    confirmed[("organization", fee.organization_id)] += fee.amount
                if fee.user_id is not None:
                    confirmed[("user", fee.user_id)] += fee.amount
                for tag in fee.tags:
                    confirmed[("tag", tag)] += fee.amount
        return confirmed

    def release(self, call_id: str) -> bool:
        entry: Final = self.active.pop(call_id, None)
        if entry is None:
            return False
        for limit in entry.binding.limits:
            remainder = self.reserved[limit.scope] - entry.estimate
            if remainder:
                self.reserved[limit.scope] = remainder
            else:
                del self.reserved[limit.scope]
        return True

    def note_fee(self, fee: Fee) -> None:
        self.undelivered[fee.call_id] = fee

    def clear_fee(self, call_id: str) -> None:
        self.undelivered.pop(call_id, None)
        self.retryable.discard(call_id)
        self.volatile.discard(call_id)

    async def commit(self, fees: tuple[Fee, ...]) -> None:
        unique: Final = dict[str, Fee]()
        for fee in fees:
            unique.setdefault(fee.call_id, fee)
        values: Final = json.dumps(
            tuple(
                {**fee.model_dump(mode="json"), "window_start": month_start(fee.ended).isoformat()}
                for fee in unique.values()
            )
        )
        # Invalidate reads across a write's start or confirmed completion.
        self.revision += 1

        with anyio.fail_after(2):
            await self.db.rows(_SETTLE, (values,))
        for call_id in unique:
            self.clear_fee(call_id)
        self.revision += 1

    async def commit_requests(self, requests: tuple[tuple[Fee, ...], ...]) -> None:
        await self.commit(tuple(chain.from_iterable(requests)))

    async def clean_journal(self) -> None:
        identities: Final = tuple(self.journal_cleanup)
        for offset in range(0, len(identities), _BATCH_SIZE):
            batch = identities[offset : offset + _BATCH_SIZE]
            try:
                await self.remove_pending(batch)
            except (RedisError, TimeoutError) as exc:
                _LOG.warning(
                    "checkpoint=journal_cleanup call=%s count=%d category=%s", batch[0], len(batch), type(exc).__name__
                )
                raise
            self.journal_cleanup.difference_update(batch)

    async def recover(self) -> None:
        if not self.ready:
            with anyio.fail_after(2):
                pending: Final = _PENDING_VALUES.validate_python(
                    await self.redis.hgetall(_PENDING)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis unions sync and async; boundary validated
                )
            for value in pending.values():
                fee = _PENDING_FEE.validate_json(value)
                self.note_fee(fee)
                self.retryable.add(fee.call_id)
            self.revision += 1
            self.ready = True

        requests: Final = defaultdict[str, list[Fee]](list)
        for call_id in self.retryable:
            fee = self.undelivered[call_id]
            root = call_id.rsplit("-attempt-", 1)[0] if fee.billed_retry_attempt else call_id
            requests[root].append(fee)
        groups: Final = tuple(tuple(fees) for fees in requests.values())
        try:
            for offset in range(0, len(groups), _BATCH_SIZE):
                batch = groups[offset : offset + _BATCH_SIZE]
                await self.commit_requests(batch)
                self.journal_cleanup.update(fee.call_id for fee in chain.from_iterable(batch))
        finally:
            await self.clean_journal()

    async def recovery_worker(self, *, task_status: TaskStatus[None]) -> None:
        try:
            await self.recover()
        except (*_SETTLEMENT_DB_ERRORS, RedisError, ValidationError) as exc:
            _LOG.warning("checkpoint=journal_startup category=%s", type(exc).__name__)
            self.wake.set()
        task_status.started()
        while True:
            await self.wake.wait()
            self.wake.clear()
            try:
                await self.recover()
            except (*_SETTLEMENT_DB_ERRORS, RedisError, ValidationError) as exc:
                _LOG.warning("checkpoint=journal_replay category=%s", type(exc).__name__)
                await anyio.sleep(0.5)
                self.wake.set()

    async def finish(
        self,
        entry: Reservation,
        measured: ResponseUsage | None,
        *,
        error_code: str | None = None,
        error_class: str | None = None,
        error_message: str | None = None,
        deployment: Deployment | None = None,
        provider_completed: bool = False,
        request_id: str | None = None,
        response_cache: ResponseCacheRecord | None = None,
        pricing_deployment: Deployment | None = None,
        failed_attempts: tuple[FailedAttemptCharge, ...] = (),
        prior_stream_attempts: tuple[FailedAttemptCharge, ...] = (),
        failure_diagnostic_tags: tuple[str, ...] = (),
        on_accept: Callable[[], None] | None = None,
    ) -> Decimal | None:
        def accept() -> bool:
            if not self.release(entry.call_id):
                return False
            if on_accept is not None:
                on_accept()
            return True

        if on_accept is None and not accept():
            return None
        if (
            measured is None
            and not prior_stream_attempts
            and error_code is None
            and (response_cache is None or not response_cache.hit)
        ):
            if on_accept is not None:
                accept()
            return None
        fee: Final = self._fee(
            entry,
            measured,
            error_code=error_code,
            error_class=error_class,
            error_message=error_message,
            deployment=deployment,
            request_id=request_id,
            response_cache=response_cache,
            pricing_deployment=pricing_deployment,
            prior_stream_attempts=prior_stream_attempts,
            failure_diagnostic_tags=failure_diagnostic_tags,
        )
        retry_fees: Final = tuple(
            self._fee(
                entry,
                attempt.usage,
                error_code=error_code,
                error_class=error_class,
                deployment=attempt.deployment,
                response_cache=response_cache,
                failure_diagnostic_tags=failure_diagnostic_tags,
            ).model_copy(update={"call_id": f"{entry.call_id}-attempt-{index}", "billed_retry_attempt": True})
            for index, attempt in enumerate(failed_attempts)
        )
        recorded: Final = await self._write_fee(
            fee,
            phase="provider_completed" if provider_completed else "request",
            retry_fees=retry_fees,
            provisional_accept=accept if on_accept is not None else None,
        )
        return fee.amount if recorded else None

    async def finish_budget_denial(self, entry: Reservation) -> None:
        if self.release(entry.call_id):
            await self._record_budget_denial(entry, phase="request")

    async def _record_budget_denial(self, entry: Reservation, *, phase: Literal["pre_routing", "request"]) -> None:
        fee: Final = self._fee(entry, None, error_code="422")
        await self._write_fee(
            fee.model_copy(update={"tags": (), "error_class": BudgetExceededError.__name__}), phase=phase
        )

    def _fee(
        self,
        entry: Reservation,
        measured: ResponseUsage | None,
        *,
        error_code: str | None,
        error_class: str | None = None,
        error_message: str | None = None,
        deployment: Deployment | None = None,
        request_id: str | None = None,
        response_cache: ResponseCacheRecord | None = None,
        pricing_deployment: Deployment | None = None,
        prior_stream_attempts: tuple[FailedAttemptCharge, ...] = (),
        failure_diagnostic_tags: tuple[str, ...] = (),
    ) -> Fee:
        usage: Final = (
            combined_attempt_usage(prior_stream_attempts, measured)
            if prior_stream_attempts
            else measured.usage
            if measured is not None
            else None
        )
        details: Final = usage.prompt_tokens_details if usage is not None else None
        binding: Final = entry.binding
        ended: Final = self.clock()
        actual: Final = deployment if deployment is not None else entry.deployment
        cache_hit: Final = response_cache is not None and response_cache.hit
        current_amount: Final = (
            (pricing_deployment or actual).settlement_cost(measured, entry.started)
            if not cache_hit and measured is not None and measured.billable
            else Decimal(0)
        )
        # Keep the provider-specific fields intact until each physical attempt has been priced.
        amount: Final = current_amount + sum(
            (charge.deployment.settlement_cost(charge.usage, entry.started) for charge in prior_stream_attempts),
            Decimal(0),
        )
        amount_is_finite: Final = amount.is_finite()
        if not amount_is_finite:
            _LOG.warning("checkpoint=fee_calculation call=%s category=nonfinite_amount", entry.call_id)
        return Fee(
            call_id=entry.call_id,
            request_id=request_id if not self.disable_spend_logs else None,
            token=binding.token,
            key_alias=binding.key_alias,
            organization_id=binding.organization_id,
            user_id=binding.user_id,
            team_id=binding.team_id,
            tags=binding.metadata.tags,
            started=entry.started,
            ended=ended,
            amount=amount if amount_is_finite else Decimal(0),
            prompt=usage.prompt_tokens if usage is not None else 0,
            completion=usage.completion_tokens if usage is not None else 0,
            model=actual.model_name,
            configured_model=actual.configured_model,
            model_id=actual.model_id,
            provider=actual.provider,
            duration_ms=max(0, int((ended - entry.started).total_seconds() * 1000)),
            status="failure" if error_code is not None else "success",
            cached=details.cached_tokens or 0 if details is not None else 0,
            error_code=error_code,
            error_class=error_class,
            error_message=error_message,
            usage_object=_USAGE_OBJECT.validate_json(
                usage.model_dump_json(include=set(_USAGE_FIELDS), exclude_none=True)
            )
            if usage is not None
            else None,
            omit_spend_log=self.disable_spend_logs,
            diagnostic_tags=entry.diagnostic_tags if error_code is None else failure_diagnostic_tags,
            cache_hit=cache_hit,
            cache_key=response_cache.key if response_cache is not None else None,
            end_user="",
            session_id=entry.session_id,
        )

    async def record_responses_parse_failure(
        self, call_id: str, started: datetime, presented: str, error: ProxyException
    ) -> None:
        key: Final = (presented, month_start(started).isoformat(), None)
        try:
            with anyio.fail_after(3):
                snapshot: Final = await self.reads.submit(key)
            binding: Final = self.check_responses_key(snapshot.bindings.get(key), self.clock())
        except SessionAuthenticationError as auth_error:
            await self.record_responses_auth_failure(
                call_id,
                started,
                None,
                auth_error.original_error(presented),
                presented=presented,
                binding=auth_error.binding,
            )
        except (PrismaError, ValidationError, TimeoutError) as exc:
            _LOG.warning("checkpoint=responses_parse_identity call=%s category=%s", call_id, type(exc).__name__)
        else:
            await self.record_responses_auth_failure(
                call_id, started, None, error, presented=presented, binding=binding
            )

    async def record_responses_auth_failure(
        self,
        call_id: str,
        started: datetime,
        model: object,
        error: Exception,
        *,
        presented: str = "",
        binding: Binding | ResponsesAuditIdentity | None = None,
        request_headers: Mapping[str, str] | None = None,
        configured_hook: bool = False,
        usage_object: JsonObject | None = None,
    ) -> None:
        if self.disable_spend_logs and not isinstance(binding, Binding):
            return
        organization_id: Final = binding.organization_id if binding is not None else None
        team_id: Final = binding.team_id if binding is not None else None
        missing_model: Final = isinstance(error, ProxyModelNotFoundError)
        unexpected_hook_error: Final = configured_hook and not isinstance(error, (HTTPException, ProxyException))
        with suppress(PublicError):
            attribution: Final = (
                responses_audit_model(model, organization_id, team_id)
                if isinstance(model, str) and not (missing_model or unexpected_hook_error)
                else None
            )
            unresolved_model: Final = (
                model
                if isinstance(model, str)
                and (isinstance(error, ModelAccessDeniedProxyException) or unexpected_hook_error)
                else UNKNOWN_MODEL_SPEND_LOG_MODEL
                if missing_model or (model is not None and model != "")
                else None
            )
            tags: Final = (
                StandardLoggingPayloadSetup.get_request_tags(
                    {"metadata": {"tags": list(binding.metadata.tags)}},
                    {"headers": redact_credential_headers(request_headers)},
                )
                if request_headers is not None and isinstance(binding, Binding) and not unexpected_hook_error
                else binding.metadata.tags
                if (missing_model or unexpected_hook_error) and isinstance(binding, Binding)
                else ()
            )
            details: Final = StandardLoggingPayloadSetup.get_error_information(error)
            ended: Final = self.clock()
            await self._write_fee(
                Fee(
                    call_id=call_id,
                    token=presented if is_valid_sha256_hash(presented) else "",
                    key_alias=binding.key_alias if binding is not None else None,
                    organization_id=organization_id or "",
                    user_id=binding.user_id if binding is not None else "",
                    team_id=team_id or "",
                    tags=tuple(tags),
                    started=started,
                    ended=ended,
                    amount=Decimal(0),
                    prompt=0,
                    completion=0,
                    model=attribution.model if attribution is not None else "",
                    configured_model=attribution.configured_model if attribution is not None else unresolved_model,
                    model_id=attribution.model_id if attribution is not None else "",
                    provider=attribution.provider if attribution is not None else "",
                    duration_ms=max(0, int((ended - started).total_seconds() * 1000)),
                    status="failure",
                    cached=0,
                    error_code=details.get("error_code"),
                    error_class=details.get("error_class"),
                    error_message=error.spend_log_error_message if missing_model else details.get("error_message"),
                    usage_object=usage_object,
                    omit_spend_log=self.disable_spend_logs,
                ),
                phase="request" if request_headers is not None and not missing_model else "pre_routing",
            )

    async def record_count_auth_failure(self, call_id: str, started: datetime, attribution: AuditModel | None) -> None:
        if self.disable_spend_logs:
            return
        ended: Final = self.clock()
        await self._write_fee(
            Fee(
                call_id=call_id,
                token="",
                organization_id=None,
                user_id=None,
                team_id=None,
                tags=(),
                started=started,
                ended=ended,
                amount=Decimal(0),
                prompt=0,
                completion=0,
                model=attribution.model if attribution is not None else "",
                configured_model=attribution.configured_model if attribution is not None else None,
                model_id=attribution.model_id if attribution is not None else "",
                provider=attribution.provider if attribution is not None else "",
                duration_ms=max(0, int((ended - started).total_seconds() * 1000)),
                status="failure",
                cached=0,
                error_code="401",
                count_only=True,
            ),
            phase="pre_routing",
        )

    async def _write_fee(
        self,
        fee: Fee,
        *,
        phase: Literal["pre_routing", "request", "provider_completed"],
        retry_fees: tuple[Fee, ...] = (),
        provisional_accept: Callable[[], bool] | None = None,
    ) -> bool:
        # Apply the current policy to new fees. Recovery must finish previously accepted fees.
        if self._skip_fee(fee, phase):
            return provisional_accept is None or provisional_accept()
        fees: Final = (fee, *retry_fees)

        def accept() -> bool:
            if provisional_accept is not None and not provisional_accept():
                return False
            for item in fees:
                self.note_fee(item)
            return True

        try:
            if provisional_accept is not None:
                return await self.writes.submit_provisional(fees, accept)
            accept()
            with anyio.CancelScope(shield=True):
                await self.writes.submit(fees)
        except _SETTLEMENT_DB_ERRORS as exc:
            with anyio.CancelScope(shield=True):
                identities: Final = tuple(item.call_id for item in fees)
                durable: Final = await self.save_pending(fees)
                self.retryable.update(identities)
                self.wake.set()
                _LOG.warning(
                    "checkpoint=settlement call=%s category=%s durable=%s", fee.call_id, type(exc).__name__, durable
                )
                if not durable:
                    self.volatile.update(identities)
                    raise PublicError(503, _UNAVAILABLE) from exc
        return True

    def _skip_fee(self, fee: Fee, phase: Literal["pre_routing", "request", "provider_completed"]) -> bool:
        return (
            (self.spend_updates_disabled is not None and self.spend_updates_disabled())
            or (
                fee.status == "failure"
                and phase != "provider_completed"
                and self.error_logs_disabled is not None
                and self.error_logs_disabled()
            )
            or (
                phase == "pre_routing"
                and self.pre_routing_error_logs_disabled is not None
                and self.pre_routing_error_logs_disabled()
            )
        )

    async def remove_pending(self, identities: tuple[str, ...]) -> None:
        with anyio.fail_after(2):
            await self.redis.hdel(_PENDING, *identities)  # pyright: ignore[reportGeneralTypeIssues, reportUnknownMemberType]  # Redis unions sync and async

    async def save_pending(self, fees: tuple[Fee, ...]) -> bool:
        pending: Final = {fee.call_id: fee.model_dump_json(exclude_defaults=True) for fee in fees}
        try:
            with anyio.fail_after(2):
                async with self.redis.pipeline(transaction=False) as pipeline:
                    pipeline.hset(_PENDING, mapping=pending)  # pyright: ignore[reportArgumentType, reportUnknownMemberType]  # Redis stub uses invariant mapping keys
                    pipeline.execute_command("WAITAOF", 1, 0, _AOF_WAIT_MS)  # pyright: ignore[reportUnknownMemberType]  # queued on the same connection as HSET
                    _, (local, _) = _AOF_ACK.validate_python(await pipeline.execute())  # pyright: ignore[reportUnknownMemberType]  # Redis stub lacks its response type
                    return local == 1
        except (RedisError, ValidationError, TimeoutError) as exc:
            _LOG.error("checkpoint=fee_recovery call=%s category=%s", fees[0].call_id, type(exc).__name__)
            return False

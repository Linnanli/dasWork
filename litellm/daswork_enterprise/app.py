import logging
from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping, Sequence
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import partial
from hmac import compare_digest
from os import environ
from typing import Annotated, Final, TypeAlias
from uuid import uuid4

import anyio
import httpx
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from prisma.errors import PrismaError, UniqueViolationError
from pydantic import BaseModel, ConfigDict, SecretStr, TypeAdapter, ValidationError
from redis.asyncio import Redis, RedisCluster
from starlette.responses import JSONResponse, Response
from starlette.routing import BaseRoute, Match
from starlette.types import ASGIApp, Receive, Scope, Send

from litellm.constants import INVALID_VIRTUAL_KEY_ERROR_MESSAGE, LITELLM_PROXY_ADMIN_NAME
from litellm.exceptions import BudgetExceededError as NativeBudgetExceededError
from litellm.litellm_core_utils.core_helpers import decoded_json_object
from litellm.litellm_core_utils.litellm_logging import is_valid_sha256_hash
from litellm.proxy._types import (
    GenerateKeyRequest,
    LitellmUserRoles,
    ProxyErrorTypes,
    ProxyException,
    UpdateKeyRequest,
    UserAPIKeyAuth,
)
from litellm.proxy.auth.auth_checks import (
    TeamNotFoundError,
    delete_cache_key_objects,
    delete_cache_team_object,
    invalidate_team_member_spend_state,
    jwt_key_mapping_cache_key,
)
from litellm.proxy.auth.auth_exception_handler import (
    _as_proxy_exception,  # pyright: ignore[reportPrivateUsage]  # share native auth exception serialization
)
from litellm.proxy.auth.resolvers.exceptions import KeyNotFoundError
from litellm.proxy.auth.route_checks import RouteChecks
from litellm.proxy.auth.user_api_key_auth import get_bearer_token
from litellm.proxy.common_request_processing import proxy_exception_from_http_exception
from litellm.proxy.common_utils import http_parsing_utils
from litellm.proxy.common_utils.auth_cache_invalidation_pubsub import evict_and_broadcast
from litellm.proxy.common_utils.openai_error_payload import LITELLM_CALL_ID_HEADER, error_status_code
from litellm.proxy.common_utils.user_api_key_cache import get_management_object_ttl
from litellm.proxy.credential_endpoints import endpoints as credential_endpoints
from litellm.proxy.deps.database import DatabaseDep, DatabaseStateMissingError, get_database
from litellm.proxy.hooks.parallel_request_limiter_v3 import PROXY_MaxParallelRequestsHandler_v3
from litellm.proxy.hooks.proxy_track_cost_callback import (
    _general_setting_enabled,  # pyright: ignore[reportPrivateUsage]  # use the native failure logger's settings predicate
)
from litellm.proxy.management_endpoints.key_management_endpoints import apply_key_generate, apply_key_update
from litellm.proxy.management_endpoints.organization_endpoints import (
    OrganizationAction,
    build_organization_actions_router,
)
from litellm.proxy.response_api_endpoints.endpoints import (
    responses_create_auth,
    responses_create_router,
    responses_input_count_auth,
    responses_input_count_router,
)
from litellm.proxy.route_llm_request import ProxyModelNotFoundError
from litellm.proxy.shutdown.graceful_shutdown_manager import GracefulShutdownManager
from litellm.proxy.utils import ProxyLogging, ProxyUpdateSpend
from litellm.repositories.verification_token_repository import VerificationTokenRepository

from . import inference, input_tokens
from .contracts import (
    KEY_RATE_LIMIT_FIELDS,
    TEAM_RATE_LIMIT_FIELDS,
    BudgetExceededError,
    BudgetLookup,
    BudgetNew,
    JsonObject,
    KeyAliasConflict,
    KeyLimitUpdate,
    KeyNew,
    KeyUpdate,
    KeyUpdateNotFound,
    MemberAdd,
    MemberDeleteNotFound,
    MemberIdentity,
    MemberUpdate,
    OrganizationNew,
    OrganizationUpdate,
    PublicError,
    TagLookup,
    TagNew,
    TagUpdate,
    TeamNew,
    TeamUpdate,
    UserNew,
    UserUpdate,
)
from .ledger import Ledger, SessionAuthenticationError, blocked_key_error, expired_key_error
from .model_management import create_model_write_app
from .reporting import (
    ORGANIZATION_ACTIVITY_ROUTE,
    TAG_ACTIVITY_ROUTE,
    ReportingReader,
    build_reporting_router,
    reporting_reader,
)
from .response_ids import ResponseIDPermissionError, ResponseIDSecurity
from .security import Admission, AdmissionError, admission_client, bearer, fingerprint, has_auth_header
from .settings import Settings
from .storage import Database, install_prisma_error_parser
from .subjects import Subjects

_LOG: Final = logging.getLogger(__name__)
_KEY_INFO_ROUTE: Final = "/key/info"
_KEY_LIST_ROUTE: Final = "/key/list"
_KEY_BLOCK_ROUTE: Final = "/key/block"
_KEY_UNBLOCK_ROUTE: Final = "/key/unblock"
_SPEND_LOGS_ROUTE: Final = "/spend/logs/v2"
_READINESS_DETAILS_ROUTE: Final = "/health/readiness/details"
_TOKEN_EXPIRY: Final = TypeAdapter[datetime | None](datetime | None)
_KEY_UPDATE_RESPONSE: Final = TypeAdapter(JsonObject)


class _ValidationErrorLocation(BaseModel):
    model_config = ConfigDict(frozen=True)
    loc: tuple[str | int, ...]


_VALIDATION_ERRORS: Final = TypeAdapter(tuple[_ValidationErrorLocation, ...])
_RATE_LIMIT_VALIDATION: Final = {
    "/key/generate": (2, KEY_RATE_LIMIT_FIELDS),
    "/key/update": (3, KEY_RATE_LIMIT_FIELDS),
    "/team/update": (2, TEAM_RATE_LIMIT_FIELDS),
}


def utc_now() -> datetime:
    return datetime.now(UTC)


def gateway_lifespan(
    config: Settings,
    clock: Callable[[], datetime],
    hook_transport: httpx.AsyncBaseTransport | None,
) -> Callable[[FastAPI], AbstractAsyncContextManager[Mapping[str, object]]]:
    from litellm.proxy import proxy_server

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[Mapping[str, object], None]:
        install_prisma_error_parser()
        async with (
            proxy_server.proxy_startup_event(app, register_spend_callbacks=False) as native,
            admission_client(config, hook_transport) as hook,
        ):
            writer: Final = native["database"]
            if writer is None:
                raise RuntimeError("LiteLLM PostgreSQL writer is required")
            coordination: Final = proxy_server.redis_usage_cache
            if coordination is None:
                raise RuntimeError("LiteLLM coordination Redis is required")
            redis: Final[Redis[str | bytes] | RedisCluster[str | bytes]] = coordination.init_async_client()  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]  # native cache omits Redis's response type
            if not isinstance(redis, Redis):
                raise TypeError("Daswork requires standalone coordination Redis")
            db: Final = Database(writer.prisma.writer_db)
            general: Final = config.config.general_settings
            salt: Final = environ.get("LITELLM_SALT_KEY")
            response_ids: Final = ResponseIDSecurity(
                SecretStr(salt) if salt else config.master_key,
                disabled=general.disable_responses_id_security,
                allow_unmanaged=general.allow_unmanaged_response_ids,
            )
            logging: Final = proxy_server.proxy_logging_obj
            ledger: Final = Ledger(
                db,
                redis,
                clock,
                coordination=coordination,
                prisma_client=writer.prisma,
                response_ids=response_ids,
                disable_spend_logs=general.disable_spend_logs is not False,
                responses_audit_ttl=get_management_object_ttl(logging.user_api_key_cache),
                spend_updates_disabled=ProxyUpdateSpend.disable_spend_updates,
                error_logs_disabled=lambda: _general_setting_enabled("disable_error_logs"),
                pre_routing_error_logs_disabled=lambda: _general_setting_enabled("disable_pre_routing_error_logs"),
            )
            limiter: Final = proxy_server.proxy_logging_obj.get_proxy_hook("parallel_request_limiter")
            rate_limiter: Final = (
                limiter
                if isinstance(limiter, PROXY_MaxParallelRequestsHandler_v3)
                and limiter.internal_usage_cache.dual_cache.redis_cache is coordination
                else None
            )
            async with coordination.recover_cancelled_probes(), anyio.create_task_group() as tasks:
                await tasks.start(ledger.recovery_worker)
                logging.on_key_cache_invalidation = ledger.invalidate_responses_audit_identities
                try:
                    yield {
                        **native,
                        "subjects": Subjects(db, clock),
                        "ledger": ledger,
                        "admission": Admission(hook, config.admission_endpoint),
                        "rate_limiter": rate_limiter,
                        "proxy_logging": logging,
                    }
                finally:
                    logging.on_key_cache_invalidation = None
                    tasks.cancel_scope.cancel()

    return lifespan


async def public_error(_: Request, error: Exception) -> JSONResponse:
    if not isinstance(error, PublicError):
        raise error
    if isinstance(error, MemberDeleteNotFound):
        return JSONResponse({"detail": {"error": str(error)}}, status_code=error.status)
    if error.category == "token_not_found_in_db":
        return input_tokens.public_error(error)
    details: Final = {"message": str(error), "type": error.category}
    headers: Final = (
        error.headers()
        if isinstance(error, (inference.ProviderError, inference.SessionRateLimitError, inference.RequestHookError))
        else {LITELLM_CALL_ID_HEADER: error.call_id}
        if isinstance(error, AdmissionError) and error.call_id is not None
        else None
    )
    body: Final = (
        {**details, "code": str(error.status), "param": "key_alias" if isinstance(error, KeyAliasConflict) else None}
        if isinstance(
            error,
            (
                inference.ProviderError,
                inference.SessionRateLimitError,
                inference.RequestHookError,
                BudgetExceededError,
                ResponseIDPermissionError,
                KeyUpdateNotFound,
                KeyAliasConflict,
            ),
        )
        else details
    )
    return JSONResponse({"error": body}, status_code=error.status, headers=headers)


def _matches_master_key(key: str, master_key: SecretStr) -> bool:
    return compare_digest(key.encode(), master_key.get_secret_value().encode())


def create_app(
    settings: Settings | None = None,
    *,
    clock: Callable[[], datetime] = utc_now,
    hook_transport: httpx.AsyncBaseTransport | None = None,
) -> FastAPI:
    config: Final = settings or Settings.load()
    if environ.get("LITELLM_LICENSE"):
        raise ValueError("Daswork gateway must start without a LiteLLM license")
    environ.pop("LITELLM_LICENSE", None)
    from litellm.proxy import proxy_server
    from litellm.proxy.health_endpoints._health_endpoints import health_liveliness, health_readiness

    app: Final = FastAPI(
        lifespan=gateway_lifespan(config, clock, hook_transport), docs_url=None, redoc_url=None, openapi_url=None
    )

    async def master(request: Request) -> None:
        if not _matches_master_key(bearer(tuple(request.headers.items())), config.master_key):
            raise PublicError(403, "master_key_required")

    app.include_router(management(master))
    app.include_router(organization_management(), dependencies=[Depends(master)])
    app.include_router(build_reporting_router(require_master_key=master, get_reader=report_reader))

    app.add_exception_handler(PublicError, public_error)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, error: RequestValidationError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        depth, fields = _RATE_LIMIT_VALIDATION.get(request.url.path, (0, ()))
        invalid_limit: Final = bool(fields) and any(
            len(loc) == depth and loc[0] == "body" and loc[-1] in fields
            for loc in (entry.loc for entry in _VALIDATION_ERRORS.validate_python(error.errors()))
        )
        return JSONResponse(
            {"error": {"message": "invalid_request", "type": "invalid_request"}},
            status_code=422 if invalid_limit else 400,
        )

    @app.exception_handler(PrismaError)
    async def database_error(_: Request, error: Exception) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        if isinstance(error, UniqueViolationError):
            return JSONResponse({"error": {"message": "subject_conflict", "type": "subject_conflict"}}, status_code=409)
        _LOG.warning("checkpoint=database category=%s", type(error).__name__)
        return JSONResponse(
            {"error": {"message": "database_unavailable", "type": "database_unavailable"}}, status_code=503
        )

    async def gateway_readiness(response: Response, ledger: LedgerDep) -> Mapping[str, object] | JSONResponse:
        checkpoint: Final = ledger.readiness_checkpoint()
        if checkpoint is not None and not GracefulShutdownManager.is_shutting_down():
            return JSONResponse({"status": "unhealthy", "checkpoint": checkpoint}, status_code=503)
        return await health_readiness(response)

    app.add_api_route("/health/liveliness", health_liveliness, methods=["GET"])
    app.add_api_route("/health/readiness", gateway_readiness, methods=["GET"], response_model=None)

    async def responses_input_tokens(request: Request, ledger: LedgerDep, admission: AdmissionDep) -> JSONResponse:
        return await input_tokens.count_response(request, config.master_key, ledger, admission)

    app.include_router(responses_create_router)
    app.dependency_overrides[responses_create_auth] = session_responses
    app.include_router(responses_input_count_router)
    app.dependency_overrides[responses_input_count_auth] = responses_input_tokens

    app.add_middleware(DailyActivityAuth)

    app.mount("/", NativeManagement(proxy_server.app, config.master_key, clock))
    return app


async def report_reader(database: DatabaseDep) -> ReportingReader:
    if database is None:
        raise PublicError(503, "database_unavailable")
    return reporting_reader(database.prisma)


def subjects_dep(request: Request) -> Subjects:
    value: Final[object] = request.state.subjects  # pyright: ignore[reportAny]  # Starlette State is dynamic
    if isinstance(value, Subjects):
        return value
    raise PublicError(503, "subjects_unavailable")


def ledger_dep(request: Request) -> Ledger:
    value: Final[object] = request.state.ledger  # pyright: ignore[reportAny]  # Starlette State is dynamic
    if isinstance(value, Ledger):
        return value
    raise PublicError(503, "ledger_unavailable")


def admission_dep(request: Request) -> Admission:
    value: Final[object] = request.state.admission  # pyright: ignore[reportAny]  # Starlette State is dynamic
    if isinstance(value, Admission):
        return value
    raise PublicError(503, "admission_unavailable")


def rate_limiter_dep(request: Request) -> PROXY_MaxParallelRequestsHandler_v3 | None:
    value: Final[object] = getattr(request.state, "rate_limiter", None)
    return value if isinstance(value, PROXY_MaxParallelRequestsHandler_v3) else None


def proxy_logging_dep(request: Request) -> ProxyLogging | None:
    value: Final[object] = getattr(request.state, "proxy_logging", None)
    return value if isinstance(value, ProxyLogging) else None


SubjectsDep: TypeAlias = Annotated[Subjects, Depends(subjects_dep)]
LedgerDep: TypeAlias = Annotated[Ledger, Depends(ledger_dep)]
AdmissionDep: TypeAlias = Annotated[Admission, Depends(admission_dep)]
RateLimiterDep: TypeAlias = Annotated[PROXY_MaxParallelRequestsHandler_v3 | None, Depends(rate_limiter_dep)]
ProxyLoggingDep: TypeAlias = Annotated[ProxyLogging | None, Depends(proxy_logging_dep)]


class DailyActivityAuth:
    def __init__(self, app: ASGIApp) -> None:
        self.app: Final = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] == "http"
            and scope["method"] == "GET"
            and scope["path"] in (ORGANIZATION_ACTIVITY_ROUTE, TAG_ACTIVITY_ROUTE)
        ):
            request: Final = Request(scope, receive)
            if not has_auth_header(tuple(request.headers.items())):
                from litellm.proxy import proxy_server

                response: Final = await proxy_server.openai_exception_handler(request, _missing_api_key_error())
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


def _missing_api_key_error() -> ProxyException:
    return ProxyException("Authentication Error, No api key passed in.", ProxyErrorTypes.auth_error, None, 401)


async def _native_management_denial(
    request: Request, master_key: SecretStr, clock: Callable[[], datetime]
) -> Response | None:
    path: Final = request.url.path
    if path in (_KEY_BLOCK_ROUTE, _KEY_UNBLOCK_ROUTE):
        # These native endpoints check the actor against the target Key's team and organization.
        return None
    headers: Final = tuple(request.headers.items())
    native_key_errors: Final = path in (_SPEND_LOGS_ROUTE, _READINESS_DETAILS_ROUTE, _KEY_LIST_ROUTE)
    if native_key_errors and not has_auth_header(headers):
        from litellm.proxy import proxy_server

        return await proxy_server.openai_exception_handler(request, _missing_api_key_error())
    try:
        key: Final = bearer(headers)
    except PublicError as error:
        if path == _SPEND_LOGS_ROUTE:
            if _spend_logs_master_with_legacy_header(headers, master_key):
                return None
            compatibility_denial: Final = await _spend_logs_header_denial(request, master_key, clock)
            if compatibility_denial is not None:
                return compatibility_denial
        return await public_error(request, error)
    if _matches_master_key(key, master_key):
        if path == _KEY_INFO_ROUTE:
            digests: Final = request.query_params.getlist("key")
            if len(digests) != 1 or not is_valid_sha256_hash(digests[0]):
                from litellm.proxy import proxy_server

                missing_key: Final = ProxyException(
                    "Key not found in database", ProxyErrorTypes.not_found_error, "key", 404
                )
                return await proxy_server.openai_exception_handler(request, missing_key)
        return None
    if native_key_errors:
        return await _native_management_key_rejection(request, key, clock)
    return await public_error(request, PublicError(403, "master_key_required"))


def _spend_logs_master_with_legacy_header(headers: tuple[tuple[str, str], ...], master_key: SecretStr) -> bool:
    if sum(name == "x-api-key" for name, _ in headers) != 1:
        return False
    try:
        canonical: Final = bearer(tuple((name, value) for name, value in headers if name != "x-api-key"))
    except PublicError:
        return False
    return _matches_master_key(canonical, master_key)


async def _spend_logs_header_denial(
    request: Request, master_key: SecretStr, clock: Callable[[], datetime]
) -> Response | None:
    authorization: Final = request.headers.getlist("authorization")
    legacy: Final = request.headers.getlist("x-api-key")
    if len(legacy) == 1 and not has_auth_header(
        tuple((name, value) for name, value in request.headers.items() if name != "x-api-key")
    ):
        key: Final = legacy[0]
        if key.startswith("sk-") and not _matches_master_key(key, master_key):
            return await _native_management_key_rejection(request, key, clock)
    if (
        len(authorization) == 1
        and not get_bearer_token(authorization[0]).startswith("sk-")
        and not has_auth_header(
            tuple((name, value) for name, value in request.headers.items() if name != "authorization")
        )
    ):
        from litellm.proxy import proxy_server

        invalid_key: Final = ProxyException(
            f"{INVALID_VIRTUAL_KEY_ERROR_MESSAGE}. Received=****, expected to start with 'sk-'.",
            ProxyErrorTypes.auth_error,
            None,
            401,
        )
        return await proxy_server.openai_exception_handler(request, invalid_key)
    return None


async def _native_management_key_rejection(request: Request, key: str, clock: Callable[[], datetime]) -> Response:
    from litellm.proxy import proxy_server

    presented: Final = fingerprint(key)
    try:
        database: Final = await get_database(request)
        if database is None:
            return await public_error(request, PublicError(503, "database_unavailable"))
        with anyio.fail_after(2):
            token: Final = await VerificationTokenRepository(database.prisma).find_by_id(presented)
        if token is None:
            return await proxy_server.openai_exception_handler(request, KeyNotFoundError(presented))
        if token.blocked:
            return await proxy_server.openai_exception_handler(request, blocked_key_error())
        expiry: Final = _TOKEN_EXPIRY.validate_python(token.expires)
        expires: Final = expiry.replace(tzinfo=UTC) if expiry is not None and expiry.tzinfo is None else expiry
        now: Final = clock()
        if expires is not None and expires <= now:
            return await proxy_server.openai_exception_handler(request, expired_key_error(expires, now, key))
        RouteChecks.is_virtual_key_allowed_to_call_route(
            route=request.url.path,
            valid_token=UserAPIKeyAuth.model_validate(token, from_attributes=True),
            request=request,
        )
    except HTTPException as error:
        return JSONResponse({"detail": error.detail}, status_code=error.status_code, headers=error.headers)
    except (DatabaseStateMissingError, PrismaError, TimeoutError, ValidationError) as error:
        _LOG.warning(
            "checkpoint=native_management_key_lookup route=%s category=%s", request.url.path, type(error).__name__
        )
        return await public_error(request, PublicError(503, "database_unavailable"))
    return await public_error(request, PublicError(403, "master_key_required"))


@dataclass(frozen=True)
class SessionResponsesPolicy:
    ledger: Ledger
    admission: Admission
    rate_limiter: PROXY_MaxParallelRequestsHandler_v3 | None
    proxy_logging: ProxyLogging | None
    call_id: str
    started: datetime

    async def audit_parse_failure(self, request: Request, error: ProxyException) -> None:
        headers: Final = tuple(request.headers.items())
        if not has_auth_header(headers):
            await self.ledger.record_responses_auth_failure(self.call_id, self.started, None, _missing_api_key_error())
            return
        try:
            presented: Final = fingerprint(bearer(headers))
        except PublicError:
            # Ambiguous or unsupported authentication headers cannot establish an audit identity.
            return
        await self.ledger.record_responses_parse_failure(self.call_id, self.started, presented, error)

    async def handle(self, request: Request, body: Mapping[str, object]) -> Response:
        headers: Final = tuple(request.headers.items())
        if not has_auth_header(headers):
            missing: Final = _missing_api_key_error()
            await self.ledger.record_responses_auth_failure(self.call_id, self.started, body.get("model"), missing)
            raise missing
        presented: Final = fingerprint(bearer(headers))
        try:
            return await inference.responses(
                request,
                body,
                self.ledger,
                self.admission,
                presented,
                self.call_id,
                self.rate_limiter,
                self.proxy_logging,
            )
        except ProxyModelNotFoundError as error:
            raise proxy_exception_from_http_exception(error, {LITELLM_CALL_ID_HEADER: self.call_id}) from error
        except SessionAuthenticationError as error:
            raise _as_proxy_exception(error.original_error(presented)) from error
        except NativeBudgetExceededError as error:
            raise _as_proxy_exception(error) from error


async def session_responses(
    request: Request,
    ledger: LedgerDep,
    admission: AdmissionDep,
    rate_limiter: RateLimiterDep,
    proxy_logging: ProxyLoggingDep,
) -> Response:
    from litellm.proxy.proxy_server import openai_exception_handler

    policy: Final = SessionResponsesPolicy(ledger, admission, rate_limiter, proxy_logging, str(uuid4()), ledger.clock())
    try:
        body: Final = decoded_json_object(
            await http_parsing_utils.read_request_body(request=request)  # pyright: ignore[reportUnknownMemberType,reportUnknownArgumentType]  # the native parser exposes a bare dict
        )
    except ProxyException as error:
        await policy.audit_parse_failure(request, error)
        return await openai_exception_handler(request, error)
    try:
        return await policy.handle(request, body)
    except ProxyException as error:
        return await openai_exception_handler(request, error)


async def _organization_response(action: Callable[[], Awaitable[JsonObject]]) -> JSONResponse:
    return JSONResponse(dict(await action()))


def organization_management() -> APIRouter:
    async def create(data: OrganizationNew, subjects: SubjectsDep) -> OrganizationAction:
        return partial(_organization_response, partial(subjects.organization_new, data))

    async def read(organization_id: str, subjects: SubjectsDep) -> OrganizationAction:
        return partial(_organization_response, partial(subjects.organization_info, organization_id))

    async def update(data: OrganizationUpdate, subjects: SubjectsDep) -> OrganizationAction:
        return partial(_organization_response, partial(subjects.organization_update, data))

    return build_organization_actions_router(create=create, read=read, update=update)


def management(master: Callable[[Request], Awaitable[None]]) -> APIRouter:  # noqa: C901  # the declarations below register HTTP operations
    router: Final = APIRouter(dependencies=[Depends(master)])

    @router.post("/budget/new")
    async def budget_new(data: BudgetNew, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.budget_new(data)

    @router.post("/budget/info")
    async def budget_info(data: BudgetLookup, subjects: SubjectsDep) -> tuple[JsonObject, ...]:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.budget_info(data)

    @router.post("/tag/new")
    async def tag_new(data: TagNew, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.tag_new(data)

    @router.post("/tag/info")
    async def tag_info(data: TagLookup, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.tag_info(data)

    @router.post("/tag/update")
    async def tag_update(data: TagUpdate, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.tag_update(data)

    @router.post("/user/new")
    async def user_new(data: UserNew, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.user_new(data)

    @router.get("/user/info")
    async def user_info(user_id: str, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.user_info(user_id)

    @router.post("/user/update")
    async def user_update(data: UserUpdate, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        updated: Final = await subjects.user_update(data)
        from litellm.proxy.proxy_server import user_api_key_cache

        await evict_and_broadcast(cache_keys=(data.user_id,), user_api_key_cache=user_api_key_cache)
        return updated

    @router.post("/team/new")
    async def team_new(data: TeamNew, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.team_new(data)

    @router.get("/team/info")
    async def team_info(team_id: str, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.team_info(team_id)

    @router.post("/team/update")
    async def team_update(data: TeamUpdate, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.team_update(data)

    @router.post("/team/member_add")
    async def member_add(data: MemberAdd, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.member_add(data)

    @router.post("/team/member_update")
    async def member_update(data: MemberUpdate, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await subjects.member_update(data)

    @router.post("/team/member_delete")
    async def member_delete(data: MemberIdentity, subjects: SubjectsDep, proxy_logging: ProxyLoggingDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        removed: Final = await subjects.member_delete(data)
        from litellm.proxy.proxy_server import user_api_key_cache

        await delete_cache_key_objects(removed.tokens, user_api_key_cache, proxy_logging)
        await delete_cache_team_object(data.team_id, removed.team_alias, user_api_key_cache, proxy_logging)
        mapping_keys: Final = tuple(jwt_key_mapping_cache_key(*mapping) for mapping in removed.mappings)
        await evict_and_broadcast(cache_keys=(data.user_id, *mapping_keys), user_api_key_cache=user_api_key_cache)
        await invalidate_team_member_spend_state(data.user_id, data.team_id, user_api_key_cache)
        return {"user_id": data.user_id, "team_id": data.team_id}

    @router.post("/key/generate")
    async def key_generate(data: KeyNew, subjects: SubjectsDep) -> JsonObject:  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        return await _create_session_key(data, subjects)

    @router.post("/key/update")
    async def key_update(  # pyright: ignore[reportUnusedFunction]  # registered by the FastAPI decorator
        data: KeyUpdate | KeyLimitUpdate, subjects: SubjectsDep
    ) -> JsonObject:
        return await _update_session_key(data, subjects)

    return router


async def _create_session_key(data: KeyNew, subjects: Subjects) -> JsonObject:
    if data.key_alias != f"dw-session-{data.metadata.dw_session_ref}":
        raise PublicError(400, "invalid_key_alias")
    fields: Final = data.model_dump(
        mode="json", exclude={"tags", "auto_rotate", "send_invite_email"}, exclude_unset=True
    )
    request: Final = GenerateKeyRequest.model_validate({**fields, "duration": data.duration})
    actor: Final = UserAPIKeyAuth(user_id=LITELLM_PROXY_ADMIN_NAME, user_role=LitellmUserRoles.PROXY_ADMIN)
    try:
        issued: Final = await apply_key_generate(
            request, actor, None, scoped_creation=partial(subjects.issue_key, data)
        )
    except ProxyException as error:
        raise PublicError(error_status_code(error, 400), "key_generation_rejected") from error
    except HTTPException as error:
        raise PublicError(error.status_code, "key_generation_rejected") from error
    rate_limit: Final = {"rpm_limit": issued.rpm_limit} if "rpm_limit" in data.model_fields_set else {}
    return {
        "key_alias": issued.key_alias,
        "key": issued.key,
        "tpm_limit": issued.tpm_limit,
        "max_parallel_requests": issued.max_parallel_requests,
        **rate_limit,
    }


async def _update_session_key(data: KeyUpdate | KeyLimitUpdate, subjects: Subjects) -> JsonObject:
    request: Final = UpdateKeyRequest.model_validate(
        data.model_dump(mode="json", exclude={"organization_id", "tags"}, exclude_unset=True)
    )
    writer: Final = (
        partial(subjects.write_key_binding, data) if isinstance(data, KeyUpdate) else subjects.write_key_limits
    )
    actor: Final = UserAPIKeyAuth(user_id=LITELLM_PROXY_ADMIN_NAME, user_role=LitellmUserRoles.PROXY_ADMIN)
    try:
        updated: Final = await apply_key_update(
            request, actor, None, write_scoped_key=writer, checks_team_binding_at_write=isinstance(data, KeyUpdate)
        )
    except ProxyException as error:
        if (error.code, error.param) == ("404", "key"):
            raise KeyUpdateNotFound() from error
        raise PublicError(error_status_code(error, 400), "key_update_rejected") from error
    except TeamNotFoundError as error:
        if isinstance(data, KeyUpdate):
            raise KeyUpdateNotFound() from error
        raise PublicError(error.status_code, "key_update_rejected") from error
    except HTTPException as error:
        raise PublicError(error.status_code, "key_update_rejected") from error
    return _KEY_UPDATE_RESPONSE.validate_python(updated)


_NATIVE_FIXED: Final = frozenset(
    {
        ("GET", "/model/info"),
        ("GET", "/v1/model/info"),
        ("GET", "/health"),
        ("GET", _READINESS_DETAILS_ROUTE),
        ("GET", "/utils/model_info"),
        ("GET", "/model/cost_map/source"),
        ("POST", "/reload/model_cost_map"),
        ("GET", _SPEND_LOGS_ROUTE),
        ("POST", "/model/delete"),
        ("POST", "/model/block"),
        ("POST", "/model/unblock"),
        ("POST", _KEY_BLOCK_ROUTE),
        ("POST", _KEY_UNBLOCK_ROUTE),
        ("POST", "/key/delete"),
        ("GET", _KEY_INFO_ROUTE),
        ("GET", _KEY_LIST_ROUTE),
    }
)

_CREDENTIAL_CRUD_ENDPOINTS: Final = frozenset(
    {
        credential_endpoints.create_credential,
        credential_endpoints.get_credentials,
        credential_endpoints.get_credential_by_name,
        credential_endpoints.update_credential,
        credential_endpoints.delete_credential,
    }
)


def _selected_native_route(routes: Sequence[BaseRoute], scope: Scope) -> BaseRoute | None:
    partial: BaseRoute | None = None  # rebind-ok: Starlette falls back to the first method mismatch
    for route in routes:
        match, _ = route.matches(scope)
        if match is Match.FULL:
            return route
        if match is Match.PARTIAL and partial is None:
            partial = route
    return partial


def is_native_management(request: Request, routes: Sequence[BaseRoute]) -> bool:
    method: Final = request.method
    path: Final = request.url.path
    if path == "/credentials" or path.startswith("/credentials/"):
        route: Final = _selected_native_route(routes, request.scope)
        return isinstance(route, APIRoute) and route.endpoint in _CREDENTIAL_CRUD_ENDPOINTS
    return (method, path) in _NATIVE_FIXED


class NativeManagement:
    def __init__(self, native: FastAPI, master_key: SecretStr, clock: Callable[[], datetime]) -> None:
        self.native = native
        self.model_writes = create_model_write_app(native)
        self.master_key = master_key
        self.clock = clock

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            request: Final = Request(scope)
            model_write: Final = any(route.matches(scope)[0] is Match.FULL for route in self.model_writes.routes)
            if model_write or is_native_management(request, self.native.routes):
                denial: Final = await _native_management_denial(request, self.master_key, self.clock)
                if denial is not None:
                    await denial(scope, receive, send)
                    return
                forwarded: Final[Scope] = (
                    {**scope, "headers": [(name, value) for name, value in request.headers.raw if name != b"x-api-key"]}
                    if request.url.path == _SPEND_LOGS_ROUTE and "x-api-key" in request.headers
                    else scope
                )
                target: Final = self.model_writes if model_write else self.native
                await target(forwarded, receive, send)
                return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        await JSONResponse({"detail": "Not Found"}, status_code=404)(scope, receive, send)

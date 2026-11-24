"""Register DasWork policy with the native Proxy lifecycle."""

import logging
import os
from collections.abc import AsyncGenerator, Generator, Mapping
from contextlib import asynccontextmanager, contextmanager
from datetime import UTC, datetime
from functools import partial
from typing import TYPE_CHECKING, Annotated, Final, Literal

import anyio
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from prisma.errors import PrismaError
from pydantic import TypeAdapter, ValidationError

from litellm._internal_context import (
    ResponsesAdmission,
    ResponsesCountScope,
    before_responses_provider_send,
    responses_admission,
)
from litellm.constants import LITELLM_PROXY_MASTER_KEY_ALIAS
from litellm.proxy._types import (
    GenerateKeyRequest,
    LiteLLM_VerificationToken,
    ProxyException,
    UpdateKeyRequest,
    UpdateUserRequest,
    UserAPIKeyAuth,
)
from litellm.proxy.auth.auth_checks import TeamNotFoundError
from litellm.proxy.auth.route_checks import RouteChecks
from litellm.proxy.auth.user_api_key_auth import user_api_key_auth
from litellm.proxy.common_request_processing import resolve_litellm_call_id
from litellm.proxy.common_utils.auth_cache_invalidation_pubsub import evict_and_broadcast
from litellm.proxy.common_utils.user_api_key_cache import tag_cache_key, tag_registry_cache_key
from litellm.proxy.management_endpoints.daily_activity_routes import organization_usage_access
from litellm.proxy.management_endpoints.key_management_endpoints import apply_key_generate
from litellm.proxy.management_endpoints.organization_endpoints import (
    OrganizationAction,
    organization_access,
    organization_update_action,
    update_organization,
)
from litellm.proxy.management_endpoints.tag_management_endpoints import tag_usage_access
from litellm.proxy.management_helpers.utils import subject_budget_scope, subject_budget_writer
from litellm.proxy.response_api_endpoints.endpoints import responses_create_auth, responses_input_count_auth
from litellm.proxy.spend_tracking.spend_management_endpoints import spend_logs_v2_access
from litellm.proxy.utils import PrismaClient, hash_token_if_needed
from litellm.types.tag_management import TagUpdateRequest

from .contracts import (
    SESSION_CONTRACT,
    DepartmentTag,
    Identifier,
    JsonObject,
    KeyLimitUpdate,
    KeyNew,
    KeyUpdate,
    KeyUpdateNotFound,
    OrganizationUpdate,
    PublicError,
    TagUpdate,
    UserUpdate,
)
from .reporting import (
    require_native_reporting_master,
    require_native_spend_logs_master,
)
from .security import (
    Admission,
    AdmissionError,
    ResponsesRequest,
    admission_client,
    bearer,
    count_tool_allowed,
    has_external_item,
    parse_responses_request,
    reject_attribution,
)
from .settings import Settings
from .storage import Database, install_prisma_error_parser
from .subjects import Subjects

if TYPE_CHECKING:
    from collections.abc import Sequence

    from prisma import Prisma

    from litellm.proxy._types import LiteLLM_UserTable
    from litellm.proxy.management_endpoints.key_management_endpoints import KeyUpdatePreparation, KeyUpdateResult

_BODY: Final = TypeAdapter(JsonObject)
_METADATA: Final = TypeAdapter(Mapping[str, object])
_KEY_UPDATE: Final[TypeAdapter[KeyUpdate | KeyLimitUpdate]] = TypeAdapter(KeyUpdate | KeyLimitUpdate)
_BUDGET_UPDATE: Final[TypeAdapter[OrganizationUpdate | TagUpdate | UserUpdate]] = TypeAdapter(
    OrganizationUpdate | TagUpdate | UserUpdate
)

_ROUTES: Final = TypeAdapter(list[str])
_TAGS: Final = TypeAdapter(tuple[str, ...])
_LOG: Final = logging.getLogger(__name__)
_DEPARTMENT_TAGS: Final = APIRouter(prefix="/internal/daswork/department-tag", include_in_schema=False)
_SYNC_DEPARTMENT_TAG: Final = """
INSERT INTO "LiteLLM_TagTable" AS t
    (tag_name, budget_id, daswork_organization_id, models, model_info, created_by)
VALUES ($1, $2, $3, ARRAY[]::text[], '{}'::jsonb, $4)
ON CONFLICT (tag_name) DO UPDATE SET daswork_organization_id = EXCLUDED.daswork_organization_id
WHERE t.budget_id = EXCLUDED.budget_id
  AND (t.daswork_organization_id IS NULL OR t.daswork_organization_id = EXCLUDED.daswork_organization_id)
RETURNING tag_name AS name, budget_id, daswork_organization_id AS organization_id
"""
_SESSION_BINDING: Final = """
SELECT k.allowed_routes
FROM "LiteLLM_VerificationToken" k
JOIN "LiteLLM_OrganizationTable" o ON o.organization_id=k.organization_id
JOIN "LiteLLM_UserTable" u ON u.user_id=k.user_id AND u.organization_id=k.organization_id
JOIN "LiteLLM_TeamTable" t ON t.team_id=k.team_id AND t.organization_id=k.organization_id
JOIN "LiteLLM_TeamMembership" m ON m.team_id=k.team_id AND m.user_id=k.user_id
WHERE k.token=$1 AND k.organization_id=$2 AND k.team_id=$3 AND k.user_id=$4
  AND k.metadata->>'dw_session_ref'=$5 AND k.metadata->>'dw_contract'=$6
  AND k.blocked IS NOT TRUE AND t.blocked IS NOT TRUE
  AND k.expires > CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
  AND (cardinality(k.models)=0 OR 'all-team-models'=ANY(k.models) OR $7=ANY(k.models))
  AND (cardinality(t.models)=0 OR $7=ANY(t.models))
  AND $7=ANY(CASE WHEN cardinality(m.daswork_allowed_models)=0 THEN t.models ELSE m.daswork_allowed_models END)
  AND (cardinality(u.models)=0 OR $7=ANY(u.models))
  AND (cardinality(o.models)=0 OR $7=ANY(o.models))
"""


def _admission_denial(call_id: str) -> ProxyException:
    error: Final = AdmissionError(call_id)
    return ProxyException(str(error), error.category, None, code=error.status, headers={"x-litellm-call-id": call_id})


async def _recheck_session_binding(
    auth: UserAPIKeyAuth,
    fingerprint: str,
    session_ref: str,
    route: str,
    model: str,
    call_id: str,
    *,
    checkpoint: Literal["count_send_admission", "retry_admission"],
) -> None:
    from litellm.proxy.proxy_server import prisma_client

    if prisma_client is None:
        raise _admission_denial(call_id)
    database: Final = Database(prisma_client.writer_db)
    try:
        with anyio.fail_after(3):
            current: Final = await database.rows(
                _SESSION_BINDING,
                (
                    fingerprint,
                    auth.org_id,
                    auth.team_id,
                    auth.user_id,
                    session_ref,
                    SESSION_CONTRACT,
                    model,
                ),
            )
        if not current:
            _LOG.warning("checkpoint=%s call=%s category=SessionAuthenticationError", checkpoint, call_id)
            raise _admission_denial(call_id)
        RouteChecks.is_virtual_key_allowed_to_call_route(
            route=route,
            valid_token=UserAPIKeyAuth(allowed_routes=_ROUTES.validate_python(current[0]["allowed_routes"])),
        )
    except (HTTPException, PrismaError, ValidationError, TimeoutError) as error:
        _LOG.warning("checkpoint=%s call=%s category=%s", checkpoint, call_id, type(error).__name__)
        raise _admission_denial(call_id) from None


def _key_metadata(row: LiteLLM_VerificationToken | UserAPIKeyAuth) -> Mapping[str, object]:
    return _METADATA.validate_python(row.model_dump(include={"metadata"}).get("metadata") or {})


def _session_key(row: LiteLLM_VerificationToken | UserAPIKeyAuth) -> bool:
    return _key_metadata(row).get("dw_contract") == SESSION_CONTRACT


class _UnloggedBudgetCoordinationRejection(ProxyException):
    """A budget coordination rejection without a spend audit."""


def _budget_coordination_error(
    fallback: HTTPException, route: str, auth: UserAPIKeyAuth, entity_types: frozenset[str]
) -> HTTPException | ProxyException:
    if route in ("/responses", "/v1/responses") and _session_key(auth):
        # Organization-only coordination failures retain the product's zero-cost audit.
        rejection: Final = (
            ProxyException if entity_types == frozenset(("Organization",)) else _UnloggedBudgetCoordinationRejection
        )
        return rejection(str(fallback.detail), "budget_enforcement_unavailable", None, code=503)
    return fallback


def _track_request_failure(route: str, error: Exception) -> bool:
    return (
        not isinstance(error, _UnloggedBudgetCoordinationRejection)
        and not RouteChecks.is_info_route(route)
        and not RouteChecks.is_unbilled_route(route)
    )


def _require_master_key(actor: UserAPIKeyAuth) -> None:
    if actor.api_key != LITELLM_PROXY_MASTER_KEY_ALIAS:
        raise ProxyException("master_key_required", "auth_error", None, code=403)


def _subjects(prisma: PrismaClient) -> Subjects:
    return Subjects(Database(prisma.writer_db), lambda: datetime.now(UTC))


def _department_tag_database(
    actor: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
) -> tuple[Database, str | None]:
    from litellm.proxy.proxy_server import prisma_client

    _require_master_key(actor)
    if prisma_client is None:
        raise HTTPException(503, "database_unavailable")
    return Database(prisma_client.writer_db), actor.user_id


@_DEPARTMENT_TAGS.put("")
async def sync_department_tag(
    data: DepartmentTag, source: Annotated[tuple[Database, str | None], Depends(_department_tag_database)]
) -> JsonObject:
    from litellm.proxy.proxy_server import invalidate_spend_counter, user_api_key_cache

    db, user_id = source
    rows: Final = await db.rows(_SYNC_DEPARTMENT_TAG, (data.name, data.budget_id, data.organization_id, user_id))
    if not rows:
        raise HTTPException(409, "department_tag_binding_conflict")
    await evict_and_broadcast(
        cache_keys=(tag_cache_key(data.name), tag_registry_cache_key()), user_api_key_cache=user_api_key_cache
    )
    await invalidate_spend_counter(counter_key=f"spend:tag:{data.name}")
    return rows[0]


@_DEPARTMENT_TAGS.get("")
async def read_department_tag(
    name: Identifier, source: Annotated[tuple[Database, str | None], Depends(_department_tag_database)]
) -> JsonObject:
    db, _ = source
    try:
        return await db.one(
            "SELECT tag_name AS name, budget_id, daswork_organization_id AS organization_id "
            'FROM "LiteLLM_TagTable" WHERE tag_name = $1',
            (name,),
        )
    except PublicError as error:
        raise HTTPException(error.status, str(error)) from error


@contextmanager
def _responses_scope(admission: ResponsesAdmission) -> Generator[None]:
    request_token: Final = responses_admission.set(admission)
    transport_token: Final = before_responses_provider_send.set(admission.verify)
    try:
        yield
    finally:
        before_responses_provider_send.reset(transport_token)
        responses_admission.reset(request_token)


@asynccontextmanager
async def _authorize_count(
    admission: Admission,
    request: Request,
    auth: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
) -> AsyncGenerator[UserAPIKeyAuth]:
    from litellm.proxy import proxy_server

    key: Final = auth.api_key
    master: Final = key == LITELLM_PROXY_MASTER_KEY_ALIAS
    metadata: Final = _key_metadata(auth)
    if key is None or (not master and metadata.get("dw_contract") != SESSION_CONTRACT):
        raise ProxyException("NATIVE_SESSION_AUTHENTICATION_REQUIRED", "auth_error", None, code=401)
    session_ref: Final = metadata.get("dw_session_ref")
    if not master and (
        auth.org_id is None or auth.team_id is None or auth.user_id is None or not isinstance(session_ref, str)
    ):
        raise ProxyException("NATIVE_SESSION_AUTHENTICATION_REQUIRED", "auth_error", None, code=401)
    try:
        body: Final = _BODY.validate_json(await request.body())
        headers: Final = tuple(request.headers.items())
        bearer(headers)
        reject_attribution(body, headers)
        if has_external_item(body.get("input")):
            raise PublicError(400, "unsupported_input_item", "invalid_request_error")
        tools: Final = body.get("tools")
        if tools is not None and (not isinstance(tools, list) or not all(map(count_tool_allowed, tools))):
            raise PublicError(400, "unsupported_count_tool", "invalid_request_error")
    except ValidationError:
        raise ProxyException("invalid_responses_request", "invalid_request_error", None, code=400) from None
    except PublicError as error:
        raise ProxyException(str(error), error.category, None, code=error.status) from None

    call_id: Final = resolve_litellm_call_id(None)
    fingerprint: Final = None if master else hash_token_if_needed(key)
    model: Final = body.get("model")
    route: Final = request.url.path
    router: Final = proxy_server.llm_router
    registry_version: Final = router.registry().version if router is not None else None

    async def check_count_send() -> None:
        if fingerprint is not None and isinstance(session_ref, str) and isinstance(model, str):
            try:
                await admission.check(fingerprint, call_id)
            except AdmissionError:
                raise _admission_denial(call_id) from None
            await _recheck_session_binding(
                auth, fingerprint, session_ref, route, model, call_id, checkpoint="count_send_admission"
            )
        if router is not proxy_server.llm_router or (
            router is not None and router.registry().version != registry_version
        ):
            raise ProxyException("provider_count_unavailable", "provider_count_unavailable", None, code=503)

    scope: Final = ResponsesCountScope() if master else ResponsesCountScope(auth.team_id, auth.org_id)
    with _responses_scope(ResponsesAdmission(call_id, check_count_send, count_scope=scope)):
        yield auth


async def _authorize_organization_management(
    request: Request, actor: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)]
) -> None:
    if actor.api_key == LITELLM_PROXY_MASTER_KEY_ALIAS and (request.method, request.url.path) in {
        ("POST", "/organization/new"),
        ("GET", "/organization/info"),
        ("PATCH", "/organization/update"),
    }:
        return
    await organization_access(actor)


async def _write_organization_budget(
    organization_id: str, data: Mapping[str, object], actor: UserAPIKeyAuth, prisma: PrismaClient
) -> JSONResponse | None:
    if not organization_id.startswith("dw-organization-") or "max_budget" not in data:
        return None
    return JSONResponse(dict(await update_subject_budget(data, actor, prisma)))


async def _organization_update(
    request: Request, actor: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)]
) -> OrganizationAction:
    return partial(update_organization, request, actor, write_budget=_write_organization_budget)


async def _write_tag_or_user_budget(
    data: TagUpdateRequest | UpdateUserRequest, actor: UserAPIKeyAuth, prisma: PrismaClient
) -> JsonObject | None:
    if "max_budget" not in data.model_fields_set:
        return None
    if isinstance(data, TagUpdateRequest):
        if not data.name.startswith("dw-department-"):
            return None
    elif not (data.user_id or "").startswith("dw-user-"):
        return None
    return await update_subject_budget(data.model_dump(exclude_unset=True), actor, prisma)


async def _subject_budget_scope() -> AsyncGenerator[None]:
    token: Final = subject_budget_writer.set(_write_tag_or_user_budget)
    try:
        yield
    finally:
        subject_budget_writer.reset(token)


@asynccontextmanager
async def register(app: FastAPI, premium_user: bool) -> AsyncGenerator[None]:
    from litellm.proxy.proxy_server import proxy_config

    if premium_user or os.environ.get("LITELLM_LICENSE"):
        raise ValueError("DasWork requires the community Proxy runtime")
    config: Final = Settings.load()
    install_prisma_error_parser()
    async with admission_client(config) as client:
        admission: Final = Admission(client, config.admission_endpoint)

        async def authorize(
            request: Request,
            auth: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
        ) -> AsyncGenerator[UserAPIKeyAuth]:
            metadata: Final = _key_metadata(auth)
            if auth.api_key is None or metadata.get("dw_contract") != SESSION_CONTRACT:
                raise ProxyException("NATIVE_SESSION_AUTHENTICATION_REQUIRED", "auth_error", None, code=401)
            try:
                headers: Final = tuple(request.headers.items())
                bearer(headers)
                parsed, _, _ = parse_responses_request(_BODY.validate_json(await request.body()), headers)
                tags: Final = _TAGS.validate_python(metadata.get("tags", ()))
            except ValidationError:
                raise ProxyException("Invalid request body", "invalid_request_error", None, code=400) from None
            except PublicError as error:
                raise ProxyException(str(error), error.category, None, code=error.status) from None

            call_id: Final = resolve_litellm_call_id(None)
            fingerprint: Final = hash_token_if_needed(auth.api_key)
            session_ref: Final = metadata.get("dw_session_ref")
            first_delivery = True  # rebind-ok: tracks the first delivery of this request

            async def check_session() -> None:
                nonlocal first_delivery
                # Native request auth checks the initial Key. Later deliveries must read its current binding.
                recheck_binding: Final = not first_delivery
                first_delivery = False  # rebind-ok: subsequent deliveries recheck the live Key
                try:
                    await admission.check(fingerprint, call_id)
                except AdmissionError:
                    raise _admission_denial(call_id) from None
                if recheck_binding:
                    if not isinstance(session_ref, str) or not isinstance(parsed, ResponsesRequest):
                        raise _admission_denial(call_id)
                    await _recheck_session_binding(
                        auth,
                        fingerprint,
                        session_ref,
                        request.url.path,
                        parsed.model,
                        call_id,
                        checkpoint="retry_admission",
                    )

            with _responses_scope(ResponsesAdmission(call_id, check_session, trusted_tags=tags)):
                yield auth

        async def authorize_count(
            request: Request,
            auth: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
        ) -> AsyncGenerator[UserAPIKeyAuth]:
            async with _authorize_count(admission, request, auth) as authorized:
                yield authorized

        dependencies: Final = {
            responses_create_auth: authorize,
            responses_input_count_auth: authorize_count,
            organization_access: _authorize_organization_management,
            organization_update_action: _organization_update,
            organization_usage_access: require_native_reporting_master,
            subject_budget_scope: _subject_budget_scope,
            tag_usage_access: require_native_reporting_master,
            spend_logs_v2_access: require_native_spend_logs_master,
        }
        app.router.routes.extend(_DEPARTMENT_TAGS.routes)
        app.dependency_overrides.update(dependencies)
        proxy_config.on_key_generate = _issue_session_key
        proxy_config.prepare_key_update = _prepare_session_key_update
        proxy_config.on_team_members_written = _bind_team_members
        proxy_config.on_budget_reservation_unavailable = _budget_coordination_error
        proxy_config.should_track_spend_failure = _track_request_failure
        try:
            yield
        finally:
            proxy_config.on_key_generate = None
            proxy_config.prepare_key_update = None
            proxy_config.on_team_members_written = None
            proxy_config.on_budget_reservation_unavailable = None
            proxy_config.should_track_spend_failure = None
            for dependency in dependencies:
                app.dependency_overrides.pop(dependency)
            for route in _DEPARTMENT_TAGS.routes:
                app.router.routes.remove(route)


async def _bind_team_members(
    tx: "Prisma", team_id: str, organization_id: str | None, users: "Sequence[LiteLLM_UserTable]"
) -> None:
    if not team_id.startswith("dw-team-") or organization_id is None:
        return
    if any(user.organization_id not in (None, organization_id) for user in users):
        raise ProxyException("member_organization_mismatch", "invalid_request", None, code=409)
    unbound: Final = [user.user_id for user in users if user.organization_id is None]
    if unbound:
        await tx.execute_raw(
            'UPDATE "LiteLLM_UserTable" SET organization_id=$1 WHERE user_id=ANY($2::text[])', organization_id, unbound
        )


async def _issue_session_key(
    data: GenerateKeyRequest, actor: UserAPIKeyAuth, prisma: PrismaClient
) -> JSONResponse | None:
    if (
        not (data.key_alias or "").startswith("dw-session-")
        and (data.metadata or {}).get("dw_contract") != SESSION_CONTRACT
    ):
        return None
    _require_master_key(actor)
    try:
        session: Final = KeyNew.model_validate(data.model_dump(mode="json", exclude_unset=True))
    except ValidationError:
        raise ProxyException("invalid_request", "invalid_request", None, code=400) from None
    if session.key_alias != f"dw-session-{session.metadata.dw_session_ref}":
        raise ProxyException("invalid_key_alias", "invalid_request", None, code=400)

    request: Final = GenerateKeyRequest.model_validate(
        {
            **session.model_dump(mode="json", exclude={"tags", "auto_rotate", "send_invite_email"}, exclude_unset=True),
            "duration": session.duration,
        }
    )
    subjects: Final = _subjects(prisma)
    try:
        issued: Final = await apply_key_generate(
            request, actor, None, scoped_creation=partial(subjects.issue_key, session)
        )
    except PublicError as error:
        raise ProxyException(str(error), error.category, None, code=error.status) from None

    rate_limit: Final = {"rpm_limit": issued.rpm_limit} if "rpm_limit" in session.model_fields_set else {}
    return JSONResponse(
        {
            "key_alias": issued.key_alias,
            "key": issued.key,
            "tpm_limit": issued.tpm_limit,
            "max_parallel_requests": issued.max_parallel_requests,
            **rate_limit,
        }
    )


def _prepare_session_key_update(
    data: UpdateKeyRequest, existing: LiteLLM_VerificationToken, actor: UserAPIKeyAuth, prisma: PrismaClient
) -> "KeyUpdatePreparation | None":
    if not _session_key(existing):
        return None
    _require_master_key(actor)
    try:
        session: Final = _KEY_UPDATE.validate_python(data.model_dump(mode="json", exclude_unset=True))
    except ValidationError:
        raise ProxyException("invalid_request", "invalid_request", None, code=400) from None

    request: Final = UpdateKeyRequest.model_validate(
        session.model_dump(mode="json", exclude={"organization_id", "tags"}, exclude_unset=True)
    )
    subjects: Final = _subjects(prisma)
    writer: Final = (
        partial(subjects.write_key_binding, session) if isinstance(session, KeyUpdate) else subjects.write_key_limits
    )

    async def write(key: str, values: Mapping[str, object]) -> "KeyUpdateResult":
        try:
            return await writer(key, values)
        except TeamNotFoundError:
            not_found: Final = KeyUpdateNotFound()
            raise ProxyException(str(not_found), not_found.category, None, code=not_found.status) from None
        except PublicError as error:
            raise ProxyException(str(error), error.category, None, code=error.status) from None

    return request, write, isinstance(session, KeyUpdate)


async def update_subject_budget(data: Mapping[str, object], actor: UserAPIKeyAuth, prisma: PrismaClient) -> JsonObject:
    from litellm.proxy.proxy_server import user_api_key_cache

    _require_master_key(actor)
    subjects: Final = _subjects(prisma)
    try:
        change: Final = _BUDGET_UPDATE.validate_python(data)
        result: Final = await _write_subject_budget(subjects, change)
    except ValidationError:
        raise ProxyException("invalid_request", "invalid_request", None, code=400) from None
    except PublicError as error:
        raise ProxyException(str(error), error.category, None, code=error.status) from None

    await evict_and_broadcast(cache_keys=result[1], user_api_key_cache=user_api_key_cache)
    return result[0]


async def _write_subject_budget(
    subjects: Subjects, change: OrganizationUpdate | TagUpdate | UserUpdate
) -> tuple[JsonObject, tuple[str, ...]]:
    if isinstance(change, OrganizationUpdate):
        key: Final = f"org_id:{change.organization_id}"
        return await subjects.organization_update(change), (key, f"{key}:with_budget", f"{key}:with_budget:last_known")
    if isinstance(change, TagUpdate):
        return await subjects.tag_update(change), (tag_cache_key(change.name),)
    return await subjects.user_update(change), (change.user_id,)

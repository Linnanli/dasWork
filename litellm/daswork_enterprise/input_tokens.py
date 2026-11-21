from collections.abc import Awaitable, Callable, Mapping
from contextlib import suppress
from hmac import compare_digest
from typing import Final
from uuid import uuid4

from fastapi import Request
from pydantic import JsonValue, SecretStr, TypeAdapter, ValidationError
from starlette.responses import JSONResponse

from litellm import AuthenticationError, Router, ServiceUnavailableError
from litellm._internal_context import before_responses_provider_send
from litellm.litellm_core_utils.tool_fields import drop_policy
from litellm.llms.openai.responses.count_tokens.token_counter import OpenAITokenCounter
from litellm.proxy.common_utils.openai_error_payload import LITELLM_CALL_ID_HEADER, attribute_of
from litellm.proxy.common_utils.token_count_log import rejected_token_count
from litellm.proxy.response_api_endpoints.endpoints import (
    ScopedResponsesInputCount,
    provider_count_error_body,
)
from litellm.responses.utils import ResponsesAPIRequestUtils
from litellm.types.utils import TokenCountResponse, is_litellm_owned_kwarg
from litellm.utils import acredential_updates

from .contracts import JsonObject, PublicError
from .ledger import Binding, Ledger
from .models import active_router, matching_deployments, shared_count_audit_model
from .security import (
    Admission,
    AdmissionError,
    bearer,
    fingerprint,
    has_auth_header,
    references_unscoped_responses_tool,
    reject_attribution,
)

_JSON: Final = TypeAdapter(JsonObject)
_PARAMS: Final = TypeAdapter(Mapping[str, object])
_COUNTER: Final = OpenAITokenCounter()
_COUNT_OPTIONS: Final = frozenset(
    ("tools", "tool_choice", "parallel_tool_calls", "text", "max_output_tokens", "reasoning", "temperature")
)
_EXTERNAL_TOOL_FIELDS: Final = frozenset(
    ("authorization", "headers", "server_url", "connector_id", "vector_store_ids", "file_id", "file_ids", "container")
)


class _CountSendAdmission:
    def __init__(self, check_session: Callable[[], Awaitable[None]], router: Router, registry_version: int) -> None:
        self.check_session: Final = check_session
        self.router: Final = router
        self.registry_version: Final = registry_version
        self.failure: PublicError | None = None

    async def check(self) -> None:
        try:
            await self.check_session()
            if active_router() is not self.router or self.router.registry().version != self.registry_version:
                raise PublicError(503, "provider_count_unavailable")
        except PublicError as error:
            self.failure = error
            raise


def public_error(error: PublicError) -> JSONResponse:
    return JSONResponse(
        {
            "error": {
                "message": str(error),
                "type": "auth_error" if error.category == "invalid_authorization" else error.category,
                "param": "key" if error.category == "token_not_found_in_db" else None,
                "code": str(error.status),
            }
        },
        status_code=error.status,
        headers={LITELLM_CALL_ID_HEADER: error.call_id}
        if isinstance(error, AdmissionError) and error.call_id is not None
        else None,
    )


async def authenticate(
    headers: tuple[tuple[str, str], ...],
    master_key: SecretStr,
    ledger: Ledger,
    path: str,
    call_id: str,
) -> Binding | None:
    key: Final = bearer(headers)
    if compare_digest(key.encode(), master_key.get_secret_value().encode()):
        return None
    return await ledger.count_session(fingerprint(key), path, call_id)


async def prepare_count_response(
    request: Request,
    master_key: SecretStr,
    ledger: Ledger,
    admission: Admission,
) -> ScopedResponsesInputCount | JSONResponse:
    call_id: Final = str(uuid4())
    started: Final = ledger.clock()
    headers: Final = tuple(request.headers.items())
    path: Final = request.url.path
    try:
        binding: Final = await authenticate(headers, master_key, ledger, path, call_id)
    except PublicError as error:
        if error.status == 401 and (
            error.category == "token_not_found_in_db"
            or (error.category == "invalid_authorization" and not has_auth_header(headers))
        ):
            with suppress(PublicError):
                await ledger.record_count_auth_failure(call_id, started, shared_count_audit_model())
        return rejected_token_count(public_error(error), call_id, None)

    try:
        body: Final = _JSON.validate_json(await request.body())
        reject_attribution(body, headers)
    except ValidationError:
        return rejected_token_count(_invalid_count_payload(), call_id, None)
    except PublicError as error:
        return rejected_token_count(public_error(error), call_id, None)

    def authorize_model(model: str) -> JSONResponse | None:
        try:
            if binding is not None:
                ledger.check_model(binding, model)
        except PublicError as error:
            return public_error(error)
        return None

    async def count(model: str) -> TokenCountResponse | JSONResponse:
        try:
            return await _count_provider_input(body, model, ledger, binding, admission, call_id, path)
        except ValidationError:
            return _invalid_count_payload()
        except PublicError as error:
            return public_error(error)

    return ScopedResponsesInputCount(body, call_id, authorize_model, count)


def _invalid_count_payload() -> JSONResponse:
    return public_error(PublicError(400, "invalid_responses_request", "invalid_request_error"))


def has_external_item(value: JsonValue) -> bool:
    match value:
        case dict():
            if value.get("type") in ("input_file", "item_reference") or "file_id" in value:
                return True
            return any(map(has_external_item, value.values()))
        case list():
            return any(map(has_external_item, value))
        case _:
            return False


def count_tool_allowed(value: JsonValue) -> bool:
    return (
        isinstance(value, dict)
        and value.get("type") != "mcp"
        and _EXTERNAL_TOOL_FIELDS.isdisjoint(value)
        and not references_unscoped_responses_tool(value)
        and not any(is_litellm_owned_kwarg(field) for field in value)
    )


async def _count_provider_input(
    body: JsonObject, model: str, ledger: Ledger, binding: Binding | None, admission: Admission, call_id: str, path: str
) -> TokenCountResponse | JSONResponse:
    input_value: Final = body["input"]
    if has_external_item(input_value):
        raise PublicError(400, "unsupported_input_item", "invalid_request_error")
    tools: Final = body.get("tools")
    if tools is not None and (not isinstance(tools, list) or not all(map(count_tool_allowed, tools))):
        raise PublicError(400, "unsupported_count_tool", "invalid_request_error")
    previous: Final = body.get("previous_response_id")
    if previous is not None and not isinstance(previous, str):
        raise PublicError(400, "invalid_previous_response_id", "invalid_request_error")
    routed_id: Final = (
        ledger.response_ids.authorize(previous, binding.user_id, binding.team_id) if binding is not None else previous
    )
    origin: Final = ResponsesAPIRequestUtils.decode_responses_api_response_id(routed_id) if routed_id else None
    router: Final = active_router()
    registry: Final = router.registry()
    registry_version: Final = registry.version
    selected: Final = next(
        matching_deployments(
            registry,
            binding.organization_id if binding is not None else None,
            binding.team_id if binding is not None else None,
            model,
            origin,
        )
    )
    deployment: Final = selected.deployment
    provider: Final = selected.provider
    if not _COUNTER.should_use_token_counting_api(provider):
        raise PublicError(503, "provider_count_unavailable")
    raw_params: Final = _PARAMS.validate_python(deployment.litellm_params.model_dump(exclude_none=True))
    try:
        resolved: Final = {**raw_params, **await acredential_updates(raw_params)}
    except (AuthenticationError, ServiceUnavailableError) as error:
        raise PublicError(503, "provider_count_unavailable") from error
    instructions: Final = body.get("instructions")
    provider_body: Final = {
        "input": input_value,
        **{name: body[name] for name in _COUNT_OPTIONS if name in body},
        **({"instructions": instructions} if isinstance(instructions, str) else {}),
        **({"previous_response_id": routed_id} if routed_id is not None else {}),
    }

    async def check_session() -> None:
        if binding is not None:
            await admission.check(binding.token, call_id)
            await ledger.check_count_binding(binding, path, model, call_id)

    send: Final = _CountSendAdmission(check_session, router, registry_version)
    token: Final = before_responses_provider_send.set(send.check)
    try:
        result: Final = await _COUNTER.count_responses_request(
            selected.provider_model, provider_body, drop_policy(resolved), {"litellm_params": resolved}, model
        )
    finally:
        before_responses_provider_send.reset(token)
    if isinstance(send.failure, AdmissionError):
        raise AdmissionError(call_id)
    if send.failure is not None:
        raise send.failure
    count: Final = (
        None
        if result is None or result.error
        else _PARAMS.validate_python(attribute_of(result, "original_response")).get("input_tokens")
    )
    if (
        isinstance(count, (int, str))
        and not isinstance(count, bool)
        and result is not None
        and result.total_tokens >= 0
    ):
        return result.model_copy(update={"count_source": "provider"})
    status: Final = (result.status_code or 500) if result is not None else 500
    message: Final = result.error_message if result is not None and status != 500 else None
    return JSONResponse(
        provider_count_error_body(message or "Token counting failed", status),
        status_code=status,
    )

import logging
from collections.abc import AsyncGenerator, AsyncIterator, Awaitable, Callable, Iterator, Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass, replace
from decimal import Decimal
from functools import cache, partial
from hashlib import sha256
from itertools import chain
from json import dumps
from math import ceil, isfinite
from typing import (
    Annotated,
    Final,
    Literal,
    cast,  # noqa: TID251  # scoped Responses narrows the native route result
)
from uuid import uuid4

import anyio
import httpx
from anyio.lowlevel import checkpoint_if_cancelled
from fastapi import HTTPException, Request
from openai import APIConnectionError, APITimeoutError, OpenAIError
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, JsonValue, TypeAdapter, ValidationError
from starlette.responses import JSONResponse, Response, StreamingResponse

import litellm
from litellm._internal_context import (
    before_responses_provider_send,
    observe_completed_responses,
    observe_responses_logging,
    observe_responses_stream_error,
    responses_post_call_guardrail_owner,
)
from litellm._logging import redact_internal_details_from_client_fields, redact_internal_details_from_client_message
from litellm.constants import (
    LITELLM_CLIENT_DISCONNECT_DETAIL,
    SERVER_STREAMING_CLASSIFICATION_KEY,
    UNSAFE_PROXY_RESPONSE_HEADERS,
)
from litellm.cost_calculator import (
    _resolve_billable_service_tier,  # pyright: ignore[reportPrivateUsage]  # share the existing served-tier precedence
    _served_service_tier,  # pyright: ignore[reportPrivateUsage]  # preserve the OSS response and usage lookup order
)
from litellm.exceptions import APIConnectionError as LiteLLMConnectionError
from litellm.exceptions import (
    BlockedPiiEntityError,
    CallerCredentialAuthenticationError,
    CallerCredentialRateLimitError,
    GuardrailRaisedException,
    MidStreamFallbackError,
    ModifyResponseException,
    RateLimitError,
    RateLimitErrorCategory,
    SensitiveDataRouteException,
)
from litellm.integrations.custom_guardrail import (
    CustomGuardrail,
    guardrail_request_data_with_streaming,
    merged_guardrail_entries,
)
from litellm.integrations.custom_logger import CustomLogger
from litellm.litellm_core_utils.core_helpers import as_str_mapping, attribute_or_none, finite_cost
from litellm.litellm_core_utils.hidden_params import get_hidden_params
from litellm.litellm_core_utils.litellm_logging import Logging, StandardLoggingPayloadSetup
from litellm.litellm_core_utils.llm_cost_calc.tool_call_cost_tracking import StandardBuiltInToolCostTracking
from litellm.litellm_core_utils.llm_response_utils.get_headers import (
    get_response_headers,  # pyright: ignore[reportUnknownVariableType]  # validate the converter's legacy dict return
)
from litellm.litellm_core_utils.oauth_token_exchange import redact_sensitive_values
from litellm.litellm_core_utils.token_counter import offload_token_count, usage_tokenizer_model
from litellm.llms.custom_httpx.http_handler import upload_completed_before_timeout
from litellm.proxy._types import ProxyException, UserAPIKeyAuth
from litellm.proxy.auth.auth_utils import (
    _BANNED_METADATA_PARAMS,  # pyright: ignore[reportPrivateUsage]  # reuse native proxy's credential controls
)
from litellm.proxy.common_request_processing import (
    ProxyBaseLLMRequestProcessing,
    _encodes_as_latin1,  # pyright: ignore[reportPrivateUsage]  # use the native proxy's header encoding check
    _override_openai_response_model,  # pyright: ignore[reportPrivateUsage]  # keep native public model exceptions
    await_routed_proxy_call,
    check_request_model_type,
    create_response,
    proxy_exception_from_http_exception,
    proxy_exception_from_route_error,
    should_return_raw_model_name,
)
from litellm.proxy.common_utils.callback_utils import LITELLM_PROXY_INTERNAL_METADATA_KEYS
from litellm.proxy.common_utils.http_parsing_utils import resolve_inference_model
from litellm.proxy.common_utils.openai_error_payload import (
    LITELLM_CALL_ID_HEADER,
    error_status_code,
    openai_error_type_for_status,
)
from litellm.proxy.common_utils.proxy_rate_limit_error import ProxyRateLimitError
from litellm.proxy.common_utils.responses_stream_errors import ResponsesStreamErrorState
from litellm.proxy.common_utils.user_api_key_cache import UserApiKeyCache, get_management_object_ttl
from litellm.proxy.db.exception_handler import exception_chain
from litellm.proxy.hooks import PROXY_HOOKS
from litellm.proxy.hooks.parallel_request_limiter_v3 import (
    EXTERNAL_TPM_SETTLEMENT_METADATA_KEY,
    RATE_LIMIT_UNVERIFIABLE_MESSAGE,
    ExternalTPMSettlement,
    PROXY_MaxParallelRequestsHandler_v3,
    RateLimitDescriptor,
    RateLimitResponse,
    RateLimitStatus,
    RateLimitUnverifiableError,
    ReservationWindowIdentity,
    fail_closed_rate_limit_enforcement_enabled,
)
from litellm.proxy.litellm_pre_call_utils import (
    _ROUTER_RESERVED_METADATA_FIELDS,  # pyright: ignore[reportPrivateUsage]  # reuse native proxy's routing controls
    _UNTRUSTED_METADATA_CONTROL_FIELDS,  # pyright: ignore[reportPrivateUsage]  # reuse native proxy's metadata controls
    _UNTRUSTED_ROOT_CONTROL_FIELDS,  # pyright: ignore[reportPrivateUsage]  # forbid the same controls inside client metadata
    LITELLM_TRACE_CONTROL_METADATA_FIELDS,
    _is_credential_header,  # pyright: ignore[reportPrivateUsage]  # apply the same credential names before forwarding
    clean_headers,
    redact_credential_headers,
)
from litellm.proxy.route_llm_request import (
    ROUTE_ENDPOINT_MAPPING,
    ProxyMissingRequiredParamError,
    ProxyModelNotFoundError,
    raise_if_required_body_param_missing,
    route_request,  # pyright: ignore[reportUnknownVariableType]  # scoped dispatch narrows the legacy router result
)
from litellm.proxy.spend_tracking.spend_tracking_utils import sanitize_error_information_for_spend_logs
from litellm.proxy.utils import ProxyLogging
from litellm.responses.litellm_completion_transformation.transformation import LiteLLMCompletionResponsesConfig
from litellm.responses.streaming_iterator import (
    _CLIENT_RUN_TOOL_ARGUMENTS_DELTA_EVENTS,  # pyright: ignore[reportPrivateUsage]  # match native continuation eligibility
    _CLIENT_RUN_TOOL_CALL_ITEM_TYPES,  # pyright: ignore[reportPrivateUsage]  # match native continuation eligibility
    BaseResponsesAPIStreamingIterator,
    ResponsesAPIStreamingIterator,
    partial_responses_incomplete_event_on_disconnect,
)
from litellm.responses.utils import ResponseAPILoggingUtils
from litellm.router_api import ResponsesDeploymentScope
from litellm.router_python_core import RETRY_BREADCRUMB_LIMIT, PythonCore
from litellm.router_utils.fallback_event_handlers import (
    AttemptedFallbackTargets,
    continuation_fallback_targets,
)
from litellm.types.llms.openai import (
    ResponseAPIUsage,
    ResponseCompletedEvent,
    ResponseFailedEvent,
    ResponseIncompleteEvent,
    ResponsesAPIResponse,
    ResponsesAPIStreamEvents,
    WebSearchOptions,
)
from litellm.types.router import RouterRateLimitError
from litellm.types.utils import ADDRESSED_RESPONSE_ID_FIELD, TRUSTED_CALLBACK_VARS_FIELD, Usage
from litellm.utils import (
    token_counter,  # pyright: ignore[reportUnknownVariableType]  # existing public tokenizer
)

from .contracts import BudgetExceededError, JsonObject, KeyRPM, KeyTPM, PublicError
from .ledger import Binding, FailedAttemptCharge, Ledger, Reservation, ResponsesAdmission, combined_attempt_usage
from .models import (
    Deployment,
    DeploymentPlan,
    ResponseCacheRecord,
    ResponseUsage,
    active_router,
    resolve_deployment_plan,
)
from .security import (
    Admission,
    AdmissionError,
    references_unscoped_responses_input,
    references_unscoped_responses_tool,
    reject_attribution,
)

_OBJECT: Final = TypeAdapter(object)
_JSON: Final = TypeAdapter(dict[str, JsonValue])
_JSON_OBJECT: Final = TypeAdapter(JsonObject)
_ERROR_PAYLOAD: Final = TypeAdapter(Mapping[str, Mapping[str, str]])
_RESPONSE_HEADERS: Final = TypeAdapter(dict[str, str])
_ROUTING_RESPONSE_HEADERS: Final = frozenset(
    {
        "x-litellm-attempted-retries",
        "x-litellm-attempted-fallbacks",
        "x-litellm-max-retries",
        "x-litellm-model-group",
    }
)
_PROVIDER_RESPONSE_HEADERS: Final = frozenset(
    {"llm_provider-content-length", "llm_provider-content-type", "llm_provider-date", "llm_provider-server"}
)
_TIMING_RESPONSE_HEADERS: Final = frozenset(
    {"x-litellm-response-duration-ms", "x-litellm-overhead-duration-ms", "x-litellm-callback-duration-ms"}
)
_LOG: Final = logging.getLogger(__name__)
_CLIENT_METADATA: Final[TypeAdapter[Mapping[str, str] | None]] = TypeAdapter(Mapping[str, str] | None)
_OBJECT_METADATA: Final = TypeAdapter(Mapping[str, object])
_RESPONSE_OUTPUT: Final = TypeAdapter(tuple[object, ...])
_PROVIDER_METADATA: Final[TypeAdapter[JsonObject | None]] = TypeAdapter(JsonObject | None)
_GUARDRAIL_BOOKKEEPING: Final = LITELLM_PROXY_INTERNAL_METADATA_KEYS | {
    "standard_logging_guardrail_information",
    "pii_tokens",
}
_INTERNAL_REQUEST_METADATA: Final = _GUARDRAIL_BOOKKEEPING.union(
    _UNTRUSTED_METADATA_CONTROL_FIELDS,
    _UNTRUSTED_ROOT_CONTROL_FIELDS,
    _ROUTER_RESERVED_METADATA_FIELDS,
    _BANNED_METADATA_PARAMS,
    LITELLM_TRACE_CONTROL_METADATA_FIELDS,
    {
        "policies",
        "logging",
        "secret_manager_settings",
        "headers",
        "fallbacks",
        "context_window_fallbacks",
        "content_policy_fallbacks",
        "disable_fallbacks",
        "max_fallbacks",
        "_responses_deployment_scope",
        "callback_settings",
        "callback_vars",
        "guardrail_to_apply",
        TRUSTED_CALLBACK_VARS_FIELD,
    },
)
_GUARDRAIL_REQUEST_FIELDS: Final = frozenset(
    {"guardrails", "litellm_call_id", "litellm_metadata", SERVER_STREAMING_CLASSIFICATION_KEY}
)
_EDITABLE_HOOK_FIELDS: Final = frozenset(("input", "instructions", "model"))
_TERMINAL: Final = frozenset({"response.completed", "response.incomplete", "response.failed"})
_OUTPUT_DELTAS: Final = frozenset(
    {
        ResponsesAPIStreamEvents.OUTPUT_TEXT_DELTA,
        ResponsesAPIStreamEvents.FUNCTION_CALL_ARGUMENTS_DELTA,
        ResponsesAPIStreamEvents.CUSTOM_TOOL_CALL_INPUT_DELTA,
        ResponsesAPIStreamEvents.MCP_CALL_ARGUMENTS_DELTA,
    }
)
_FAILED_RESPONSE: Final = "provider_response_failed"
_TIMEOUT_OPTIONS: Final = frozenset({"timeout", "request_timeout", "stream_timeout"})
_RESPONSES_PROVIDER_FIELDS: Final = frozenset(
    {
        "cache",
        "caching",
        "ttl",  # LiteLLM consumes this in its native cache.
        "context_management",
        "include",
        "input",
        "instructions",
        "max_output_tokens",
        "metadata",
        "parallel_tool_calls",
        "previous_response_id",
        "reasoning",
        "store",
        "stream",
        "stream_options",
        "temperature",
        "text",
        "tool_choice",
        "tools",
        "top_logprobs",
        "top_p",
        "truncation",
        "service_tier",
        "safety_identifier",
        "prompt_cache_key",
        "prompt_cache_retention",
        "max_tool_calls",
    }
)


class ResponsesOptions(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")
    input: JsonValue = None
    stream: bool = False
    background: bool = False
    guardrails: tuple[Annotated[str, Field(min_length=1, strict=True)], ...] = ()
    previous_response_id: str | None = None
    max_output_tokens: Annotated[int, Field(gt=0, le=1_000_000)] | None = None
    timeout: JsonValue = None
    request_timeout: JsonValue = None
    stream_timeout: JsonValue = None


class ResponsesRequest(ResponsesOptions):
    model: str


class ProviderEvent(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")
    type: str
    id: str | None = None
    response: JsonObject | None = None
    delta: JsonValue = None

    def settlement(
        self,
        requested_tier: object,
        captured: tuple[ResponseUsage | None, Deployment] | None,
        deployment: Deployment,
        *,
        refresh_pricing: bool,
    ) -> tuple[ResponseUsage | None, str | None, Deployment] | None:
        if self.type not in _TERMINAL:
            return None
        if self.type == "response.completed" and captured is not None and captured[0] is not None:
            return captured[0], None, captured[1]
        if self.response is None:
            raise PublicError(502, "invalid_provider_event")
        usage: Final = output_usage(self.response, requested_tier)
        if self.type != "response.completed":
            error: Final = self.response.get("error")
            code: Final = error.get("code") if isinstance(error, dict) else None
            return (
                usage,
                stream_log_error_code(code, _FAILED_RESPONSE) if self.type == "response.failed" else None,
                deployment,
            )
        price_snapshot: Final = (
            captured[1]
            if captured is not None
            else deployment.for_settlement()
            if refresh_pricing
            and self.response.get("status") in (None, "completed")
            and self.response.get("error") is None
            else deployment
        )
        return usage, None, price_snapshot


def response_usage(
    raw: Mapping[str, object] | ResponseAPIUsage | Usage, response: object, requested_tier: object
) -> ResponseUsage:
    usage: Final = ResponseAPILoggingUtils.transform_response_api_usage_to_chat_usage(raw)
    prompt: Final = usage.prompt_tokens
    details: Final = usage.prompt_tokens_details
    cached: Final = details.cached_tokens or 0 if details is not None else 0
    if not (0 <= prompt <= 1_000_000_000 and 0 <= usage.completion_tokens <= 1_000_000_000) or cached < 0:
        raise PublicError(502, "invalid_provider_usage")
    normalized: Final = (
        usage.model_copy(update={"prompt_tokens_details": details.model_copy(update={"cached_tokens": prompt})})
        if details is not None and cached > prompt
        else usage
    )
    tier: Final = _resolve_billable_service_tier(requested_tier, _served_service_tier(response, normalized))
    return ResponseUsage(normalized, tier)


def output_usage(event: JsonObject, requested_tier: object) -> ResponseUsage | None:
    usage: Final = event.get("usage")
    if usage is None:
        return None
    if not isinstance(usage, dict) or not ResponseAPILoggingUtils.is_response_api_usage(usage):
        raise PublicError(502, "invalid_provider_usage")
    return response_usage(usage, event, requested_tier)


def interrupted_usage(stream: AsyncIterator[object], requested_tier: object) -> ResponseUsage | None:
    if not isinstance(stream, BaseResponsesAPIStreamingIterator):
        return None
    logging_obj: Final[object] = getattr(stream, "logging_obj", None)  # pyright: ignore[reportAny]  # router wrappers may lack a Logging instance
    if not isinstance(logging_obj, Logging):
        return None
    usage: Final[object] = logging_obj.model_call_details.get("combined_usage_object")
    return response_usage(usage, None, requested_tier) if isinstance(usage, Usage) else None


def estimate_input(prompt: JsonValue, options: JsonObject) -> str:
    context: Final = {field: options[field] for field in ("instructions", "tools") if field in options}
    if isinstance(prompt, str) and prompt and not context:
        return prompt
    return _JSON.dump_json({"input": prompt, **context}).decode()


def failure_usage(error: Exception, entry: Reservation, deployment: Deployment) -> ResponseUsage | None:
    failed_deployment: Final[object] = getattr(error, "failed_deployment_id", None)  # pyright: ignore[reportAny]  # router exception stamp
    if failed_deployment != deployment.model_id:
        return None
    transport_error: Final = next(
        (cause for cause in exception_chain(error) if isinstance(cause, httpx.HTTPError)), None
    )
    if transport_error is None:
        return None
    try:
        request: Final = transport_error.request
    except RuntimeError:
        return None
    billable: Final = isinstance(transport_error, httpx.ReadTimeout) and upload_completed_before_timeout(
        transport_error
    )
    return wire_failure_usage(request, deployment, entry.call_id, billable=billable)


def wire_failure_usage(
    request: httpx.Request, deployment: Deployment, call_id: str, *, billable: bool
) -> ResponseUsage | None:
    try:
        sent: Final = _JSON.validate_json(request.content)
        sent_input: Final = sent.get("input")
        sent_model: Final = sent.get("model")
        if request.method != "POST" or not isinstance(sent_model, str) or not isinstance(sent_input, (str, list)):
            return None
        messages: Final = LiteLLMCompletionResponsesConfig.transform_responses_api_input_to_messages(  # pyright: ignore[reportUnknownMemberType]  # transformation accepts the checked Responses shape
            input=sent_input,  # pyright: ignore[reportArgumentType]  # provider-transformed wire input can include newer item fields
            responses_api_request=sent,
            only_since_compaction=True,
        )
        tools: Final = sent.get("tools")
        prompt: Final = token_counter(
            model=usage_tokenizer_model(sent_model, deployment.pricing.get("base_model")),
            messages=messages,
            tools=tools if isinstance(tools, list) else None,  # pyright: ignore[reportArgumentType]  # tokenizer accepts tool definitions from multiple API shapes
            use_default_image_token_count=True,
        )
    except Exception as exc:  # noqa: BLE001  # counting must preserve the original provider failure
        _LOG.warning("checkpoint=failure_usage call=%s category=%s", call_id, type(exc).__name__)
        return None
    usage: Final = Usage(prompt_tokens=prompt, completion_tokens=0, total_tokens=prompt)
    return ResponseUsage(usage, _resolve_billable_service_tier(sent.get("service_tier"), None), billable=billable)


async def settled(
    ledger: Ledger,
    entry: Reservation,
    usage: ResponseUsage | None,
    *,
    error_code: str | None = None,
    error_class: str | None = None,
    error_message: str | None = None,
    lease: "SessionLimitLease | None" = None,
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
    accepted = on_accept is None  # rebind-ok: set when the fee batch accepts the request

    def mark_accepted() -> None:
        nonlocal accepted
        accepted = True  # rebind-ok: reconcile tokens only after the ledger accepts this fee
        if on_accept is not None:
            on_accept()

    with anyio.CancelScope(shield=on_accept is None):
        try:
            return await ledger.finish(
                entry,
                usage,
                error_code=error_code,
                error_class=error_class,
                error_message=error_message,
                deployment=deployment,
                provider_completed=provider_completed,
                request_id=request_id,
                response_cache=response_cache,
                pricing_deployment=pricing_deployment,
                failed_attempts=failed_attempts,
                prior_stream_attempts=prior_stream_attempts,
                failure_diagnostic_tags=failure_diagnostic_tags,
                on_accept=mark_accepted if on_accept is not None else None,
            )
        finally:
            if lease is not None and accepted:
                await lease.finish_tokens(
                    usage, failed=usage is None or (error_code is not None and not provider_completed)
                )


def provider_status(error: Exception) -> int:
    if isinstance(error, MidStreamFallbackError) and error.original_exception is not None:
        return provider_status(error.original_exception)
    if isinstance(error, PublicError):
        return error.status
    if (
        isinstance(error, (StopAsyncIteration, httpx.ReadError, httpx.RemoteProtocolError))
        or isinstance(error, APIConnectionError)
        and not isinstance(error, APITimeoutError)
    ):
        return 502
    default: Final = 502 if isinstance(error, (OpenAIError, httpx.HTTPError, ValidationError)) else 500
    return error_status_code(error, default)


def vendor_rate_limited(error: Exception) -> bool:
    return (
        isinstance(error, RateLimitError)
        and not isinstance(error, CallerCredentialRateLimitError)
        and error.category == RateLimitErrorCategory.VENDOR_RATE_LIMIT
    )


def provider_request_sensitive_values(request: httpx.Request) -> tuple[str, ...]:
    credentials: Final = tuple(
        chain.from_iterable(
            (value, value.partition(" ")[2]) for name, value in request.headers.items() if _is_credential_header(name)
        )
    )
    api_base: Final = str(
        request.url.copy_with(path=request.url.path.removesuffix("/responses"), query=None, fragment=None)
    )
    return (*credentials, api_base)


def provider_error_message(error: Exception, sensitive_values: tuple[str, ...]) -> str:
    if not isinstance(error, (OpenAIError, RouterRateLimitError)):
        return "provider_request_failed"
    transport: Final = responses_transport_failure(error)
    if transport is None and not isinstance(error, RouterRateLimitError):
        return "provider_request_failed"
    message: Final = proxy_exception_from_route_error(error).message
    current: Final = () if transport is None else provider_request_sensitive_values(transport.request)
    return redact_sensitive_values(message, (*sensitive_values, *current))


class ProviderError(PublicError):
    def __init__(
        self,
        error: Exception,
        call_id: str,
        *,
        during_stream: bool = False,
        input_error: ProxyException | None = None,
        sensitive_values: tuple[str, ...] = (),
    ) -> None:
        upstream: Final = error_status_code(input_error, 500) if input_error is not None else provider_status(error)
        private_auth: Final = upstream in (401, 403) and (
            during_stream or isinstance(error, CallerCredentialAuthenticationError)
        )
        status: Final = 502 if private_auth else upstream
        cooldown: Final = (
            error if isinstance(error, RouterRateLimitError) and error.all_deployments_in_cooldown else None
        )
        vendor_throttled: Final = not during_stream and vendor_rate_limited(error)
        category: Final = (
            "provider_authentication_failed"
            if private_auth
            else cooldown.type
            if cooldown is not None
            else "throttling_error"
            if vendor_throttled
            else openai_error_type_for_status(status)
        )
        message: Final = (
            input_error.message
            if input_error is not None
            else "provider_request_failed"
            if private_auth or during_stream
            else provider_error_message(error, sensitive_values)
        )
        super().__init__(status, message, category)
        self.call_id = call_id
        self.error_code = str(upstream)
        self.response_headers: Mapping[str, str] = {}
        self.retry_after = (
            str(ceil(cooldown.cooldown_time))
            if cooldown is not None and isfinite(cooldown.cooldown_time) and cooldown.cooldown_time > 0
            else None
        )
        _LOG.warning("checkpoint=provider call=%s status=%s category=%s", call_id, upstream, type(error).__name__)

    def headers(self) -> Mapping[str, str]:
        call_header: Final = {**self.response_headers, LITELLM_CALL_ID_HEADER: self.call_id}
        return {**call_header, "retry-after": self.retry_after} if self.retry_after is not None else call_header


def stream_error_payload(error: PublicError) -> str:
    payload: Final = {"error": {"message": str(error), "type": error.category, "code": str(error.status)}}
    return _ERROR_PAYLOAD.dump_json(payload).decode()


class SessionRateLimitError(PublicError):
    def __init__(self, message: str, response_headers: Mapping[str, str], call_id: str) -> None:
        super().__init__(429, message, "throttling_error")
        self.response_headers = {**response_headers, LITELLM_CALL_ID_HEADER: call_id}

    def headers(self) -> Mapping[str, str]:
        return self.response_headers


class RequestHookError(PublicError):
    def __init__(self, status: int, message: str, call_id: str) -> None:
        super().__init__(
            status, redact_internal_details_from_client_message(message), openai_error_type_for_status(status)
        )
        self.call_id = call_id

    def headers(self) -> Mapping[str, str]:
        return {LITELLM_CALL_ID_HEADER: self.call_id}


class ConfiguredHookRejection(Exception):
    def __init__(self, original: Exception) -> None:
        super().__init__(type(original).__name__)
        self.original: Final = original

    def response(self, binding: Binding, call_id: str) -> ProxyException:
        error: Final = self.original
        headers: Final = (
            {
                name.lower(): redact_internal_details_from_client_message(value)
                for name, value in redact_credential_headers(error.headers or {}).items()
                if name.lower() not in UNSAFE_PROXY_RESPONSE_HEADERS
            }
            if isinstance(error, (HTTPException, ProxyException))
            else {}
        )
        response: Final = (
            proxy_exception_from_http_exception(error, headers)
            if isinstance(error, HTTPException)
            else proxy_exception_from_route_error(error)
        )
        fields: Final = _OBJECT_METADATA.validate_python(
            response.provider_specific_fields or {}  # pyright: ignore[reportUnknownMemberType]  # validate the native error dictionary
        )
        safe_fields: Final = _OBJECT_METADATA.validate_python(redact_internal_details_from_client_fields(fields))
        result: Final = ProxyException(
            message=redact_internal_details_from_client_message(response.message),
            type=response.type,
            param=response.param,
            code=response.code,
            headers=headers,
            openai_code=response.openai_code if isinstance(response.openai_code, str) else None,
            provider_specific_fields=dict(safe_fields) or None,
        )
        set_responses_error_headers(result, binding, call_id)
        return result


def checked_counter_statuses(
    result: RateLimitResponse,
    limits: Sequence[tuple[str, str, int]],
    rate_type: Literal["requests", "tokens", "max_parallel_requests"],
) -> Sequence[RateLimitStatus]:
    statuses: Final = result["statuses"]
    expected: Final = frozenset(limits)
    default_value: Final = limits[0][1] if rate_type == "max_parallel_requests" else None
    observed: Final = frozenset(
        (status["descriptor_key"], status.get("descriptor_value", default_value), status["current_limit"])
        for status in statuses
    )
    denied: Final = any(status["code"] == "OVER_LIMIT" for status in statuses)
    if (
        len(observed) != len(statuses)
        or not observed <= expected
        or (observed != expected and (not denied or rate_type != "tokens"))
        or any(
            status["rate_limit_type"] != rate_type or status["code"] not in ("OK", "OVER_LIMIT") for status in statuses
        )
        or result["overall_code"] != ("OVER_LIMIT" if denied else "OK")
    ):
        raise RateLimitUnverifiableError()
    return statuses


async def checked_limit_headers(
    statuses: Sequence[RateLimitStatus],
    limiter: PROXY_MaxParallelRequestsHandler_v3,
    ledger: Ledger,
    entry: Reservation,
) -> Mapping[str, str]:
    denied: Final = next((status for status in statuses if status["code"] == "OVER_LIMIT"), None)
    if denied is not None:
        await settled(ledger, entry, None, error_code="429")
        if denied["descriptor_key"] == "team" and denied["rate_limit_type"] == "tokens":
            descriptor: Final = RateLimitDescriptor(
                key="team", value=entry.binding.team_id, rate_limit={"tokens_per_unit": denied["current_limit"]}
            )
            try:
                limiter._handle_rate_limit_error(  # pyright: ignore[reportPrivateUsage]  # reuse the native Team error format
                    {"overall_code": "OVER_LIMIT", "statuses": [denied]}, (descriptor,), entry.deployment.model_name
                )
            except ProxyRateLimitError as error:
                raise SessionRateLimitError(str(error.detail), error.headers or {}, entry.call_id) from error
        message: Final = "key_rate_limit_exceeded" if denied["descriptor_key"] == "api_key" else "rate_limit_exceeded"
        raise SessionRateLimitError(
            message, limiter.rate_limit_rejection_headers(denied["rate_limit_type"]), entry.call_id
        )
    return rate_limit_status_headers(statuses)


def rate_limit_status_headers(statuses: Sequence[RateLimitStatus]) -> Mapping[str, str]:
    return dict(
        chain.from_iterable(
            (
                (
                    f"x-ratelimit-{status['descriptor_key']}-limit-{status['rate_limit_type']}",
                    str(status["current_limit"]),
                ),
                (
                    f"x-ratelimit-{status['descriptor_key']}-remaining-{status['rate_limit_type']}",
                    str(status["limit_remaining"]),
                ),
            )
            for status in statuses
        )
    )


def rate_limit_unavailable(
    call_id: str, failure: RateLimitUnverifiableError | TimeoutError | None = None
) -> PublicError | ProxyException:
    from litellm.proxy import proxy_server

    cause: Final = "limiter_unavailable" if failure is None else type(failure).__name__
    _LOG.warning("checkpoint=rate_limit call=%s category=%s", call_id, cause)
    if failure is not None and fail_closed_rate_limit_enforcement_enabled(proxy_server.general_settings_view()):
        return ProxyException(
            RATE_LIMIT_UNVERIFIABLE_MESSAGE,
            openai_error_type_for_status(503),
            None,
            503,
            headers={LITELLM_CALL_ID_HEADER: call_id},
        )
    return PublicError(503, "rate_limit_enforcement_unavailable")


class TeamRateLimits(BaseModel):
    model_config = ConfigDict(frozen=True)
    rpm: KeyRPM | None
    tpm: KeyTPM | None
    updated_at: AwareDatetime | None

    @classmethod
    def select(cls, cache: UserApiKeyCache | None, binding: Binding) -> "TeamRateLimits":
        updated_at: Final = binding.team_updated_at
        actual: Final = cls(rpm=binding.team_rpm_limit, tpm=binding.team_tpm_limit, updated_at=updated_at)
        if cache is None or updated_at is None:
            return actual
        ttl: Final = get_management_object_ttl(cache)
        if ttl <= 0:
            return actual
        scope: Final = (binding.organization_id, binding.team_id)
        team_entry: Final = f"daswork:team-limits:{scope!r}"
        key_entry: Final = f"daswork:key-team-limits:{(*scope, binding.user_id, binding.token)!r}"
        known_key: Final = cache.get_cache(key_entry, local_only=True, model_type=cls)
        known_team: Final = cache.get_cache(team_entry, local_only=True, model_type=cls)
        if known_key is None:
            cache.set_cache(key_entry, value=actual, local_only=True, model_type=cls, ttl=ttl)
        if known_team is None or known_team.updated_at is None or known_team.updated_at < updated_at:
            cache.set_cache(team_entry, value=actual, local_only=True, model_type=cls, ttl=ttl)
            # The first lookup after a Team change can use the hot Key's original limits once.
            return known_key if known_key is not None else actual
        return actual


async def request_rpm_headers(
    ledger: Ledger,
    request: Request,
    admitted: ResponsesAdmission | Reservation,
    call_id: str,
    initial_model: object,
    rate_limiter: PROXY_MaxParallelRequestsHandler_v3 | None,
    team_limit: KeyRPM | None,
) -> Mapping[str, str]:
    binding: Final = admitted.binding
    limits: Final = tuple(
        (scope, identity, limit)
        for scope, identity, limit in (
            ("api_key", binding.token, binding.rpm_limit),
            ("user", binding.user_id, binding.user_rpm_limit),
            ("team", binding.team_id, team_limit),
        )
        if limit is not None
    )
    if not limits:
        return {}
    if rate_limiter is None:
        raise rate_limit_unavailable(call_id)
    descriptors: Final = tuple(
        RateLimitDescriptor(key=scope, value=identity, rate_limit={"requests_per_unit": limit})
        for scope, identity, limit in limits
    )
    try:
        with anyio.fail_after(2):
            result: Final = await rate_limiter.should_rate_limit(descriptors, require_redis=True)
        statuses: Final = checked_counter_statuses(result, limits, "requests")
    except (RateLimitUnverifiableError, TimeoutError) as exc:
        unavailable: Final = rate_limit_unavailable(call_id, exc)
        if isinstance(unavailable, ProxyException) and isinstance(admitted, ResponsesAdmission):
            await ledger.record_responses_auth_failure(
                call_id,
                admitted.started,
                initial_model,
                unavailable,
                presented=binding.token,
                binding=binding,
                request_headers=dict(request.headers),
            )
        raise unavailable from exc
    if result["overall_code"] == "OVER_LIMIT":
        try:
            rate_limiter._handle_rate_limit_error(  # pyright: ignore[reportPrivateUsage]  # share v3's verified rejection format
                result, descriptors, initial_model if isinstance(initial_model, str) else None
            )
        except ProxyRateLimitError as error:
            if not isinstance(admitted, Reservation) or ledger.release(call_id):
                await ledger.record_responses_auth_failure(
                    call_id,
                    admitted.started,
                    initial_model,
                    error,
                    presented=binding.token,
                    binding=binding,
                    request_headers=dict(request.headers),
                )
            response: Final = proxy_exception_from_http_exception(error, dict(error.headers or {}))
            response.message = response.message.replace(binding.token, "[REDACTED]")
            set_responses_error_headers(response, binding, call_id)
            raise response from error
    return rate_limit_status_headers(statuses)


@dataclass(frozen=True, slots=True)
class TokenReservation:
    amount: int
    windows: frozenset[ReservationWindowIdentity]


_SESSION_TPM_SETTLEMENT: Final = ExternalTPMSettlement("api_key,team,user")


class SessionLimitLease:
    def __init__(
        self, limiter: PROXY_MaxParallelRequestsHandler_v3, entry: Reservation, team_tpm: KeyTPM | None
    ) -> None:
        self.limiter = limiter
        self.entry = entry
        self.token_scopes: Final = entry.binding.tpm_scopes(team_tpm)
        self.parallel_acquisition_attempted = False
        self.tokens: TokenReservation | None = None
        self.tokens_finished = False

    async def acquire_parallel(self, ledger: Ledger) -> Mapping[str, str]:
        limit: Final = self.entry.binding.max_parallel_requests
        if limit is None:
            return {}
        descriptor: Final = RateLimitDescriptor(
            key="api_key", value=self.entry.binding.token, rate_limit={"max_parallel_requests": limit}
        )
        self.parallel_acquisition_attempted = True
        with anyio.fail_after(2):
            result: Final = await self.limiter.should_rate_limit(
                (descriptor,), parallel_slot_id=self.entry.call_id, require_redis=True
            )
            statuses: Final = checked_counter_statuses(
                result, (("api_key", self.entry.binding.token, limit),), "max_parallel_requests"
            )
        if result["overall_code"] == "OVER_LIMIT":
            self.parallel_acquisition_attempted = False
        return await checked_limit_headers(statuses, self.limiter, ledger, self.entry)

    async def check_tokens(
        self, ledger: Ledger, data: ResponsesRequest, options: JsonObject
    ) -> tuple[Mapping[str, str], JsonObject]:
        binding: Final = self.entry.binding
        limits: Final = tuple(
            (scope, identity, limit) for scope, identity, limit in self.token_scopes if limit is not None
        )
        if not limits:
            return {}, options
        descriptors: Final = tuple(
            RateLimitDescriptor(key=scope, value=identity, rate_limit={"tokens_per_unit": limit})
            for scope, identity, limit in limits
        )
        reserve_estimate: Final = self.limiter.tpm_reservation_enabled
        if not reserve_estimate and len(limits) == 1:
            with anyio.fail_after(2):
                unreserved: Final = await self.limiter.should_rate_limit(descriptors, require_redis=True)
                unreserved_statuses: Final = checked_counter_statuses(unreserved, limits, "tokens")
            return await checked_limit_headers(unreserved_statuses, self.limiter, ledger, self.entry), options
        request: Final = {
            **options,
            "model": data.model,
            "input": data.input,
            "max_output_tokens": data.max_output_tokens,
        }
        with anyio.fail_after(2):
            amount, cap = (
                await self.limiter.estimate_responses_tpm(
                    request, min(limit for _, _, limit in limits), binding.team_id
                )
                if reserve_estimate
                else (1, None)
            )
            result: Final = await self.limiter.reserve_tpm_tokens(descriptors, amount, require_redis=True)
            statuses: Final = checked_counter_statuses(result, limits, "tokens")
            if reserve_estimate and result["overall_code"] == "OK":
                windows: Final = result.get("reservation_windows", frozenset())
                expected_keys: Final = frozenset(
                    self.limiter.create_rate_limit_keys(scope, identity, "tokens") for scope, identity, _ in limits
                )
                if (
                    len(windows) != len(expected_keys)
                    or frozenset(key for key, _, backend in windows if backend == "redis") != expected_keys
                ):
                    raise RateLimitUnverifiableError()
                self.tokens = TokenReservation(amount, windows)
        adjusted: Final = (
            {**options, "max_output_tokens": cap} if cap is not None and data.max_output_tokens is None else options
        )
        return await checked_limit_headers(statuses, self.limiter, ledger, self.entry), adjusted

    async def finish_tokens(self, usage: ResponseUsage | None, *, failed: bool = False) -> None:
        if self.tokens_finished:
            return
        self.tokens_finished = True
        tokens: Final = self.tokens
        measured: Final = usage.usage if usage is not None and usage.billable else None
        if tokens is None and (failed or measured is None):
            return
        with anyio.CancelScope(shield=True):
            try:
                with anyio.fail_after(2):
                    await self.settle_tokens(tokens, measured, failed=failed)
            except (RateLimitUnverifiableError, TimeoutError) as exc:
                _LOG.warning("checkpoint=tpm_settlement call=%s category=%s", self.entry.call_id, type(exc).__name__)

    async def settle_tokens(self, tokens: TokenReservation | None, usage: Usage | None, *, failed: bool) -> None:
        limiter: Final = self.limiter
        scopes: Final = self.token_scopes
        actual: Final = limiter._get_total_tokens_from_usage(usage, limiter.get_rate_limit_type())  # pyright: ignore[reportPrivateUsage]  # reuse native cached-token and usage rules
        if tokens is not None:
            reserved: Final = tuple((scope, identity) for scope, identity, limit in scopes if limit is not None)
            increments: Final = limiter._build_project_reservation_ops(  # pyright: ignore[reportPrivateUsage]  # reuse native window-bound adjustments
                targets=reserved,
                reserved_scopes=frozenset(reserved),
                actual_tokens=actual,
                reserved_tokens=tokens.amount,
                reservation_window_identities=tokens.windows,
            )
            await limiter._apply_redis_window_guarded_token_increments(  # pyright: ignore[reportPrivateUsage]  # enforce verified Redis accounting for sessions
                increments, require_redis=True, refresh_ttl=failed
            )
        if not failed and actual > 0:
            keys: Final = tuple(
                limiter.create_rate_limit_keys(scope, identity, "tokens")
                for scope, identity, limit in scopes
                if tokens is None or limit is None
            )
            if keys:
                await limiter.increment_redis_token_counters(keys, actual)

    async def release_parallel(self) -> None:
        if not self.parallel_acquisition_attempted:
            return
        self.parallel_acquisition_attempted = False
        with anyio.CancelScope(shield=True):
            try:
                with anyio.fail_after(2):
                    await self.limiter.release_key_parallel_slot(self.entry.binding.token, self.entry.call_id)
            except (RateLimitUnverifiableError, TimeoutError) as exc:
                _LOG.warning(
                    "checkpoint=key_parallel_release call=%s category=%s", self.entry.call_id, type(exc).__name__
                )


def advertise_response(response: JsonObject, seal: Callable[[str], str]) -> JsonObject:
    response_id: Final = response.get("id")
    return {**response, "id": seal(response_id)} if isinstance(response_id, str) and response_id else response


def response_log_id(response_id: object) -> str | None:
    # Response IDs have their own namespace. Keep the log key within the read contract and PostgreSQL index limit.
    if (
        isinstance(response_id, str)
        and response_id.startswith("resp_")
        and len(response_id) <= 2048
        and response_id.isascii()
        and response_id.isprintable()
    ):
        return response_id
    return None


def advertise_event(wire: str, event: ProviderEvent, seal: Callable[[str], str]) -> JsonObject | None:
    if event.response is not None:
        return {**_JSON.validate_json(wire), "response": dict(advertise_response(event.response, seal))}
    if event.id and event.id.startswith("resp_"):
        return advertise_response(_JSON.validate_json(wire), seal)
    return None


def accepted_stream_response(stream: AsyncIterator[object]) -> httpx.Response | None:
    if not isinstance(stream, BaseResponsesAPIStreamingIterator):
        return None
    response: Final[object] = attribute_or_none(stream, "response")
    if not isinstance(response, httpx.Response) or response.status_code != 200:
        return None
    content_type: Final[object] = response.headers.get("content-type")  # pyright: ignore[reportAny]  # HTTPX also types generic mapping defaults here
    return (
        response
        if isinstance(content_type, str) and content_type.partition(";")[0].strip().lower() == "text/event-stream"
        else None
    )


def stream_interrupted(error: Exception) -> bool:
    original: Final = error.original_exception if isinstance(error, MidStreamFallbackError) else error
    return isinstance(
        original, (StopAsyncIteration, APIConnectionError, httpx.ReadError, httpx.RemoteProtocolError)
    ) and not isinstance(original, APITimeoutError)


def accepted_stream_ended(error: Exception, stream: AsyncIterator[object]) -> bool:
    return stream_interrupted(error) and accepted_stream_response(stream) is not None


def unbilled_stream_input(response: httpx.Response, deployment: Deployment, call_id: str) -> ResponseUsage | None:
    try:
        request: Final = response.request
        if request.method != "POST":
            return None
        sent: Final = _JSON.validate_json(request.content)
        sent_input: Final = sent.get("input")
        sent_model: Final = sent.get("model")
        if sent.get("stream") is not True or not isinstance(sent_model, str) or not isinstance(sent_input, str):
            return None
        prompt: Final = token_counter(
            model=usage_tokenizer_model(sent_model, deployment.pricing.get("base_model")),
            messages=[{"role": "user", "content": sent_input}],
            count_response_tokens=False,
        )
    except Exception as exc:  # noqa: BLE001  # counting must preserve the original provider failure
        _LOG.warning("checkpoint=stream_failure_usage call=%s category=%s", call_id, type(exc).__name__)
        return None
    return ResponseUsage(Usage(prompt_tokens=prompt, completion_tokens=0, total_tokens=prompt), billable=False)


def stream_event(event: object) -> tuple[str, ProviderEvent]:
    if not isinstance(event, BaseModel):
        raise PublicError(502, "invalid_provider_event")
    wire: Final = event.model_dump_json(exclude_none=True)
    return wire, ProviderEvent.model_validate_json(wire)


def response_cache_hit(result: object) -> ResponseCacheRecord | None:
    hidden: Final = get_hidden_params(result)
    if hidden is None or hidden.get("cache_hit") is not True:
        return None
    key: Final = hidden.get("cache_key")
    # PostgreSQL jsonb cannot store a NUL in the cache key.
    return ResponseCacheRecord(key if isinstance(key, str) and "\x00" not in key else None, True)


def scope_response_cache(options: Mapping[str, object], binding: Binding) -> Mapping[str, object]:
    native_cache: Final = litellm.cache
    controls: Final = as_str_mapping(options.get("cache", {}))
    if native_cache is None or controls is None:
        return options
    metadata: Final = as_str_mapping(options.get("metadata")) or {}
    namespace: Final = controls.get("namespace") or metadata.get("redis_namespace") or native_cache.namespace
    identity: Final = (binding.organization_id, binding.user_id, binding.team_id, str(namespace or ""))
    scoped_namespace: Final = "dw-responses-v1-" + sha256(dumps(identity).encode()).hexdigest()
    return {**options, "cache": {**controls, "namespace": scoped_namespace}}


def cache_log_record(fields: Mapping[str, object], call_id: str) -> ResponseCacheRecord | None:
    params: Final = fields.get("litellm_params")
    try:
        # The native key builder may set a preset key. Leave the live request and cache writer alone.
        kwargs: Final = (
            {**fields, "litellm_params": dict(_OBJECT_METADATA.validate_python(params))}
            if params is not None
            else fields
        )
        response_cache: Final = litellm.cache
        key: Final = "Cache OFF" if response_cache is None else response_cache.get_cache_key(**kwargs)
    except (AttributeError, TypeError, ValueError) as exc:
        _LOG.warning("checkpoint=cache_log_key call=%s category=%s", call_id, type(exc).__name__)
        return None
    return ResponseCacheRecord(key, False) if "\x00" not in key else None


def stream_log_error_code(value: object, fallback: str) -> str:
    if not isinstance(value, (str, int)) or isinstance(value, bool):
        return fallback
    code: Final = str(value)
    if code in ("", "None") or not code.isprintable():
        return fallback
    return redact_internal_details_from_client_message(code)


async def events(
    ledger: Ledger,
    source: "ResponseStream",
    lease: SessionLimitLease | None,
    web_search_options: WebSearchOptions | None,
    *,
    refresh_pricing: bool,
) -> AsyncGenerator[str, None]:
    from litellm.proxy.proxy_server import OPENAI_STREAM_DONE_FRAME, format_streaming_sse_chunk

    attempt: Final = source.attempt
    entry: Final = attempt.entry
    requested_tier: Final = source.requested_tier
    state: Final = ResponsesStreamErrorState()
    enabled: Final = ledger.response_ids.enabled
    seal: Final = cache(partial(ledger.response_ids.seal, user_id=entry.binding.user_id, team_id=entry.binding.team_id))
    started = False  # rebind-ok: once a frame is sent, subsequent errors must be sent in-band
    settlement_attempted = False  # rebind-ok: teardown bills only streams without a settlement attempt
    successful_usage: ResponseUsage | None = None  # rebind-ok: reconcile after relaying the terminal event

    def capture(call_id: str, response: ResponsesAPIResponse) -> None:
        if call_id == entry.call_id and source.completed_usage is None:
            source.completed_usage = settled_response_usage(
                response,
                requested_tier,
                source.deployment,
                web_search_options,
                refresh_pricing=refresh_pricing,
                cache_hit=response_cache_hit(source.stream) is not None,
            )

    async def settle_terminal(
        data: ProviderEvent, settlement: tuple[ResponseUsage | None, str | None, Deployment]
    ) -> None:
        nonlocal settlement_attempted, successful_usage
        usage, error_code, billable_deployment = settlement
        settlement_attempted = True  # rebind-ok: teardown must never submit the terminal twice
        successful_usage = usage if error_code is None else None  # rebind-ok: reconcile the accepted terminal
        await settled(
            ledger,
            entry,
            usage,
            error_code=error_code,
            lease=lease if error_code else None,
            deployment=source.origin or billable_deployment,
            pricing_deployment=billable_deployment,
            prior_stream_attempts=source.prior_attempts,
            request_id=response_log_id(data.response.get("id"))
            if data.response is not None and data.type in ("response.completed", "response.incomplete")
            else None,
            response_cache=attempt.spend_cache(source.stream) if error_code is None else attempt.failed_spend_cache(),
        )

    def mark_settlement_attempted() -> None:
        nonlocal settlement_attempted
        settlement_attempted = True  # rebind-ok: teardown must not duplicate an accepted finish

    try:
        while True:
            try:
                observer = observe_completed_responses.set(capture)
                error_observer = observe_responses_stream_error.set(source.observe_error)
                send_observer = before_responses_provider_send.set(attempt.stream_guard)
                logging_observer = observe_responses_logging.set(attempt.capture_logging)
                try:
                    event = await anext(source.iterator)
                finally:
                    observe_responses_logging.reset(logging_observer)
                    before_responses_provider_send.reset(send_observer)
                    observe_responses_stream_error.reset(error_observer)
                    observe_completed_responses.reset(observer)
                await source.authorize_cached_fallback()
                event = source.public_event(event)
                wire, data = stream_event(event)
                settlement = data.settlement(
                    requested_tier, source.completed_usage, source.deployment, refresh_pricing=refresh_pricing
                )
                if settlement is not None and source.prior_attempts:
                    event = source.public_terminal(event)
                    wire, data = stream_event(event)
                public_event = advertise_event(wire, data, seal) if enabled else None
                public_wire = wire if public_event is None else _JSON_OBJECT.dump_json(public_event).decode()
                state.observe_chunk(event if public_event is None else public_event)
            except Exception as exc:  # noqa: BLE001  # the upstream iterator must close an already started response in-band
                error, native_response = await settle_stream_failure(
                    ledger, source, lease, exc, mark_settlement_attempted, started=started
                )
                if not started and not source.can_start_failure_stream(exc, native_response):
                    yield format_streaming_sse_chunk(stream_error_payload(error))
                    return
                if frame := source.failure_frame(state, exc, error, native_response, seal if enabled else None):
                    yield frame
                break
            if settlement is not None:
                await settle_terminal(data, settlement)
            started = True
            frame = format_streaming_sse_chunk(public_wire)
            state.mark_emitted(frame)
            source.observe_output(event)
            yield frame
            if settlement is not None:
                break
        yield OPENAI_STREAM_DONE_FRAME
    finally:
        with anyio.CancelScope(shield=True):
            terminal: Final = (
                await source.buffered_terminal(capture, refresh_pricing=refresh_pricing)
                if started and not settlement_attempted
                else None
            )
            partial_usage: Final = (
                disconnect_usage(source.stream, requested_tier, entry.call_id)
                if source.output_relayed and not settlement_attempted and terminal is None
                else None
            )
            try:
                await source.close()
            finally:
                try:
                    if terminal is not None:
                        await settle_terminal(*terminal)
                    elif not settlement_attempted:
                        await settled(
                            ledger,
                            entry,
                            partial_usage,
                            deployment=source.origin or source.deployment,
                            pricing_deployment=source.deployment,
                            prior_stream_attempts=source.prior_attempts,
                            request_id=response_log_id(state.response_id) if partial_usage is not None else None,
                            response_cache=response_cache_hit(source.stream) if partial_usage is not None else None,
                        )
                except Exception as exc:  # noqa: BLE001  # the streaming response may already be gone
                    _LOG.warning("checkpoint=stream_settlement call=%s category=%s", entry.call_id, type(exc).__name__)
                finally:
                    measured: Final = successful_usage if settlement_attempted else partial_usage
                    await release_stream_limits(lease, source, measured, settlement_attempted=settlement_attempted)


async def release_stream_limits(
    lease: SessionLimitLease | None,
    source: "ResponseStream",
    usage: ResponseUsage | None,
    *,
    settlement_attempted: bool,
) -> None:
    if lease is None:
        return
    try:
        await lease.finish_tokens(
            source.token_usage(usage),
            failed=not settlement_attempted and usage is None and not source.prior_attempts,
        )
    finally:
        await lease.release_parallel()


async def settle_stream_failure(
    ledger: Ledger,
    source: "ResponseStream",
    lease: SessionLimitLease | None,
    exc: Exception,
    mark_attempted: Callable[[], None],
    *,
    started: bool,
) -> tuple[PublicError, httpx.Response | None]:
    attempt: Final = source.attempt
    entry: Final = attempt.entry
    if source.cache_needs_admission and isinstance(exc, PublicError):
        # The rejected replay adds no usage. Settle the work already sent upstream.
        mark_attempted()
        await settled(
            ledger,
            entry,
            None,
            error_code=str(exc.status),
            deployment=source.origin or source.deployment,
            prior_stream_attempts=source.prior_attempts,
        )
        return exc, None
    error: Final = ProviderError(exc, entry.call_id, during_stream=True)
    original: Final = exc.original_exception if isinstance(exc, MidStreamFallbackError) else exc
    provider_reported_failure: Final = source.error_response is not None
    native_response: Final = source.native_failure_response(original, error)
    fallback_code: Final = (
        error.error_code if native_response is None else str(error_status_code(original, error.status))
    )
    provisional: Final = (
        started
        and not source.output_relayed
        and not source.prior_attempts
        and native_response is not None
        and is_responses_read_timeout(exc, response=native_response)
    )
    if provisional:
        usage = await offload_token_count(source.failure_usage)(exc)  # rebind-ok: exclusive async branch
        await checkpoint_if_cancelled()
    else:
        usage = source.failure_usage(exc)  # rebind-ok: exclusive synchronous branch
        mark_attempted()
    await settled(
        ledger,
        entry,
        usage,
        error_code=stream_log_error_code(attribute_or_none(original, "code"), fallback_code)
        if provider_reported_failure
        else fallback_code,
        error_class=type(original).__name__ if native_response is not None else None,
        lease=lease,
        deployment=source.origin or source.deployment,
        pricing_deployment=source.deployment,
        prior_stream_attempts=source.prior_attempts,
        response_cache=attempt.failed_spend_cache() if provider_reported_failure else response_cache_hit(source.stream),
        failure_diagnostic_tags=entry.diagnostic_tags if native_response is not None else (),
        on_accept=mark_attempted if provisional else None,
    )
    if provisional:
        await checkpoint_if_cancelled()
    return error, native_response


def disconnect_usage(stream: AsyncIterator[object], requested_tier: object, call_id: str) -> ResponseUsage | None:
    try:
        partial: Final = partial_responses_incomplete_event_on_disconnect(stream)
        if partial is None or partial.response.usage is None:
            _LOG.warning("checkpoint=stream_partial_usage call=%s category=usage_unavailable", call_id)
            return None
        return response_usage(partial.response.usage, partial.response, requested_tier)
    except Exception as exc:  # noqa: BLE001  # disconnect cleanup must proceed even when usage cannot be normalized
        _LOG.warning("checkpoint=stream_partial_usage call=%s category=%s", call_id, type(exc).__name__)
        return None


class ResponseStream:
    def __init__(
        self,
        stream: AsyncIterator[object],
        attempt: "ResponseDispatch",
        requested_tier: object,
    ) -> None:
        self.stream = attempt.opened_stream or stream
        self.iterator: AsyncIterator[object] = stream
        self.attempt: Final = attempt
        self.requested_tier: Final = requested_tier
        self.deployment = attempt.actual
        self.logging = attempt.logging
        self.origin: Deployment | None = None
        self.prior_attempts: tuple[FailedAttemptCharge, ...] = ()
        self.pending_rate_cut: tuple[Deployment, ResponseUsage | None] | None = None
        self.completed_usage: tuple[ResponseUsage | None, Deployment] | None = None
        self.error_response: httpx.Response | None = None
        self.cache_needs_admission = False
        self.output_relayed = False
        self.tool_call_started = False
        self.closed = False
        self.fallback_attempted = False
        self.fallback_model: str | None = None
        self.model_mismatch_logged = False

    def public_event(self, event: object) -> object:
        from litellm.proxy.proxy_server import (
            _get_streaming_fallback_metadata,  # pyright: ignore[reportPrivateUsage]  # consume native router metadata
            _restamp_streaming_chunk_model,  # pyright: ignore[reportPrivateUsage, reportUnknownVariableType]  # native helper accepts a legacy dict, called below with string keys
        )

        if self.fallback_model is None:
            wrapper_attempted, wrapper_model, _ = _get_streaming_fallback_metadata(self.iterator)
            chunk_attempted, chunk_model, _ = _get_streaming_fallback_metadata(event)
            self.fallback_attempted = self.fallback_attempted or wrapper_attempted or chunk_attempted
            self.fallback_model = chunk_model or wrapper_model
        public, logged = _restamp_streaming_chunk_model(
            chunk=event,
            requested_model_from_client=self.attempt.requested_model,
            request_data={
                **self.attempt.effective_body,
                "litellm_logging_obj": self.logging,
                "litellm_call_id": self.attempt.entry.call_id,
            },
            model_mismatch_logged=self.model_mismatch_logged,
            fallback_was_attempted=self.fallback_attempted,
            fallback_model_from_metadata=self.fallback_model,
        )
        self.model_mismatch_logged = logged
        return public

    async def authorize_cached_fallback(self) -> None:
        if self.cache_needs_admission:
            await self.attempt.authorize_delivery()
            self.cache_needs_admission = False
            self.deployment = self.attempt.selected

    async def http_response(
        self, request: Request, headers: Mapping[str, str], generator: AsyncGenerator[str, None]
    ) -> Response:
        opening_total: Final = headers.get("x-litellm-response-cost")
        initial: Final = provider_response_headers(
            self.attempt, self.deployment, self.logging, opening_total, response=self.iterator
        )
        opening_headers: Final = {**visible_provider_headers(initial, include_breakdown=False), **headers}

        async def refresh_headers() -> Mapping[str, str]:
            # The first SSE frame fixes the public deployment and its native cost snapshot.
            selected: Final = provider_response_headers(
                self.attempt, self.deployment, self.logging, opening_total, response=self.iterator
            )
            return {**opening_headers, **visible_provider_headers(selected, include_breakdown=True)}

        return await create_response(
            generator,
            media_type="text/event-stream",
            headers=opening_headers,
            request=request,
            refresh_headers=refresh_headers,
            refresh_headers_on_error=False,
        )

    def observe_error(self, response: httpx.Response) -> None:
        self.error_response = response

    def native_failure_response(self, original: Exception | None, error: PublicError) -> httpx.Response | None:
        if not isinstance(original, OpenAIError) or error.category == "provider_authentication_failed":
            return None
        accepted: Final = accepted_stream_response(self.stream)
        if accepted is None:
            return None
        response: Final = self.error_response or (
            accepted if stream_interrupted(original) or is_responses_read_timeout(original, response=accepted) else None
        )
        return response if response is accepted else None

    def can_start_failure_stream(self, error: Exception, native_response: httpx.Response | None) -> bool:
        if self.cache_needs_admission:
            return False
        return (native_response is not None and self.error_response is None) or accepted_stream_ended(
            error, self.stream
        )

    def failure_frame(
        self,
        state: ResponsesStreamErrorState,
        exc: Exception,
        error: PublicError,
        response: httpx.Response | None,
        seal: Callable[[str], str] | None,
    ) -> str | None:
        if seal is not None and state.response_id is None:
            state.response_id = seal(f"resp_{uuid4().hex}")  # rebind-ok: share this stream's public ID
        generic: Final = ProxyException(str(error), error.category, None, error.status)
        if response is None:
            return state.format_failure(generic)
        try:
            request: Final = response.request
        except RuntimeError:
            return state.format_failure(generic)
        sensitive: Final = (*self.attempt.error_sensitive_values, *provider_request_sensitive_values(request))
        return state.format_failure(exc, redact=partial(redact_sensitive_values, sensitive_values=sensitive))

    def failure_usage(self, error: Exception) -> ResponseUsage | None:
        measured: Final = interrupted_usage(self.stream, self.requested_tier)
        if measured is not None or self.output_relayed:
            return measured
        response: Final = accepted_stream_response(self.stream)
        if response is None:
            return None
        # A real read timeout on an accepted Responses stream has already sent the input.
        timeout: Final = responses_transport_failure(error)
        if isinstance(timeout, httpx.ReadTimeout) and provider_status(error) == 408:
            return wire_failure_usage(timeout.request, self.deployment, self.attempt.entry.call_id, billable=True)
        if response is not self.error_response and not stream_interrupted(error):
            return None
        return unbilled_stream_input(response, self.deployment, self.attempt.entry.call_id)

    def token_usage(self, current: ResponseUsage | None) -> ResponseUsage | None:
        if not self.prior_attempts:
            return current
        return ResponseUsage(
            combined_attempt_usage(self.prior_attempts, current if current and current.billable else None)
        )

    def public_terminal(self, event: object) -> object:
        if not isinstance(event, (ResponseCompletedEvent, ResponseIncompleteEvent, ResponseFailedEvent)):
            return event
        usage: Final = combined_attempt_usage(self.prior_attempts, None)
        public: Final = event.model_copy(update={"response": event.response.model_copy()})
        PythonCore._combine_responses_fallback_usage(  # pyright: ignore[reportPrivateUsage]  # native public usage semantics
            public,
            ResponseAPIUsage(
                input_tokens=usage.prompt_tokens,
                output_tokens=usage.completion_tokens,
                total_tokens=usage.total_tokens,
            ),
        )
        return public

    def consider_native_fallback(self, error: Exception, committed: bool) -> bool:
        if self.attempt.entry.previous_response_id is not None:
            return False
        if not committed and accepted_stream_ended(error, self.stream):
            return True
        if not isinstance(error, MidStreamFallbackError):
            return False
        original: Final = error.original_exception
        if not isinstance(original, Exception) or not vendor_rate_limited(original):
            return False
        if (
            self.error_response is None
            or self.error_response is not accepted_stream_response(self.stream)
            or self.tool_call_started
            or error.emitted_disqualifying_content
        ):
            return False
        self.pending_rate_cut = self.deployment, interrupted_usage(self.stream, self.requested_tier)
        return True

    def open_native_stream(self, stream: AsyncIterator[object]) -> None:
        if self.pending_rate_cut is not None:
            cut, usage = self.pending_rate_cut
            self.origin = self.origin or cut
            if usage is not None and usage.billable:
                self.prior_attempts = (*self.prior_attempts, FailedAttemptCharge(cut, usage))
            self.pending_rate_cut = None
        self.stream = stream
        self.deployment = self.attempt.actual
        self.logging = self.attempt.logging
        self.completed_usage = None
        self.error_response = None
        # A new native stream can be a cached fallback with no transport check.
        self.cache_needs_admission = response_cache_hit(stream) is not None
        self.output_relayed = False
        self.tool_call_started = False

    def observe_output(self, event: object) -> None:
        kind: Final = attribute_or_none(event, "type")
        if not isinstance(kind, str):
            return
        delta: Final = attribute_or_none(event, "delta")
        if kind in _OUTPUT_DELTAS and isinstance(delta, str) and delta:
            self.output_relayed = True
        if kind in (ResponsesAPIStreamEvents.OUTPUT_ITEM_ADDED, ResponsesAPIStreamEvents.OUTPUT_ITEM_DONE):
            item_type: Final = attribute_or_none(attribute_or_none(event, "item"), "type")
            if isinstance(item_type, str) and item_type in _CLIENT_RUN_TOOL_CALL_ITEM_TYPES:
                self.tool_call_started = True
        if kind in _CLIENT_RUN_TOOL_ARGUMENTS_DELTA_EVENTS:
            self.tool_call_started = True

    async def buffered_terminal(
        self, capture: Callable[[str, ResponsesAPIResponse], None], *, refresh_pricing: bool
    ) -> tuple[ProviderEvent, tuple[ResponseUsage | None, str | None, Deployment]] | None:
        if self.cache_needs_admission or not isinstance(self.stream, ResponsesAPIStreamingIterator):
            return None
        observer: Final = observe_completed_responses.set(capture)
        try:
            event: Final = await self.stream.terminal_event_on_disconnect()
            if event is not None:
                _, data = stream_event(event)
                settlement: Final = data.settlement(
                    self.requested_tier, self.completed_usage, self.deployment, refresh_pricing=refresh_pricing
                )
                if settlement is not None and settlement[1] is None:
                    return data, settlement
        except Exception as exc:  # noqa: BLE001  # the disconnect still needs cleanup and partial usage
            _LOG.warning(
                "checkpoint=stream_buffered_terminal call=%s category=%s",
                self.attempt.entry.call_id,
                type(exc).__name__,
            )
        finally:
            observe_completed_responses.reset(observer)
        return None

    async def close(self) -> None:
        if self.closed:
            return
        self.closed = True
        self.attempt.active_send = None
        self.attempt.stream_state = None
        closer: Final = attribute_or_none(self.iterator, "aclose")
        if callable(closer):
            try:
                result: Final = closer()
                if isinstance(result, Awaitable):
                    await result
            except Exception as exc:  # noqa: BLE001  # close failure still needs settlement
                _LOG.warning(
                    "checkpoint=stream_close call=%s category=%s", self.attempt.entry.call_id, type(exc).__name__
                )


def responses_provider_fields(body: JsonObject) -> JsonObject:
    # The Router supplies the model. Native caching preserves the order of the other request fields.
    return {name: value for name, value in body.items() if name in _RESPONSES_PROVIDER_FIELDS}


def parse_responses_request(
    raw: object, headers: tuple[tuple[str, str], ...]
) -> tuple[ResponsesOptions, JsonObject, JsonObject]:
    try:
        body: Final = _JSON.validate_python(raw)
        model: Final = body.get("model")
        schema: Final = ResponsesRequest if isinstance(model, str) and model else ResponsesOptions
        data: Final = schema.model_validate(body)
        reject_attribution(body, headers)
        provider_metadata: Final = _PROVIDER_METADATA.validate_python(body.get("metadata"), strict=True)
        client_metadata: Final = _CLIENT_METADATA.validate_python(body.get("client_metadata"), strict=True)
    except ValidationError as exc:
        raise PublicError(400, "invalid_responses_request") from exc
    if data.background:
        raise PublicError(400, "background_not_allowed")
    client_keys_to_check: Final = (client_metadata or {}).keys() - {"session_id"}
    metadata_keys: Final = (provider_metadata or {}).keys() | client_keys_to_check
    if any(name.startswith("user_api_key_") or name in _INTERNAL_REQUEST_METADATA for name in metadata_keys):
        raise PublicError(400, "unsupported_responses_metadata")
    if any(
        name
        not in _RESPONSES_PROVIDER_FIELDS | _TIMEOUT_OPTIONS | {"model", "background", "client_metadata", "guardrails"}
        for name in body
    ):
        raise PublicError(400, "unsupported_responses_parameter")
    tools: Final = body.get("tools")
    if references_unscoped_responses_input(data.input) or (
        isinstance(tools, list) and any(map(references_unscoped_responses_tool, tools))
    ):
        raise PublicError(400, "unverified_responses_resource", "invalid_request_error")
    return data, responses_provider_fields(body), body


@dataclass(frozen=True, slots=True)
class GuardrailContext:
    auth: UserAPIKeyAuth
    data: Mapping[str, object]
    guardrails: tuple[CustomGuardrail, ...]


@dataclass(frozen=True, slots=True)
class ResponsesHooks:
    logging: ProxyLogging
    callbacks: tuple[CustomLogger, ...]
    guardrails: tuple[CustomGuardrail, ...]

    @classmethod
    def select(cls, proxy_logging: ProxyLogging | None) -> "ResponsesHooks | None":
        if proxy_logging is None:
            return None
        from litellm.proxy.proxy_server import proxy_config

        caps: Final = proxy_logging.callback_capabilities()
        ignored: Final = tuple(PROXY_HOOKS.values())
        callbacks: Final = tuple(
            callback
            for callback in caps.resolved_callbacks
            if isinstance(callback, CustomLogger)
            and (
                isinstance(callback, CustomGuardrail)
                or (
                    proxy_config.is_configured_custom_callback(callback)
                    and not isinstance(callback, ignored)
                    and proxy_logging.has_pre_call_hook(callback)
                )
            )
        )
        guardrails: Final = tuple(callback for callback in callbacks if isinstance(callback, CustomGuardrail))
        return cls(proxy_logging, callbacks, guardrails) if callbacks else None


async def apply_request_hooks(
    hooks: ResponsesHooks,
    request_body: JsonObject,
    path: str,
    binding: Binding,
    call_id: str,
    request: ResponsesOptions,
) -> tuple[JsonObject, GuardrailContext]:
    binding_metadata: Final = binding.metadata.model_dump(mode="json")
    auth: Final = UserAPIKeyAuth(
        api_key=binding.token,
        user_id=binding.user_id,
        team_id=binding.team_id,
        org_id=binding.organization_id,
        request_route=path,
        models=list(binding.models),
        allowed_routes=list(binding.allowed_routes),
        expires=binding.expires,
        blocked=binding.blocked,
        rpm_limit=binding.rpm_limit,
        tpm_limit=binding.tpm_limit,
        team_tpm_limit=binding.team_tpm_limit,
        user_tpm_limit=binding.user_tpm_limit,
        max_parallel_requests=binding.max_parallel_requests,
        metadata=binding_metadata,
    )
    trusted_metadata: Final = {
        "user_api_key_user_id": binding.user_id,
        "user_api_key_team_id": binding.team_id,
        "user_api_key_org_id": binding.organization_id,
        "user_api_key_metadata": binding_metadata,
    }

    async def run_configured_callback(
        callback: CustomLogger, data: Mapping[str, object]
    ) -> dict[str, object]:  # mutable-ok: the native walk adds guardrail bookkeeping
        public_body: Final = checked_hook_edits(guarded_request_body(data, request_body), request_body, call_id)
        edit: Final = await run_configured_request_hook(
            hooks.logging, callback, auth.model_copy(deep=True), deepcopy(dict[str, object](public_body)), call_id
        )
        updated: Final = checked_hook_edits(edit, public_body, call_id)
        retained: Final = {
            key: value for key, value in data.items() if key not in _EDITABLE_HOOK_FIELDS or key in updated
        }
        return retained | {key: value for key, value in updated.items() if key in _EDITABLE_HOOK_FIELDS}

    try:
        guarded: Final = await hooks.logging.run_selected_pre_call_hooks(
            auth.model_copy(deep=True),
            guardrail_request_data_with_streaming(
                {
                    **deepcopy(request_body),
                    "guardrails": list(request.guardrails),
                    "litellm_call_id": call_id,
                    "litellm_metadata": deepcopy(trusted_metadata),
                },
                is_streaming=request.stream,
            ),
            "aresponses",
            hooks.callbacks,
            run_configured_callback,
        )
    except (ConfiguredHookRejection, RequestHookError):
        raise
    except (HTTPException, ProxyException, GuardrailRaisedException, BlockedPiiEntityError) as exc:
        native_error: Final = proxy_exception_from_route_error(exc)
        raise RequestHookError(error_status_code(native_error, 500), native_error.message, call_id) from exc
    except (SensitiveDataRouteException, ModifyResponseException) as exc:
        raise RequestHookError(422, "unsupported_guardrail_action", call_id) from exc
    except Exception as exc:  # noqa: BLE001  # configured callback failures use the public proxy envelope
        _LOG.warning("checkpoint=request_hook call=%s category=%s", call_id, type(exc).__name__)
        raise RequestHookError(
            500, str(exc) if isinstance(exc, ValueError) else "request_hook_failed", call_id
        ) from exc
    updated: Final = checked_hook_edits(guarded_request_body(guarded, request_body), request_body, call_id)
    try:
        invocations: Final = _OBJECT_METADATA.validate_python(guarded.get("litellm_metadata") or {})
    except ValidationError as exc:
        raise RequestHookError(400, "invalid_request_hook_result", call_id) from exc
    return updated, GuardrailContext(
        auth,
        {
            **guarded,
            "litellm_call_id": call_id,
            "litellm_metadata": {**invocations, **trusted_metadata},
        },
        hooks.guardrails,
    )


async def run_configured_request_hook(
    logging: ProxyLogging,
    callback: CustomLogger,
    auth: UserAPIKeyAuth,
    body: dict[str, object],  # mutable-ok: configured callbacks may update their private copy
    call_id: str,
) -> Mapping[str, object]:
    try:
        return await logging.apply_pre_call_callback(callback, auth, body, "aresponses")
    except (SensitiveDataRouteException, ModifyResponseException) as error:
        raise RequestHookError(422, "unsupported_guardrail_action", call_id) from error
    except (GuardrailRaisedException, BlockedPiiEntityError) as error:
        native: Final = proxy_exception_from_route_error(error)
        raise RequestHookError(error_status_code(native, 500), native.message, call_id) from error
    except Exception as error:  # noqa: BLE001  # keep callback failures on the proxy's HTTP and audit paths
        _LOG.warning("checkpoint=request_hook call=%s category=%s", call_id, type(error).__name__)
        raise ConfiguredHookRejection(error) from error


def guarded_request_body(guarded: Mapping[str, object], original: JsonObject) -> Mapping[str, object]:
    metadata: Final = guarded.get("metadata")
    clean_metadata: Final = (
        {
            key: value
            for key, value in _OBJECT_METADATA.validate_python(metadata).items()
            if key not in _GUARDRAIL_BOOKKEEPING
        }
        if isinstance(metadata, dict)
        else metadata
    )
    provider_fields: Final = {
        key: value for key, value in guarded.items() if key not in _GUARDRAIL_REQUEST_FIELDS and key != "metadata"
    }
    original_selection: Final = {"guardrails": original["guardrails"]} if "guardrails" in original else {}
    provider_metadata: Final = (
        {"metadata": clean_metadata} if "metadata" in guarded and (clean_metadata or "metadata" in original) else {}
    )
    return {**provider_fields, **original_selection, **provider_metadata}


def checked_hook_edits(result: Mapping[str, object], request_body: JsonObject, call_id: str) -> JsonObject:
    try:
        updated: Final = _JSON.validate_python(result)
    except ValidationError as exc:
        raise RequestHookError(400, "invalid_request_hook_result", call_id) from exc
    if {key: value for key, value in updated.items() if key not in _EDITABLE_HOOK_FIELDS} != {
        key: value for key, value in request_body.items() if key not in _EDITABLE_HOOK_FIELDS
    }:
        raise RequestHookError(400, "unsupported_request_hook_edit", call_id)
    provider_input: Final = updated.get("input")
    if provider_input != request_body.get("input") and references_unscoped_responses_input(provider_input):
        raise RequestHookError(400, "unverified_responses_resource", call_id)
    instructions: Final = updated.get("instructions")
    if (
        instructions != request_body.get("instructions")
        and instructions is not None
        and not isinstance(instructions, str)
    ):
        raise RequestHookError(400, "invalid_request_hook_result", call_id)
    return updated


async def prepare_hook_request(
    body: JsonObject,
    updated: JsonObject,
    path: str,
    ledger: Ledger,
    entry: Reservation,
    data: ResponsesRequest,
) -> tuple[ResponsesRequest, JsonObject, Reservation]:
    try:
        raise_if_required_body_param_missing("aresponses", updated, None)
        require_responses_model(updated, entry.call_id)
        updated_options: Final = responses_provider_fields(updated)
        if updated != body:
            updated_data: Final = ResponsesRequest.model_validate(updated)
            return (
                updated_data,
                updated_options,
                await ledger.extend(
                    entry,
                    estimate_input(updated_data.input, updated_options),
                    updated_data.max_output_tokens,
                    path,
                    model=updated_data.model,
                ),
            )
    except PublicError as exc:
        if isinstance(exc, (BudgetExceededError, RequestHookError)):
            raise
        raise RequestHookError(exc.status, str(exc), entry.call_id) from exc
    except ValidationError as exc:
        raise RequestHookError(400, "invalid_request_hook_result", entry.call_id) from exc
    return data, updated_options, entry


def set_responses_error_headers(error: ProxyException, binding: Binding, call_id: str) -> None:
    from litellm.proxy import proxy_server

    error.headers.update(
        _RESPONSE_HEADERS.validate_python(
            ProxyBaseLLMRequestProcessing.get_custom_headers(  # pyright: ignore[reportUnknownMemberType]  # the proxy result is validated
                user_api_key_dict=UserAPIKeyAuth(rpm_limit=binding.rpm_limit, tpm_limit=binding.tpm_limit),
                call_id=call_id,
                version=proxy_server.version,
                response_cost=0,
                request_data=None,
            )
        )
    )


def require_responses_model(body: JsonObject, call_id: str) -> None:
    route: Final = ROUTE_ENDPOINT_MAPPING["aresponses"]
    if "model" not in body:
        raise ProxyMissingRequiredParamError(route, "model")
    model: Final = body["model"]
    if model is None or model == "":
        raise ProxyModelNotFoundError(route, str(model))
    check_request_model_type(model, call_id=call_id)


async def prepare_unrouted_responses(
    body: JsonObject,
    data: ResponsesOptions,
    request: Request,
    ledger: Ledger,
    presented: str,
    call_id: str,
    hooks: ResponsesHooks | None,
    selected: object,
    rate_limiter: PROXY_MaxParallelRequestsHandler_v3 | None,
    cache: UserApiKeyCache | None,
) -> tuple[
    ResponsesRequest, JsonObject, GuardrailContext | None, ResponsesAdmission, Mapping[str, str], TeamRateLimits
]:
    model: Final = body.get("model")
    path: Final = request.url.path
    early: Final = await ledger.authorize_unrouted_responses(presented, model, path, call_id)
    try:
        check_request_model_type(model, call_id=call_id)
    except ProxyException as error:
        await ledger.record_responses_auth_failure(
            call_id, early.started, model, error, presented=presented, binding=early.binding
        )
        raise
    limits: Final = TeamRateLimits.select(cache, early.binding)
    pending: Final = {**body, "model": _JSON_OBJECT.validate_python({"model": selected})["model"]}
    try:
        effective, context = (
            await apply_request_hooks(hooks, pending, path, early.binding, call_id, data)
            if hooks is not None
            else (pending, None)
        )
    except ConfiguredHookRejection as rejection:
        await ledger.record_responses_auth_failure(
            call_id,
            early.started,
            pending.get("model"),
            rejection.original,
            presented=presented,
            binding=early.binding,
            request_headers=dict(request.headers),
            configured_hook=True,
        )
        raise rejection.response(early.binding, call_id) from rejection
    rpm_headers: Final = await request_rpm_headers(ledger, request, early, call_id, selected, rate_limiter, limits.rpm)
    try:
        raise_if_required_body_param_missing("aresponses", effective, None)
        require_responses_model(effective, call_id)
    except (ProxyException, ProxyModelNotFoundError) as error:
        await ledger.record_responses_auth_failure(
            call_id,
            early.started,
            effective.get("model"),
            error,
            presented=presented,
            binding=early.binding,
            request_headers=dict(request.headers),
        )
        if isinstance(error, ProxyMissingRequiredParamError):
            set_responses_error_headers(error, early.binding, call_id)
        raise
    return ResponsesRequest.model_validate(effective), effective, context, early, rpm_headers, limits


async def responses(
    request: Request,
    raw: Mapping[str, object],
    ledger: Ledger,
    admission: Admission,
    presented: str,
    call_id: str,
    rate_limiter: PROXY_MaxParallelRequestsHandler_v3 | None,
    proxy_logging: ProxyLogging | None,
) -> Response:
    from litellm.proxy import proxy_server

    hooks: Final = ResponsesHooks.select(proxy_logging)
    cache: Final = proxy_logging.user_api_key_cache if proxy_logging is not None else None
    path: Final = request.url.path
    model: Final = raw.get("model")
    if hooks is None and isinstance(model, str) and model:
        try:
            raise_if_required_body_param_missing("aresponses", raw, None)
        except ProxyMissingRequiredParamError as error:
            admitted: Final = await ledger.authorize_missing_responses_input(presented, raw, path, call_id)
            limits: Final = TeamRateLimits.select(cache, admitted.binding)
            await request_rpm_headers(ledger, request, admitted, call_id, model, rate_limiter, limits.rpm)
            await ledger.record_responses_auth_failure(
                call_id,
                admitted.started,
                model,
                error,
                presented=presented,
                binding=admitted.binding,
                request_headers=dict(request.headers),
            )
            set_responses_error_headers(error, admitted.binding, call_id)
            raise
    parsed, options, body = parse_responses_request(raw, tuple(request.headers.items()))
    cli_model: Final = _OBJECT.validate_python(
        proxy_server.user_model  # pyright: ignore[reportUnknownMemberType]  # native proxy populates this CLI option
    )
    selected: Final = resolve_inference_model(
        model, proxy_server.general_settings_view(), cli_model if isinstance(cli_model, str) else None
    )
    data, effective_body, early_context, early_admission, early_rpm_headers, early_limits = (
        (parsed, body, None, None, None, None)
        if isinstance(parsed, ResponsesRequest) and selected == parsed.model
        else await prepare_unrouted_responses(
            body, parsed, request, ledger, presented, call_id, hooks, selected, rate_limiter, cache
        )
    )
    initial_options: Final = options if effective_body is body else responses_provider_fields(effective_body)
    diagnostic_tags: Final = tuple(
        StandardLoggingPayloadSetup.get_request_tags(
            {}, {"headers": redact_credential_headers(clean_headers(request.headers))}
        )
    )
    original: Final = await ledger.reserve(
        presented,
        data.model,
        path,
        call_id,
        estimate_input(data.input, initial_options),
        data.max_output_tokens,
        previous_response_id=data.previous_response_id,
        ordered=True,
        missing_input_body=effective_body if data.input is None else None,
        early_admission=early_admission,
        request_headers=dict(request.headers) if early_admission is not None else None,
        diagnostic_tags=diagnostic_tags,
    )
    lease: SessionLimitLease | None = None  # rebind-ok: the lease uses the deployment selected after request hooks
    try:
        display_spend: Final = (
            response_key_spend(cache, original.binding) if cache is not None else original.binding.key_spend
        )
        team_limits: Final = (
            early_limits if early_limits is not None else TeamRateLimits.select(cache, original.binding)
        )
        updated, guardrail_context = (
            await apply_request_hooks(hooks, effective_body, path, original.binding, call_id, data)
            if hooks is not None and early_admission is None
            else (None, early_context)
        )
        rpm_headers: Final = (
            await request_rpm_headers(ledger, request, original, call_id, data.model, rate_limiter, team_limits.rpm)
            if early_rpm_headers is None
            else early_rpm_headers
        )
        effective_data, effective_options, entry = (
            await prepare_hook_request(effective_body, updated, path, ledger, original, data)
            if updated is not None
            else (data, initial_options, original)
        )
        lease = (  # rebind-ok: acquire limits for the deployment selected by the hook
            SessionLimitLease(rate_limiter, entry, team_limits.tpm) if rate_limiter is not None else None
        )
        headers, provider_options = await response_limits(
            ledger, entry, effective_data, effective_options, rpm_headers, lease, team_limits.tpm
        )
    except ConfiguredHookRejection as rejection:
        if ledger.release(original.call_id):
            await ledger.record_responses_auth_failure(
                original.call_id,
                original.started,
                data.model,
                rejection.original,
                presented=presented,
                binding=original.binding,
                request_headers=dict(request.headers),
                configured_hook=True,
            )
        raise rejection.response(original.binding, original.call_id) from rejection
    except BaseException as exc:
        try:
            if isinstance(exc, BudgetExceededError):
                await ledger.finish_budget_denial(original)
            elif isinstance(exc, (ProxyException, ProxyModelNotFoundError)):
                if ledger.release(original.call_id):
                    await ledger.record_responses_auth_failure(
                        original.call_id,
                        original.started,
                        None
                        if isinstance(exc, ProxyMissingRequiredParamError) and exc.param == "model"
                        else data.model,
                        exc,
                        presented=presented,
                        binding=original.binding,
                        request_headers=dict(request.headers),
                    )
                if isinstance(exc, ProxyMissingRequiredParamError):
                    set_responses_error_headers(exc, original.binding, original.call_id)
            else:
                await settled(
                    ledger,
                    original,
                    None,
                    error_code=str(exc.status) if isinstance(exc, RequestHookError) else None,
                    lease=lease,
                )
        finally:
            if lease is not None:
                await lease.release_parallel()
        raise
    try:
        response: Final = await dispatch(
            request,
            ledger,
            entry,
            effective_data,
            updated if updated is not None else effective_body,
            provider_options,
            headers,
            lease,
            proxy_logging,
            guardrail_context,
            partial(admission.check, presented, call_id),
            display_spend=display_spend,
            requested_model=model if isinstance(model, str) else data.model,
        )
    except BaseException:
        if lease is not None:
            await lease.release_parallel()
        raise
    if lease is not None and not isinstance(response, StreamingResponse):
        await lease.release_parallel()
    return response


async def response_limits(
    ledger: Ledger,
    entry: Reservation,
    data: ResponsesRequest,
    options: JsonObject,
    rpm_headers: Mapping[str, str],
    lease: SessionLimitLease | None,
    team_tpm: KeyTPM | None,
) -> tuple[Mapping[str, str], JsonObject]:
    if lease is None:
        if entry.binding.max_parallel_requests is not None or any(
            limit is not None for _, _, limit in entry.binding.tpm_scopes(team_tpm)
        ):
            raise rate_limit_unavailable(entry.call_id)
        return rpm_headers, options
    try:
        parallel_headers: Final = await lease.acquire_parallel(ledger)
        token_headers, provider_options = await lease.check_tokens(ledger, data, options)
    except (RateLimitUnverifiableError, TimeoutError) as exc:
        raise rate_limit_unavailable(entry.call_id, exc) from exc
    if data.stream:
        # The native Responses stream omits successful Team request and token limits.
        return {
            **{name: value for name, value in rpm_headers.items() if not name.startswith("x-ratelimit-team-")},
            **parallel_headers,
        }, provider_options
    return {**rpm_headers, **parallel_headers, **token_headers}, provider_options


def cache_request_error(error: Exception, options: JsonObject, call_id: str) -> ProxyException | None:
    if "cache" not in options or isinstance(options["cache"], dict):
        return None
    malformed: Final = next(
        (
            cause
            for cause in exception_chain(error)
            if isinstance(cause, AttributeError) and cause.name == "get" and cause.obj is options["cache"]
        ),
        None,
    )
    if malformed is None:
        return None
    return ProxyException(
        message=f"Invalid request format: {malformed}",
        type="invalid_request_error",
        param=None,
        code=400,
        headers={LITELLM_CALL_ID_HEADER: call_id, "x-litellm-response-cost": "0"},
    )


def settled_cost_header(headers: Mapping[str, str], result: object, amount: Decimal | None) -> Mapping[str, str]:
    header: Final = "x-litellm-response-cost"
    if amount is None or header in headers:
        return {}
    hidden: Final = get_hidden_params(result)
    native: Final = finite_cost(hidden.get("response_cost")) if hidden is not None else None
    if native is None and not amount:
        return {}
    value: Final = native if native is not None and Decimal(format(native, ".15g")) == amount else float(amount)
    return {header: str(value)}


def safe_provider_headers(headers: Mapping[str, str]) -> Mapping[str, str]:
    return {
        name: cleaned
        for name, value in headers.items()
        if name not in UNSAFE_PROXY_RESPONSE_HEADERS
        and (source_name := name.removeprefix("llm_provider-")) not in {"cookie", "set-cookie"}
        and not _is_credential_header(source_name)
        and _encodes_as_latin1(cleaned := redact_internal_details_from_client_message(value))
        and "\r" not in cleaned
        and "\n" not in cleaned
    }


def provider_error_headers(error: Exception, attempt: "ResponseDispatch") -> Mapping[str, str]:
    transport: Final = responses_transport_failure(error)
    if isinstance(error, CallerCredentialAuthenticationError) or not (
        isinstance(transport, httpx.HTTPStatusError) or is_responses_read_timeout(error)
    ):
        return {}
    forwarded: Final = (
        _RESPONSE_HEADERS.validate_python(get_response_headers(dict(transport.response.headers)))
        if isinstance(transport, httpx.HTTPStatusError)
        else {}
    )
    logging_obj: Final = attempt.logging
    cost: Final = (
        logging_obj.finalized_cost if logging_obj is not None and isinstance(transport, httpx.HTTPStatusError) else None
    )
    timeout: Final = attribute_or_none(error, "timeout")
    proxy_headers: Final = provider_response_headers(
        attempt,
        attempt.actual,
        logging_obj,
        cost.amount if cost is not None else 0,
        timeout=timeout if isinstance(timeout, (int, float, httpx.Timeout)) else None,
    )
    return {**safe_provider_headers(forwarded), **proxy_headers}


def response_key_spend(cache: UserApiKeyCache, binding: Binding) -> float:
    """Match native header visibility without caching authorization or budget inputs."""
    ttl: Final = get_management_object_ttl(cache)
    if ttl <= 0:
        return binding.key_spend
    # Separate from native authentication entries. Rebinding a Key starts a new display snapshot.
    scope: Final = (binding.token, binding.organization_id, binding.team_id, binding.user_id)
    key: Final = f"daswork:response-key-spend:{scope!r}"
    raw: Final[object] = cache.get_cache(key=key, local_only=True)  # pyright: ignore[reportAny]  # validate the native untyped cache result below
    cached: Final = finite_cost(raw)
    if cached is not None:
        return cached
    cache.set_cache(key=key, value=binding.key_spend, local_only=True, ttl=ttl)
    return binding.key_spend


def provider_response_headers(
    attempt: "ResponseDispatch",
    deployment: Deployment,
    logging_obj: Logging | None,
    response_cost: float | str | None,
    *,
    timeout: float | httpx.Timeout | None = None,
    response: object = None,
) -> Mapping[str, str]:
    from litellm.proxy import proxy_server

    entry: Final = attempt.entry
    binding: Final = entry.binding
    hidden: Final = get_hidden_params(response)
    additional: Final = (as_str_mapping(hidden.get("additional_headers")) if hidden is not None else None) or {}
    routing: Final = {
        name: str(value)
        for name, value in additional.items()
        if name in _ROUTING_RESPONSE_HEADERS and isinstance(value, (str, int)) and not isinstance(value, bool)
    }
    provider: Final = {
        name: value
        for name, value in additional.items()
        if name in _PROVIDER_RESPONSE_HEADERS and isinstance(value, str)
    }
    native: Final = _RESPONSE_HEADERS.validate_python(
        ProxyBaseLLMRequestProcessing.get_custom_headers(  # pyright: ignore[reportUnknownMemberType]  # validate the native header map
            user_api_key_dict=UserAPIKeyAuth(
                spend=attempt.display_spend, rpm_limit=binding.rpm_limit, tpm_limit=binding.tpm_limit
            ),
            call_id=entry.call_id,
            model_id=deployment.model_id,
            version=proxy_server.version,
            response_cost=response_cost,
            hidden_params=hidden,
            request_data=None,
            timeout=timeout,
            litellm_logging_obj=logging_obj,
            read_timing_from_logging_obj=response is not None,
        )
    )
    return {**native, **routing, **safe_provider_headers(provider)}


def successful_provider_headers(
    attempt: "ResponseDispatch", response_cost: str | None, *, settled_amount: Decimal | None, response: object
) -> Mapping[str, str]:
    logging_obj: Final = attempt.logging
    finalized: Final = logging_obj.finalized_cost if logging_obj is not None else None
    breakdown: Final = logging_obj.cost_breakdown if logging_obj is not None else None
    native_total: Final = finite_cost(
        finalized.amount if finalized is not None else breakdown.get("total_cost") if breakdown else None
    )
    verified_cost: Final = (
        native_total is not None
        and settled_amount is not None
        and Decimal(format(native_total, ".15g")) == settled_amount
    )
    headers: Final = provider_response_headers(attempt, attempt.actual, logging_obj, response_cost, response=response)
    return visible_provider_headers(headers, include_breakdown=verified_cost)


def visible_provider_headers(headers: Mapping[str, str], *, include_breakdown: bool) -> Mapping[str, str]:
    public_headers: Final = (
        _ROUTING_RESPONSE_HEADERS
        | _PROVIDER_RESPONSE_HEADERS
        | _TIMING_RESPONSE_HEADERS
        | {
            "x-litellm-model-id",
            "x-litellm-model-name",
            "x-litellm-version",
            "x-litellm-key-spend",
        }
    )
    return {
        name: value
        for name, value in headers.items()
        if (name in public_headers or include_breakdown and name.startswith("x-litellm-response-cost-"))
        and value.isprintable()
        and _encodes_as_latin1(value)
    }


async def dispatch(
    request: Request,
    ledger: Ledger,
    entry: Reservation,
    data: ResponsesRequest,
    effective_body: JsonObject,
    options: JsonObject,
    rate_limit_headers: Mapping[str, str],
    lease: SessionLimitLease | None,
    proxy_logging: ProxyLogging | None,
    guardrail_context: GuardrailContext | None,
    check_admission: Callable[[], Awaitable[None]],
    *,
    display_spend: float,
    requested_model: str,
) -> Response:
    call_id: Final = entry.call_id
    requested_tier: Final = options.get("service_tier")
    web_search_options: Final = StandardBuiltInToolCostTracking.get_web_search_options(options)
    timeouts: Final = {
        "timeout": data.timeout,
        "request_timeout": data.request_timeout,
        "stream_timeout": data.stream_timeout,
    }
    provider_options: Final = (
        {
            **options,
            "previous_response_id": entry.previous_response_id,
            ADDRESSED_RESPONSE_ID_FIELD: data.previous_response_id,
        }
        if data.previous_response_id is not None
        else options
    )
    attempt: Final = ResponseDispatch(
        entry,
        effective_body,
        check_admission,
        partial(ledger.check_retry_binding, entry, request.url.path),
        owns_tpm=lease is not None,
        display_spend=display_spend,
        requested_model=requested_model,
    )
    try:
        defer_guardrails: Final = guardrail_context is not None and not data.stream
        # Apply guardrails once the completed deployment's usage can be settled.
        guardrail_owner_token: Final = responses_post_call_guardrail_owner.set(call_id if defer_guardrails else None)
        initial_options: Final = {
            **{name: seconds for name, seconds in timeouts.items() if seconds is not None},
            **provider_options,
        }
        try:
            result: Final = await attempt.run(request, initial_options)
        finally:
            responses_post_call_guardrail_owner.reset(guardrail_owner_token)
        cache_hit: Final = response_cache_hit(result)
        headers: Final = {**rate_limit_headers, LITELLM_CALL_ID_HEADER: call_id}
        if cache_hit is not None:
            # Cache hits skip the provider transport admission check.
            await attempt.authorize_delivery()
            headers["x-litellm-response-cost"] = "0.0"
            if cache_hit.key and cache_hit.key.isprintable() and _encodes_as_latin1(cache_hit.key):
                headers["x-litellm-cache-key"] = cache_hit.key
        if isinstance(result, AsyncIterator):
            source: Final = ResponseStream(result, attempt, requested_tier)
            attempt.stream_state = source
            return await source.http_response(
                request,
                headers,
                events(
                    ledger,
                    source,
                    lease,
                    web_search_options,
                    refresh_pricing=attempt.attempts > 0,
                ),
            )
        cache_record: Final = attempt.spend_cache(result)
        usage, billable_deployment = settled_response_usage(
            result,
            requested_tier,
            attempt.actual,
            web_search_options,
            refresh_pricing=attempt.attempts > 0,
            cache_hit=cache_hit is not None,
        )
    except anyio.get_cancelled_exc_class():
        await settled(ledger, entry, None, lease=lease, deployment=attempt.actual)
        raise
    except AdmissionError as exc:
        await settled(ledger, entry, None, error_code=str(exc.status), lease=lease, deployment=attempt.actual)
        raise AdmissionError(call_id) from None
    except Exception as exc:
        if (
            isinstance(exc, HTTPException)
            and exc.status_code == 499
            and attribute_or_none(exc, "detail") == LITELLM_CLIENT_DISCONNECT_DETAIL
        ):
            await settled(ledger, entry, None, error_code="499", lease=lease, deployment=attempt.actual)
            raise proxy_exception_from_http_exception(exc, {LITELLM_CALL_ID_HEADER: call_id}) from None
        invalid_cache: Final = cache_request_error(exc, provider_options, call_id)
        if invalid_cache is not None:
            await settled(ledger, entry, None, lease=lease, deployment=attempt.actual)
            raise invalid_cache from None
        input_error: Final = (
            proxy_exception_from_route_error(exc)
            if not attempt.attempts
            and isinstance(provider_options.get("input"), (int, float))
            and isinstance(exc, LiteLLMConnectionError)
            and isinstance(exc.__cause__ or exc.__context__, TypeError)
            else None
        )
        error: Final = ProviderError(
            exc, call_id, input_error=input_error, sensitive_values=attempt.error_sensitive_values
        )
        failed_deployment: Final = attempt.error_deployment or attempt.actual
        transport: Final = responses_transport_failure(exc)
        http_failure: Final = isinstance(transport, httpx.HTTPStatusError)
        read_timeout: Final = (
            attempt.attempts > 0 and isinstance(transport, httpx.ReadTimeout) and error.error_code == "408"
        )
        failure_class: Final = (
            type(exc).__name__ if input_error is not None or (attempt.attempts > 0 and transport is not None) else None
        )
        original_input: Final = effective_body.get("input")
        instructions: Final = effective_body.get("instructions")
        prompt_values: Final = tuple(value for value in (original_input, instructions) if isinstance(value, str))
        spend_error: Final = (
            sanitize_error_information_for_spend_logs(
                {"error_message": redact_sensitive_values(str(error), prompt_values)}
            )
            if http_failure and attempt.attempts > 0 and error.error_code == "400" and isinstance(original_input, str)
            else None
        )
        await settled(
            ledger,
            entry,
            failure_usage(exc, entry, failed_deployment),
            error_code=error.error_code,
            error_class=failure_class,
            error_message=spend_error.get("error_message") if spend_error is not None else None,
            lease=lease,
            deployment=(attempt.first or failed_deployment) if http_failure or read_timeout else failed_deployment,
            response_cache=attempt.failed_spend_cache() if attempt.attempts else None,
            pricing_deployment=attempt.actual if read_timeout else None,
            failed_attempts=attempt.failed_timeout_charges() if read_timeout else (),
            failure_diagnostic_tags=entry.diagnostic_tags if failure_class is not None else (),
        )
        if attempt.attempts:
            error.response_headers = provider_error_headers(exc, attempt)
        raise error from exc
    try:
        serialized: Final = serialize_response(result)
        guarded: Final = (
            await apply_response_guardrails(
                proxy_logging,
                guardrail_context,
                result,
                serialized,
                attempt.actual.model_id,
                data.guardrails,
                attempt.actual.post_call_guardrails,
            )
            if proxy_logging is not None
            and guardrail_context is not None
            and isinstance(result, ResponsesAPIResponse)
            and not data.stream
            and serialized.get("status") not in ("failed", "cancelled")
            and serialized.get("error") is None
            else serialized
        )
        displayed: Final = attempt.public_json(result, guarded)
        public_response: Final = (
            advertise_response(
                displayed,
                partial(ledger.response_ids.seal, user_id=entry.binding.user_id, team_id=entry.binding.team_id),
            )
            if ledger.response_ids.enabled
            else displayed
        )
        response: Final = JSONResponse(public_response, headers=headers)
    except anyio.get_cancelled_exc_class():
        await settled(
            ledger,
            entry,
            usage,
            error_code="499",
            lease=lease,
            deployment=billable_deployment,
            provider_completed=True,
            response_cache=cache_record,
        )
        raise
    except Exception as exc:  # noqa: BLE001  # building the public response must still settle completed provider usage
        public_error: Final = (
            exc
            if isinstance(exc, RequestHookError)
            else ProviderError(exc, call_id)
            if isinstance(exc, PublicError)
            else RequestHookError(500, "response_serialization_failed", call_id)
        )
        if not isinstance(exc, PublicError):
            _LOG.warning("checkpoint=response_serialization call=%s category=%s", call_id, type(exc).__name__)
        await settled(
            ledger,
            entry,
            usage,
            error_code=str(public_error.status),
            lease=lease,
            deployment=billable_deployment,
            provider_completed=True,
            response_cache=cache_record,
        )
        if public_error is exc:
            raise
        raise public_error from exc
    with anyio.CancelScope(shield=True):
        amount: Final = await settled(
            ledger,
            entry,
            usage if usage is not None else ResponseUsage(Usage()),
            deployment=billable_deployment,
            request_id=response_log_id(public_response.get("id")),
            response_cache=cache_record,
        )
        if lease is not None:
            await lease.finish_tokens(usage)
        cost: Final = settled_cost_header(headers, result, amount)
        response_cost: Final = cost.get("x-litellm-response-cost", headers.get("x-litellm-response-cost"))
        response.headers.update(
            successful_provider_headers(
                attempt,
                response_cost,
                settled_amount=amount if billable_deployment == attempt.actual else None,
                response=result,
            )
        )
        response.headers.update(cost)
    return response


def _tool_output_field(item: object, field: str) -> object:
    fields: Final = as_str_mapping(item)
    return fields.get(field) if fields is not None else attribute_or_none(item, field)


def settled_response_usage(
    result: object,
    requested_tier: object,
    deployment: Deployment,
    web_search_options: WebSearchOptions | None,
    *,
    refresh_pricing: bool,
    cache_hit: bool,
) -> tuple[ResponseUsage | None, Deployment]:
    if not isinstance(result, ResponsesAPIResponse):
        payload: Final = serialize_response(result)
        return (
            output_usage(payload, requested_tier),
            deployment.for_settlement()
            if not cache_hit
            and refresh_pricing
            and payload.get("status") in (None, "completed")
            and payload.get("error") is None
            else deployment,
        )
    measured: Final = response_usage(result.usage, result, requested_tier) if result.usage is not None else None
    if cache_hit or result.status not in (None, "completed") or attribute_or_none(result, "error") is not None:
        return measured, deployment
    billable_deployment: Final = deployment.for_settlement() if refresh_pricing else deployment
    observed: Final = measured if measured is not None else ResponseUsage(Usage())
    output: Final = attribute_or_none(result, "output")
    items: Final = _RESPONSE_OUTPUT.validate_python(output) if isinstance(output, list) else ()
    completed: Final = result.model_copy(
        update={
            "output": [
                item
                for item in items
                if _tool_output_field(item, "type") != "web_search_call"
                or _tool_output_field(item, "status") == "completed"
            ]
        }
    )
    if not StandardBuiltInToolCostTracking.response_object_includes_web_search_call(completed, observed.usage):
        return measured, billable_deployment
    charge: Final = StandardBuiltInToolCostTracking.price_web_search_calls(
        completed, observed.usage, billable_deployment.pricing, billable_deployment.provider, web_search_options
    )
    if finite_cost(charge) is None or charge <= 0:
        return measured, billable_deployment
    return replace(observed, web_search_cost=Decimal(format(charge, ".15g"))), billable_deployment


async def apply_response_guardrails(
    proxy_logging: ProxyLogging,
    context: GuardrailContext,
    response: ResponsesAPIResponse,
    serialized: JsonObject,
    model_id: str,
    guardrails: Sequence[str],
    configured_guardrails: Sequence[object],
) -> JsonObject:
    call_id: Final = str(context.data["litellm_call_id"])
    try:
        metadata: Final = _OBJECT_METADATA.validate_python(context.data.get("metadata") or {})
        selection: Final = merged_guardrail_entries(guardrails, deepcopy(configured_guardrails))
        result: Final = await proxy_logging.post_call_success_hook(
            data={
                **context.data,
                "guardrails": selection,
                "metadata": {**metadata, "model_info": {"id": model_id}, "guardrails": selection},
            },
            response=response.model_copy(deep=True),
            user_api_key_dict=context.auth,
            selected_guardrails=context.guardrails,
        )
        payload: Final = serialize_response(
            result if isinstance(result, ResponsesAPIResponse) else ResponsesAPIResponse.model_validate(result)
        )
    except (HTTPException, ProxyException, GuardrailRaisedException, BlockedPiiEntityError) as exc:
        native_error: Final = proxy_exception_from_route_error(exc)
        status: Final = error_status_code(native_error, 500)
        if status < 500:
            raise RequestHookError(status, native_error.message, call_id) from exc
        _LOG.warning("checkpoint=response_guardrail call=%s category=%s", call_id, type(exc).__name__)
        raise RequestHookError(status, "response_guardrail_failed", call_id) from exc
    except Exception as exc:  # noqa: BLE001  # callback and serialization failures must fail closed
        _LOG.warning("checkpoint=response_guardrail call=%s category=%s", call_id, type(exc).__name__)
        raise RequestHookError(500, "response_guardrail_failed", call_id) from exc
    return {**payload, "id": serialized["id"], "previous_response_id": serialized["previous_response_id"]}


def responses_transport_failure(
    error: Exception,
) -> httpx.HTTPStatusError | httpx.ConnectError | httpx.ReadTimeout | None:
    transport: Final = next((cause for cause in exception_chain(error) if isinstance(cause, httpx.HTTPError)), None)
    if not isinstance(transport, (httpx.HTTPStatusError, httpx.ConnectError, httpx.ReadTimeout)):
        return None
    try:
        request: Final = transport.request
    except RuntimeError:
        return None
    return transport if request.method == "POST" and request.url.path.rstrip("/").endswith("/responses") else None


def is_responses_read_timeout(error: Exception, *, response: httpx.Response | None = None) -> bool:
    if provider_status(error) != 408:
        return False
    transport: Final = responses_transport_failure(error)
    if not isinstance(transport, httpx.ReadTimeout):
        return False
    if response is None:
        return True
    try:
        return transport.request is response.request
    except RuntimeError:
        return False


def retryable_responses_failure(error: Exception) -> bool:
    transport: Final = responses_transport_failure(error)
    status: Final = provider_status(error)
    if isinstance(transport, httpx.ConnectError):
        return status in (500, 502)
    return (
        isinstance(transport, httpx.HTTPStatusError)
        and status == transport.response.status_code
        and (status == 503 or (status == 429 and vendor_rate_limited(error)))
    )


@dataclass(frozen=True, slots=True)
class ResponsesAttemptFailure:
    error: Exception
    deployment: Deployment
    retry: int

    @property
    def identity(self) -> tuple[str, int]:
        return self.deployment.model_id, self.retry


def scoped_deployments_in_cooldown(error: Exception, scope: ResponsesDeploymentScope) -> bool:
    return isinstance(error, RouterRateLimitError) and scope.deployment_ids <= frozenset(
        deployment["model_id"] for deployment in (error.cooldown_deployments or ())
    )


_RESPONSE_SEND_INDEX: Final = "_daswork_response_send_index"


class ResponseDispatch:
    def __init__(
        self,
        entry: Reservation,
        effective_body: JsonObject,
        check_admission: Callable[[], Awaitable[None]],
        check_retry_binding: Callable[[str], Awaitable[None]],
        *,
        owns_tpm: bool,
        display_spend: float,
        requested_model: str,
    ) -> None:
        self.entry: Final = entry
        self.effective_body: Final = effective_body
        self.check_admission: Final = check_admission
        self.check_retry_binding: Final = check_retry_binding
        self.stream_guard: Callable[[], Awaitable[None]] | None = None
        self.opened_stream: AsyncIterator[object] | None = None
        self.stream_state: ResponseStream | None = None
        self.send_lock: Final = anyio.Lock()
        self.owns_tpm: Final = owns_tpm
        self.display_spend: Final = display_spend
        self.requested_model: Final = requested_model
        self.actual = entry.deployment
        self.selected = entry.deployment
        self.first: Deployment | None = None
        self.error_deployment: Deployment | None = None
        self.last_failure: ResponsesAttemptFailure | None = None
        self.error_sensitive_values: tuple[str, ...] = ()
        self.retry_breadcrumbs: tuple[ResponsesAttemptFailure | None, ...] = ()
        self.attempts = 0
        self.last_observed_send = 0
        self.denied = False
        self.active_send: object | None = None
        self.logging: Logging | None = None

    def public_json(self, result: object, payload: JsonObject) -> JsonObject:
        if "model" not in payload:
            return payload
        public: Final = _override_openai_response_model(
            response_obj={"model": payload["model"], "_hidden_params": dict(get_hidden_params(result) or {})},
            requested_model=self.requested_model,
            log_context=f"litellm_call_id={self.entry.call_id}",
            return_raw_model_name=should_return_raw_model_name(dict(self.effective_body)),
        )
        return {**payload, **_JSON.validate_python({"model": public["model"]})}

    def capture_logging(self, logging_obj: Logging) -> None:
        if logging_obj.litellm_call_id == self.entry.call_id:
            self.logging = logging_obj

    def spend_cache(self, result: object) -> ResponseCacheRecord | None:
        hit: Final = response_cache_hit(result)
        logging_obj: Final = self.logging
        if hit is not None or logging_obj is None:
            return hit
        details: Final[Mapping[str, object]] = logging_obj.model_call_details
        return cache_log_record(details, self.entry.call_id)

    def failed_spend_cache(self) -> ResponseCacheRecord | None:
        return cache_log_record(scope_response_cache(self.effective_body, self.entry.binding), self.entry.call_id)

    def observe_router_retry(self, candidates: Mapping[str, Deployment], error: Exception) -> None:
        index: Final = attribute_or_none(error, _RESPONSE_SEND_INDEX)
        deployment_id: Final = attribute_or_none(error, "failed_deployment_id")
        deployment: Final = candidates.get(deployment_id) if isinstance(deployment_id, str) else None
        failure: Final = (
            ResponsesAttemptFailure(error, deployment, index) if deployment is not None and type(index) is int else None
        )
        # A fallback may record a retry again. Keep the native window before deduplicating sends.
        self.retry_breadcrumbs = (*self.retry_breadcrumbs[-(RETRY_BREADCRUMB_LIMIT - 1) :], failure)

    def failed_timeout_charges(self) -> tuple[FailedAttemptCharge, ...]:
        failure: Final = self.last_failure
        if failure is None:
            return ()
        timeouts: Final = {
            record.identity: record
            for record in self.retry_breadcrumbs
            if record is not None and is_responses_read_timeout(record.error)
        }
        charges: Final = list[FailedAttemptCharge]()
        for identity, record in timeouts.items():
            if identity == failure.identity:
                continue
            usage = failure_usage(record.error, self.entry, record.deployment)
            if usage is not None and usage.billable:
                charges.append(FailedAttemptCharge(record.deployment, usage))
        return tuple(charges)

    def observe_router_failure(self, error: Exception) -> None:
        if self.attempts <= self.last_observed_send:
            return
        self.last_observed_send = self.attempts
        if attribute_or_none(error, "failed_deployment_id") != self.actual.model_id:
            return
        self.last_failure = ResponsesAttemptFailure(error, self.actual, self.attempts)
        transport: Final = responses_transport_failure(error)
        if transport is not None:
            self.error_sensitive_values = tuple(
                frozenset((*self.error_sensitive_values, *provider_request_sensitive_values(transport.request)))
            )
        setattr(error, _RESPONSE_SEND_INDEX, self.attempts)

    def select(self, candidates: Mapping[str, Deployment], deployment_id: str) -> None:
        if active_router() is not self.entry.deployment.router:
            raise PublicError(503, "model_router_unavailable")
        self.selected = candidates[deployment_id]

    async def authorize_delivery(self) -> None:
        if self.denied:
            raise AdmissionError()
        try:
            await self.check_admission()
            if self.attempts or self.selected.model_name != self.entry.deployment.model_name:
                await self.check_retry_binding(self.selected.model_name)
        except AdmissionError:
            self.denied = True
            raise
        if (
            active_router() is not self.entry.deployment.router
            or self.entry.deployment.router.registry().version != self.entry.deployment_plan.registry_version
        ):
            raise PublicError(503, "model_router_unavailable")

    async def authorize_send(self, send: object) -> None:
        async with self.send_lock:
            if self.active_send is not send:
                raise AdmissionError()
            await self.authorize_delivery()
            self.actual = self.selected
            if self.attempts == 0:
                self.first = self.actual
            self.attempts += 1

    async def invoke(
        self,
        model: str,
        options: Mapping[str, object],
        scope: ResponsesDeploymentScope,
    ) -> ResponsesAPIResponse | BaseResponsesAPIStreamingIterator:
        entry: Final = self.entry
        pinned: Final = entry.previous_response_id is not None
        routing_options: Final = {} if not pinned else {"disable_fallbacks": True, "num_retries": 0}
        route_data: Final[dict[str, object]] = {  # mutable-ok: native route preparation mutates its request dictionary
            "model": model,
            "litellm_metadata": {
                "user_api_key_team_id": entry.binding.team_id,
                **({EXTERNAL_TPM_SETTLEMENT_METADATA_KEY: _SESSION_TPM_SETTLEMENT} if self.owns_tpm else {}),
            },
            "max_retries": 0,
            "_skip_mcp_handler": True,
            "litellm_call_id": entry.call_id,
            "_responses_deployment_scope": scope,
            **routing_options,
            **scope_response_cache(options, entry.binding),
        }
        send: Final = object()
        self.active_send = send
        self.logging = None
        guard: Final = partial(self.authorize_send, send)
        token: Final = before_responses_provider_send.set(guard)
        logging_token: Final = observe_responses_logging.set(self.capture_logging)
        try:
            provider_call: Final = cast(  # cast-ok: the typed scope selects the Responses branch
                Awaitable[ResponsesAPIResponse | BaseResponsesAPIStreamingIterator],
                await route_request(
                    data=route_data,
                    llm_router=entry.deployment.router,
                    user_model=None,
                    route_type="aresponses",
                ),
            )
            result: Final = await provider_call
        except Exception:
            if self.denied:
                raise AdmissionError() from None
            raise
        finally:
            self.active_send = None
            observe_responses_logging.reset(logging_token)
            before_responses_provider_send.reset(token)
        if self.denied:
            raise AdmissionError()
        self.actual = self.selected
        if not pinned and isinstance(result, AsyncIterator):
            self.active_send = send
            self.stream_guard = guard
        return result

    def fallback_plans(self) -> Iterator[DeploymentPlan]:
        entry: Final = self.entry
        binding: Final = entry.binding
        source: Final = entry.deployment.model_name
        router: Final = entry.deployment.router
        configured: Final = _OBJECT.validate_python(
            router.settings().fallbacks,  # pyright: ignore[reportUnknownMemberType]  # native lookup narrows opaque config
        )
        attempted: Final = AttemptedFallbackTargets(keys=frozenset({source}))
        for target in continuation_fallback_targets(configured, (source,)):
            if not isinstance(target, str) or target in attempted or not binding.allows_model(target):
                continue
            attempted.record(target)
            try:
                if active_router() is not router:
                    return
                plan = resolve_deployment_plan(router, binding.organization_id, binding.team_id, target, ordered=True)
            except PublicError as exc:
                _LOG.info("checkpoint=fallback_resolution call=%s status=%s", entry.call_id, exc.status)
                continue
            yield plan

    async def run(
        self, request: Request, options: Mapping[str, object]
    ) -> ResponsesAPIResponse | BaseResponsesAPIStreamingIterator:
        from litellm.proxy import proxy_server

        entry: Final = self.entry
        pinned: Final = entry.previous_response_id is not None
        model: Final = entry.deployment.model_id if pinned else entry.deployment.model_name
        stream: Final = options.get("stream") is True
        plans: Final = chain((entry.deployment_plan,), self.fallback_plans())
        candidates: Final = (
            (entry.deployment,)
            if pinned
            else chain.from_iterable(chain.from_iterable(map(DeploymentPlan.tiers, plans)))
        )
        selected: Final = {candidate.model_id: candidate for candidate in candidates}
        scope: Final = ResponsesDeploymentScope(
            frozenset(selected),
            entry.deployment_plan.registry_version,
            partial(self.select, selected),
            self.observe_router_failure,
            can_retry=self.retry_native_failure if not stream else None,
            on_stream_open=self.observe_native_stream if stream else None,
            can_continue_stream=self.consider_native_fallback if stream else None,
            on_retry_recorded=partial(self.observe_router_retry, selected),
        )
        try:
            return await await_routed_proxy_call(
                request,
                self.invoke(model, options, scope),
                cancel_on_disconnect=stream and bool(proxy_server.general_settings_view().get("cancel_on_disconnect")),
            )
        except Exception as exc:
            failed_id: Final = attribute_or_none(exc, "failed_deployment_id")
            if isinstance(failed_id, str):
                self.error_deployment = selected.get(failed_id)
            if scoped_deployments_in_cooldown(exc, scope) and self.last_failure is not None:
                raise self.last_failure.error from None
            raise

    def observe_native_stream(self, stream: BaseResponsesAPIStreamingIterator) -> None:
        if not isinstance(stream, AsyncIterator):
            return
        self.opened_stream = stream
        if self.stream_state is not None:
            self.stream_state.open_native_stream(stream)

    def consider_native_fallback(self, error: Exception, committed: bool) -> bool:
        return self.stream_state is not None and self.stream_state.consider_native_fallback(error, committed)

    def retry_native_failure(self, error: Exception) -> bool:
        pinned: Final = self.actual.order is None and self.actual.model_name == self.entry.deployment.model_name
        return is_responses_read_timeout(error) or (not pinned and retryable_responses_failure(error))


def serialize_response(result: object) -> JsonObject:
    if not isinstance(result, BaseModel):
        raise PublicError(502, "invalid_provider_response")
    return _JSON.validate_json(result.model_dump_json())

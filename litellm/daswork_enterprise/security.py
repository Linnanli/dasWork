import json
import logging
from collections.abc import Mapping, Sequence
from io import BytesIO
from secrets import token_urlsafe
from types import MappingProxyType
from typing import Annotated, Final, Literal, NoReturn
from uuid import uuid4

import anyio
import httpx
from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter, ValidationError

from litellm.proxy.auth.auth_utils import (
    _BANNED_METADATA_PARAMS,  # pyright: ignore[reportPrivateUsage]  # reuse native proxy's credential controls
)
from litellm.proxy.common_utils.callback_utils import LITELLM_PROXY_INTERNAL_METADATA_KEYS
from litellm.proxy.litellm_pre_call_utils import (
    _ROUTER_RESERVED_METADATA_FIELDS,  # pyright: ignore[reportPrivateUsage]  # reuse native proxy's routing controls
    _UNTRUSTED_METADATA_CONTROL_FIELDS,  # pyright: ignore[reportPrivateUsage]  # reuse native proxy's metadata controls
    _UNTRUSTED_ROOT_CONTROL_FIELDS,  # pyright: ignore[reportPrivateUsage]  # forbid the same controls inside client metadata
    LITELLM_TRACE_CONTROL_METADATA_FIELDS,
)
from litellm.proxy.utils import hash_token as fingerprint
from litellm.types.utils import TRUSTED_CALLBACK_VARS_FIELD, is_litellm_owned_kwarg

from .contracts import ADMISSION_CONTRACT, AdmissionReply, JsonObject, PublicError
from .settings import Settings

_ATTRIBUTION: Final = frozenset(
    {
        "tag",
        "tags",
        "requesttags",
        "user",
        "userid",
        "enduser",
        "enduserid",
        "team",
        "teamid",
        "organization",
        "organizationid",
        "org",
        "orgid",
        "project",
        "projectid",
        "dwcontract",
        "dwsessionref",
        "dworganizationversion",
        "dwpolicyepoch",
        "litellmcallid",
        "userapikeytpmsettlementowner",
        "requestid",
    }
)
_ALT_AUTH: Final = frozenset(
    {"api-key", "x-api-key", "x-litellm-api-key", "proxy-authorization", "x-authorization", "x-openai-api-key"}
)


_EXTERNAL_TOOL_FIELDS: Final = frozenset(
    ("authorization", "headers", "server_url", "connector_id", "vector_store_ids", "file_id", "file_ids", "container")
)


def references_unscoped_responses_input(value: JsonValue) -> bool:
    if isinstance(value, list):
        return any(map(references_unscoped_responses_input, value))
    if not isinstance(value, dict):
        return False
    kind: Final = value.get("type")
    return (
        kind == "item_reference"
        or (kind in ("input_file", "input_image") and bool(value.get("file_id")))
        or references_unscoped_responses_input(value.get("content"))
    )


def references_unscoped_responses_tool(value: JsonValue) -> bool:
    if not isinstance(value, dict):
        return False
    match value.get("type"):
        case "file_search":
            return bool(value.get("vector_store_ids"))
        case "code_interpreter":
            container: Final = value.get("container")
            return isinstance(container, str) or (isinstance(container, dict) and bool(container.get("file_ids")))
        case "shell":
            environment: Final = value.get("environment")
            return isinstance(environment, dict) and (
                environment.get("type") == "container_reference" or bool(environment.get("container_id"))
            )
        case _:
            return False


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


def has_auth_header(headers: Sequence[tuple[str, str]]) -> bool:
    return any(name == "authorization" or name in _ALT_AUTH for name, _ in headers)


def bearer(headers: Sequence[tuple[str, str]]) -> str:
    values: Final = tuple(value for name, value in headers if name == "authorization")
    if len(values) != 1 or any(name in _ALT_AUTH for name, _ in headers):
        raise PublicError(401, "invalid_authorization")
    scheme, _, value = values[0].partition(" ")
    if scheme.casefold() != "bearer" or not value or any(char.isspace() or char == "," for char in value):
        raise PublicError(401, "invalid_authorization")
    return value


def attribution_name(name: str) -> bool:
    normalized: Final = "".join(char for char in name.casefold() if char.isalnum())
    return normalized.removeprefix("x").removeprefix("litellm").removeprefix("openai") in _ATTRIBUTION


def reject_attribution(body: JsonObject, headers: Sequence[tuple[str, str]]) -> None:
    metadata: Final = (body.get("metadata"), body.get("litellm_metadata"), body.get("client_metadata"))
    if (
        any(map(attribution_name, body))
        or any(attribution_name(name) for name, _ in headers if name.startswith(("x-", "openai-")))
        or any(any(map(attribution_name, entry)) for entry in metadata if isinstance(entry, dict))
    ):
        raise PublicError(400, "NATIVE_SESSION_ATTRIBUTION_INVALID", "daswork_policy_rejected")


_RESPONSES_BODY: Final = TypeAdapter(JsonObject)
_CLIENT_METADATA: Final[TypeAdapter[Mapping[str, str] | None]] = TypeAdapter(Mapping[str, str] | None)
_PROVIDER_METADATA: Final[TypeAdapter[JsonObject | None]] = TypeAdapter(JsonObject | None)
GUARDRAIL_BOOKKEEPING: Final = LITELLM_PROXY_INTERNAL_METADATA_KEYS | {
    "standard_logging_guardrail_information",
    "pii_tokens",
}
_INTERNAL_REQUEST_METADATA: Final = GUARDRAIL_BOOKKEEPING.union(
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


def responses_provider_fields(body: JsonObject) -> JsonObject:
    # The Router supplies the model. Native caching preserves the order of the other request fields.
    return {name: value for name, value in body.items() if name in _RESPONSES_PROVIDER_FIELDS}


def parse_responses_request(
    raw: object, headers: tuple[tuple[str, str], ...]
) -> tuple[ResponsesOptions, JsonObject, JsonObject]:
    try:
        body: Final = _RESPONSES_BODY.validate_python(raw)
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


_LOG: Final = logging.getLogger(__name__)


_HOOK_TIMEOUT_SECONDS: Final = 2.0
_MAX_HOOK_BYTES: Final = 2048
_HOOK_HEADERS: Final = TypeAdapter(Mapping[str, str])


def _unique_json_object(items: Sequence[tuple[str, object]]) -> Mapping[str, object]:
    fields: Final = dict(items)
    if len(fields) != len(items):
        raise ValueError("duplicate hook field")
    return MappingProxyType(fields)


def _reject_json_constant(_: str) -> NoReturn:
    raise ValueError("invalid hook JSON constant")


class InactiveSessionReply(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")
    code: Literal[403]
    errorCode: Literal["SESSION_KEY_NOT_ACTIVE"]
    msg: str


class AdmissionError(PublicError):
    def __init__(self, call_id: str | None = None) -> None:
        super().__init__(400, "NATIVE_SESSION_CHECK_UNAVAILABLE", "daswork_policy_rejected")
        self.call_id: Final = call_id


class Admission:
    def __init__(self, client: httpx.AsyncClient, endpoint: str) -> None:
        self.client = client
        self.endpoint = endpoint

    async def _request(self, presented: str, call_id: str, expected_status: Literal[200, 403]) -> object:
        with anyio.fail_after(_HOOK_TIMEOUT_SECONDS):
            async with self.client.stream(
                "POST",
                self.endpoint,
                json={
                    "contract": ADMISSION_CONTRACT,
                    "presentedKeyFingerprint": presented,
                    "requestId": call_id,
                },
                headers={"Accept-Encoding": "identity"},
                follow_redirects=False,
            ) as reply:
                if reply.status_code != expected_status:
                    raise ValueError("unexpected hook status")
                headers: Final = _HOOK_HEADERS.validate_python(dict(reply.headers))
                media_type: Final = headers.get("content-type", "").partition(";")[0].strip().casefold()
                if media_type != "application/json":
                    raise ValueError("invalid hook media type")
                if headers.get("content-encoding", "identity").strip().casefold() != "identity":
                    raise ValueError("invalid hook encoding")
                content_length: Final = headers.get("content-length")
                if content_length is not None and int(content_length) > _MAX_HOOK_BYTES:
                    raise ValueError("oversized hook reply")
                body: Final = BytesIO()
                async for chunk in reply.aiter_bytes():
                    if body.tell() + len(chunk) > _MAX_HOOK_BYTES:
                        raise ValueError("oversized hook reply")
                    body.write(chunk)
                decoded: Final[object] = json.loads(  # pyright: ignore[reportAny]  # the contract validates the decoded JSON
                    body.getvalue().decode("utf-8"),
                    object_pairs_hook=_unique_json_object,
                    parse_constant=_reject_json_constant,
                )
                return decoded

    async def check(self, presented: str, call_id: str) -> None:
        try:
            reply: Final = await self._request(presented, call_id, 200)
            payload: Final = AdmissionReply.model_validate(reply)
            if payload.data.requestId != call_id:
                raise ValueError("invalid hook acknowledgement")
        except (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError, RecursionError) as exc:
            _LOG.warning("checkpoint=session_admission call=%s category=%s", call_id, type(exc).__name__)
            raise AdmissionError() from None

    async def require_inactive(self, presented: str, call_id: str) -> None:
        try:
            reply: Final = await self._request(presented, call_id, 403)
            InactiveSessionReply.model_validate(reply)
        except (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError, RecursionError):
            raise ValueError("Java admission did not report an inactive session") from None


def admission_client(settings: Settings, transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        verify=settings.tls(),
        trust_env=False,
        transport=transport,
        timeout=_HOOK_TIMEOUT_SECONDS,
        follow_redirects=False,
    )


async def require_hook_denied(admission: Admission, presented: str) -> None:
    try:
        await admission.check(presented, str(uuid4()))
    except AdmissionError:
        return
    raise ValueError("unexpected admission success")


async def smoke_hook() -> None:
    settings: Final = Settings.load()
    async with admission_client(settings) as client:
        production: Final = Admission(client, settings.admission_endpoint)
        await production.require_inactive(fingerprint(token_urlsafe(32)), str(uuid4()))
        offline: Final = Admission(client, "https://127.0.0.1:1/enterprise/internal/ai/session-admission")
        await require_hook_denied(offline, fingerprint(token_urlsafe(32)))

import json
import logging
from collections.abc import Mapping, Sequence
from io import BytesIO
from secrets import token_urlsafe
from types import MappingProxyType
from typing import Final, Literal, NoReturn
from uuid import uuid4

import anyio
import httpx
from pydantic import BaseModel, ConfigDict, JsonValue, TypeAdapter

from litellm.proxy.utils import hash_token as fingerprint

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

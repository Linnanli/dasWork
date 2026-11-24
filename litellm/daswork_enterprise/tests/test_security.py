from collections.abc import AsyncIterator, Mapping
from pathlib import Path
from ssl import CERT_REQUIRED, TLSVersion
from typing import Final

import anyio
import certifi
import httpx
import pytest
from pydantic import SecretStr, TypeAdapter

from daswork_enterprise.contracts import ADMISSION_CONTRACT
from daswork_enterprise.security import Admission, AdmissionError
from daswork_enterprise.settings import Config, Coordination, General, Settings

_REQUEST_ID: Final = "synthetic-call"
_FINGERPRINT: Final = "e" * 64
_APPROVAL: Final = (
    '{"code":200,"msg":"ok","data":'
    f'{{"contract":"{ADMISSION_CONTRACT}","requestId":"{_REQUEST_ID}","checkedAt":"2026-01-02T03:04:05Z"}}}}'
)


@pytest.mark.asyncio
@pytest.mark.parametrize("timestamp", ("05Z", "05.1Z", "05.123456789Z"))
async def test_admission_preserves_request_contract_and_accepts_json_media_type_parameters(timestamp: str) -> None:
    def hook(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer synthetic-hook-auth"
        assert request.headers["accept-encoding"] == "identity"
        assert request.url.path == "/admission"
        assert TypeAdapter(Mapping[str, str]).validate_json(request.content) == {
            "contract": ADMISSION_CONTRACT,
            "presentedKeyFingerprint": _FINGERPRINT,
            "requestId": _REQUEST_ID,
        }
        return httpx.Response(
            200,
            content=_APPROVAL.replace("05Z", timestamp),
            headers={"content-type": "Application/JSON; Charset=UTF-8", "content-encoding": "IDENTITY"},
        )

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(hook),
        headers={"Authorization": "Bearer synthetic-hook-auth"},
    ) as client:
        await Admission(client, "https://java.test/admission").check(_FINGERPRINT, _REQUEST_ID)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status", "headers", "body"),
    (
        (201, {"content-type": "application/json"}, _APPROVAL),
        (307, {"location": "https://java.test/redirected"}, _APPROVAL),
        (200, {}, _APPROVAL),
        (200, {"content-type": "text/json"}, _APPROVAL),
        (200, {"content-type": "application/json", "content-encoding": "gzip"}, _APPROVAL),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('Z"', '+00:00"')),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('Z"', '+01:00"')),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('Z"', '"')),
        (200, {"content-type": "application/json"}, _APPROVAL.replace("01-02", "02-30")),
        (200, {"content-type": "application/json"}, _APPROVAL.replace("03:04:05Z", "03:04Z")),
        (200, {"content-type": "application/json"}, _APPROVAL.replace("T03", "t03")),
        (200, {"content-type": "application/json"}, _APPROVAL.replace("T03", " 03")),
        (200, {"content-type": "application/json"}, _APPROVAL.replace("05Z", "05.1234567890Z")),
        (200, {"content-type": "application/json"}, _APPROVAL.replace(_REQUEST_ID, "unrelated")),
        (200, {"content-type": "application/json"}, _APPROVAL.replace(ADMISSION_CONTRACT, "unrelated")),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('"msg":"ok",', "")),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('"msg":"ok"', '"msg":13')),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('"msg":"ok"', '"msg":"ok","msg":"ok"')),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('"requestId"', '"requestId":"x","requestId"')),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('"msg":"ok"', '"msg":NaN')),
        (200, {"content-type": "application/json"}, _APPROVAL.replace('"msg":"ok"', '"msg":Infinity')),
        (200, {"content-type": "application/json"}, _APPROVAL[:-1]),
    ),
)
async def test_admission_fails_closed_for_invalid_replies(status: int, headers: Mapping[str, str], body: str) -> None:
    def hook(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/admission"
        return httpx.Response(status, content=body, headers=headers)

    async with httpx.AsyncClient(transport=httpx.MockTransport(hook), follow_redirects=True) as client:
        with pytest.raises(AdmissionError, match=r"^NATIVE_SESSION_CHECK_UNAVAILABLE$"):
            await Admission(client, "https://java.test/admission").check(_FINGERPRINT, _REQUEST_ID)


class BoundedReply(httpx.AsyncByteStream):
    def __init__(self) -> None:
        self.closed = False

    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield _APPROVAL.encode().ljust(2048, b" ")
        yield b" "
        pytest.fail("Admission kept reading past the maximum size")

    async def aclose(self) -> None:
        self.closed = True


@pytest.mark.asyncio
async def test_admission_stops_reading_oversized_chunked_reply() -> None:
    reply: Final = BoundedReply()

    def hook(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "application/json"}, stream=reply)

    async with httpx.AsyncClient(transport=httpx.MockTransport(hook)) as client:
        with pytest.raises(AdmissionError, match=r"^NATIVE_SESSION_CHECK_UNAVAILABLE$"):
            await Admission(client, "https://java.test/admission").check(_FINGERPRINT, _REQUEST_ID)
    assert reply.closed


class DrippingReply(httpx.AsyncByteStream):
    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield _APPROVAL.encode()
        while True:
            await anyio.sleep(0.3)
            yield b" "


@pytest.mark.asyncio
async def test_admission_deadline_covers_the_response_body() -> None:
    def hook(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "application/json"}, stream=DrippingReply())

    async with httpx.AsyncClient(transport=httpx.MockTransport(hook)) as client:
        with anyio.fail_after(2.8), pytest.raises(AdmissionError, match=r"^NATIVE_SESSION_CHECK_UNAVAILABLE$"):
            await Admission(client, "https://java.test/admission").check(_FINGERPRINT, _REQUEST_ID)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status", "body", "inactive"),
    (
        (403, '{"code":403,"errorCode":"SESSION_KEY_NOT_ACTIVE","msg":"inactive","correlationId":"java"}', True),
        (403, '{"code":403,"msg":"SESSION_KEY_NOT_ACTIVE"}', False),
        (403, '{"code":500,"errorCode":"SESSION_KEY_NOT_ACTIVE","msg":"inactive"}', False),
        (200, '{"code":403,"errorCode":"SESSION_KEY_NOT_ACTIVE","msg":"inactive"}', False),
    ),
)
async def test_hook_probe_recognizes_structured_inactive_reply(status: int, body: str, inactive: bool) -> None:
    def hook(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, content=body, headers={"content-type": "application/json;charset=UTF-8"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(hook)) as client:
        admission: Final = Admission(client, "https://java.test/admission")
        if inactive:
            await admission.require_inactive(_FINGERPRINT, _REQUEST_ID)
        else:
            with pytest.raises(ValueError, match=r"^Java admission did not report an inactive session$"):
                await admission.require_inactive(_FINGERPRINT, _REQUEST_ID)


@pytest.mark.asyncio
async def test_admission_maps_network_failure_to_public_code() -> None:
    def hook(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("synthetic internal TLS detail", request=request)

    async with httpx.AsyncClient(transport=httpx.MockTransport(hook)) as client:
        with pytest.raises(AdmissionError, match=r"^NATIVE_SESSION_CHECK_UNAVAILABLE$"):
            await Admission(client, "https://java.test/admission").check(_FINGERPRINT, _REQUEST_ID)


def test_admission_enforces_tls_and_hostname_verification() -> None:
    settings: Final = Settings(
        config=Config(general_settings=General(coordination_redis=Coordination(host="redis.test"))),
        database_url=SecretStr("postgresql://db.test"),
        master_key=SecretStr("synthetic-master"),
        admission_endpoint="https://java.test/admission",
        admission_ca=Path(certifi.where()),
    )
    tls: Final = settings.tls()
    assert tls.minimum_version == TLSVersion.TLSv1_2
    assert tls.verify_mode == CERT_REQUIRED
    assert tls.check_hostname
    assert not tls.hostname_checks_common_name

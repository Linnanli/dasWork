from datetime import datetime, timezone
from typing import Final

import anyio
import httpx
import pytest
from anyio.abc import SocketAttribute, SocketStream
from anyio.streams.buffered import BufferedByteReceiveStream

from litellm._internal_context import before_responses_provider_send
from litellm.litellm_core_utils.litellm_logging import Logging
from litellm.llms.custom_httpx.http_handler import AsyncHTTPHandler, upload_completed_before_timeout


@pytest.mark.asyncio
@pytest.mark.parametrize("admission_enabled", (False, True))
async def test_responses_upload_observation_after_reconnecting(
    monkeypatch: pytest.MonkeyPatch, admission_enabled: bool
) -> None:
    monkeypatch.setenv("DISABLE_AIOHTTP_TRANSPORT", "True")
    body: Final = b"synthetic responses body"
    received: Final = list[bytes]()
    checks: Final = list[str]()

    async def authorize() -> None:
        checks.append("admitted")

    async def interrupt_initial_connection(request: httpx.Request) -> None:
        raise httpx.ConnectError("synthetic connection failure", request=request)

    async def wait_after_upload(stream: SocketStream) -> None:
        async with BufferedByteReceiveStream(stream) as reader:
            await reader.receive_until(b"\r\n\r\n", 16384)
            received.append(await reader.receive_exactly(len(body)))
            await anyio.sleep_forever()

    handler: Final = AsyncHTTPHandler(timeout=2)
    handler.client.event_hooks["request"].append(interrupt_initial_connection)
    logging: Final = Logging(
        model="gpt-4o",
        messages=None,
        stream=False,
        call_type="aresponses",
        start_time=datetime.now(timezone.utc),
        litellm_call_id="synthetic-transport-call",
        function_id="synthetic-transport-function",
    )
    token: Final = before_responses_provider_send.set(authorize if admission_enabled else None)
    try:
        async with (
            await anyio.create_tcp_listener(local_host="127.0.0.1") as listener,
            anyio.create_task_group() as tasks,
        ):
            host, port = listener.extra(SocketAttribute.local_address)
            tasks.start_soon(listener.serve, wait_after_upload)
            with pytest.raises(httpx.ReadTimeout) as error:
                await handler.post(  # pyright: ignore[reportUnknownMemberType]  # unused body options have untyped dicts
                    f"http://{host}:{port}/responses", content=body, logging_obj=logging
                )
            assert upload_completed_before_timeout(error.value) is admission_enabled
            tasks.cancel_scope.cancel()
    finally:
        before_responses_provider_send.reset(token)
        await handler.close()

    assert received == [body]
    assert len(checks) == (2 if admission_enabled else 0)

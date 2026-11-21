from collections.abc import AsyncGenerator, Mapping
from math import isclose
from typing import Final

import httpx
import pytest
from psycopg.rows import tuple_row
from pydantic import JsonValue, TypeAdapter
from starlette.responses import JSONResponse

import litellm
from daswork_enterprise.tests.native_key_database import native_key_postgres
from litellm import Router
from litellm.integrations.custom_logger import CustomLogger
from litellm.llms.custom_httpx.http_handler import AsyncHTTPHandler
from litellm.proxy import proxy_server
from litellm.proxy._types import UserAPIKeyAuth
from litellm.proxy.common_request_processing import create_response
from litellm.proxy.hooks.responses_id_security import ResponsesIDSecurity
from litellm.responses.utils import ResponsesAPIRequestUtils

_JSON: Final = TypeAdapter(Mapping[str, JsonValue])


class NativeRequestHook(CustomLogger):
    def __init__(self) -> None:
        super().__init__()  # pyright: ignore[reportUnknownMemberType]  # stock callback constructor has opaque optional kwargs
        self.inputs: Final = list[object]()

    async def async_pre_call_hook(
        self, user_api_key_dict: UserAPIKeyAuth, cache: object, data: Mapping[str, object], call_type: str
    ) -> dict[str, object] | None:  # mutable-ok: the native callback contract accepts a replacement dictionary
        if call_type != "aresponses":
            return None
        self.inputs.append(data.get("input"))
        return {**data, "input": "native-rewritten-input"}


@pytest.mark.asyncio
async def test_native_first_stream_error_retains_refreshed_headers() -> None:
    async def frames() -> AsyncGenerator[str, None]:
        yield 'data: {"error":{"code":"429","message":"synthetic upstream limit"}}\n\n'

    async def refresh_headers() -> Mapping[str, str]:
        return {"x-litellm-model-id": "native-refreshed"}

    response: Final = await create_response(
        frames(),
        media_type="text/event-stream",
        headers={"x-litellm-model-id": "native-initial"},
        refresh_headers=refresh_headers,
    )
    assert isinstance(response, JSONResponse)
    assert response.status_code == 429
    assert response.headers["x-litellm-model-id"] == "native-refreshed"


@pytest.mark.asyncio
@pytest.mark.parametrize("cancel_on_disconnect", (False, True))
@pytest.mark.parametrize("path", ("/v1/responses", "/responses", "/openai/v1/responses"))
async def test_native_responses_stream_without_daswork_on_postgres(
    monkeypatch: pytest.MonkeyPatch, cancel_on_disconnect: bool, path: str
) -> None:
    master_key: Final = "synthetic-native-master"
    model: Final = "native-disabled-model"
    sent: Final = list[Mapping[str, JsonValue]]()
    count_requests: Final = list[Mapping[str, JsonValue]]()
    upstream_response: Final[Mapping[str, JsonValue]] = {
        "id": "resp_native_disabled",
        "model": "gpt-4o",
        "created_at": 10,
        "output": [],
    }
    frames: Final[tuple[Mapping[str, JsonValue], ...]] = (
        {"type": "response.created", "response": dict(upstream_response)},
        {
            "type": "response.completed",
            "response": {
                **upstream_response,
                "status": "completed",
                "usage": {"input_tokens": 20, "output_tokens": 3, "total_tokens": 23},
            },
        },
    )

    def upstream(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/responses/input_tokens":
            count_requests.append(_JSON.validate_json(request.content))
            return httpx.Response(200, json={"input_tokens": 19})
        assert request.url.path == "/v1/responses"
        sent.append(_JSON.validate_json(request.content))
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=b"".join(b"data: " + _JSON.dump_json(frame) + b"\n\n" for frame in frames),
        )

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
                "model_name": model,
                "litellm_params": {
                    "model": "openai/gpt-4o",
                    "api_base": "https://synthetic-native.test/v1",
                    "api_key": "synthetic-provider-key",
                },
                "model_info": {
                    "id": "native-disabled-model",
                    "input_cost_per_token": 0.001,
                    "output_cost_per_token": 0.002,
                },
            }
        ],
        num_retries=0,
    )
    monkeypatch.setattr(proxy_server, "llm_router", router)
    monkeypatch.setattr(proxy_server, "premium_user", False)
    monkeypatch.setenv("LITELLM_SALT_KEY", "native-disabled-response-salt")
    hook: Final = NativeRequestHook()
    id_security: Final = ResponsesIDSecurity()
    monkeypatch.setattr(litellm, "callbacks", [hook, id_security])
    monkeypatch.setattr("litellm.llms.custom_httpx.llm_http_handler.get_async_httpx_client", transport)
    monkeypatch.setattr("litellm.llms.openai.responses.count_tokens.handler.get_async_httpx_client", transport)
    body: Final = {"model": model, "input": "native-stream", "stream": True}
    try:
        async with (
            native_key_postgres(monkeypatch, master_key, tuple_row, include_daswork_schema=False),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=proxy_server.app), base_url="http://test") as client,
        ):
            monkeypatch.setattr(proxy_server, "general_settings", {"cancel_on_disconnect": cancel_on_disconnect})
            missing: Final = await client.post(path, json=body)
            assert missing.status_code == 401, missing.text
            assert not sent and not hook.inputs
            generated: Final = await client.post(
                "/key/generate",
                headers={"Authorization": f"Bearer {master_key}"},
                json={"key_alias": "native-disabled-stream", "duration": "1h", "models": [model]},
            )
            assert generated.status_code == 200, generated.text
            issued: Final = _JSON.validate_json(generated.content)
            plain: Final = issued["key"]
            assert isinstance(plain, str)
            response: Final = await client.post(path, headers={"Authorization": f"Bearer {plain}"}, json=body)
            assert response.status_code == 200, response.text
            assert response.headers["content-type"].startswith("text/event-stream")
            events: Final = tuple(
                _JSON.validate_json(line[6:]) for line in response.text.splitlines() if line.startswith("data: {")
            )
            assert tuple(event["type"] for event in events) == ("response.created", "response.completed")
            completed: Final = _JSON.validate_python(events[-1]["response"])
            created: Final = _JSON.validate_python(events[0]["response"])
            public_id: Final = completed["id"]
            assert isinstance(public_id, str) and public_id == created["id"]
            user_id: Final = issued.get("user_id")
            team_id: Final = issued.get("team_id")
            assert user_id is None or isinstance(user_id, str)
            assert team_id is None or isinstance(team_id, str)
            owner: Final = UserAPIKeyAuth(user_id=user_id, team_id=team_id)
            routing_id: Final = id_security.authorize_response_id(public_id, owner)
            assert public_id != routing_id
            assert (
                ResponsesAPIRequestUtils.decode_previous_response_id_to_original_previous_response_id(routing_id)
                == upstream_response["id"]
            )
            usage: Final = _JSON.validate_python(completed["usage"])
            assert {key: value for key, value in usage.items() if key != "cost"} == {
                "input_tokens": 20,
                "output_tokens": 3,
                "total_tokens": 23,
            }
            cost: Final = usage["cost"]
            assert isinstance(cost, float) and isclose(cost, 0.026)
            assert hook.inputs == ["native-stream"]
            assert len(sent) == 1 and sent[0]["input"] == "native-rewritten-input" and sent[0]["stream"] is True

            count_path: Final = f"{path}/input_tokens"
            count_body: Final = {"model": model, "input": "native-count-input"}
            denied_count: Final = await client.post(count_path, json=count_body)
            assert denied_count.status_code == 401, denied_count.text
            assert not count_requests
            accepted_count: Final = await client.post(
                count_path, headers={"Authorization": f"Bearer {plain}"}, json=count_body
            )
            assert accepted_count.status_code == 200, accepted_count.text
            assert _JSON.validate_json(accepted_count.content) == {
                "object": "response.input_tokens",
                "input_tokens": 19,
                "litellm_count_source": "provider",
            }
            assert count_requests == [{"model": "gpt-4o", "input": "native-count-input"}]
            assert hook.inputs == ["native-stream"] and len(sent) == 1
    finally:
        await handler.close()

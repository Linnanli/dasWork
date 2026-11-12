"""Optional owned ASGI entry point; native startup/auth/license remain in charge."""
import importlib.metadata
import os
from pathlib import Path

from .context import CaptureMiddleware, current_request, terminal_response
from .control import HttpsControlClient, DenialConfiguration, DenialUnavailable
from .session import SessionPolicy, SOURCE_UNAVAILABLE, CONTRACT as SESSION_CONTRACT
from .tag_budget import check_startup_schema


class PolicyApplication:
    def __init__(self, native_app, policy, callbacks, validate_startup):
        self._native_app = native_app
        self._policy = policy
        self._callbacks = callbacks
        self._validate_startup = validate_startup
        self._ready = False
        self._capture = CaptureMiddleware(self._dispatch)

    async def __call__(self, scope, receive, send):
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        await self._capture(scope, receive, send)

    async def _dispatch(self, scope, receive, send):
        if scope["type"] == "lifespan":
            async def lifecycle(message):
                if message["type"] == "lifespan.startup.complete":
                    # Native config loading must finish before callback registration.
                    self._validate_startup()
                    callbacks = self._callbacks()
                    if not isinstance(callbacks, list) or any(isinstance(item, SessionPolicy) for item in callbacks):
                        raise DenialUnavailable()
                    callbacks.append(self._policy)
                    self._ready = True
                elif message["type"] in ("lifespan.shutdown.complete", "lifespan.shutdown.failed"):
                    self._ready = False
                await send(message)
            await self._native_app(scope, receive, lifecycle)
            return

        if current_request() is not None and not self._ready:
            await terminal_response(send, 503, SOURCE_UNAVAILABLE)
            return
        await self._native_app(scope, receive, send)


def create_app():
    """Explicit uvicorn factory. No automatic deployment or test admission switch."""
    expected = {"litellm": "1.106.0", "litellm-enterprise": "0.1.76"}
    if any(importlib.metadata.version(name) != version for name, version in expected.items()):
        raise DenialUnavailable()
    config_path = os.environ.get("CONFIG_FILE_PATH", "")
    # The pinned native startup silently ignores other extensions (including valid JSON).
    # Refuse them before defaults can replace configured budget/timezone enforcement.
    if (not Path(config_path).is_absolute() or not Path(config_path).is_file()
            or Path(config_path).suffix.lower() not in {".yaml", ".yml"}):
        raise DenialUnavailable()
    configuration = DenialConfiguration(
        origin=os.environ.get("DASWORK_NATIVE_CONTROL_ORIGIN", ""),
        ca_file=os.environ.get("DASWORK_NATIVE_CONTROL_CA_FILE", ""),
    )
    profile = os.environ.get("DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE", SESSION_CONTRACT)
    if profile != SESSION_CONTRACT:
        raise DenialUnavailable()
    check_startup_schema()
    import litellm
    from litellm.proxy import proxy_server
    from litellm.responses.main import base_llm_http_handler
    control = HttpsControlClient(configuration)
    policy = SessionPolicy(control)

    def validate_startup():
        # Custom authentication would invalidate the native Key identity contract.
        if proxy_server.user_custom_auth is not None:
            raise DenialUnavailable()
        master = proxy_server.master_key
        # LiteLLM can enter a no-auth mode without a configured master key.
        if (type(master) is not str or not 16 <= len(master) <= 256
                or any(ord(character) < 33 or ord(character) > 126 for character in master)):
            raise DenialUnavailable()

    async def native_app(scope, receive, send):
        if scope["type"] == "lifespan":
            try:
                with policy.guard_native_responses(base_llm_http_handler):
                    await proxy_server.app(scope, receive, send)
            finally:
                await control.aclose()
            return
        await proxy_server.app(scope, receive, send)

    return PolicyApplication(native_app, policy, lambda: litellm.callbacks, validate_startup)

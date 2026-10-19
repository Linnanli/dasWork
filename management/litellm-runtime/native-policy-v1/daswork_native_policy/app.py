"""Optional owned ASGI entry point; native startup/auth/license remain in charge."""
import asyncio
import importlib.metadata
import json
import os
from pathlib import Path
from collections.abc import Mapping

from .context import CaptureMiddleware, current_request, terminal_response
from .control import DenialClient, DenialConfiguration, DenialUnavailable
from .hooks import NativePolicy, SOURCE_UNAVAILABLE, TERMINATED
from .admission import HoldAdmission
from .process import ProcessControl, ProcessIngress

EXECUTION_EXPIRED = "NATIVE_EXECUTION_DEADLINE_EXCEEDED"


def _router_model_adoption(router, deployment_id):
    if router is None:
        raise DenialUnavailable()
    row = router.get_model_info(deployment_id)
    if row is None:
        return None
    if not isinstance(row, Mapping) or not isinstance(row.get("model_info"), Mapping):
        raise DenialUnavailable()
    info = row["model_info"]
    route = row.get("model_name")
    if (info.get("id") != deployment_id or info.get("db_model") is not True
            or info.get("blocked") is not False or not isinstance(route, str)):
        raise DenialUnavailable()
    routed = router.get_model_list(model_name=route)
    if not isinstance(routed, list) or len(routed) != 1 or routed[0] is not row:
        raise DenialUnavailable()
    return {
        "deploymentId": deployment_id, "route": route,
        "contractVersion": info.get("dw_contract"), "modelId": info.get("dw_model_id"),
        "modelRevision": info.get("dw_model_revision"),
        "priceRevision": info.get("dw_price_revision"),
        "effectiveCostDigest": info.get("dw_effective_cost_digest"),
    }


class PolicyApplication:
    def __init__(self, native_app, policy, callbacks, validate_startup, process_control, model_adoption=None):
        self._native_app = native_app
        self._policy = policy
        self._callbacks = callbacks
        self._validate_startup = validate_startup
        self._ready = False
        self._capture = CaptureMiddleware(self._dispatch)
        self._process = process_control
        self._ingress = ProcessIngress(self._capture, process_control, model_adoption)

    async def __call__(self, scope, receive, send):
        await self._ingress(scope, receive, send)

    async def _dispatch(self, scope, receive, send):
        if scope["type"] == "lifespan":
            async def lifecycle(message):
                if message["type"] == "lifespan.startup.complete":
                    # Native config loading must finish before callback registration.
                    master = self._validate_startup()
                    callbacks = self._callbacks()
                    if not isinstance(callbacks, list) or any(isinstance(item, NativePolicy) for item in callbacks):
                        raise DenialUnavailable()
                    callbacks.insert(0, self._policy)
                    self._process.start(master)
                    self._ready = True
                elif message["type"] in ("lifespan.shutdown.complete", "lifespan.shutdown.failed"):
                    self._ready = False
                    self._process.stop(message["type"].endswith("failed"))
                elif message["type"] == "lifespan.startup.failed":
                    self._process.stop(True)
                await send(message)
            await self._native_app(scope, receive, lifecycle)
            return

        captured = current_request()
        if captured is None:
            await self._native_app(scope, receive, send)
            return
        callbacks = self._callbacks()
        if not self._ready or not callbacks or callbacks[0] is not self._policy:
            await terminal_response(send, SOURCE_UNAVAILABLE)
            return

        started = False
        finished = False
        streaming = False

        async def reject_output(code):
            nonlocal finished
            if finished:
                return
            if not started:
                await terminal_response(send, code)
            else:
                body = b""
                if streaming:
                    payload = {"type": "error", "code": code, "message": code, "param": None}
                    body = b"event: error\ndata: " + json.dumps(payload, separators=(",", ":")).encode() + b"\n\n"
                await send({"type": "http.response.body", "body": body, "more_body": False})
            finished = True

        async def native_response(message):
            nonlocal started, finished, streaming
            if finished:
                return
            if captured.deadline_elapsed():
                await reject_output(EXECUTION_EXPIRED)
                return
            if message["type"] == "http.response.start":
                # Also cover native 401 exits that do not call a logging hook.
                if message["status"] == 401:
                    await self._policy._fail(captured)
                if captured.authentication_failed:
                    await terminal_response(send, TERMINATED)
                    finished = True
                    return
                streaming = any(name.lower() == b"content-type" and value.lower().startswith(b"text/event-stream") for name, value in message.get("headers", ()))
                started = True
            elif message["type"] == "http.response.body":
                if started and captured.authentication_failed:
                    # Headers may already contain a native keepalive. End the SSE
                    # with a terminal Responses error, without forwarding later data.
                    body = b""
                    if streaming:
                        payload = {"type": "error", "code": TERMINATED, "message": TERMINATED, "param": None}
                        body = b"event: error\ndata: " + json.dumps(payload, separators=(",", ":")).encode() + b"\n\n"
                    await send({"type": "http.response.body", "body": body, "more_body": False})
                    finished = True
                    return
                finished = not message.get("more_body", False)
            await send(message)

        completed = False
        timeout = asyncio.timeout(None)
        try:
            async with timeout:
                captured.execution_timeout = timeout
                await self._native_app(scope, receive, native_response)
                completed = not captured.deadline_elapsed()
            if captured.deadline_elapsed():
                await reject_output(EXECUTION_EXPIRED)
        except TimeoutError:
            if not timeout.expired():
                raise
            captured.execution_expired = True
            captured.admission_closed = True
            await reject_output(EXECUTION_EXPIRED)
        finally:
            captured.execution_timeout = None
            await self._policy.close(captured, completed and finished)


def create_app():
    """Explicit uvicorn factory. No automatic deployment or test admission switch."""
    expected = {"litellm": "1.106.0", "litellm-enterprise": "0.1.76"}
    if any(importlib.metadata.version(name) != version for name, version in expected.items()):
        raise DenialUnavailable()
    config_path = os.environ.get("CONFIG_FILE_PATH", "")
    if not Path(config_path).is_absolute() or not Path(config_path).is_file():
        raise DenialUnavailable()
    configuration = DenialConfiguration(
        origin=os.environ.get("DASWORK_NATIVE_CONTROL_ORIGIN", ""),
        certificate_sha256=os.environ.get("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256", ""),
        ca_file=os.environ.get("DASWORK_NATIVE_CONTROL_CA_FILE", ""),
        certificate_file=os.environ.get("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE", ""),
        private_key_file=os.environ.get("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE", ""),
    )
    control = DenialClient(configuration)
    policy = NativePolicy(control, HoldAdmission(control))
    import litellm
    from litellm.proxy import proxy_server

    def validate_startup():
        # Custom authentication would invalidate the native Key identity contract.
        if proxy_server.user_custom_auth is not None:
            raise DenialUnavailable()
        return proxy_server.master_key

    async def model_adoption(deployment_id):
        # Reconciliation updates the Router under this lock in the pinned core.
        # Read the actual in-process dispatch table, not a DB or load-balanced /model/info reply.
        async with proxy_server.MODEL_RECONCILE_LOCK:
            return _router_model_adoption(proxy_server.llm_router, deployment_id)

    return PolicyApplication(proxy_server.app, policy, lambda: litellm.callbacks, validate_startup,
                             ProcessControl(), model_adoption)

"""Optional owned ASGI entry point; native startup/auth/license remain in charge."""
import asyncio
import hashlib
import importlib
import importlib.metadata
import json
import os
from decimal import Decimal, InvalidOperation
from pathlib import Path
from collections.abc import Mapping

from .context import CaptureMiddleware, current_request, terminal_response
from .control import MtlsControlClient, DenialConfiguration, DenialUnavailable
from .hooks import NativePolicy, SOURCE_UNAVAILABLE, TERMINATED
from .session import SessionPolicy, CONTRACT as SESSION_CONTRACT
from .process import ProcessControl, ProcessIngress, OFF_PEAK_DATES_SOURCE_SHA256, PRICE_RETENTION
from .credential import CredentialContentProof, validate_intent
from .team_permission import TEAM_SOURCE_SHA256, AUTH_SOURCES
from .key_permission import KEY_SOURCE_SHA256

EXECUTION_EXPIRED = "NATIVE_EXECUTION_DEADLINE_EXCEEDED"
HEALTH_SOURCES = {
    "litellm.proxy.health_endpoints._health_endpoints": "ea3d7cc656a08ce975bb0fe1527d64675ddfac2a64c6acd66f75b6c7f3ef47aa",
    "litellm.proxy.health_check": "1c0dd056740f67b8afb9db5c186e98f04b3284275620fc94b1f36ea45492e3df",
}


def _installed_live_health():
    """Native /health has no force-live parameter. Refuse cached or unreviewed implementations."""
    try:
        proxy = importlib.import_module("litellm.proxy.proxy_server")
        if proxy.use_background_health_checks is not False:
            return False
        for name, digest in HEALTH_SOURCES.items():
            path = Path(importlib.import_module(name).__file__).resolve()
            if not path.is_relative_to(Path("/app/.venv")) or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
                return False
        return True
    except (ImportError, OSError, TypeError, ValueError, AttributeError):
        return False


def _installed_price_retention():
    """Reviewed Router replay and original-deployment logging code, read from actual imported files.

    This is a runtime capability, not currency, fee settlement or serving-set evidence.
    A different implementation still permits a price read but cannot assert retention.
    """
    modules = {"routerSha256": "litellm.router", "loggingSha256": "litellm.litellm_core_utils.litellm_logging",
               "calculatorSha256": "litellm.cost_calculator"}
    try:
        for field, module in modules.items():
            path = Path(importlib.import_module(module).__file__).resolve()
            if not path.is_relative_to(Path("/app/.venv")) or hashlib.sha256(path.read_bytes()).hexdigest() != PRICE_RETENTION[field]:
                return None
    except (ImportError, OSError, TypeError, ValueError):
        return None
    return dict(PRICE_RETENTION)


def _installed_pricing_extensions():
    """Only reviewed code actually imported by this process can enable explicit dates."""
    try:
        native = importlib.import_module("litellm.litellm_core_utils.llm_cost_calc.utils")
        path = Path(native.__file__).resolve()
        if path.is_relative_to(Path("/app/.venv")) and hashlib.sha256(path.read_bytes()).hexdigest() == OFF_PEAK_DATES_SOURCE_SHA256:
            return {"offPeakDatesV1": OFF_PEAK_DATES_SOURCE_SHA256}
    except (ImportError, OSError, TypeError, ValueError):
        pass
    return {}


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


def _router_credential_adoption(router, deployment_id, challenge, proof, load_credentials):
    """Resolve the same named credential via the native request loader, with direct overrides refused."""
    if type(challenge) is not dict or set(challenge) != {"keyId", "intent"}:
        raise DenialUnavailable()
    intent = challenge["intent"]
    validate_intent(intent)
    adopted = _router_model_adoption(router, deployment_id)
    if adopted is None:
        return None
    row = router.get_model_info(deployment_id)
    info, params = row["model_info"], row.get("litellm_params")
    expected = {"dw_provider_id": str(intent["providerId"]),
                "dw_credential_version": str(intent["credentialVersion"]),
                "dw_credential_origin_command_id": intent["originCommandId"],
                "dw_credential_operation_id": intent["operationId"]}
    name = f"dw-provider-{intent['providerId']}-c{intent['credentialVersion']}"
    if any(info.get(key) != value for key, value in expected.items()) or not isinstance(params, Mapping) \
            or params.get("litellm_credential_name") != name or "api_key" in params:
        raise DenialUnavailable()
    kwargs = dict(params)
    load_credentials(kwargs)
    material = kwargs.get("api_key")
    try:
        adopted["credentialProof"] = proof.create(intent, challenge["keyId"], material)
    finally:
        kwargs.pop("api_key", None)
    return adopted


def _router_cost_adoption(router, deployment_id, cost_map, source):
    """Read this process's actual native cost row. No fee calculation or qualification."""
    adopted = _router_model_adoption(router, deployment_id)
    if adopted is None:
        return None
    row = router.get_model_info(deployment_id)
    info, raw = row["model_info"], cost_map.get(deployment_id)
    if not isinstance(raw, Mapping) or not 1 <= len(raw) <= 1024 \
            or not isinstance(source, Mapping) or set(source) != {
                "source", "url", "is_env_forced", "fallback_reason", "loaded_at", "source_revision", "etag"} \
            or source["source"] != "local" or source["is_env_forced"] is not True \
            or any(source[key] is not None for key in ("url", "fallback_reason", "etag")):
        raise DenialUnavailable()
    numeric = {"dw_model_id", "dw_model_revision", "dw_price_revision", "dw_provider_id",
               "dw_provider_config_version", "dw_credential_version"}
    metadata = numeric | {"dw_contract", "dw_origin_command_id", "dw_operation_id",
                          "dw_credential_origin_command_id", "dw_credential_operation_id", "dw_currency",
                          "dw_cost_catalog_id", "dw_cost_catalog_version", "dw_cost_catalog_digest",
                          "dw_effective_cost_digest"}
    for field in metadata:
        expected, actual = info.get(field), raw.get(field)
        if expected is None or actual is None or type(actual) is bool:
            raise DenialUnavailable()
        try:
            equal = (Decimal(str(actual)) == Decimal(str(expected)) if field in numeric else actual == expected)
        except InvalidOperation:
            raise DenialUnavailable() from None
        if not equal:
            raise DenialUnavailable()
    if info["dw_currency"] != "CNY":
        raise DenialUnavailable()
    # Forward all potential pricing names, including unknown ones. The fixed
    # Java schema refuses extra/unsupported fees instead of silently filtering them.
    pricing = {name: value for name, value in raw.items() if type(name) is str
               and not name.startswith("dw_") and value is not None
               and any(word in name for word in ("cost", "pricing", "price", "billing", "multiplier", "discount", "fee"))}
    if not pricing or len(json.dumps(pricing, allow_nan=False).encode("utf-8")) > 65_536:
        raise DenialUnavailable()
    # Copy nested structures; never include raw model params, credentials or unrelated metadata.
    adopted["costObservation"] = {"catalog": dict(source), "pricing": json.loads(json.dumps(pricing, allow_nan=False)),
                                  "declaredCurrency": info["dw_currency"]}
    retention = _installed_price_retention()
    if retention is not None:
        adopted["costObservation"]["priceRetention"] = retention
    off_peak = pricing.get("off_peak_pricing")
    if isinstance(off_peak, Mapping) and "off_peak_dates" in off_peak:
        extensions = _installed_pricing_extensions()
        if not extensions:
            raise DenialUnavailable()
        adopted["costObservation"]["pricingExtensions"] = extensions
    return adopted


class PolicyApplication:
    def __init__(self, native_app, policy, callbacks, validate_startup, process_control, model_adoption=None,
                 credential_adoption=None, cost_adoption=None, team_permission_writes=False, team_auth_object=None,
                 key_permission_writes=False, pricing_extensions=None, live_health=None):
        self._native_app = native_app
        self._policy = policy
        self._callbacks = callbacks
        self._validate_startup = validate_startup
        self._ready = False
        self._capture = CaptureMiddleware(self._dispatch, legacy_metadata=isinstance(policy, NativePolicy))
        self._process = process_control
        self._ingress = ProcessIngress(self._capture, process_control, model_adoption, credential_adoption, cost_adoption,
                                       team_permission_writes, team_auth_object, key_permission_writes, pricing_extensions, live_health)

    async def __call__(self, scope, receive, send):
        await self._ingress(scope, receive, send)

    async def _dispatch(self, scope, receive, send):
        if scope["type"] == "lifespan":
            async def lifecycle(message):
                if message["type"] == "lifespan.startup.complete":
                    # Native config loading must finish before callback registration.
                    master = self._validate_startup()
                    callbacks = self._callbacks()
                    if not isinstance(callbacks, list) or any(isinstance(item, (NativePolicy, SessionPolicy)) for item in callbacks):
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
            await terminal_response(send, getattr(self._policy, "source_unavailable", SOURCE_UNAVAILABLE))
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
                await reject_output(captured.execution_failure_code or EXECUTION_EXPIRED)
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
        if isinstance(self._policy, SessionPolicy):
            # No task deadline, watcher, registration or finish command on this path.
            await self._native_app(scope, receive, native_response)
            return
        timeout = asyncio.timeout(None)
        try:
            async with timeout:
                captured.execution_timeout = timeout
                await self._native_app(scope, receive, native_response)
                completed = not captured.deadline_elapsed()
            if captured.deadline_elapsed():
                await reject_output(captured.execution_failure_code or EXECUTION_EXPIRED)
        except TimeoutError:
            if not timeout.expired():
                raise
            captured.execution_expired = True
            captured.admission_closed = True
            await reject_output(captured.execution_failure_code or EXECUTION_EXPIRED)
        finally:
            captured.execution_timeout = None
            await self._policy.close(captured, completed and finished)


def _installed_team_permission_source():
    """Enable handler-result recovery only for the reviewed awaited native update."""
    try:
        module = importlib.import_module("litellm.proxy.management_endpoints.team_endpoints")
        path = Path(module.__file__).resolve()
        return path.is_relative_to(Path("/app/.venv")) and hashlib.sha256(path.read_bytes()).hexdigest() == TEAM_SOURCE_SHA256
    except (ImportError, OSError, TypeError):
        return False


def _installed_key_permission_source():
    """Keep unknown-result recovery tied to the reviewed native Key update handler."""
    try:
        module = importlib.import_module("litellm.proxy.management_endpoints.key_management_endpoints")
        path = Path(module.__file__).resolve()
        return path.is_relative_to(Path("/app/.venv")) and hashlib.sha256(path.read_bytes()).hexdigest() == KEY_SOURCE_SHA256 \
            and _installed_team_permission_source()
    except (ImportError, OSError, TypeError):
        return False


async def _native_team_auth_object(team_id):
    # Use the same cache-first native getter as ordinary Key authentication.
    # A miss may warm the native cache from DB; never force-refresh a stale entry or rerun budget authentication.
    for module, expected in AUTH_SOURCES.items():
        path = Path(importlib.import_module(module).__file__).resolve()
        if not path.is_relative_to(Path("/app/.venv")) or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise DenialUnavailable()
    from litellm.proxy import proxy_server
    from litellm.proxy.auth.auth_checks import get_team_object
    from litellm.proxy._types import LiteLLM_TeamTableCachedObj

    if proxy_server.user_custom_auth is not None:
        raise DenialUnavailable()
    team = await get_team_object(team_id=team_id, prisma_client=proxy_server.prisma_client,
                                 user_api_key_cache=proxy_server.user_api_key_cache,
                                 proxy_logging_obj=proxy_server.proxy_logging_obj)
    if not isinstance(team, LiteLLM_TeamTableCachedObj):
        raise DenialUnavailable()
    return team.model_dump()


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
        certificate_sha256=os.environ.get("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256", ""),
        ca_file=os.environ.get("DASWORK_NATIVE_CONTROL_CA_FILE", ""),
        certificate_file=os.environ.get("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE", ""),
        private_key_file=os.environ.get("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE", ""),
    )
    profile = os.environ.get("DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE", SESSION_CONTRACT)
    if profile != SESSION_CONTRACT:
        raise DenialUnavailable()
    control = MtlsControlClient(configuration)
    policy = SessionPolicy(control)
    import litellm
    from litellm.proxy import proxy_server
    from litellm.utils import load_credentials_from_list
    from litellm.litellm_core_utils.get_model_cost_map import get_model_cost_map_source_info
    content_proof = CredentialContentProof.load(os.environ.get("DASWORK_NATIVE_CONTENT_PROOF_FILE", ""))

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

    async def credential_adoption(deployment_id, challenge):
        async with proxy_server.MODEL_RECONCILE_LOCK:
            return _router_credential_adoption(proxy_server.llm_router, deployment_id, challenge,
                                               content_proof, load_credentials_from_list)

    async def cost_adoption(deployment_id):
        async with proxy_server.MODEL_RECONCILE_LOCK:
            before, cost_map = get_model_cost_map_source_info(), litellm.model_cost
            result = _router_cost_adoption(proxy_server.llm_router, deployment_id, cost_map, before)
            if before != get_model_cost_map_source_info() or cost_map is not litellm.model_cost:
                raise DenialUnavailable()
            return result

    return PolicyApplication(proxy_server.app, policy, lambda: litellm.callbacks, validate_startup,
                             ProcessControl(), model_adoption, credential_adoption, cost_adoption,
                             _installed_team_permission_source(), _native_team_auth_object,
                             _installed_key_permission_source(), _installed_pricing_extensions, _installed_live_health)

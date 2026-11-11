"""Stateless account/session checks after native authentication, before each upstream attempt."""
import json
import re
from contextlib import contextmanager
from datetime import datetime
from functools import wraps
from uuid import UUID

from fastapi import HTTPException
from litellm.constants import LITTELM_INTERNAL_HEALTH_SERVICE_ACCOUNT_NAME
from litellm.exceptions import AuthenticationError
from litellm.integrations.custom_logger import CustomLogger
from litellm.types.proxy.auth.user_api_key_auth import UserAPIKeyAuth

from .context import current_request
from .control import DenialUnavailable, _invalid_constant, _strict_object

CONTRACT = "LITELLM_SESSION_ADMISSION_V1"
PATH = "/enterprise/internal/ai/session-admission"
SOURCE_UNAVAILABLE = "NATIVE_SESSION_CHECK_UNAVAILABLE"
AUTHENTICATION_REQUIRED = "NATIVE_SESSION_AUTHENTICATION_REQUIRED"
_KEY_FINGERPRINT = re.compile(r"[0-9a-f]{64}")


class SessionAdmission:
    def __init__(self, control):
        self._control = control

    async def check(self, fingerprint, request_id):
        if type(fingerprint) is not str or not _KEY_FINGERPRINT.fullmatch(fingerprint):
            raise DenialUnavailable()
        try:
            if type(request_id) is not str or str(UUID(request_id)) != request_id:
                raise DenialUnavailable()
            raw = await self._control.exchange("POST", PATH, {
                "contract": CONTRACT, "presentedKeyFingerprint": fingerprint, "requestId": request_id,
            }, maximum=2048)
            root = json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=_strict_object,
                              parse_constant=_invalid_constant)
            if type(root) is not dict or set(root) != {"code", "msg", "data"} or type(root["code"]) is not int or root["code"] != 200:
                raise DenialUnavailable()
            data = root["data"]
            if type(data) is not dict or set(data) != {"contract", "requestId", "checkedAt"} \
                    or data["contract"] != CONTRACT or data["requestId"] != request_id:
                raise DenialUnavailable()
            checked = data["checkedAt"]
            if type(checked) is not str or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z", checked):
                raise DenialUnavailable()
            datetime.fromisoformat(checked.replace("Z", "+00:00"))
        except (ValueError, TypeError, KeyError, UnicodeError):
            raise DenialUnavailable() from None
        # No result is retained: an observation cannot authorize another attempt.


class SessionPolicy(CustomLogger):
    source_unavailable = SOURCE_UNAVAILABLE

    def __init__(self, control):
        super().__init__()
        self._admission = SessionAdmission(control)
        self._native_responses_guarded = False

    @contextmanager
    def guard_native_responses(self, handler):
        original = handler.async_response_api_handler

        @wraps(original)
        async def guarded(*args, response_api_optional_request_params, **kwargs):
            await self.async_pre_call_deployment_hook({
                "background": response_api_optional_request_params.get("background", False),
                "litellm_metadata": kwargs.get("litellm_metadata"),
            }, "responses")
            return await original(*args, response_api_optional_request_params=response_api_optional_request_params, **kwargs)

        handler.async_response_api_handler = guarded
        self._native_responses_guarded = True
        try:
            yield
        finally:
            self._native_responses_guarded = False
            handler.async_response_api_handler = original

    def _request(self):
        captured = current_request()
        if captured is None or not captured.has_bearer or captured.authentication_failed:
            raise HTTPException(401, AUTHENTICATION_REQUIRED)
        if captured.session_rejection is not None:
            raise HTTPException(400, captured.session_rejection)
        return captured

    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        captured = self._request()
        if data.get("background", False) is not False:
            raise HTTPException(400, "NATIVE_BACKGROUND_NOT_SUPPORTED")
        auth = user_api_key_dict
        # Native JWT-to-key mapping can also return a Virtual Key fingerprint.
        if (not isinstance(auth, UserAPIKeyAuth) or auth.via_virtual_key is not True
                or auth.authenticated_by_custom_auth or auth.is_session_token or auth.jwt_claims is not None
                or type(auth.api_key) is not str or not _KEY_FINGERPRINT.fullmatch(auth.api_key)):
            captured.authentication_failed = True
            raise HTTPException(401, AUTHENTICATION_REQUIRED)
        captured.fingerprint = auth.api_key
        return data

    async def async_pre_call_deployment_hook(self, kwargs, call_type):
        if current_request() is None:
            # LiteLLM creates this identity for health probes after native route authorization.
            metadata = kwargs.get("litellm_metadata")
            auth = metadata.get("user_api_key_auth") if isinstance(metadata, dict) else None
            health_identity = LITTELM_INTERNAL_HEALTH_SERVICE_ACCOUNT_NAME
            if (isinstance(auth, UserAPIKeyAuth)
                    and auth.api_key == health_identity
                    and auth.team_id == health_identity
                    and auth.key_alias == health_identity
                    and kwargs.get("background", False) is False):
                return kwargs
        captured = self._request()
        if captured.fingerprint is None:
            raise HTTPException(401, AUTHENTICATION_REQUIRED)
        if kwargs.get("background", False) is not False:
            raise HTTPException(400, "NATIVE_BACKGROUND_NOT_SUPPORTED")
        if call_type == "aresponses" and self._native_responses_guarded:
            # The native HTTP handler checks direct sends; the bridge uses acompletion.
            # Gateway MCP and file-search emulation can do work before either send.
            if not any(isinstance(tool, dict) and tool.get("type") in ("mcp", "file_search")
                       for tool in (kwargs.get("tools") or ())):
                return kwargs
        try:
            await self._admission.check(captured.fingerprint, captured.request_id)
        except DenialUnavailable:
            captured.session_rejection = SOURCE_UNAVAILABLE
            raise HTTPException(400, SOURCE_UNAVAILABLE) from None
        return kwargs

    async def async_post_call_failure_deployment_hook(self, request_data, exception, call_type, fallback_depth=None):
        captured = current_request()
        if captured is None:
            return
        status = getattr(exception, "status_code", None)
        if status is None:
            status = getattr(exception, "code", None)
        if isinstance(exception, AuthenticationError) or status in (401, "401"):
            captured.authentication_failed = True

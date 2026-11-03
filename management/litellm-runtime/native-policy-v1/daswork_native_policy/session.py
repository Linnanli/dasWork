"""Stateless account/session checks after native authentication, before each upstream attempt."""
import json
import re
from datetime import datetime
from uuid import UUID

from fastapi import HTTPException
from litellm.integrations.custom_logger import CustomLogger

from .context import current_request, current_management_health_check
from .control import DenialUnavailable, _invalid_constant, _strict_object
from .hooks import TERMINATED, authentication_error

CONTRACT = "LITELLM_SESSION_ADMISSION_V1"
PATH = "/enterprise/internal/ai/session-admission"
SOURCE_UNAVAILABLE = "NATIVE_SESSION_CHECK_UNAVAILABLE"


class SessionAdmission:
    def __init__(self, control):
        self._control = control

    async def check(self, fingerprint, request_id):
        if type(fingerprint) is not str or not re.fullmatch(r"[0-9a-f]{64}", fingerprint):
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

    def _request(self):
        captured = current_request()
        if captured is None or captured.fingerprint is None or captured.authentication_failed:
            raise HTTPException(400, TERMINATED)
        if captured.session_rejection is not None:
            raise HTTPException(400, captured.session_rejection)
        return captured

    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        captured = self._request()
        if data.get("background", False) is not False:
            raise HTTPException(400, "NATIVE_BACKGROUND_NOT_SUPPORTED")
        if getattr(user_api_key_dict, "api_key", None) != captured.fingerprint:
            await self._fail(captured)
            raise HTTPException(400, TERMINATED)
        captured.native_authenticated = True
        return data

    async def async_pre_call_deployment_hook(self, kwargs, call_type):
        if current_request() is None and current_management_health_check() is not None:
            from litellm.constants import LITTELM_INTERNAL_HEALTH_SERVICE_ACCOUNT_NAME
            from litellm.types.proxy.auth.user_api_key_auth import UserAPIKeyAuth
            metadata = kwargs.get("litellm_metadata")
            auth = metadata.get("user_api_key_auth") if isinstance(metadata, dict) else None
            if isinstance(auth, UserAPIKeyAuth) and all(getattr(auth, field, None) == LITTELM_INTERNAL_HEALTH_SERVICE_ACCOUNT_NAME
                                                       for field in ("api_key", "team_id", "key_alias")) \
                    and kwargs.get("background", False) is False:
                return kwargs
            raise HTTPException(400, TERMINATED)
        captured = self._request()
        if not captured.native_authenticated:
            raise HTTPException(400, TERMINATED)
        if kwargs.get("background", False) is not False:
            raise HTTPException(400, "NATIVE_BACKGROUND_NOT_SUPPORTED")
        try:
            await self._admission.check(captured.fingerprint, captured.request_id)
        except DenialUnavailable:
            captured.session_rejection = SOURCE_UNAVAILABLE
            raise HTTPException(400, SOURCE_UNAVAILABLE) from None
        return kwargs

    async def _fail(self, captured):
        # There is no legacy task-generation denial, credential replacement or resend.
        captured.authentication_failed = True
        return HTTPException(400, TERMINATED)

    async def async_post_call_failure_hook(self, request_data, original_exception, user_api_key_dict, traceback_str=None):
        captured = current_request()
        if captured is not None and (captured.authentication_failed or authentication_error(original_exception)):
            return await self._fail(captured)

    async def async_post_call_failure_deployment_hook(self, request_data, exception, call_type, fallback_depth=None):
        captured = current_request()
        if captured is not None and (captured.authentication_failed or authentication_error(exception)):
            await self._fail(captured)

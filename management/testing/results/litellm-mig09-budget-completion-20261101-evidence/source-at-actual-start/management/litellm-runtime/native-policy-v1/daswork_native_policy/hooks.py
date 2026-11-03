"""Native LiteLLM callbacks; HTTP observations never grant native qualification."""
import asyncio
from fastapi import HTTPException
from litellm.exceptions import AuthenticationError
from litellm.integrations.custom_logger import CustomLogger

from .context import current_request

TERMINATED = "NATIVE_AUTHENTICATION_TERMINATED"
SOURCE_UNAVAILABLE = "NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE"


class MissingAdmission:
    """No production request/turn authority exists yet. Never infer one."""
    async def observe(self, captured, authenticated_key, data):
        raise HTTPException(status_code=400, detail=SOURCE_UNAVAILABLE)

    async def claim(self, captured, request_data):
        raise HTTPException(status_code=400, detail=SOURCE_UNAVAILABLE)


def authentication_error(exception):
    if isinstance(exception, AuthenticationError):
        return True
    # A generic permission/licensing/budget 403 is not a Key authentication error.
    value = getattr(exception, "status_code", None)
    if value is None:
        value = getattr(exception, "code", None)
    return type(value) in (str, int) and value in (401, "401")


class NativePolicy(CustomLogger):
    def __init__(self, denial_client, admission=None):
        super().__init__()
        self._denial = denial_client
        self._admission = admission if admission is not None else MissingAdmission()

    @staticmethod
    def _request():
        captured = current_request()
        if captured is None or captured.fingerprint is None:
            raise HTTPException(status_code=400, detail=SOURCE_UNAVAILABLE)
        if captured.authentication_failed:
            raise HTTPException(status_code=400, detail=TERMINATED)
        return captured

    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        captured = self._request()
        # Native background/polling can outlive its HTTP handler. It has no
        # first-phase business lifecycle/drain contract and must not dispatch.
        if data.get("background", False) is not False:
            raise HTTPException(status_code=400, detail="NATIVE_BACKGROUND_NOT_SUPPORTED")
        # Confirm native auth resolved the same actual token; this alone grants nothing.
        if getattr(user_api_key_dict, "api_key", None) != captured.fingerprint:
            raise HTTPException(status_code=400, detail=SOURCE_UNAVAILABLE)
        await self._admission.observe(captured, user_api_key_dict, data)
        return data

    async def async_pre_call_deployment_hook(self, kwargs, call_type):
        captured = self._request()
        if kwargs.get("background", False) is not False:
            raise HTTPException(status_code=400, detail="NATIVE_BACKGROUND_NOT_SUPPORTED")
        await self._admission.claim(captured, kwargs)
        return kwargs

    async def close(self, captured, transport_finished):
        close = getattr(self._admission, "close", None)
        if close is not None:
            await close(captured, transport_finished)

    async def _fail(self, captured):
        # Shared by this request's Router tasks before awaiting the control POST.
        # Swallowed deployment-failure exceptions cannot reopen a subsequent send.
        captured.authentication_failed = True
        if not captured.denial_attempted and captured.fingerprint is not None:
            captured.denial_attempted = True
            captured.denial_task = asyncio.create_task(self._record_denial(captured))
        if captured.denial_task is not None:
            # Every callback waits for the original control result. Caller cancellation
            # does not cancel that bounded POST or leave an unobserved task exception.
            await asyncio.shield(captured.denial_task)
        return HTTPException(status_code=400, detail=TERMINATED)

    async def _record_denial(self, captured):
        try:
            captured.denial_receipt = await self._denial.deny(captured.fingerprint)
        except Exception:
            # No receipt is fabricated. Normal admission still needs the independent
            # control plane; this worker-local flag cannot prove a durable denial.
            captured.denial_receipt = None

    async def async_post_call_failure_deployment_hook(self, request_data, exception, call_type, fallback_depth=None):
        captured = current_request()
        if captured is not None and (captured.authentication_failed or authentication_error(exception)):
            await self._fail(captured)

    async def async_post_call_failure_hook(self, request_data, original_exception, user_api_key_dict, traceback_str=None):
        captured = current_request()
        if captured is not None and (captured.authentication_failed or authentication_error(original_exception)):
            return await self._fail(captured)
        return None

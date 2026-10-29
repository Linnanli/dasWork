"""Test only: native HTTP authentication/cache plus production Team writes.

Stop at the authenticated admission boundary. The explicit test license does not
establish Main confirmation, business admission, provider success or fleet readiness.
"""
import atexit
import json
import os
from uuid import uuid4
from pathlib import Path
from urllib.parse import urlparse
from unittest.mock import patch

from fastapi import HTTPException

from daswork_native_policy.app import create_app as production_app

OBSERVATIONS = Path("/tmp/native-permission-sync-authentication.jsonl")
DISPATCHES = Path("/tmp/native-permission-sync-unexpected-dispatch.jsonl")
TEAM_WRITES = Path("/tmp/native-permission-sync-team-writes.jsonl")
ACCEPTED = "EXPLICIT_FIXTURE_NATIVE_AUTHENTICATED_NO_BUSINESS_ADMISSION"


class AuthenticationBoundary:
    def __init__(self, control):
        self.control = control

    async def observe(self, captured, authenticated_key, data):
        from litellm.proxy import proxy_server

        cached = await proxy_server.user_api_key_cache.async_get_cache(key=captured.fingerprint)
        value = {"route": data["model"], "nativeAuthenticationCachePresent": cached is not None,
                 "explicitTestLicense": proxy_server.premium_user,
                 "processId": self.control.snapshot(str(uuid4()))["processId"]}
        with OBSERVATIONS.open("a") as output:
            output.write(json.dumps(value, separators=(",", ":")) + "\n")
        raise HTTPException(status_code=400, detail=ACCEPTED)

    async def claim(self, captured, request_data):
        with DISPATCHES.open("a") as output:
            output.write("UNEXPECTED_DISPATCH\n")
        raise AssertionError("This fixture must never reach model dispatch")


def create_app():
    database = urlparse(os.environ["DATABASE_URL"])
    if (os.environ.get("DASWORK_NATIVE_PERMISSION_SYNC_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"
            or database.hostname != "permission-sync-postgres" or database.path != "/native_permission_sync"):
        raise RuntimeError("Requires the isolated native permission sync fixture")
    from litellm.proxy.auth.litellm_license import LicenseCheck
    license_mock = patch.object(LicenseCheck, "is_premium", return_value=True)
    license_mock.start()
    atexit.register(license_mock.stop)
    print("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT LICENSE ACCEPTANCE", flush=True)
    try:
        application = production_app()
    except BaseException:
        license_mock.stop()
        raise
    application._policy._admission = AuthenticationBoundary(application._ingress._control)
    native = application._native_app

    async def observe_native(scope, receive, send):
        if scope.get("type") == "http" and scope.get("method") == "POST" and scope.get("path") == "/team/update":
            # Count original handler invocations, including no-op retries; never count spend flushes as permission writes.
            with TEAM_WRITES.open("a") as output:
                output.write(json.dumps({"processId": application._ingress._control.snapshot(str(uuid4()))["processId"],
                                         "path": "/team/update", "method": "POST"}, separators=(",", ":")) + "\n")
        await native(scope, receive, send)

    application._native_app = observe_native
    return application

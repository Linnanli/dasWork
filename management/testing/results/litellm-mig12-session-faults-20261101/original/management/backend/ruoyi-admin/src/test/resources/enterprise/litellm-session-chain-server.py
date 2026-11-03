"""Isolated session-chain licence fixture. All authentication, budgets and Hook code are production code."""
import os
from urllib.parse import urlsplit
from unittest.mock import patch

import uvicorn

database = urlsplit(os.environ.get("DATABASE_URL", ""))
if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
        or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"
        or database.hostname != "native-postgres" or database.path != "/native_keys"):
    raise SystemExit("Mock licence requires the owned session-chain test database")

from litellm.proxy.auth.litellm_license import LicenseCheck
from daswork_native_policy.app import create_app

print("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT FORMAL ACCEPTANCE", flush=True)
with patch.object(LicenseCheck, "is_premium", return_value=True):
    uvicorn.run(create_app(), host="0.0.0.0", port=4000, lifespan="on",
                ssl_keyfile="/test-native/server.key", ssl_certfile="/test-native/server.crt")

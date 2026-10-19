"""Test-only launcher. No production artifact imports this module."""
import os
from urllib.parse import urlsplit


def main():
    enabled = os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE", "0")
    if enabled not in ("0", "1"):
        raise SystemExit("Invalid test license mode")
    if enabled == "0":
        from litellm.proxy.proxy_cli import run_server
        run_server()
        return

    database = urlsplit(os.environ.get("DATABASE_URL", ""))
    if (os.environ.get("DASWORK_NATIVE_CONTRACT_TEST") != "1"
            or database.hostname != "key-postgres"
            or database.path != "/native_keys"):
        raise SystemExit("Mock license requires the isolated native contract fixture")

    from unittest.mock import patch
    from litellm.proxy.auth.litellm_license import LicenseCheck
    print("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT LICENSE ACCEPTANCE", flush=True)
    with patch.object(LicenseCheck, "is_premium", return_value=True):
        from litellm.proxy.proxy_cli import run_server
        run_server()


if __name__ == "__main__":
    main()

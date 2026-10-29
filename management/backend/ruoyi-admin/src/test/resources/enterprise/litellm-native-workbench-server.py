"""Isolated workbench fixture: native auth/budgets/policy, explicit test license only."""
import atexit
import os
import subprocess
import threading
from urllib.parse import urlsplit
from unittest.mock import patch

from native_java_server import Observed, Relay, RelayServer, install_control_observation


def require_isolated_fixture():
    database = urlsplit(os.environ.get("DATABASE_URL", ""))
    if (os.environ.get("DASWORK_NATIVE_CONTRACT_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"
            or database.hostname != "key-postgres"
            or database.path != "/native_keys"):
        raise SystemExit("Mock license requires the isolated native contract fixture")


def start_fixture():
    require_isolated_fixture()
    install_control_observation()
    relay = RelayServer(("127.0.0.1", 0), Relay)
    thread = threading.Thread(target=relay.serve_forever, daemon=True)
    thread.start()
    os.environ["DASWORK_NATIVE_CONTROL_ORIGIN"] = "https://localhost:" + str(relay.server_address[1])
    from litellm.proxy.auth.litellm_license import LicenseCheck
    license_mock = patch.object(LicenseCheck, "is_premium", return_value=True)
    license_mock.start()
    print("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT LICENSE ACCEPTANCE", flush=True)
    return relay, thread, license_mock


def stop_fixture(relay, thread, license_mock):
    license_mock.stop()
    relay.shutdown()
    relay.server_close()
    thread.join(5)


def install_cli_fixture():
    """Test-only preload; keep the serving process on the exact supported uvicorn CLI."""
    resources = start_fixture()
    try:
        from daswork_native_policy import app
        original = app.create_app
        app.create_app = lambda: Observed(original())
    except BaseException:
        stop_fixture(*resources)
        raise
    atexit.register(stop_fixture, *resources)


def main():
    require_isolated_fixture()
    subprocess.run(["prisma", "db", "push", "--schema=/app/schema.prisma", "--skip-generate"], check=True)
    resources = start_fixture()
    try:
        import uvicorn
        from daswork_native_policy.app import create_app
        uvicorn.run(Observed(create_app()), host="0.0.0.0", port=8443,
                    ssl_keyfile="/tests/server.key", ssl_certfile="/tests/server.crt", lifespan="on")
    finally:
        stop_fixture(*resources)


if __name__ == "__main__":
    main()

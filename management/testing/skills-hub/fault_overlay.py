"""Generate a disposable Compose override only for the dwhub acceptance environment."""

import json
import os
from pathlib import Path
import re
import sys

# This code is appended to a temporary copy only. Do not include it in the gateway image.
MIDDLEWARE = """
class _HubReplyFault:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        import asyncio
        from pathlib import Path

        path = scope.get("path", "")
        if scope.get("method") != "PUT" or not path.endswith("/approve"):
            return await self.app(scope, receive, send)
        target, _, fault = Path("/run/hub-check/control").read_text().strip().partition("|")
        if path != "/skill-hub/submissions/" + target + "/approve":
            return await self.app(scope, receive, send)
        if fault == "rescan":
            # Keep the gap between Java's last GET /scan and the native approval transaction open.
            await asyncio.sleep(5)
        replaced = False

        async def transmit(message):
            nonlocal replaced
            if message["type"] == "http.response.start" and message["status"] == 200:
                print("HUB_TEST_COMMITTED", fault, flush=True)
                if fault == "delay":
                    await asyncio.sleep(12)
                elif fault == "504":
                    replaced = True
                    await send({"type":"http.response.start", "status":504,
                                "headers":[(b"content-type",b"application/json"),(b"content-length",b"2")]})
                    await send({"type":"http.response.body","body":b"{}"})
            if not replaced:
                await send(message)

        return await self.app(scope, receive, transmit)


app.add_middleware(_HubReplyFault)
"""


def main():
    root = Path(__file__).resolve().parents[3]
    target = Path(sys.argv[1]).resolve()
    if not re.fullmatch("dwhub[a-z0-9]+", os.environ["DASWORK_HUB_PROJECT"]) or target.is_relative_to(root):
        raise ValueError("Use a temporary directory outside the repository and a dwhub test project")
    target.mkdir(mode=0o700, exist_ok=True)
    (target / "control").write_text("")
    proxy = root / "litellm/litellm/proxy/proxy_server.py"
    (target / "proxy_server.py").write_text(proxy.read_text() + MIDDLEWARE)
    native = (
        (root / "deployments/daswork/native.yaml")
        .read_text()
        .replace("timeout_seconds: 180", "timeout_seconds: 45")
    )
    (target / "native.yaml").write_text(native)
    override = {
        "services": {
            "litellm": {
                "volumes": [
                    f"{target}:/run/hub-check:ro",
                    f"{target}/proxy_server.py:/app/.venv/lib/python3.13/site-packages/litellm/proxy/proxy_server.py:ro",
                    f"{target}/native.yaml:/etc/daswork/native.yaml:ro",
                ]
            }
        }
    }
    (target / "fault.yaml").write_text(json.dumps(override))
    (target / "wrong-key.yaml").write_text(
        json.dumps(
            {"services": {"skill-scanner": {"environment": {"SKILL_SCANNER_API_KEY": "invalid-for-test-only"}}}}
        )
    )


if __name__ == "__main__":
    main()

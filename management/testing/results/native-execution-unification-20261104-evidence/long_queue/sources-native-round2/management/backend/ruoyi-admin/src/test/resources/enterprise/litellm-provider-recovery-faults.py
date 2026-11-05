"""Owned L16 transport fixture; production credential handlers still execute the write."""
import json
import os
import re
from pathlib import Path


class ProviderRecoveryFaultBoundary:
    def __init__(self, app):
        if (os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") != "PROVIDER_RECOVERY"
                or os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
                or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
            raise RuntimeError("Provider recovery requires the owned synthetic fixture")
        self.app = app
        self.root = Path("/test-native-faults")

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        if (scope.get("type") != "http" or scope.get("method") != "PATCH"
                or not re.fullmatch(r"/credentials/dw-provider-[1-9][0-9]*-managed", path)):
            return await self.app(scope, receive, send)
        marker = self.root / "provider-credential-mask-ack"
        masked = marker.exists()
        if masked:
            marker.unlink()  # One attempt only, never an automatic retry script.
        status = None

        async def observed(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            if not masked:
                await send(message)

        await self.app(scope, receive, observed)
        if masked:
            await send({"type": "http.response.start", "status": 503,
                        "headers": [(b"content-type", b"application/json")]})
            await send({"type": "http.response.body",
                        "body": b'{"error":{"message":"Owned credential acknowledgement unavailable"}}'})
        event = {"action": "CREDENTIAL_PATCH", "nativeStatus": status,
                 "deliveredStatus": 503 if masked else status, "masked": masked}
        with (self.root / "provider-credential-writes.jsonl").open("a") as output:
            output.write(json.dumps(event) + "\n")

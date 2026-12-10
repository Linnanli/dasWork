"""Owned deletion transport barriers; actual pinned handlers, no license or business response mock."""
import asyncio
import json
import os
import re
import time
from pathlib import Path

from litellm.proxy import proxy_cli, proxy_server


class NativeDeletionFaultBoundary:
    def __init__(self, app):
        if os.environ.get("DASWORK_NATIVE_DELETION_CHAIN_TEST") != "1":
            raise RuntimeError("Explicit owned deletion fixture required")
        self.app = app
        self.root = Path("/test-native-deletion-faults")

    def record(self, value):
        # Fixed metadata only; never request/response bodies, headers, paths or secrets.
        descriptor = os.open(self.root / "events.jsonl", os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(descriptor, "a") as output:
            output.write(json.dumps(value) + "\n")

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            return await self.app(scope, receive, send)
        path, method = scope.get("path", ""), scope.get("method")
        kind = ("MODEL" if method == "POST" and path == "/model/delete" else
                "CREDENTIAL" if method == "DELETE" and
                re.fullmatch(r"/credentials/dw-provider-[1-9][0-9]*-managed", path) else None)
        if kind is None:
            if re.fullmatch(r"/(?:v1/)?(?:responses|chat/completions)", path):
                self.record({"kind": "INFERENCE", "stage": "ENTERED"})
            return await self.app(scope, receive, send)
        marker = self.root / (kind.lower() + "-plan.json")
        plan = None
        if marker.exists():
            plan = json.loads(marker.read_text())
            marker.unlink()  # Only this attempt consumes the explicit plan.
            if (plan.get("mode") not in ("HOLD", "MASK_ACK") or
                    not re.fullmatch(r"[a-f0-9-]{36}", plan.get("id", ""))):
                raise RuntimeError("Invalid owned deletion plan")
        base = {"kind": kind, "id": plan["id"] if plan else None,
                "mode": plan["mode"] if plan else "PASS"}
        self.record({**base, "stage": "ENTERED"})
        if plan and plan["mode"] == "HOLD":
            started = time.monotonic()
            release = self.root / (plan["id"] + "-release")
            while not release.exists() and time.monotonic() - started < 8:
                await asyncio.sleep(0.02)
            elapsed = round((time.monotonic() - started) * 1000)
            if not release.exists():
                self.record({**base, "stage": "HOLD_EXPIRED", "elapsedMs": elapsed})
                await send({"type": "http.response.start", "status": 503,
                            "headers": [(b"content-type", b"application/json")]})
                return await send({"type": "http.response.body", "body": b'{"error":"Owned deletion hold expired"}'})
            release.unlink()
            self.record({**base, "stage": "RELEASED", "elapsedMs": elapsed})
        status = None
        masked = bool(plan and plan["mode"] == "MASK_ACK")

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
            await send({"type": "http.response.body", "body": b'{"error":"Owned deletion acknowledgement unavailable"}'})
        self.record({**base, "stage": "COMPLETED", "nativeStatus": status,
                     "deliveredStatus": 503 if masked else status})


proxy_server.app.add_middleware(NativeDeletionFaultBoundary)
proxy_cli.run_server()

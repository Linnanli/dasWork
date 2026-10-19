"""Test only: actual packaged LiteLLM -> TLS byte relay -> Java/PG.

The relay does not terminate TLS. No license, authentication, admission or HTTP
client is mocked. Java business/runtime/price preparation remains a fixture.
"""
import asyncio
from dataclasses import asdict
import hashlib
import json
import os
from pathlib import Path
import sys
import httpx

from daswork_native_policy.app import create_app
from daswork_native_policy.control import DenialUnavailable

KEY = "sk-explicit-prepared-native-authentication-fixture"
FINGERPRINT = hashlib.sha256(KEY.encode()).hexdigest()
TERMINATED = "NATIVE_AUTHENTICATION_TERMINATED"
UNAVAILABLE = "NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE"


class ObservedControl:
    """Record actual admission transport without supplying any authority."""
    def __init__(self, delegate):
        self.delegate, self.calls = delegate, []

    async def exchange(self, method, path, payload=None):
        self.calls.append({"method": method, "path": path, "payload": payload})
        return await self.delegate.exchange(method, path, payload)


class ObservedDenial:
    """Record real control outcomes without changing the underlying client."""
    def __init__(self, delegate):
        self.delegate = delegate
        self.calls = []

    async def deny(self, fingerprint):
        call = {"fingerprint": fingerprint, "receipt": None}
        self.calls.append(call)
        try:
            receipt = await self.delegate.deny(fingerprint)
            call["receipt"] = asdict(receipt)
            return receipt
        except DenialUnavailable:
            call["unavailable"] = True
            raise


async def main(mode):
    # Keep hostname verification against the original localhost certificate.
    # Only encrypted bytes traverse Testcontainers' host-port forwarding.
    async def relay(reader, writer):
        peer = None
        try:
            remote, peer = await asyncio.open_connection("host.testcontainers.internal", int(os.environ["CONTROL_HOST_PORT"]))
            async def copy(source, destination):
                while block := await source.read(16384):
                    destination.write(block)
                    await destination.drain()
            one = asyncio.create_task(copy(reader, peer))
            two = asyncio.create_task(copy(remote, writer))
            done, pending = await asyncio.wait((one, two), return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            await asyncio.gather(*done, *pending, return_exceptions=True)
        finally:
            for connection in (peer, writer):
                if connection is not None:
                    connection.close()
                    await connection.wait_closed()

    server = await asyncio.start_server(relay, "127.0.0.1", 0)
    os.environ["DASWORK_NATIVE_CONTROL_ORIGIN"] = "https://localhost:" + str(server.sockets[0].getsockname()[1])
    config = Path("/tmp/native-authentication-probe.yaml")
    config.write_text("model_list: []\ngeneral_settings: {}\n")
    os.environ["CONFIG_FILE_PATH"] = str(config)
    app = create_app()
    observed = ObservedDenial(app._policy._denial)
    app._policy._denial = observed
    admission_control = ObservedControl(app._policy._admission._control)
    app._policy._admission._control = admission_control
    incoming, outgoing = asyncio.Queue(), asyncio.Queue()
    lifespan = asyncio.create_task(app({"type": "lifespan", "asgi": {"version": "3.0", "spec_version": "2.0"}, "state": {}}, incoming.get, outgoing.put))
    try:
        await incoming.put({"type": "lifespan.startup"})
        ready = await asyncio.wait_for(outgoing.get(), 45)
        assert ready["type"] == "lifespan.startup.complete", ready["type"]
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://explicit-native-fixture", timeout=10) as client:
            master = {"Authorization": "Bearer " + os.environ["LITELLM_MASTER_KEY"]}
            async def admin(path, body):
                reply = await client.post(path, headers=master, json=body)
                assert reply.status_code == 200, (path, reply.status_code, reply.text)
                return reply.json()
            async def invoke(key):
                request = client.build_request("POST", "/v1/responses", headers={"Authorization": "Bearer " + key, "x-codex-turn-metadata": '{"thread_id":"thread-fixture","turn_id":"turn-fixture"}'}, json={"model": "fixture", "input": "local authentication fixture only", "metadata": {"taskId": "caller-forged", "api_key": FINGERPRINT}})
                reply = await client.send(request)
                assert reply.status_code == 400, (reply.status_code, reply.text)
                if key == KEY and admission_control.calls:
                    assert admission_control.calls[0]["payload"]["requestDigest"] == hashlib.sha256(request.content).hexdigest()
                return reply.text

            if mode != "denial-only":
                generated = await admin("/key/generate", {"key": KEY, "key_alias": "explicit-native-authentication-fixture", "duration": "5m", "models": []})
                assert generated["key"] == KEY
                assert UNAVAILABLE in await invoke(KEY)
                assert not observed.calls, "Valid native authentication cannot create admission or a denial receipt"
                assert len(admission_control.calls) == 1, "Actual native authentication must reach business control"
                control_call = admission_control.calls[0]
                assert control_call["method"] == "POST" and control_call["path"] == "/enterprise/internal/ai/native-request-holds"
                assert control_call["payload"]["authenticatedKeyFingerprint"] == FINGERPRINT
                assert control_call["payload"]["nativeThreadId"] == "thread-fixture"
                assert control_call["payload"]["nativeTurnId"] == "turn-fixture"
                assert TERMINATED in await invoke(FINGERPRINT)
                assert len(observed.calls) == 1
                assert observed.calls[0]["fingerprint"] == hashlib.sha256(FINGERPRINT.encode()).hexdigest()
                assert observed.calls[0]["receipt"] is None
                if mode in ("deleted", "rollback"):
                    await admin("/key/delete", {"keys": [KEY]})
                elif mode == "expired":
                    await admin("/key/update", {"key": KEY, "duration": "1s"})
                    await asyncio.sleep(1.25)
                elif mode == "blocked":
                    await admin("/key/block", {"key": KEY})
                else:
                    raise AssertionError("Unknown explicit fixture mode")

            before = len(observed.calls)
            assert TERMINATED in await invoke(KEY)
            assert len(observed.calls) == before + 1
            first = observed.calls[-1]
            assert first["fingerprint"] == FINGERPRINT
            if mode == "rollback":
                assert first["receipt"] is None
            else:
                assert first["receipt"] is not None
                assert TERMINATED in await invoke(KEY)
                assert observed.calls[-1]["receipt"] == first["receipt"], "An explicit new request must retain the original immutable PG receipt"
            result = {"mode": mode, "nativeAuthenticationAcceptedButAdmissionDenied": mode != "denial-only", "nativeAuthenticationObservedAtControlButDenied": len(admission_control.calls) == 1, "admissionControlCalls": admission_control.calls, "presentedFingerprintSpoofCannotSelectOriginal": mode != "denial-only", "terminalStatus": 400, "terminalCode": TERMINATED, "controlCalls": observed.calls, "receipt": first["receipt"], "providerConfigured": False, "productionQualification": False}
        await incoming.put({"type": "lifespan.shutdown"})
        stopped = await asyncio.wait_for(outgoing.get(), 30)
        assert stopped["type"] == "lifespan.shutdown.complete"
        await lifespan
        print("DASWORK_NATIVE_AUTHENTICATION_RESULT=" + json.dumps(result, separators=(",", ":")), flush=True)
    finally:
        if not lifespan.done():
            lifespan.cancel()
            await asyncio.gather(lifespan, return_exceptions=True)
        server.close()
        await server.wait_closed()


if __name__ == "__main__":
    asyncio.run(asyncio.wait_for(main(sys.argv[1]), 100))

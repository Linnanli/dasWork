"""Test only: real native HTTPS/Router -> Java mTLS/PG -> local Provider HTTP.

The Java test signs Main's original V2 proof. Subject/credential/price preparation
and the supplier are explicit fixtures; this is not Desktop or budget acceptance.
Only the lost-ACK case suppresses a real, already committed admission response.
"""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import socket
import ssl
import sys
import threading
import time

import httpx
import uvicorn

from daswork_native_policy.app import create_app
from daswork_native_policy.atomic_admission import ADMISSION_PROFILE, REGISTRATION_PATH
from daswork_native_policy.control import DenialUnavailable

KEY = "sk-explicit-prepared-native-authentication-fixture"
MODEL = "dw-model-200-r1-p2"
PROMPT = "真实 V2 JSON/SSE 与 Java 原子准入联验；仅使用本地 Provider"


class ObservedControl:
    def __init__(self, delegate, mode):
        self.delegate, self.mode, self.calls = delegate, mode, []
        self.admission_committed = False
        self.proof_observed = False

    async def exchange(self, method, path, payload=None):
        call = {"method": method, "path": path}
        self.calls.append(call)
        started = time.monotonic()
        try:
            result = await self.delegate.exchange(method, path, payload)
        except Exception as error:
            call["transportFailure"] = type(error).__name__
            raise
        finally:
            call["durationMs"] = round((time.monotonic() - started) * 1000)
            Path("/tmp/native-atomic-markers/control-observation.json").write_text(json.dumps(self.calls))
        data = json.loads(result)["data"]
        original = data.get("registration", data)
        call["receivedState"] = original.get("state")
        if path.endswith("/execution-deadline"):
            call["expiresAt"] = data.get("expiresAt")
        if method == "POST" and path == REGISTRATION_PATH:
            assert original["state"] == "REGISTERED"
            call.update(registrationId=original["id"], requestDigest=payload["requestDigest"])
        if method == "GET" and original.get("state") == "PROVED" and not self.proof_observed:
            self.proof_observed = True
            # Pause only after the unmodified real response, before final admission.
            # Java verifies proof has not activated/counted, then releases this barrier.
            Path("/tmp/native-atomic-markers/proved.json").write_text(json.dumps({"registrationId": original["id"], "state": original["state"]}))
            async with asyncio.timeout(12):
                while not Path("/tmp/native-atomic-markers/release").exists():
                    await asyncio.sleep(0.01)
        if method == "POST" and path.endswith(":admit"):
            assert data["maySend"] is True and data["execution"]["state"] == "SEND_CLAIMED"
            self.admission_committed = True
            if self.mode == "lost-admit-ack":
                call["lostAcknowledgementAfterRealCommit"] = True
                raise DenialUnavailable()
        return result


async def main(case):
    stream = case.endswith("-stream")
    mode = case.removesuffix("-stream")
    assert mode in {"success", "lost-admit-ack", "permission-withdrawn", "cancel-before-admit", "proof-expired", "provider-401", "execution-deadline", "stop-after-admit"}
    relay_tasks, provider_tasks = set(), set()
    provider_calls, provider_failures, provider_probes = [], [], []
    delta_received = threading.Event()
    provider_disconnected = threading.Event()
    provider_disconnect_at = None
    control = None

    async def relay(reader, writer):
        relay_tasks.add(asyncio.current_task())
        peer = None
        try:
            remote, peer = await asyncio.open_connection("host.testcontainers.internal", int(os.environ["CONTROL_HOST_PORT"]))

            async def copy(source, destination):
                while block := await source.read(16384):
                    destination.write(block)
                    await destination.drain()

            tasks = (asyncio.create_task(copy(reader, peer)), asyncio.create_task(copy(remote, writer)))
            _, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
        finally:
            for connection in (peer, writer):
                if connection is not None:
                    connection.close()
                    try:
                        await connection.wait_closed()
                    except (ConnectionResetError, BrokenPipeError):
                        pass
            relay_tasks.discard(asyncio.current_task())

    async def provider(reader, writer):
        nonlocal provider_disconnect_at
        provider_tasks.add(asyncio.current_task())
        try:
            header = await reader.readuntil(b"\r\n\r\n")
            request_line = header.split(b"\r\n", 1)[0]
            if request_line.startswith(b"GET "):
                provider_probes.append(request_line.decode("ascii"))
                writer.write(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                await writer.drain()
                return
            length = next(int(line.split(b":", 1)[1]) for line in header.split(b"\r\n") if line.lower().startswith(b"content-length:"))
            body = await reader.readexactly(length)
            assert request_line == b"POST /v1/responses HTTP/1.1"
            assert control.admission_committed, "Provider reached before Java admission committed"
            assert not provider_calls, "Retry/fallback repeated the actual Provider send"
            parsed = json.loads(body)
            assert parsed["input"] == PROMPT and parsed["stream"] is stream
            provider_calls.append({"bodySha256": hashlib.sha256(body).hexdigest(), "afterCommittedAdmission": True})
            if mode == "provider-401":
                content = json.dumps({"error": {"message": "explicit local synthetic 401", "type": "invalid_api_key", "code": "invalid_api_key"}}).encode()
                writer.write(b"HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: " + str(len(content)).encode() + b"\r\nConnection: close\r\n\r\n" + content)
                await writer.drain()
                return
            output = {"id": "msg_atomic", "type": "message", "status": "completed", "role": "assistant", "content": [{"type": "output_text", "text": "真实原子准入通过", "annotations": []}]}
            response = {"id": "resp_atomic", "object": "response", "created_at": int(time.time()), "status": "completed", "model": "fixture", "output": [output], "usage": {"input_tokens": 2, "output_tokens": 2, "total_tokens": 4}, "parallel_tool_calls": False, "tool_choice": "auto", "tools": []}
            if mode in {"execution-deadline", "stop-after-admit"} and not stream:
                Path("/tmp/native-atomic-markers/upstream-started.json").write_text(json.dumps({"started": True}))
                assert await reader.read() == b""
                provider_disconnect_at = round(time.time() * 1000)
                provider_disconnected.set()
                return
            if not stream:
                content = json.dumps(response, ensure_ascii=False).encode()
                writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " + str(len(content)).encode() + b"\r\nConnection: close\r\n\r\n" + content)
                await writer.drain()
                return
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n")

            async def event(kind, fields, sequence):
                data = {"type": kind, "sequence_number": sequence, **fields}
                content = ("event: " + kind + "\ndata: " + json.dumps(data, ensure_ascii=False) + "\n\n").encode()
                writer.write(format(len(content), "x").encode() + b"\r\n" + content + b"\r\n")
                await writer.drain()

            await event("response.created", {"response": {**response, "status": "in_progress", "output": []}}, 0)
            await event("response.output_item.added", {"output_index": 0, "item": {**output, "status": "in_progress", "content": []}}, 1)
            await event("response.output_text.delta", {"item_id": output["id"], "output_index": 0, "content_index": 0, "delta": "真实原子准入通过"}, 2)
            assert await asyncio.to_thread(delta_received.wait, 5), "Client did not receive delta before completion"
            if mode in {"execution-deadline", "stop-after-admit"}:
                Path("/tmp/native-atomic-markers/upstream-started.json").write_text(json.dumps({"started": True}))
                assert await reader.read() == b""
                provider_disconnect_at = round(time.time() * 1000)
                provider_disconnected.set()
                return
            await event("response.output_item.done", {"output_index": 0, "item": output}, 3)
            await event("response.completed", {"response": response}, 4)
            writer.write(b"0\r\n\r\n")
            await writer.drain()
        except Exception as error:
            provider_failures.append(type(error).__name__)
        finally:
            writer.close()
            try:
                await writer.wait_closed()
            except (ConnectionResetError, BrokenPipeError):
                pass
            provider_tasks.discard(asyncio.current_task())

    # Native metadata may synchronously probe the local provider. Keep that
    # network and the unmodified mTLS byte relay on an independent event loop.
    network_loop = asyncio.new_event_loop()
    network_thread = threading.Thread(target=network_loop.run_forever, daemon=True)
    network_thread.start()

    async def start_network():
        return await asyncio.start_server(relay, "127.0.0.1", 0), await asyncio.start_server(provider, "127.0.0.1", 0)

    relay_server, provider_server = await asyncio.wrap_future(asyncio.run_coroutine_threadsafe(start_network(), network_loop))
    provider_port = provider_server.sockets[0].getsockname()[1]
    os.environ["DASWORK_NATIVE_CONTROL_ORIGIN"] = "https://localhost:" + str(relay_server.sockets[0].getsockname()[1])
    os.environ["DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE"] = ADMISSION_PROFILE
    config = Path("/tmp/native-atomic-call-probe.yaml")
    config.write_text(json.dumps({"model_list": [{"model_name": name, "litellm_params": {"model": "openai/fixture", "api_base": f"http://127.0.0.1:{provider_port}/v1", "api_key": "sk-local-synthetic-provider"}} for name in (MODEL, "fallback")], "router_settings": {"num_retries": 3, "retry_after": 0, "fallbacks": [{MODEL: ["fallback"]}]}, "general_settings": {}}))
    os.environ["CONFIG_FILE_PATH"] = str(config)
    app = create_app()
    control = ObservedControl(app._policy._admission._control, mode)
    app._policy._admission._control = control
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(128)
    server = uvicorn.Server(uvicorn.Config(app, log_level="error", lifespan="on", ssl_keyfile="/tests/server.key", ssl_certfile="/tests/server.crt"))
    serving = asyncio.create_task(server.serve(sockets=[listener]))
    result = None
    try:
        async with asyncio.timeout(45):
            while not server.started:
                assert not serving.done(), "Native HTTPS stopped during startup"
                await asyncio.sleep(0.02)
        context = ssl.create_default_context(cafile="/tests/ca.crt")
        async with httpx.AsyncClient(base_url="https://localhost:" + str(listener.getsockname()[1]), verify=context, timeout=20, trust_env=False) as client:
            generated = await client.post("/key/generate", headers={"Authorization": "Bearer " + os.environ["LITELLM_MASTER_KEY"]}, json={"key": KEY, "key_alias": "explicit-native-atomic-fixture", "duration": "5m", "models": [MODEL]})
            assert generated.status_code == 200 and generated.json()["key"] == KEY
            assert generated.json()["models"] == [MODEL]
            thread = os.environ["NATIVE_THREAD_ID"]
            if mode in {"execution-deadline", "stop-after-admit"}:
                Path("/tmp/native-atomic-markers/request-ready.json").write_text(json.dumps({"nativeReady": True}))
                async with asyncio.timeout(10):
                    while not Path("/tmp/native-atomic-markers/fresh-scope.json").exists():
                        await asyncio.sleep(0.01)
                thread = json.loads(Path("/tmp/native-atomic-markers/fresh-scope.json").read_text())["nativeThreadId"]
            metadata = {"thread_id": thread, "turn_id": "business-turn"}
            request = client.build_request("POST", "/v1/responses", headers={"Authorization": "Bearer " + KEY, "x-codex-turn-metadata": json.dumps(metadata)}, json={"model": MODEL, "input": PROMPT, "stream": stream, "metadata": {"taskId": "caller-forged"}})
            reply = await client.send(request, stream=True)
            lines = []
            async for line in reply.aiter_lines():
                lines.append(line)
                if line.startswith("data:") and "response.output_text.delta" in line:
                    delta_received.set()
            await reply.aclose()
            text = "\n".join(lines)
            positive = mode == "success"
            assert reply.status_code == (200 if positive or stream and mode in {"execution-deadline", "stop-after-admit"} else 400), (reply.status_code, text)
            if positive:
                assert "真实原子准入通过" in text
                if stream:
                    assert reply.headers["content-type"].startswith("text/event-stream") and "response.completed" in text
                    assert delta_received.is_set()
                else:
                    assert reply.headers["content-type"].startswith("application/json") and json.loads(text)["status"] == "completed"
            else:
                assert ("NATIVE_AUTHENTICATION_TERMINATED" if mode == "provider-401" else "NATIVE_EXECUTION_DEADLINE_EXCEEDED" if mode == "execution-deadline" else "NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE") in text
            registrations = [call for call in control.calls if call["method"] == "POST" and call["path"] == REGISTRATION_PATH]
            admissions = [call for call in control.calls if call["method"] == "POST" and call["path"].endswith(":admit")]
            assert len(registrations) == 1 and registrations[0]["requestDigest"] == hashlib.sha256(request.content).hexdigest()
            assert len(admissions) <= 1
            assert not any(call["path"].endswith(":claim") or "/native-request-holds" in call["path"] and not call["path"].endswith("/credential-authentication-failed") for call in control.calls)
            assert len(provider_calls) == (1 if positive or mode in {"provider-401", "execution-deadline", "stop-after-admit"} else 0)
            if mode in {"execution-deadline", "stop-after-admit"}:
                assert await asyncio.to_thread(provider_disconnected.wait, 5), "Original Provider transport was not cancelled"
            assert not provider_failures, provider_failures
            result = {"case": case, "stream": stream, "httpStatus": reply.status_code, "registrationId": registrations[0]["registrationId"], "requestDigest": registrations[0]["requestDigest"], "controlCalls": control.calls, "providerCalls": provider_calls, "providerFailures": provider_failures, "nativeKeyModels": generated.json()["models"], "nativeIngress": "REAL_HTTPS", "javaControl": "REAL_MTLS", "mainAndCodex": "TEST_PROCESS_SIGNS_ORIGINAL_V2_PROOF", "supplierAndPrice": "EXPLICIT_LOCAL_FIXTURES", "nativeBudgetAcceptance": False, "paidCalls": 0, "deltaBeforeCompletion": delta_received.is_set(), "providerDisconnected": provider_disconnected.is_set(), "providerDisconnectAtEpochMillis": provider_disconnect_at, "controlDeadlineReads": sum(call["path"].endswith("/execution-deadline") for call in control.calls)}
    finally:
        print("DASWORK_NATIVE_ATOMIC_CALL_DIAGNOSTIC=" + json.dumps({"case": case, "controlCalls": control.calls, "providerCalls": provider_calls, "providerFailures": provider_failures}, ensure_ascii=False, separators=(",", ":")), flush=True)
        delta_received.set()
        server.should_exit = True
        await asyncio.wait_for(serving, 30)
        listener.close()

        async def close_network():
            for network_server in (relay_server, provider_server):
                network_server.close()
                await network_server.wait_closed()
            pending = list(relay_tasks | provider_tasks)
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)

        await asyncio.wrap_future(asyncio.run_coroutine_threadsafe(close_network(), network_loop))
        network_loop.call_soon_threadsafe(network_loop.stop)
        await asyncio.to_thread(network_thread.join, 5)
        assert not network_thread.is_alive()
        network_loop.close()
    result["resourcesClosed"] = True
    result["providerReadOnlyProbes"] = provider_probes
    print("DASWORK_NATIVE_ATOMIC_CALL_RESULT=" + json.dumps(result, ensure_ascii=False, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    asyncio.run(asyncio.wait_for(main(sys.argv[1]), 100))

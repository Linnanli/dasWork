"""Test only: actual fixed LiteLLM -> real mTLS Java/PG -> local Provider.

Java seeds explicit business/model/price/credential metadata and signs the pending
turn in the test process. This is not Main/Codex or licensed budget acceptance.
No native auth, Router, admission, license or control response is mocked.
"""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import sys
import threading
import time

import httpx

from daswork_native_policy.app import create_app
from daswork_native_policy.control import DenialUnavailable

KEY = "sk-explicit-prepared-native-authentication-fixture"
MODEL = "dw-model-200-r1-p2"
PROMPT = "真实 LiteLLM 与 Java/PG 联验\n\n仅使用本地模拟 Provider"
HOLD_PATH = "/enterprise/internal/ai/native-request-holds"


class ObservedControl:
    """Keep real transport; optionally lose only an already committed claim ACK."""
    def __init__(self, delegate, mode):
        self.delegate, self.mode, self.calls = delegate, mode, []
        self.claim_committed = False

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
        data = json.loads(result)["data"]
        call["receivedState"] = data.get("state", data.get("original", {}).get("state"))
        if method == "POST" and path == HOLD_PATH:
            value = json.loads(result)["data"]
            call["holdId"] = value["id"]
            call["requestDigest"] = payload["requestDigest"]
            assert value["state"] == "HELD"
            assert value["owner"]["processGeneration"] is None
            from daswork_native_policy.admission import _hold
            try:
                _hold(value)
            except Exception:
                call["invalidHold"] = value
                raise
        waiting = (self.mode.startswith("permission-held-") and method == "POST" and path == HOLD_PATH
                   or self.mode.startswith("permission-confirmed-") and method == "GET" and data.get("state") == "CONFIRMED")
        if waiting:
            # Test-only pause AFTER the unmodified real response. Keep the production
            # hold deadline and control transport timeout; never fabricate confirmation.
            Path("/tmp/native-permission-wait.json").write_text(json.dumps({"holdId": data["id"], "state": data["state"]}))
            async with asyncio.timeout(10):
                while not Path("/tmp/native-permission-wait-release").exists():
                    await asyncio.sleep(0.01)
            call["resumedAfterPermissionRecalculation"] = True
        if path.endswith(":claim"):
            value = json.loads(result)["data"]
            self.claim_committed = value["maySend"] is True
            assert self.claim_committed and value["original"]["state"] == "SEND_CLAIMED"
            if self.mode == "lost-claim-ack":
                call["lostAcknowledgementAfterCommit"] = True
                raise DenialUnavailable()
        return result


async def main(mode):
    permission_wait = mode in ("permission-held-grant", "permission-confirmed-grant", "permission-held-qualification", "permission-confirmed-qualification")
    assert permission_wait or mode in ("success", "success-stream", "lost-claim-ack", "grant-withdrawn", "provider-401", "execution-deadline")
    relay_tasks, provider_tasks = set(), set()
    provider_calls, provider_failures, provider_probes = [], [], []
    provider_disconnected = threading.Event()
    control = None

    async def relay(reader, writer):
        task = asyncio.current_task()
        relay_tasks.add(task)
        peer = None
        try:
            remote, peer = await asyncio.open_connection("host.testcontainers.internal", int(os.environ["CONTROL_HOST_PORT"]))

            async def copy(source, destination):
                while block := await source.read(16384):
                    destination.write(block)
                    await destination.drain()

            one, two = asyncio.create_task(copy(reader, peer)), asyncio.create_task(copy(remote, writer))
            done, pending = await asyncio.wait((one, two), return_when=asyncio.FIRST_COMPLETED)
            for pending_task in pending:
                pending_task.cancel()
            await asyncio.gather(*done, *pending, return_exceptions=True)
        finally:
            for connection in (peer, writer):
                if connection is not None:
                    connection.close()
                    try:
                        await connection.wait_closed()
                    except (ConnectionResetError, BrokenPipeError):
                        pass
            relay_tasks.discard(task)

    async def provider(reader, writer):
        task = asyncio.current_task()
        provider_tasks.add(task)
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
            assert header.split(b"\r\n", 1)[0] == b"POST /v1/responses HTTP/1.1"
            assert control.claim_committed, "Provider reached before actual Java claim commit"
            assert len(provider_calls) == 0, "Router retry/fallback repeated actual Provider send"
            parsed = json.loads(body)
            assert parsed["input"] == PROMPT
            provider_calls.append({"bodySha256": hashlib.sha256(body).hexdigest(), "afterCommittedClaim": True})
            if mode == "execution-deadline":
                # No response: keep the original request active until the Java
                # task deadline cancels LiteLLM's actual Provider transport.
                assert await reader.read() == b""
                provider_disconnected.set()
                return
            if mode == "provider-401":
                response = {"error": {"message": "explicit local synthetic 401", "type": "invalid_api_key", "code": "invalid_api_key"}}
                content, status, media = json.dumps(response).encode(), b"401 Unauthorized", b"application/json"
            else:
                output = {"id": "msg_local_java", "type": "message", "status": "completed", "role": "assistant", "content": [{"type": "output_text", "text": "本地真实网关联调通过", "annotations": []}]}
                response = {"id": "resp_local_java", "object": "response", "created_at": int(time.time()), "status": "completed", "model": "fixture", "output": [output], "usage": {"input_tokens": 2, "output_tokens": 2, "total_tokens": 4}, "parallel_tool_calls": False, "tool_choice": "auto", "tools": []}
                if mode == "success-stream":
                    created = {**response, "status": "in_progress", "output": []}
                    events = [
                        {"type": "response.created", "response": created},
                        {"type": "response.output_item.added", "output_index": 0, "item": {**output, "status": "in_progress", "content": []}},
                        {"type": "response.content_part.added", "item_id": output["id"], "output_index": 0, "content_index": 0, "part": {"type": "output_text", "text": "", "annotations": []}},
                        {"type": "response.output_text.delta", "item_id": output["id"], "output_index": 0, "content_index": 0, "delta": "本地真实网关联调通过"},
                        {"type": "response.output_text.done", "item_id": output["id"], "output_index": 0, "content_index": 0, "text": "本地真实网关联调通过"},
                        {"type": "response.output_item.done", "output_index": 0, "item": output},
                        {"type": "response.completed", "response": response},
                    ]
                    content = b"".join(("event: " + event["type"] + "\ndata: " + json.dumps({**event, "sequence_number": i}, ensure_ascii=False) + "\n\n").encode() for i, event in enumerate(events))
                    media = b"text/event-stream"
                else:
                    content, media = json.dumps(response, ensure_ascii=False).encode(), b"application/json"
                status = b"200 OK"
            writer.write(b"HTTP/1.1 " + status + b"\r\nContent-Type: " + media + b"\r\nContent-Length: " + str(len(content)).encode() + b"\r\nConnection: close\r\n\r\n" + content)
            await writer.drain()
        except Exception as error:
            provider_failures.append(type(error).__name__ + ": " + str(error) + "; request=" + locals().get("request_line", b"unavailable").decode("ascii", errors="replace"))
        finally:
            writer.close()
            await writer.wait_closed()
            provider_tasks.discard(task)

    # Native model metadata may make synchronous local HTTP probes. Keep both
    # network services on another loop so those calls cannot starve their own
    # responses or the real mTLS byte relay while admission is awaiting control.
    network_loop = asyncio.new_event_loop()
    network_thread = threading.Thread(target=network_loop.run_forever, daemon=True)
    network_thread.start()

    async def start_network():
        return (await asyncio.start_server(relay, "127.0.0.1", 0),
                await asyncio.start_server(provider, "127.0.0.1", 0))

    relay_server, provider_server = await asyncio.wrap_future(asyncio.run_coroutine_threadsafe(start_network(), network_loop))
    port = provider_server.sockets[0].getsockname()[1]
    os.environ["DASWORK_NATIVE_CONTROL_ORIGIN"] = "https://localhost:" + str(relay_server.sockets[0].getsockname()[1])
    config = Path("/tmp/native-normal-call-probe.yaml")
    config.write_text(json.dumps({"model_list": [{"model_name": name, "litellm_params": {"model": "openai/fixture", "api_base": f"http://127.0.0.1:{port}/v1", "api_key": "sk-local-synthetic-provider"}} for name in (MODEL, "fallback")], "router_settings": {"num_retries": 3, "retry_after": 0, "fallbacks": [{MODEL: ["fallback"]}]}, "general_settings": {}}))
    os.environ["CONFIG_FILE_PATH"] = str(config)
    app = create_app()
    control = ObservedControl(app._policy._admission._control, mode)
    app._policy._admission._control = control
    incoming, outgoing = asyncio.Queue(), asyncio.Queue()
    lifespan = asyncio.create_task(app({"type": "lifespan", "asgi": {"version": "3.0", "spec_version": "2.0"}, "state": {}}, incoming.get, outgoing.put))
    try:
        await incoming.put({"type": "lifespan.startup"})
        ready = await asyncio.wait_for(outgoing.get(), 45)
        assert ready["type"] == "lifespan.startup.complete", ready["type"]
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://explicit-native-fixture", timeout=20) as client:
            generated = await client.post("/key/generate", headers={"Authorization": "Bearer " + os.environ["LITELLM_MASTER_KEY"]}, json={"key": KEY, "key_alias": "explicit-native-normal-call-fixture", "duration": "5m", "models": [MODEL] if permission_wait else []})
            assert generated.status_code == 200, generated.status_code
            assert generated.json()["key"] == KEY
            if permission_wait:
                assert generated.json()["models"] == [MODEL]
            metadata = {"thread_id": os.environ["NATIVE_THREAD_ID"], "turn_id": "business-turn"}
            request = client.build_request("POST", "/v1/responses", headers={"Authorization": "Bearer " + KEY, "x-codex-turn-metadata": json.dumps(metadata)}, json={"model": MODEL, "input": PROMPT, "stream": mode == "success-stream", "metadata": {"taskId": "caller-forged"}})
            reply = await client.send(request)
            positive = mode in ("success", "success-stream")
            assert reply.status_code == (200 if positive else 400), (reply.status_code, reply.text)
            if positive:
                assert "本地真实网关联调通过" in reply.text
                if mode == "success-stream":
                    assert reply.headers["content-type"].startswith("text/event-stream")
                    assert "response.completed" in reply.text
            else:
                expected = ("NATIVE_AUTHENTICATION_TERMINATED" if mode == "provider-401" else "NATIVE_EXECUTION_DEADLINE_EXCEEDED" if mode == "execution-deadline" else "NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE")
                assert expected in reply.text, reply.text
            if permission_wait:
                retry = await client.send(client.build_request("POST", "/v1/responses", headers={"Authorization": "Bearer " + KEY, "x-codex-turn-metadata": json.dumps(metadata)}, json={"model": MODEL, "input": PROMPT, "stream": False}))
                assert retry.status_code == 400 and "NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE" in retry.text, (retry.status_code, retry.text)
            observations = [call for call in control.calls if call["method"] == "POST" and call["path"] == HOLD_PATH]
            claims = [call for call in control.calls if call["path"].endswith(":claim")]
            assert len(observations) == (2 if permission_wait else 1)
            assert observations[0]["requestDigest"] == hashlib.sha256(request.content).hexdigest()
            assert len(claims) == (0 if mode == "grant-withdrawn" or mode.startswith("permission-held-") else 1)
            assert len(provider_calls) == (1 if positive or mode in ("provider-401", "execution-deadline") else 0)
            if mode == "execution-deadline":
                assert await asyncio.to_thread(provider_disconnected.wait, 5), "Provider transport was not cancelled"
            assert not provider_failures, provider_failures
            result = {"mode": mode, "status": reply.status_code, "holdId": observations[0]["holdId"], "requestDigest": observations[0]["requestDigest"], "controlCalls": control.calls, "providerCalls": provider_calls, "providerFailures": provider_failures, "providerDisconnectedAfterDeadline": provider_disconnected.is_set(), "paidCalls": 0, "licenseChecksUnchanged": True, "independentProcessAttestation": False, "mainAndCodex": "NOT_EXERCISED_TEST_PROCESS_SIGNS_PREPARED_FIXTURE_TURN"}
            if permission_wait:
                result.update({"nativeKeyModels": generated.json()["models"], "restoredKeyRetryStatus": retry.status_code,
                               "nativeAuthenticationBeforeWait": True, "waitBarrier": "TEST_ONLY_AFTER_REAL_JAVA_RESPONSE"})
        await incoming.put({"type": "lifespan.shutdown"})
        stopped = await asyncio.wait_for(outgoing.get(), 30)
        assert stopped["type"] == "lifespan.shutdown.complete"
        await lifespan
    finally:
        print("DASWORK_NATIVE_NORMAL_CALL_DIAGNOSTIC=" + json.dumps({"mode": mode, "controlCalls": control.calls, "providerCalls": provider_calls, "providerFailures": provider_failures, "providerProbes": provider_probes}, ensure_ascii=False, separators=(",", ":")), flush=True)
        if not lifespan.done():
            lifespan.cancel()
            await asyncio.gather(lifespan, return_exceptions=True)
        async def close_network():
            for server in (relay_server, provider_server):
                server.close()
                await server.wait_closed()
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
    print("DASWORK_NATIVE_NORMAL_CALL_RESULT=" + json.dumps(result, ensure_ascii=False, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    asyncio.run(asyncio.wait_for(main(sys.argv[1]), 165 if sys.argv[1] == "execution-deadline" else 100))

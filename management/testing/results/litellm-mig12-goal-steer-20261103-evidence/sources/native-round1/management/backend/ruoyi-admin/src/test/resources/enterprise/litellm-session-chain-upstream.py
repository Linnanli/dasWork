"""Local synthetic OpenAI Chat stream. No external network or price calculation."""
import json
import os
import ssl
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock


gate_lock = Lock()


def wait_for_budget_response_release():
    if (os.environ.get("DASWORK_NATIVE_SESSION_BUDGET_TEST") != "true"
            and os.environ.get("DASWORK_NATIVE_BUDGET_CYCLE_TEST") != "true"):
        return
    if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
        raise RuntimeError("Response barrier requires the explicit owned synthetic fixture")
    root = Path("/test-native-faults")
    with gate_lock:
        try:
            marker = root / "budget-response-arm.json"
            identity = json.loads(marker.read_text())["id"]
            if str(uuid.UUID(identity)) != identity:
                raise ValueError("Invalid owned response barrier identity")
            marker.unlink()
        except FileNotFoundError:
            return
    (root / (identity + ".upstream-arrived")).write_text("{}")
    deadline = time.monotonic() + 110
    while not (root / (identity + ".upstream-release")).exists():
        if time.monotonic() >= deadline:
            raise RuntimeError("Owned upstream response release timed out")
        time.sleep(0.025)


def wait_for_session_stream_release():
    """Pause only the owned synthetic stream after its first flushed content chunk."""
    scenario = os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO")
    if scenario not in ("GIT_FAULTS", "GOAL_STEER"):
        return
    prefix = "git" if scenario == "GIT_FAULTS" else "goal"
    if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
        raise RuntimeError("Stream barrier requires the explicit owned synthetic fixture")
    root = Path("/test-native-faults")
    with gate_lock:
        try:
            marker = root / (prefix + "-stream-arm.json")
            identity = json.loads(marker.read_text())["id"]
            if str(uuid.UUID(identity)) != identity:
                raise ValueError("Invalid owned stream barrier identity")
            marker.unlink()
        except FileNotFoundError:
            return
    (root / (identity + "." + prefix + "-partial")).write_text("{}")
    deadline = time.monotonic() + 110
    while not (root / (identity + "." + prefix + "-release")).exists():
        if time.monotonic() >= deadline:
            raise RuntimeError("Owned stream release timed out")
        time.sleep(0.025)


def take_long_queue_gate():
    if os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") != "LONG_QUEUE":
        return None
    if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
        raise RuntimeError("Long stream requires the explicit owned synthetic fixture")
    with gate_lock:
        try:
            marker = Path("/test-native-faults/long-queue-arm.json")
            identity = json.loads(marker.read_text())["id"]
            if str(uuid.UUID(identity)) != identity:
                raise ValueError("Invalid owned long stream identity")
            marker.unlink()
            return identity
        except FileNotFoundError:
            return None


def wait_for_long_queue_release(identity, emit):
    """Actual active synthetic stream, not a clock jump or an idle connection."""
    root = Path("/test-native-faults")
    started = time.monotonic()
    beats = 0
    result = {"state": "FAILED", "elapsedSeconds": 0, "contentBeats": 0}
    (root / (identity + ".long-arrived")).write_text("{}")
    try:
        while not (root / (identity + ".long-release")).exists():
            elapsed = time.monotonic() - started
            if elapsed > 390:
                raise RuntimeError("Owned long stream release timed out")
            if elapsed >= (beats + 1) * 15:
                emit(".")
                beats += 1
            time.sleep(0.025)
        if time.monotonic() - started < 305:
            raise RuntimeError("Owned long stream released before the required duration")
        emit("done")
        result["state"] = "RELEASED"
    finally:
        result.update(elapsedSeconds=round(time.monotonic() - started, 3), contentBeats=beats)
        (root / (identity + ".long-settled")).write_text(json.dumps(result))


class SessionFixture(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        if self.path != "/v1/chat/completions" or self.headers.get("Authorization") != "Bearer native-price-fixture":
            self.send_error(400)
            return
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 1048576:
            self.send_error(400)
            return
        body = json.loads(self.rfile.read(size))
        # Only the public model name and stream flag are retained; no prompt, headers or credentials.
        print("DASWORK_SESSION_SYNTHETIC_CALL " + json.dumps({"model": body["model"], "stream": body.get("stream", False)}), flush=True)
        wait_for_budget_response_release()
        identity = {"id": "chatcmpl-session-" + str(uuid.uuid4()), "created": int(time.time()), "model": body["model"]}
        usage = {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
        self.send_response(200)
        if body.get("stream"):
            long_gate = take_long_queue_gate()
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for delta, finish in [({"role": "assistant", "content": "long-session-" if long_gate else "session-chain-ok"}, None), ({}, "stop")]:
                chunk = {**identity, "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
                self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
                if finish is None and os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") in ("GIT_FAULTS", "GOAL_STEER"):
                    self.wfile.flush()
                    wait_for_session_stream_release()
                if finish is None and long_gate:
                    self.wfile.flush()

                    def emit(content):
                        progress = {**identity, "object": "chat.completion.chunk", "choices": [
                            {"index": 0, "delta": {"content": content}, "finish_reason": None}]}
                        self.wfile.write(("data: " + json.dumps(progress) + "\n\n").encode())
                        self.wfile.flush()

                    wait_for_long_queue_release(long_gate, emit)
            self.wfile.write(("data: " + json.dumps({**identity, "object": "chat.completion.chunk", "choices": [], "usage": usage}) + "\n\ndata: [DONE]\n\n").encode())
            self.wfile.flush()
        else:
            raw = json.dumps({**identity, "object": "chat.completion", "choices": [{"index": 0, "message": {"role": "assistant", "content": "session-chain-ok"}, "finish_reason": "stop"}], "usage": usage}).encode()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)


server = ThreadingHTTPServer(("127.0.0.1", 443), SessionFixture)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain("/tests/upstream.crt", "/tests/upstream.key")
server.socket = context.wrap_socket(server.socket, server_side=True)
print("DASWORK_SESSION_SYNTHETIC_READY", flush=True)
server.serve_forever()

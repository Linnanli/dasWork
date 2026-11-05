"""Exercise the actual upstream gate functions without starting HTTP, Docker or inference."""
import ast
import hashlib
import json
import os
import tempfile
import threading
import time
import uuid
from pathlib import Path

root = Path(__file__).resolve().parents[5]
source = root / "management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-upstream.py"
tree = ast.parse(source.read_text(), str(source))
names = {"take_stop_stream_gate", "wait_for_stop_stream_release"}
functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names]
assert len(functions) == 2
checks = []
with tempfile.TemporaryDirectory(prefix="daswork-stop-gate-check-") as temp:
    directory = Path(temp)

    def owned_path(value):
        assert value in ("/test-native-faults", "/test-native-faults/stop-stream-arm.json")
        return directory if value.endswith("faults") else directory / "stop-stream-arm.json"

    class Environment:
        environ = {}

    namespace = {"Path": owned_path, "json": json, "os": Environment, "uuid": uuid,
                 "time": time, "gate_lock": threading.Lock()}
    exec(compile(ast.Module(body=functions, type_ignores=[]), str(source), "exec"), namespace)
    take = namespace["take_stop_stream_gate"]
    wait = namespace["wait_for_stop_stream_release"]
    marker = directory / "stop-stream-arm.json"
    marker.write_text(json.dumps({"id": str(uuid.uuid4())}))
    assert take() is None and marker.exists()
    checks.append("non-stop-scenario-cannot-consume-gate")
    Environment.environ = {"DASWORK_NATIVE_SESSION_SCENARIO": "STOP_ISOLATION"}
    try:
        take()
        raise AssertionError("Missing synthetic fixture boundary was accepted")
    except RuntimeError:
        assert marker.exists()
    checks.append("explicit-owned-and-synthetic-license-flags-required")
    Environment.environ.update(DASWORK_NATIVE_SESSION_CHAIN_TEST="1", DASWORK_NATIVE_CONTRACT_MOCK_LICENSE="1")
    marker.write_text('{"id":"invalid"}')
    try:
        take()
        raise AssertionError("Invalid stream identity was accepted")
    except ValueError:
        assert marker.exists()
    checks.append("invalid-identity-rejected-without-consuming-marker")
    first, second = str(uuid.uuid4()), str(uuid.uuid4())
    for identity in (first, second):
        marker.write_text(json.dumps({"id": identity}))
        assert take() == identity
        assert take() is None
    checks.append("two-gates-claimed-once-with-distinct-identities")
    errors = []

    def run(identity):
        try:
            wait(identity)
        except Exception as error:
            errors.append(type(error).__name__)

    threads = [threading.Thread(target=run, args=(identity,), daemon=True) for identity in (first, second)]
    try:
        for thread in threads:
            thread.start()
        deadline = time.monotonic() + 2
        while not all((directory / (identity + ".stop-arrived")).exists() for identity in (first, second)):
            assert time.monotonic() < deadline
            time.sleep(0.01)
        assert all(thread.is_alive() for thread in threads)
        checks.append("both-streams-block-concurrently")
        (directory / (first + ".stop-release")).write_text("")
        threads[0].join(2)
        assert not threads[0].is_alive() and threads[1].is_alive()
        assert not (directory / (second + ".stop-released")).exists()
        checks.append("releasing-first-keeps-second-held")
    finally:
        for identity in (first, second):
            (directory / (identity + ".stop-release")).write_text("")
        for thread in threads:
            thread.join(2)
    assert not errors and all(not thread.is_alive() for thread in threads)
    assert (directory / (second + ".stop-released")).exists()
    checks.append("second-releases-independently-with-no-live-threads")
    clock = iter((0, 111))
    namespace["time"] = type("Clock", (), {"monotonic": staticmethod(lambda: next(clock))})
    timed_out = str(uuid.uuid4())
    try:
        wait(timed_out)
        raise AssertionError("Unreleased stream did not reach its existing fixture deadline")
    except RuntimeError as error:
        assert str(error) == "Owned stop stream release timed out"
    assert not (directory / (timed_out + ".stop-released")).exists()
    checks.append("unreleased-stream-times-out-without-false-release")
print(json.dumps({"passed": len(checks), "checks": checks,
                  "upstreamSourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                  "dockerStarted": False, "inferenceStarted": False}))

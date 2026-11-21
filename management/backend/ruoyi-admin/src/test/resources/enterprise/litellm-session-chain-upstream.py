"""Local synthetic OpenAI Chat stream. No external network or price calculation."""
import base64
import json
import os
import ssl
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from urllib.parse import parse_qs, urlsplit


gate_lock = Lock()
count_credential_test = (os.environ.get("DASWORK_NATIVE_SYNTHETIC_PROVIDER_TEST") == "1"
                         and os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO") == "WRITER_TREE_HISTORY"
                         and os.environ.get("DASWORK_NATIVE_COUNT_CREDENTIAL_TEST") == "true")
cache_revocation_test = (os.environ.get("DASWORK_NATIVE_SYNTHETIC_PROVIDER_TEST") == "1"
                         and os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO") == "LOGOUT_REJECTION"
                         and os.environ.get("DASWORK_NATIVE_CACHE_REVOCATION_TEST") == "true")
fault_root = Path("/test-native-faults")


class CountCredentialFixture(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        path = urlsplit(self.path)
        if (path.path != "/computeMetadata/v1/instance/service-accounts/default/identity"
                or parse_qs(path.query).get("audience") != ["daswork-count-fixture"]
                or self.headers.get("Metadata-Flavor") != "Google"):
            self.send_error(404)
            return
        with gate_lock:
            marker = fault_root / "count-credential-arm"
            try:
                identity = str(uuid.UUID(marker.read_text()))
                marker.unlink()
            except FileNotFoundError:
                identity = None
        if identity is not None:
            (fault_root / (identity + ".credential-arrived")).write_text(identity)
            deadline = time.monotonic() + 40
            while not (fault_root / (identity + ".credential-release")).exists():
                if time.monotonic() >= deadline:
                    self.send_error(503)
                    return
                time.sleep(0.025)
        claims = json.dumps({"exp": int(time.time()) + 30, "count_fixture": identity}).encode()
        payload = base64.urlsafe_b64encode(claims).rstrip(b"=")
        token = b"eyJhbGciOiJub25lIn0." + payload + b".fixture"
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(token)))
        self.end_headers()
        self.wfile.write(token)


def wait_for_budget_response_release():
    if (os.environ.get("DASWORK_NATIVE_SESSION_BUDGET_TEST") != "true"
            and os.environ.get("DASWORK_NATIVE_BUDGET_CYCLE_TEST") != "true"
            and os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO") != "BUDGET_CONCURRENCY"):
        return
    if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
        raise RuntimeError("Response barrier requires the explicit owned synthetic fixture")
    root = Path("/test-native-faults")
    with gate_lock:
        try:
            marker = root / "budget-response-arm.json"
            plan = json.loads(marker.read_text())
            identity = plan["id"]
            outcome = plan.get("outcome", "success")
            if outcome not in ("success", "failure"):
                raise ValueError("Invalid owned response barrier outcome")
            if outcome != "success":
                raise RuntimeError("Explicit owned reservation failure fixture required")
            if str(uuid.UUID(identity)) != identity:
                raise ValueError("Invalid owned response barrier identity")
            reported_prompt_tokens = plan.get("reportedPromptTokens")
            if reported_prompt_tokens is not None and (
                os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO") != "BUDGET_SCHEDULE"
                or os.environ.get("DASWORK_NATIVE_BUDGET_CYCLE_TEST") != "true"
                or type(reported_prompt_tokens) is not int or not 10 < reported_prompt_tokens <= 1_000_000
            ):
                raise ValueError("Invalid synthetic usage for the owned scheduled budget response")
            marker.unlink()
        except FileNotFoundError:
            return
    (root / (identity + ".upstream-arrived")).write_text("{}")
    deadline = time.monotonic() + 110
    while not (root / (identity + ".upstream-release")).exists():
        if time.monotonic() >= deadline:
            raise RuntimeError("Owned upstream response release timed out")
        time.sleep(0.025)
    return plan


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


def take_stop_stream_gate():
    """Claim one owned stream; another thread may independently claim the next gate."""
    scenario = os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO")
    if scenario != "STOP_ISOLATION" and not (scenario == "NATIVE_PROFILE"
            and os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO") == "BUDGET_CANCELLATION"):
        return None
    clean_room_fixture = os.environ.get("DASWORK_NATIVE_SYNTHETIC_PROVIDER_TEST") == "1"
    native_fixture = (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") == "1"
                      and os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") == "1")
    if not (clean_room_fixture or native_fixture):
        raise RuntimeError("Stop stream requires the explicit owned synthetic fixture")
    with gate_lock:
        try:
            marker = Path("/test-native-faults/stop-stream-arm.json")
            identity = json.loads(marker.read_text())["id"]
            if str(uuid.UUID(identity)) != identity:
                raise ValueError("Invalid owned stop stream identity")
            marker.unlink()
            return identity
        except FileNotFoundError:
            return None


def wait_for_stop_stream_release(identity):
    root = Path("/test-native-faults")
    (root / (identity + ".stop-arrived")).write_text("{}")
    deadline = time.monotonic() + 110
    while not (root / (identity + ".stop-release")).exists():
        if time.monotonic() >= deadline:
            raise RuntimeError("Owned stop stream release timed out")
        time.sleep(0.025)
    (root / (identity + ".stop-released")).write_text("{}")


def native_command_response(body):
    """Select an advertised native tool only in this explicit, owned test scenario."""
    scenario = os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO")
    profile = (scenario == "NATIVE_PROFILE"
               and os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO") == "COMMAND_TOOLS")
    if scenario != "COMMAND_TOOLS" and not profile:
        return None
    clean_room_fixture = profile and os.environ.get("DASWORK_NATIVE_SYNTHETIC_PROVIDER_TEST") == "1"
    native_fixture = (not profile and os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") == "1"
                      and os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") == "1")
    if not (clean_room_fixture or native_fixture):
        raise RuntimeError("Native command fixture requires explicit owned synthetic mode")
    if not body.get("stream"):
        return None
    root = Path("/test-native-faults")
    with gate_lock:
        marker = root / "native-command-arm.json"
        if marker.exists():
            selected = json.loads(marker.read_text())
            if set(selected) != {"id", "mode", "workspace"}:
                raise ValueError("Invalid owned command fixture")
            identity, mode, workspace = selected["id"], selected["mode"], selected["workspace"]
            directory = Path(workspace)
            if (str(uuid.UUID(identity)) != identity or mode not in ("allow", "deny")
                    or not directory.is_absolute() or directory.name != "workspace"
                    or not directory.parent.name.startswith("daswork-native-session-desktop-")
                    or any(character not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_.-" for character in workspace)):
                raise ValueError("Invalid owned command target")
            candidates = [tool.get("function", {}) for tool in body.get("tools", [])
                          if isinstance(tool, dict) and tool.get("type") == "function"]
            function = next((tool for suffix in ("shell_command", "exec_command") for tool in candidates
                             if tool.get("name") == suffix or tool.get("name", "").endswith("__" + suffix)), None)
            if function is None or "sandbox_permissions" not in function.get("parameters", {}).get("properties", {}):
                raise ValueError("Advertised native command tool with approval schema unavailable")
            name = function["name"]
            filename = "native-command-approved.txt" if mode == "allow" else "native-command-denied.txt"
            command = "pwd\nprintf 'NATIVE_TOOL_EXECUTED\\n' >> '" + workspace + "/" + filename + "'\nprintf 'NATIVE_TOOL_EXECUTED\\n'"
            arguments = {"sandbox_permissions": "require_escalated", "justification": "Isolated native command approval verification"}
            if name == "shell_command" or name.endswith("__shell_command"):
                arguments.update(command=command, timeout_ms=5000)
            else:
                arguments.update(cmd=command, yield_time_ms=1000)
            call_id = "call_native_command_" + uuid.UUID(identity).hex
            selected.update(callId=call_id, toolName=name, phase="ISSUED")
            (root / (identity + ".native-command-selected.json")).write_text(json.dumps(selected))
            marker.unlink()
            print("DASWORK_SESSION_NATIVE_COMMAND_TOOL " + json.dumps({"id": identity, "mode": mode, "phase": "ISSUED", "toolName": name}), flush=True)
            return {"role": "assistant", "tool_calls": [{"index": 0, "id": call_id, "type": "function", "function": {"name": name, "arguments": json.dumps(arguments)}}]}
        for path in root.glob("*.native-command-selected.json"):
            selected = json.loads(path.read_text())
            # A declined result may appear in later ordinary history; it is not an awaited continuation.
            if selected["mode"] != "allow":
                continue
            result_path = root / (selected["id"] + ".native-command-result.json")
            if result_path.exists():
                continue
            results = [message for message in body.get("messages", []) if message.get("role") == "tool"
                       and message.get("tool_call_id") == selected["callId"]]
            if results:
                content = results[0].get("content")
                result = {"id": selected["id"], "toolResultCount": len(results),
                          "markerPresent": isinstance(content, str) and "NATIVE_TOOL_EXECUTED" in content,
                          "cwdMatches": isinstance(content, str) and selected["workspace"] in content.splitlines()}
                result_path.write_text(json.dumps(result))
                print("DASWORK_SESSION_NATIVE_COMMAND_TOOL " + json.dumps({"id": selected["id"], "phase": "RESULT_OBSERVED", **result}), flush=True)
                return {"role": "assistant", "content": "native-command-result-ok"}
    return None


def native_host_response(body):
    """Exercise the advertised read-only Main tool, without replacing its handler."""
    if os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") != "HOST_TOOLS":
        return None
    if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
        raise RuntimeError("Native host fixture requires explicit owned synthetic mode")
    if not body.get("stream"):
        return None
    root = Path("/test-native-faults")
    with gate_lock:
        marker = root / "native-host-arm.json"
        if marker.exists():
            selected = json.loads(marker.read_text())
            if set(selected) != {"id", "mode", "workspace", "sessionId", "marker"}:
                raise ValueError("Invalid owned host fixture")
            identity, workspace = selected["id"], selected["workspace"]
            directory = Path(workspace)
            if (str(uuid.UUID(identity)) != identity or selected["mode"] not in ("attached", "detached")
                    or str(uuid.UUID(selected["sessionId"])) != selected["sessionId"]
                    or not selected["marker"].startswith("HOST_TOOL_VISIBLE_")
                    or len(selected["marker"]) != 50
                    or any(character not in "0123456789abcdef" for character in selected["marker"][18:])
                    or not directory.is_absolute() or directory.name != "workspace"
                    or not directory.parent.name.startswith("daswork-native-session-desktop-")
                    or any(character not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_.-" for character in workspace)):
                raise ValueError("Invalid owned host target")
            candidates = [tool.get("function", {}) for tool in body.get("tools", [])
                          if isinstance(tool, dict) and tool.get("type") == "function"]
            function = next((tool for tool in candidates
                             if tool.get("name") == "daswork_app__read_thread_terminal"), None)
            if function is None or function.get("parameters", {}).get("properties") != {}:
                raise ValueError("Advertised read_thread_terminal tool unavailable")
            selected.update(callId="call_native_host_" + uuid.UUID(identity).hex,
                            toolName=function["name"], phase="ISSUED")
            (root / (identity + ".native-host-selected.json")).write_text(json.dumps(selected))
            marker.unlink()
            print("DASWORK_SESSION_NATIVE_HOST_TOOL " + json.dumps({"id": identity, "mode": selected["mode"],
                  "phase": "ISSUED", "toolName": selected["toolName"]}), flush=True)
            return {"role": "assistant", "tool_calls": [{"index": 0, "id": selected["callId"], "type": "function",
                    "function": {"name": selected["toolName"], "arguments": "{}"}}]}
        for path in root.glob("*.native-host-selected.json"):
            selected = json.loads(path.read_text())
            result_path = root / (selected["id"] + ".native-host-result.json")
            if result_path.exists():
                continue
            results = [message for message in body.get("messages", []) if message.get("role") == "tool"
                       and message.get("tool_call_id") == selected["callId"]]
            if not results:
                continue
            content = results[0].get("content")
            parsed = None
            candidates = [content]
            if isinstance(content, str):
                try:
                    candidates = [json.loads(content)]
                except json.JSONDecodeError:
                    pass
            if isinstance(candidates[0], list):
                candidates = candidates[0]
            for candidate in candidates:
                if isinstance(candidate, dict) and isinstance(candidate.get("terminalAttached"), bool):
                    parsed = candidate
                    break
                if isinstance(candidate, dict) and candidate.get("type") in ("text", "input_text", "inputText"):
                    try:
                        value = json.loads(candidate.get("text", ""))
                    except (json.JSONDecodeError, TypeError):
                        continue
                    if isinstance(value, dict) and isinstance(value.get("terminalAttached"), bool):
                        parsed = value
                        break
            output = parsed.get("output", "") if parsed else ""
            result = {"id": selected["id"], "toolResultCount": len(results), "schemaValid": parsed is not None,
                      "terminalAttached": parsed.get("terminalAttached") if parsed else None,
                      "sessionMatches": bool(parsed and parsed.get("sessionId") == selected["sessionId"]),
                      "cwdMatches": bool(parsed and parsed.get("cwd") == selected["workspace"]),
                      "markerPresent": isinstance(output, str) and selected["marker"] in output,
                      "ansiControlAbsent": isinstance(output, str) and "\x1b" not in output,
                      "terminalStatus": parsed.get("status") if parsed and parsed.get("status") in ("running", "exited", "error", "connection-lost") else None,
                      "exitCode": parsed.get("exitCode") if parsed and isinstance(parsed.get("exitCode"), int) else None,
                      "detachedHasNoExtraFields": parsed == {"terminalAttached": False}}
            result_path.write_text(json.dumps(result))
            print("DASWORK_SESSION_NATIVE_HOST_TOOL " + json.dumps({"phase": "RESULT_OBSERVED", **result}), flush=True)
            if parsed is None:
                raise ValueError("Native host tool result format unavailable in synthetic fixture")
            return {"role": "assistant", "content": "native-host-result-ok"}
    return None


def native_mcp_response(body):
    """Call only an actually advertised, read-only owned MCP server tool."""
    if os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") != "MCP_TOOLS" or not body.get("stream"):
        return None
    if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
        raise RuntimeError("Native MCP fixture requires explicit owned synthetic mode")
    root = Path("/test-native-faults")
    with gate_lock:
        marker = root / "native-mcp-arm.json"
        if marker.exists():
            selected = json.loads(marker.read_text())
            if (set(selected) != {"id", "mode", "marker"}
                    or str(uuid.UUID(selected["id"])) != selected["id"]
                    or selected["mode"] not in ("echo", "error")
                    or len(selected["marker"]) != 32
                    or any(ch not in "0123456789abcdef" for ch in selected["marker"])):
                raise ValueError("Invalid owned MCP fixture")
            tool = "echo_marker" if selected["mode"] == "echo" else "fail_marker"
            candidates = [value.get("function", {}) for value in body.get("tools", [])
                          if isinstance(value, dict) and value.get("type") == "function"]
            matching = [value for value in candidates if value.get("name") == "mcp__owned_mcp__" + tool]
            if len(matching) != 1 or set(matching[0].get("parameters", {}).get("properties", {})) != {"marker"}:
                raise ValueError("Advertised owned MCP tool unavailable")
            selected.update(callId="call_native_mcp_" + uuid.UUID(selected["id"]).hex,
                            toolName=matching[0]["name"], phase="ISSUED")
            (root / (selected["id"] + ".native-mcp-selected.json")).write_text(json.dumps(selected))
            marker.unlink()
            print("DASWORK_SESSION_NATIVE_MCP_TOOL " + json.dumps({"id": selected["id"],
                  "mode": selected["mode"], "phase": "ISSUED", "toolName": selected["toolName"]}), flush=True)
            return {"role": "assistant", "tool_calls": [{"index": 0, "id": selected["callId"], "type": "function",
                    "function": {"name": selected["toolName"], "arguments": json.dumps({"marker": selected["marker"]})}}]}
        for path in root.glob("*.native-mcp-selected.json"):
            selected = json.loads(path.read_text())
            result_path = root / (selected["id"] + ".native-mcp-result.json")
            if result_path.exists():
                continue
            results = [message for message in body.get("messages", []) if message.get("role") == "tool"
                       and message.get("tool_call_id") == selected["callId"]]
            if not results:
                continue
            prefix = "STDIO_MCP_MARKER_" if selected["mode"] == "echo" else "MCP_CONTROLLED_TOOL_ERROR_"
            seen = prefix + selected["marker"] in json.dumps(results[0].get("content"))
            result = {"id": selected["id"], "mode": selected["mode"], "toolResultCount": len(results),
                      "expectedMarkerSeen": seen}
            result_path.write_text(json.dumps(result))
            if len(results) != 1 or not seen:
                raise ValueError("Owned MCP tool result did not reach the native continuation")
            return {"role": "assistant", "content": "native-mcp-" + selected["mode"] + "-result-ok"}
    return None


def native_compaction_response(body):
    """Let the real native engine compact; only the upstream answer/usage is synthetic."""
    if os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") != "COMPACTION" or not body.get("stream"):
        return None
    if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
            or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
        raise RuntimeError("Native compaction fixture requires explicit owned synthetic mode")

    def message_text(message):
        content = message.get("content", "")
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            return "".join(item.get("text", "") for item in content
                           if isinstance(item, dict) and isinstance(item.get("text"), str))
        return ""

    messages = body.get("messages", [])
    users = [message_text(message) for message in messages if message.get("role") == "user"]
    last_user = users[-1] if users else ""
    root = Path("/test-native-faults")
    with gate_lock:
        marker = root / "native-compaction-arm.json"
        if marker.exists():
            armed = json.loads(marker.read_text())
            if set(armed) != {"id"} or str(uuid.UUID(armed["id"])) != armed["id"]:
                raise ValueError("Invalid owned compaction identity")
            if "NATIVE_COMPACTION_SEED_" + uuid.UUID(armed["id"]).hex not in last_user:
                return None
            state = {"id": armed["id"], "phase": "SEEDED", "seededReportedInputTokens": 100010}
            (root / (armed["id"] + ".native-compaction-state.json")).write_text(json.dumps(state))
            marker.unlink()
            print("DASWORK_SESSION_NATIVE_COMPACTION " + json.dumps(state), flush=True)
            return {"content": "compaction-seed-ok", "usage": {
                "prompt_tokens": 100010, "completion_tokens": 5, "total_tokens": 100015}}
        for path in root.glob("*.native-compaction-state.json"):
            state = json.loads(path.read_text())
            if state["phase"] == "CONTINUED":
                continue
            summary = "NATIVE_COMPACTION_SUMMARY_" + uuid.UUID(state["id"]).hex
            if state["phase"] == "SEEDED":
                recognized = (last_user.startswith("You are performing a CONTEXT CHECKPOINT COMPACTION.")
                              and "handoff summary" in last_user)
                state["nativeCompactPromptRecognized"] = recognized
                if not recognized:
                    path.write_text(json.dumps(state))
                    raise ValueError("Expected actual native compaction prompt before continuation")
                state["phase"] = "SUMMARIZED"
                path.write_text(json.dumps(state))
                print("DASWORK_SESSION_NATIVE_COMPACTION " + json.dumps(state), flush=True)
                return {"content": summary + ": Continue the same task workspace; answer explicit ordinary requests with session-chain-ok."}
            reached = any(summary in text for text in users)
            state["nativeSummaryReachedNextRequest"] = reached
            if not reached:
                path.write_text(json.dumps(state))
                raise ValueError("Native compaction summary missing from actual continuation")
            state["phase"] = "CONTINUED"
            path.write_text(json.dumps(state))
            print("DASWORK_SESSION_NATIVE_COMPACTION " + json.dumps(state), flush=True)
            return {"content": "session-chain-ok"}
    return None


class SessionFixture(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        credential = self.headers.get("Authorization")
        if count_credential_test and self.path == "/v1/responses/input_tokens":
            self.count_input_tokens(credential)
            return
        accepted = credential == "Bearer native-price-fixture"
        if os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") == "PROVIDER_RECOVERY":
            if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
                    or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"):
                raise RuntimeError("Credential observation requires the owned synthetic fixture")
            labels = {"Bearer native-price-fixture": "INITIAL",
                      "Bearer native-price-updated-fixture": "UPDATED",
                      "Bearer native-price-unconfirmed-fixture": "UNCONFIRMED"}
            label = labels.get(credential, "REJECTED")
            accepted = label != "REJECTED"
            with (Path("/test-native-faults") / "provider-upstream-auth.jsonl").open("a") as output:
                output.write(json.dumps({"credentialLabel": label, "accepted": accepted}) + "\n")
        retry_fixture = (os.environ.get("DASWORK_NATIVE_SYNTHETIC_PROVIDER_TEST") == "1"
                         and os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO") == "WRITER_TREE_HISTORY")
        direct_retry = retry_fixture and self.path == "/v1/responses"
        direct_cache = cache_revocation_test and self.path == "/v1/responses"
        if (self.path != "/v1/chat/completions" and not direct_retry and not direct_cache) or not accepted:
            self.send_error(400)
            return
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 1048576:
            self.send_error(400)
            return
        body = json.loads(self.rfile.read(size))
        # Only the public model name and stream flag are retained; no prompt, headers or credentials.
        print("DASWORK_SESSION_SYNTHETIC_CALL " + json.dumps({"model": body["model"], "stream": body.get("stream", False)}), flush=True)
        if direct_cache:
            self.native_responses(body)
            return
        if direct_retry:
            retry_fault = Path("/test-native-faults/retry-revocation-once")
            with gate_lock:
                armed = body.get("stream") is True and retry_fault.exists()
                if armed:
                    retry_fault.unlink()
            if armed:
                payload = b'{"error":{"message":"Owned retry wait","type":"server_error"}}'
                self.send_response(503)
                self.send_header("Retry-After", "50")
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                self.wfile.flush()
                print("DASWORK_SESSION_RETRY_WAIT_503", flush=True)
            else:
                self.send_error(400)
            return
        if (os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") == "NATIVE_PROFILE"
                and os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO") == "AUTH_RECOVERY"):
            try:
                fault = Path("/test-native-faults/authentication-fault").read_text()
            except FileNotFoundError:
                fault = ""
            if fault == "UPSTREAM_401":
                payload = b'{"error":{"message":"Owned provider credential rejected","type":"invalid_request_error","code":"invalid_api_key"}}'
                self.send_response(401)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            if fault == "STREAM_FAILURE":
                assert body.get("stream") is True
                self.protocol_version = "HTTP/1.1"
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                chunk = {"id": "chatcmpl-stream-fault", "created": int(time.time()), "model": body["model"],
                         "object": "chat.completion.chunk", "choices": [{"index": 0,
                         "delta": {"role": "assistant", "content": "owned-partial-before-stream-failure"}, "finish_reason": None}]}
                data = ("data: " + json.dumps(chunk) + "\n\n").encode()
                self.wfile.write(f"{len(data):X}\r\n".encode() + data + b"\r\n")
                self.wfile.flush()
                # An incomplete chunked body produces a real transport error after the first event.
                self.close_connection = True
                return
        budget_response = wait_for_budget_response_release()
        if budget_response and budget_response["outcome"] == "failure":
            payload = b'{"error":{"message":"Owned synthetic upstream failure","type":"fixture_failure"}}'
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        native_command = native_command_response(body) or native_host_response(body) or native_mcp_response(body)
        native_compaction = native_compaction_response(body)
        identity = {"id": "chatcmpl-session-" + str(uuid.uuid4()), "created": int(time.time()), "model": body["model"]}
        prompt_tokens = budget_response.get("reportedPromptTokens", 10) if budget_response else 10
        usage = {"prompt_tokens": prompt_tokens, "completion_tokens": 5, "total_tokens": prompt_tokens + 5}
        if native_compaction:
            usage = native_compaction.get("usage", usage)
        self.send_response(200)
        if body.get("stream"):
            long_gate = take_long_queue_gate()
            stop_gate = take_stop_stream_gate()
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            if native_command:
                deltas = [(native_command, None), ({}, "tool_calls" if "tool_calls" in native_command else "stop")]
            else:
                content = (native_compaction["content"] if native_compaction
                           else "long-session-" if long_gate
                           else "stop-isolation-" + uuid.UUID(stop_gate).hex if stop_gate
                           else "session-chain-ok")
                deltas = [({"role": "assistant", "content": content}, None), ({}, "stop")]
            for delta, finish in deltas:
                chunk = {**identity, "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
                self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
                if finish is None and stop_gate:
                    self.wfile.flush()
                    wait_for_stop_stream_release(stop_gate)
                    completed = {**identity, "object": "chat.completion.chunk", "choices": [
                        {"index": 0, "delta": {"content": "-done"}, "finish_reason": None}]}
                    self.wfile.write(("data: " + json.dumps(completed) + "\n\n").encode())
                    self.wfile.flush()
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

    def native_responses(self, body):
        identity = uuid.uuid4().hex
        message = {"type": "message", "id": "msg_" + identity, "role": "assistant", "status": "completed",
                   "content": [{"type": "output_text", "text": "session-chain-ok", "annotations": []}]}
        response = {"id": "resp_" + identity, "object": "response", "created_at": int(time.time()),
                    "status": "completed", "model": body["model"], "output": [message],
                    "usage": {"input_tokens": 10, "output_tokens": 5, "total_tokens": 15,
                              "input_tokens_details": {"cached_tokens": 0},
                              "output_tokens_details": {"reasoning_tokens": 0}}}
        self.send_response(200)
        if not body.get("stream"):
            raw = json.dumps(response).encode()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        frames = (
            {"type": "response.created", "response": {**response, "status": "in_progress", "output": [], "usage": None}},
            {"type": "response.output_item.added", "output_index": 0,
             "item": {**message, "status": "in_progress", "content": []}},
            {"type": "response.content_part.added", "output_index": 0, "content_index": 0,
             "item_id": message["id"], "part": {"type": "output_text", "text": "", "annotations": []}},
            {"type": "response.output_text.delta", "output_index": 0, "content_index": 0,
             "item_id": message["id"], "delta": "session-chain-ok", "logprobs": []},
            {"type": "response.completed", "response": response},
        )
        for index, event in enumerate(frames):
            self.wfile.write(("data: " + json.dumps({**event, "sequence_number": index}) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()

    def count_input_tokens(self, authorization):
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 8192:
            self.send_error(400)
            return
        prompt = json.loads(self.rfile.read(size)).get("input")
        try:
            identity = str(uuid.UUID(prompt))
        except (AttributeError, TypeError, ValueError):
            self.send_error(400)
            return
        with (fault_root / (identity + ".count-sends")).open("a") as output:
            output.write("sent\n")
        try:
            header, payload, signature = (authorization or "").removeprefix("Bearer ").split(".")
            claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            accepted = (header == "eyJhbGciOiJub25lIn0" and signature == "fixture"
                        and claims["count_fixture"] == identity)
        except (KeyError, TypeError, ValueError):
            accepted = False
        if not accepted:
            self.send_error(401)
            return
        raw = b'{"object":"response.input_tokens","input_tokens":19}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


if count_credential_test:
    credential_server = ThreadingHTTPServer(("0.0.0.0", 8080), CountCredentialFixture)
    Thread(target=credential_server.serve_forever, daemon=True).start()
server = ThreadingHTTPServer((os.environ.get("TEST_SYNTHETIC_PROVIDER_BIND", "127.0.0.1"), 443), SessionFixture)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain("/tests/upstream.crt", "/tests/upstream.key")
server.socket = context.wrap_socket(server.socket, server_side=True)
print("DASWORK_SESSION_SYNTHETIC_READY", flush=True)
server.serve_forever()

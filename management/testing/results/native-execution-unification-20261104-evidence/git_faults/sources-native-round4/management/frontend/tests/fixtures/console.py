"""PTY transport for Playwright's isolated recovery CLI tests; no test runner or files."""
import errno
import json
import os
import pty
import re
import select
import subprocess
import sys
import time


def run(spec):
    master, slave = pty.openpty()
    process = subprocess.Popen(spec["command"], stdin=slave, stdout=slave, stderr=slave)
    os.close(slave)
    captured = bytearray()
    sent_reason = sent_confirmation = False
    try:
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            ready, _, _ = select.select([master], [], [], 0.25)
            if ready:
                try:
                    chunk = os.read(master, 65536)
                except OSError as failure:
                    if failure.errno == errno.EIO:
                        break
                    raise
                if not chunk:
                    break
                captured.extend(chunk)
                if len(captured) > 8 * 1024 * 1024:
                    raise RuntimeError("Bounded console capture exceeded")
                text = captured.decode("utf-8", errors="replace")
                if not sent_reason and "操作原因: " in text:
                    # Observe only sockets owned by recovery PID 1, not Docker's DNS listener.
                    listing = subprocess.check_output(["docker", "exec", spec["name"], "sh", "-c",
                        'for fd in /proc/1/fd/*; do readlink "$fd"; done; cat /proc/net/tcp /proc/net/tcp6'], text=True)
                    sockets = set(re.findall(r"socket:\[(\d+)\]", listing))
                    listeners = [line for line in listing.splitlines() if len(line.split()) >= 10
                        and line.split()[3] == "0A" and line.split()[9] in sockets]
                    if listeners:
                        raise RuntimeError("Recovery process owns a listener")
                    os.write(master, (spec["reason"] + "\n").encode())
                    sent_reason = True
                if sent_reason and not sent_confirmation and "输入目标登录账号确认: " in text:
                    os.write(master, (spec["confirmation"] + "\n").encode())
                    sent_confirmation = True
            if process.poll() is not None and not ready:
                break
        else:
            raise RuntimeError("Recovery console timed out")
        code = process.wait(timeout=10)
        text = captured.decode("utf-8", errors="replace")
        events = re.findall(r"(?:恢复事件|失败恢复事件已记录):\s*([0-9a-f-]{36})", text)
        credential = None
        marker = "请交付后立即设置个人密码。"
        if code == 0 and text.count(marker) == 1:
            candidate = text.split(marker, 1)[1].lstrip("\r\n").splitlines()[0]
            if re.fullmatch(r"[A-Za-z0-9_-]{20}", candidate) and text.count(candidate) == 1:
                credential = candidate
        return {"exitCode": code, "prompts": sent_reason and sent_confirmation,
            "noListener": sent_reason, "eventIds": events, "credential": credential,
            "hasHash": bool(re.search(r"\$(?:argon2(?:id|i|d)\$|2[aby]\$[0-9]{2}\$)", text)),
            "errorCode": next((value for value in ["RECOVERY_NOT_ALLOWED", "CONFIRMATION_REQUIRED", "RECOVERY_FAILED"] if value + ":" in text), None),
            "leaked": any(value in text for value in spec["secrets"])}
    finally:
        os.close(master)
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
        subprocess.run(["docker", "rm", "--force", spec["name"]], capture_output=True, timeout=15)
        captured.clear()


try:
    result = run(json.load(sys.stdin))
    sys.stdout.write(json.dumps(result))  # Credential travels through an anonymous pipe to its fixture only.
except Exception:
    sys.stderr.write("Isolated recovery console unavailable\n")
    sys.exit(1)

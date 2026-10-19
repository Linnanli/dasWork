"""Bounded PTY transport for secret maintenance tests; returns safe metadata, never console text."""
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
    sent_reason = sent_confirmation = no_listener = False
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
                    raise RuntimeError("Bounded capture exceeded")
                text = captured.decode("utf-8", errors="replace")
                if not sent_reason and "操作原因: " in text:
                    listing = subprocess.check_output(["docker", "exec", spec["name"], "sh", "-c",
                        'for fd in /proc/1/fd/*; do readlink "$fd"; done; cat /proc/net/tcp /proc/net/tcp6'], text=True)
                    sockets = set(re.findall(r"socket:\[(\d+)\]", listing))
                    listeners = [line for line in listing.splitlines() if len(line.split()) >= 10
                        and line.split()[3] == "0A" and line.split()[9] in sockets]
                    no_listener = not listeners
                    os.write(master, (spec["reason"] + "\n").encode())
                    sent_reason = True
                if sent_reason and not sent_confirmation and "输入维护编号确认: " in text:
                    os.write(master, (spec["confirmation"] + "\n").encode())
                    sent_confirmation = True
            if process.poll() is not None and not ready:
                break
        else:
            raise RuntimeError("Console timed out")
        code = process.wait(timeout=10)
        text = captured.decode("utf-8", errors="replace")
        fields = {}
        for key in ["maintenanceId", "volumeId", "backupId", "state", "restore", "nextCursor", "scanned", "protected", "destroyed"]:
            values = re.findall(r"(?:^| )" + key + r"=([A-Za-z0-9._-]+)(?: |\r?$)", text, re.MULTILINE)
            if values:
                fields[key] = values[-1]
        return {"exitCode": code, "prompts": sent_reason and sent_confirmation, "noListener": no_listener,
            "fields": fields, "records": len(re.findall(r"^reference=sv1\.", text, re.MULTILINE)),
            "errorCode": next(iter(re.findall(r"^([A-Z_]{3,64}): ", text, re.MULTILINE)), None),
            "leaked": any(value and value in text for value in spec["secrets"])}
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
    sys.stdout.write(json.dumps(run(json.load(sys.stdin))))
except Exception:
    sys.stderr.write("Isolated secret maintenance console unavailable\n")
    sys.exit(1)

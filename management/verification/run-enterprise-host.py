#!/usr/bin/env python3
"""Launch the built enterprise backend against the isolated acceptance services."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import socket
import stat
import subprocess
import sys
import zipfile


ROOT = Path(__file__).resolve().parent.parent


def fail(message):
    raise SystemExit(message)


def private_env(path):
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except OSError:
        fail("Cannot read the private enterprise environment file.")
    with os.fdopen(fd) as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077:
            fail("Enterprise environment must be a regular private file (0600).")
        values = {}
        for line in source:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            match = re.fullmatch(r"([A-Z][A-Z0-9_]*)=([A-Za-z0-9_./+@:=,-]*)", line)
            if not match or match[1] in values:
                fail("Invalid or duplicate enterprise environment entry; shell syntax is not supported.")
            values[match[1]] = match[2]
    required = ["ENTERPRISE_POSTGRES_PASSWORD", "ENTERPRISE_REDIS_PASSWORD",
                "ENTERPRISE_DELIVERY_REDIS_PASSWORD", "ENTERPRISE_DELIVERY_KEY", "ENTERPRISE_JWT_SECRET"]
    if any(not values.get(key) for key in required):
        fail("Enterprise environment is incomplete.")
    return values


def port(values, key, default):
    value = values.get(key, str(default))
    if not value.isdecimal() or not 1024 <= int(value) <= 65535:
        fail(f"Invalid {key}; an unprivileged TCP port is required.")
    return value


def private_output(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | getattr(os, "O_NOFOLLOW", 0), 0o600)
    except OSError:
        fail("Cannot open the private backend log.")
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        fail("Backend log must be a regular file.")
    os.fchmod(fd, 0o600)
    return fd


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env.enterprise")
    parser.add_argument("--jar", type=Path, default=ROOT / "backend/ruoyi-admin/target/ruoyi-admin.jar")
    parser.add_argument("--log-file", type=Path, default=ROOT / "verification/enterprise-host.log")
    parser.add_argument("--acceptance", action="store_true",
                        help="Explicitly enable imports with acceptance-only limits: 100 rows, 1 MiB.")
    parser.add_argument("--check", action="store_true", help="Validate inputs without starting Java.")
    parser.add_argument("--detach", action="store_true", help="Start a separate process and return its PID.")
    args = parser.parse_args()
    os.umask(0o077)
    values = private_env(args.env_file)
    jar = args.jar.resolve()
    if not jar.is_file():
        fail("Build the enterprise fat jar before starting the host backend.")
    try:
        with zipfile.ZipFile(jar) as archive:
            if "BOOT-INF/classes/org/dromara/web/enterprise/EnterpriseAuthService.class" not in archive.namelist():
                fail("Selected fat jar does not contain the enterprise backend.")
    except zipfile.BadZipFile:
        fail("Selected artifact is not a valid fat jar.")

    java_home = os.environ.get("ENTERPRISE_JAVA_HOME") or os.environ.get("JAVA_HOME")
    java = str(Path(java_home) / "bin/java") if java_home else shutil.which("java")
    if not java or not Path(java).is_file():
        fail("Set ENTERPRISE_JAVA_HOME to the deployed Java 21 runtime.")
    # Do not forward Java option variables, inherited provider credentials or unrelated application config.
    environment = {key: value for key, value in os.environ.items()
                   if key in {"PATH", "LANG", "LC_ALL", "TERM"}}
    version = subprocess.run([java, "-version"], capture_output=True, text=True, env=environment)
    major = re.search(r'version "(\d+)', version.stderr + version.stdout)
    if version.returncode or not major or int(major[1]) < 21:
        fail("A Java runtime version 21 or later is required.")

    backend_port = port(values, "ENTERPRISE_BACKEND_PORT", 18081)
    max_bytes = "1048576" if args.acceptance else values.get("ENTERPRISE_IMPORT_MAX_BYTES", "10485760")
    max_rows = "100" if args.acceptance else values.get("ENTERPRISE_IMPORT_MAX_ROWS", "5000")
    if not max_bytes.isdecimal() or not max_rows.isdecimal() or int(max_bytes) <= 0 or int(max_rows) <= 0:
        fail("Import limits must be positive integers.")
    environment.update({
        "SPRING_PROFILES_ACTIVE": "management,enterprise",
        "SERVER_ADDRESS": "127.0.0.1",
        "MANAGEMENT_PORT": backend_port,
        "POSTGRES_HOST": "127.0.0.1",
        "POSTGRES_PORT": port(values, "ENTERPRISE_POSTGRES_PORT", 15433),
        "POSTGRES_DB": values.get("ENTERPRISE_POSTGRES_DB", "daswork_enterprise"),
        "POSTGRES_USER": values.get("ENTERPRISE_POSTGRES_USER", "daswork_enterprise"),
        "POSTGRES_PASSWORD": values["ENTERPRISE_POSTGRES_PASSWORD"],
        "REDIS_HOST": "127.0.0.1",
        "REDIS_PORT": port(values, "ENTERPRISE_REDIS_PORT", 16380),
        "REDIS_PASSWORD": values["ENTERPRISE_REDIS_PASSWORD"],
        "ENTERPRISE_DELIVERY_REDIS_HOST": "127.0.0.1",
        "ENTERPRISE_DELIVERY_REDIS_PORT": port(values, "ENTERPRISE_DELIVERY_REDIS_PORT", 16381),
        "ENTERPRISE_DELIVERY_REDIS_PASSWORD": values["ENTERPRISE_DELIVERY_REDIS_PASSWORD"],
        "ENTERPRISE_DELIVERY_KEY": values["ENTERPRISE_DELIVERY_KEY"],
        "MANAGEMENT_JWT_SECRET": values["ENTERPRISE_JWT_SECRET"],
        "ENTERPRISE_COMMAND_KEY_ID": values.get("ENTERPRISE_COMMAND_KEY_ID", ""),
        "ENTERPRISE_COMMAND_KEYS": values.get("ENTERPRISE_COMMAND_KEYS", ""),
        "ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS": values.get("ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS", ""),
        "ENTERPRISE_AI_SETTLEMENT_CURRENCY": values.get("ENTERPRISE_AI_SETTLEMENT_CURRENCY", ""),
        "ENTERPRISE_AI_SECRET_ROOT": values.get("ENTERPRISE_AI_SECRET_ROOT", ""),
        "ENTERPRISE_AI_SECRET_ENCRYPTION_KEY_ID": values.get("ENTERPRISE_AI_SECRET_ENCRYPTION_KEY_ID", ""),
        "ENTERPRISE_AI_SECRET_ENCRYPTION_KEYS": values.get("ENTERPRISE_AI_SECRET_ENCRYPTION_KEYS", ""),
        "ENTERPRISE_AI_SECRET_FINGERPRINT_KEY_ID": values.get("ENTERPRISE_AI_SECRET_FINGERPRINT_KEY_ID", ""),
        "ENTERPRISE_AI_SECRET_FINGERPRINT_KEYS": values.get("ENTERPRISE_AI_SECRET_FINGERPRINT_KEYS", ""),
        "ENTERPRISE_IMPORT_MAX_BYTES": max_bytes,
        "ENTERPRISE_IMPORT_MAX_ROWS": max_rows,
        "ENTERPRISE_IMPORT_VALIDATED": "true" if args.acceptance else "false",
    })
    metadata = {"profiles": "management,enterprise", "address": "127.0.0.1", "port": int(backend_port),
                "imports": {"validated": args.acceptance, "maxBytes": int(max_bytes), "maxRows": int(max_rows)},
                "jar": str(jar), "log": str(args.log_file.resolve())}
    if args.check:
        print(json.dumps({"checked": True, **metadata}, ensure_ascii=False))
        return
    with socket.socket() as probe:
        try:
            probe.bind(("127.0.0.1", int(backend_port)))
        except OSError:
            fail("Enterprise backend port is already occupied; no existing process was stopped.")
    log_fd = private_output(args.log_file)
    command = [java, "-jar", str(jar)]
    if args.detach:
        with os.fdopen(log_fd, "ab", buffering=0) as log:
            process = subprocess.Popen(command, cwd=ROOT, env=environment,
                                       stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
        print(json.dumps({"pid": process.pid, **metadata}, ensure_ascii=False))
        return
    print(json.dumps({"pid": os.getpid(), **metadata}, ensure_ascii=False), flush=True)
    os.dup2(log_fd, sys.stdout.fileno())
    os.dup2(log_fd, sys.stderr.fileno())
    os.close(log_fd)
    os.chdir(ROOT)
    os.execve(java, command, environment)


if __name__ == "__main__":
    main()

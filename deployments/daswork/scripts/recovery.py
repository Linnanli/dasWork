"""Expose data services on temporary loopback ports for the existing host recovery CLI."""
import json
import os
from pathlib import Path
import subprocess
import tempfile


def recover(values, arguments):
    from deploy import DEPLOYMENT, ENV_FILE, REPOSITORY, environment, require
    with tempfile.TemporaryDirectory(prefix="recovery-", dir=ENV_FILE.parent) as directory:
        root = Path(directory)
        overlay = root / "ports.json"
        services = ["postgres", "redis", "delivery-redis"]
        overlay.write_text(json.dumps({"services": {name: {"ports": ["127.0.0.1::" + str(5432 if name == "postgres" else 6379)]} for name in services}}))
        base = ["docker", "compose", "--project-directory", str(DEPLOYMENT), "--env-file", str(ENV_FILE),
                "--project-name", values.get("DASWORK_PROJECT", "daswork"), "-f", str(DEPLOYMENT / "compose.yaml")]
        def invoke(args, capture=False, maintenance=True):
            return subprocess.run(base + (["-f", str(overlay)] if maintenance else []) + args,
                                  env=environment(values), text=True, check=True,
                                  stdout=subprocess.PIPE if capture else None, timeout=120)
        try:
            invoke(["up", "-d", "--no-deps", "--wait", *services])
            # Forward only fields consumed by the existing recovery CLI.
            keys = {"ENTERPRISE_POSTGRES_DB", "ENTERPRISE_POSTGRES_USER", "ENTERPRISE_POSTGRES_PASSWORD",
                    "ENTERPRISE_REDIS_PASSWORD", "ENTERPRISE_DELIVERY_REDIS_PASSWORD", "ENTERPRISE_DELIVERY_KEY",
                    "ENTERPRISE_JWT_SECRET", "ENTERPRISE_COMMAND_KEY_ID", "ENTERPRISE_COMMAND_KEYS",
                    "ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS", "ENTERPRISE_AI_SETTLEMENT_CURRENCY"}
            recovery_values = {key: value for key, value in values.items() if key in keys}
            for service, key, port in [("postgres", "ENTERPRISE_POSTGRES_PORT", "5432"), ("redis", "ENTERPRISE_REDIS_PORT", "6379"),
                                       ("delivery-redis", "ENTERPRISE_DELIVERY_REDIS_PORT", "6379")]:
                address = invoke(["port", service, port], capture=True).stdout.strip()
                require(address.startswith("127.0.0.1:"), "恢复端口必须绑定回环地址。")
                recovery_values[key] = address.rsplit(":", 1)[1]
            configuration = root / "recovery.env"
            configuration.touch(mode=0o600)
            configuration.write_text("".join(k + "=" + v + "\n" for k, v in recovery_values.items()))
            subprocess.run([str(REPOSITORY / "management/scripts/daswork-admin"), "recover-admin", *arguments],
                           check=True, env={**os.environ, "DASWORK_RECOVERY_ENV_FILE": str(configuration)})
        finally:
            invoke(["up", "-d", "--no-deps", "--wait", *services], maintenance=False)

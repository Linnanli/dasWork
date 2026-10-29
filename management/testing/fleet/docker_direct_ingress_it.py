#!/usr/bin/env python3
"""Opt-in actual native Docker direct-route test. No Provider calls or enterprise license mock."""
import argparse
import base64
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import litellm_direct_ingress as ingress
import litellm_fleet as fleet


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ["image", "image-id", "enterprise-id", "output-dir"]: parser.add_argument("--" + name, required=True)
    args = parser.parse_args(argv)
    ingress._uuid(args.enterprise_id)
    fleet.require(fleet.matches(args.image_id, fleet.IMAGE), "INVALID_IMAGE_ID")
    output = Path(args.output_dir).resolve(); output.mkdir(mode=0o700, parents=True, exist_ok=False)
    docker = shutil.which("docker"); fleet.require(docker is not None, "DOCKER_UNAVAILABLE")
    containers = []; network = None; owned = []; result = None
    def command(values, timeout=60):
        executed = subprocess.run([docker, *values], capture_output=True, timeout=timeout)
        fleet.require(executed.returncode == 0, "TEST_DOCKER_COMMAND_FAILED")
        return executed.stdout
    def create(values):
        cid = command(["create", *values]).decode().strip(); fleet.require(fleet.matches(cid, fleet.HEX))
        containers.append(cid); owned.append(cid); return cid
    def save(name, document):
        return fleet.write_new(str(output / name), document)
    try:
        fleet.require(json.loads(command(["image", "inspect", "--format", "{{json .Id}}", args.image])) == args.image_id,
                      "TEST_IMAGE_ID_MISMATCH")
        # Images must already be installed; no implicit pulls.
        command(["image", "inspect", "--format", "{{json .Id}}", "postgres:17-alpine"])
        context = command(["context", "show"]).decode().strip(); run = fleet.DockerRunner()
        engine = json.loads(command(["info", "--format", "{{json .ID}}"])); token = uuid.uuid4().hex[:12]
        network = command(["network", "create", "--label", "com.daswork.direct-ingress-test=" + token,
                           "daswork-direct-" + token]).decode().strip()
        project = "daswork-direct-" + token; host_id = str(uuid.uuid4()); password = secrets.token_hex(24)
        master = "sk-" + secrets.token_hex(24)
        with tempfile.TemporaryDirectory(prefix="daswork-direct-ingress-") as temporary:
            private = Path(temporary)
            def write(name, value):
                path = private / name
                with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as stream: stream.write(value)
                return path
            def openssl(values):
                executed = subprocess.run(["openssl", *values], capture_output=True, timeout=30)
                fleet.require(executed.returncode == 0, "TEST_TLS_UNAVAILABLE")
                return executed.stdout
            key = private / "server.key"; cert = private / "server.crt"
            openssl(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost", "-days", "1",
                "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", str(key), "-out", str(cert)])
            pin = hashlib.sha256(openssl(["x509", "-in", str(cert), "-outform", "DER"])).hexdigest()
            write("config.yaml", "model_list: []\ngeneral_settings: {}\n")
            write("content-proof.json", json.dumps({"schemaVersion": 1, "kind": "DASWORK_NATIVE_CONTENT_PROOF_KEYS_V1",
                                                   "keys": {"fixture": base64.b64encode(secrets.token_bytes(32)).decode()}}))
            pg_env = write("postgres.env", "POSTGRES_DB=native_configuration\nPOSTGRES_USER=native_configuration\nPOSTGRES_PASSWORD=" + password + "\n")
            native_env = write("native.env", "\n".join([
                "DATABASE_URL=postgresql://native_configuration:" + password + "@configuration-postgres:5432/native_configuration",
                "STORE_MODEL_IN_DB=True", "CONFIG_FILE_PATH=/fixture/config.yaml", "LITELLM_MASTER_KEY=" + master,
                "LITELLM_SALT_KEY=" + secrets.token_hex(32), "LITELLM_LOCAL_MODEL_COST_MAP=True", "LITELLM_TELEMETRY=False",
                "DASWORK_NATIVE_CONTENT_PROOF_FILE=/fixture/content-proof.json", "DASWORK_NATIVE_CONTROL_ORIGIN=https://localhost:4000",
                "DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256=" + pin, "DASWORK_NATIVE_CONTROL_CA_FILE=/fixture/server.crt",
                "DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE=/fixture/server.crt", "DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE=/fixture/server.key", ""]))
            pg = create(["--network", network, "--network-alias", "configuration-postgres", "--env-file", str(pg_env),
                         "--tmpfs", "/var/lib/postgresql/data", "postgres:17-alpine"])
            command(["start", pg]); deadline = time.monotonic() + 60
            while True:
                ready = subprocess.run([docker, "exec", pg, "pg_isready", "-U", "native_configuration"], capture_output=True, timeout=5)
                if ready.returncode == 0: break
                fleet.require(time.monotonic() < deadline, "TEST_POSTGRES_NOT_READY"); time.sleep(.25)
            # Schema setup is separate; the serving container has an exact exec entrypoint.
            initialize = create(["--network", network, "--env-file", str(native_env), "--entrypoint", "prisma", args.image,
                                 "db", "push", "--schema=/app/schema.prisma", "--skip-generate"])
            command(["start", "-a", initialize], 120)
            command(["rm", initialize]); containers.remove(initialize)
            labels = {"com.docker.compose.project": project, "com.docker.compose.service": "proxy", "com.docker.compose.container-number": "1",
                      "com.docker.compose.oneoff": "False", "io.daswork.litellm.enterprise-id": args.enterprise_id,
                      "io.daswork.litellm.environment": "direct-ingress-development", "io.daswork.litellm.release-id": "fixture-policy"}
            create_args = ["--network", network, "--publish", "127.0.0.1::4000", "--env-file", str(native_env),
                           "--mount", "type=bind,source=" + str(private) + ",target=/fixture,readonly"]
            for name, value in labels.items(): create_args += ["--label", name + "=" + value]
            native = create(create_args + [args.image, "--host", "0.0.0.0", "--port", "4000", "--workers", "1", "--lifespan", "on",
                                          "--ssl-keyfile", "/fixture/server.key", "--ssl-certfile", "/fixture/server.crt"])
            command(["start", native]); ports = json.loads(command(["inspect", "--format", "{{json .NetworkSettings.Ports}}", native]))
            origin = "https://127.0.0.1:" + ports["4000/tcp"][0]["HostPort"]
            tls = ssl.create_default_context(cafile=str(cert)); deadline = time.monotonic() + 120
            while True:
                try:
                    with urllib.request.urlopen(origin + "/health/liveliness", context=tls, timeout=2) as response:
                        fleet.require(response.status == 200, "TEST_NATIVE_NOT_READY")
                    break
                except (OSError, urllib.error.URLError):
                    if time.monotonic() >= deadline:
                        (output / "native-startup.log").write_bytes(command(["logs", native]))
                        raise fleet.FleetError("TEST_NATIVE_NOT_READY") from None
                    time.sleep(.25)
            now = fleet.utcnow()
            manifest = {"schemaVersion": 1, "enterpriseId": args.enterprise_id, "environment": "direct-ingress-development", "revision": "1",
                "issuedAt": (now-dt.timedelta(seconds=60)).isoformat().replace("+00:00", "Z"),
                "validUntil": (now+dt.timedelta(seconds=600)).isoformat().replace("+00:00", "Z"), "nativeVersion": fleet.VERSION,
                "hosts": [{"hostId": host_id, "dockerContext": context, "dockerEngineId": engine, "composeProject": project,
                    "services": [{"serviceName": "proxy", "releaseId": "fixture-policy", "imageDigest": args.image_id, "expectedReplicas": 1}]}]}
            manifest_hash = save("fleet.json", manifest)
            binding = {"schemaVersion": 1, "kind": fleet.HOST_BINDING_KIND, "enterpriseId": args.enterprise_id,
                       "environment": manifest["environment"], "hostId": host_id, "fleetRevision": "1", "fleetSha256": manifest_hash}
            binding_hash = save("host.json", binding)
            snapshot = fleet.observe(manifest, manifest_hash, run, host_binding=binding, host_binding_digest=binding_hash)
            fleet.require(snapshot["hosts"][0]["state"] == "OBSERVED", "TEST_HOST_SOURCE_INCOMPLETE")
            snapshot_hash = save("host-observation.json", snapshot)
            route = {"schemaVersion": 1, "kind": ingress.ROUTE_KIND, "profile": ingress.PROFILE, "enterpriseId": args.enterprise_id,
                     "environment": manifest["environment"], "manifestSha256": manifest_hash, "hostId": host_id, "origin": origin}
            route_hash = save("route.json", route)
            observed = ingress.observe(manifest, manifest_hash, route, route_hash, snapshot, snapshot_hash, run)
            save("direct-ingress.json", observed)
            # Read the actual native process from the exact published endpoint, never infer it from an image label.
            body = json.dumps({"schemaVersion": 1, "requestId": str(uuid.uuid4())}).encode()
            request = urllib.request.Request(origin + "/daswork/native-process:observe", data=body,
                headers={"Authorization": "Bearer " + master, "Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(request, context=tls, timeout=5) as response: process = json.load(response)
            save("native-process.json", process)
            fleet.require(process["namespacePid"] == 1, "TEST_NATIVE_ENTRY_PROCESS_MISMATCH")
            # An additional same-scope container must invalidate collection, even if stopped.
            extra = create(["--label", "io.daswork.litellm.enterprise-id=" + args.enterprise_id, "--label",
                "io.daswork.litellm.environment=" + manifest["environment"], "--entrypoint", "sleep", "postgres:17-alpine", "30"])
            try:
                ingress.observe(manifest, manifest_hash, route, route_hash, snapshot, snapshot_hash, run)
                raise fleet.FleetError("TEST_EXTRA_CONTAINER_WAS_ACCEPTED")
            except fleet.FleetError as error:
                fleet.require(str(error) == "DIRECT_INGRESS_CONTAINER_SET_CHANGED", "TEST_EXTRA_CONTAINER_CHECK_FAILED")
            command(["rm", extra]); containers.remove(extra)
            command(["restart", native])
            try:
                ingress.observe(manifest, manifest_hash, route, route_hash, snapshot, snapshot_hash, run)
                raise fleet.FleetError("TEST_RESTART_WAS_ACCEPTED")
            except fleet.FleetError as error:
                fleet.require(str(error) == "DIRECT_INGRESS_SOURCE_CHANGED", "TEST_RESTART_CHECK_FAILED")
            result = {"status": "PASS", "imageId": args.image_id, "nativeProcessId": process.get("processId"),
                      "actualPublishedNativeIngress": True, "extraScopedContainerRejected": True, "originalAfterRestartRejected": True,
                      "providerCalls": 0, "paidCostCny": "0.00", "businessQualification": False, "hostPidMapValidated": False}
    finally:
        for cid in reversed(containers):
            subprocess.run([docker, "rm", "-f", cid], capture_output=True, timeout=30)
        if network is not None: subprocess.run([docker, "network", "rm", network], capture_output=True, timeout=30)
        cleanup = [{"containerId": cid, "removed": subprocess.run([docker, "inspect", cid], capture_output=True, timeout=10).returncode != 0} for cid in owned]
        network_removed = network is None or subprocess.run([docker, "network", "inspect", network], capture_output=True, timeout=10).returncode != 0
        save("cleanup.json", {"containers": cleanup, "networkId": network, "networkRemoved": network_removed})
    fleet.require(result is not None and all(row["removed"] for row in cleanup) and network_removed, "TEST_CLEANUP_INCOMPLETE")
    save("result.json", result); print(json.dumps(result)); return 0


if __name__ == "__main__":
    try: raise SystemExit(main())
    except fleet.FleetError as failure:
        print(str(failure), file=sys.stderr)
        raise SystemExit(1)
    except (OSError, subprocess.TimeoutExpired):
        print("DIRECT_INGRESS_NATIVE_TEST_FAILED; inspect the isolated output directory", file=sys.stderr)
        raise SystemExit(1)

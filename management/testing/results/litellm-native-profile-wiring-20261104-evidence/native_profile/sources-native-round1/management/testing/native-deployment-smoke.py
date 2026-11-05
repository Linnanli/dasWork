#!/usr/bin/env python3
"""Opt-in real enterprise-native Compose startup. No licence mock, model or Provider inference."""
import argparse
import base64
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import ssl
import subprocess
import tempfile
import time
import traceback
import urllib.error
import urllib.request
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[1]
LABEL = "com.daswork.native-deployment-smoke"


def require(condition, checkpoint):
    if not condition:
        raise RuntimeError(checkpoint)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", action="store_true", required=True)
    for name in ["native-image", "native-image-id", "java-image", "java-image-id", "output-dir"]:
        parser.add_argument("--" + name, required=True)
    parser.add_argument("--jar", type=Path, default=ROOT / "backend/ruoyi-admin/target/ruoyi-admin.jar")
    args = parser.parse_args()
    require(args.jar.is_file(), "packaged-jar-required")
    for image_id in [args.native_image_id, args.java_image_id]:
        require(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id), "immutable-image-id-required")
    output = Path(args.output_dir).resolve()
    output.mkdir(parents=True, exist_ok=False)
    os.chmod(output, 0o700)
    shutil.copy2(__file__, output / "runner.py")
    token = uuid.uuid4().hex[:12]
    project = "daswork-native-smoke-" + token
    private = Path(tempfile.mkdtemp(prefix=project + "-"))
    bundle = private / "bundle"
    bundle.mkdir(mode=0o700)
    secret_values = []
    checkpoints = []
    live_containers = {}
    result = {"state": "RUNNING", "project": project, "modelCalls": 0,
              "licenceMock": False, "fullSessionInferenceVerified": False,
              "jarSha256": hashlib.sha256(args.jar.read_bytes()).hexdigest()}
    with zipfile.ZipFile(args.jar) as archive:
        require(archive.read("BOOT-INF/classes/application-enterprise-native.yml") ==
                (ROOT / "backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml").read_bytes(),
                "packaged-profile-must-match-source")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("ENTERPRISE_", "COMPOSE_", "TEST_"))}
    env["PATH"] = env.get("PATH", "") + ":/usr/local/bin"
    docker = shutil.which("docker", path=env["PATH"])
    require(docker is not None, "docker-required")
    command = ["bash", str(ROOT / "scripts/enterprise-native-compose.sh"), "--project-name", project,
               "-f", str(private / "overlay.json")]
    started = False

    def redact(value):
        for secret in sorted(secret_values, key=len, reverse=True):
            value = value.replace(secret, "[REDACTED]")
        return re.sub(r"-----BEGIN [^-]+-----.*?-----END [^-]+-----", "[PEM OMITTED]", value, flags=re.S)

    def call(values, *, timeout=60, input_text=None, check=True):
        proc = subprocess.run(values, cwd=ROOT, env=env, input=input_text, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
        if check and proc.returncode:
            (output / "command-failure.log").write_text(redact(proc.stdout + proc.stderr))
            raise RuntimeError("command-exit-" + str(proc.returncode))
        return proc

    def dc(*values, **kwargs):
        return call([docker, *values], **kwargs)

    def compose(*values, **kwargs):
        return call(command + list(values), **kwargs)

    def save(name, value):
        (output / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")

    def checkpoint(name, **facts):
        checkpoints.append({"name": name, **facts})
        save("progress.json", {"state": "RUNNING", "checkpoints": checkpoints})
        print(name, flush=True)

    def write(path, value):
        path.write_text(value)
        os.chmod(path, 0o600)

    def snapshot():
        ids = dc("ps", "-aq").stdout.split()
        rows = json.loads(dc("inspect", *ids).stdout) if ids else []
        return {r["Id"]: {"name": r["Name"], "image": r["Image"], "state": r["State"]["Status"],
                           "running": r["State"]["Running"], "ports": r["HostConfig"]["PortBindings"]} for r in rows}

    def service(name):
        value = compose("ps", "-aq", name).stdout.strip()
        require(bool(re.fullmatch(r"[0-9a-f]{64}", value)), "one-owned-container-" + name)
        row = json.loads(dc("inspect", value).stdout)[0]
        require(row["Config"]["Labels"].get(LABEL) == token, "owned-container-label-" + name)
        live_containers[name] = {"id": row["Id"], "image": row["Image"], "state": row["State"]["Status"],
                                 "ports": row["NetworkSettings"]["Ports"]}
        if name in ["native", "backend"]:
            live_containers[name].update(entrypoint=row["Config"]["Entrypoint"], command=row["Config"]["Cmd"])
        save("live-containers.json", live_containers)
        return row

    def port(row, target):
        published = row["NetworkSettings"]["Ports"].get(str(target) + "/tcp") or []
        require(len(published) == 1, "published-port-unavailable-" + str(target))
        return int(published[0]["HostPort"])

    def sql(name, user, database, statement):
        return dc("exec", service(name)["Id"], "psql", "-v", "ON_ERROR_STOP=1", "-U", user,
                  "-d", database, "-Atc", statement).stdout.strip()

    def http(origin, method, path, body=None, token_value=None, context=None, contract=False):
        headers = {"Content-Type": "application/json", "clientid": "enterprise-web"}
        if token_value:
            headers["Authorization"] = "Bearer " + token_value
        if contract:
            headers["X-Daswork-AI-Contract"] = "LITELLM_NATIVE_V1"
        req = urllib.request.Request(origin + path, method=method, headers=headers,
                                     data=None if body is None else json.dumps(body).encode())
        try:
            response = urllib.request.urlopen(req, context=context, timeout=15)
        except urllib.error.HTTPError as failure:
            response = failure
        with response:
            return response.status, json.loads(response.read())

    def wait_ready(name, origin, path, context=None):
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            require(service(name)["State"]["Running"], name + "-exited-during-startup")
            try:
                status, body = http(origin, "GET", path, context=context)
                if status == 200:
                    return body
            except (OSError, ValueError):
                pass
            time.sleep(1)
        raise RuntimeError(name + "-readiness-timeout")

    before = snapshot()
    save("docker-before.json", before)
    try:
        require(not dc("ps", "-aq", "--filter", "label=com.docker.compose.project=" + project).stdout.strip(),
                "fresh-project-required")
        for image, expected in [(args.native_image, args.native_image_id), (args.java_image, args.java_image_id)]:
            row = json.loads(dc("image", "inspect", image).stdout)[0]
            require(row["Id"] == expected, "image-pin-mismatch")
        image_rows = [json.loads(dc("image", "inspect", name).stdout)[0] for name in ["postgres:17-alpine", "redis:7.4-alpine"]]
        pg_image, redis_image = [row["Id"] for row in image_rows]
        result["images"] = {"native": args.native_image_id, "java": args.java_image_id,
                            "postgres": pg_image, "redis": redis_image}
        password, master, p12_password = [secrets.token_hex(24) for _ in range(3)]
        master = "sk-" + master
        secret_values.extend([password, master, p12_password])

        def openssl(*values):
            return call(["openssl", *values]).stdout

        openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(private / "ca.key"),
                "-out", str(private / "ca.crt"), "-subj", "/CN=Isolated deployment smoke CA", "-days", "1",
                "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign")
        for name, usage, san in [("native", "serverAuth", "DNS:native,DNS:localhost,IP:127.0.0.1"),
                                 ("control", "serverAuth", "DNS:backend,DNS:localhost,IP:127.0.0.1"),
                                 ("worker", "clientAuth", ""), ("outsider", "clientAuth", "")]:
            openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", str(private / (name + ".key")),
                    "-out", str(private / (name + ".csr")), "-subj", "/CN=" + name)
            extensions = "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=" + usage + "\n"
            if san:
                extensions += "subjectAltName=" + san + "\n"
            write(private / (name + ".ext"), extensions)
            openssl("x509", "-req", "-in", str(private / (name + ".csr")), "-CA", str(private / "ca.crt"),
                    "-CAkey", str(private / "ca.key"), "-CAcreateserial", "-out", str(private / (name + ".crt")),
                    "-days", "1", "-extfile", str(private / (name + ".ext")))
        openssl("pkcs12", "-export", "-name", "control", "-inkey", str(private / "control.key"),
                "-in", str(private / "control.crt"), "-certfile", str(private / "ca.crt"),
                "-out", str(bundle / "control-server.p12"), "-passout", "pass:" + p12_password)
        keytool = shutil.which("keytool")
        require(keytool is not None, "keytool-required")
        call([keytool, "-importcert", "-noprompt", "-alias", "ca", "-file", str(private / "ca.crt"),
              "-keystore", str(bundle / "admin-trust.p12"), "-storetype", "PKCS12", "-storepass", p12_password])
        shutil.copy2(bundle / "admin-trust.p12", bundle / "control-trust.p12")
        for item in list(private.iterdir()) + list(bundle.iterdir()):
            if item.is_file():
                os.chmod(item, 0o600)

        def pin(name):
            der = ssl.PEM_cert_to_DER_cert((private / (name + ".crt")).read_text())
            return hashlib.sha256(der).hexdigest()

        base = {"ENTERPRISE_POSTGRES_PASSWORD": password, "ENTERPRISE_REDIS_PASSWORD": password,
                "ENTERPRISE_DELIVERY_REDIS_PASSWORD": password, "ENTERPRISE_JWT_SECRET": secrets.token_hex(32),
                "ENTERPRISE_DELIVERY_KEY": base64.b64encode(secrets.token_bytes(32)).decode(),
                "ENTERPRISE_COMMAND_KEY_ID": "smoke", "ENTERPRISE_COMMAND_KEYS": "smoke:" + base64.b64encode(secrets.token_bytes(32)).decode(),
                "ENTERPRISE_POSTGRES_DB": "enterprise_smoke", "ENTERPRISE_POSTGRES_USER": "enterprise_smoke",
                "ENTERPRISE_POSTGRES_VOLUME": project + "-pg", "ENTERPRISE_REDIS_VOLUME": project + "-redis"}
        for name in ["POSTGRES", "REDIS", "DELIVERY_REDIS", "BACKEND", "WEB"]:
            base["ENTERPRISE_" + name + "_PORT"] = "0"
        native = {"ENTERPRISE_NATIVE_DEPLOYMENT_ROOT": str(bundle), "ENTERPRISE_AI_SETTLEMENT_CURRENCY": "CNY",
                  "ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS": "api.provider.test", "ENTERPRISE_NATIVE_ADMIN_ORIGIN": "https://native:4000",
                  "ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256": pin("native"), "ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD": p12_password,
                  "ENTERPRISE_NATIVE_ADMIN_MASTER_KEY": master, "ENTERPRISE_NATIVE_INFERENCE_BASE_URL": "https://127.0.0.1:4000/v1",
                  "ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD": p12_password, "ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD": p12_password,
                  "ENTERPRISE_NATIVE_SERVICE_IDENTITIES": "smoke-worker:smoke-gateway:" + pin("worker"),
                  "ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID": "smoke-worker", "ENTERPRISE_NATIVE_CONTROL_PORT": "0"}
        for name in ["FLEET_MANIFEST", "FLEET_TRUST", "DIRECT_ROUTE", "WORKER_CHANNELS"]:
            native["ENTERPRISE_NATIVE_" + name + "_SHA256"] = "0" * 64
        secret_values.extend([base[k] for k in ["ENTERPRISE_JWT_SECRET", "ENTERPRISE_DELIVERY_KEY", "ENTERPRISE_COMMAND_KEYS"]])

        def env_files():
            for name, values in [("base.env", base), ("native.env", native)]:
                write(private / name, "".join(k + "='" + v + "'\n" for k, v in values.items()))
            env.update(ENTERPRISE_ENV_FILE=str(private / "base.env"), ENTERPRISE_NATIVE_ENV_FILE=str(private / "native.env"))

        write(private / "native-config.yaml", 'model_list: []\ngeneral_settings:\n  master_key: os.environ/LITELLM_MASTER_KEY\n  background_health_checks: false\n  apply_user_budget_to_team_keys: true\n  fail_closed_budget_enforcement: true\n  disable_budget_reservation: false\n  disable_reset_budget: false\nlitellm_settings:\n  num_retries: 0\n  telemetry: false\n  timezone: Asia/Shanghai\n  budget_reset_time: "00:00"\n')
        native_env = {"DATABASE_URL": "postgresql://native:" + password + "@native-postgres:5432/native", "STORE_MODEL_IN_DB": "True",
                      "CONFIG_FILE_PATH": "/fixture/native-config.yaml", "LITELLM_MASTER_KEY": master, "LITELLM_SALT_KEY": secrets.token_hex(32),
                      "LITELLM_LOCAL_MODEL_COST_MAP": "True", "LITELLM_TELEMETRY": "False",
                      "DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE": "LITELLM_SESSION_ADMISSION_V1",
                      "DASWORK_NATIVE_CONTROL_ORIGIN": "https://backend:9443", "DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256": pin("control"),
                      "DASWORK_NATIVE_CONTROL_CA_FILE": "/fixture/ca.crt", "DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE": "/fixture/worker.crt",
                      "DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE": "/fixture/worker.key"}
        secret_values.append(native_env["LITELLM_SALT_KEY"])
        native_files = private / "native-fixture"
        native_files.mkdir(mode=0o700)
        for name in ["native.key", "native.crt", "worker.key", "worker.crt", "ca.crt", "native-config.yaml"]:
            shutil.copy2(private / name, native_files / name)
        labels = {LABEL: token}
        overlay = {"services": {name: {"labels": labels} for name in ["postgres", "redis", "delivery-redis", "backend", "frontend"]},
                   "networks": {"default": {"labels": labels}},
                   "volumes": {name: {"labels": labels} for name in ["enterprise-postgres-data", "enterprise-redis-data"]}}
        overlay["services"]["postgres"]["image"] = pg_image
        for name in ["redis", "delivery-redis"]:
            overlay["services"][name]["image"] = redis_image
        overlay["services"]["backend"].update(image=args.java_image_id, entrypoint=["java", "-jar", "/app/app.jar"], command=[],
            volumes=[{"type": "bind", "source": str(args.jar.resolve()), "target": "/app/app.jar", "read_only": True,
                      "bind": {"create_host_path": False}}])
        overlay["services"]["native-postgres"] = {"image": pg_image, "labels": labels,
            "environment": {"POSTGRES_DB": "native", "POSTGRES_USER": "native", "POSTGRES_PASSWORD": password},
            "tmpfs": ["/var/lib/postgresql/data"], "healthcheck": {"test": ["CMD", "pg_isready", "-U", "native"], "interval": "2s", "retries": 45}}
        overlay["services"]["native-schema"] = {"image": args.native_image_id, "labels": labels, "environment": native_env,
            "entrypoint": ["prisma", "db", "push", "--schema=/app/schema.prisma", "--skip-generate"], "command": [],
            "depends_on": {"native-postgres": {"condition": "service_healthy"}}}
        overlay["services"]["native"] = {"image": args.native_image_id, "labels": labels, "environment": native_env,
            "volumes": [{"type": "bind", "source": str(native_files), "target": "/fixture", "read_only": True}],
            "ports": ["127.0.0.1::4000"], "command": ["--host", "0.0.0.0", "--port", "4000", "--lifespan", "on",
                "--ssl-keyfile", "/fixture/native.key", "--ssl-certfile", "/fixture/native.crt"],
            "depends_on": {"native-postgres": {"condition": "service_healthy"}}}
        write(private / "overlay.json", json.dumps(overlay))
        env_files()
        resolved = json.loads(compose("config", "--format", "json").stdout)
        require(resolved["name"] == project, "isolated-project-required")
        require(all(v["name"].startswith(project) for v in resolved["volumes"].values()), "isolated-volumes-required")
        require(resolved["services"]["backend"]["environment"]["SPRING_PROFILES_ACTIVE"] == "management,enterprise,enterprise-native", "actual-profile-required")
        checkpoint("isolated-real-overlay-resolved")
        started = True
        compose("up", "-d", "--wait", "--wait-timeout", "120", "--no-build", "--pull", "never", "postgres", "redis", "delivery-redis", "native-postgres", timeout=150)
        compose("run", "--rm", "--no-deps", "native-schema", timeout=120)
        compose("up", "-d", "--no-build", "--pull", "never", "native", timeout=60)
        native_row = service("native")
        native_origin = "https://127.0.0.1:" + str(port(native_row, 4000))
        native_tls = ssl.create_default_context(cafile=str(private / "ca.crt"))
        wait_ready("native", native_origin, "/health/liveliness", native_tls)
        checkpoint("pinned-unlicensed-native-ready")
        enterprise = sql("postgres", "enterprise_smoke", "enterprise_smoke", "select public_id::text from enterprise_ai_desktop_identity where instance_id=1")
        require(str(uuid.UUID(enterprise)) == enterprise, "business-enterprise-identity")
        host = str(uuid.uuid4())
        now = dt.datetime.now(dt.timezone.utc)
        issued = (now - dt.timedelta(minutes=2)).isoformat().replace("+00:00", "Z")
        until = (now + dt.timedelta(hours=1)).isoformat().replace("+00:00", "Z")
        manifest = {"schemaVersion": 1, "enterpriseId": enterprise, "environment": "isolated-startup-smoke", "revision": "1",
            "issuedAt": issued, "validUntil": until, "nativeVersion": {"core": "1.106.0", "enterprise": "0.1.76",
            "referenceCommit": "246c0e126b6ef09654af058a9f0cb966ad78c18d"}, "hosts": [{"hostId": host, "dockerContext": "smoke",
            "dockerEngineId": dc("info", "--format", "{{.ID}}").stdout.strip(), "composeProject": project,
            "services": [{"serviceName": "native", "releaseId": "startup-smoke", "imageDigest": args.native_image_id, "expectedReplicas": 1}]}]}
        def document(name, value, variable):
            raw = json.dumps(value, separators=(",", ":"))
            write(bundle / name, raw)
            native[variable] = hashlib.sha256(raw.encode()).hexdigest()
        document("fleet-manifest.json", manifest, "ENTERPRISE_NATIVE_FLEET_MANIFEST_SHA256")
        openssl("genpkey", "-algorithm", "Ed25519", "-out", str(private / "collector.key"))
        public = subprocess.check_output(["openssl", "pkey", "-in", str(private / "collector.key"), "-pubout", "-outform", "DER"])
        trust = {"schemaVersion": 1, "kind": "DASWORK_LITELLM_FLEET_TRUST_V1", "enterpriseId": enterprise,
            "environment": manifest["environment"], "fleetRevision": "1", "fleetSha256": native["ENTERPRISE_NATIVE_FLEET_MANIFEST_SHA256"],
            "issuedAt": issued, "validUntil": until, "collectors": [{"id": "smoke-collector", "publicKey": base64.b64encode(public).decode(), "hostIds": [host]}]}
        document("fleet-trust.json", trust, "ENTERPRISE_NATIVE_FLEET_TRUST_SHA256")
        route = {"schemaVersion": 1, "kind": "DASWORK_LITELLM_DIRECT_ROUTE_V1", "profile": "DOCKER_PUBLISHED_SINGLE_WORKER_V1",
            "enterpriseId": enterprise, "environment": manifest["environment"], "manifestSha256": native["ENTERPRISE_NATIVE_FLEET_MANIFEST_SHA256"],
            "hostId": host, "origin": native_origin}
        document("direct-route.json", route, "ENTERPRISE_NATIVE_DIRECT_ROUTE_SHA256")
        channels = {"schemaVersion": 1, "kind": "DASWORK_LITELLM_WORKER_CHANNELS_V1", "manifestSha256": native["ENTERPRISE_NATIVE_FLEET_MANIFEST_SHA256"],
            "channels": [{"hostId": host, "containerId": native_row["Id"], "origin": "https://native:4000", "certificateSha256": pin("native")}]}
        document("worker-channels.json", channels, "ENTERPRISE_NATIVE_WORKER_CHANNELS_SHA256")
        native["ENTERPRISE_NATIVE_INFERENCE_BASE_URL"] = native_origin + "/v1"
        env_files()
        compose("up", "-d", "--no-deps", "--no-build", "--pull", "never", "backend", timeout=60)
        backend_row = service("backend")
        origin = "http://127.0.0.1:" + str(port(backend_row, 8080))
        control = "https://127.0.0.1:" + str(port(backend_row, 9443))
        wait_ready("backend", origin, "/enterprise/setup/status")
        require(backend_row["Image"] == args.java_image_id and native_row["Image"] == args.native_image_id, "live-image-pin")
        checkpoint("packaged-native-profile-backend-ready")
        def data(method, path, body=None, token_value=None, contract=False):
            status, value = http(origin, method, path, body, token_value, contract=contract)
            require(status == 200 and value.get("code") == 200, "public-http-" + path + "-" + str(status) + "-" + str(value.get("errorCode")))
            return value["data"]
        admin_password = "Smoke!9x" + secrets.token_hex(12)
        secret_values.append(admin_password)
        data("POST", "/enterprise/setup", {"enterpriseName": "原生部署隔离验证", "login": "smoke.admin", "name": "隔离管理员",
             "password": admin_password, "confirmPassword": admin_password, "commandId": str(uuid.uuid4()), "reason": "隔离验证"})
        admin_token = data("POST", "/enterprise/auth/login", {"login": "smoke.admin", "password": admin_password})["token"]
        secret_values.append(admin_token)
        provider = data("POST", "/enterprise/ai/providers", {"name": "部署通道验证", "protocolProfileId": "OPENAI_CHAT_COMPLETIONS_V1",
            "endpoint": "https://api.provider.test/v1", "commandId": str(uuid.uuid4()), "reason": "隔离验证"}, admin_token)
        provider_id = str(provider["id"])
        require(bool(re.fullmatch(r"[1-9][0-9]*", provider_id)), "provider-id")
        credential = "synthetic-deployment-" + secrets.token_hex(24)
        secret_values.append(credential)
        path = "/enterprise/ai/providers/" + provider_id + "/credentials"
        saved = data("PUT", path, {"contractVersion": "LITELLM_NATIVE_V1", "executionBackend": "LITELLM_DB_API", "reason": "隔离验证", "apiKey": credential}, admin_token, True)
        require(saved.get("state") == "SAVED", "native-credential-save-ack")
        observed = data("GET", path, token_value=admin_token, contract=True)
        require(observed.get("presence") == "PRESENT" and credential not in json.dumps(observed), "native-credential-sanitized-read")
        raw = sql("native-postgres", "native", "native", 'select credential_values::text from "LiteLLM_CredentialsTable" where credential_name=\'dw-provider-' + provider_id + '-managed\'')
        encrypted = json.loads(raw)["api_key"]
        require(isinstance(encrypted, str) and encrypted and encrypted != credential, "native-db-encrypted-credential")
        verify = '''import json,sys
from litellm.proxy.common_utils.encrypt_decrypt_utils import decrypt_value_helper
value=json.load(sys.stdin)
assert decrypt_value_helper(value['encrypted'],'api_key')==value['expected'],'native-db-actual-secret-match'
print(json.dumps({'encryptedAtRest':True,'decryptedValueMatches':True}))
'''
        proof = json.loads(dc("exec", "-i", native_row["Id"], "python", "-c", verify,
                              input_text=json.dumps({"encrypted": encrypted, "expected": credential})).stdout)
        require(proof == {"encryptedAtRest": True, "decryptedValueMatches": True}, "native-db-actual-secret-match")
        checkpoint("java-native-real-credential-save-read", nativePresence=observed["presence"],
                   submittedValueConfirmed=observed.get("submittedValueConfirmed"), **proof)
        payload = {"contract": "LITELLM_SESSION_ADMISSION_V1", "presentedKeyFingerprint": "f" * 64, "requestId": str(uuid.uuid4())}
        for name, expected_status, expected_code in [("worker", 403, "SESSION_KEY_NOT_ACTIVE"), ("outsider", 401, "SERVICE_IDENTITY_UNTRUSTED")]:
            tls = ssl.create_default_context(cafile=str(private / "ca.crt"))
            tls.load_cert_chain(private / (name + ".crt"), private / (name + ".key"))
            status, body = http(control, "POST", "/enterprise/internal/ai/session-admission", payload, context=tls)
            require(status == expected_status and body.get("errorCode") == expected_code, "physical-mtls-" + name)
            checkpoint("physical-mtls-" + name, status=status, errorCode=body.get("errorCode"))
        status, body = http(origin, "POST", "/enterprise/internal/ai/session-admission", payload)
        require(status in [401, 403], "ordinary-http-cannot-substitute-mtls")
        checkpoint("ordinary-http-service-route-denied", status=status, errorCode=body.get("errorCode"))
        try:
            status, body = http(control, "POST", "/enterprise/internal/ai/session-admission", payload, context=native_tls)
            require(status in [401, 403], "client-certificate-required")
            checkpoint("no-client-certificate-denied", status=status)
        except (ssl.SSLError, urllib.error.URLError):
            checkpoint("no-client-certificate-denied", transport="TLS_REJECTED")
        probe = '''import asyncio,json,os,ssl,urllib.request,urllib.error,uuid
from daswork_native_policy.control import DenialConfiguration,MtlsControlClient,DenialUnavailable
from daswork_native_policy.session import SessionAdmission
config=DenialConfiguration(origin=os.environ['DASWORK_NATIVE_CONTROL_ORIGIN'],certificate_sha256=os.environ['DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256'],ca_file=os.environ['DASWORK_NATIVE_CONTROL_CA_FILE'],certificate_file=os.environ['DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE'],private_key_file=os.environ['DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE'])
tls=ssl.create_default_context(cafile=config.ca_file);tls.load_cert_chain(config.certificate_file,config.private_key_file)
payload={'contract':'LITELLM_SESSION_ADMISSION_V1','presentedKeyFingerprint':'f'*64,'requestId':str(uuid.uuid4())}
request=urllib.request.Request(config.origin+'/enterprise/internal/ai/session-admission',data=json.dumps(payload).encode(),headers={'Content-Type':'application/json'})
try: response=urllib.request.urlopen(request,context=tls,timeout=5)
except urllib.error.HTTPError as failure: response=failure
with response: status=response.status;body=json.loads(response.read())
assert status==403 and body.get('errorCode')=='SESSION_KEY_NOT_ACTIVE'
client=MtlsControlClient(config)
try:
 try: asyncio.run(SessionAdmission(client).check('f'*64,str(uuid.uuid4())))
 except DenialUnavailable: print(json.dumps({'status':status,'errorCode':body['errorCode'],'currentSessionAdmissionDenied':True}))
 else: raise AssertionError('Unknown session unexpectedly admitted')
finally: client.close()
'''
        probe_result = json.loads(dc("exec", native_row["Id"], "python", "-c", probe).stdout)
        require(probe_result.get("currentSessionAdmissionDenied") is True, "native-hook-control-denial")
        checkpoint("actual-native-hook-mtls-denial", **probe_result)
        status, body = http(native_origin, "POST", "/organization/new",
                            {"organization_alias": "must-refuse", "organization_id": "dw-smoke-unlicensed"}, master, native_tls)
        require(status == 403 and "enterprise" in json.dumps(body).lower(), "unlicensed-native-enterprise-refusal")
        require(sql("native-postgres", "native", "native", 'select count(*) from "LiteLLM_VerificationToken"') == "0", "no-native-keys-issued")
        require(sql("postgres", "enterprise_smoke", "enterprise_smoke", "select count(*) from enterprise_ai_session_key") == "0", "no-session-keys-created")
        checkpoint("unlicensed-no-inference-boundary", enterpriseStatus=status, nativeKeys=0, sessionKeys=0)
        result["state"] = "PASSED"
    except Exception as failure:
        result.update(state="FAILED", failureType=type(failure).__name__, failure=redact(str(failure)))
        (output / "failure.log").write_text(redact(traceback.format_exc()))
        print("FAILED " + result["failure"], flush=True)
    finally:
        cleanup_error = None
        if started:
            try:
                ids = dc("ps", "-aq", "--filter", "label=" + LABEL + "=" + token, check=False).stdout.split()
                for container in ids:
                    row = json.loads(dc("inspect", container).stdout)[0]
                    require(row["Config"]["Labels"].get(LABEL) == token, "cleanup-owned-container")
                    log = dc("logs", container, check=False)
                    (output / (row["Config"]["Labels"].get("com.docker.compose.service", "container") + ".log")).write_text(redact(log.stdout + log.stderr))
                for resource in ["network", "volume"]:
                    names = dc(resource, "ls", "--format", "{{.ID}}" if resource == "network" else "{{.Name}}",
                               "--filter", "label=com.docker.compose.project=" + project).stdout.split()
                    for name in names:
                        owned = json.loads(dc(resource, "inspect", name).stdout)[0]
                        require(owned.get("Labels", {}).get(LABEL) == token, "cleanup-owned-" + resource)
                cleanup = compose("down", "--volumes", "--remove-orphans", timeout=90, check=False)
                result["cleanupExitCode"] = cleanup.returncode
                require(cleanup.returncode == 0, "owned-compose-cleanup")
            except Exception as failure:
                cleanup_error = redact(str(failure))
                result.update(state="FAILED", cleanupFailure=cleanup_error)
        after = snapshot()
        save("docker-after.json", after)
        missing = sorted(set(before) - set(after))
        changed = [n for n in before if n in after and before[n] != after[n]]
        remaining = dc("ps", "-aq", "--filter", "label=" + LABEL + "=" + token).stdout.split()
        networks = dc("network", "ls", "-q", "--filter", "label=" + LABEL + "=" + token).stdout.split()
        volumes = dc("volume", "ls", "-q", "--filter", "label=" + LABEL + "=" + token).stdout.split()
        result["preservation"] = {"originalContainers": len(before), "originalRunning": sum(x["running"] for x in before.values()),
            "missingOriginal": missing, "changedOriginal": changed, "ownedContainersRemaining": remaining,
            "ownedNetworksRemaining": networks, "ownedVolumesRemaining": volumes,
            "newContainersRemaining": sorted(set(after) - set(before))}
        if missing or changed or remaining or networks or volumes or result["preservation"]["newContainersRemaining"]:
            result["state"] = "FAILED"
        result["checkpoints"] = checkpoints
        result["deployedProfile"] = "management,enterprise,enterprise-native"
        result["formalAcceptance"] = "NOT_RUN"
        save("result.json", result)
        save("progress.json", {"state": "FINISHED", "outcome": result["state"]})
        if cleanup_error or remaining or networks or volumes:
            result["privateFixtureRetainedForOwnedCleanup"] = str(private)
            save("result.json", result)
        else:
            shutil.rmtree(private)
        print(json.dumps({"state": result["state"], "checkpoints": len(checkpoints), "preservation": result["preservation"]}), flush=True)
    return 0 if result["state"] == "PASSED" else 1


if __name__ == "__main__":
    raise SystemExit(main())

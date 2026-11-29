#!/usr/bin/env python3
"""Single-host deployment launcher. Secrets stay in a private dotenv file."""
import base64
from contextlib import closing
from dataclasses import dataclass
import fcntl
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import ssl
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit

DEPLOYMENT = Path(__file__).resolve().parents[1]
REPOSITORY = DEPLOYMENT.parents[1]
ENV_FILE = Path(os.environ.get("DASWORK_ENV_FILE", DEPLOYMENT / ".local/deployment.env")).expanduser().absolute()
COMMUNITY_IMAGE = "daswork/litellm-community:1.109.1"
LEGACY_IMAGE = "daswork/litellm-native-policy:local"


@dataclass(frozen=True)
class NativeImage:
    image_id: str
    clean_room: bool
    tag_budget_patch: bool
    licensed: bool = False
    community: bool = False
    legacy_date_pricing: bool = False


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(arguments, *, capture=False, input_text=None, env=None, timeout=180):
    return subprocess.run([str(x) for x in arguments], check=True, text=True,
                          input=input_text, env=env, timeout=timeout,
                          stdout=subprocess.PIPE if capture else None,
                          stderr=subprocess.PIPE if capture else None)


def load_config():
    require(ENV_FILE.is_file() and not ENV_FILE.is_symlink(), "先运行 ./daswork init；配置必须是普通文件。")
    require(ENV_FILE.stat().st_mode & 0o077 == 0, "部署配置权限必须为 0600。")
    values = {}
    for line in ENV_FILE.read_text().splitlines():
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        require(separator and re.fullmatch(r"[A-Z][A-Z0-9_]*", key) and key not in values,
                "部署配置包含无效或重复字段。")
        require("\x00" not in value, "部署配置包含无效字符。")
        values[key] = value
    values["DASWORK_SOURCE_ROOT"] = str(REPOSITORY)
    project = values.get("DASWORK_PROJECT", "daswork")
    require(re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", project), "无效的 Compose 项目名。")
    require(project not in {"dascowork-management", "dascowork-enterprise", "daswork-management", "daswork-enterprise"},
            "新部署不能接管旧业务项目。")
    require(values.get("DASWORK_RESTART_POLICY", "no") in {"no", "unless-stopped"}, "重启策略只允许 no 或 unless-stopped。")
    return values


def environment(values):
    # Host dotenv/Compose settings must not silently change the selected deployment.
    inherited = {
        key: value for key, value in os.environ.items()
        if key != "LITELLM_LICENSE" and not key.startswith(("COMPOSE_", "ENTERPRISE_", "NATIVE_", "DASWORK_"))
    }
    return {**inherited, **values}


def compose(values, arguments, *, capture=False, input_text=None, build=False, artifacts=False, timeout=180):
    command = ["docker", "compose", "--project-directory", str(DEPLOYMENT), "--env-file", str(ENV_FILE),
               "--project-name", values.get("DASWORK_PROJECT", "daswork"), "-f", str(DEPLOYMENT / "compose.yaml")]
    if build:
        command += ["-f", str(DEPLOYMENT / "compose.dev.yaml")]
    if artifacts:
        command += ["-f", str(DEPLOYMENT / "compose.artifacts.yaml")]
    variant = values.get("DASWORK_NATIVE_VARIANT", "legacy")
    require(variant in {"legacy", "licensed-v109", "community-v109"}, "无法识别网关镜像类型。")
    if variant == "legacy":
        command += ["-f", str(DEPLOYMENT / "compose.legacy.yaml")]
        if build:
            command += ["-f", str(DEPLOYMENT / "compose.legacy-build.yaml")]
    elif variant == "licensed-v109":
        require(values.get("DASWORK_NATIVE_IMAGE") and values["DASWORK_NATIVE_IMAGE"] not in (LEGACY_IMAGE, COMMUNITY_IMAGE),
                "授权版需要单独的 DASWORK_NATIVE_IMAGE 标签。")
        command += ["-f", str(DEPLOYMENT / "compose.licensed.yaml")]
        if build:
            command += ["-f", str(DEPLOYMENT / "compose.licensed-build.yaml")]
    elif variant == "community-v109":
        require(values.get("DASWORK_NATIVE_IMAGE") and values["DASWORK_NATIVE_IMAGE"] != LEGACY_IMAGE,
                "社区版需要单独的 DASWORK_NATIVE_IMAGE 标签。")
        require(not values.get("LITELLM_LICENSE"), "社区版不接受 LITELLM_LICENSE。")
    return run(command + arguments, capture=capture, input_text=input_text, env=environment(values), timeout=timeout)


def private_write(path, content):
    with path.open("x") as stream:
        os.chmod(path, 0o600)
        stream.write(content)


def initialize():
    if ENV_FILE.exists() or ENV_FILE.is_symlink():
        load_config()
        print("已有配置保持不变。")
        return
    ENV_FILE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    # Generate files in a staging directory; failed initialization never leaves a half-written env.
    with tempfile.TemporaryDirectory(prefix="init-", dir=ENV_FILE.parent) as temporary:
        root = Path(temporary)
        backend, native, inference = root / "backend", root / "native", root / "inference"
        for directory in (backend, native, inference):
            directory.mkdir()
        password = secrets.token_hex(24)
        openssl = shutil.which("openssl")
        keytool = shutil.which("keytool")
        require(openssl and keytool, "初始化需要 OpenSSL 和 Java 21 keytool。")
        def openssl_run(*args):
            return run([openssl, *args], capture=True)
        openssl_run("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", root / "ca.key",
                    "-out", root / "ca.crt", "-subj", "/CN=DasWork local deployment CA", "-days", "365",
                    "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign")
        for name, usage, san in [("native", "serverAuth", "DNS:litellm,DNS:localhost,IP:127.0.0.1"),
                                 ("inference", "serverAuth", "DNS:localhost,IP:127.0.0.1"),
                                 ("control", "serverAuth", "DNS:backend"), ("worker", "clientAuth", "")]:
            openssl_run("req", "-newkey", "rsa:2048", "-nodes", "-keyout", root / (name + ".key"),
                        "-out", root / (name + ".csr"), "-subj", "/CN=daswork-" + name)
            extension = root / (name + ".ext")
            extension.write_text("basicConstraints=critical,CA:FALSE\nextendedKeyUsage=" + usage + "\n" +
                                 ("subjectAltName=" + san + "\n" if san else ""))
            openssl_run("x509", "-req", "-in", root / (name + ".csr"), "-CA", root / "ca.crt",
                        "-CAkey", root / "ca.key", "-CAcreateserial", "-out", root / (name + ".crt"),
                        "-days", "365", "-sha256", "-extfile", extension)
        key_env = {**os.environ, "DASWORK_P12_PASSWORD": password}
        run([openssl, "pkcs12", "-export", "-in", root / "control.crt", "-inkey", root / "control.key",
             "-certfile", root / "ca.crt", "-out", backend / "control-server.p12", "-passout", "env:DASWORK_P12_PASSWORD"],
            capture=True, env=key_env)
        for target in ["admin-trust.p12", "control-trust.p12"]:
            run([keytool, "-importcert", "-noprompt", "-alias", "daswork-ca", "-file", root / "ca.crt",
                 "-keystore", backend / target, "-storetype", "PKCS12", "-storepass:env", "DASWORK_P12_PASSWORD"],
                capture=True, env=key_env)
        for name in ["native.key", "native.crt", "worker.key", "worker.crt", "ca.crt"]:
            shutil.copy2(root / name, native / name)
        for name in ["inference.key", "inference.crt", "ca.crt"]:
            shutil.copy2(root / name, inference / name)
        def pin(name):
            return hashlib.sha256(ssl.PEM_cert_to_DER_cert((root / (name + ".crt")).read_text())).hexdigest()
        tls = ENV_FILE.parent / "tls"
        require(not tls.exists(), "TLS 目录已存在；请核对之前的初始化，未覆盖任何文件。")
        values = {
            "DASWORK_PROJECT": "daswork", "DASWORK_BIND_ADDRESS": "127.0.0.1", "DASWORK_RESTART_POLICY": "no",
            "DASWORK_BACKEND_IMAGE": "daswork/backend:local", "DASWORK_FRONTEND_IMAGE": "daswork/frontend:local",
            "DASWORK_NATIVE_VARIANT": "community-v109", "DASWORK_NATIVE_IMAGE": COMMUNITY_IMAGE,
            "DASWORK_NATIVE_EXPECTED_IMAGE_ID": "",
            "ENTERPRISE_POSTGRES_DB": "daswork_enterprise", "ENTERPRISE_POSTGRES_USER": "daswork_enterprise",
            "ENTERPRISE_POSTGRES_PASSWORD": secrets.token_hex(24), "ENTERPRISE_REDIS_PASSWORD": secrets.token_hex(24),
            "ENTERPRISE_DELIVERY_REDIS_PASSWORD": secrets.token_hex(24), "ENTERPRISE_DELIVERY_KEY": base64.b64encode(secrets.token_bytes(32)).decode(),
            "ENTERPRISE_JWT_SECRET": secrets.token_hex(32), "ENTERPRISE_COMMAND_KEY_ID": "command-v1",
            "ENTERPRISE_COMMAND_KEYS": "command-v1:" + base64.b64encode(secrets.token_bytes(32)).decode(),
            "ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS": "", "ENTERPRISE_AI_SETTLEMENT_CURRENCY": "CNY",
            "ENTERPRISE_WEB_PORT": "8002", "NATIVE_PORT": "4000", "NATIVE_POSTGRES_DB": "litellm",
            "NATIVE_POSTGRES_USER": "litellm", "NATIVE_POSTGRES_PASSWORD": secrets.token_hex(24),
            "NATIVE_SALT_KEY": secrets.token_hex(32), "LITELLM_LICENSE": "",
            "ENTERPRISE_NATIVE_DEPLOYMENT_ROOT": str(tls / "backend"), "NATIVE_TLS_ROOT": str(tls / "native"),
            "NATIVE_INGRESS_TLS_ROOT": str(tls / "inference"),
            "NATIVE_INGRESS_SMOKE_CA_FILE": str(tls / "ca.crt"),
            "ENTERPRISE_NATIVE_ADMIN_ORIGIN": "https://litellm:4000",
            "ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256": pin("native"),
            "ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD": password,
            "ENTERPRISE_NATIVE_ADMIN_MASTER_KEY": "sk-" + secrets.token_hex(32),
            "ENTERPRISE_NATIVE_INFERENCE_BASE_URL": "https://127.0.0.1:4000/v1",
            "ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD": password,
            "ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD": password,
            "ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID": "daswork-hook",
            "ENTERPRISE_NATIVE_SERVICE_IDENTITIES": "daswork-hook:daswork-gateway:" + pin("worker"),
            "ENTERPRISE_DESKTOP_SESSION_DURATION_SECONDS": "86400"}
        tls.mkdir(mode=0o700)
        for directory in (backend, native, inference):
            shutil.move(str(directory), tls / directory.name)
        for name in ["ca.crt", "ca.key"]:
            shutil.copy2(root / name, tls / name)
        for path in tls.rglob("*"):
            os.chmod(path, 0o700 if path.is_dir() else 0o600)
        private_write(ENV_FILE, "".join(key + "=" + value + "\n" for key, value in values.items()))
    print("已生成独立部署配置及本地 TLS。旧配置和数据卷未读取或修改。")


def resolved(values):
    return json.loads(compose(values, ["config", "--format", "json"], capture=True).stdout)


def inference_probe(values):
    base = values.get("ENTERPRISE_NATIVE_INFERENCE_BASE_URL", "")
    try:
        if not re.fullmatch(r"https://(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::[0-9]+)?/v1", base):
            raise ValueError()
        target = urlsplit(base)
        port = target.port
        if port in (0, 443) or (port is not None and target.netloc.rsplit(":", 1)[1] != str(port)):
            raise ValueError()
    except ValueError:
        raise RuntimeError("ENTERPRISE_NATIVE_INFERENCE_BASE_URL 必须是桌面使用的 HTTPS /v1 地址。") from None
    try:
        context = ssl.create_default_context()
        ca_file = values.get("NATIVE_INGRESS_SMOKE_CA_FILE")
        if ca_file:
            context.load_verify_locations(cafile=ca_file)
    except (OSError, ValueError):
        raise RuntimeError("无法加载推理入口信任证书，请核对 NATIVE_INGRESS_SMOKE_CA_FILE。") from None
    return target.hostname, port, context


def require_supported_docker():
    for command, minimum, name in [
        (["docker", "version", "--format", "{{.Server.Version}}"], (28, 0), "Docker Engine 28.0"),
        (["docker", "compose", "version", "--short"], (2, 36), "Docker Compose 2.36"),
    ]:
        version = re.match(r"v?(\d+)\.(\d+)", run(command, capture=True, timeout=15).stdout.strip())
        require(version and tuple(map(int, version.groups())) >= minimum, "部署至少需要 " + name)


def preflight(values):
    required = ["ENTERPRISE_POSTGRES_PASSWORD", "ENTERPRISE_REDIS_PASSWORD", "ENTERPRISE_DELIVERY_REDIS_PASSWORD",
                "ENTERPRISE_DELIVERY_KEY", "ENTERPRISE_JWT_SECRET", "ENTERPRISE_COMMAND_KEY_ID", "ENTERPRISE_COMMAND_KEYS",
                "NATIVE_POSTGRES_PASSWORD", "NATIVE_SALT_KEY", "ENTERPRISE_NATIVE_ADMIN_ORIGIN",
                "ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256", "ENTERPRISE_NATIVE_ADMIN_MASTER_KEY",
                "ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD", "ENTERPRISE_NATIVE_INFERENCE_BASE_URL",
                "ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD", "ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD",
                "ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID", "ENTERPRISE_NATIVE_SERVICE_IDENTITIES"]
    require(all(values.get(key) for key in required), "部署配置不完整；请核对 init 生成的配置。")
    for key, files in {"ENTERPRISE_NATIVE_DEPLOYMENT_ROOT": ["admin-trust.p12", "control-server.p12", "control-trust.p12"],
                       "NATIVE_TLS_ROOT": ["native.key", "native.crt", "ca.crt"]}.items():
        require(values.get(key) and all((Path(values[key]) / name).is_file() for name in files), "部署 TLS 文件缺失：" + key)
    ingress = Path(values.get("NATIVE_INGRESS_TLS_ROOT", ""))
    require(ingress.is_absolute() and all((ingress / name).is_file() for name in ("inference.key", "inference.crt", "ca.crt")),
            "请先按部署说明为 NATIVE_INGRESS_TLS_ROOT 配置推理证书、私钥及内部 LiteLLM CA，再运行 up。")
    probe = inference_probe(values)
    require_supported_docker()
    config = resolved(values)
    project = values.get("DASWORK_PROJECT", "daswork")
    require(all(v["name"].startswith(project + "_") for v in config["volumes"].values()), "数据卷必须属于当前项目。")
    for name, service in config["services"].items():
        for key in service.get("environment", {}):
            require(not key.startswith(("TEST_", "DASWORK_NATIVE_CONTRACT_MOCK", "DASWORK_NATIVE_SESSION_CHAIN_TEST")),
                    "正常部署不能启用测试开关。")
        try:
            run(["docker", "image", "inspect", service["image"]], capture=True, timeout=15)
        except subprocess.CalledProcessError:
            raise RuntimeError("镜像缺失：" + name + "；先运行 ./daswork build。") from None
    return probe


def native_image(values):
    image = values.get("DASWORK_NATIVE_IMAGE") or LEGACY_IMAGE
    result = run(["docker", "image", "inspect", "--format", "{{json .}}", image], capture=True, timeout=15)
    data = json.loads(result.stdout)
    image_id = data.get("Id", "")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id), "无法核对原生镜像摘要。")
    expected = values.get("DASWORK_NATIVE_EXPECTED_IMAGE_ID")
    if expected:
        require(image_id == expected, "网关镜像 ID 与验收记录不一致，请核对所选镜像。")
    config = data.get("Config") or {}
    labels = config.get("Labels") or {}
    edition = labels.get("org.daswork.litellm-runtime")
    clean_room = edition == "clean-room"
    licensed = edition == "licensed-v109"
    community = edition == "community-v109"
    variant = values.get("DASWORK_NATIVE_VARIANT", "legacy")
    require(edition != "community-v109-base" and
            (edition if licensed or community else "legacy") == variant, "网关镜像与部署类型不一致。")
    if licensed:
        require(values.get("LITELLM_LICENSE"), "授权版部署缺少 LITELLM_LICENSE。")
        require(labels.get("org.daswork.litellm-source") == "upstream",
                "授权版镜像需要使用官方 LiteLLM 基础镜像，请运行 ./daswork build litellm。")
    tag_budget = labels.get("org.daswork.tag-budget-patch") == "daswork-native-tag-budget-recovery-v1"
    if community:
        require(all(re.fullmatch(r"[0-9a-f]{40}", labels.get(name, "")) for name in
                    ("org.daswork.source-commit", "org.daswork.source-tree", "org.daswork.extension-reference"))
                and re.fullmatch(r"[0-9a-f]{64}", labels.get("org.daswork.source-input-sha256", "")),
                "社区版镜像缺少有效的源码和自研包标识。")
        require(not tag_budget, "社区版镜像混用了旧 Tag 预算补丁。")
        require(not values.get("LITELLM_LICENSE") and not any(
            item.partition("=")[0] == "LITELLM_LICENSE" for item in (config.get("Env") or ())),
            "社区版不接受 LITELLM_LICENSE。")
    if clean_room:
        require(all(re.fullmatch(r"[0-9a-f]{40}", labels.get(name, "")) for name in
                    ("org.daswork.source-commit", "org.daswork.source-tree")), "洁净室镜像缺少有效的源码标识。")
        require(not tag_budget, "洁净室镜像混用了旧 Tag 预算补丁。")
        require(not values.get("LITELLM_LICENSE") and not any(
            key.partition("=")[2] for key in (config.get("Env") or ()) if key.startswith("LITELLM_LICENSE=")),
            "洁净室镜像需要空的 LITELLM_LICENSE。")
    date_patch = variant == "legacy" and labels.get("org.daswork.runtime-patch") == "daswork-router-cost-replay-off-peak-dates-v1"
    return NativeImage(image_id, clean_room, tag_budget, licensed, community, date_patch)


def initialize_native_database(values, runtime):
    def scalar(query):
        return compose(values, ["exec", "-T", "litellm-postgres", "sh", "-c",
            'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
            input_text=query + ";\n", capture=True).stdout.strip()

    tables = scalar("select count(*) from information_schema.tables where table_schema='public'")
    require(tables.isdigit(), "无法核对原生 schema。")
    if runtime.licensed or runtime.community:
        if tables != "0":
            history = scalar("select count(*) from information_schema.tables where table_schema='public' "
                             "and table_name='_prisma_migrations'")
            require(history == "1", "存量原生库缺少迁移历史，请先在副本演练并建立经核对的基线。")
            ready = scalar("select count(*) filter (where finished_at is not null) > 0 and "
                           "count(*) filter (where finished_at is null and rolled_back_at is null) = 0 "
                           "from public._prisma_migrations")
            require(ready == "t", "原生库迁移记录为空或含未解决的失败，请先在副本核对。")
        return tables == "0"  # The pinned native entry point owns Prisma migrations.
    if runtime.clean_room:
        action = "--initialize-schema" if tables == "0" else "--check-schema"
        compose(values, ["run", "--rm", "--no-deps", "--pull", "never", "-T", "--entrypoint", "python", "litellm",
                         "-m", "daswork_enterprise", action], timeout=180)
        return tables == "0"
    if tables != "0":
        identity = scalar("select count(*) from information_schema.tables where table_schema='public' "
                          "and table_name in ('LiteLLM_VerificationToken','LiteLLM_OrganizationTable')")
        require(identity == "2", "非空原生库缺少必要 schema；拒绝自动修改，请先核对部署版本。")
        return False  # Existing schema is preserved; upgrades are explicit maintenance work.
    compose(values, ["run", "--rm", "--no-deps", "--entrypoint", "prisma", "litellm",
                     "db", "push", "--schema=/app/schema.prisma", "--skip-generate"], timeout=180)
    return True


def tag_budget_maintenance(values, operation, proof):
    states = compose(values, ["ps", "--all", "--format", "{{.State}}", "litellm"], capture=True).stdout.split()
    require(all(state in {"created", "exited", "dead"} for state in states),
            "请先停止 LiteLLM 并核对在途费用，再维护 Tag 预算。")
    compose(values, ["run", "--rm", "--no-deps", "--pull", "never", "-T", "--entrypoint", "python", "litellm",
                     "-m", "daswork_native_policy.tag_budget", operation], input_text=proof)


def request_status(connection, method, path):
    with closing(connection):
        if method == "POST":
            connection.request(method, path, body=b"{}", headers={"Content-Type": "application/json"})
        else:
            connection.request(method, path)
        with connection.getresponse() as response:
            return response.status


def check_inference(host, port, context):
    for method, path, expected in [
        ("POST", "/v1/responses", 401), ("POST", "/responses", 401), ("GET", "/v1/responses", 405),
        ("GET", "/health/liveliness", 404), ("GET", "/key/list", 404), ("POST", "/team/member_add", 404),
        ("POST", "/daswork/native-process:pricing-extensions", 404), ("POST", "/v1/chat/completions", 404),
        ("POST", "/enterprise/internal/ai/session-admission", 404),
    ]:
        try:
            status = request_status(http.client.HTTPSConnection(host, port, context=context, timeout=10), method, path)
        except ssl.SSLCertVerificationError:
            raise RuntimeError("推理入口证书校验失败，请核对配置的域名、证书链和 NATIVE_INGRESS_SMOKE_CA_FILE。") from None
        except (OSError, http.client.HTTPException):
            raise RuntimeError("无法访问配置的推理入口 " + path + "。") from None
        require(status == expected, "网关 TLS 入口返回非预期状态：" + path)


def smoke(values, inference, runtime):
    config = resolved(values)
    for service in config["services"]:
        row = json.loads(compose(values, ["ps", "--format", "json", service], capture=True).stdout)
        if isinstance(row, list):
            require(len(row) == 1, "服务数量异常：" + service); row = row[0]
        require(row.get("State") == "running" and row.get("Health") == "healthy", "服务未就绪：" + service)
        if service == "litellm" and (runtime.clean_room or runtime.licensed or runtime.community):
            container_id = row.get("ID", "")
            require(re.fullmatch(r"[0-9a-f]{12,64}", container_id), "无法核对运行中的网关容器。")
            active_image = run(["docker", "container", "inspect", "--format", "{{.Image}}", container_id],
                               capture=True, timeout=15).stdout.strip()
            require(active_image == runtime.image_id, "运行中的网关镜像与部署配置不一致。")
    bind = values.get("DASWORK_BIND_ADDRESS") or "127.0.0.1"
    host = bind.removeprefix("[").removesuffix("]")
    web_host = {"0.0.0.0": "127.0.0.1", "::": "::1"}.get(host, host)
    web_port = int(values.get("ENTERPRISE_WEB_PORT") or "8002")
    for method, path, expected in [
        ("GET", "/", 200), ("GET", "/api/enterprise/setup/status", 200),
        ("POST", "/api/enterprise/internal/ai/session-admission", 404),
    ]:
        try:
            status = request_status(http.client.HTTPConnection(web_host, web_port, timeout=10), method, path)
        except (OSError, http.client.HTTPException):
            raise RuntimeError("无法访问配置的管理入口 " + path + "。") from None
        require(status == expected, "管理入口返回非预期状态：" + path)
    check_inference(*inference)
    if runtime.clean_room:
        readiness_probe = """from contextlib import closing
from http.client import HTTPSConnection
from ssl import create_default_context

context = create_default_context(cafile="/run/daswork-native/ca.crt")
with closing(HTTPSConnection("localhost", 4000, context=context, timeout=5)) as connection:
    connection.request("GET", "/health/readiness")
    with connection.getresponse() as response:
        print(response.status)
"""
        readiness = compose(values, ["exec", "-T", "litellm", "python", "-c", readiness_probe], capture=True)
        require(readiness.stdout.strip() == "200", "洁净室 LiteLLM 未就绪，请检查待结算费用和数据库状态。")
        command = ["exec", "-T", "litellm", "python", "-m", "daswork_enterprise"]
        compose(values, [*command, "--check-schema"], capture=True)
        result = compose(values, [*command, "--smoke-hook"], capture=True)
        require(result.stdout.strip() == "DENIED", "Hook 会话拒绝检查失败。")
        print("七个服务、管理入口、网关 TLS 与就绪状态、预算 schema 和 Hook 单向 HTTPS 拒绝检查通过。")
        print("洁净室镜像 " + runtime.image_id)
        return
    if runtime.licensed or runtime.community:
        license_probe = '''import importlib.metadata, importlib.util, json, os, ssl, sys, urllib.request
from pathlib import Path

context = ssl.create_default_context(cafile="/run/daswork-native/ca.crt")
request = urllib.request.Request("https://localhost:4000/health/license",
    headers={"Authorization": "Bearer " + os.environ["LITELLM_MASTER_KEY"]})
with urllib.request.urlopen(request, context=context, timeout=5) as response:
    license_status = json.load(response)
if sys.argv[1] == "licensed-v109":
    print(license_status.get("license_type") == "enterprise" and license_status.get("has_license") is True)
else:
    with urllib.request.urlopen("https://localhost:4000/health/readiness", context=context, timeout=5) as response:
        ready = response.status == 200
    upstream_absent = all(importlib.util.find_spec(name) is None for name in ("enterprise", "litellm_enterprise"))
    extension = importlib.util.find_spec("daswork_enterprise")
    expected = importlib.metadata.distribution("daswork-enterprise").locate_file("daswork_enterprise/__init__.py")
    print(ready and license_status.get("license_type") == "community" and license_status.get("has_license") is False
          and "LITELLM_LICENSE" not in os.environ and upstream_absent
          and extension is not None and Path(extension.origin).resolve() == expected.resolve())
'''
        edition = "community-v109" if runtime.community else "licensed-v109"
        result = compose(values, ["exec", "-T", "litellm", "python", "-c", license_probe, edition], capture=True)
        if runtime.community:
            require(result.stdout.strip() == "True", "网关的社区许可、自研包来源或就绪检查失败。")
            print("七个服务、管理入口、推理入口、社区许可和自研包来源检查通过。")
            print("社区版镜像 " + runtime.image_id)
        else:
            require(result.stdout.strip() == "True", "网关未报告有效企业许可。")
            print("七个服务、管理入口、推理入口和 LiteLLM 原生企业许可检查通过。")
            print("授权版镜像 " + runtime.image_id)
        return
    # Use the installed Hook client and verify that Java actually received the unknown session.
    probe = '''import asyncio,json,os,ssl,urllib.request,urllib.error,uuid
from daswork_native_policy.control import DenialConfiguration,HttpsControlClient,DenialUnavailable
from daswork_native_policy.session import CONTRACT,PATH,SessionAdmission
c=DenialConfiguration(origin=os.environ['DASWORK_NATIVE_CONTROL_ORIGIN'],ca_file=os.environ['DASWORK_NATIVE_CONTROL_CA_FILE'])
tls=ssl.create_default_context(cafile=c.ca_file)
request=urllib.request.Request(c.origin+PATH,data=json.dumps({'contract':CONTRACT,'presentedKeyFingerprint':'f'*64,'requestId':str(uuid.uuid4())}).encode(),headers={'Content-Type':'application/json'})
try: response=urllib.request.urlopen(request,context=tls,timeout=5)
except urllib.error.HTTPError as failure: response=failure
with response: assert response.status==403 and json.loads(response.read()).get('errorCode')=='SESSION_KEY_NOT_ACTIVE'
async def check():
 client=HttpsControlClient(c)
 try:
  try: await SessionAdmission(client).check('f'*64,str(uuid.uuid4()))
  except DenialUnavailable: print('DENIED')
  else: raise RuntimeError('Unknown session admitted')
 finally: await client.aclose()
asyncio.run(check())
'''
    require(compose(values, ["exec", "-T", "litellm", "python", "-c", probe], capture=True).stdout.strip() == "DENIED", "Hook 会话拒绝检查失败。")
    print("七个服务、管理页面、API 代理、网关 TLS 和 Hook 单向 HTTPS 拒绝检查通过。")
    print("企业许可：" + ("已配置，业务有效性需单独核验" if values.get("LITELLM_LICENSE") else "未配置；企业模型调用未验收"))


def read_build_record():
    path = ENV_FILE.parent / "build.json"
    if not path.exists():
        return {"images": {}, "services": {}}
    record = json.loads(path.read_text())
    require(isinstance(record, dict) and isinstance(record.get("images"), dict)
            and isinstance(record.get("services", {}), dict), "build.json 构建记录无效。")
    # Earlier launchers recorded a single set of source fields for all listed images.
    if "services" not in record:
        source = {key: record[key] for key in ("sourceCommit", "workingTreeDirty", "fromHostArtifacts") if key in record}
        record["services"] = {name: source for name in record["images"]}
    return record


def build_community_image(values, tag, revision):
    builder = REPOSITORY / "management/litellm-runtime/build-community-v109-image.py"
    with tempfile.TemporaryDirectory() as directory:
        iid_file = Path(directory) / "image-id"
        arguments = [sys.executable, builder, tag, "--iidfile", iid_file]
        if revision:
            arguments.extend(["--source-commit", revision, "--audit-output", ENV_FILE.parent / "litellm-image-audit.json"])
        run(arguments, env=environment(values), timeout=1800)
        return iid_file.read_text().strip()


def build_images(values, args):
    artifacts = "--artifacts" in args
    release = "--release" in args
    services = [name for name in args if name not in {"--release", "--artifacts"}] or ["backend", "frontend", "litellm"]
    require(all(name in {"backend", "frontend", "litellm"} for name in services), "只能构建应用镜像。")
    commit = run(["git", "-C", REPOSITORY, "rev-parse", "HEAD"], capture=True).stdout.strip()
    dirty = bool(run(["git", "-C", REPOSITORY, "status", "--porcelain"], capture=True).stdout.strip())
    require(not release or not (dirty or artifacts), "发布构建需要干净的已提交源码。")
    if artifacts:
        for name, path in {"backend": "management/backend/ruoyi-admin/target/ruoyi-admin.jar",
                           "frontend": "management/frontend/dist/index.html"}.items():
            if name in services:
                require((REPOSITORY / path).is_file(), "先构建当前源码的本机产物：" + name)
    images = resolved(values)["services"]
    record = read_build_record()
    remaining = list(services)
    community_id = None
    if values.get("DASWORK_NATIVE_VARIANT") == "community-v109" and "litellm" in services:
        community_id = build_community_image(values, images["litellm"]["image"], commit if release else None)
        remaining.remove("litellm")
    if remaining:
        compose(values, ["build", *remaining], build=True, artifacts=artifacts, timeout=1800)
    for name in services:
        image_id = run(["docker", "image", "inspect", "--format", "{{.Id}}", images[name]["image"]], capture=True).stdout.strip()
        require(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id), "未取得构建镜像 ID：" + name)
        if name == "litellm" and community_id is not None:
            require(image_id == community_id, "网关标签与 Docker 刚构建的镜像 ID 不一致。")
        record["images"][name] = image_id
        record["services"][name] = {"sourceCommit": commit, "workingTreeDirty": dirty,
                                    "fromHostArtifacts": artifacts and name != "litellm"}
    with tempfile.NamedTemporaryFile(mode="w", dir=ENV_FILE.parent, delete=False) as output:
        json.dump({"images": record["images"], "services": record["services"]}, output, indent=2)
        output.write("\n")
    os.replace(output.name, ENV_FILE.parent / "build.json")


def verify_deployment_image(values, runtime, release=False):
    if values.get("DASWORK_NATIVE_EXPECTED_IMAGE_ID"):
        return  # native_image compared the supplied acceptance ID with the selected image.
    require(not release, "发布启动需要 DASWORK_NATIVE_EXPECTED_IMAGE_ID，请填写验收记录中的完整镜像 ID。")
    if runtime.community:
        built = read_build_record()["images"].get("litellm")
        require(built == runtime.image_id, "开发镜像与本地构建记录不一致，请运行 build litellm 或填写验收镜像 ID。")


def main():
    args = sys.argv[1:]
    require(args, "用法：./daswork init|build|up|down|status|logs|migrate|smoke|compose|recover-admin")
    operation, *rest = args
    if operation == "init":
        require(not rest, "init 不接受额外参数。")
        initialize(); return
    values = load_config()
    if operation == "build":
        with (ENV_FILE.parent / ".build.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            build_images(values, rest)
    elif operation == "up":
        require(rest in ([], ["--release"]), "up 仅支持 --release。")
        probe = preflight(values)
        runtime = native_image(values)
        verify_deployment_image(values, runtime, release=bool(rest))
        # Use the inspected ID for container creation even if the configured tag moves during startup.
        values = {**values, "DASWORK_NATIVE_IMAGE": runtime.image_id,
                  "DASWORK_LEGACY_OFF_PEAK_DATES": str(runtime.legacy_date_pricing).lower()}
        compose(values, ["up", "-d", "--remove-orphans", "--wait", "--wait-timeout", "90", "--no-build", "--pull", "never", "postgres", "redis", "delivery-redis", "litellm-postgres"], timeout=120)
        if initialize_native_database(values, runtime) and runtime.tag_budget_patch:
            tag_budget_maintenance(values, "upgrade", "{}")
        compose(values, ["up", "-d", "--wait", "--wait-timeout", "180", "--no-build", "--pull", "never"], timeout=210)
        smoke(values, probe, runtime)
    elif operation == "down":
        require(not rest, "down 保留数据，不接受删卷参数。")
        compose(values, ["down", "--remove-orphans"])
    elif operation == "status":
        require(not rest, "status 不接受额外参数。")
        compose(values, ["ps", "--all"])
        print("企业许可：" + ("已配置，尚需业务核验" if values.get("LITELLM_LICENSE") else "未配置"))
    elif operation == "logs":
        require(all(x in resolved(values)["services"] for x in rest), "未知服务。")
        compose(values, ["logs", "--tail", "100", *rest])
    elif operation == "migrate":
        if not rest:
            compose(values, ["exec", "-T", "postgres", "bash", "/opt/enterprise-database/migrate.sh"])
        else:
            require(len(rest) in (2, 3) and rest[0] == "--native-tag-budget"
                    and (len(rest) == 2 or rest[1] == "--rollback"),
                    "用法：migrate --native-tag-budget [--rollback] VERIFIED_DRAIN_JSON")
            require(native_image(values).tag_budget_patch, "请为 Tag 预算维护选择带对应补丁的策略镜像。")
            tag_budget_maintenance(values, "rollback" if len(rest) == 3 else "upgrade", Path(rest[-1]).read_text())
    elif operation == "smoke":
        require(not rest, "smoke 不接受额外参数。")
        runtime = native_image(values)
        verify_deployment_image(values, runtime)
        smoke(values, inference_probe(values), runtime)
    elif operation == "compose":
        if rest == ["stop", "litellm"]:
            compose(values, rest)
            return
        require(rest and rest[0] in {"config", "exec", "ps", "logs", "port"}, "仅开放只读管理及显式容器内维护命令。")
        if rest[0] == "config":
            require(rest[1:] == ["--quiet"], "配置检查只允许 config --quiet，避免打印凭据。")
        compose(values, rest)
    elif operation == "recover-admin":
        require(len(rest) == 2 and rest[0] == "--account", "用法：recover-admin --account LOGIN")
        require(os.geteuid() == 0 and sys.stdin.isatty() and sys.stdout.isatty(), "管理员恢复需要 sudo 与交互终端。")
        from recovery import recover
        recover(values, rest)
    else:
        raise RuntimeError("未知操作。")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as error:
        # Never echo subprocess args/environment, which may contain operator secrets.
        if isinstance(error, RuntimeError):
            message = str(error)
        elif isinstance(error, subprocess.SubprocessError):
            operation = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in {
                "init", "build", "up", "down", "status", "logs", "migrate", "smoke", "compose", "recover-admin"} else "入口校验"
            code = "退出码 " + str(error.returncode) if isinstance(error, subprocess.CalledProcessError) else "超时"
            message = "部署操作 " + operation + " 的子命令失败（" + code + "）；请检查相关服务日志。"
        else:
            message = "部署操作失败：" + type(error).__name__
        print(message, file=sys.stderr)
        sys.exit(1)

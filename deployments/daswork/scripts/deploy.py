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
DEFAULT_PROJECT = "daswork"
RESTORE_CONFIG = ("请从备份恢复原部署配置（默认 .local/deployment.env）和配套 TLS 证书，"
                  "或用 DASWORK_ENV_FILE 指向原配置。")
COMMUNITY_IMAGE = "daswork/litellm-community:1.114.2"
APPLICATION_SERVICES = ("backend", "frontend", "litellm")
# Docker Desktop may answer version from cache and only wake the VM on a later query.
DOCKER_PROBE_TIMEOUT = 60


@dataclass(frozen=True)
class NativeImage:
    image_id: str
    edition: str


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(arguments, *, capture=False, input_text=None, env=None, timeout=180):
    return subprocess.run([str(x) for x in arguments], check=True, text=True,
                          input=input_text, env=env, timeout=timeout,
                          stdout=subprocess.PIPE if capture else None,
                          stderr=subprocess.PIPE if capture else None)


def command_failure(error):
    if isinstance(error, subprocess.TimeoutExpired):
        return f"等待 {error.timeout} 秒后超时"
    return "退出码 " + str(error.returncode) if isinstance(error, subprocess.CalledProcessError) else "子命令异常"


def docker_probe(command, checkpoint):
    try:
        return run(command, capture=True, timeout=DOCKER_PROBE_TIMEOUT).stdout.strip()
    except subprocess.TimeoutExpired as error:
        raise RuntimeError(f"{checkpoint}（{command_failure(error)}）。请确认 Docker 引擎已就绪，"
                           "可运行 docker ps 检查响应后重试。") from None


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
    # The native thread, browser bridge and gateway must all use the same public TLS origin.
    public_base = values.get("ENTERPRISE_MCP_PUBLIC_BASE", "").rstrip("/")
    if public_base:
        require(re.fullmatch(r"https://[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::[0-9]+)?(?:/[A-Za-z0-9_-]+)*", public_base),
                "ENTERPRISE_MCP_PUBLIC_BASE 应为企业桌面 API 的单一 HTTPS 地址。")
        inference = values.get("ENTERPRISE_NATIVE_INFERENCE_BASE_URL", "")
        require(inference.endswith("/v1"), "托管连接器需要已配置的推理入口。")
        values["ENTERPRISE_MCP_GATEWAY_ORIGIN"] = inference.removesuffix("/v1")
    values["DASWORK_SOURCE_ROOT"] = str(REPOSITORY)
    runtime_root = Path(values.get("DASWORK_RUNTIME_FEED_ROOT") or ENV_FILE.parent / "runtime-feed")
    require(runtime_root.is_absolute(), "DASWORK_RUNTIME_FEED_ROOT 必须是宿主机绝对路径。")
    values["DASWORK_RUNTIME_FEED_ROOT"] = str(runtime_root)
    project = values.get("DASWORK_PROJECT", DEFAULT_PROJECT)
    require(re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", project), "无效的 Compose 项目名。")
    require(project not in {"dascowork-management", "dascowork-enterprise", "daswork-management", "daswork-enterprise"},
            "新部署不能接管旧业务项目。")
    require(values.get("DASWORK_RESTART_POLICY", "no") in {"no", "unless-stopped"}, "重启策略只允许 no 或 unless-stopped。")
    return values


def environment(values):
    # Host dotenv/Compose settings must not silently change the selected deployment.
    inherited = {
        key: value for key, value in os.environ.items()
        if key not in {"LITELLM_LICENSE", "SKILL_SCANNER_API_KEY"} and not key.startswith(("COMPOSE_", "ENTERPRISE_", "NATIVE_", "DASWORK_"))
    }
    return {**inherited, **values}


def native_variant(values):
    variant = values.get("DASWORK_NATIVE_VARIANT", "community-v114")
    require(variant != "community-v109",
            "升级前请备份并在副本验证迁移，再将 DASWORK_NATIVE_VARIANT 改为 community-v114，"
            f"将 DASWORK_NATIVE_IMAGE 改为 {COMMUNITY_IMAGE} 并重新构建。")
    require(variant in {"licensed-v109", "community-v114"}, "网关类型仅支持 community-v114 或 licensed-v109。")
    return variant


def compose(values, arguments, *, capture=False, input_text=None, build=False, artifacts=False, timeout=180):
    command = ["docker", "compose", "--project-directory", str(DEPLOYMENT), "--env-file", str(ENV_FILE),
               "--project-name", values.get("DASWORK_PROJECT", DEFAULT_PROJECT), "-f", str(DEPLOYMENT / "compose.yaml")]
    if build:
        command += ["-f", str(DEPLOYMENT / "compose.dev.yaml")]
    if artifacts:
        command += ["-f", str(DEPLOYMENT / "compose.artifacts.yaml")]
    if native_variant(values) == "licensed-v109":
        require(values.get("DASWORK_NATIVE_IMAGE") and values["DASWORK_NATIVE_IMAGE"] != COMMUNITY_IMAGE,
                "授权版需要单独的 DASWORK_NATIVE_IMAGE 标签。")
        command += ["-f", str(DEPLOYMENT / "compose.licensed.yaml")]
        if build:
            command += ["-f", str(DEPLOYMENT / "compose.licensed-build.yaml")]
    else:
        require(not values.get("LITELLM_LICENSE"), "社区版不接受 LITELLM_LICENSE。")
    return run(command + arguments, capture=capture, input_text=input_text, env=environment(values), timeout=timeout)


def private_write(path, content):
    with path.open("x") as stream:
        os.chmod(path, 0o600)
        stream.write(content)


def check_initial_volumes():
    # Restored volumes may have lost their Compose labels. Exclude other named projects.
    try:
        volumes = docker_probe(["docker", "volume", "ls", "--filter", f"name=^{DEFAULT_PROJECT}_",
                                "--format", '{{.Name}}\t{{.Label "com.docker.compose.project"}}'],
                               "无法检查 Docker 数据卷，已停止初始化")
    except (OSError, subprocess.SubprocessError) as error:
        raise RuntimeError("无法检查 Docker 数据卷，已停止初始化。请确认 Docker 正在运行且当前用户有访问权限。") from error
    for line in volumes.splitlines():
        name, _, owner = line.partition("\t")
        if not owner or owner == DEFAULT_PROJECT:
            raise RuntimeError(f"部署配置缺失，但检测到已有数据卷 {name}。{RESTORE_CONFIG}请勿为旧数据重新生成密钥。")


def check_empty_tls(tls):
    pending = [tls]
    while pending:
        path = pending.pop()
        require(not path.is_symlink() and path.is_dir(),
                f"部署配置缺失，但 TLS 路径包含文件或符号链接。{RESTORE_CONFIG}未覆盖任何文件。")
        pending.extend(path.iterdir())


def initialize():
    if ENV_FILE.exists() or ENV_FILE.is_symlink():
        load_config()
        print("已有配置保持不变。")
        return
    tls = ENV_FILE.parent / "tls"
    if tls.exists() or tls.is_symlink():
        check_empty_tls(tls)
    print("正在检查 Docker 数据卷，确认能否初始化。", flush=True)
    check_initial_volumes()
    ENV_FILE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    # Generate files in a staging directory; failed initialization never leaves a half-written env.
    with tempfile.TemporaryDirectory(prefix="init-", dir=ENV_FILE.parent) as temporary:
        root = Path(temporary)
        staged_tls = root / "tls"
        staged_tls.mkdir(mode=0o700)
        backend, native, inference = staged_tls / "backend", staged_tls / "native", staged_tls / "inference"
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
        values = {
            "DASWORK_PROJECT": DEFAULT_PROJECT, "DASWORK_BIND_ADDRESS": "127.0.0.1", "DASWORK_RESTART_POLICY": "no",
            "DASWORK_BACKEND_IMAGE": "daswork/backend:local", "DASWORK_FRONTEND_IMAGE": "daswork/frontend:local",
            "DASWORK_NATIVE_VARIANT": "community-v114", "DASWORK_NATIVE_IMAGE": COMMUNITY_IMAGE,
            "DASWORK_NATIVE_EXPECTED_IMAGE_ID": "",
            "ENTERPRISE_POSTGRES_DB": "daswork_enterprise", "ENTERPRISE_POSTGRES_USER": "daswork_enterprise",
            "ENTERPRISE_POSTGRES_PASSWORD": secrets.token_hex(24), "ENTERPRISE_REDIS_PASSWORD": secrets.token_hex(24),
            "ENTERPRISE_DELIVERY_REDIS_PASSWORD": secrets.token_hex(24), "ENTERPRISE_DELIVERY_KEY": base64.b64encode(secrets.token_bytes(32)).decode(),
            "ENTERPRISE_JWT_SECRET": secrets.token_hex(32), "ENTERPRISE_COMMAND_KEY_ID": "command-v1",
            "ENTERPRISE_COMMAND_KEYS": "command-v1:" + base64.b64encode(secrets.token_bytes(32)).decode(),
            "ENTERPRISE_AI_SETTLEMENT_CURRENCY": "CNY",
            "ENTERPRISE_WEB_PORT": "8002", "NATIVE_PORT": "4000", "NATIVE_POSTGRES_DB": "litellm",
            "NATIVE_POSTGRES_USER": "litellm", "NATIVE_POSTGRES_PASSWORD": secrets.token_hex(24),
            "SKILL_SCANNER_API_KEY": secrets.token_hex(32),
            "NATIVE_SALT_KEY": secrets.token_hex(32), "LITELLM_LICENSE": "",
            "ENTERPRISE_NATIVE_DEPLOYMENT_ROOT": str(tls / "backend"), "NATIVE_TLS_ROOT": str(tls / "native"),
            "NATIVE_INGRESS_TLS_ROOT": str(tls / "inference"),
            "NATIVE_INGRESS_SMOKE_CA_FILE": str(tls / "ca.crt"),
            "ENTERPRISE_NATIVE_ADMIN_ORIGIN": "https://litellm:4000",
            "ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256": pin("native"),
            "ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD": password,
            "ENTERPRISE_NATIVE_ADMIN_MASTER_KEY": "sk-" + secrets.token_hex(32),
            "ENTERPRISE_NATIVE_INFERENCE_BASE_URL": "https://127.0.0.1:4000/v1",
            "ENTERPRISE_MCP_PUBLIC_BASE": "",
            "ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED": "true",
            "ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD": password,
            "ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD": password,
            "ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID": "daswork-hook",
            "ENTERPRISE_NATIVE_SERVICE_IDENTITIES": "daswork-hook:daswork-gateway:" + pin("worker"),
            "ENTERPRISE_DESKTOP_SESSION_DURATION_SECONDS": "86400"}
        for name in ["ca.crt", "ca.key"]:
            shutil.copy2(root / name, staged_tls / name)
        for path in staged_tls.rglob("*"):
            os.chmod(path, 0o700 if path.is_dir() else 0o600)
        # Key generation takes seconds. Recheck before publishing, and only remove empty
        # directories. rename refuses to replace a non-empty tree even during a race.
        check_initial_volumes()
        require(not ENV_FILE.exists() and not ENV_FILE.is_symlink(), "初始化期间出现了部署配置，未覆盖任何文件。请核对后重试。")
        if tls.exists() or tls.is_symlink():
            check_empty_tls(tls)
            for _, directories, _, fd in os.fwalk(tls, topdown=False):
                for directory in directories:
                    os.rmdir(directory, dir_fd=fd)
        staged_tls.rename(tls)
        private_write(ENV_FILE, "".join(key + "=" + value + "\n" for key, value in values.items()))
    print("已生成独立部署配置及本地 TLS。未修改已有数据卷。")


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
        version = re.match(r"v?(\d+)\.(\d+)", docker_probe(command, "无法检查 " + name + " 版本"))
        require(version and tuple(map(int, version.groups())) >= minimum, "部署至少需要 " + name)


def preflight(values, *, mode=None):
    legacy_gateway = values.get("ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED") or "true"
    require(legacy_gateway in {"true", "false"}, "历史网关开关只允许 true 或 false。")
    required = ["ENTERPRISE_POSTGRES_PASSWORD", "ENTERPRISE_REDIS_PASSWORD", "ENTERPRISE_DELIVERY_REDIS_PASSWORD",
                "ENTERPRISE_DELIVERY_KEY", "ENTERPRISE_JWT_SECRET", "ENTERPRISE_COMMAND_KEY_ID", "ENTERPRISE_COMMAND_KEYS",
                "NATIVE_POSTGRES_PASSWORD", "NATIVE_SALT_KEY", "ENTERPRISE_NATIVE_ADMIN_ORIGIN",
                "ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256", "ENTERPRISE_NATIVE_ADMIN_MASTER_KEY",
                "ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD", "ENTERPRISE_NATIVE_INFERENCE_BASE_URL",
                "ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID", "ENTERPRISE_NATIVE_SERVICE_IDENTITIES"]
    backend_tls = ["admin-trust.p12"]
    if legacy_gateway == "true":
        required.extend(("ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD", "ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD"))
        backend_tls.extend(("control-server.p12", "control-trust.p12"))
    require(all(values.get(key) for key in required), "部署配置不完整；请核对 init 生成的配置。")
    for key, files in {"ENTERPRISE_NATIVE_DEPLOYMENT_ROOT": backend_tls,
                       "NATIVE_TLS_ROOT": ["native.key", "native.crt", "ca.crt"]}.items():
        require(values.get(key) and all((Path(values[key]) / name).is_file() for name in files), "部署 TLS 文件缺失：" + key)
    ingress = Path(values.get("NATIVE_INGRESS_TLS_ROOT", ""))
    require(ingress.is_absolute() and all((ingress / name).is_file() for name in ("inference.key", "inference.crt", "ca.crt")),
            "请先按部署说明为 NATIVE_INGRESS_TLS_ROOT 配置推理证书、私钥及内部 LiteLLM CA，再运行 up。")
    probe = inference_probe(values)
    print("正在检查 Docker 和本地镜像，Docker Desktop 从休眠恢复可能需要几十秒。", flush=True)
    require_supported_docker()
    config = resolved(values)
    project = values.get("DASWORK_PROJECT", DEFAULT_PROJECT)
    if "skill-scanner" in config["services"]:
        require(values.get("SKILL_SCANNER_API_KEY"), "启用 skills 时请在私有部署配置中设置 SKILL_SCANNER_API_KEY。")
    require(all(v["name"].startswith(project + "_") for v in config["volumes"].values()), "数据卷必须属于当前项目。")
    for service in config["services"].values():
        for key in service.get("environment", {}):
            require(not key.startswith(("TEST_", "DASWORK_NATIVE_CONTRACT_MOCK", "DASWORK_NATIVE_SESSION_CHAIN_TEST")),
                    "正常部署不能启用测试开关。")
    ensure_images(values, config["services"], mode=mode)
    return probe


def local_image_id(image, service):
    try:
        return docker_probe(["docker", "image", "inspect", "--format", "{{.Id}}", image],
                            f"无法检查 {service} 的本地镜像")
    except subprocess.CalledProcessError:
        return None


def ensure_images(values, services, *, mode):
    image_ids = {}
    builds, stores = [], []
    for name, service in services.items():
        pinned = name == "litellm" and values.get("DASWORK_NATIVE_EXPECTED_IMAGE_ID")
        if mode == "--dev" and name in APPLICATION_SERVICES and not pinned:
            # BuildKit checks the inputs even when the image tag already exists.
            builds.append(name)
            continue
        image = service["image"]
        if image not in image_ids:
            image_ids[image] = local_image_id(image, name)
        current = image_ids[image]
        if pinned:
            require(current, "已验收的网关镜像缺失；请先导入。")
            continue
        if mode not in ("--dev", "--prepare"):
            require(current, "镜像缺失：" + name + "。请先准备所需镜像。")
        elif not current:
            if name in APPLICATION_SERVICES:
                builds.append(name)
            else:
                stores.append(name)
        elif (name == "litellm" and native_variant(values) == "community-v114"
              and read_build_record()["images"].get("litellm") != current):
            builds.append(name)
    if stores:
        compose(values, ["pull", "--policy", "missing", *stores], timeout=1800)
    if builds:
        try:
            build_images(values, builds, images=services, development=mode == "--dev")
        except subprocess.SubprocessError as error:
            raise RuntimeError(f"应用镜像构建失败（{command_failure(error)}），已停止启动。"
                               "请检查上方构建日志。正在运行的容器可能仍是旧版本。") from error


def native_image(values):
    variant = native_variant(values)
    image = values.get("DASWORK_NATIVE_IMAGE") or COMMUNITY_IMAGE
    data = json.loads(docker_probe(["docker", "image", "inspect", "--format", "{{json .}}", image],
                                   "无法检查 LiteLLM 网关镜像"))
    image_id = data.get("Id", "")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id), "无法核对原生镜像摘要。")
    expected = values.get("DASWORK_NATIVE_EXPECTED_IMAGE_ID")
    if expected:
        require(image_id == expected, "网关镜像 ID 与验收记录不一致，请核对所选镜像。")
    config = data.get("Config") or {}
    labels = config.get("Labels") or {}
    edition = labels.get("org.daswork.litellm-runtime")
    require(edition == variant, "网关镜像与部署类型不一致。")
    if edition == "licensed-v109":
        require(values.get("LITELLM_LICENSE"), "授权版部署缺少 LITELLM_LICENSE。")
        require(labels.get("org.daswork.litellm-source") == "upstream",
                "授权版镜像需要使用官方 LiteLLM 基础镜像，请运行 ./daswork build litellm。")
    else:
        require(all(re.fullmatch(r"[0-9a-f]{40}", labels.get(name, "")) for name in
                    ("org.daswork.source-commit", "org.daswork.source-tree", "org.daswork.extension-reference"))
                and re.fullmatch(r"[0-9a-f]{64}", labels.get("org.daswork.source-input-sha256", "")),
                "社区版镜像缺少有效的源码和自研包标识。")
        require(not values.get("LITELLM_LICENSE") and not any(
            item.partition("=")[0] == "LITELLM_LICENSE" for item in (config.get("Env") or ())),
            "社区版不接受 LITELLM_LICENSE。")
    return NativeImage(image_id, edition)


def check_native_database(values):
    def scalar(query):
        return compose(values, ["exec", "-T", "litellm-postgres", "sh", "-c",
            'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],
            input_text=query + ";\n", capture=True).stdout.strip()

    tables = scalar("select count(*) from information_schema.tables where table_schema='public'")
    require(tables.isdigit(), "无法核对原生 schema。")
    if tables != "0":
        history = scalar("select count(*) from information_schema.tables where table_schema='public' "
                         "and table_name='_prisma_migrations'")
        require(history == "1", "非空原生库缺少 Prisma 迁移历史，请为新版选择独立的数据卷。")
        ready = scalar("select count(*) filter (where finished_at is not null) > 0 and "
                       "count(*) filter (where finished_at is null and rolled_back_at is null) = 0 "
                       "from public._prisma_migrations")
        require(ready == "t", "原生库迁移记录为空或含未解决的失败，请先核对数据库。")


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
        if service == "litellm":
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
    upstream_absent = all(importlib.util.find_spec(name) is None for name in ("enterprise", "litellm_enterprise", "litellm.enterprise"))
    extension = importlib.util.find_spec("daswork_enterprise")
    expected = importlib.metadata.distribution("daswork-enterprise").locate_file("daswork_enterprise/__init__.py")
    print(ready and license_status.get("license_type") == "community" and license_status.get("has_license") is False
          and "LITELLM_LICENSE" not in os.environ and upstream_absent
          and extension is not None and Path(extension.origin).resolve() == expected.resolve())
'''
    result = compose(values, ["exec", "-T", "litellm", "python", "-c", license_probe, runtime.edition], capture=True)
    if runtime.edition == "community-v114":
        require(result.stdout.strip() == "True", "网关的社区许可、自研包来源或就绪检查失败。")
        print("服务、管理入口、推理入口、社区许可和自研包来源检查通过。")
        print("社区版镜像 " + runtime.image_id)
    else:
        require(result.stdout.strip() == "True", "网关未报告有效企业许可。")
        print("服务、管理入口、推理入口和 LiteLLM 原生企业许可检查通过。")
        print("授权版镜像 " + runtime.image_id)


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


def build_community_image(values, tag, revision, *, reuse_id=None):
    builder = DEPLOYMENT / "images/litellm-community/build-community-v114-image.py"
    with tempfile.TemporaryDirectory() as directory:
        iid_file = Path(directory) / "image-id"
        arguments = [sys.executable, builder, tag, "--iidfile", iid_file]
        if revision:
            arguments.extend(["--source-commit", revision, "--audit-output", ENV_FILE.parent / "litellm-image-audit.json"])
        elif reuse_id:
            arguments.extend(["--reuse-image-id", reuse_id])
        run(arguments, env=environment(values), timeout=1800)
        return iid_file.read_text().strip()


def build_images(values, args, *, images=None, development=False):
    with (ENV_FILE.parent / ".build.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        _build_images(values, args, images, development)


def _build_images(values, args, images, development):
    artifacts = "--artifacts" in args
    release = "--release" in args
    services = [name for name in args if name not in {"--release", "--artifacts"}] or APPLICATION_SERVICES
    require(all(name in APPLICATION_SERVICES for name in services), "只能构建应用镜像。")
    commit = run(["git", "-C", REPOSITORY, "rev-parse", "HEAD"], capture=True).stdout.strip()
    dirty = bool(run(["git", "-C", REPOSITORY, "status", "--porcelain"], capture=True).stdout.strip())
    require(not release or not (dirty or artifacts), "发布构建需要干净的已提交源码。")
    if artifacts:
        for name, path in {"backend": "management/backend/ruoyi-admin/target/ruoyi-admin.jar",
                           "frontend": "management/frontend/dist/index.html"}.items():
            if name in services:
                require((REPOSITORY / path).is_file(), "先构建当前源码的本机产物：" + name)
    if images is None:
        images = resolved(values)["services"]
    record = read_build_record()
    remaining = list(services)
    community_id = None
    if native_variant(values) == "community-v114" and "litellm" in services:
        community_id = build_community_image(values, images["litellm"]["image"], commit if release else None,
                                             reuse_id=record["images"].get("litellm") if development else None)
        remaining.remove("litellm")
    if remaining:
        # A timestamped attestation would change the local image ID on each cache hit.
        options = ["--provenance=false"] if development else []
        compose(values, ["build", *options, *remaining], build=True, artifacts=artifacts, timeout=1800)
    for name in services:
        image_id = run(["docker", "image", "inspect", "--format", "{{.Id}}", images[name]["image"]], capture=True).stdout.strip()
        require(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id), "未取得构建镜像 ID：" + name)
        if name == "litellm" and community_id is not None:
            require(image_id == community_id, "网关标签与 Docker 刚构建的镜像 ID 不一致。")
        if development and record["images"].get(name) == image_id:
            continue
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
    if runtime.edition == "community-v114":
        built = read_build_record()["images"].get("litellm")
        require(built == runtime.image_id, "开发镜像与本地构建记录不一致，请运行 build litellm 或填写验收镜像 ID。")


def prepare_runtime_feed_root(values):
    path = Path(values["DASWORK_RUNTIME_FEED_ROOT"])
    try:
        path.mkdir(parents=True)
    except FileExistsError:
        require(path.is_dir(), "Runtime 分发路径必须是目录。")
    else:
        path.chmod(0o755)


def publish_runtime(values, args):
    require(len(args) == 2 and args[0] == "--source-run-id" and re.fullmatch(r"[1-9][0-9]*", args[1]),
            "用法：./daswork publish-runtime --source-run-id <id>")
    for key in ("ORIGIN", "KEY_ID", "SIGNING_KEY_PATH"):
        require(values.get("DASWORK_RUNTIME_FEED_" + key), "发布 Runtime 需要配置 DASWORK_RUNTIME_FEED_" + key + "。")
    require(Path(values["DASWORK_RUNTIME_FEED_SIGNING_KEY_PATH"]).is_absolute(),
            "DASWORK_RUNTIME_FEED_SIGNING_KEY_PATH 必须是绝对路径。")
    node = shutil.which("node")
    require(node, "发布 Runtime 需要 Node.js 22.5 或更高版本。")
    script = REPOSITORY / "primary-runtime/feed/scripts/publish-runtime.mjs"
    require(script.is_file(), "发布 Runtime 需要随部署目录交付 primary-runtime/feed/。")
    prepare_runtime_feed_root(values)
    settings = {key: value for key, value in values.items() if key.startswith("DASWORK_RUNTIME_FEED_")}
    run([node, script, *args], env=environment(settings), timeout=None)


def main():
    args = sys.argv[1:]
    require(args, "用法：./daswork init|build|up|down|status|logs|migrate|smoke|compose|recover-admin|publish-runtime")
    operation, *rest = args
    if operation == "init":
        require(not rest, "init 不接受额外参数。")
        initialize(); return
    if operation == "up":
        require(rest in ([], ["--release"], ["--prepare"], ["--dev"]), "up 仅支持 --release、--prepare 或 --dev。")
        mode = rest[0] if rest else None
        if mode in ("--prepare", "--dev") and not ENV_FILE.exists():
            initialize()
    values = load_config()
    if operation == "build":
        build_images(values, rest)
    elif operation == "publish-runtime":
        publish_runtime(values, rest)
    elif operation == "up":
        probe = preflight(values, mode=mode)
        runtime = native_image(values)
        verify_deployment_image(values, runtime, release=mode == "--release")
        # Use the inspected ID for container creation even if the configured tag moves during startup.
        values = {**values, "DASWORK_NATIVE_IMAGE": runtime.image_id}
        prepare_runtime_feed_root(values)
        compose(values, ["up", "-d", "--remove-orphans", "--wait", "--wait-timeout", "90", "--no-build", "--pull", "never", "postgres", "redis", "delivery-redis", "litellm-postgres"], timeout=120)
        check_native_database(values)
        compose(values, ["up", "-d", "--wait", "--wait-timeout", "360", "--no-build", "--pull", "never"], timeout=390)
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
        require(not rest, "migrate 不接受额外参数。")
        compose(values, ["exec", "-T", "postgres", "bash", "/opt/enterprise-database/migrate.sh"])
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
                "init", "build", "up", "down", "status", "logs", "migrate", "smoke", "compose", "recover-admin",
                "publish-runtime"} else "入口校验"
            message = "部署操作 " + operation + " 的子命令失败（" + command_failure(error) + "）；请检查相关服务日志。"
        else:
            message = "部署操作失败：" + type(error).__name__
        print(message, file=sys.stderr)
        sys.exit(1)

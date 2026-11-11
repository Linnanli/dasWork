# DasWork 单机部署

这是当前系统唯一的产品部署入口。默认运行管理后端、管理前端、**单个 LiteLLM** 和四个必要存储服务。Desktop 独立安装，聊天仍由 Codex app server 执行。

| 服务 | 职责 | 持久化／宿主端口 |
| --- | --- | --- |
| frontend | 管理页面、`/api` 与推理入口 | `127.0.0.1:8002`、`127.0.0.1:4000` |
| backend | 企业账号、组织授权、管理 API、Hook 会话校验 | 无宿主端口；数据库保存业务状态 |
| postgres | 管理数据库及版本迁移历史 | 当前项目独立卷 |
| redis | 管理会话、缓存及 LiteLLM 原生预算协调 | 当前项目独立卷；管理库 0、原生协调库 2 |
| delivery-redis | 一次性交付临时副本 | 内存，重建即清空，无持久卷 |
| litellm | LiteLLM 管理与推理、原生凭据、Key 和预算 | 容器网络内的 `litellm:4000`，严格 TLS，单 worker |
| litellm-postgres | LiteLLM 原生数据库 | 当前项目独立卷 |

HiMarket、WSO2 和专用 k3d 实验环境已退出。旧 management/enterprise 配置、数据库、备份和密钥保留，新入口不会接管它们，也不读取 `management/.env*`。其他项目和通用镜像不属于本入口的清理范围。

LiteLLM 服务名现为 `litellm`、`litellm-postgres`，默认容器名为 `daswork-litellm-1`、`daswork-litellm-postgres-1`。已有部署先按[推理入口说明](#单机服务器)准备证书，再执行版本要求的管理数据库迁移并运行 `up`。启动会移除当前项目的旧服务容器并复用原 `native-postgres-data` 卷。

重命名前生成的私有配置和证书仍可通过内部 DNS 别名 `native-management` 连接，新初始化统一使用 `litellm`。待所有旧环境更新管理连接地址和证书 SAN 后可移除该兼容别名；业务配置中的 `native-*` 字段属于既有接口，不随容器改名。

## 启动

需要 Docker Engine 28.0 以上、Docker Compose 2.36 以上、Python 3.9 以上、OpenSSL 3 和 Java 21 的 `keytool`。初始化不需要第三方 Python 包。源码构建需要下载镜像及 Maven/pnpm 依赖。

在仓库根目录执行：

```bash
./deployments/daswork/daswork init
bash management/litellm-runtime/build-image.sh
./deployments/daswork/daswork build
./deployments/daswork/daswork up
```

进入 `http://127.0.0.1:8002/admin/setup` 创建首位管理员。新库没有演示账号；初始化只成功一次。

`init` 生成独立随机密码、密钥和一年有效期的本地 CA/证书，已有配置保持不变。配置在 `.local/deployment.env`（0600），证书在 `.local/tls`，均被 Git 忽略。CA 私钥和历史 mTLS 客户端凭据保存在宿主机。后端挂载 PKCS12，LiteLLM 仅读取自身 HTTPS 证书、私钥和部署 CA。不要提交 `.local` 或公开完整 `docker inspect`／Compose 配置输出。

`up` 只启动已存在的镜像，不构建或拉取镜像。启动顺序为存储、空原生库 schema 初始化、LiteLLM、后端、前端，全部经过健康检查。管理 SQL 只在全新卷首次启动时自动运行。配置默认 `DASWORK_RESTART_POLICY=no`，需要宿主重启后自动恢复时，明确改为 `unless-stopped` 后运行 `up`。

首次构建或更新 Runtime 后，先构建 LiteLLM 基础镜像。产品派生镜像在构建时通过安装清单确认日期计价与费率重载补丁。升级时一起更新派生镜像和后端，因为旧版后端启动仍会调用已移除的日期探测接口。Compose 等待 LiteLLM 健康后启动 Java，Java 通过现有内部 TLS 通道调用原生管理 API。

正常部署没有许可模拟、测试上游或测试时钟。`LITELLM_LICENSE` 默认空，服务可启动，但原生企业模型能力仍需真实许可。配置 `ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS` 为实际允许的 Provider 主机后再接入模型。实际许可、Provider 凭据、人民币价格与计费需要分别验收。

原生预算协调通过 `native.yaml` 的 `general_settings.coordination_redis` 连接现有 `redis`，密码引用由 Compose 注入，未新增 Redis 服务。2026-11-07 本轮补齐该接线并通过固定镜像隔离检查；常驻容器未重启／重建，新环境引用尚未应用。实际配置状态、最小验证及后续维护边界见[单实例收口](../../docs/specs/litellm-single-instance-closeout-20261107.md)。

## 网络与升级

| Compose 网络 | 类型 | 服务 |
| --- | --- | --- |
| `default` | bridge | frontend、backend、litellm |
| `enterprise-data` | internal bridge | backend、postgres、redis、delivery-redis |
| `litellm-data` | internal bridge | litellm、litellm-postgres、redis |

Compose 按项目命名网络，现有服务 DNS 名称继续使用。只有 Nginx 发布管理端口 `8002 → 80` 和推理端口 `4000 → 443`。LiteLLM 从 `default` 访问模型供应商。

LiteLLM 通过单向 HTTPS 请求 `https://backend:9444`，使用部署 CA 验证 Java 证书和 `backend` 主机名。该监听器只绑定 `default` 的 `daswork-edge` 网卡 IPv4 地址，并仅接受会话检查的 POST。默认网络中的三个容器受同一团队信任。Nginx 容器可以直连 Hook，宿主机发布的两个入口均拒绝转发它。旧 `9443` 继续使用 mTLS 保护历史网关查询和清理。

维护窗口内使用原项目名先执行 `daswork down`，再用新版 Compose 和配套前端、Java、LiteLLM 镜像执行 `daswork up`。继续使用原持久卷及私有配置，`delivery-redis` 重建会清空待领取的一次性交付数据。若启动或冒烟失败，先停止新版，再恢复旧 Compose、镜像和 TLS 配置，执行 `daswork up`。旧版冒烟通过后完成回滚。

## 构建与配置

- `compose.yaml` 是唯一产品服务定义，使用 `management,enterprise,enterprise-native`。
- `compose.dev.yaml` 只增加源码构建规则，由 `build` 显式加载。
- `compose.artifacts.yaml` 只增加本机产物打包规则，由 `build --artifacts` 显式加载。
- `management/testing/compose*.yml` 是隔离测试覆盖；普通启动不会加载。
- `management/testing/template-reference` 和 `management/backend/script/docker` 是上游模板参考，不是当前产品部署。

已有当前源码的构建产物时，可减少依赖下载和重复编译：

```bash
cd management/backend
./mvnw -B -ntp -Pdev -pl ruoyi-admin -am -DskipTests package
cd ../frontend
pnpm build:prod
cd ../..
./deployments/daswork/daswork build --artifacts
```

也可只构建受影响的镜像，如 `daswork build backend` 或 `daswork build --artifacts backend`。产物模式要求先自行构建当前源码，不会把旧 JAR 当作自动回退。`.local/build.json` 记录构建时的 Git 提交、工作区状态、打包方式及镜像 ID。

配置使用每行 `KEY=value`，不加 shell 引号，不执行 shell 文本；不要 `source` 此文件。`DASWORK_ENV_FILE=/绝对路径/deployment.env` 可选择另一个私有配置。项目名由该文件的 `DASWORK_PROJECT` 决定，存储和网络自动使用其命名空间；拒绝四个旧 management/enterprise 项目名。宿主 `COMPOSE_*`、`ENTERPRISE_*` 等变量不会覆盖所选配置。密钥、salt 或数据库密码不能在已有数据上随意重新生成。

## 运维

在 `deployments/daswork` 下执行，或使用仓库根目录的完整入口路径：

```bash
./daswork status
./daswork logs backend litellm
./daswork smoke
./daswork down
./daswork up
./daswork migrate
```

`down` 保留数据，不接受删卷参数。`migrate` 显式执行管理数据库版本迁移，沿用已有校验、事务和 advisory lock；旧 AI 数据不提供自动转换。原生库仅在全空时使用固定镜像中的 Prisma schema 初始化；已有 schema 不自动升级，不使用 `--accept-data-loss`。版本升级应先备份、核对兼容性，再单独执行对应版本的维护。

停止 LiteLLM 时，Uvicorn 给已开始的流最多 30 秒收尾，容器给进程 40 秒退出。等待超时的流会提前结束，客户端只收到退出前已发送的事件。单实例停止期间推理暂停。隔离验收结果见 [Runtime 裁剪执行计划](../../docs/adr/2026-11-08-litellm-runtime-simplification-proposal.md#2026-11-09-实施进展)。

只检查配置可运行 `./daswork compose config --quiet`；`compose exec` 留作显式容器内维护。不要使用全局 `docker system prune` 或删除旧卷解决问题。

备份至少包括三个持久卷、私有配置、TLS 和对应镜像版本。交付 Redis 不备份。管理员恢复保持既有 sudo、交互终端和 Java OS 身份校验：

```bash
sudo ./daswork recover-admin --account admin.login
```

恢复需要宿主 Java 21 和与部署一致的 `management/scripts/enterprise-admin.jar` 或当前构建 JAR。入口仅在恢复期间为三个管理存储加入项目专用临时网桥，通过随机回环端口调用原恢复 CLI。CLI 成功或失败后均恢复正常网络并清理端口及临时网桥。若 Docker 不可用导致清理失败，或恢复进程被强制终止，待 Docker 可用后先运行 `up` 恢复正常网络，再移除该项目残留的空恢复网桥。

## 单机服务器

服务定义可原样部署到一台服务器：交付仓库中的部署目录、管理数据库迁移及应用镜像，在目标机独立执行 `init`，设置实际镜像引用后运行 `up`；启动不要求服务器安装 Maven/pnpm。可通过镜像仓库的固定 digest 或 `docker save/load` 交付本机已构建的镜像，保留构建记录。

默认只监听回环地址。现有 frontend Nginx 在推理端口终止 TLS，仅转发 `POST /responses` 和 `POST /v1/responses`。Java 管理 API 走容器内部。跨机器访问时，将 `ENTERPRISE_NATIVE_INFERENCE_BASE_URL` 设为 Desktop 和部署机均可访问的 HTTPS 地址，例如 `https://inference.example.com/v1`，并配置相应监听地址、完整证书链及 Desktop 信任。Nginx 使用入口目录中的 `ca.crt` 独立验证内部 LiteLLM 证书，内部证书须覆盖 `litellm`。若升级时更新了内部证书，同步更新 Java 管理连接的证书指纹和信任配置。管理页 HTTPS 由部署侧入口反向代理负责。

`./daswork init` 为新环境生成独立推理入口证书，并为本机探测配置 CA。已有环境升级时，在原部署配置中设置 `NATIVE_INGRESS_TLS_ROOT`，指向仅含入口证书 `inference.crt`、其私钥 `inference.key` 及内部 LiteLLM CA `ca.crt` 的绝对目录。探测默认信任系统 CA。入口使用私有 CA 时，另设 `NATIVE_INGRESS_SMOKE_CA_FILE` 指向部署机用于验证入口证书的 CA PEM 文件。改用受系统信任的入口证书时，可移除此项。

## 验证

快速部署检查（约数秒，无模型付费请求）：

```bash
python3 -m unittest discover -s deployments/daswork/tests -v
DASWORK_COMPOSE_TEST=1 python3 -m unittest discover -s deployments/daswork/tests -v
./deployments/daswork/daswork smoke
```

`smoke` 检查七服务健康和网页/API，验证两条 Responses 路由对无 Key 请求返回 `401`、公网入口拒绝 Hook，以及实际 Hook 客户端无需客户端证书即可得到 Java 的未知会话拒绝。模型和许可的业务验收单独进行。

隔离验收使用独立项目、回环端口、证书和卷。等待目标服务健康后，从源容器网络命名空间向目标容器 IP 做限时 TCP 探测。对双网 Redis 使用各自网络地址。

| 来源 | 应能连接 | 应无法连接 |
| --- | --- | --- |
| Nginx | Java `8080`、LiteLLM `4000`、Java Hook `9444` | 两套 PostgreSQL、两个 Redis |
| Java | 业务 PostgreSQL、共享 Redis、交付 Redis | LiteLLM PostgreSQL |
| LiteLLM | LiteLLM PostgreSQL、共享 Redis、Java Hook `9444` | 业务 PostgreSQL、交付 Redis |

核对 LiteLLM 的默认路由经 `default`，Java 的数据网地址未监听 `9444`。分别检查 `9444` 拒绝其他路由和 `9443` 拒绝无客户端证书的连接。

需要验证部署装配影响的登录/Key/Hook/模型响应/退出链路时，只跑现有单条场景。在 `management/frontend` 执行，三个镜像 ID 均取本次构建镜像的 `docker image inspect --format '{{.Id}}'`：

```bash
MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_HEALTH=true \
MANAGEMENT_NATIVE_SESSION=true \
MANAGEMENT_NATIVE_PROFILE=true \
MANAGEMENT_NATIVE_SESSION_SCENARIO=NATIVE_PROFILE \
MANAGEMENT_NATIVE_PRODUCTION_IMAGES=true \
MANAGEMENT_NATIVE_IMAGE="$native_image_id" \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_image_id" \
MANAGEMENT_PRODUCTION_BACKEND_IMAGE_ID="$backend_image_id" \
MANAGEMENT_PRODUCTION_FRONTEND_IMAGE_ID="$frontend_image_id" \
./node_modules/.bin/playwright test tests/e2e/desktop-native-session.spec.ts \
  --project=chromium --workers=1 --max-failures=1
```

macOS 系统 OpenSSL 不是 3 时另设 `DASWORK_TEST_OPENSSL_BIN`。该场景需要既有 Desktop 构建与 app-server 测试依赖；使用独立随机项目、临时端口、数据库及证书，退出按标签清理。仅隔离覆盖启用模拟企业许可和合成上游，不能当作真实许可、付费 Provider 或 CNY 结算验收。本次结果见[部署验证记录](verification-20261107.md)。

只验证 HTTPS Hook 时，在同一命令增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=HOOK_LOAD`。该场景使用真实 Java、LiteLLM 和本地合成上游，预热 8 次后以 4 路并发测量 24 次流式请求，验证每次上游发送对应一次会话检查。

只复验实际桌面的网关 401、上游 401、流内失败和原对话续发时，在同一命令增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=AUTH_RECOVERY`。使用同一版本构建的管理端前后端镜像，避免旧界面的配置核对挡住 Provider 启用。

复验晚到 Key、撤权与恢复、连续授权、签发回包超时和退出清理时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=KEY_DELIVERY_RACE`。此场景调用 Java 桌面 API 和固定镜像的 TLS Responses 路由，暂停旧授权结果的提交以验证过期结果被丢弃，并以合成上游核对撤权和恢复前后的调用次数。

复验 Key 交付的三个进程中断点时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=KEY_DELIVERY_CRASH`。此场景通过仅绑定回环地址的临时 JVM 调试端口暂停请求线程，终止并重启隔离 Java 容器，核对原登录、Key 身份和期限、重复交付、当前授权及退出清理。

复验 Team 写入超时、断链、原对话续发和管理员显式重试时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=TEAM_TRANSPORT`。此场景在原生写入成功后注入两种 TLS 回包故障，并核对写入次数、页面反馈和原 Key。

复验调岗前后新旧祖先部门的费用归属和预算拦截时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_ATTRIBUTION`、`MANAGEMENT_NATIVE_SESSION_ACCESS=true` 和 `MANAGEMENT_NATIVE_SESSION_BUDGET=true`。此场景使用两个实际桌面客户端，核对原生费用记录、超限后零上游调用，以及两个原 Key 的退出清理。

2026-11-09 的 mTLS 负载对照属于历史验证。三轮各发送 24 次上游请求，会话检查依次为 24、48、24 次。[实施进展与数据](../../docs/adr/2026-11-08-litellm-runtime-simplification-proposal.md#2026-11-09-实施进展)

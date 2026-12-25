# DasWork 单机部署

这是当前系统唯一的产品部署入口。默认运行管理后端、管理前端、**单个 LiteLLM** 和四个必要存储服务。Desktop 独立安装，聊天仍由 Codex app server 执行。

| 服务 | 职责 | 持久化／宿主端口 |
| --- | --- | --- |
| frontend | 管理页面、`/api`、桌面 gRPC 入口、推理入口和 Runtime 静态分发 | `127.0.0.1:8002`、`127.0.0.1:4000`，Runtime 宿主目录只读挂载 |
| backend | 企业账号、组织授权、管理 API、桌面管控、会话 Key 同步与清理 | 无宿主端口；数据库保存业务状态 |
| postgres | 管理数据库及版本迁移历史 | 当前项目独立卷 |
| redis | 管理会话、缓存及 LiteLLM 原生预算协调 | 当前项目独立卷；管理库 0、原生协调库 2 |
| delivery-redis | 一次性交付临时副本 | 内存，重建即清空，无持久卷 |
| litellm | LiteLLM 管理与推理、原生凭据、Key 和预算 | 容器网络内的 `litellm:4000`，严格 TLS，单 worker |
| litellm-postgres | LiteLLM 原生数据库 | 当前项目独立卷 |

HiMarket、WSO2 和专用 k3d 实验环境已退出。旧 management/enterprise 配置、数据库、备份和密钥保留，新入口不会接管它们，也不读取 `management/.env*`。其他项目和通用镜像不属于本入口的清理范围。

LiteLLM 服务名为 `litellm`、`litellm-postgres`。Java 使用 `https://litellm:4000` 连接原生管理 API。

## 启动

需要 Docker Engine 28.0 以上、Docker Compose 2.36 以上、Python 3.9 以上、OpenSSL 3 和 Java 21 的 `keytool`。初始化不需要第三方 Python 包。源码构建需要下载镜像及 Maven/pnpm 依赖，社区镜像使用 uv 导出冻结依赖，CI 使用 uv 0.10.9。构建内网管理界面需要 tar、Node.js 24.14.1 以上和 npm 11.10.0 以上。

本机开发在仓库根目录运行以下命令。每次执行时检查一次，脚本退出后不监听文件变化。

| 命令 | 使用场景 | 行为 |
| --- | --- | --- |
| `./scripts/start-backend.sh` | 首次启动、修改代码、切换分支或拉取更新 | 调用 `daswork up --dev`，仅在缺少配置时初始化，补齐缺失的基础镜像，从当前源码构建应用，再启动服务并检查健康状态。 |
| `./scripts/start-backend.sh --no-build` | 直接运行已有镜像 | 调用 `daswork up`，要求已有配置和镜像，跳过初始化、拉取和构建，仍执行镜像与健康检查。未构建的代码改动不会生效。 |

Docker Desktop 休眠后，首次查询镜像或数据卷可能需要几十秒才能唤醒引擎。启动前的每次 Docker 版本、镜像和数据卷查询最多等待 60 秒。如果提示超时，可先运行 `docker ps` 确认引擎能正常响应，再重试启动命令。

开发启动每次都向 BuildKit 提交管理前后端的源码构建，命中缓存的步骤可跳过。构建仍可能联网查询基础镜像。仅开发启动的 Compose 构建关闭默认构建证明，避免时间戳改变本地镜像 ID。社区网关复用现有的构建输入摘要，只有当前标签指向本项目记录的镜像且输入一致时才跳过构建。已指定 `DASWORK_NATIVE_EXPECTED_IMAGE_ID` 的网关只做校验，不自动重建。

构建失败时启动流程停止，已运行的容器可能仍提供旧版本。修复后重新执行默认命令。若已用 `build --artifacts` 打包本机产物，使用 `--no-build` 启动该版本。

首次初始化前请启动 Docker。默认开发启动和 `daswork init` 在缺少配置时都会检查配置同目录的 `tls/` 和当前 Docker 环境中的数据卷。

- 如果 `tls/` 不存在或只含空目录，且没有旧部署的数据卷，脚本会自动生成配置和证书。
- 如果 `tls/` 含有文件或符号链接，或发现默认项目 `daswork` 的数据卷，脚本会停止。请从同一份备份恢复 `deployments/daswork/.local/deployment.env` 和配套的 `tls/`，或将 `DASWORK_ENV_FILE` 指向原配置后重试。仅删除空目录无法恢复数据库密码和密钥。
- 如果无法查询数据卷，请检查 Docker 是否运行、当前用户是否有访问权限。可用 `docker volume ls --filter 'name=^daswork_'` 只读核对。属于其他 Compose 项目的卷会跳过，缺少项目标签的同前缀卷按可能的旧数据处理。

也可在仓库根目录分步执行。请先拉取 `postgres:17-alpine` 和 `redis:7.4-alpine` 两个基础镜像。

```bash
./deployments/daswork/daswork init
./deployments/daswork/daswork build
./deployments/daswork/daswork up
```

进入 `http://127.0.0.1:8002/admin/setup` 创建首位管理员。全新部署时，LiteLLM 和管理通道必须可用，模型列表可以为空。提交后系统自动同步企业、根部门和首位管理员，后续新增部门、员工及导入新增行也会同步。同步失败时创建不生效。请检查 LiteLLM 后用原信息重新提交，导入只需重导失败行。

企业、部门和员工初始均不限额。可在“当前预算”独立设置或移除各层上限。模型需要在“模型与凭证”配置并通过“模型授权”明确授予企业。自动同步不会给已有部署补建关联，也不会自动授权模型。

`init` 生成独立随机密码、密钥和一年有效期的本地 CA/证书，已有配置保持不变。配置在 `.local/deployment.env`（0600），证书在 `.local/tls`，均被 Git 忽略。CA 私钥和历史 mTLS 客户端凭据保存在宿主机。后端挂载 PKCS12，LiteLLM 仅读取自身 HTTPS 证书、私钥和部署 CA。不要提交 `.local` 或公开完整 `docker inspect`／Compose 配置输出。

`up` 和 `up --release` 只启动已有镜像。`up --prepare` 保留按需补齐镜像的行为，可初始化缺失的配置、拉取缺失的基础镜像、构建缺失的应用镜像或重建与本地记录不符的未固定社区网关，不检查源码变化。

启动顺序为存储、原生库历史核对、LiteLLM（运行原生 Prisma 迁移）、后端、前端，全部经过健康检查。管理 SQL 只在全新卷首次启动时自动运行。配置默认 `DASWORK_RESTART_POLICY=no`，需要宿主重启后自动恢复时，明确改为 `unless-stopped` 后运行 `up`。

前端容器的健康检查只访问首页，不受后端重建期间的短暂 `502` 影响。`up` 在容器就绪后仍通过 `smoke` 检查管理 API 和推理入口。

新配置默认使用 `DASWORK_NATIVE_VARIANT=community-v114` 和社区镜像 `daswork/litellm-community:1.114.2`。社区部署的管理端和网关都使用 1.114.2 的时段和星期价格规则。Java 同步、改绑并清理会话 Key。使用真实模型前，通过管理端配置供应商凭据和人民币报价。

从 `community-v109` 升级时，先备份网关数据库，在独立副本上运行新镜像的原生迁移。保留原来的主密钥和加密盐。在部署配置中同步调整上面的两个字段，重新构建网关和管理端。若固定了 `DASWORK_NATIVE_EXPECTED_IMAGE_ID`，应更新为审核通过的新镜像 ID。回退时配套恢复迁移前的数据库备份、旧镜像和配置。

**数据保留提醒**　从 1.109.1 到 1.114.2 新增 53 个原生迁移。其中[这项迁移](../../litellm/litellm/proxy-extras/litellm_proxy_extras/migrations/20261104010000_drop_accounting_event_tables/migration.sql)会删除 `LiteLLM_AccountingEvent` 和 `LiteLLM_AccountingDelivery` 表。升级前核对这两张表的记录和下游使用情况，需要留存的数据应单独归档。确认备份可以恢复后再切换，单独换回旧镜像无法恢复已删除的数据。

LiteLLM 通过 Compose 默认网络直接访问供应商。管理端校验显式填写的服务地址，要求使用 HTTPS 域名和默认端口或 443，地址中不能包含凭据、查询参数或片段。供应商默认地址由 LiteLLM 解析。

**升级提醒**　升级后原有的供应商域名白名单不再生效。部署环境决定 LiteLLM 可访问的目标。需要限制出站流量时，请在升级前配置网络策略。重建前后端镜像后运行 `./daswork up`，启动器会移除旧的出口代理容器。

使用 `deepseek/deepseek-flash` 和 `https://api.deepseek.com` 新建部署时，管理端通过 LiteLLM 写入已核验的官方人民币费率，当前分时日历覆盖 2026 年 12 月 4 日至 31 日。恢复路由和变更价格时会核对该服务的费率。预算和历史用量以原生日志留存的计价快照核对币种。[DeepSeek 官方定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)

| 部署情形 | 配置与构建 |
| --- | --- |
| 新社区版 | `daswork build` 同时构建网关及前后端，也可单独 `daswork build litellm`。开发启动验证本次项目的网关构建记录；通过验收的交付镜像可直接指定完整 ID。 |
| 官方授权对照 | 使用独立项目和独立镜像标签，设 `DASWORK_NATIVE_VARIANT=licensed-v109` 及有效的 `LITELLM_LICENSE`，执行 `daswork build litellm`。只有该对照镜像读取授权值。[授权镜像定义](images/native-licensed.Dockerfile) |

社区版发布从干净提交执行 `daswork build --release litellm`。在所选私有配置中把 `DASWORK_NATIVE_EXPECTED_IMAGE_ID` 设为已验收的完整本机镜像 ID（`sha256:` 加 64 个十六进制字符），再执行 `daswork up --release`。启动器先验证所选标签指向这个 ID，再按 ID 启动容器。`smoke` 核对各服务的健康状态和网关容器实际运行的镜像 ID。发布使用的输入、逐层扫描与离线导入记录见[运行时构建说明](images/litellm-community/README.md#社区版-11142)。

Java 通过原生 Virtual Key API 签发和撤销员工会话 Key。已受理的请求、重试和缓存交付遵循 LiteLLM 的处理方式。撤权后的在途请求作为后续优化项跟踪。[Issue #19](https://github.com/Linnanli/dasWork/issues/19)

旧开发网关在发布前退役。本机开发入口使用独立项目和全新 PostgreSQL／Redis 卷，旧配置、证书和卷继续存放在原处或归档位置。未执行跨版本数据迁移。需要回看旧实现时使用当时的提交和私有配置。[清理与验收](../../docs/specs/litellm-enterprise-license-free-execution-plan-20261127.md#2026-11-29-开发环境清理与复测)

原生预算协调通过 `native.yaml` 的 `general_settings.coordination_redis` 连接共享 Redis 的库 2，密码引用由 Compose 注入。

## 管理端插件中心

`/admin/skills-hub` 包含 Skills、Plugins 和提交三个页签。员工可以查看已发布的内容和管理自己的提交，企业管理员可以扫描、批准、拒绝、恢复已核验的历史版本、下架和重新上架。所有上传先进入待审。扫描服务是可选部署组件，未启用时仍可浏览和提交，不能通过 Java 批准新的提交。

在仓库根目录构建扫描服务。新版本需要同时构建社区网关、管理后端和前端，老的 1.114.2 镜像没有 Codex 原包路由。

```bash
docker build -f deployments/daswork/images/skill-scanner/Dockerfile -t daswork/skillspector:62c2fe8 .
./deployments/daswork/daswork build
```

在当前部署的私有 `deployment.env` 启用 `COMPOSE_PROFILES=skills`。新初始化会生成独立的 `SKILL_SCANNER_API_KEY`。已有部署需补齐此项，可执行以下一次性命令。保留原有密钥和证书，避免打印整个配置。

```bash
config="${DASWORK_ENV_FILE:-deployments/daswork/.local/deployment.env}"
test -f "$config" && ! grep -q '^SKILL_SCANNER_API_KEY=' "$config" && printf '\nSKILL_SCANNER_API_KEY=%s\n' "$(openssl rand -hex 32)" >> "$config"
./deployments/daswork/daswork up
./deployments/daswork/daswork smoke
```

扫描服务运行在单独的非特权容器中，使用 LiteLLM 的网络命名空间。原生适配器只监听 `127.0.0.1:8099`，没有宿主端口，也没有跨容器网桥的明文传输。Java 到 LiteLLM 继续使用内网 HTTPS 和证书指纹校验。默认静态扫描，不注入任何模型凭据。改成独立网络地址时须使用受信的 HTTPS 端点，不能用网桥 HTTP 地址。替换网关容器后需一起重建扫描容器。

独立网桥部署时，移除扫描器的 `network_mode: service:litellm`，使用仅扫描器和网关可达的内部网络。将独立的服务器证书和私钥只读挂载到扫描容器，证书 SAN 包含服务名。用下列入口启动镜像中的原生适配器，保留共享密钥、资源限制及只读文件系统。无需映射宿主端口。

```yaml
entrypoint: [python, -m, uvicorn, "server:app", --host, 0.0.0.0, --port, "8099",
             --ssl-keyfile, /run/scanner/server.key, --ssl-certfile, /run/scanner/server.crt]
```

若服务名为 `skill-scanner`，将 `native.yaml` 中的扫描端点改为 `https://skill-scanner:8099/scan`。LiteLLM 的 `SSL_CERT_FILE` 应指向包含既有可信根和扫描服务签发 CA 的证书包，以保留其他出站连接的信任配置。不要给扫描器提供网关管理密钥或证书签发私钥。该方式已单独验证，默认 Compose 仍使用回环。

`native.yaml` 固定使用原生 `skill_scanner` 协议，超时 180 秒。镜像固定 NVIDIA SkillSpector 源码版本并校验下载摘要。自动执行的 Hooks 可能触发 BH1，即使脚本很简单也可能无法发布。不要移除规则或将失败、扫描不完整视为通过。详见[接入与验证记录](../../management/testing/skills-hub/README.md)。

如需停用扫描，可在维护窗口用当前配置执行 `./deployments/daswork/daswork down` 停止整套服务，再移除 `COMPOSE_PROFILES=skills` 并执行 `up`。保留数据库、卷与配套证书。停用扫描服务不撤销已经批准的内容。

## 桌面企业插件市场

客户端在「插件」中选择「企业市场」，使用当前桌面会话。HTTPS 列表、详情、图片和下载走企业站点的 `/api/desktop/ai/skills-hub/market`。桌面管理连接使用同一站点的主机和端口，在站点根路径发起 gRPC 双向流。模型推理的 Virtual Key 不可用于市场。保留现有推理入口白名单，勿向员工网络暴露 LiteLLM、Java 内部端口或 gRPC 反射服务。

### 配置企业入口

随附的 [Nginx 配置](../../management/frontend/nginx.conf)在容器内接收 HTTP/2 明文转发到 `backend:9090`。Compose 在 Java 进程启用 `SPRING_GRPC_SERVER_ENABLED=true`。外部 TLS 入口应提供客户端信任的证书、协商 HTTP/2 并保留 Authorization 和 gRPC trailers。下例放在与 `/api/` 相同的 HTTPS 虚拟主机里，假设外层 Nginx 位于宿主机，前端监听默认回环端口。若外层代理也在容器网络，按实际地址改用 `frontend:80`。回环 HTTP 仅限本地开发构建。

```nginx
http2 on;
location = /daswork.desktop.v1.DesktopControl/Connect {
    grpc_pass grpc://127.0.0.1:8002;
    grpc_read_timeout 120s;
    grpc_send_timeout 120s;
    grpc_next_upstream off;
    client_max_body_size 0;
    access_log off;
}
```

长连接的累计请求体会持续增长，因此仅在上述精确路径关闭累计大小限制。Java 将单条入站消息限制为 128 KiB，每批最多 256 项。请检查网关、WAF 和负载均衡器的 HTTP/2 双向转发与超时策略。若代理回退到 HTTP/1.1，列表可能正常而安装核验失败。用一台兼容桌面完成登录、安装、强制下架和查询回执来验收双向链路。

### 升级和回退

1. 备份 LiteLLM 数据库、配置与证书。企业网关启动时随原生迁移执行[企业建表脚本](../../litellm/daswork_enterprise/migrations/20261225000000_daswork_market_revocation/migration.sql)，创建 `DasWork_MarketRevocation`。原生插件表和 Prisma 模型保持不变。首次强制下架时才按条目 ID 写入记录，缺少记录的条目按编号 0 处理。Java 不建市场表，也不需要同步任务。
2. 企业网关和 Java 管理后端需配套部署，再升级前端。只有 Java 服务能访问网关的管理接口。管理员通过管理端上下架，直接调用原生启停接口会绕过企业停用逻辑。验证员工只能访问已上架且扫描通过的当前版本，验证 gRPC 入口后小范围发放桌面版本。旧客户端没有这条管理通道，无法列入在线执行结果。先在试点账号演练普通下架、强制下架、重连和重新安装。
3. 试点只开放浏览或需要暂停新安装时，设置 `ENTERPRISE_DESKTOP_MARKET_INSTALLATION_PAUSED=true` 并重新部署所有后端实例。该设置默认关闭。每个实例生效后仍允许浏览、取图和核验原有副本，拒绝桌面下载和安装确认。强制下架与回执保持可用。解除暂停后，员工需要刷新详情并主动安装或更新。
4. 发生异常时暂停发放与新安装，保留策略核验和停用执行。网关和 Java 只能配套回退到能识别企业停用记录的版本。保留企业表和原生数据，避免回退编号导致旧副本恢复。回执保留 24 小时，丢失或过期不能用当前在线名单补造。详见[桌面验收与复验方法](../../management/testing/skills-hub/desktop.md)。

## 网络与升级

| Compose 网络 | 类型 | 服务 |
| --- | --- | --- |
| `default` | bridge | frontend、backend、litellm |
| `enterprise-data` | internal bridge | backend、postgres、redis、delivery-redis |
| `litellm-data` | internal bridge | litellm、litellm-postgres、redis |

Compose 按项目命名网络，现有服务 DNS 名称继续使用。只有 Nginx 发布管理端口 `8002 → 80` 和推理端口 `4000 → 443`。

Java 的历史查询与清理通道默认开启，在私网使用 `9443` mTLS。无需历史通道的环境可在 `deployment.env` 设置 `ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED=false`。后端仍通过 `admin-trust.p12` 信任 LiteLLM 管理通道，桌面 V3 和会话 Key 继续使用已登记的网关身份。Nginx 的管理和推理入口均拒绝转发历史内部路径。

`up` 允许空原生库或具有有效原生 Prisma 历史的库。跨 LiteLLM 版本升级前先备份并在副本核对目标版本的 Prisma 迁移。重建 `delivery-redis` 会清空待领取的一次性交付。会话和已领取 Key 仍有效时，Desktop 可打开原对话继续。尚未领取的副本丢失时，重复领取返回 `SESSION_KEY_DELIVERY_UNAVAILABLE`，注销后可重新登录领取。

历史 V1 CSV 由原会话按当前权限及原有效期读取，Java 按有效期执行清理。[历史 CSV 生命周期](../../docs/specs/litellm-legacy-exit-plan-20261030.md#2-存量与持久化)

## 构建与配置

- `compose.yaml` 是唯一产品服务定义，使用 `management,enterprise,enterprise-native`。
- `compose.dev.yaml` 定义前后端源码构建，社区网关由同一个 Python 构建器打包。官方授权对照版使用独立的薄覆盖文件。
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

也可只构建受影响的镜像，如 `daswork build backend` 或 `daswork build --artifacts backend`。产物模式要求先自行构建当前源码，不会把旧 JAR 当作自动回退。`.local/build.json` 记录构建时的 Git 提交、工作区状态、打包方式及镜像 ID。分次构建按服务合并；发布社区网关另生成同目录的 `litellm-image-audit.json`。

配置使用每行 `KEY=value`，不加 shell 引号，不执行 shell 文本；不要 `source` 此文件。`DASWORK_ENV_FILE=/绝对路径/deployment.env` 可选择另一个私有配置。项目名由该文件的 `DASWORK_PROJECT` 决定，存储和网络自动使用其命名空间；拒绝四个旧 management/enterprise 项目名。宿主 `COMPOSE_*`、`ENTERPRISE_*` 等变量不会覆盖所选配置。密钥、salt 或数据库密码不能在已有数据上随意重新生成。

## 发布桌面客户端

现有数据库先执行 `./daswork migrate`。在站点的私有 `deployment.env` 设置 `ENTERPRISE_DESKTOP_RELEASE_TOKEN`，然后执行 `./daswork up`。同一 Compose 项目的 `enterprise-desktop-release-data` 卷保留安装包。备份和恢复时一起处理该卷与管理数据库。

在发行方保管的目录创建 Ed25519 密钥并为每个站点签发连接信息。从仓库根目录运行以下命令。生成密钥只执行一次。

```bash
umask 077
openssl genpkey -algorithm Ed25519 -out /私有路径/desktop-site-key.pem
node desktop-app/scripts/sign-desktop-site.mjs /私有路径/desktop-site-key.pem https://10.20.30.40/api
```

| GitHub 设置 | 值 |
| --- | --- |
| 仓库变量 `DASWORK_DESKTOP_SITE_PUBLIC_KEY` | 签发输出的 `publicKey`。私钥由发行方保管。 |
| 仓库变量 `DASWORK_DESKTOP_RELEASE_SITES` | JSON，例如 `{"corp":{"connection":"<签发输出的 connection>","apiBase":"https://publish.example.com/api"}}`。`apiBase` 可省略，默认使用客户端连接的 HTTPS 基址。 |
| 环境 `desktop-signing` | 允许受保护的 `main` 和 `release/*`。macOS 机密为 `APPLE_SIGNING_P12`（含 Developer ID Application 和 Developer ID Installer 的 PKCS#12，经 Base64 编码）、`APPLE_SIGNING_P12_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`，变量 `DASWORK_MAC_INSTALLER_IDENTITY` 填 Installer 身份。Windows 使用 `WIN_CSC_LINK` 和 `WIN_CSC_KEY_PASSWORD`。 |
| 环境 `desktop-production` | 仅允许 `main`，配置发布负责人为必需审批者，并关闭管理员跳过审批。机密 `DESKTOP_RELEASE_TOKENS` 是站点到部署令牌的 JSON 映射，例如 `{"corp":"<站点令牌>"}`。 |

反向代理将 CI 使用的发布路径转发到管理前端，允许该路径上传单个最大 1 GiB 的文件。仅内网可访问时，可将仓库变量 `DASWORK_DESKTOP_PUBLISH_RUNNER` 设为具备该网络访问权限的 GitHub Runner 标签。公开的下载清单与文件入口按官网部署说明配置。 [官网接入](../../website/deploy/README.md#桌面客户端下载)

在获准分支的验收运行中，用 `actions/upload-artifact` 将仓库门禁的记录 JSON 和原始报告归档为 `desktop-release-evidence`。候选提交下可用 `node desktop-app/scripts/verify-release-assets.mjs <安装包目录>` 生成六包的 `SHA256SUMS`。证据记录绑定候选提交和该清单文件的 SHA-256。填写证据运行号后，发布流水线在审批前核对。构建验证还需要读取仓库钉住的 Codex 子模块。 [发布执行计划](../../docs/需求文档/企业客户端发布与下载/企业客户端发布与下载执行计划.md) · [门禁定义](../../desktop-app/tests/app-tools-release-gates.json)

## 发布 Primary Runtime

测试镜像可按服务构建，例如 `daswork build frontend`，再执行 `daswork up`。只要部署继续使用同一个 `DASWORK_RUNTIME_FEED_ROOT`，重建的 Nginx 容器就会从该目录提供原有清单和 ZIP。首次发布、更新或回退 Runtime 时，维护者单独执行 `daswork publish-runtime --source-run-id <id>`。

在所选 `deployment.env` 中配置以下字段。

| 字段 | 用途 |
| --- | --- |
| `DASWORK_RUNTIME_FEED_ROOT` | 宿主机绝对目录，默认是私有配置文件同级的 `runtime-feed/`。测试和正式环境各用自己的目录，同一环境重建时沿用原路径。 |
| `DASWORK_RUNTIME_FEED_ORIGIN` | 桌面和发布机均可访问的 HTTPS 来源，例如 `https://runtime.example.com`。 |
| `DASWORK_RUNTIME_FEED_KEY_ID` | 桌面公钥表中的签名密钥 ID。 |
| `DASWORK_RUNTIME_FEED_SIGNING_KEY_PATH` | Ed25519 私钥 PEM 的绝对路径，放在分发目录外，权限为 `0600` 或 `0400`。 |
| `DASWORK_RUNTIME_FEED_PUBLIC_KEYS_PATH` | 可选。签名轮换时提供此前签名所用的公钥表，供发布器验证原清单和历史发布记录。 |
| `DASWORK_RUNTIME_FEED_GITHUB_REPOSITORY` | 可选。制品所在的 `owner/repo`，默认使用当前 checkout 的 GitHub `origin`。 |

1. 运行 `daswork up`，让管理前端 Nginx 挂载目录。外层 HTTPS 代理把 `/v1/runtime/` 转发到管理前端的 HTTP 端口。
2. 在部署机用 Node.js 22.5 或更新版本及有仓库读取权限的 GitHub CLI，执行 `./deployments/daswork/daswork publish-runtime --source-run-id <id>`。`<id>` 是新版工作流成功运行的 `final` ID，其中的 `primary-runtime-final-release` 凭据关联该运行、提交和四个平台的原 ZIP。发布器按凭据校验 ZIP、复用已匹配的文件，待四个归档从 HTTPS 可达后切换签名清单。
3. 打包桌面应用时设置 `DASWORK_PRIMARY_RUNTIME_MANIFEST_URL` 为该来源下的 `/v1/runtime/stable/LATEST.json`，设置 `DASWORK_PRIMARY_RUNTIME_MANIFEST_CHANNEL=stable`。将允许来源和公钥分别写入 `DASWORK_PRIMARY_RUNTIME_MANIFEST_ALLOWED_ORIGINS` 和 `DASWORK_PRIMARY_RUNTIME_MANIFEST_PUBLIC_KEYS_JSON`。

重试同一批次可复用已落盘的 ZIP。回退时传入先前已发布的 run ID，签发更高序号的清单。保留该批次的发布记录和 ZIP 可在 GitHub 制品保留期结束后继续回退。 [Feed 协议](../../docs/specs/primary-runtime-feed-v1.md) · [桌面打包变量](../../.github/workflows/desktop-release.yml#L220)

若发布提交期间进程被强制终止并留下 `.publish-lock`，先确认该分发目录的发布进程都已退出，再用 `rmdir` 移除空锁目录，重新执行相同的发布命令。

### 安装器冷装验收

在四个平台的原生测试机上使用上述测试 HTTPS 和桌面公钥配置。首次准备测试工作树时，运行 `npm --prefix desktop-app ci` 安装该提交锁定的依赖。设置 `DASWORK_PRIMARY_RUNTIME_FEED_E2E=1`，将 `DASWORK_PRIMARY_RUNTIME_PACKAGED_ASSET_RECEIPT` 设为本次验收目录中的 `packaged-app-assets.json` 绝对路径。命令的参数取该平台 `*-final-evidence` 制品中的 `provenance.json`。

```bash
npm --prefix desktop-app run test:e2e:primary-runtime-feed:packaged -- --deployed "/绝对路径/provenance.json"
```

脚本构建并打开本机的 PKG、AppImage 或 NSIS，使用隔离测试账户进入工作台。测试机需要可用的系统安全存储。无图形会话的 Linux 测试机可用 `bash desktop-app/scripts/run-linux-runtime-desktop-e2e.sh xvfb-run -a` 包裹上述命令。 [Linux 测试会话](../../desktop-app/scripts/run-linux-runtime-desktop-e2e.sh)

工作台从空缓存连接已部署的 HTTPS，按 CI 报告核对桌面主进程验过的 ZIP 摘要。同目录的 `desktop-installer.json` 记录安装器摘要，`cold-install.json` 记录 Runtime run ID、归档摘要和清单序号。保留分发侧的清单与 ZIP 请求记录，另核对不存在的 Runtime 文件返回 `404`。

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

`down` 保留数据。`migrate` 显式执行管理数据库版本迁移，沿用已有校验、事务和 advisory lock。LiteLLM 原生 Prisma 迁移随所选镜像的 CLI 启动。`smoke` 核对各服务、确切镜像、TLS 就绪和镜像许可状态。

## 单机服务器

服务定义可原样部署到一台服务器：交付仓库中的部署目录、管理数据库迁移及应用镜像，在目标机独立执行 `init`，设置实际镜像引用后运行 `up`；启动不要求服务器安装 Maven/pnpm。可通过镜像仓库的固定 digest 或 `docker save/load` 交付本机已构建的镜像，保留构建记录。

在部署机执行 Runtime 发布时，一并交付 `primary-runtime/feed/`，相对于部署目录保留仓库布局。交付包没有 Git 元数据时，在 `deployment.env` 中显式设置 `DASWORK_RUNTIME_FEED_GITHUB_REPOSITORY`。 [发布配置](#发布-primary-runtime)

默认只监听回环地址。frontend Nginx 在推理端口终止 TLS，保留 `POST /responses` 和 `POST /v1/responses`，同时开放下文列出的托管连接器入口。Java 管理 API 走容器内部。跨机器访问时，将 `ENTERPRISE_NATIVE_INFERENCE_BASE_URL` 设为 Desktop 和部署机均可访问的 HTTPS 地址，例如 `https://inference.example.com/v1`，并配置相应监听地址、完整证书链及 Desktop 信任。Nginx 使用入口目录中的 `ca.crt` 独立验证内部 LiteLLM 证书，内部证书须覆盖 `litellm`。若升级时更新了内部证书，同步更新 Java 管理连接的证书指纹和信任配置。管理页 HTTPS 由部署侧入口反向代理负责。

`./daswork init` 为新环境生成独立推理入口证书，并为本机探测配置 CA。已有环境升级时，在原部署配置中设置 `NATIVE_INGRESS_TLS_ROOT`，指向仅含入口证书 `inference.crt`、其私钥 `inference.key` 及内部 LiteLLM CA `ca.crt` 的绝对目录。探测默认信任系统 CA。入口使用私有 CA 时，另设 `NATIVE_INGRESS_SMOKE_CA_FILE` 指向部署机用于验证入口证书的 CA PEM 文件。改用受系统信任的入口证书时，可移除此项。

## 企业托管 MCP 连接器

单实例部署使用 LiteLLM 1.114.2。部署前按顺序应用管理库迁移 `V072__managed_mcp.sql`、`V073__pending_session_mcp.sql`，更新 Java、React、桌面端及两份 Nginx 配置。已有会话在发布时原地更新 Virtual Key。未发布给员工的连接器不应出现在该员工的工具列表里。

在私有 `deployment.env` 中配置以下字段。请替换示例域名。

```dotenv
ENTERPRISE_NATIVE_INFERENCE_BASE_URL=https://inference.example.com/v1
ENTERPRISE_MCP_PUBLIC_BASE=https://work.example.com/api
```

- `ENTERPRISE_MCP_PUBLIC_BASE` 是桌面企业站点使用的 HTTPS API 基址。留空时不能发起员工 OAuth。`./daswork` 从推理地址去掉末尾 `/v1` 得出 `ENTERPRISE_MCP_GATEWAY_ORIGIN`，用于 LiteLLM 的 `PROXY_BASE_URL`。直接运行 Compose 时需同时提供这个派生值。
- 在上游 OAuth 客户端登记 `https://inference.example.com/callback`。浏览器先访问企业站点的一次性链接，进入网关的 `GET /{alias}/authorize`。网关接收 `GET /callback`，再跳转回 `https://work.example.com/api/desktop/ai/mcp/callback`。LiteLLM 只从企业 API 基址提取受信来源。保留重定向中的参数和浏览器 Cookie，外层代理也应关闭这些路径的查询串日志。
- 推理入口仅额外接收 `/mcp` 的 GET、POST、DELETE 和上述两条浏览器路由。不要向外开放 LiteLLM 管理、个人凭据或换令牌接口。Java 通过证书固定的内部管理通道分别使用管理员凭据和本人的会话 Key。
- 确保 LiteLLM 能访问 MCP 服务、OAuth 发现和换令牌端点，以及 OpenAPI 文档和服务地址。浏览器和桌面都要信任入口证书。
- 回调包含 `iss` 的服务建议在“授权服务器标识（Issuer）”中填写元数据里的完整 `issuer`，保留路径。LiteLLM 1.114.2 将从该发行者发现并验证授权及令牌端点。只手填两个端点和 Scopes 会跳过发行者发现，可能出现 `invalid_issuer`。更改发行者会让网关清除原客户端绑定。先停用并保存新的发行者，再录入对应的客户端凭据。服务地址与发行者不变时，清空手填端点可以恢复自动发现并保留原客户端凭据。

### 发布与回退

1. 企业管理员打开「MCP 连接器」，填写展示名、唯一别名和 HTTPS 地址。别名作为工具名前缀，使用 2 至 64 个小写字母、数字或下划线，以字母开头。可诊断连接、预览工具，未选择工具时允许全部。
2. 保存只写入 LiteLLM。列表从网关读取配置，按服务 ID 展示企业发布状态。新服务显示“未发布”。网关中已有的地址如果包含凭据、查询串或不符合 HTTPS 要求，编辑时需重新填写合规地址。响应丢失时先刷新核对，避免重复创建。“网关配置缺失”表示仅保留企业发布记录，此时仍可停用和清理。修改已发布配置前先停用并完成同步。
3. 在「发布」选择指定员工、部门（含下级）或全员。插件应用绑定可选，只用于关联已有插件入口。首次发布时 Java 保存范围、可选绑定及员工目录所需的展示信息。旧记录缺少网关展示信息时沿用原有名称和图标。
4. 员工在「插件中心 → 管理 → MCP → 企业托管」自主启用。初次默认关闭，按站点、企业和员工在本机账号目录保存启用的服务 ID。无需安装插件。需要 OAuth 时另行点击“连接”。停用开关保留授权，断开连接只删除本人的对应凭据。换设备后重新选择。
5. “权限待同步”表示网关尚未确认全部变更。修复故障后点击“重试同步”。发布行保留变更涉及的 Team，会话记录保留可能已写入但未确认的服务 ID，核对完成后清除。未确认服务不进入员工目录或新 Key，新会话仍按已确认的模型权限聊天。原 Key 的身份、期限和撤权校验保持不变。
6. 先向测试员工发布，确认推理、授权、工具调用、恢复和撤权，再扩大范围。撤回时在网关可用期间停用并完成同步，核对原 Key 已无法调用已撤服务，其他获授权工具和 Responses 仍可用。最后一个服务撤回后 Key 只保留推理路由。回退时保留发布记录、LiteLLM 数据库和加密配置。

浏览器授权事务绑定发起的桌面会话，单次有效期五分钟。Java 重启会清除进行中的事务，员工可再次发起。线程级服务范围发生变化时，在下一次原生恢复或新建对话时应用。参见[单 Key 联调及验收说明](../../management/testing/managed-mcp/README.md)。

## 验证

快速部署检查（约数秒，无模型付费请求）：

```bash
python3 -m unittest discover -s deployments/daswork/tests -v
DASWORK_COMPOSE_TEST=1 python3 -m unittest discover -s deployments/daswork/tests -v
./deployments/daswork/daswork smoke
```

`smoke` 核对各服务的健康状态、实际运行的网关镜像 ID 和两侧入口。管理首页和状态 API 返回 `200`，已退役的内部准入路径经管理入口返回 `404`。两条 Responses 路由对无 Key 请求返回 `401`。两种部署变体均核对原生许可状态，社区版还检查项目扩展的安装来源。`up` 在启动阶段核对原生数据库迁移。推理 URL 使用标准端口 443 时省略端口号，使用其他端口时填写无前导零的十进制端口。

### 统计与 CSV 来源核对

选择已结束且写入已稳定的上海自然日。用管理库中已核验的原生 Organization ID 设置 `DASWORK_AUDIT_ORG`，用上海日期设置 `DASWORK_AUDIT_SHANGHAI_DAY`（`YYYY-MM-DD`）。以下只读查询在同一个 PostgreSQL 快照中统计完整上海日的现存逐请求日志，同时核对该窗口覆盖的两个 UTC 日。

```bash
./daswork compose exec -T litellm-postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -P pager=off -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v "org=$1" -v "shanghai_day=$2"
' sh "${DASWORK_AUDIT_ORG:?}" "${DASWORK_AUDIT_SHANGHAI_DAY:?}" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH bounds AS (
    SELECT :'org' AS org, :'shanghai_day'::date AS shanghai_day,
           (:'shanghai_day'::date::timestamp AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'UTC' AS start_at,
           ((:'shanghai_day'::date + 1)::timestamp AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'UTC' AS end_at
), utc_days AS (
    SELECT org, utc_day
    FROM bounds CROSS JOIN LATERAL (VALUES (start_at::date), (end_at::date)) AS days(utc_day)
), logs AS (
    SELECT "startTime"::date AS utc_day,
           "startTime" >= start_at AND "startTime" < end_at AS in_shanghai_day,
           prompt_tokens, completion_tokens, spend, status,
           nullif("user", '') IS NOT NULL AND nullif(team_id, '') IS NOT NULL
             AND CASE WHEN jsonb_typeof(request_tags) = 'array' THEN jsonb_array_length(request_tags) > 0
                      ELSE false END AS has_attribution_fields
    FROM public."LiteLLM_SpendLogs" CROSS JOIN bounds
    WHERE organization_id = org
      AND "startTime" >= start_at::date::timestamp AND "startTime" < (end_at::date + 1)::timestamp
), log_counts AS (
    SELECT utc_day, count(*) AS requests,
           count(*) FILTER (WHERE status = 'success') AS succeeded,
           count(*) FILTER (WHERE status = 'failure') AS failed,
           sum(prompt_tokens) AS input_tokens, sum(completion_tokens) AS output_tokens,
           sum(spend::numeric) AS raw_spend,
           count(*) FILTER (WHERE has_attribution_fields) AS rows_with_attribution_fields
    FROM logs GROUP BY utc_day
)
SELECT 'native_utc_daily' AS source, utc_day AS day, count(d.date) AS source_rows,
       coalesce(sum(api_requests), 0) AS requests,
       coalesce(sum(successful_requests), 0) AS succeeded, coalesce(sum(failed_requests), 0) AS failed,
       sum(prompt_tokens) AS input_tokens, sum(completion_tokens) AS output_tokens, sum(spend::numeric) AS raw_spend,
       NULL::bigint AS rows_with_attribution_fields
FROM utc_days LEFT JOIN public."LiteLLM_DailyOrganizationSpend" d
    ON d.organization_id = org AND d.date = utc_day::text
GROUP BY utc_day
UNION ALL
SELECT 'logs_for_utc_day', utc_day, coalesce(requests, 0), coalesce(requests, 0),
       coalesce(succeeded, 0), coalesce(failed, 0), input_tokens, output_tokens, raw_spend,
       coalesce(rows_with_attribution_fields, 0)
FROM utc_days LEFT JOIN log_counts USING (utc_day)
UNION ALL
SELECT 'logs_for_shanghai_day', (SELECT shanghai_day FROM bounds), count(*), count(*),
       count(*) FILTER (WHERE status = 'success'), count(*) FILTER (WHERE status = 'failure'),
       sum(prompt_tokens), sum(completion_tokens), sum(spend::numeric),
       count(*) FILTER (WHERE has_attribution_fields)
FROM logs WHERE in_shanghai_day
ORDER BY day, source;
COMMIT;
SQL
```

按 UTC 日期逐日比较 `native_utc_daily`、`logs_for_utc_day` 和同一企业的原生按日、按日模型 CSV。`logs_for_shanghai_day` 只含开始时间落在上海当日零点至次日零点之间的日志，含起点，排除终点。`source_rows=0` 表示该来源没有匹配行，此时请求计数为 0，token 和费用总和显示为空。字段覆盖计数只检查人员、Team 和 Tag 是否存在，正式受限人员统计还须核对发生时直属 Team 和对应 Tag。汇总相符时仍需逐请求对照实际员工请求和供应商账单，以确认正式数据完整性及币种。出现差异时核查 writer 延迟、日志保留和组织归属。

### 上海日逐请求对账

沿用上节的 Organization ID 和上海日期。命令输出对账 CSV 到标准输出，包括失败和零费用行，只提取调用、归属和用量字段。输出包含内部请求及人员标识，归档时按验收权限控制访问。

```bash
./daswork compose exec -T litellm-postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -q --csv -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v "org=$1" -v "shanghai_day=$2"
' sh "${DASWORK_AUDIT_ORG:?}" "${DASWORK_AUDIT_SHANGHAI_DAY:?}" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH bounds AS (
    SELECT (:'shanghai_day'::date::timestamp AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'UTC' AS start_at,
           ((:'shanghai_day'::date + 1)::timestamp AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'UTC' AS end_at
)
SELECT request_id, litellm_call_id,
       to_char("startTime", 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS started_at_utc,
       "user" AS user_id, team_id, request_tags, model, status,
       prompt_tokens, completion_tokens, spend::numeric AS raw_spend
FROM public."LiteLLM_SpendLogs" CROSS JOIN bounds
WHERE organization_id = :'org'
  AND "startTime" >= start_at AND "startTime" < end_at
ORDER BY "startTime", request_id;
COMMIT;
SQL
```

从发起请求时就独立留存路由、起止时间、HTTP 状态、可取得的 `x-litellm-call-id` 和用量。先保存回执再检查预期状态，失败、超时和零费用请求也列入清单。调用 ID 未返回时保留入口的原关联编号；只能靠会话和时序关联的记录单独标记。

如果用 Nginx 作独立入口清单，先在验收环境核对成功、上游拒绝和入口直接拒绝三种回执。每条保留 Nginx 生成的入口编号、路由、HTTP 状态、上游状态、结束时间、耗时及上游返回的调用 ID。入口编号可用于核对客户端回执，只有实际返回的 LiteLLM 调用 ID 才能与原生日志按 ID 关联。日志不要记录 Key、请求体或查询参数。覆盖整个上海自然日的请求开始时段，并等跨日连接结束、日志写入后再归档；重建或轮换时核对是否缺段。[本机隔离示例与回执结果](../../management/testing/results/litellm-a04-single-instance-20261111/live-provider/a0411144/result.json)。

按上述格式留存 Nginx JSONL，并将本节 SQL 输出保存为 `native-requests.csv`。保留相邻日的日志分段，便于关联入口先收到、Runtime 次日才开始的请求。使用 Python 3.9+ 离线比对；以下两个 JSONL 参数代表连续的归档分段，按实际文件传入：

```bash
python3 scripts/reconcile-ingress.py --day "${DASWORK_AUDIT_SHANGHAI_DAY:?}" \
  --native-csv native-requests.csv ingress-1.jsonl ingress-2.jsonl > ingress-review.json
```

报告分别按 Nginx 的结束时间减耗时、LiteLLM 的请求开始时间确定范围。调用 ID 唯一匹配时可跨入口日界，单独计数。入口和上游返回同一 HTTP 状态时，2xx 对应原生 `success`，4xx/5xx 对应原生 `failure`。流式响应开始后失败可能产生不同状态；多次上游尝试、499、入口改写状态或原生状态未知也需查原回执。无上游状态的入口记录按 HTTP 状态计数；有上游状态但没有调用 ID 的记录留待核对。差异以原标识的 SHA-256 列出。返回码 1 表示有待核对的差异，2 表示输入无效或无法读取，0 表示未发现 ID 或状态差异。全入口日志中的调用 ID 未出现在单组织导出时，也可能属于其他组织或日期。正式验收需另核对归属、连续留存、入账稳定性及用量；返回码 0 本身不能证明整日完整。

从接入回执的 `x-litellm-call-id` 查 `litellm_call_id`，保留缺失、重复和无法关联的记录。双向核对：从独立接入清单查日志是否漏记，再从日志查有无重复、未知调用或归属错误。组织过滤会排除未归属日志；若独立清单有未匹配回执，在有权范围按原调用 ID 复查其组织归属。按已归属的逐请求结果核对人员调岗前后的直属 Team、祖先 Tags、状态、用量和原始金额，并与两种原生 CSV 核对汇总。排查写入波动时，可在同一只读数据库副本上执行两节查询；正式对账应等写入稳定后复核。账单、实际币种和适用费项需另用供应商记录核对。

### 目标机运行状态核验

在目标机 `deployments/daswork` 目录执行，沿用切换时选定的 `DASWORK_ENV_FILE`。在同一维护窗口留存 `smoke` 和下列只读检查的输出。先核对各服务的实际镜像 ID 是否与交付清单一致、健康状态是否均为 `healthy`，以及后端运行环境是否为 Java 21。

```bash
(
  set -eu
  for service in frontend backend litellm postgres litellm-postgres redis delivery-redis; do
    id=$(./daswork compose ps --quiet "$service")
    test -n "$id"
    docker container inspect --format '{{index .Config.Labels "com.docker.compose.service"}} {{.Image}} {{.State.Health.Status}}' "$id"
  done
  ./daswork compose exec -T backend java -version
)
```

用管理 PostgreSQL 当前挂载的迁移文件核对已应用记录。命令逐行比较版本、描述和 SHA-256，缺失、额外或有差异的记录都会失败。切换前、升级后和回滚后分别使用对应版本的部署目录执行，并比较应保留的历史记录。

```bash
./daswork compose exec -T postgres sh -se <<'SH'
cd /opt/enterprise-database
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for migration in migrations/V[0-9]*__*.sql; do
    file=${migration##*/}
    description=${file#*__}
    checksum=$(sha256sum "$migration")
    printf '%s|%s|%s\n' "${file%%__*}" "${description%.sql}" "${checksum%% *}"
done > "$work/expected"
export PGPASSWORD="$POSTGRES_PASSWORD"
psql -qAtX -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 > "$work/applied" <<'SQL'
BEGIN READ ONLY;
SELECT version, description, checksum FROM public.enterprise_schema_history ORDER BY version;
COMMIT;
SQL
diff -u "$work/expected" "$work/applied"
cat "$work/applied"
SH
```

从协调 Redis 的网络内确认 LiteLLM 连接来源和库编号。预期 AOF 已启用、最近写入状态为 `ok`、至少一条来自 LiteLLM 的连接且全部使用库 2。此检查仅输出持久化状态和连接计数，复用容器内的认证配置。

```bash
./daswork compose exec -T redis sh -se <<'SH'
native_ip=$(getent hosts litellm | awk 'NR == 1 { print $1 }')
test -n "$native_ip"
export REDISCLI_AUTH="$REDIS_PASSWORD"
persistence=$(redis-cli -e --raw INFO persistence)
printf '%s\n' "$persistence" | tr -d '\r' | awk -F: '
    /^aof_enabled:/ { enabled = $2; print }
    /^aof_last_write_status:/ { status = $2; print }
    END { exit !(enabled == "1" && status == "ok") }
'
clients=$(redis-cli -e --raw CLIENT LIST TYPE normal)
printf '%s\n' "$clients" | awk -v native="$native_ip" '
    {
        addr = db = ""
        for (i = 1; i <= NF; i++) {
            if ($i ~ /^addr=/) addr = substr($i, 6)
            if ($i ~ /^db=/) db = substr($i, 4)
        }
        if (index(addr, native ":") == 1) {
            total++
            if (db != "2") wrong++
        }
    }
    END {
        printf "litellm_redis_connections=%d\nlitellm_redis_connections_outside_db2=%d\n", total, wrong
        exit !(total > 0 && wrong == 0)
    }
'
SH
```

### 隔离环境验证

隔离验收使用独立项目、回环端口、证书和卷。等待目标服务健康后，从源容器网络命名空间向目标容器 IP 做限时 TCP 探测。对双网 Redis 使用各自网络地址。

| 来源 | 应能连接 | 应无法连接 |
| --- | --- | --- |
| Nginx | Java `8080`、LiteLLM `4000` | 两套 PostgreSQL、两个 Redis |
| Java | 业务 PostgreSQL、共享 Redis、交付 Redis | LiteLLM PostgreSQL |
| LiteLLM | LiteLLM PostgreSQL、共享 Redis | 业务 PostgreSQL、交付 Redis |

核对 LiteLLM 的默认路由经 `default`。历史通道开启时，Java 的 `9443` 应拒绝无客户端证书的请求。关闭历史通道时，桌面 V3 应能取得网关配置。

验证空实例的部署装配、登录、Key 和模型响应时，在 `management/frontend` 执行下面的 Desktop 场景。三个镜像 ID 均取 `docker image inspect --format '{{.Id}}'` 的结果。

```bash
MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_HEALTH=true \
MANAGEMENT_NATIVE_SESSION=true \
MANAGEMENT_NATIVE_PROFILE=true \
MANAGEMENT_NATIVE_SESSION_SCENARIO=NATIVE_PROFILE \
MANAGEMENT_NATIVE_PROFILE_SCENARIO=CATALOG_OWNERSHIP \
MANAGEMENT_NATIVE_PRODUCTION_IMAGES=true \
MANAGEMENT_NATIVE_COMMUNITY_PROVIDER=true \
MANAGEMENT_NATIVE_EXPECTED_SOURCE_COMMIT="$native_source_commit" \
MANAGEMENT_NATIVE_EXPECTED_SOURCE_TREE="$native_source_tree" \
MANAGEMENT_NATIVE_IMAGE="$native_image_id" \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_image_id" \
MANAGEMENT_PRODUCTION_BACKEND_IMAGE_ID="$backend_image_id" \
MANAGEMENT_PRODUCTION_FRONTEND_IMAGE_ID="$frontend_image_id" \
./node_modules/.bin/playwright test tests/e2e/desktop-native-session.spec.ts \
  --project=chromium --workers=1 --max-failures=1
```

macOS 系统 OpenSSL 不是 3 时另设 `DASWORK_TEST_OPENSSL_BIN`。该场景需要既有 Desktop 构建与 app-server 测试依赖，使用独立项目、临时端口、数据库及证书，退出时按标签清理。以产品 CLI 启动独立的合成上游场景时，另设 `MANAGEMENT_NATIVE_COMMUNITY_PROVIDER=true`，并把镜像的 `org.daswork.source-commit` 和 `org.daswork.source-tree` 标签值分别传给 `MANAGEMENT_NATIVE_EXPECTED_SOURCE_COMMIT` 和 `MANAGEMENT_NATIVE_EXPECTED_SOURCE_TREE`。[部署验收记录](../../docs/verification/litellm-enterprise-rewrite/2026-11-29-v109-legacy-retirement.json)

以下扩展场景的记录来自旧目录阶段，前置准备仍依赖当时的管理入口。空实例的新目录验证使用上面的 `CATALOG_OWNERSHIP`。旧场景 `AUTH_RECOVERY` 覆盖实际桌面的网关 401、上游 401、流内失败和原对话续发。

预算场景复用产品 `native.yaml` 和 Redis 库 2。在同一命令中设置 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_RECOVERY`，可验证真实 Desktop 调零、恢复额度、原生 Redis 网络故障和原对话恢复。设置 `BUDGET_CONCURRENCY` 可用两个员工实际签发的 Key 验证单实例共同祖先额度和兄弟部门隔离。

复验隔离跨月时，先从仓库根目录运行 `python3 management/testing/prepare-native-calendar-clock.py --output "$clock_dir"`，其中 `clock_dir` 指向尚未创建的专用临时目录。将该目录设为 `MANAGEMENT_NATIVE_CALENDAR_CLOCK_ROOT`，并在同一命令增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_SCHEDULE`、`MANAGEMENT_NATIVE_BUDGET_CYCLE=true`、`MANAGEMENT_NATIVE_CALENDAR=true` 和 `MANAGEMENT_NATIVE_CALENDAR_SCENARIO=SCHEDULED_BUDGET_CYCLE`。隔离服务以固定偏移运行约 10 分钟，使用固定容器身份使原生错峰落在月界附近。测试只读观察原生调度器、PostgreSQL 和 Redis 库 2，核对跨月费用落账及下一次实际请求的共享预算。正式部署的自然月另行验收。

如果本轮隔离候选修改了原生 `reset_budget_job.py`，使用候选的实际镜像 ID，并把构建使用的该源码 SHA-256 传给 `MANAGEMENT_NATIVE_CALENDAR_RESET_SOURCE_SHA256`。启动时核对镜像内源码，并将核对值写入调度证据。默认使用固定版源码哈希。此变量适用于自动调度观察，固定版重置间隙探针继续校验原源码。

在上述跨月命令另设 `MANAGEMENT_NATIVE_BUDGET_PRECOMMIT=true`，可观察跨月迟到费用写入部门预算计数前的准入。该变体通过 Java 调整隔离部门额度，使用合成上游报告一笔高于该额度的迟到费用。测试在专用 PostgreSQL 中临时锁住 Tag 表写入，核实实际 writer 等待提交时发出的 Desktop 请求，再释放锁并发送同一额度下的对照请求。结果记录实际原生响应、合成上游调用次数、Redis 和 PostgreSQL 计数。

在上述提交前变体另设 `MANAGEMENT_NATIVE_BUDGET_STALE_REDIS=true`，可在提交后降低专用 Redis 库 2 的一个部门计数，检查实际 Desktop 请求是否按 PostgreSQL 已结算费用修正计数并拒绝超限，祖先计数作对照。另一次单独运行可改设 `MANAGEMENT_NATIVE_BUDGET_RESET_GAP=true`。隔离夹具在原生重置提交后暂缓缓存清除，释放在途请求并观察旧 Redis 键结算后，再恢复原生清除并检查下一请求。两个开关只用于隔离测试。

设置 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_CANCELLATION` 可复验单实例 Desktop 停止后的预算预占。两个对话使用同一原 Key 并保持流式请求。停止其中一条后，夹具记录原生流收尾、部分计费结果和预占状态。两流结束后，只读核对各自入账、Redis 部门计数和到期时间，再验证两条原对话继续、冷恢复与实际退出清理。

复验晚到 Key、撤权与恢复、连续授权、签发回包超时和退出清理时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=KEY_DELIVERY_RACE`。此场景调用 Java 桌面 API 和固定镜像的 TLS Responses 路由，暂停旧授权结果的提交以验证过期结果被丢弃，并以合成上游核对撤权和恢复前后的调用次数。

复验 Key 交付的三个进程中断点时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=KEY_DELIVERY_CRASH`。此场景通过仅绑定回环地址的临时 JVM 调试端口暂停请求线程，终止并重启隔离 Java 容器，核对原登录、Key 身份和期限、重复交付、当前授权及退出清理。

复验部署重建导致交付副本丢失时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=KEY_DELIVERY_CUTOVER`。场景使用固定 ID 的社区镜像，在隔离项目内保留三份持久卷与本机访问端口，重建全部服务。真实 Desktop 验证已领取 Key 的原对话继续，另一个会话验证待领取副本丢失、原期限、重复交付、注销和显式重新登录。上游使用隔离夹具。

复验本机 macOS 应用包时，在同一场景设置 `MANAGEMENT_NATIVE_PACKAGED_EXECUTABLE` 为本次 `DasWork.app/Contents/MacOS/DasWork` 的绝对路径。夹具为 Java 桌面接口提供仅绑定回环的 HTTPS 入口，并只向本轮应用进程提供临时 CA。结果记录实际启动的可执行文件、ASAR 和凭据 helper 的 SHA-256。公开发布仍需对应发布包的签名、Native Pipe 身份校验和独立来源审查证据。

复验 Team 写入超时、断链、原对话续发和管理员显式重试时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=TEAM_TRANSPORT`。此场景在原生写入成功后注入两种 TLS 回包故障，并核对写入次数、页面反馈和原 Key。

复验调岗前后新旧祖先部门的费用归属和预算拦截时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_ATTRIBUTION`、`MANAGEMENT_NATIVE_SESSION_ACCESS=true` 和 `MANAGEMENT_NATIVE_SESSION_BUDGET=true`。此场景使用两个实际桌面客户端，核对原生费用记录、超限后零上游调用，以及两个原 Key 的退出清理。

2026-11-09 的 mTLS 负载对照属于历史验证。三轮各发送 24 次上游请求，会话检查依次为 24、48、24 次。[实施进展与数据](../../docs/adr/2026-11-08-litellm-runtime-simplification-proposal.md#2026-11-09-实施进展)

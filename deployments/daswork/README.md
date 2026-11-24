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

正常部署关闭许可模拟、测试上游和测试时钟。原生 Proxy 的洁净室候选使用空的 `LITELLM_LICENSE`，通过 `native.yaml` 的 `daswork_enterprise` 注册 DasWork 所需能力。先配置 `ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS`，再配置实际 Provider 凭据并验收人民币费率与计费。

原生预算协调通过 `native.yaml` 的 `general_settings.coordination_redis` 连接现有 `redis`，密码引用由 Compose 注入，未新增 Redis 服务。2026-11-07 本轮补齐该接线并通过固定镜像隔离检查；常驻容器未重启／重建，新环境引用尚未应用。实际配置状态、最小验证及后续维护边界见[单实例收口](../../docs/specs/litellm-single-instance-closeout-20261107.md)。

## 网络与升级

| Compose 网络 | 类型 | 服务 |
| --- | --- | --- |
| `default` | bridge | frontend、backend、litellm |
| `enterprise-data` | internal bridge | backend、postgres、redis、delivery-redis |
| `litellm-data` | internal bridge | litellm、litellm-postgres、redis |

Compose 按项目命名网络，现有服务 DNS 名称继续使用。只有 Nginx 发布管理端口 `8002 → 80` 和推理端口 `4000 → 443`。LiteLLM 从 `default` 访问模型供应商。

LiteLLM 通过单向 HTTPS 请求 `https://backend:9444`，使用部署 CA 验证 Java 证书和 `backend` 主机名。该监听器只绑定 `default` 的 `daswork-edge` 网卡 IPv4 地址，并仅接受会话检查的 POST。默认网络中的三个容器受同一团队信任。Nginx 容器可以直连 Hook，宿主机发布的两个入口均拒绝转发它。旧 `9443` 继续使用 mTLS 保护历史网关查询和清理。

切换前留存实际运行版本的部署目录、前端／Java／LiteLLM 镜像摘要、私有配置和 TLS，记录原入口及 Hook 的地址、端口和认证方式。维护窗口内使用原项目名先执行 `daswork down`，再用新版 Compose 和配套镜像执行 `daswork up`。继续使用原持久卷及私有配置，`delivery-redis` 重建会清空待领取的一次性交付数据。

停机时若 Desktop 提示无法核验账户，待服务恢复后点击「重新核验」。会话和已领取的 Key 仍有效时，可从历史打开原对话继续。若原 Key 尚未领取且交付副本已丢失，重复领取会返回 `SESSION_KEY_DELIVERY_UNAVAILABLE`。需要继续使用时，先注销原会话，再重新登录领取新会话的 Key。[隔离验证入口](#验证)

若启动或冒烟失败，先停止新版，再恢复对应版本的部署目录、镜像、私有配置和 TLS，使用该版本的启动和冒烟命令。对于原先使用 `9443` 双向 TLS Hook 的环境，回滚时一并恢复该 Hook 的客户端证书挂载和服务端证书指纹配置。用[旧存量盘点](#旧存量盘点)复核存量，用[运行状态核验](#目标机运行状态核验)核对管理迁移和协调 Redis，并复核原生历史费用。

洁净室镜像向旧版回切时，先暂停推理并保留协调 Redis 和原生 PostgreSQL。仍有待结算记录时，使用写入它们的镜像恢复入账，按调用 ID 核对费用，再停止 LiteLLM 并查询队列长度。

```bash
./daswork compose exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -e -n 2 HLEN daswork:session:uncommitted-fees:v1'
```

队列长度为零且在途费用已核对后，按上文切回旧镜像。旧镜像已在含新版诊断标签和含新版原生费用日志 ID 的两次回切测试中返回就绪 503。用原写入镜像恢复入账后，所测旧镜像可继续接受同一会话 Key。Java 若也回切，需复核它对已写入的新版诊断费用 ID 的读取。[诊断标签回切](../../docs/specs/litellm-enterprise-behavior-parity-execution-20261114.md#第-118-轮--含诊断标签的费用恢复与镜像回切) · [日志 ID 回切](../../docs/specs/litellm-enterprise-behavior-parity-execution-20261114.md#第-120-轮--成功费用日志写入诊断回读和恢复)

切换和回滚都保留业务 PostgreSQL 和会话 Redis。历史 V1 CSV 仍由原会话按当前权限和原有效期读取。包含企业调度配置的 Java 后端会按原有效期清理文件。若回滚到尚未启用企业调度的后端，先记录仍待清理的文件，恢复修复版本后由原任务接续。部署负责人在目标环境盘点文件和清理责任，确认两者均已清空后再退出旧下载与清理路径。[旧链退出计划](../../docs/specs/litellm-legacy-exit-plan-20261030.md#2-存量与持久化)

### 旧存量盘点

在待切换的项目中执行只读盘点，切换及回滚后用同一查询复核。结果包含旧任务 Key 归属、历史操作状态、待核对的原操作编号，以及 V1 文件数量、编号和原到期时间。文件只统计字节数，不输出内容。留存结果时按部署资料管控访问。

```bash
./daswork compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -P pager=off -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';

SELECT g.service_id, g.gateway_id, g.admin_origin, g.admin_certificate_fingerprint,
       c.state, c.cleanup_state, count(*) AS task_keys,
       count(*) FILTER (WHERE c.native_expires_at > CURRENT_TIMESTAMP) AS before_native_expiry,
       count(r.credential_id) FILTER (WHERE c.cleanup_state = 'PENDING') AS pending_with_retry_record
FROM enterprise_ai_native_credential c
LEFT JOIN enterprise_ai_native_credential_gateway g ON g.credential_id = c.id
LEFT JOIN enterprise_ai_native_credential_cleanup_retry r ON r.credential_id = c.id
WHERE c.contract_version = 'LITELLM_NATIVE_V1'
GROUP BY g.service_id, g.gateway_id, g.admin_origin, g.admin_certificate_fingerprint,
         c.state, c.cleanup_state
ORDER BY g.service_id, g.gateway_id, c.state, c.cleanup_state;

SELECT kind, state, cleanup_state, count(*) AS operations,
       count(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM enterprise_ai_integration_outbox e
           WHERE e.operation_id = o.id AND e.state <> 'DONE'
       )) AS operations_with_pending_events
FROM enterprise_ai_operation o
WHERE state IN ('ACCEPTED', 'RUNNING', 'UNKNOWN', 'RECOVERY_REQUIRED')
   OR cleanup_state IN ('PENDING', 'RUNNING', 'UNKNOWN', 'FAILED')
GROUP BY kind, state, cleanup_state
ORDER BY kind, state, cleanup_state;

SELECT id AS original_operation_id, kind, state, cleanup_state
FROM enterprise_ai_operation
WHERE state = 'UNKNOWN' OR cleanup_state = 'UNKNOWN'
ORDER BY id;

SELECT count(*) FILTER (WHERE expires_at > CURRENT_TIMESTAMP) AS unexpired_files,
       count(*) FILTER (WHERE expires_at <= CURRENT_TIMESTAMP) AS expired_files,
       coalesce(sum(octet_length(csv_content)), 0) AS stored_bytes
FROM enterprise_ai_usage_export;

SELECT id AS original_export_id, expires_at,
       expires_at <= CURRENT_TIMESTAMP AS expired
FROM enterprise_ai_usage_export
ORDER BY expires_at, id;

COMMIT;
SQL
```

有待清理旧 Key 时，部署负责人核对历史记录的 `service_id`、`gateway_id`、管理 HTTPS 地址及证书 SHA-256 与 Java 实际配置一致。`gateway_id` 通过 `enterprise_ai_gateway_service_identity` 中与 `ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID` 对应的记录确认，地址和指纹分别取 `ENTERPRISE_NATIVE_ADMIN_ORIGIN` 和 `ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256`。归属缺失或证书轮换导致不匹配时，保留原记录，由原网关负责人核实撤销或到期结果。

对操作状态或清理状态为 `UNKNOWN` 的记录，使用现有管理权限请求 `GET /api/enterprise/ai/operations/{original_operation_id}`，留存原回执并核对待清理责任。盘点不触发重试或补发。对 V1 文件，使用 UTC 原到期时间核对到期及清理情况。下载仍由原会话按当前权限请求 `GET /api/enterprise/ai/usage/exports/{original_export_id}/download`，使用 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`。部署负责人确认旧 Key 的原生撤销或实际到期、未决操作及历史文件的处理结果，再核对旧路径退出条件。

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

`down` 保留数据，不接受删卷参数。`migrate` 显式执行管理数据库版本迁移，沿用已有校验、事务和 advisory lock；旧 AI 数据不提供自动转换。原生库仅在全空时使用所选镜像初始化。参考镜像使用 Prisma，洁净室镜像使用镜像内的 schema 初始化命令，并对非空库执行只读检查。版本升级应先备份、核对兼容性，再单独执行对应版本的维护。

原生 Proxy 洁净室验收通过私有部署配置的 `DASWORK_NATIVE_IMAGE` 指向已构建候选。候选的默认入口为 `python -m uvicorn litellm.proxy.proxy_server:app`，端口、单 worker、生命周期和 TLS 参数来自 Compose。`./daswork smoke` 核对运行容器的镜像 ID、内部 TLS 就绪探针、数据库 schema 和实际 Java Hook 拒绝。候选构建和冻结见[原生接入执行计划](../../docs/specs/litellm-daswork-enterprise-integration-plan.md)及[洁净室候选源码入口](../../management/litellm-runtime/README.md#洁净室候选源码入口)。

停止 LiteLLM 时，Uvicorn 给已开始的流最多 30 秒收尾，容器给进程 40 秒退出。等待超时的流会提前结束，客户端只收到退出前已发送的事件。单实例停止期间推理暂停。隔离验收结果见 [Runtime 裁剪执行计划](../../docs/adr/2026-11-08-litellm-runtime-simplification-proposal.md#2026-11-09-实施进展)。

### 旧 Ledger 与原生费用写入交接

Key 接点冻结候选已完成开发旧库的正常交接和回切演练。交接依赖原写入方排空费用并正常退出。批写前强停的请求可能已经成功返回，费用仍未入账。 [交接证据](../../management/litellm-runtime/native-integration-verification.md#本次改造验证) · [原生强停观察](../../management/litellm-runtime/native-integration-verification.md#原生记账的强停观察)

开发旧库演练使用独立 PostgreSQL 和 Redis AOF 卷，保留实际旧 Ledger 镜像 ID、库和 AOF 的配套备份。在维护窗口切断推理入口与 Java 预算管理写入，等旧进程完成在途请求及费用回放。按调用 ID 从独立预期核对费用、收据、Key 累计和预算，确认旧 Redis 的 `daswork:session:uncommitted-fees:v1` 已空并正常停止旧进程。排空有差异时，保留旧镜像排障并复核，交接命令不会接管旧回放。

保持入口关闭，在私有部署配置改用本轮原生 Proxy 候选镜像。保留同一存储与现有 Key、salt 和密钥。先采集只读快照，核对各表的记录数和摘要以及当期上海月度消费，再用该快照执行交接。

```bash
./daswork compose stop litellm
./daswork migrate --native-ledger-cutover upgrade > /path/to/drained.json
./daswork migrate --native-ledger-cutover upgrade /path/to/drained.json
./daswork up
```

交接要求旧回放与原生费用缓冲均为空，并检查 Redis AOF 状态。迁移使用 Java 管理的 Organization、User、部门 Tag 及其当前上海月度预算，将旧月窗的消费写入原生主体累计。旧 Ledger 仍使用历史重置点时，交接在同一事务内将其推进到下个上海月初，确保候选启动时保留已导入的本月余额。快照记录预算绑定、当前月份和消费摘要，以及逐笔费用、旧收据、四类日报和会话 Key 累计的计数与摘要。已有预算额度、Key 累计、日志、收据和日报保持在各自原表。Redis 只清理这些主体的消费缓存，等待 AOF 确认。失败时保持入口关闭，按报错复核后重试；原快照一致时重复执行只会得到相同金额。启动后用两个原 Key 各完成一次调用，对照独立供应商发送与持久化结果，再开放入口。

回切同样先停新入口，等待原生 Proxy 排空并正常退出。升级和回切均保留已正常退出的原写入容器供命令检查，核对快照后再由 Compose 替换容器。在私有配置仍选原生候选时，将命令中的 `upgrade` 换为 `rollback`，使用回切前新采集、已核对的快照，再切回原 Ledger 镜像。回切把当前原生主体累计写回同一上海月窗，继续使用已排空的 Redis。历史 AOF 只用于隔离恢复验证，使用实际旧镜像在副本上复放已结算的旧费用并核对收据去重。每次交接的快照及应用均在同一上海月份内完成，窗口切换后重新对账。回切须等候选完成当月的原生预算重置。

### Tag 预算补丁的存量切换

先构建并选择[带 Tag 预算补丁的策略镜像](../../management/litellm-runtime/README.md#构建可选的-tag-预算候选)，保留旧镜像的摘要。全新原生库在 `up` 初始化时创建待写费用表。存量库需要维护窗口，继续使用原 PostgreSQL 与启用 AOF 的协调 Redis。备份后暂停新推理和预算管理写入，再停止 LiteLLM，保留存储服务。

```bash
./daswork compose stop litellm
./daswork migrate --native-tag-budget /path/to/verified-drain.json
./daswork up
```

排空核对文件以所有具备 `budget_reset_at` 的原生 Tag 名为键，每项包含 `budgetId`、带时区的 `resetAt` 和数值 `spend`。从已完成请求、实际结算记录及其周期核对消费。旧进程退出、队列为空仍可能发生写入失败，需要单独核对入账。程序逐项比对 PostgreSQL、已有 Redis 余额和周期，并在 Redis 确认 AOF 后允许策略镜像启动。现有余额和 TTL 原样保留。已有独立金额证据、Redis 余额键缺失时，首次预算读取从 PostgreSQL 恢复。发现余额或周期冲突时先核对差异，修正证据后重试维护命令。全新库若在 Prisma 建表后中断，可用同一维护命令恢复。确认库中没有具备周期的 Tag 时，核对文件使用 `{}`。

回滚时先暂停推理和预算写入，停止候选，按当期已结算费用重新生成核对文件。保持配置选中候选镜像，执行 `./daswork migrate --native-tag-budget --rollback /path/to/verified-drain.json`。若 PostgreSQL 或 Redis 还有待写费用或待确认周期，先恢复候选完成写入，再重复排空核对。回滚维护成功后切回旧镜像并运行 `./daswork up`。回滚撤销 Redis 周期标记，将候选 schema 标记为待初始化，并保留消费和待写费用表。再次升级需要重新核对旧镜像运行期间的费用和周期。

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

业务部门仍由 Java 管理，LiteLLM 管理接口不对外开放。确认网关 Team 不再使用后，如需清理，使用原生 `/team/delete`，保留对应 Tag 和预算。运行期间不要绕过 Java 删除托管部门 Tag 或变更其归属，会话 Key 改绑依赖 Java 查到的部门归属。

## 验证

快速部署检查（约数秒，无模型付费请求）：

```bash
python3 -m unittest discover -s deployments/daswork/tests -v
DASWORK_COMPOSE_TEST=1 python3 -m unittest discover -s deployments/daswork/tests -v
./deployments/daswork/daswork smoke
```

`smoke` 检查七服务健康，并直连配置的管理监听地址和推理 HTTPS 地址。管理首页和状态 API 必须直接返回 `200`，公网管理入口必须对内部 Hook 返回 `404`。两条 Responses 路由对无 Key 请求返回 `401`，实际 Hook 客户端通过单向 HTTPS 得到 Java 的未知会话拒绝。推理 URL 使用标准端口 443 时省略端口号，使用其他端口时填写无前导零的十进制端口。模型和许可的业务验收单独进行。

固定日期策略镜像会为这两条无 Key 的 Responses 请求各写一条失败日志，费用和 token 均为零。存量切换核对时，可按原请求逐条比对历史记录，并单独核对本轮冒烟产生的失败日志。[存量副本演练](../../docs/specs/litellm-a04-implementation-plan.md)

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

在目标机 `deployments/daswork` 目录执行，沿用切换时选定的 `DASWORK_ENV_FILE`。在同一维护窗口留存 `smoke` 和下列只读检查的输出。先核对七个服务的实际镜像 ID 是否与交付清单一致、健康状态是否均为 `healthy`，以及后端运行环境是否为 Java 21。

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

### Tag 预算候选就绪核验

仅在本次切换选用 Tag 预算候选时执行。先按上节核对运行中的镜像 ID 和协调 Redis，再从该 LiteLLM 容器核对安装清单，并用它实际配置的 PostgreSQL 连接读取待写费用表的版本标记。两步都须成功，标记末尾应为 `:ready`。普通固定镜像的健康状态不证明跨月迟到费用保护已启用。

```bash
(
  set -eu
  ./daswork compose exec -T litellm python -B /app/daswork/verify-runtime.py \
    --require-patch --expected-tag-budget daswork-native-tag-budget-recovery-v1
  ./daswork compose exec -T litellm python -B - <<'PY'
from daswork_native_policy.tag_budget import open_database, require_schema, schema_bundle

bundle = schema_bundle()
if bundle is None:
    raise SystemExit('Tag budget bundle is missing')
with open_database() as db:
    db.execute('SET TRANSACTION READ ONLY')
    require_schema(db, bundle[1], ready=True)
print(bundle[1] + ':ready')
PY
)
```

缺表、版本不符或只有初始化标记时，本检查失败。回到[维护步骤](#tag-预算补丁的存量切换)核对选定镜像和排空证据。就绪标记只证明候选安装及初始化相符；月界调度和迟到费用仍需在该构建上单独验收。[本机只读复验](../../management/testing/results/litellm-a04-single-instance-20261111/a0411145/result.json)

### 隔离环境验证

隔离验收使用独立项目、回环端口、证书和卷。等待目标服务健康后，从源容器网络命名空间向目标容器 IP 做限时 TCP 探测。对双网 Redis 使用各自网络地址。

| 来源 | 应能连接 | 应无法连接 |
| --- | --- | --- |
| Nginx | Java `8080`、LiteLLM `4000`、Java Hook `9444` | 两套 PostgreSQL、两个 Redis |
| Java | 业务 PostgreSQL、共享 Redis、交付 Redis | LiteLLM PostgreSQL |
| LiteLLM | LiteLLM PostgreSQL、共享 Redis、Java Hook `9444` | 业务 PostgreSQL、交付 Redis |

核对 LiteLLM 的默认路由经 `default`，Java 的数据网地址未监听 `9444`。分别检查 `9444` 拒绝其他路由和 `9443` 拒绝无客户端证书的连接。

隔离轮 `a04110f7` 在默认产品镜像上实测上述网络矩阵。另核对推理入口拒绝编码和归一化路径，管理入口拒绝转发内部 Hook，及客户端证书、服务端主机名和 CA 校验。[逐项结果](../../management/testing/results/litellm-a04-single-instance-20261111/deployment-network/a04110f7/result.json)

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

预算场景复用产品 `native.yaml` 和 Redis 库 2。在同一命令中设置 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_RECOVERY`，可验证真实 Desktop 调零、恢复额度、原生 Redis 网络故障和原对话恢复。设置 `BUDGET_CONCURRENCY` 可用两个员工实际签发的 Key 验证单实例共同祖先额度和兄弟部门隔离。

复验隔离跨月时，先从仓库根目录运行 `python3 management/testing/prepare-native-calendar-clock.py --output "$clock_dir"`，其中 `clock_dir` 指向尚未创建的专用临时目录。将该目录设为 `MANAGEMENT_NATIVE_CALENDAR_CLOCK_ROOT`，并在同一命令增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_SCHEDULE`、`MANAGEMENT_NATIVE_BUDGET_CYCLE=true`、`MANAGEMENT_NATIVE_CALENDAR=true` 和 `MANAGEMENT_NATIVE_CALENDAR_SCENARIO=SCHEDULED_BUDGET_CYCLE`。隔离服务以固定偏移运行约 10 分钟，使用固定容器身份使原生错峰落在月界附近。测试只读观察原生调度器、PostgreSQL 和 Redis 库 2，核对跨月费用落账及下一次实际请求的共享预算。正式部署的自然月另行验收。

如果本轮隔离候选修改了原生 `reset_budget_job.py`，使用候选的实际镜像 ID，并把构建使用的该源码 SHA-256 传给 `MANAGEMENT_NATIVE_CALENDAR_RESET_SOURCE_SHA256`。启动时核对镜像内源码，并将核对值写入调度证据。默认使用固定版源码哈希。此变量适用于自动调度观察，固定版重置间隙探针继续校验原源码。

验证可选 Tag 预算产品镜像时，预算场景使用该策略镜像的实际 ID。调岗、并发、恢复及停止场景的协调 Redis 启用 AOF，跨月场景设置 `MANAGEMENT_NATIVE_CALENDAR_REDIS_APPENDONLY=yes`。夹具在独立原生库执行 Prisma 初始化后，识别镜像随附的 Tag 预算清单，调用产品 `tag_budget upgrade` 维护命令，核对没有存量 Tag 周期并准备 schema。保持 `MANAGEMENT_NATIVE_TAG_BUDGET_PENDING_SCHEMA_TEST` 未设置。

验证使用 PostgreSQL 待写队列的临时候选时，使用包含 `/app/daswork-a04-test/tag-budget-pending.sql` 的隔离候选镜像，并设置 `MANAGEMENT_NATIVE_TAG_BUDGET_PENDING_SCHEMA_TEST=true`。跨月会话夹具在启动前将该 SQL 应用于独立测试库。镜像、SQL 和测试命令见[本轮证据](../../management/testing/results/litellm-a04-single-instance-20261111/summary.json)中的 `BUDGET_SCHEDULE_PERIOD_PUBLICATION_CANDIDATE`。

在上述跨月命令另设 `MANAGEMENT_NATIVE_BUDGET_PRECOMMIT=true`，可观察跨月迟到费用写入部门预算计数前的准入。该变体通过 Java 调整隔离部门额度，使用合成上游报告一笔高于该额度的迟到费用。测试在专用 PostgreSQL 中临时锁住 Tag 表写入，核实实际 writer 等待提交时发出的 Desktop 请求，再释放锁并发送同一额度下的对照请求。结果记录实际原生响应、合成上游调用次数、Redis 和 PostgreSQL 计数。

在上述提交前变体另设 `MANAGEMENT_NATIVE_BUDGET_STALE_REDIS=true`，可在提交后降低专用 Redis 库 2 的一个部门计数，检查实际 Desktop 请求是否按 PostgreSQL 已结算费用修正计数并拒绝超限，祖先计数作对照。另一次单独运行可改设 `MANAGEMENT_NATIVE_BUDGET_RESET_GAP=true`。隔离夹具在原生重置提交后暂缓缓存清除，释放在途请求并观察旧 Redis 键结算后，再恢复原生清除并检查下一请求。两个开关只用于隔离测试。

设置 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_CANCELLATION` 可复验单实例 Desktop 停止后的预算预占。两个对话使用同一原 Key 并保持流式请求。停止其中一条后，夹具记录原生流收尾、部分计费结果和预占状态。两流结束后，只读核对各自入账、Redis 部门计数和到期时间，再验证两条原对话继续、冷恢复与实际退出清理。固定日期镜像和可选 Tag 预算产品镜像的 30 秒释放断言均失败，所选预占留在部门计数中直至 Redis 键自然过期，见 [A04 验收计划](../../docs/specs/litellm-a04-implementation-plan.md)。

复验晚到 Key、撤权与恢复、连续授权、签发回包超时和退出清理时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=KEY_DELIVERY_RACE`。此场景调用 Java 桌面 API 和固定镜像的 TLS Responses 路由，暂停旧授权结果的提交以验证过期结果被丢弃，并以合成上游核对撤权和恢复前后的调用次数。

复验 Key 交付的三个进程中断点时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=KEY_DELIVERY_CRASH`。此场景通过仅绑定回环地址的临时 JVM 调试端口暂停请求线程，终止并重启隔离 Java 容器，核对原登录、Key 身份和期限、重复交付、当前授权及退出清理。

复验部署重建导致交付副本丢失时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=KEY_DELIVERY_CUTOVER`。场景使用固定 Runtime 和与工作区策略源码一致的镜像，在隔离项目内保留三份持久卷与本机访问端口，重建全部七个服务。真实 Desktop 验证已领取 Key 的原对话继续，另一个会话验证待领取副本丢失、原期限、重复交付、注销和显式重新登录。许可和上游使用隔离夹具。

复验本机 macOS 应用包时，在同一场景设置 `MANAGEMENT_NATIVE_PACKAGED_EXECUTABLE` 为本次 `DasWork.app/Contents/MacOS/DasWork` 的绝对路径。夹具为 Java 桌面接口提供仅绑定回环的 HTTPS 入口，并只向本轮应用进程提供临时 CA。结果记录实际启动的可执行文件、ASAR 和凭据 helper 的 SHA-256。公开发布仍需对应发布包的签名、Native Pipe 身份校验和独立来源审查证据。

复验 Team 写入超时、断链、原对话续发和管理员显式重试时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=TEAM_TRANSPORT`。此场景在原生写入成功后注入两种 TLS 回包故障，并核对写入次数、页面反馈和原 Key。

复验调岗前后新旧祖先部门的费用归属和预算拦截时，增加 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_ATTRIBUTION`、`MANAGEMENT_NATIVE_SESSION_ACCESS=true` 和 `MANAGEMENT_NATIVE_SESSION_BUDGET=true`。此场景使用两个实际桌面客户端，核对原生费用记录、超限后零上游调用，以及两个原 Key 的退出清理。

2026-11-09 的 mTLS 负载对照属于历史验证。三轮各发送 24 次上游请求，会话检查依次为 24、48、24 次。[实施进展与数据](../../docs/adr/2026-11-08-litellm-runtime-simplification-proposal.md#2026-11-09-实施进展)

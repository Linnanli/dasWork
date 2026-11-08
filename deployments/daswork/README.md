# DasWork 单机部署

这是当前系统唯一的产品部署入口。默认运行管理后端、管理前端、**单个 LiteLLM** 和四个必要存储服务。Desktop 独立安装，聊天仍由 Codex app server 执行。

| 服务 | 职责 | 持久化／宿主端口 |
| --- | --- | --- |
| frontend | 管理页面与 `/api` 反向代理 | `127.0.0.1:8002` |
| backend | 企业账号、组织授权、管理 API、Hook mTLS | 无宿主端口；数据库保存业务状态 |
| postgres | 管理数据库及版本迁移历史 | 当前项目独立卷 |
| redis | 管理会话、缓存及 LiteLLM 原生预算协调 | 当前项目独立卷；管理库 0、原生协调库 2 |
| delivery-redis | 一次性交付临时副本 | 内存，重建即清空，无持久卷 |
| litellm | LiteLLM 管理与推理、原生凭据、Key 和预算 | `127.0.0.1:4000`，严格 TLS，单 worker |
| litellm-postgres | LiteLLM 原生数据库 | 当前项目独立卷 |

HiMarket、WSO2 和专用 k3d 实验环境已退出。旧 management/enterprise 配置、数据库、备份和密钥保留，新入口不会接管它们，也不读取 `management/.env*`。其他项目和通用镜像不属于本入口的清理范围。

LiteLLM 服务名现为 `litellm`、`litellm-postgres`，默认容器名为 `daswork-litellm-1`、`daswork-litellm-postgres-1`。已有部署直接运行 `up`，会移除当前项目的旧服务容器并复用原 `native-postgres-data` 卷；无需重新初始化或构建镜像。卷名保留，避免重命名导致创建空库。

重命名前生成的私有配置和证书仍可通过内部 DNS 别名 `native-management` 连接，新初始化统一使用 `litellm`。待所有旧环境更新管理连接地址和证书 SAN 后可移除该兼容别名；业务配置中的 `native-*` 字段属于既有接口，不随容器改名。

## 启动

需要 Docker Engine/Compose（支持 `!reset`、`!override`，Compose 2.24.4 以上）、Python 3.9 以上、OpenSSL 3、Java 21 的 `keytool`。初始化不需要第三方 Python 包。源码构建需要下载镜像及 Maven/pnpm 依赖。

在仓库根目录执行：

```bash
./deployments/daswork/daswork init
./deployments/daswork/daswork build
./deployments/daswork/daswork up
```

进入 `http://127.0.0.1:8002/admin/setup` 创建首位管理员。新库没有演示账号；初始化只成功一次。

`init` 生成独立随机密码、密钥和一年有效期的本地 CA/证书，已有配置保持不变。配置在 `.local/deployment.env`（0600），证书在 `.local/tls`，均被 Git 忽略。CA 私钥只保存在宿主；后端只挂载 PKCS12，原生服务只挂载自身证书及 Hook 客户端证书。不要提交 `.local` 或公开完整 `docker inspect`／Compose 配置输出。

`up` 只启动已存在的镜像，不构建或拉取镜像。启动顺序为存储、空原生库 schema 初始化、LiteLLM、后端、前端，全部经过健康检查。管理 SQL 只在全新卷首次启动时自动运行。配置默认 `DASWORK_RESTART_POLICY=no`，需要宿主重启后自动恢复时，明确改为 `unless-stopped` 后运行 `up`。

正常部署没有许可模拟、测试上游或测试时钟。`LITELLM_LICENSE` 默认空，服务可启动，但原生企业模型能力仍需真实许可。配置 `ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS` 为实际允许的 Provider 主机后再接入模型。实际许可、Provider 凭据、人民币价格与计费需要分别验收。

原生预算协调通过 `native.yaml` 的 `general_settings.coordination_redis` 连接现有 `redis`，密码引用由 Compose 注入，未新增 Redis 服务。2026-11-07 本轮补齐该接线并通过固定镜像隔离检查；常驻容器未重启／重建，新环境引用尚未应用。实际配置状态、最小验证及后续维护边界见[单实例收口](../../docs/specs/litellm-single-instance-closeout-20261107.md)。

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

只检查配置可运行 `./daswork compose config --quiet`；`compose exec` 留作显式容器内维护。不要使用全局 `docker system prune` 或删除旧卷解决问题。

备份至少包括三个持久卷、私有配置、TLS 和对应镜像版本。交付 Redis 不备份。管理员恢复保持既有 sudo、交互终端和 Java OS 身份校验：

```bash
sudo ./daswork recover-admin --account admin.login
```

恢复需要宿主 Java 21 和与部署一致的 `management/scripts/enterprise-admin.jar` 或当前构建 JAR。入口仅在恢复期间把三个管理存储端口临时映射到本机随机端口，调用原恢复 CLI，结束后撤销映射；不向普通产品开放数据库端口。中断后可运行 `up` 恢复正常端口定义。

## 单机服务器

服务定义可原样部署到一台服务器：交付仓库中的部署目录、管理数据库迁移及应用镜像，在目标机独立执行 `init`，设置实际镜像引用后运行 `up`；启动不要求服务器安装 Maven/pnpm。可通过镜像仓库的固定 digest 或 `docker save/load` 交付本机已构建的镜像，保留构建记录。

默认只监听回环地址，跨机器访问需要配置 HTTPS 入口或安全隧道，以及 Desktop 可达的 `ENTERPRISE_NATIVE_INFERENCE_BASE_URL`。使用公网域名时，为网关替换带正确 SAN 的证书，并同步 Java trust store/pin 与 Desktop 的 CA 信任；不要通过禁用证书校验解决连接。管理页 HTTPS 由入口反向代理负责。当前本机证书只适用于 localhost/127.0.0.1 和内部服务名；复制已有环境时须校正配置中的 TLS 绝对路径。

## 验证

快速部署检查（约数秒，无模型付费请求）：

```bash
python3 -m unittest discover -s deployments/daswork/tests -v
DASWORK_COMPOSE_TEST=1 python3 -m unittest discover -s deployments/daswork/tests -v
./deployments/daswork/daswork smoke
```

`smoke` 检查七服务健康、网页/API、严格 TLS，并由实际 Hook 客户端通过物理 mTLS 验证未知会话被拒绝。它不创建管理员或模型，不把未配置许可计为模型可用。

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

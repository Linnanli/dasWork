# DasWork 企业管理项目

2026-11-03 新增可选的[企业后端原生接入入口](docs/enterprise-native-deployment.md)：显式 profile/Compose 覆盖接通既有管理 API、会话 Key、Hook mTLS 和部署证明文件配置。交付及本机配置验收见[本批记录](../docs/specs/litellm-mig11-native-deployment-wiring-development-20261103.md)；未启动或切换共享部署，不能据此宣称原生服务、正式许可/CNY 或整链验收完成。

采用官方 React 管理端、RuoYi-Vue-Plus Java 后端和 PostgreSQL。企业 AI 网关目标采用 LiteLLM 企业版原生模型/Provider 凭据管理、Virtual Key、费用记录和预算执行，固定参考 core 1.106.0 + enterprise 0.1.76，Java 保留企业身份/组织授权、任务与薄适配，不再扩展自研计价/金额账本和按模型配置包/容器发布。历史 OSS 决策见 [原生能力 ADR](../docs/adr/2026-10-14-litellm-oss-native-capabilities.md)，职责与产品差异见 [LiteLLM 接入架构](../docs/specs/litellm-integration-architecture.md)。当前按下文原生专用新基线清理；模型检查、激活、生产资格及本方案真实验收仍未完成。桌面推理继续经过 Codex app-server，本轮不执行生产部署或真实 Provider 付费调用。

A04 模型管理的页面参考、原生 API、固定版本与迁移归属见 [LiteLLM A04 功能与接口映射](../docs/specs/litellm-a04-feature-api-mapping.md)。行为合同见 [A04 页面与接口详细设计](../docs/specs/litellm-a04-detailed-design.md)；M1 配置管理已实现并通过隔离联调，在线检查、发布与员工调用按后续阶段实施。

A04 的任务依赖与验收归属见 [A04 实施任务与顺序](../docs/specs/litellm-a04-implementation-plan.md)。2026-10-12 的 M1（T02–T07）历史目标已完成：独立命令摘要、操作/预览、Provider/模型/价格草稿、授权与停用控制、独立加密持久卷、恢复与孤儿核对，以及 `/admin/models` 三页签和真实 API。当时新增迁移为 V008–V015。完整后端回归通过 126 项单元（另有 1 项原有跳过）与 122 项真实集成；前端 24 项单元、类型/lint/生产构建通过，65 项 API/浏览器用例分批去重后全部覆盖通过，含两层轮换、备份恢复、宿主启动和 W02 回归。构建、各批证据及范围保存在 [M1 交付记录](releases/enterprise-ai-m1-20261012.json)，不改记为当前原生新基线或原生秘密/费用链已通过。现有部署实例未升级；在线检查、激活及真实 dispatch 依赖调整后的 T08–T13/X01–X03，控制事件继续保留真实待处理状态。

当前基础栈为 React 19、TypeScript、Umi 4、Ant Design 6；Java 21、Spring Boot 4.1、MyBatis-Plus、Sa-Token；本地部署使用 PostgreSQL 17 和 Redis 7.4。

## 项目结构与来源

- `frontend/`：官方 `plus-ui` 的 `6.X-React` 分支，包含登录、用户、组织、角色、菜单、文件和日志等管理页面。
- `backend/`：RuoYi-Vue-Plus `v6.0.0`，保留上游完整工程源码；应用入口默认使用 `management` 配置和 PostgreSQL 驱动。
- `database/`：新开发数据库的初始化覆盖；上游 SQL 原件保留。
- `compose.yml`：PostgreSQL、Redis、Java 后端和 React 静态前端的本地部署。
- `upstream.json`：来源、固定提交和选型记录。两端版本号均为 6.0.0，前端含后续分支修复；接口兼容仍需真实联测。

后端应用入口不引入上游 Snail-AI、MCP、Demo、工作流和任务模块；对应源码仍保留。开发代码生成器保留。账号、组织、权限、Excel、OSS、日志、Redis 等基础继续复用。文件上传须先配置实际 S3 对象存储；本次没有部署对象存储。

上游 `application-dev.yml` 和 `application-prod.yml` 作为参考原件保留；本项目运行时统一使用 `management` 配置，生产配置在正式部署阶段另行完善。

上游说明见 `backend/UPSTREAM-README.md` 和 `frontend/UPSTREAM-README.md`。后端 MIT 许可保留于 `backend/LICENSE`，前端许可与来源见 `THIRD-PARTY-NOTICES.md`。

## 使用 Docker 启动

需要已运行的 Docker Engine / Docker Desktop 和 Compose v2。在本目录执行：

```bash
./scripts/init-env.sh
docker compose up -d --build
docker compose logs -f backend
```

管理端：`http://127.0.0.1:8000`。后端：`http://127.0.0.1:8080`。PostgreSQL 本机端口 15432；Redis 16379。端口只绑定本机回环地址。这是开发环境，尚非生产交付配置。

如端口已被其他服务占用，修改 `.env` 的 `MANAGEMENT_PORT` 后重新执行 `docker compose up -d`。当前工作区因 Nacos 占用 8080，已将本地后端映射改为 18080，管理端仍为 8000；容器内部后端和 Nginx 代理仍使用 8080。本机前端开发时可运行 `MANAGEMENT_BACKEND_URL=http://127.0.0.1:18080 pnpm dev` 来匹配该端口。

旧开发部署保留上游演示账号 `admin / admin123`，仅用于模板验证。企业业务使用下述独立部署，不共用账号、数据库或 Redis。企业空库没有演示账号和示例组织，首位管理员由 `/admin/setup` 网页创建；初始化只成功一次，完成后入口关闭，不增加初始化口令。

停止且保留数据库：`docker compose down`。初始化脚本只在全新数据卷运行；已有数据库须显式执行迁移，不会通过重启自动升级。不要删除数据卷来升级数据库。

## 企业管理业务部署（W02）

```sh
bash scripts/init-enterprise-env.sh
bash scripts/enterprise-compose.sh up -d --build
```

网页默认 `http://127.0.0.1:8002`，后端 18081，PostgreSQL 15433，会话 Redis 16380。版本化迁移、私有配置、容量验证和本机管理员恢复步骤见 [企业部署说明](database/enterprise/README.md)。旧开发部署不会自动转换成企业部署；迁移器拒绝未纳入版本管理的已有数据库。

已增加 `/enterprise/*` 业务服务与 `/admin/*` 页面：一次初始化、三种固定角色、独立管理范围、账号状态和版本校验、个人密码设置、单次凭据交付、组织人员详情和 XLSX 逐行导入（允许部分成功）。企业模式保留原模板菜单及字典、参数、岗位、公告、日志、在线用户、缓存、文件配置和代码生成等服务，企业管理员通过企业会话使用。人员、部门、角色写入统一走企业业务服务，命令结果及成功审计同事务提交。

企业页面沿用原 RuoYi 的 `BasicLayout`、导航、主题、页签及原用户、部门页面和完整表单。原搜索、导出、岗位、资料字段与快捷操作接入企业接口；详情与列表共用原用户表单。启用开关打开确认弹窗，删除为带版本与审计的逻辑删除，重置密码进入一次性凭据交付，角色使用固定三角色与独立范围。恢复原个人中心及正常会话自主改密。旧绕过业务校验的写入口仍关闭。导入按文件顺序逐行校验保存，错误行不影响成功行，批次及行结果可查询、重试不重复建号。企业会话受当前状态、认证版本和超时约束；SSE 使用请求头，不在 URL 传令牌。逐项保留、适配及未接入范围见[功能与验收说明](verification/README.md)。

V004 只补回固定上游版本的菜单，不覆盖现有菜单、不补演示账号或组织。未配置的对象存储仍须先配置；当前未编入或未启用的 AI、Demo、工作流、任务调度及 Admin 监控保留入口并明确显示未启用，不返回模拟结果。菜单及权限验证见 [功能与验收说明](verification/README.md)。

自动化回归使用 JUnit 5、Testcontainers 和项目内 Playwright Test，环境、测试数据和报告由框架管理，并接入 GitHub Actions。运行命令、报告和旧脚本迁移对应关系见 [测试说明](testing/README.md)。

导入默认关闭，须配置并实际验证容量后开启。W02 的一次性交付副本加密暂存于独立、不持久化的 Redis，普通结果、日志和审计不含密码或重置码。Provider 凭据使用 LiteLLM 原生管理；历史凭据卷不再挂载。接口约定见 [企业接口合同](enterprise-contract.md)；测试使用单独的验收数据库，不清空旧开发库。

## LiteLLM 原生接入与新安装基线

新分支 `codex/litellm-native-integration` 删除了 Java 自建计价/预算账本、Provider 加密卷和按模型配置包/容器的执行实现，以及延期 A11 的正文保存、容量预留与读取接口。原生凭据、模型配置、成本与预算继续使用显式 `LITELLM_NATIVE_V1` 合同和 LiteLLM 原生 API；共享模型身份、展示信息、原生版本查询与价格来源元数据继续保留，不承担模型调用和金额结算。

当前分支只保留原生凭据元数据、引用保护、命令回执和原生操作合同；凭据摘要与影响预览使用本地原生记录，写入 ACK 不代表运行采用成功。旧凭据、映射、`PRICE_V1` 价格写接口和 `secrets-*` 运维命令已移除。`/capabilities` 的旧 `readiness.credentialReady` 固定为 false，当前凭据输入状态见 `nativeCredentials`。

新安装保留通用 V001–V008，并使用 V009 原生专用基线；迁移器在 DDL 前拒绝旧 AI 历史、未知版本和校验冲突，不提供旧 AI 数据转换。旧开发数据库需显式重建，本次源码变更不会删除现存数据库、卷、备份或密钥。Compose 不再挂载旧 Provider 凭据卷；完整旧实现及迁移文件仍在 Git 历史中。统一工作台、Goal、后续输入、技能与插件链路继续保留；尚未接通的模型检查、激活和资格门禁仍拒绝。拆分范围、保留项及验证见[分支拆分记录](../docs/specs/litellm-native-branch-extraction.md)。

## 本机开发

需要 Java 21、Node.js >= 20.19、pnpm 10.34.5；后端自带 Maven Wrapper。

从 `backend/` 根目录运行 Maven；`.mvn/maven.config` 自动加载项目级 `.mvn/settings.xml`，本机与 Docker 都使用 Maven Central，不依赖临时文件或用户全局镜像配置。Docker 使用 BuildKit 缓存 Maven 依赖，失败后重试可复用已下载内容。PostgreSQL 工程已排除多数据源组件传递引入的 Oracle UCP 依赖。

```bash
./scripts/init-env.sh
docker compose up -d postgres redis
set -a
. ./.env
set +a
cd backend
./mvnw -Pdev -pl ruoyi-admin -am -DskipTests package
java -jar ruoyi-admin/target/ruoyi-admin.jar --spring.profiles.active=management
```

另开终端：

```bash
cd management/frontend
pnpm install --frozen-lockfile
pnpm dev
```

前端 `/api` 开发代理默认指向 `http://127.0.0.1:8080`，可用 `MANAGEMENT_BACKEND_URL` 覆盖。前后端一致关闭上游自定义报文加密；交付环境须配置 HTTPS。敏感凭据只放 `.env` 或部署秘密存储，不填入 `VITE_*` 变量。

登录页默认隐藏注册及第三方登录入口，不自动填入演示密码。前端入口开关只控制显示；注册已由数据库配置关闭，PC 客户端的服务端登录授权类型仅保留 `password`。后续启用其他方式须同时完成服务端配置及对应业务验证。

## 验证

```bash
cd management/frontend
pnpm lint
pnpm test:typecheck
pnpm test:unit
pnpm build:prod
```

```bash
cd management/backend
./mvnw -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dmaven.test.skip=false -DskipTests=false verify
```

运行集成验证时确认：验证码与登录、账号与部门查询、角色与菜单权限、数据范围、消息推送、PostgreSQL 初始化和恢复。详细已执行结果见 `verification/README.md`。Compose 构建跳过单元测试，不替代 `verify`。

## 后续开发范围

桌面企业登录、授权目录及统一工作台已接线，后续按 `../docs/product/v1.0/prd.md` 和研发交接附件推进原生模型检查/激活、实际成本与采用核验、生产资格及正式企业预算/费用验收。原 D02 的部门层级、周期、币种及 UNKNOWN 等差异先验证原生覆盖，再明确产品边界，不用 Java 重写预算补齐。受限业务 Key 的同次 Main/Java/LiteLLM 正向链、上游停止及最终费用仍需独立验收；缺少能力的管理操作继续明确禁用或拒绝。现有 React 原型保留在 `../prototypes/prd-v1/`，不能把合成数据直接当生产实现。

LiteLLM 是模型/凭据/费用/预算的原生执行与存储所有者，Java PG 是身份、组织授权、业务命令/任务和执行元数据的权威；A11 正文可靠链继续延期。Redis 在两侧按各自原生缓存、预算预占或受控交付用途配置，不能跨用途混用。下图为目标职责，完整受管推理和实际企业预算/费用链尚未验收；桌面推理仍由 Codex app server 执行。

```mermaid
flowchart LR
  Browser[React 管理端] --> Proxy[Nginx /api 代理]
  Proxy --> Java[RuoYi-Vue-Plus Java 后端]
  Java --> PG[(PostgreSQL)]
  Java --> Redis[(Redis)]
  Desktop[Electron Main] --> Server[Codex app server]
  Java -->|私有管理 API| Gateway[LiteLLM 企业版]
  Server -->|受管模型请求| Gateway
  Gateway --> NativeDB[(LiteLLM DB 与 Redis)]
  Gateway --> Provider[模型 Provider]
```

已有工程和历史隔离证据按各自范围保留；图中的原生管理、费用/预算与真实受管推理必须按新方案完成后才能标记通过。

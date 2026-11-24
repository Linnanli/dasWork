# LiteLLM 原生 Proxy 接入 daswork_enterprise 执行计划

本计划定义原生 Proxy 的接入范围、镜像冻结和等价替换验收。当前候选和已验证项见运行记录。 [接入验证记录](../../management/litellm-runtime/native-integration-verification.md#本次改造验证)

## 1 目标与职责

原生 LiteLLM Proxy 负责主应用、生命周期、路由和通用鉴权。`daswork_enterprise` 独立实现 dasWork 实际使用的企业能力。Java 负责人员、组织、授权和会话生命周期，Desktop 保持现有入口。

完整上游 `enterprise/` 保留在源码树。产品镜像独立于上游企业实现，`LITELLM_LICENSE` 留空。第 1.1 节的接入原则适用于本次接入和后续升级。第 1.2 节记录本轮改造的具体决定。 [产品合同与例外](litellm-enterprise-behavior-parity-execution-plan.md#13-差异决定)

### 1.1 `daswork_enterprise` 接入 LiteLLM 的原则

1. **等价替换。** `daswork_enterprise` 只替换产品实际使用的上游 Enterprise 能力。在相同输入、调用方角色和故障条件下，响应、业务权限和持久化结果应与上游一致。
2. **核心改动最小化。** 企业能力由 `daswork_enterprise` 实现，通用行为沿用 LiteLLM 原生语义。LiteLLM 核心的接入改动仅限于选择替换实现所必需的部分。

### 1.2 本次改造决策

- **部门 Tag 归属。** 开通时按 Java 部门映射同步企业归属，内部开通接口不转移已有归属。签发时 LiteLLM 在写入事务内核对已有归属；改绑时 Java 先回读并核对目标祖先 Tags，LiteLLM 保留 Key、组织、Team 和成员关系的事务校验。更新部署时先更新 Java 或同时切换，不能让新版 LiteLLM 提前接收旧 Java 的改绑请求。
- **部门清理。** 需要清理网关 Team 时走原生 `/team/delete`，不连带删除 Tag 或预算。业务部门删除流程不变，不新增自动清理或专用 Tag 删除规则。LiteLLM 管理接口不对外开放，Java 不提供部门 Tag 删除或转绑；运行期间不绕过 Java 变更托管部门 Tag，也不直接写数据库。Java 改绑前的归属校验以此为前提。
- **账务写入。** 由 LiteLLM 原生 writer 统一记账。Java 按原生时序查询，允许明细和汇总在不同时间可见。
- **管理和查询。** Java 现有适配器直接调用 LiteLLM 原生接口。确认租户范围、字段和分页满足产品要求后，移除对应的自研接口覆盖。
- **鉴权。** 本轮沿用现有会话准入、发送前撤权、缓存交付复核，以及角色和租户权限检查。

## 2 开发起点和比较基线

| 对象 | 用途 |
| --- | --- |
| 上游 `v1.109.1`，`6c4ead4fc064d14e36b0c69d6795acc130c866bf` | 独立验证环境中的完整参考，用于原生及适用的企业行为对照。 |
| 主仓 `8b304fa46`，`litellm/` 树 `d44eb4226d2b6b252151b35aa41f14ecaac134b2` | 与上游源码树一致，用于度量新增核心和构建改动。 |
| 批准开源快照 `b2bae43fdefdeab4ac7aae08dba402dbd9dddff7` | 独立实现输入和关闭态行为对照。快照的 `litellm/` 对应主仓 `litellm/litellm/`。 |
| 产品检查点 `751b04f2e` | 已恢复的 `daswork_enterprise/` 及既有测试来源。 |

旧 27 个差异文件的清单用于查找调用方、接点和用例。独立实现使用批准的开源输入和已审核的规格，企业源码调研留在验证侧。 [历史接点清单](litellm-enterprise-core-wiring-inventory.md) · [独立调研规则](litellm-enterprise-behavior-parity-execution-plan.md#56-两次不一致后的源码调研)

每批先从迁移前记录查找已验证的接线、用例和证据，首批优先检查 Key 列表、签发、原地更新、缓存失效及 Responses。核对补丁来源、Git blob 和当前原生接点后，在恢复后的基线上复用仍适用的最小改动，并复跑对应的定向用例。通用事务、路由和缓存失效优先走原生流程，企业策略留在 `daswork_enterprise`。 [迁移前执行记录](litellm-enterprise-behavior-parity-execution-plan.md#迁移前执行记录) · [补丁复用规则](litellm-enterprise-behavior-parity-execution-plan.md#55-局部验证批量冻结与镜像复用)

### 2.1 开发与构建共用的产品源码

先在现有构建脚本中实现可独立运行的源码导出步骤。在含批准开源快照的隔离 Git 工作树中，以该快照为底，按包内相对路径应用主仓候选相对 `8b304fa46` 在 `litellm/` 下已审核的增删改，包括核心接线、自研包和构建文件。导出时排除上游 `enterprise/` 及 `litellm/proxy/enterprise` 链接。导出规则随候选提交，记录主仓提交、选入的文件和产品树 ID。开发中的未提交改动另记补丁摘要，供只读挂载和复跑。

按 `751b04f2e` 核对并恢复产品打包差异。在 `proxy` 依赖、`tool.uv.sources` 和 workspace 成员中移除上游企业包，将 `daswork_enterprise` 及其 `schema.sql` 纳入 wheel，提交匹配的 `pyproject.toml` 和 `uv.lock`。用 `uv lock --check` 验证锁文件。开发与正式构建使用同一锁文件，均以 `uv sync --frozen` 选择 `--extra proxy --extra extra_proxy --extra proxy-runtime`。 [当前打包配置](../../litellm/pyproject.toml) · [产品 Dockerfile](../../litellm/daswork_enterprise/Dockerfile)

## 3 开发环境与原生启动

开发 Compose 只读挂载第 2.1 节的产品源码，以 `python -m uvicorn litellm.proxy.proxy_server:app` 启动，沿用部署配置中的单 worker、lifespan、端口和 TLS 参数。正式镜像使用同一默认入口。两态均由 `CONFIG_FILE_PATH` 加载配置，`LITELLM_LICENSE` 留空。开启态显式注册本批自研能力，会话准入沿用 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE=LITELLM_SESSION_ADMISSION_V1`。关闭态省略自研注册，走原生初始化。 [部署配置](../../deployments/daswork/compose.yaml) · [候选 Compose](../../management/testing/compose.native-clean-room.yml)

调整启动夹具，用基础镜像 ID 和实际挂载的源码摘要标识开发候选。首批业务请求前，核对服务进程参数、实际加载的模块，以及运行中应用匹配 `POST /v1/responses` 的原生处理函数 `responses_api`。旧镜像的 `daswork_enterprise.app:create_app` 应触发入口检查失败。两态均通过入口检查，确认运行时 `premium_user` 为假且 `/health/readiness` 返回 200 后，再开始业务回归。 [现有入口检查](../../management/frontend/tests/fixtures/native-profile-deployment.ts#L155) · [原生 Responses 路由](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L297)

### 3.1 首批 Key／Responses 回归

**开启态从空库签发会话 Key。** 复用真实 Java、PostgreSQL、Redis 和合成供应商。由 Java 创建并回读组织及其预算、直属和祖先部门的 Tag 与预算、员工和直属 Team，核对主体状态为 `VERIFIED`。配置合成模型及费率并授予员工访问权限。真实会话接口首次签发时先同步 Team 成员的模型权限，再创建 Key，按精确别名回读后交付。 [现有会话用例](../../management/frontend/tests/e2e/desktop-native-session.spec.ts#L326) · [Java 主体接口](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L39) · [首签流程](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyService.java#L42)

首批空库由原生 Proxy 的费用回调及批量写入流程唯一结算，旧 `Ledger` 的写入与回放在该库保持关闭。记录实际注册的费用回调和写入任务。通过产品推理入口验证以下三个场景，等相关待写队列排空、事务提交后读账。 [原生费用回调](../../litellm/litellm/proxy/proxy_server.py#L3267) · [旧应用的账务生命周期](../../litellm/daswork_enterprise/app.py#L153)

1. 用会话 Key 向 `/v1/responses` 发起普通 SSE 请求，收到 `response.completed`，合成供应商只收到一次请求。按调用 ID 查到一条成功费用明细。用固定用量与费率复算金额，核对 Key 累计消费和各适用主体的预算消费均只增加该笔金额一次。
2. 向同一入口发起无凭据请求，验证返回 401，上游发送和推理费用增量均为零。
3. 用原 Key 重复相同输入，先证明命中响应缓存且上游发送次数未增加。经 Java 撤销会话，在原 Key 仍存在且未到期、缓存仍有效时重放。验证响应只含会话拒绝信息，上游发送和推理费用增量均为零。 [现有热缓存撤销用例](../../management/frontend/tests/fixtures/native-profile-logout-rejection.ts)

**关闭态走真实进程。** 用第 3 节的相同命令和关闭配置分别启动候选与批准开源快照。两侧使用相同版本的运行依赖、初始数据和合成模型，各用独立的 PostgreSQL 和 Redis，只初始化原生 schema。

1. 用管理员 Key 从内部管理入口请求 `POST /organization/new`。两侧均因许可关闭返回 403，组织和预算无变化。
2. 经 `/key/generate` 签发普通原生 Key，从推理入口请求 `POST /v1/responses`。核对两侧均成功且各发送一次，比较响应、Key 记录及排空后的费用。

首批退出以真实 HTTP 及持久化结果为准，使用启动配置实际加载的许可状态、Router 和回调。进程内用例继续用于定向排障。记录两态的候选版本、启动命令、脱敏配置差异和结果。 [关闭态 Key 用例](../../litellm/daswork_enterprise/tests/test_native_key_disabled.py) · [关闭态 Responses 用例](../../litellm/daswork_enterprise/tests/test_native_responses_disabled.py)

## 4 按产品调用链接入

优先用原生配置、Hook 和注册机制，其次复用已有企业调用点。确有接入缺口时，核心接线只处理现有接点的实现选择。保留原生鉴权、角色和租户检查，包括使用 `custom_auth` 的路径。Organization 等核心内的许可门槛仅针对已接通且明确启用的自研能力处理。 [原生配置入口](../../litellm/litellm/proxy/proxy_server.py) · [原生 Hook 注册](../../litellm/litellm/proxy/hooks/__init__.py)

| 顺序 | 产品调用链 | 本批退出条件 |
| --- | --- | --- |
| 1 | 主体准备 → 员工会话 Key → `/v1/responses` | 从空库完成 Java 主体读回、成员同步和首签。第 3.1 节的三项开启态场景和真实进程关闭态对照通过。 |
| 2 | 后续管理操作 | 接入 Key 原地更新及其余主体和预算管理操作，核对权限范围、事务回滚和缓存失效。 |
| 3 | 推理和报表 | 补齐其余 JSON、SSE、输入计数、日报及导出场景，核对发送和缓存交付前撤权、费用归属及 Java 读回。 |
| 4 | 开发旧库的账务写入交接 | 停止接收新请求，排空在途和待回放费用，停止旧写入方。核对切换点的预算、历史费用和回执，再由候选接管。验证唯一写入、重复回放去重及适用回切。 |

### 4.1 主 agent 与子 agent 并行分工

- **首批接入**。主 agent 负责产品源码、原生启动、唯一记账方及第 3.1 节回归。子 agent 同步核对首签所需的 Java 主体和成员接口，准备后续推理和报表用例，盘点开发旧库的预算和待回放记录。实现与验证遵循第 2 节的源码和证据边界。
- **后续开发与合入**。首批通过后，子 agent 可在独立 Git 工作树并行实现边界清晰的功能，例如输入计数、日报查询或 CSV 导出，并交付补丁和定向验证结果。主 agent 统一处理共享鉴权、会话撤销、缓存失效和账务写入，审查补丁后按上表批次合入并联验，最后按第 6 节冻结正式镜像。
- **验证调度**。资源隔离且负载较低的独立检查可以限并发运行。共享 Docker 验证环境按顺序调度，性能检查在独占环境运行。账务交接按第 4 批的顺序执行，先排空旧写入方，再切换写入。 [验证调度规则](litellm-enterprise-behavior-parity-execution-plan.md#55-局部验证批量冻结与镜像复用)

## 5 每批定向验证

- 开发时按改动范围运行定向用例和静态检查。触及共享鉴权、结算或恢复逻辑时，补测受影响的入口和故障路径。
- 当前基线缺少 `check-daswork`。从 `751b04f2e:litellm/` 恢复 Makefile 目标、`pyrightconfig.daswork.json`、`scripts/check_daswork_imports.py` 和 `scripts/check_daswork_core_types.py`。冻结前在第 2.1 节的隔离 Git 工作树根执行 `make check-daswork`。用相对批准根的 Git 差异核对检查范围，确保 `litellm/`、`litellm_cli/` 下新增或改动的 Python 文件均已纳入。保存候选树 ID 和退出码。 [历史静态检查与实库验证](litellm-enterprise-behavior-parity-execution-plan.md#6-执行顺序与检查命令)
- 关闭态对照批准开源基线，核对鉴权、响应和副作用。开启态走真实产品入口，验证本批成功路径和有关的拒绝、异常或回滚。按影响核对实际发送、账务持久化和写入方，以及生效配置和持久设置中的上游企业依赖。
- 复用仍适用的固定参考结果和用例，当前候选按本批范围实际运行。只有差异影响本批接线时才提前配对。每批记录候选版本、配置、执行命令、用例结果和证据位置。每处核心补丁在同一记录中注明调用方、原生接点缺口、负责层、改动范围和两态证据。 [局部验证和证据复用](litellm-enterprise-behavior-parity-execution-plan.md#55-局部验证批量冻结与镜像复用)

## 6 架构收口、产品镜像构建与冻结

冻结前完成工具适配。现有构建脚本要求 `HEAD:litellm` 匹配历史 subtree 导入，且会拒绝含上游企业目录的树。改为校验第 2.1 节导出的产品树与指定产品提交一致，保留对构建目录和链接的排除检查。同步更新 Dockerfile 的构建自检和离线审计中的旧工厂导入探针，检查原生 Proxy、自研注册入口、Rust 扩展及包内 `schema.sql`。 [构建脚本](../../management/litellm-runtime/build-clean-room-image.sh) · [镜像审计](../../management/litellm-runtime/verify-clean-room-image.py)

1. 第 3 至 5 节通过后，核对相对 `8b304fa46` 的核心补丁及两态证据，冻结主仓候选和隔离工作树的产品提交。从冻结主仓提交重新导出，核对所得树 ID、产品提交的树 ID 和通过静态检查的树 ID 三者一致。
2. 用 `git archive` 导出该产品提交作为 Docker 构建上下文。镜像标签记录产品提交和树 ID，构建记录关联主仓 SHA、锁文件摘要、目标平台、基础镜像摘要及最终镜像 ID。
3. 按最终镜像 ID 审计各层、wheel 元数据、已安装依赖和离线导入路径，排除上游 `enterprise/`、`litellm/proxy/enterprise` 链接及 `litellm-enterprise`。从镜像内已安装的 `daswork_enterprise` 包读取 `schema.sql`，确认 wheel 交付完整。

用正式镜像自身的默认入口和包内代码复验第 3 节的进程与路由，再核对许可关闭、schema 初始化、TLS、就绪和 Nginx 访问范围。确认旧 `create_app` 和 `NativeManagement` 已退出启动及转发链。该结果计入第 7 节的部署验收，通过后再展开其余用例。

## 7 全量验收

按第 1.1 节的等价替换原则，以 Java、Desktop 的实际调用和正式配置确定验收范围。每项记录调用方、上游接点、输入、调用角色、故障条件、HTTP 状态与响应，以及数据库写入或回滚结果。固定参考使用真实授权的上游 `v1.109.1`。模拟许可只用于排障，缺少真实授权证据的用例标记为待验证。单独记录候选的自研授权方式，逐项对照业务权限。现有会话准入、发送前撤权和缓存交付复核按第 1.2 节的鉴权决策独立回归。

| 产品调用范围 | 验收证据 |
| --- | --- |
| 组织、预算、部门 Tag、员工和 Team 管理 | 按实际管理入口核对创建、读取、更新和拒绝后的数据库结果。部门 Tag 开通时即有 Java 映射的企业归属，Key 签发或改绑写入失败后归属仍可读。 |
| 会话 Key 签发、改绑、查询与撤销 | 对照响应、权限、Key 指纹、期限、绑定和失败副作用。目标祖先 Tag 缺失、未归属或不属于当前组织时，Java 不提交改绑；成功改绑保持原指纹和期限。 |
| 原生 Responses 与账务 | 核对请求发送、成功或拒绝响应、单笔金额、可信部门归属和写入唯一性。费用明细与汇总按原生时序观察，最终持久化结果逐项核对。 |
| 原生用量查询与导出 | 核对实际接口的租户范围、调用权限、字段及分页，比较 Java 读回结果，并复验越权拒绝。 |

同一正式镜像完成适用的两态全量验收，包括黑盒配对、PostgreSQL／Redis 回归、并发故障、独占性能、Java／Desktop 联验及开发旧库演练。原清单用于选取产品调用范围内的用例。执行顺序、源码基线和构建边界以本文为准。 [产品行为清单](litellm-enterprise-behavior-parity-execution-plan.md#4-逐项执行清单) · [最终验收标准](litellm-enterprise-behavior-parity-execution-plan.md#7-收口标准与文档维护)

同一镜像 ID、用例输入一致且结果可核对时，复用该镜像的通过结果。环境或夹具问题只补跑受影响项。开发挂载和迁移前结果用于定向验证及对照。最终结论绑定正式镜像，缺失证据和未解决差异保持开放。

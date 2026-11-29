# LiteLLM 企业能力：实际依赖、迁移取舍与人日

当前开发网关已切到 LiteLLM 1.109.1 社区版。以下内容记录原盘点和授权对照过程。[现行范围及验收](litellm-enterprise-license-free-execution-plan-20261127.md)

2026-11-27 的授权对照使用官方 LiteLLM 1.109.1 企业授权镜像，Java 通过原生 Virtual Key API 管理会话。W5 的发送、重试及缓存交付前会话复核已撤下。已受理请求遵循上游原生行为，撤权后的在途请求见 [Issue #19](https://github.com/Linnanli/dasWork/issues/19)。下文的接线设想、人日和阶段报告均按原盘点口径保留。

2026-11-27 在独立 Compose 项目 `dwvanilla-tddagvmf` 完成当前授权版的 Docker 启动验收。以提交 `5fc717363` 构建的网关镜像 ID 为 `sha256:77e59149a5412c72413d534cf6df034ed3b51978ef98a70d3a1749a1f33341df`，文件层、启动入口和默认命令与官方基础镜像一致。复用已有 Java 和前端镜像，七个服务健康，原生接口确认企业许可生效，管理入口通过检查，两条 Responses 路由均拒绝无 Key 请求。

2026-11-26 历史记录。授权版 1.109.1 候选已在隔离单实例验证员工会话准入、旧库升级和回切。真实 Electron 的登录、流式对话、停止生成和退出撤销已通过。中断时上游仍能写出剩余内容，两笔原生扣费与测试上游随后报告的用量不一致。同请求对照确认，候选与官方 1.109.1 的中断计费一致。主部署仍为已停止的 1.106.0。[桌面中断与费用验收](#真实桌面停止与费用对照) · [部署与回切记录](#授权候选的准入与旧库交接) · [范围及验收口径](litellm-enterprise-rewrite-scope-20261125.md#L5)

同日后续以本地 Docker 镜像为验收范围。该轮结论和脱敏对照数据见[本地 Docker 验收](../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md)。下文各轮记录按各自范围保留。

## 原始结论与起点

- **第二部分优先决策是否独立承接的有两处**：组织创建／查询／更新；会话 Key 签发／更新的**顶层 `tags`**。另有实际创建用户和 Team 时触发的许可证容量检查，应保留官方实现，不是第三个重写项目。11-26 已在官方 v1.109.1 试用授权下跑通两处主路径；在有权使用的部署中优先复用，不为这两处另写接口。确需独立实现、且权利边界明确时，才纳入新子目录。
- **其余必保的是一条业务链，而非更多企业开关**：主体和预算 → 会话 Key → 两个 Responses 入口 → 实际发送或缓存交付前准入 → 预占、结算、日报／明细／CSV。默认复用原生执行链；DasWork 只负责自己的会话、部门树和授权事实。**管理操作审计是可能随正式授权默认开启的副作用**，不能因无人打开审计页面就从验收中删除。
- **推荐按功能复用，预算 32–65 人日；从头做同一范围为 45–89 人日。** 两者都保留原生 Proxy、Prisma、Router 和 writer，不含另列的 Java／客户端产品取舍，也不含等待授权、采购或发布排期。旧分支均不可整包接回。当前不能给出“已与授权原生一致”或“生产已启用”的结论。

### 哪一个版本真的在跑

| 对象 | 本次能确认的事实 | 不可推论 |
| --- | --- | --- |
| 待交付源码 | 当前分支 `codex/litellm-native-baseline`，提交 `8b304fa460678c4fb37c48a66080a3fbc23c939a`；Git `litellm/` 树 `d44eb4226d2b6b252151b35aa41f14ecaac134b2`。[项目声明](../../litellm/pyproject.toml#L3)：LiteLLM `1.109.1`，Proxy Extras `0.4.113`，Enterprise `0.1.82`。 | 工作树另有未跟踪的 `daswork_enterprise/`；不能说上述提交已经提供了新的发行包。 |
| 部署声明／旧运行链 | [Compose](../../deployments/daswork/compose.yaml#L69) 启用 Java `management,enterprise,enterprise-native`，管理和推理地址分开，许可值可配置；[开发构建入口](../../deployments/daswork/compose.dev.yaml#L9) 指向 [native-policy 镜像](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/Dockerfile#L1)。[锁文件](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/runtime-lock.json#L4) 是 `246c0e126b6ef09654af058a9f0cb966ad78c18d`，旧包装器[校验](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/app.py#L50) `1.106.0`／企业包 `0.1.76`。 | 换源码或只改一个部署 tag 不会把 Java、镜像、包装器和数据库一起升级。许可变量存在不等于已授权启用。 |
| 本机运行观测，11-25 | 本地部署配置选中镜像 `sha256:da7f3fbd…`，镜像标签指向 `246c0e12…`、session-admission 和 off-peak-dates 补丁；未见默认项目 `daswork` 的运行中 Proxy。仅见两个测试项目的 Proxy，均为 `unhealthy`：`2ba7fb3c…`（源码 `9a16653c…`）、`a3f3cb7c…`（`66ba390b…`），入口为原生 `proxy_server:app`。观测只读 Compose 标签、镜像 ID、入口和健康状态，未采集凭据。 | 不能据测试容器推断生产版本、生产配置或业务可用；也不能用它们作授权 v1.109.1 的正向对照。 |
| 本机主部署，11-26 | `daswork-litellm-1` 已于 11 月 13 日退出。容器镜像 ID 与本机配置一致，均为 `sha256:da7f3fbdfddb49a688e592841f6d4fdc29846e97ca859ec78f61230750c70551`。从该容器安装元数据读到 LiteLLM `1.106.0`、企业包 `0.1.76`。 | 本轮在另一 Compose 项目验证官方 `1.109.1`。主部署仍处于停止状态。 |
| 实际对外和运行配置 | [Nginx](../../deployments/daswork/inference.nginx.conf#L7) 仅放行 `POST /responses`、`POST /v1/responses`，其他路径 404、已匹配路径的非 POST 为 405，体积限制 20m。[原生配置](../../deployments/daswork/native.yaml#L1)：模型从 DB 配合部署加载，协调 Redis DB 2，用户预算作用于 Team Key，启用预算预占、重置、故障关闭配置，上海时区 00:00，`num_retries: 0`。 | 配置没有 Router `tag_budget_config` 或响应缓存配置；不据此否定历史热缓存用例，也不假定生产一定有缓存、重试或恢复队列。 |

### 第一部分：先解决包的身份，而非复制目录

11-25 盘点时，工作树的 `litellm/daswork_enterprise/` 与 `litellm/enterprise/` 排除 `.DS_Store`、`__pycache__` 后内容相同；[上游包声明](../../litellm/enterprise/pyproject.toml#L2)和当时未跟踪副本的 `pyproject.toml`同名、同版本，均标示 `LicenseRef-Proprietary`。`litellm/litellm/proxy/enterprise` 是指向 `../../enterprise` 的符号链接，不是第三份实现。[上游镜像](../../litellm/Dockerfile#L77)及 [Proxy 注册入口](../../litellm/litellm/proxy/proxy_server.py#L1124)仍消费上游发行／导入结构。

| 原生接触面 | 本轮应承接和验证的行为 | 建议 |
| --- | --- | --- |
| Key 创建时的企业参数 | [原生调用点](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L1573) → [企业包实现](../../litellm/enterprise/litellm_enterprise/proxy/management_endpoints/key_management_endpoints.py#L25)：存在 Team 时用 Team 的组织归属；另有配置成员 Key 时长的分支。两者分别影响 Java 的归属和有效期回读。 | 优先使用有权部署的原生包；验显式组织与 Team 一致／不一致、时长有／无、无 Team 和普通 Key。不把这些副作用误归为第二部分顶层标签。 |
| 企业路由和生命周期 | [路由集合](../../litellm/enterprise/litellm_enterprise/proxy/enterprise_routes.py#L16)不是 Java 所有 `/user/*` 的实现；[原生调度](../../litellm/litellm/proxy/proxy_server.py#L11728)在有 Router 且开启轮询时还可能调用企业包。 | 核对注册、缺可选依赖的行为、启动任务及关闭清理；保留可达副作用，不把“已导入”算作产品依赖。未观察到的整个企业产品面不在本估算内。 |

**当前交付路径。** 企业包随固定摘要的官方镜像提供，通过部署私有配置传入有效许可。授权版镜像仅增加部署标识，Java 沿用上游管理接口。[镜像构建文件](../../deployments/daswork/images/native-licensed.Dockerfile)

## 第二部分：26 项逐项盘点

“在用”指可追到当前产品调用且有旧链路实测，**不是生产流量证明**；“接入”指源码／部署可达；“未见”指在此次 Java、Desktop 和部署入口中未见消费者。下列编号只用于交叉引用；候选源码入口逐项见[原表](litellm-enterprise-rewrite-scope-20261125.md#L20)。未见项保留上游原状、核心零接线、增量开发估算为零，**不是认证其全部行为相同**。

| 编号 | 能力 | 调用、许可条件或生效边界 | 本期处置／工作包 |
| --- | --- | --- | --- |
| A1 | 企业许可证 | [`/user/new`](../../litellm/litellm/proxy/management_endpoints/internal_user_endpoints.py#L565)与 [`/team/new`](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L1779)使用[许可证上限](../../litellm/litellm/proxy/auth/litellm_license.py#L134)。11-26 两版实测中，签名试用许可为 100 席／20 个 Team，刚到上限仍可各创建一个，下一次才拒绝。 [边界与持久化证据](../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.json) | 保留官方检查；生产许可和分发权限移出本轮本地 Docker 验收。 |
| A2 | SSO 和 SAML | 未见 Proxy UI 登录／回调；管理端自身登录不是 Proxy SSO，也未见 SAML 配置。 | 不接线；产品登录不变。 |
| A3 | SCIM 用户与组同步 | Java 主动写 `/user/new`、Team 成员；不是 `/scim/v2`，未见 IdP 同步流量或配置。 | 不迁 SCIM；普通主体接口归 W7。 |
| A4 | JWT 和 OAuth2 认证 | Desktop 使用会话 Virtual Key Bearer；不是 [JWT／OAuth 分流](../../litellm/litellm/proxy/auth/user_api_key_auth.py#L2294)。 | 复用普通鉴权，W5 做错 Key／过期回归；不迁 IdP。 |
| A5 | IP 与路由访问控制 | 在用的是 Nginx 边界和 Key `allowed_routes`；未见启用 Proxy `allowed_ips`、开放透传或管理路由公网化。 | 原生权限＋边界不变，W3/W5 验方法、允许／禁止路由。 |
| A6 | 外部密钥管理 | [Java 凭据适配](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeCredentialApiAdapter.java#L43)用 DB `/credentials`；不是 AWS、Vault 等外部后端。 | W7 复用 DB 凭据读写和脱敏；外部连接器不迁。 |
| A7 | 企业 MCP 扩展 | 未见调用 Proxy 托管 MCP 管理、身份映射；桌面宿主 MCP 并非 LiteLLM MCP。 | 不迁，不改宿主工具或 app-server。 |
| B1 | Organization | 在用：Java `POST /organization/new`、`GET /organization/info`、`PATCH /organization/update`，[同一 router 的授权依赖](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L100)覆盖三者。绑定已有 `budget_id`，回读实体及预算；不是所有带 organization 的查询都走它。 | W2 优先实测三路由；不顺带重写组织删除、邀请、公共预算、所有日报。 |
| B2 | Team 管理员与团队自管模型 | Java 管理凭据维护 Team、普通 `user` 成员和 `allowed_models`；有模型配置，不等于 Team-admin 增删或团队自己建模型。这些另有[角色检查](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L3024)。 | 成员和路由权限 W3/W7；自管模型未见，不迁。 |
| B3 | Project 请求执行 | 会话用 org／team／user／Key，严格回读 `project_id` 不应有值；桌面 workspace/thread 也不是 LiteLLM Project。 | 不迁 Project；W3 验不误绑。 |
| B4 | Tag + Budget 数据库链路 | 在用：祖先部门 Tag → `budget_id`；`/tag/new`、`/tag/info`、`/tag/update`、请求时 DB Tag 预算、预占、费用写入、月重置。Tag 管理是[普通 router](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L61)，[创建](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L286)要 Prisma 和 Router；不是整条链有统一许可。**给会话 Key 写顶层标签**是另一个门槛，见 W3。 | W3 处理 Key 边界；W4 复用数据库和计费，验证可信归属、零额度、并发、故障、重置。 |
| B5 | Router 的 Tag 预算 | [BudgetLimiter](../../litellm/litellm/router_strategy/budget_limiter.py#L975)针对配置型 `tag_budget_config` 检查许可；当前部署没有该配置。镜像可选的部门 Tag 恢复也不是此开关。 | 不迁，不拿它替代 B4；W4 验没有配置仍走 DB 路径。 |
| B6 | 按模型预算与临时额度 | Java 写模型价格／普通主体金额；未见发带结构化 `model_max_budget` 或临时提高额度的业务。不同参数形式有[分支检查](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L8593)。 | 不迁专属额度；普通价格与费用归 W4/W7、J3。 |
| B7 | Virtual Key 轮换 | 会话签发、更新、撤销／删除和失联回读在用；契约显式 `auto_rotate=false`。未见 `/key/regenerate` 或自动轮换；[旧诊断执行已退役](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckHandler.java#L38)，尚有存量清理。 | W3 验真实生命周期与清理；不迁轮换或恢复诊断签发。 |
| B8 | Auto Router 与优先级限流 | 原生模型路由、RPM／TPM 不等于 Auto Router 或优先级预留；配置和 Java 不要求后两者。 | 不迁策略；W5/W7 验普通路由。 |
| C1 | 审计日志 | 管理 UI 未见读取企业审计；但[原生默认判断](../../litellm/litellm/proxy/management_helpers/audit_logs.py#L28)在无显式覆盖时取决于授权状态，[Team 更新](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L2049)等会写审计，不能与 `SpendLogs` 混为一谈。 | 不造审计产品或第二写入器；W2/W3/W7 对实际管理写入比较应有／不应有的审计行、操作者和脱敏。 |
| C2 | 消费报表与团队日志 | 在用：组织聚合日报、组织 CSV、部门 Tag 日报、`/spend/logs/v2`。[Proxy 单独挂载日报和组织 router](../../litellm/litellm/proxy/proxy_server.py#L21853)：聚合／导出用[独立日报路由](../../litellm/litellm/proxy/management_endpoints/daily_activity_routes.py#L628)和[组织范围解析](../../litellm/litellm/proxy/management_endpoints/daily_activity_scopes.py#L160)；不带后缀的 `/organization/daily/activity` 才在组织 router。`/spend/report`、委托 Key 的 `get_spend_routes` 和 Team 回调不是当前 Java 管理读取。 | W6 验四种读面、角色与租户过滤。不要复制整套企业报表，也不要把组织 router 的 403 外推到所有日报。 |
| C3 | 日志导出与告警 | Java 下载 HTTP 用量 CSV，不是 GCS、Azure Blob、Pub/Sub 回调；未见产品使用预算邮件／PagerDuty。 | HTTP 导出归 W6；云端输出和告警不迁。 |
| C4 | Guardrails 与 Policy | 历史候选使用项目会话准入，未见配置 Proxy 检测器、Guardrail 或 Policy 绑定。 | 当前授权版使用原生 Virtual Key 鉴权。 |
| C5 | 请求约束 | 边缘 20m 限制在用；未见全局 `enforced_params` 或需要原生企业请求／音频大小限制。 | 不迁企业参数规则；W5 验边缘拒绝与原生请求校验。 |
| C6 | AI Hub、品牌与多区域配置 | 未见调用公开目录、文档品牌或 `worker_registry`；管理端读取私有模型不是 AI Hub。 | 不迁，不扩大公开面。 |
| C7 | 企业请求计量、微调与托管对象 | 普通 Responses／SSE 和按调用计费在用，不是企业 OTLP、微调或托管对象；配置型后台轮询仍可能在启动时注册。 | 不造托管能力；W1 核对任务及副作用，W5/W6 验普通响应和费用。 |
| D1 | Dashboard | 在用的是 DasWork 管理页面 → Java，不是自托管 LiteLLM Dashboard；UI 隐藏也不构成后端授权。 | 不迁 Dashboard；用真实管理页面验收 W8。 |
| D2 | 数据库 | 在用：原生 Prisma／Extras 迁移与 PostgreSQL，Redis 用于协调／预占。数据库表存在不等于所有企业能力开启。 | W4/W6/W8 沿用原表、writer、reset；不预设新增账本、表或对账服务。 |
| D3 | Rust | 部署可见入口是 Python Proxy；未见以独立 Rust gateway 提供这些管理／推理服务的配置。不能由此排除底层编译组件。 | 不迁 Rust 平行服务；锁定构建依赖并在最终镜像回归。 |
| D4 | 包与镜像 | 根依赖、企业包、Extras、打包和安装入口直接决定运行的是哪个实现；旧锁与目标不一致。 | W1/W8；首批检查实际镜像、入口、导入来源、默认部署与回滚，不只测源码。 |

### 表外发现及最小接线

| 工作包／业务 | 从调用到原生落点 | 零核心改动能做到什么；不足时才触及哪里 |
| --- | --- | --- |
| W0 授权参照 | 原表要求 v1.109.1 **正式授权并启用**。[历史版本映射](litellm-enterprise-behavior-parity-execution-plan.md#L139)给出原版提交 `6c4ead4fc064d14e36b0c69d6795acc130c866bf`、开源快照 `b2bae43fdefdeab4ac7aae08dba402dbd9dddff7` 和旧产品 `246c0e12…`。11-26 已取得组织和 Key 的[同版本授权原生样本](#授权原生实测)，独立候选尚未配对。 | 无接线。先固定两个可重复创建的环境、能力开关、权限与初始库快照；原生可用就直接使用。拿不到参照的能力停在“待验证”，不据估算开始替代许可行为。 |
| W1 包和注册 | 第一部分负责包、路由和可选生命周期；第二部分只有一个接入层，由原生 [Proxy](../../litellm/litellm/proxy/proxy_server.py#L1124) 启动。 | 首选已有导入／注册和构建声明。仅在包身份或生命周期无法对接时评估一个注册调用；无论哪条路，验原生默认入口、启停、重复初始化、普通非产品请求和缺可选依赖。不上第二个 FastAPI 应用。 |
| W2 组织与预算绑定 | [Java 主体](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L34)先用固定 ID 建预算，再建组织；[原生预算](../../litellm/litellm/proxy/management_endpoints/budget_management_endpoints.py#L39)和[组织关联已有预算](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L489)是两个动作。在授权分支，[创建](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L456)要求 Proxy Admin 及 Router；[更新](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L756)和[查询](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L1224)核对目标组织范围。Java 再读 `/budget/info` 核对重置。 | 三条正式授权路由均已存在，**首选核心零改动**。HTTP 成功后补写或用同名路由遮盖都不是可接受接入。只有参照暴露出确需独立承接且允许扩展的差异，才在原生组织 handler 的对象／预算提交边界评估薄调用；仍用原权限、原 Repository、原错误返回。回归创建残留、改额、嵌套对象、组织越权和副作用。 |
| W3 表外：会话 Key 顶层标签及恢复 | [Java 契约](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java#L32)签发／调岗发送 org、Team、user、`models=["all-team-models"]`、`allowed_routes`、顶层 `tags` 及元数据；更新刻意省略 `duration`。[原生签发](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L1679)有许可检查，但不能从这一处断定 HTTP 结果：[社区版实测](#首轮实测)省略标签和 `tags: []` 均可签发，空数组落库后也是空数组；非空顶层标签返回 403。[更新准备](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L2766)与签发不是同一路径；11-25 社区对照未测改绑；[11-26 授权原生实测](#授权原生实测)已验证带标签改绑且原 Key 到期不变。 | 先用授权原生签发、更新、`/key/list`、撤销和缓存失效，核对实际生效标签／到期时间，不以 2xx 判成功。普通策略 Hook 可校验请求，不能证明并发调岗时标签和 Key 同次提交。如保留项目强一致语义，评估**生成、更新各自的原生写入阶段**，同一次提交只复核可变归属；不另写 Key、不新增通用别名唯一约束、不改变普通 Key 冲突语义。升级回归权限、审计、撤销、丢回包与并发。 |
| W4 部门预算、预占和重置 | [Java 组织／部门建模](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSubjectService.java#L50)：叶部门 Team、祖先部门 Tag、员工 user。Tag 管理依赖 Router，就绪探测读 `/model/info`。运行路径为 [鉴权和 Tag 预算](../../litellm/litellm/proxy/auth/auth_checks.py#L1394) → [各主体预算预占](../../litellm/litellm/proxy/spend_tracking/budget_reservation.py#L635) → [批量入账](../../litellm/litellm/proxy/db/db_spend_update_writer.py#L1239)／[周期重置](../../litellm/litellm/proxy/common_utils/reset_budget_job.py#L573)。 | 核心预估零改动。产品生成可信部门名单；不能把请求自带标签当作业务授权。预占会略过部分非正额度，鉴权另有预算检查，故**零额度不能只读一处就判定放行或拒绝**。仅证实原生在入场归属传递上缺口时，考虑补请求上下文，不复制 limiter／writer。并发共享祖先、跨月、缓存、Redis／PG 故障须对账。 |
| W5 表外：会话准入与 Responses | [Desktop 创建](../../desktop-app/src/main/taskExecution/NativeCreation.ts#L192)将企业 base URL、Bearer 和 Responses 协议交给 Codex app server；[旧包装器](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/session.py#L64)调用[Java 准入](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAdmissionController.java#L17)。[原生请求 Hook](../../litellm/litellm/proxy/common_request_processing.py#L2643)、[HTTP 发送](../../litellm/litellm/llms/custom_httpx/http_handler.py#L866)、[缓存命中](../../litellm/litellm/caching/caching_handler.py#L293)不是同一时点。 | 当前授权版通过 Virtual Key 的原生接口处理撤权。已受理请求、重试与缓存交付维持原生行为，后续按单独 issue 评估。 |
| W6 表外：费用／日报／CSV | [组织聚合](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageApiAdapter.java#L32)带 `organization_ids`、`api_key_limit=1`；[部门](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeDepartmentUsageApiAdapter.java#L27)按 Tag 分页；[明细](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeLogApiAdapter.java#L30)查费用行；[CSV](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageCsvApiAdapter.java#L32)取 `/organization/daily/activity/export`。 | 核心零改动，沿用原生查询、[导出](../../litellm/litellm/proxy/management_endpoints/daily_activity_routes.py#L482)、[原生明细](../../litellm/litellm/proxy/spend_tracking/spend_management_endpoints.py#L2497)。Java 负责当前操作者范围／导出二次复核。按同一调用 ID 分开核对明细可见时刻和所有日报收敛，不造同步双写、旁路报表服务或查询时重算。 |
| W7 表外：模型、凭据、基础主体 | [Java 模型管理](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelApiAdapter.java#L173)、[健康探测](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelHealthApiAdapter.java#L20)、普通 user／team／member、DB 凭据均是现有能力。另有指定日期的分时价差异（J3）。 | 普通 CRUD／模型价格字段／探测／成员直接用原生，核心零改动；验密钥不回显、路由可见性、删除后不可用和审计。指定日期定价不是授权对照的一部分，单列决策。 |
| W8 切换与恢复 | [部署识别](../../deployments/daswork/scripts/deploy.py#L242)区分历史镜像与可选 Tag 恢复补丁；[旧恢复实现](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/tag_budget.py#L22)不是 v1.109.1 基础 Tag 表。 | 复用原生 schema／迁移；先清点实际旧库对象和待写队列，单一 writer 排空、快照、切换、旧 Key 真实读写和回切对账。无存量无需新建恢复表；若有未排空或不兼容数据，阻止切换，而非后台双写。 |

## 两个旧分支：覆盖和可迁入性分开判断

| 分支（分析的是 Git 对象，未切工作树） | 实现与覆盖证据 | 适合拿什么 |
| --- | --- | --- |
| C：`codex/litellm-clean-room`，`751b04f2e2af8d3f0ebe9b14187a9acc4571a43b`，`litellm/` 树 `33d9902ea28632aca2def029648b578a19ea6c17` | 独立应用工厂是其镜像入口。11-21 的[历史冻结记录](litellm-enterprise-behavior-parity-execution-plan.md#L5)：第 301 轮 `06b1db80` 的 668 项 PG／Redis 实库用例零跳过、七服务空库、六项产品联验；同期清单仍有 60 项确认差异、18 待证、5 合同差异、2 验证一致。轮次指冻结镜像，不等于分支尖端。 | **横向产品用例的主要来源**：SQL 快照、历史输入、拒绝和恢复断言。其独立入口、账本、查询及与固定参考有差异的产品语义，不作为原生实现。 |
| K：`codex/litellm-daswork-checkpoint-20261124`，`b822a984fa8f7a610f6be9f6652e4353ec9636f4`，`litellm/` 树 `8fb40e210d380b1eabf4184818d54c09c813404c` | `git rev-list --left-right --count K...C` 为 `3 0`：K 包含 C 的历史并新增原生阶段；两尖端的 `daswork_enterprise` 有 16 个变更文件。K 镜像进 `litellm.proxy.proxy_server:app`，有 `native.py` 生命周期、`cutover.py`。11-23 的不同冻结镜像有 668 项实库、真实 Java／Desktop 历史归属、CSV 撤权、旧库双向交接；未在一张镜像上完成本轮定义的授权原生全验。 | **就历史工作覆盖，K 是较完整的上集；就向原生迁入，也优先 K**。前者来自继承 C 的广度并补原生切换，后者来自原生入口和纵向实测，不是因为分支较新。K 的私有部门管理路由、专属存储和大范围核心差异仍不可整体迁入。 |

可复核 K 的固定证据：`git show b822a984f:management/litellm-runtime/native-integration-verification.md`（第 11–31、137–141、150–170 行）；看实现用 `git show b822a984f:litellm/daswork_enterprise/native.py`、`git diff 751b04f2e b822a984f -- litellm/daswork_enterprise`。K 中 668 项属于报告对应冻结镜像，不替代原版对照。原 Java／Desktop 并发用例停在模型健康 503；后续真实 PG／Redis、合成准入的并发实验通过，**前者仍未通过**。热缓存撤销已观察到零发送／零费用，整条用例的日报快照断言未通过。旧组织仅额度场景曾有[候选 503、固定参考 200](litellm-enterprise-behavior-parity-execution-plan.md#L11)；旧表的“预期更安全”也不是原生一致证明。对 26 项表中注明未见消费者的能力，两旧分支的实现均不迁，不因旧分支有用例而扩大功能范围。

| 能力 | 可直接用的材料 | 需修正后复用／独立实现或丢弃 |
| --- | --- | --- |
| W0/W1 对照及包 | C 的用例枚举、K 的环境／镜像／入口核对方法。 | **独立接入**新包身份和注册；C 独立应用不迁；K `native.py` 仅参考生命周期，不带入其私有 HTTP 路由或整套应用状态。 |
| W2 Organization | 两边的主体输入、已有预算和 DB 快照用例。 | **原生优先**；历史未授权 403 不能证明正向。旧 `subjects.py` 不替代三条路由；若确需独立承接，按正式授权样本独立实现。 |
| W3 会话 Key | K `subjects.py`／`contracts.py` 的事务边界、并发和响应丢失测试；C 的重复别名对照。 | **修正后复用**产品归属纯逻辑与夹具；签发和更新分别对接原生。不要复制旧 HTTP 契约、扩大别名唯一语义或用元数据绕开顶层标签合同。 |
| W4 部门预算 | C 的共享祖先／Redis 故障数据、K 的并发／调岗存储断言。 | **复用用例，不迁账本**；`ledger.py`、`batching.py`、`schema.sql` 在两尖端相同，不是“原生化升级”。DB、预占、writer 与 reset 用 v1.109.1；按对照修正差异。 |
| W5 准入与推理 | K `security.py`／`inference.py` 中对实际发送、热缓存、调岗上下文的边界及真实调用样本；C 的 JSON／SSE 故障矩阵。 | **修正后复用**产品判断／夹具，不迁第二套鉴权、路由和流式代理。旧候选有 24 次发送对应 48 次检查，减到 24 的实验又改变错误表现并回撤；须同时验调用次数、错误与费用。 |
| W6 用量／日志／CSV | C 的原始读写样本、K 的导出中途权限变化、日报异步断言。 | **直接用对照数据，不迁查询实现**；保留原生查询，旧 `reporting_sql.py` 两尖端相同；Java 层格式和限额走 J5。 |
| W7 模型、成员和凭据 | 普通能力直接用原生；C/K 的模型、凭据、权限和探测夹具可复用。 | 不迁旧模型服务／外部密钥管理。日期价格是产品差异；未决前不把旧镜像补丁混入原生。 |
| W8 旧库交接 | K `cutover.py` 的存量清点、拒绝带待写项升级、回切演练及快照。 | **修正后复用**：按实际存量和 v1.109.1 schema 重算；旧 → 新 → 旧同一 Key 各记一次 `0.026`、总 `0.078` 是交接样本，并非通用定价或断电零丢失保证。 |

## 历史人日估算：两个同范围方案

以下估算基于 2026-11-25 的重写候选范围，包含当时讨论的 W5 强准入。

一个人日是一名熟悉本项目的工程师一个工作日，不是日历天数。每格顺序为**实现或迁移／最小接线／同版本对照**；右侧小计可相加。实现含必要的源头清理、独立子目录整理及差异修正；接线含包、配置和原生边界，不等于一定要改核心。每项对照含构造该能力的数据、实库差分及修复后重验；W0 是共用夹具、W8 是同镜像跨链联验，均不重复收取分项用例成本。

| 工作包 | 从头：实现／接线／对照 | 小计 | 按功能复用：迁移／接线／对照 | 小计 | 区间主要驱动 |
| --- | --- | ---: | --- | ---: | --- |
| W0 授权参照、固定配置和初态 | 1–2／0／2–3 | 3–5 | 1–2／0／1–2 | 2–4 | 身份、时钟、价格和 DB／Redis 初态能否一次对齐。 |
| W1 第一部分包身份、构建与注册 | 2–4／1–2／1–2 | 4–8 | 1–2／1–2／1–2 | 3–6 | wheel／导入名冲突，企业参数、路由和后台任务是否同源。 |
| W2 Organization 三个管理路由 | 3–5／1–2／2–4 | 6–11 | 2–3／1–2／2–3 | 5–8 | 确定 ID、已有预算、角色、重复调用、关联副作用。 |
| W3 会话 Key、标签、改绑和回读 | 4–7／1–3／3–5 | 8–15 | 2–4／1–2／2–4 | 5–10 | 顶层标签、生效热 Key、到期不变、并发、丢回包。 |
| W4 部门预算／预占／重置 | 2–4／0–2／3–5 | 5–11 | 1–3／0–1／2–4 | 3–8 | 跨层归属、共享祖先的并发、断连和月界实库验算。 |
| W5 Java 准入对接到原生 Responses | 4–7／1–3／3–6 | 8–16 | 2–4／1–2／3–5 | 6–11 | 两条路由的实际发送与缓存交付、重试、SSE 中断。 |
| W6 费用入账、日报、明细、导出 | 1–3／0–1／3–5 | 4–9 | 1–2／0–1／2–4 | 3–7 | 原生复用比例高，成本主要是范围、格式和异步对账。 |
| W7 常规模型／凭据／主体／健康 | 0–1／0／1–2 | 1–3 | 0–1／0／1–2 | 1–3 | 相同调用样本验证，预期无需新增功能。 |
| W8 旧库双向交接、同镜像联验 | 2–4／1–2／3–5 | 6–11 | 1–2／1–2／2–4 | 4–8 | 待写队列、升级幂等、旧 Key、实际 Java／Desktop 全链。 |
| **合计** | **19–37／5–15／21–37** | **45–89** | **11–23／5–12／16–30** | **32–65** | 均为独立估算，不是按旧分支代码行数或测试数打折。 |

两个许可工作包 **W2+W3** 单看是 **14–26** 对 **10–18** 人日，已包含在合计中。若采购／授权的原版三条组织路由和 Key 标签能直接满足要求，W2/W3 的原生实现和多余接线应删除，**不能连同对照、Java 适配和部署切换一并删除**。上限假定两个工作包都要做独立承接及窄接入；不假定实现全套商业功能。W1 是第一部分，其余不是全都属于第二部分重写：W0/W8 是共用门槛，W4–W7 主要是原生复用和产品端到端。K 相对本次 HEAD 的 `litellm/` 共改动 76 个文件，其中核心 Python 34 个；这是不整包迁移的理由，不是工作量换算公式。

假设：一套 PostgreSQL、一个协调 Redis、一个 JVM 管理端、一个 Desktop 配置、可控供应商，原生参照与候选可各自重置；有既有测试资产和有权使用的包。W5 按保留现有“撤销后不发送／不交付”估算，并非企业授权原生自行提供此项目规则。若只有 Open Source 或 1.106.0，仍能做盘点／夹具，不能兑现授权对照天数的交付结果。多地域、多供应商全覆盖、企业套件全功能、旧库结构无法辨认或要求强停零丢账须重估。**不计入**下表可选产品行为的新增开发、取得许可的等待和生产切流值守；小范围重测已计入，不另加笼统风险百分比。

## Java／客户端保留或删除，由产品决定

以下人日是**相对 W0–W8 的增量**，包括对应调用方和产品用例；不是两套网关估算的第三笔统一附加费。同一行方案互斥，跨行共用的改动不能机械相加；“删除”指移除或限制对外功能，不是放松鉴权、静默改价或事后补账。

| 项目与证据 | 保留的方式及增量 | 删除／收窄的影响及增量 | 建议 |
| --- | --- | --- | --- |
| J1 主体创建的固定 ID、写一次、失联只读恢复。Java 先创建预算，再建实体；原生分别提交，重复预算原生可报 400，并不保证跨 HTTP 原子性。 | 保留 Java 已有写意图，按目标返回值、关联预算与重置时间精确回读；一般 **1–3**。若原生已完全兼容则 **0**。 | **1–2**：停用未知状态下的自动恢复，显示需人工核账；不能因此重发。删除组织能力本身会阻断部门／员工首次开通，不是等价替代。 | 保留写一次与可恢复性；不在网关加分布式事务。 |
| J2 会话唯一认领、完整对象回读、到期和改绑。[Java](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L216)要求精确别名、完整对象、首 2 条、`org_id`、64 位十六进制指纹、元数据白名单；原生[列表](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L7266)有不同返回模式，[别名检查](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L8545)和[普通索引](../../litellm/litellm/proxy/schema.prisma#L665)不是并发唯一性保证。 | **2–4**：按授权样本适配字段且校验同一身份、期限、绑定与模型；有歧义返回未知。继续只发一次，不把未回读成功当作授权成功。 | **1–2**：关闭自动恢复／重新认领，管理员处理歧义；不能放宽到取第一条，此举可能操作其他 Key。 | 保留严格身份检查；是否保留自动恢复可独立决定。 |
| J3 指定日错峰价，**已确认源码差异**。[Java 接受 `off_peak_dates`](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeCostSchema.java#L77)，且[固定宣告支持](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelApiAdapter.java#L205)。旧镜像有该补丁；目标[计价器](../../litellm/litellm/litellm_core_utils/llm_cost_calc/utils.py#L552)识别每日时窗、星期规则与时区，未见按指定日期匹配。能存进 JSON 不表示按该日期结算。 | **5–8**（网关产品扩展 3–5、Java／管理页 2–3）：独立标示产品定价；同一价格解析用于预估与实际结算，覆盖日期／时区边缘、缓存和分档。不记作企业原生一致。 | **1–2**：禁止新增指定日期规则、列出现有配置并明确替代或停用；只保留上游时窗／星期。未确认迁移前不切换，避免账单静默变化。 | 先清点非空配置；没有存量或业务承诺时优先收窄。 |
| J4 额度为零／Redis 不可用时是否一律拒绝。11-26 两版授权镜像均在叶 Team 和叶 Tag 额度为零时放行一笔。仅组织设小额度时拒绝且零发送。协调 Redis 停止时均返回 `503`、零发送。 [本地 Docker 实测](../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#八组结果) | 若比原生更严，**2–4** 做显式 Java 产品策略／界面原因与故障验收，原生预算和费用仍由 Proxy 一处负责。 | **1–2**：按实测行为定义产品保证，继续由 Proxy 执行原生权限与预算检查。 | 故障时是否一律拒绝仍待产品决定。 |
| J5 管理报表严格解析与时效。[Java CSV 限制](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageCsvApiAdapter.java#L15)是 4 MiB／10,000 数据行；目标 [ExportRow](../../litellm/litellm/types/repositories/daily_activity.py#L111) 的 17 字段静态对得上，实际表头／字节仍须配对。组织聚合检查分页元数据，部门每页 50、上限 100 页；日志检查 `total_is_capped`、UTC 秒和费用行自身的组织。 | **1–3**：适配容许的返回差异、展示数据截至时间／异步收敛；保持注销或权限变化时不交付附件与历史组织隔离。若现有契约全过则 **0**。 | **1–2**：必要时关闭不兼容的导出或高量查询，界面明确无附件／超限；不取消权限复核，不返回不完整数据冒充全量。 | 保留权限和原始 CSV，别以同步重算伪造“实时”。 |
| J6 Desktop 对外路径。当前两条 POST、HTTP JSON／SSE；[`NativeCreation`](../../desktop-app/src/main/taskExecution/NativeCreation.ts#L192)关闭 Responses WebSocket。原生还存在对象、计数等接口，历史覆盖不代表公网已开放。 | **0** 保留现状，计入 W5/W8；如另要计数／取消／检索对外可用，**2–4 起**，逐项补入口白名单、Key 路由、越权和兼容回归。客户端只经现有 app server。 | **0** 维持不开放；若移除现有任一 Responses 别名，现有使用该地址的客户端会断连，先查调用量再另估迁移。 | 维持两条 POST，不为让历史测试变绿而开放其他入口。 |
| J7 强停前最后一笔是否必须恢复。旧候选和开源参考在 PG 锁住 writer 时同样丢失尚未落库的一笔；既非授权参照，也非“正常退出会丢”。 | 如要求额外的崩溃零丢账保证，**4–8 起**做持久提交／幂等重放原型与故障验证；生产承诺须拿到吞吐、延迟和恢复目标再单估。 | **0**：沿用可核实的原生保证，正常停机排空、升级前后对账仍是 W8；应明确强停风险。 | 不默认增加第二账本或后台任务；先由财务／运维决定可接受的恢复边界。 |

## 历史验收计划及实测

当前本地开发验收执行[现行范围](litellm-enterprise-rewrite-scope-20261125.md#目标与边界)。以下为原重写候选的对照计划和已记录的旧轮次结果。

1. **先冻结参照，再选实现。** 提供可测试、正式授权并启用对应功能的 v1.109.1 原生 Proxy；记录版本／源码、镜像 digest、Extras、企业包版本、有效能力证明（脱敏）、角色、配置摘要和原始数据库迁移号。候选与参照使用同版本、同配置、同初始数据和同请求，隔离 DB／Redis、同一时钟／时区／供应商脚本。保留脱敏的请求、原始响应／CSV 摘要与前后状态；不得记录 Key 明文。未授权 403 只验未授权分支。
2. **第一组先打通两处门槛。** 用真实 Java 生成的请求做 `预算 → 组织 new/info/update → 会话 Key generate/list/update → 调用 → 撤销`，比较 master、组织／团队管理者、普通成员、跨组织和无认证。覆盖有效／无效字段、空和省略、已有预算、重复别名、并发改绑、回包丢失、Key 到期不变、审计与失效缓存。比状态码、错误体、字段可见性、关联 DB 行与有效权限；仅有 HTTP 200、403 或相同表名均不算通过。此步决定 W2/W3 有没有代码要写。
3. **账务和流式分别量。** 两条公开路径、JSON／SSE、首 token 前／后取消、配置允许时重试和热缓存命中；默认 `num_retries: 0` 和另开重试的配对夹具分开。用供应商计数和调用 ID 对齐实际发送／交付次数、预占释放、最终费用和 token、明细及日报。覆盖共享祖先并发、叶部门零额度、组织单限额、断开 Redis／暂停 PG、跨月和在途调岗。对异步写入记录初次可见、排空及最终收敛，超时保留失败；不把某一旧镜像的 7.8／21.8 秒当 SLA。
4. **读面和切换最后收口。** 配对组织／Tag 聚合、日志权限与历史归属、CSV 原始表头／内容及界限前后；Java 下载期间注销／范围变化应按所选合同无附件。一个最终镜像经默认部署，配真实 Java、Desktop、PG、Redis 完成空库启动、存量升级、待写拒切、重复升级、旧 Key 真实调用、回切对账；每个成功 ID 只写一次，拒绝／中断的费用、副作用以各自授权原生样本为准。普通非产品 Key 同时回归。

**授权原生首轮决定（2026-11-26）：跳过本地候选构建与代码验证。** 仓库声明与实测官方镜像的 LiteLLM、Enterprise、Proxy Extras 版本一致，[已有记录](../verification/litellm-enterprise-rewrite/2026-11-25-w0.json)也核对了 6 个相关文件的哈希。该轮的组织与带标签会话 Key 主路径沿用[授权原生实测](#授权原生实测)。同日后续验收另有[候选 Docker 镜像实测](../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md)。J3 的指定日错峰价和 J4 的故障策略仍待产品取舍。

### 首轮实测

**2026-11-25 结论：社区版对照已通过；W2/W3 的企业正向验收未完成。** 使用官方 LiteLLM `1.109.1` 镜像（摘要 `sha256:19240492…`，Enterprise 包 `0.1.82`），直接加载项目 `native.yaml`，隔离 PostgreSQL 和 Redis。6 个相关源码／schema 文件与镜像逐字节一致。`/health/readiness` 就绪，`/health/license` 明确返回 `community`、`has_license=false`。未修改许可或业务代码。[脱敏执行证据](../verification/litellm-enterprise-rewrite/2026-11-25-w0.json)含基线、Java 测试命令、逐项 HTTP 状态、数据库快照和清理结果。

| 验证项 | 实际结果 | 能作出的判断 |
| --- | --- | --- |
| Java 合约与原生预算 | 24 项定向 Java 合约测试通过，零跳过。另用当前 Java 生产适配器经 TLS 直连官方 Proxy，`/budget/new` 和 `/budget/info` 均为 200；数据库仅一条匹配预算，额度 100、周期 `1mo`，下次重置为上海时间 `2026-12-01 00:00`。 | 合约测试与实连是两份证据。建预算不等于建成组织：后续创建被拒时，已提交的预算仍在。 |
| 组织与产品会话 Key | Java 适配器分别尝试组织创建、查询、更新和带两个部门标签的会话 Key 签发；原生日志均为 403，Java 均报告 `503 NATIVE_RESULT_UNKNOWN`。回调未交付 Key；数据库无组织、无会话 Key。独立 HTTP 请求也确认三条组织路由及非空标签签发因企业许可被拒。 | 原生 403 与 Java 503 不是同一层的错误。查询／更新的目标未建成，不能据此判断有效组织的读写、角色权限或授权环境的副作用。 |
| 普通 Key 对照 | 省略 `tags` 签发 200；显式 `tags: []` 也返回 200，数据库 `metadata.tags` 长度为 0；非空标签签发 403 且无行。省略标签的 Key 可列出；用它读 `/v1/models` 从 200 变为封禁后的 401，封禁不改到期；删除后数据库无行，读模型目录仍为 401。 | 空数组并非“获得企业标签”。这是模型目录鉴权，不是 Responses 推理，也不是带标签的产品 Key 改绑验证。 |
| 日志副作用与清理 | 管理审计表为 0 行；消费日志有 3 条鉴权失败（`/key/list` 1 条、`/v1/models` 2 条），总费用和 token 均为 0。两把临时 Key 均已撤销；收尾核对本次项目容器、网络和卷均为 0。 | 未调用供应商；零费用不等于无日志，也不能证明正式授权审计、计费或报表正确。 |

**11-25 当时的缺口：** 社区版不能提供企业行为的正向参照。次日已取得以下隔离样本；上表仍只描述社区版。

### 授权原生实测

**2026-11-26：已取得 W2/W3 的授权原生样本。** 官方 LiteLLM `1.109.1`（与 11-25 同一镜像摘要、Enterprise `0.1.82`、Extras `0.4.113`）使用项目原有配置、独立空库及 Redis DB 2，未开放外网或宿主端口。本地赋值原文离线校验未通过；仅在内存中去除重复变量名、拼合被空格分段的许可后，**官方离线校验通过，`/health/license` 返回 `has_license=true`、`license_type=enterprise`**。未修改本地凭据文件或运行代码。[脱敏证据](../verification/litellm-enterprise-rewrite/2026-11-26-w0-licensed.json)记录了两次校验的区别、Java 调用、原生回包、数据库前后状态和清理结果。

| 验证项 | 实测结果 |
| --- | --- |
| 组织与预算 | 当前 Java 生产适配器通过 TLS 创建并回读额度 100 的月预算，创建组织、查询，再用 PATCH 调到 90。独立读取及 PostgreSQL 均确认是原预算，重置时间仍为上海时间 12 月 1 日 00:00。 |
| 会话 Key | 真实创建用户、两个 Team 和三个部门 Tag。Java 签发并交付带两个祖先标签的 Key；两个 Responses 入口均 200。改绑到另一 Team／叶标签后，身份和到期时间不变，数据库只保留同一行；撤销后该行消失。独立签发的对照 Key 在改绑后调用为 200，撤销后再次调用为 401。列表返回 `org_id`，库中存的是 `organization_id`。 |
| 组织读权限 | 使用确实签发给相应成员的 Key 调用 `GET /organization/info`：组织管理员读本组织 200、读另一组织 401；团队管理员及普通成员读两边均为 401，均未取得组织对象；未认证为 401。没有由此推断写权限。 |
| 审计和用量 | 阶段快照中 Java Key 签发、改绑、撤销各新增 1 条管理审计。最终 23 条管理审计，按本次组织或关联预算的对象 ID 均未查到对应行，不将“有许可”推断为“每个动作都有审计”。两条 Responses 路径用原生固定回包模型，消费日志有 6 次成功、1 次失败；不是外部推理账单，也不是计费验收。 |

本次测试 Key 最终为 0；本轮容器、网络、卷及临时密码／TLS 私钥均已回收。版本一致不扩大本次样本的覆盖范围：并发改绑、回包丢失、多 worker／缓存失效、真实供应商、流式中断、费用对账和升级回切仍未验证。

### 隔离部署与 Java 会话准入

本节记录接入前的 11-26 官方镜像对照。

2026-11-26 使用官方 `1.109.1` 固定镜像、项目 Nginx 配置和真实 Java 后端，连接独立数据库及 Redis。沿用官方入口，改用其支持的单 worker 和 TLS 参数。员工通过 Java 桌面登录 API 领取 Key，通过 Nginx 发起推理，最后通过 Java 退出。上游为独立 HTTPS 计数服务。[脱敏执行证据](../verification/litellm-enterprise-rewrite/2026-11-26-deployment-session-admission.json)

| 核对项 | 实测结果 |
| --- | --- |
| 部署许可 | 实际部署加载器原样传入本机许可时，TLS 就绪返回 200，许可接口返回 `has_license=true`、`license_type=community`。仅在隔离环境去除重复变量名和正文空白后，同一官方镜像返回 `enterprise`。 |
| 有效员工会话 | 登录交付的 Key 状态为 `READY`。同一把 Key 调用 `POST /responses` 和 `POST /v1/responses` 均返回 200。两个请求各到达供应商 1 次，客户端均收到供应商回包。 |
| 员工退出 | 退出返回 200，原生 Key 回读为 0 行。再用同一把 Key 调用上述两条路由均返回 401。供应商计数连续保持在 7，两次增量均为 0。 |
| 发送前的 Java 准入 | 主动调用真实准入接口，有效会话返回 200，退出后返回 `401 AUTH_REVOKED`。逐请求复验期间，Jetty 对该接口的访问记录从 3 条增至 5 条，这两条均来自主动核对。**网关自动调用为 0，W5 的发送前准入验收未通过。** |

该轮发现的两个缺口是许可格式和自动准入，后续处理见下节。本轮结束时原生测试 Key 剩余 0 把，隔离项目的容器、网络和卷均已回收。

### 授权候选的准入与旧库交接

2026-11-26 在官方 1.109.1 镜像上接入 Java 会话准入，沿用企业包 0.1.82、Extras 0.4.113 和原生鉴权、路由、计费。主部署最后使用的镜像为 1.106.0。候选以独立标签构建，部署许可配置已修正。隔离网关原样加载后，TLS 就绪、数据库连接和企业许可检查均通过。[执行记录](../verification/litellm-enterprise-rewrite/2026-11-26-w5-w8-licensed.json)

| 验收场景 | 实测结果 |
| --- | --- |
| 两条公开 Responses 路由 | 默认配置下，有效员工会话在每条路由均返回 200，各有 1 次 Java 检查和 1 次上游发送。员工退出并确认原生 Key 删除后，两条路由均返回 401，Java 和上游增量均为 0。 |
| 原生 Key 与 Java 裁决 | 普通 Key 在两条路由均成功，Java 增量为 0。另一把带员工会话标记、已在原生库签发但未在 Java 登记的测试 Key，两条路由均只检查 Java 一次，返回 400 和 `NATIVE_SESSION_CHECK_UNAVAILABLE`，上游增量为 0。 |
| 重发、缓存和 SSE | 单独启用重试和本地响应缓存。一次 307 重定向和一次 503 后重试各发送 2 次、检查 Java 2 次。热缓存交付前检查 Java 1 次，上游增量为 0。暂停测试 Java 后，热缓存请求返回 400，未交付内容。SSE 客户端读到首段文本后断开，该请求检查 Java 1 次、上游发送 1 次。 |
| 升级实际旧数据 | 从已停止的主部署只读复制 PostgreSQL 和 Redis。旧库 100 张数据表，共 9 张有数据、10 行，含 2 条零费用日志，原生 Key 为 0。Redis DB 2 为空。原地运行官方 Prisma 迁移返回 `P3005`。在空影子库执行 225 个官方迁移后导入数据，按全部旧字段逐表核对一致，恢复到旧结构后的数据、视图名称和序列也一致。 |
| 同一把 Key 跨版本使用 | 在旧库副本通过真实 Java 和旧网关签发测试员工 Key。旧版、新版、回切旧版各完成一次推理，供应商各收到 1 次，各计 6 个 token、0.00000808 元。累计 3 个不同的成功请求、18 个 token、0.00002424 元。切换时单个 writer 已停止，检查的 Redis 待写队列均为空。回切时恢复旧镜像要求的专用 TLS 客户端证书及服务端指纹。 |

本轮旧镜像启动时从隔离部署读取 `DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256`、`DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE` 和 `DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE`。回切包需同时具备对应文件挂载和证书指纹。

该轮使用单实例和隔离计数供应商。随后补做的桌面验收见下节。并发调岗和跨月预算仍待验证。生产切换仍需按现场数据量验证迁移时间，并在维护窗口复核待写队列与回切材料。

### 真实桌面停止与费用对照

2026-11-26 使用 Electron 39.8.10、仓库固定的 Codex app server `0.158.0-alpha.2.1` 和授权版候选镜像 `ce098aed96a1`。员工在桌面登录、选模型并发送消息，推理经过 Nginx、LiteLLM 和可暂停的 HTTPS 测试上游。正常请求先在桌面显示首段，再放行尾段。三次请求各触发一次 Java 准入和一次上游发送。[脱敏执行记录](../verification/litellm-enterprise-rewrite/2026-11-26-electron-licensed-stop.json)

| 桌面操作 | 桌面与 app server 的结果 | 上游报告的输入／输出 token | 原生入账的输入／输出 token | 原生费用（元） |
| --- | --- | ---: | ---: | ---: |
| 正常读完整段回复 | 首段和尾段可见，turn 完成 | 4／2 | 4／2 | 0.00000808 |
| 首个文本 token 前点击停止 | 点击时上游只发了角色帧，桌面文本增量为 0。911 毫秒内收到 `interrupted` 并退出生成 | 4／2 | 6015／0 | 0.00607515 |
| 首段文字可见后点击停止 | 点击时已收到一个文本增量。874 毫秒内收到 `interrupted` 并退出生成 | 4／2 | 6080／2 | 0.00614484 |

两次停止都只发出一次 `turn/interrupt`，没有新增上游请求，桌面也未显示迟到的尾段。点击后分别观察 7.48 秒、7.46 秒，测试上游持续发送心跳，未观察到连接断开。放行后，上游仍写出了尾段和最终用量。按测试单价，三次上游报告的用量合计 0.00002424 元。原生消费日志将三次均记为 `success`，合计 0.01222807 元。退出前会话 Key、企业及两层部门累计金额一致，优雅停止网关后，企业和部门金额仍为 0.01222807 元。

员工从桌面退出后回到登录页。原生库确认原 Key 已删除，随后用原 Key 请求 `/responses` 和 `/v1/responses` 均返回 401。两次拒绝的上游发送和 Java 准入增量均为 0，各有一条零费用失败日志。

另用相同的短请求、同一把测试员工 Key、两个同源数据库副本和各自的空 Redis，对照候选与已授权的未修改官方 1.109.1。两者正常、首段前断开、首段后断开分别入账 6、16、18 个 token，费用逐笔相同。**这三组样本满足同版本原生计费一致性的要求。中断费用与上游最终用量对账仍未通过。** 在上游用量到达前断开时，原生实现会尝试按已获得的部分响应结算。[原生断开计费入口](../../litellm/litellm/proxy/common_request_processing.py#L493)

正式取样使用从当前源码离线构建的 Java JAR。本机原有 JAR 仍调用旧接口 `/daswork/department-tag`，准备阶段未能完成部门初始化。新 JAR 在全新测试库中通过原生 `/tag/new` 完成初始化。最终测试 Key、隔离容器、卷和网络均已回收。商业供应商的取消确认、实际账单及生产切换仍待验证。

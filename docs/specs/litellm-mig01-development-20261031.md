# MIG-01 会话合同开发记录

日期：2026-10-31。当前实施状态统一见[实施计划第 3 节](litellm-a04-implementation-plan.md#3-ls-当前任务总表)。本页区分当前设计与调整前探针，不是新链路验收通过报告。

## 当前决定与源码核对

用户在固定源码审查后确认采用 LiteLLM 的会话方案：正常 Desktop 会话与专用 Key 使用同一服务端配置时长，默认 24 小时（86400 秒），分别按 Java 签发时刻与 LiteLLM 创建时刻计算到期。撤销原固定八小时、`nativeKey.expiresAt == session.expiresAt` 的精确同刻要求，以及为此提出的绝对到期兼容补丁；该补丁从未实施。业务依据和异常语义见[业务审查第 5.2–5.3 节](litellm-integration-business-logic-review-20261028.md#52-当前登录时效与续期现状)。

固定参考提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d` 的源码审查确认：

| 核对项 | 源码行为 |
| --- | --- |
| Dashboard 账号密码登录 | [login_utils.py](../../reference-projects/litellm/litellm/proxy/auth/login_utils.py:425) 用 `LITELLM_UI_SESSION_DURATION` 创建 `litellm-dashboard` 专用 Key；[SSO](../../reference-projects/litellm/litellm/proxy/management_endpoints/ui_sso.py:3652) 也使用该时长 |
| 默认时长 | [constants.py](../../reference-projects/litellm/litellm/constants.py:1810) 默认 `24h` |
| Key 与 JWT 到期 | [Key helper](../../reference-projects/litellm/litellm/proxy/management_endpoints/key_management_endpoints.py:4862) 用创建时的 now 加 duration；[JWT](../../reference-projects/litellm/litellm/proxy/auth/login_utils.py:478) 再用自己的 now 加相同时长并取整为秒；未共用绝对时间戳 |
| 后端过期认证 | [user_api_key_auth.py](../../reference-projects/litellm/litellm/proxy/auth/user_api_key_auth.py:2976) 检查 Key 自身 expires 并拒绝过期请求 |
| Dashboard 退出 | [session_endpoints.py](../../reference-projects/litellm/litellm/proxy/management_endpoints/session_endpoints.py:121) 撤销当前专用会话 Key、清缓存及 Cookie；不以 Dashboard 退出撤销普通独立 API Key |

Key helper 的本地 SHA-256 为 `97572285edefc650b174576276ae23640f86d8a4086f4ec08dc94f3af855b117`，与调整前固定镜像探针记录一致；上述源码文件审查时无未提交修改。源码存在只证明可复用设计，不代表本项目登录、Hook 或实际部署已经接通。

## 当前实施与验收边界

- MIG-01 使用原生 duration，默认 `24h`；配置只影响新会话，既有会话/Key 不改期。登录成功立即创建交付，重试沿用原会话及已创建 Key 的期限；结果未知先查，确认未创建且原会话有效才完成首次创建。
- Main 区分 Java 会话 expiresAt 与私有 modelCredential.expiresAt；会话到期但 Key 尚有效时由 Hook 拒绝，Key 先到期则由原生认证拒绝。不通过补发、替换或更新 duration 掩盖到期差异。
- 已实现正常 Desktop 默认 24 小时配置、原生创建/查询、持久创建归属、加密重复交付、登录/改密自动交付，以及 Main 私有接收/保存/恢复。随后 Java 会话检查、新 Hook 及镜像的组件交付见[MIG-02](litellm-mig02-development-20261031.md)；Main 推理、助手和部署尚未协调切换，不能关闭 MIG-01 或发布新推理链。

## 2026-10-31 运行时交付

- `EnterpriseSessions` 的普通 Desktop 时长取 `enterprise.desktop-session-duration-seconds`，默认 `86400`；部署环境变量为 `ENTERPRISE_DESKTOP_SESSION_DURATION_SECONDS`。签发时将原期限写入既有 PG/Sa-Token 会话，刷新不重算；Web 仍为八小时，受限改密会话仍使用原凭据期限。
- 新增 [V049](../../management/database/enterprise/migrations/V049__desktop_session_configured_duration.sql) 解除旧数据库的八小时上限，保留正向期限及原期限不可变保护。首次集成测试暴露了该旧约束，修复采用新增迁移，没有改写 V001–V047。
- 新增 [NativeSessionKeyContract](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java)，明确 `LITELLM_SESSION_V1`，按原 sessionRef 生成稳定 alias，接收冻结时长、多模型及受信 Organization/User/直接部门 Team/全祖先 Tags。零授权写原生 `blocked=true`，不将空 models 当成授权。
- 复用 [NativeV1AdminAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java) 和既有私网 HTTPS 单次发送传输，新增会话 Key 创建及严格读回。返回原生实际到期时间，不沿用旧任务 Key 的 310 秒读回上限；未知创建只允许原 alias 查询，适配器不自动重发。独立 DTO 是为了不改变历史任务/诊断 Key 的身份与期限含义，没有新增后台任务或模型客户端。
- 本轮一并补齐工作区已有 MIG-09 零预算改动的合同、查询、写入及前端测试。新增 [V048](../../management/database/enterprise/migrations/V048__native_zero_budget_limits.sql) 允许 LIMIT 0；REMOVE/null、周期和消费保持原含义。该项不代表完整 MIG-09 或原生零预算执行已验收。

### 登录交付与 Main 私有接收（当前实施）

- [DesktopAuthController](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/DesktopAuthController.java) 在正常登录、受限改密完成及本人改密签发事务提交后调用同一会话交付服务；受限登录/reset-login 不创建 Key。模型未就绪、原生丢响应或关联暂不可用仍返回成功账户及实际未就绪状态，不将 Key 失败伪装成账户登录失败。READY 原秘密通过既有受限输出器嵌入私有 modelCredential，不进入普通 Java DTO/String。
- 交付使用[刚签发 Sa-Token 的来源核对](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseSessions.java)，随后复用原 Redis/PG 会话权威。登录没有旧请求 Actor，改密可能残留受限 Actor；不能使用它们替代新会话来源。复核中发现并修正了这一接线遗漏，并用实际 Java HTTP 登录/改密覆盖。
- [AuthService](../../desktop-app/src/main/auth/AuthService.ts) 将账户身份与模型 DTO 分别严格校验：正常登录的缺失/无效模型字段降为 UNAVAILABLE；受限会话带模型字段拒绝。Java 与 Key 两个 expiresAt 分别保存，任一原期限不重算。模型实际先到期则移除本机秘密并标记 EXPIRED；账户先到期则按原退出流程停用。Main 订阅者收到独立副本，不能改写保存的私有 Key。
- [SessionStore](../../desktop-app/src/main/auth/SessionStore.ts) 复用现有 safeStorage 加密文件与原子写入，没有新增存储平台。正常 CLEAN 恢复仍核对 me；原 Key 与实际期限私有恢复。既有账户 getState（含现有定时/焦点刷新）在 NORMAL 且 PENDING/UNAVAILABLE 时调用固定补偿 POST，使用原 bearer/来源；READY 和 EXPIRED 不重复领取，已知原生期限改变的回执拒绝。取消后迟到材料不采用，不新增轮换、替换、续期或每请求平台。
- [共享 schema](../../desktop-app/src/shared/enterpriseAuthApi.ts) 只增加 `{state,expiresAt,reasonCode}` 的脱敏模型状态；Key、contract、内部关联和配置不进入 Renderer，没有增加 IPC 方法。账户与模型状态可分别表达；模型选择和实际推理消费仍待 MIG-03 接入。

本轮没有新增表、后台 worker 或跨层业务入口；复用上轮交付 POST 和现有账户刷新。仅扩展登录私有响应、已有 Main 加密文件及脱敏就绪投影。MIG-01/02/03 仍须协调切换，旧任务运行时目前仍存在，不能单独部署响应扩展后宣称新推理链生效。

| 阶段 | 当前结果 |
| --- | --- |
| 开发交付 | 登录/两种改密即时交付、Main 严格私有接收、加密保存/恢复及补偿已实现；MIG-01 整体未验收，Hook/推理/助手/安全清理尚待后续包 |
| 本机验收 | Main 定向 52 项、后端定向 15 项通过；实际 Java HTTP/PG/Redis 的 4 项原会话检查及 3 项新登录交付检查通过。原生 API/D01 为夹具，未验证实际 LiteLLM 或 Electron 系统加密；Desktop 全量首轮有 9 项超时，定位结果见下表，不记完整基线通过 |
| 正式验收 | 未执行；真实 LiteLLM、CNY、许可、预算及部署拓扑不以本轮组件结果替代 |

本轮验证记录见[登录/Main 结构化结果](../../management/testing/results/litellm-mig01-login-main-20261031.json)。旧结构化结果按原字节保留；它们的源码摘要描述各自快照，不能当作当前源码不变的证明。

| 检查 | 本轮结果及实际范围 |
| --- | --- |
| Main 登录/存储 | 两文件 52 项全部通过，包含秘密不进入公开状态、期限区分、原 Key 恢复、未就绪补偿、失效、取消及不匹配回执；系统加密使用单元适配器，未启动实际 Electron |
| 后端单元 | 登录/输出及现有任务/诊断兼容定向 15 项通过 |
| 实际 Java HTTP | 原会话/改密 4 项通过；新编排 3 项首轮因夹具漏清 outbox 而有 2 项初始化失败，补齐后只复测该类 3 项，全部通过。未将两轮记为一次 7 项全绿；包含新签发会话立即 READY、受限无资格、两种改密新来源、重复交付、退出后拒绝、丢响应不再创建 |
| Desktop 静态基线 | lint 退出 0（0 error、580 warning），node/web 类型检查通过 |
| Desktop 完整测试 | 原命令退出 1：3816 项中 3804 通过、9 项因默认 5000ms 超时失败、3 项跳过。失败文件均未修改；其中 3 文件单工作进程重跑 131 项全部通过，旧 TaskService 的 6 项单进程默认时限下 5 通过、1 超时；仅本次诊断将时限设为 30000ms 后 6 项通过，未改仓库配置或生产期限。没有再次跑全量，也不记基线全绿 |
| 基线后续脚本 | release-contract 44、reference-analysis 10、codex-verifiers 35 项分别退出 0；因原命令在 Vitest 失败处停止，这三项单独执行，未冒充一次完整 npm test 通过 |

当前剩余：新 Hook 的账户/会话/Key 归属检查、Main/助手及所有推理入口消费、实际原生缓存/撤销安全清理，以及 MIG-01/02/03 协调切换。无新业务规则阻碍；真实原生调用、同 Key 多模型/多对话、任一失效零上游、实际 CNY/许可及正式部署仍未验。本轮未调用模型供应商或产生付费请求。

### 服务端创建关联与重复交付（12:31，历史范围）

以下状态仅描述 12:31 的服务端交付快照；登录/Main 当前进展以上节为准。

- 新增 [V050](../../management/database/enterprise/migrations/V050__desktop_session_native_key.sql) 的会话 Key 关联：复用既有 Desktop 会话外键，固定首次创建规格、发送归属、原生指纹/实际期限和交付密文摘要；不存秘密，不允许重写期限或删除未知结果/清理依据。[Repository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyRepository.java) 复用原会话短 PG 提交锁，首次归属提交后才调用原生 API；重试和另一服务实例共用该关联，不能再次发送创建。
- [Service](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyService.java) 已成为会话原生适配的生产调用方。首次创建使用原会话签发时冻结的完整 duration，不重读当前配置。结果不明只查原 alias；查无结果不能证明原请求已结束，不重发。原生事实先记录，随后交付前重新核对实时账户/会话；创建中退出仍保留原生指纹供后续清理。
- 扩展[既有交付存储](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayCredentialDeliveryStore.java)，复用同一隔离 Redis 和 AES-GCM，以会话/指纹/两种原期限认证密文。PG 先固定密文摘要，Redis 再 set-if-absent；重复领取不消费原副本，也不延长 TTL。TTL 取 Java 会话与原生 Key 的较早期限。读取原副本后再核对会话，输出后的临时 char[] 清零；副本丢失保留 UNAVAILABLE，不生成替代 Key。旧任务交付仍保留 31 秒/单次 GETDEL 合同。
- 新增 [DesktopSessionKeyController](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/DesktopSessionKeyController.java) 的只读状态 GET 和受保护重复交付 POST。入口只接受正常 Desktop 会话及显式 `LITELLM_SESSION_V1`，POST 仅 `{}`、最多 512 字节；Main 当前还未调用。复用[受限输出器](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeKeyResponse.java)，秘密不进入普通 DTO/String；旧任务响应也使用该公共输出器，已检查其格式兼容。
- 原生管理传输、Redis 客户端及 D01/模型投影复用现有配置，网络 I/O 不持有 PG 事务；错误日志只记录脱敏 code、失败检查点与 sessionRef。没有新增模型客户端、后台任务、逐请求登记、发送许可、替换或续期流程。

必要新增复杂度是一条会话级持久关联和会话副本协议：旧任务绑定含 generation/执行实例且 31 秒一次消费，诊断 Key 也有独立一次领取语义，无法承载跨对话会话 Key 或重启后确认原发送归属。复用旧表身份会改变历史含义。新表只存必要关联，继续复用会话权威、原生传输、加密及 Redis；后续 MIG-04 接撤销/清理，不新建通用请求平台。

| 阶段 | 当前结果 |
| --- | --- |
| 开发交付 | 24 小时配置、原生适配、V049/V050、持久创建关联及加密重复交付服务/API 已落地；MIG-01 整体未完成，登录/Main 尚未接通 |
| 本机验收 | 服务端定向单元及 17 项真实 PG/Redis 集成通过；包含同库服务实例重建、并发和故障，但原生 API/D01 为夹具；没有验证真实登录/Hook/Main/推理链 |
| 正式验收 | 未执行；许可、真实 CNY、预算及实际部署条件仍按计划独立验收 |

设计调整阶段的文档检查（历史范围）：16 份文档的 284 处本地引用有效，该阶段没有运行应用或迁移。运行时阶段已执行下述定向检查；用户原暂存内容及 V001–V047、历史快照和旧探针字节保持。调整前探针的 `CAPABILITY_GAP` 只描述已取消的精确绝对到期目标。

## 服务端交付检查与未验范围（12:31，历史范围）

命令、源码/输出摘要和逐例结果见[本轮结构化结果](../../management/testing/results/litellm-mig01-session-delivery-20261031.json)。仅在隔离 Testcontainers PG/Redis 执行 V001–V050，原生管理 API 及 D01 planner 为明确 mock；没有连接实际 LiteLLM、供应商或共享业务数据库。

| 检查 | 实际结果及边界 |
| --- | --- |
| 编译 | `-Pdev,gen -pl ruoyi-admin -am compile -DskipTests` 通过 |
| 交付/适配器定向单元 | 首轮 63 项通过：会话副本 5、会话合同 2、原生适配器 52、既有诊断副本 4 |
| HTTP/输出器定向单元 | 后续 15 项通过：新 Controller/门禁 5、旧任务输出 2、旧诊断 Controller 3、会话副本 5；其中副本 5 项与首轮重复，不累计为新增项 |
| PG/Redis 集成 | 首轮 13 项通过，扩充到 17 项后全部通过；最后一次针对 SQL 查询合并及脱敏日志调整再次跑 17 项，仍全部通过。最后输出为 Maven BUILD SUCCESS |
| 故障/并发覆盖 | 重复交付/服务实例重建不重创不改 TTL；并发在途只发送一次；创建丢响应只查询；Redis 写入确认丢失恢复原副本；副本丢失/发布未落地不生成替代；输出失败清零后可重领；晚期 PG 提交失败不发送原生请求 |
| 失效/边界覆盖 | 创建或 Redis 读取期间退出不泄露秘密；账户失效/受限会话/伪造期限拒绝；原生先到期不交付；真实 PG 会话先到期后，即使夹具原生 Key 尚有效也拒绝交付；数据库拒绝改写期限/规格/密文摘要或删除关联；迁移重跑保留事实 |

两个到期先后的检查只覆盖 **Java 服务端交付**，不能冒充 Hook 零上游或 LiteLLM 原生过期认证通过。并发检查使用真实 PG/Redis、多服务对象及线程，没有启动两个完整应用进程；组件覆盖不代表部署拓扑验收。新 Bean 的真实原生绑定/模型投影接线仍需联验。

当时剩余包括登录/改密交付与 Main 私有接收，现已在上方当前实施节交付；当时 Main schema 拒绝新响应字段，因此不能只改服务端独立上线。新 Hook、推理、实际原生清理和新链验收仍未完成，当前结论以上方最新记录为准。该阶段供应商请求和付费增量为零，历史累计付费上限不重置。

## 较早的基础合同检查（2026-10-31 12:07，历史范围）

实际命令、运行环境、源码/日志摘要及逐例结果见[当时的结构化结果](../../management/testing/results/litellm-mig01-session-foundation-20261031.json)，原文件不改写；其中“尚无生产调用方”等状态仅描述该次快照。原始 JUnit/Maven 输出可能含临时测试凭据，保留在本机临时目录及 `target`，没有复制进仓库。这组结果只覆盖当时组件，不替代新链路验收。

| 检查 | 实际结果及边界 |
| --- | --- |
| 后端单元 | `NativeSessionKeyContractTest`、`NativeV1ContractsTest`、`NativeV1AdminAdapterTest`、`EnterpriseAccountPolicyTest`、`NativeBudgetManagementContractsTest` 共 85 项通过；原生 API 为本地 HTTPS 夹具 |
| PG/Redis 定向集成 | 首轮所选 56 项中 53 项通过、3 项失败；修正夹具/断言后只复测这 3 项，全部通过。没有将两轮记为一次 56 项全绿或完整后端基线 |
| 会话覆盖 | Desktop 默认 24 小时、Web 八小时、受限改密流程、配置只影响新会话及数据库禁止延长旧期限；不含 Key 登录交付与 Hook |
| 预算覆盖 | LIMIT 0 的合同、数据库持久化、原生调用参数及查询展示；保留原周期/消费和员工首次空额度规则。原生管理 API 使用 mock，没有验证真实网关零预算执行 |
| 前端 | 三份定向单元共 39 项通过；测试/应用类型检查、oxlint、Umi setup 及生产构建退出 0。构建有 Rollup 注解/弃用及 chunk 体积警告；修改的浏览器 E2E 尚未执行 |
| 差异与隔离 | `git diff --check` 通过；原暂存差异及清单中 70 个保护文件摘要不变，没有修改 Desktop/client 或禁止的 app-server 目录；只迁移隔离 Testcontainers PG，本轮容器已自动退出 |

实测中发现并解决的问题：首次真实 Desktop 测试被 V009 的八小时上限拒绝，新增 V049 解决；随后三个失败分别来自直接 Sa-Token 夹具缺少 User-Agent、按字符串/精确 scale 比较 PG 零金额，以及员工初始化误传零额度。已补齐夹具、按数值比较金额并保留员工首次空额度规则，定向复测通过。最初 HTTPS 夹具因沙箱不允许监听而失败，取得本地监听权限后重跑通过；前端 pnpm 包装进程无输出后中止，改用项目已安装 CLI 完成同范围检查。

基础合同阶段尚缺持久会话 Key 关联和重复交付；其中服务端部分现已在上方“服务端创建关联与重复交付”中交付。MIG-02/03 尚未切换，不能发布新推理链；当前剩余与未验范围以上方最新结论为准。

## 调整前探针记录（历史范围）

以下保留当时的运行时代码核对、探针原始结果、复现命令和未实施的提案。八小时、同刻到期及等待技术范围确认均只适用于调整前阶段，以本页上方当前决定为准。

### 已核对与交付

- 已读取根目录、`management/AGENTS.md` 及管理端编码技能，保留开始时已暂存的文档修改。
- 复用点：`EnterpriseSessions.issueDesktop()` 已建立独立 Desktop 会话、固定八小时期限和持久会话关联；`requireDesktopOriginCommit()` 已提供账户、用途及撤销复核。Main 的 `SessionStore` 已提供系统加密存储及退出意图，`AuthService.refresh()` 核对原会话而不续期。
- 现有 `NativeV1Contracts.KeySpecification` 为单 route、任务绑定和 300 秒，现有两种 Key 交付存储分别受旧任务/诊断身份及一次领取约束。不能把旧 DTO 或历史 Key 直接改义为新会话凭据。会话关联仍需后续增量实现；尚未新增 SQL 或改变旧链路。
- 新增[可复现原生能力探针](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/probes/litellm-session-key-expiry.py)，结果为[原始 JSON](../../management/testing/results/litellm-mig01-native-expiry-20261031.json)。探针只调用已安装的请求 DTO 和时长解析器，没有运行 HTTP、数据库或推理。复现时使用该快照中的脚本和当时的镜像。

### 缺口与证据

调整前的业务审查第 5.3 节、执行合同第 1 节和 T01 第 2 节曾要求 `nativeKey.expiresAt == session.expiresAt`，并明确重试不得延长原期限。固定原生接口目前无法精确表达这个要求：

| 核对项 | 实际结果 |
| --- | --- |
| 镜像 | `sha256:582b432ef8efe12537e037d051817ecf0db359c641d9456557cdeba541133026`，现有本机 `246c0e12-atomic-admission-r1-20261026` |
| 已安装版本 | core `1.106.0`、enterprise `0.1.76` |
| `GenerateKeyRequest` 提交 `expires` | `model_dump(exclude_unset=True)` 丢弃该字段 |
| `UpdateKeyRequest` 提交 `expires` | 同样丢弃该字段 |
| `duration_in_seconds("59s")` | 返回整数 `59` |
| `duration_in_seconds("59.5s")` | 抛出 `ValueError`，不接受小数秒 |
| 生成 handler | 安装包 `proxy/management_endpoints/key_management_endpoints.py:4782` 的 `generate_key_helper_fn` 没有绝对到期参数；4862–4867 按原生 `datetime.now(timezone.utc)` 加整数秒计算 |
| 更新 handler | 同文件 2675–2683 将 duration 转为原生当前时间加整数秒；重新更新仍不能保证精确相等 |

上述四份源码的 SHA-256 已保存在原始结果中，探针遇到版本或源码不匹配会直接拒绝，避免将其他环境的结论套用到本次。先前交互探针的非零退出来自预期的小数秒解析异常；最终归档探针捕获该异常并以结构化字段记录，命令退出为 0，表示探针完成，**不表示 MIG-01 验收通过**。

从原会话期限减去 Java 当前时间再传整数 duration，只能近似对齐：Java 计算、网络传输、原生处理各有延迟，原生还会带自身时钟与微秒；减一秒则可能提前失效。Hook 到期拒绝也不能把原生到期字段变成同一时刻。因此没有将这些做法实现为默认回退。

复现命令（仓库根目录，要求该镜像已在本机）：

```sh
docker run --rm --pull=never --network none \
  --label daswork.validation=mig01-native-expiry-20261031 \
  --mount type=bind,source="$PWD/management/testing/probes/litellm-session-key-expiry.py",target=/tmp/litellm-session-key-expiry.py,readonly \
  --entrypoint /app/.venv/bin/python \
  sha256:582b432ef8efe12537e037d051817ecf0db359c641d9456557cdeba541133026 \
  /tmp/litellm-session-key-expiry.py
```

### 调整前的绝对到期兼容补丁提案（已撤销，未实施）

在设计调整前，曾为八小时同刻到期的旧目标暂停相关实现，并提出以下最小兼容方案。2026-10-31 用户改为原生同一时长分别计时后，本提案已撤销，不再等待批准，也未实施：

1. 在固定 LiteLLM 导出源码上增加显式、带时区的绝对到期输入，贯穿生成 DTO、有效 Key 核对和实际生成 helper；兼容原有 duration 调用。Java 只提交原会话绝对期限，并查询原生实际值严格核对。
2. 用独立补丁 ID、输入/输出源码摘要和镜像身份管理，复用仓库已有受控原生补丁构建机制；不修改参考工作树，不改变许可检查、计费或预算执行，不直接访问原生数据库。
3. 补丁确认后才开展实现及隔离 HTTP/PG 验证，包括未来/过去/无时区、冲突参数、丢响应、重试和精确读回；不能以本次 DTO 探针代替这些验证。

该方案新增一个受限原生接口字段，原因是现有相对时长不能满足精确绝对期限。它复用原生生成/持久化和缓存路径，不增加轮换、替换 Key、后台续期或另一套认证平台。尚未实施补丁；也尚未发现或认定 L07 原地更新无法满足组织授权场景，不触发替换 Key 设计。

### 调整前探针阶段结果与未测（历史状态）

| 阶段 | 本次结果 |
| --- | --- |
| 开发交付 | 完成前置代码核对和可复现探针；MIG-01 运行时实现未完成，等待上述技术处理范围确认 |
| 本机验收 | 固定镜像的 DTO/解析探针已执行，发现能力缺口；登录交付、并发、故障及新推理链未验收 |
| 正式验收 | 未执行，许可、真实 CNY、预算及实际部署条件仍按计划独立验收 |

探针 Python 语法检查和 `git diff --check` 通过。没有修改 Java、TS、生产 Python、SQL、运行配置或历史报告；因此未运行应用基线。没有启动持久服务、迁移数据库、生成 Key 或调用供应商；本次费用增量为零，既有累计付费上限不重置。

MIG-02/03 依赖此会话合同，尚未推进或切换；MIG-04–12 也未宣称完成。旧新写、必要清理和未知结果查询未被提前删除。该阶段的技术处理范围确认已被本页当前决定替代，后续从默认 24 小时的 MIG-01 实现继续。

# LiteLLM 旧链路退出方案与代码依赖清单

> 此清单用于按原操作、旧存量和当时的版本追溯，不是新部署步骤。当前版本只保留必要历史读取与清理；原开发卷未被迁移或清空。范围见[1.109.1 清理与复测](litellm-enterprise-license-free-execution-plan-20261127.md#2026-11-29-开发环境清理与复测)。

2026-11-06 当前旧存量接续（11 月 5 日执行）：[本机核对](litellm-legacy-stock-current-development-20261105.md)第 1 轮 `88d16d12` 退出 0，三个已停止 PG 卷经只读复制/无网络副本查询，原卷 4556 个常规文件内容 SHA 保持、临时副本清空；原 28/8 容器及 12 个旧候选身份保持。仅 gateway_validation.public 原生 Key 表实测 0 行，其他目标 Java 表缺失，旧关联 Key/UNKNOWN/CSV 仍未观测，不能据缺表、停止或空表认定排空。现有读取/原期限/清理责任已定位并保留；正式 host/入口清单及负责人待补，共享切换未执行。原生产镜像完整构建及 enterprise-native 正常聊天/注销已有独立通过，旧下载失败仅属历史；零模型/付费，正式验收和全包未完成。

2026-11-05 前批退出核对（保留原范围，构建后续以上方当前记录为准）：[接续记录](litellm-continuation-development-20261105.md)仅覆盖当前本机 Docker context，12 个候选旧企业/管理/原生验证服务均停止、PID 0；完整部署 host/进程/辅助入口和旧 Key、UNKNOWN、CSV 存量仍未核验。原生产前后端镜像本批仍在外部下载阶段失败，未生成产物。不能据容器停止或源码零引用认定排空，继续保留原读取、期限与必要清理；共享切换未获本轮授权。

2026-11-05 当前接续：[统一原生执行](native-execution-unification-plan-20261104.md)已实现并通过 12/12 组实际本机联验，最终 Stop 第 4 轮及默认完整 Desktop 测试均通过；终端归属/竞态/账户布局和 Stop 不再待确认。该本机结果不证明生产镜像构建、协调共享切换或实际旧存量已退出，旧读取、UNKNOWN 与清理责任继续保留。全包剩余项及三阶段进度见[进度核对](litellm-progress-review-20261105.md)；下方 2026-11-04 的 Stop 待确认等表述仅属原批次历史，不覆盖本段最新结论。

2026-11-04 MIG-11 生产构建补验：[两轮记录](litellm-mig11-production-build-development-20261104.md)均未通过，后端停在 Docker Hub token 下载超时；前端首轮连接重置、第二轮到达原定 20 分钟截止时间，均未进入应用编译，未生成生产镜像。短连通性 200 不能替代完整构建，也不能将其写成 Docker 全局不可用。9 份部署输入、原 28/8 容器与 Git 暂存区保持；两项诊断字段错误及原结果保留并明确修正。Stop 相关修复继续待确认，原 profile 聊天/注销通过结论保持，整体与正式验收未完成。

2026-11-04 MIG-11 当前配置修复：[网关身份接线记录](litellm-mig11-profile-wiring-development-20261104.md)已按用户授权补齐必填 `ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID`、生产 Compose/profile、环境示例和测试入口，保留原注册及 LIVE 归属校验，不选择列表首项。6 项 Spring 测试、4 项 Compose 配置检查及后端打包通过；最新第 4 轮生产 profile 实际正常聊天、页面注销和原 Key 清理的 8 个检查点同次通过，运行中构建与源码封存匹配，原 28/8 容器身份、状态及端口保持，本轮专属资源已清理。第 1/2 轮 Docker 预检查超时及第 3 轮服务启动超时保留，旧超时原因未追认。严格 OpenSSL 3/TLS、模拟许可/本地合成上游、零付费；共享切换和正式验收未完成，原三个业务待确认项继续暂停。

2026-11-04 MIG-11 授权接线前的历史范围：[生产 Compose/profile 会话记录](litellm-mig11-profile-session-development-20261104.md)第 3 轮整组失败，完成前 5 检查点，聊天停在 Bootstrap 配置读取。确定存在 gateway-service-id 配置遗漏，实际失败阶段与该路径一致；原轮次未捕获具体后端抛出点，不能视为唯一根因已验证。前两轮数据库引导竞态失败保留；该三轮的严格 OpenSSL 3/TLS、构建及原 28/8 容器核对保持原日期与范围。

前批部署进度（2026-11-03，启动及拒绝场景）：[实际启动增量](litellm-mig11-native-deployment-start-development-20261103.md)复用[前批可选接线](litellm-mig11-native-deployment-wiring-development-20261103.md)，第三轮在独立项目同次完成真实 Java/原生启动、凭据及 mTLS/未知会话拒绝，前两轮失败保留；没有模拟许可或模型调用，共享部署未切换。测试声明文件未替代当前 host/PID/入口采集证明，不证明存量退出、SQL 依赖解除、正常推理或协调切换完成，原结果查询、UNKNOWN 和安全清理继续保留。

日期：2026-10-30；更新：2026-11-01（公开旧员工执行及延期诊断入口退出增量；补充普通调岗认证版本与 Team 成员清理调整；L07 原地更新、默认 24 小时及同一时长分别计时不变）。依据[业务审查](litellm-integration-business-logic-review-20261028.md)，初始代码核对提交 `73b32fef87ffe5b9c0bf03e9db499f3f0d8fb8eb`。本文维护退出对象和责任；代码已按实施包部分调整，实际退出及验证范围以开发记录为准，历史文件/记录和必要清理责任保留。当前任务状态与实施包统一见[执行计划](litellm-a04-implementation-plan.md#4-可执行实施包)。

## 1 退出对象与保留责任

| 链路/实证入口 | 2026-10-30 核对的旧依赖 | 退出或调整 | 必须保留/复用 |
| --- | --- | --- | --- |
| [NativeV1Contracts](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1Contracts.java) 的 KeySpecification/generateBody | 单 route、task binding、duration=300s、auto_rotate=false | MIG-01 改 employee/session 多模型，duration 与会话配置时长一致、默认 24h，原生按创建时刻计时；撤出任务级签发前提，不扩展绝对 expires | 原生 Key API、可信主体/完整 Tags、非自动轮换；有效会话关联、原生实际期限与加密交付 |
| [EnterpriseSessions](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseSessions.java)、[DesktopAuthController](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/DesktopAuthController.java)、[AuthService](../../desktop-app/src/main/auth/AuthService.ts) | 现有实现为八小时登录、me 与撤销；未形成目标即时 Key 交付 | 正常 Desktop 改为默认 24 小时；登录成功即接创建交付与分别就绪状态，区分会话和 Key 的期限；refresh 仍只核对，不延寿；既有会话不改期 | 认证版本、audience/purpose、原会话撤销及 Main 私有秘密；Web/受限会话的原期限规则 |
| [EnterpriseOrganizationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseOrganizationService.java)、[EnterpriseImportService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseImportService.java)（2026-11-01 补核） | 普通调岗递增 auth_version，导致会话失效并触发原 Key 安全清理 | 已修复普通编辑/导入调岗递增认证版本的旧触发，保留数据/组织版本并复用 D01 和现有 Key 同步；已接新 Team 成员准备和原 Key 迁移，双客户端普通/导入及受控部分失败人工重试见[本批](litellm-mig04-multiclient-reconciliation-development-20261101.md)；未新增旧成员删除，相关 Key 迁出或安全清理确认后才按需移除，失败/未知/部分成功不得提前 member_delete | 退出/禁用/重置等明确安全撤销、认证版本检查及原 Key 清理；管理角色/范围收窄等独立安全规则；原失败与历史归属不改写 |
| [NativeRequestRegistrationStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeRequestRegistrationStore.java)、[NativeRequestAdmissionStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeRequestAdmissionStore.java) | V2 登记/证明、hold、task 限额和最终发送占用 | MIG-02 退出登记/确认/计次/发送许可写入和专用 HTTP；Hook 改用户会话归属检查；2026-11-03 [V2 登记/prove/admit 生产者](litellm-mig11-request-write-retirement-development-20261103.md)已裁除，原查询与必要清理保持，其他生产者及部署/SQL 退出仍待核对；V1 状态见下行 | 服务身份、实际 Key 标识、必要错误/请求 ID、旧结果查询 |
| [GatewayRequestHoldStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayRequestHoldStore.java)、[DesktopRequestHoldService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/DesktopRequestHoldService.java) | V1 hold 观察、Main 确认与发送领取 | 2026-11-03 [V1 生产者退出](litellm-mig11-hold-write-retirement-development-20261103.md)：移除 observe/confirm/claim，现行身份校验后 410；本机选定验证通过、1 项可选演示跳过，部署实际存量及整包正式验收仍待核对 | 当前身份/原归属历史查询、期限、UNKNOWN、取消/完成及认证失败安全收尾；不新增或恢复发送许可 |
| [hooks.py](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/hooks.py)、[atomic_admission.py](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/atomic_admission.py) | pre-call observe → 等待 Main 证明 → deployment claim | 替换整段依赖，不能只跳过 observe 仍让 claim 依赖旧状态；注册/轮询/任务 deadline 退出 | 原生认证对象一致性、用户会话检查、原生权限预算及网络超时 |
| [NativeExecution](../../desktop-app/src/main/taskExecution/NativeExecution.ts)、[NativeRequestRegistration](../../desktop-app/src/main/taskExecution/NativeRequestRegistration.ts)、[NativeRequestHoldProof](../../desktop-app/src/main/taskExecution/NativeRequestHoldProof.ts)、[TaskService](../../desktop-app/src/main/taskExecution/TaskService.ts) | Main 查找/签名、任务 Key、候选交接、累计期限；各受管入口共用编排 | MIG-03 删除专用发现/证明/轮换/任务计时调用及新记录；同步 preload/shared/前端状态消费 | 真实 thread/turn、owner、journal/原结果、Stop、工作区/工具/审批及有界恢复 |
| [DesktopTaskService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/DesktopTaskService.java)、[DesktopGenerationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/DesktopGenerationService.java) | 旧 task/generation challenge/create 与 preparation | 2026-11-03 [写生产者退出](litellm-mig11-task-write-retirement-development-20261103.md)：四入口认证后 410，旧 preparation 生产类已删除并归档；本机第四轮其余检查通过、第五轮失败用例定向通过，部署实际存量及正式验收待核对 | 原 task/thread 归属、operation 回执、期限与受权历史读取；历史写只在显式测试夹具中保留 |
| [NativeBusinessRequestAuthority](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.java) | 旧 turn/goal-turn 激活、候选 adoption 与 dispatch 回调 | 2026-11-03 [旧激活写退出](litellm-mig11-activation-write-retirement-development-20261103.md)：删除激活生产类、确认/接纳写，保留协议回调明确 410；第二轮本机选定验证通过，实际部署/存量及正式验收待核对 | 原当前来源、归属/授权、已发送期限和历史解释；L07 原地会话 Key 更新及安全清理保持 |
| [DesktopCredentialReplacementService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/DesktopCredentialReplacementService.java)、[DesktopReplacementKeyService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/DesktopReplacementKeyService.java) | 旧凭据续期/准备与候选 Key 挑战/签发/领取 | 2026-11-03 [旧候选写退出](litellm-mig11-replacement-write-retirement-development-20261103.md)：五入口认证后 410，专用续期准备类和工厂删除，第一轮本机选定检查同次通过；部署实际存量及正式验收仍待核对 | 原操作回执/UNKNOWN 查询、原归属/期限及必要安全清理；历史写只在显式测试夹具保留，L07 原地更新不变 |
| [DesktopCredentialService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/DesktopCredentialService.java)、[GatewayCredentialService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayCredentialService.java) | 原任务 Key 挑战/签发/领取、网关创建/交付与持久意图 | 2026-11-03 [旧 Key 写退出](litellm-mig11-execution-key-write-retirement-development-20261103.md)：三个任务入口认证后 410，内部生产者及专用意图类移除，构造依赖收缩；本机分轮结果保留，实际部署与正式验收待核对 | 原操作/Key/日志查询、UNKNOWN、撤销清理及共用原诊断格式；当前会话 Key 不变 |
| [GatewayBindingLeaseService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayBindingLeaseService.java) | 旧任务租约 issue/renew 与续期窗口 | 2026-11-03 [旧租约写退出](litellm-mig11-execution-key-write-retirement-development-20261103.md)：生产不再签发或续期；历史写仅供显式测试，实际存量/SQL 依赖待核实 | 原 get、revoke、expire、归属/原期限和安全清理，不重开或延长旧租约 |
| [NativeBusinessRequestAuthority](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.java) | 旧逐请求来源、认证观察与候选准备来源回调 | 2026-11-03 [来源退出](litellm-mig11-admission-scope-retirement-development-20261103.md)：currentCommit/authenticatedObserveCommit 明确 410，旧范围构造及候选来源仅在显式历史测试中；应用本机选定范围通过，部署实际存量和正式未验 | 原 V1/V2 已发送期限、签名/归属/时钟和必要安全清理；不创建新来源或许可 |
| [ExecutionAdmissionPolicy](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/ExecutionAdmissionPolicy.java) | 旧任务准备及 Admission 结果类型 | 2026-11-03 [准备退出](litellm-mig11-admission-preparation-retirement-development-20261103.md)：prepare/专用结果类型退出生产，原准备仅在显式历史测试夹具；应用首轮编译失败后第二轮选定本机检查通过，实际部署/SQL 存量及正式未验 | 原 requireCurrent、Scope/Profile、配置/事务及错误保护；只核对原已发送范围，不成为正常 Hook 准入合同 |
| [TaskExecutionLimitService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/TaskExecutionLimitService.java) | TASK_LIMITS_V1 配置/初始化、旧累计/期限与 SQL guard | 2026-11-03 [配置与初始化退出](litellm-mig11-task-write-retirement-development-20261103.md)：生产不再解析配置或 freezeConfigured；历史读取、原期限及 guard 保留，待实际调用方/存量/SQL 依赖逐一核对后退出 | task/thread 永久归属、真实执行/未知事实与必要安全清理；不删除 app-server 原有执行管理 |
| [NativeModelPermissionSyncWorker](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelPermissionSyncWorker.java)、[NativeModelPermissionRevocations](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelPermissionRevocations.java) | Team 同步/观察定时、旧/候选 Key 撤销 | MIG-04 改会话 Key 原地更新；若证实更新不足，停止相关开发并提交替换设计待用户确认，不沿用旧候选替换链作为默认回退；同步失败停在可见未完成，管理员核对重试；核查已有自动失败推进，不能沿用为隐式重试 | D01 计算/版本、最新授权覆盖、必要状态；L10 安全失效清理单独保留 |
| [NativeCredentialCleanupWorker](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeCredentialCleanupWorker.java) | 不依赖旧会话仍登录的原 Key 清理重试 | 适配会话撤销与存量旧 Key 精确目标；任务终态不再清理共享 Key | 退出/禁用后原生撤销未确认的继续清理、脱敏错误及结果 |
| [NativeProviderCredentialService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeProviderCredentialService.java)、[Capabilities](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeProviderCredentialCapabilities.java) | replace 预登记、HMAC、claim；resubmit；能力依赖 HMAC，deleteReady=false | MIG-05 已接直接保存/覆盖及旧公开写入口关闭；2026-11-02 [生产旧写编排](litellm-mig11-credential-write-retirement-development-20261102.md)及专用 Spring HMAC 配置依赖已裁除，历史构造仅在测试中；历史类型/观察协议仍保留。能力展示不再依赖 HMAC；MIG-08 的 deleteReady 仅表示适配配置，不证明删除成功 | 原生保存、权限/输入/秘密清理、必要关联、既有日志；不删除其他用途命令认证 |
| [NativeModelCatalogService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCatalogService.java)、[NativeModelCredentialReferences](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeModelCredentialReferences.java) | route=模型/映射/价格组合，credentialAdoptionPlan 关联旧 operation/send_state | MIG-05/06 关联改原生凭据 ID；价格更新不强制新 deployment；解除只服务冻结/采用证明的门禁；2026-11-02 [旧候选/价格及注册生产者](litellm-mig11-model-write-retirement-development-20261102.md)已裁除，当前映射和历史读取保持 | 稳定模型身份、必要业务版本/当前绑定、历史记录和原生价格字段规范化 |
| [NativeModelQualificationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelQualificationService.java)、[ActivationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelActivationService.java) | 选定诊断报告及成本/来源/激活回执影响资格 | MIG-07 接当前部署基础 /health，拆延期报告和秘密采用证明强依赖；费用独立；2026-11-02 [报告激活/回退旧编排](litellm-mig11-model-write-retirement-development-20261102.md)已裁除，仅留历史请求结构，当前配置启用独立保留 | 必要当前配置/凭据/价格/授权/预算及并发、未决安全条件，历史报告只读 |
| [NativeModelRetirementIntentRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelRetirementIntentRepository.java)、[DeletionRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelDeletionRepository.java) | 旧退役意图/引用排空/精确删除组件 | MIG-08 模型及凭据手动删除后端已接，采用持久原命令/原生确认及并发保护，不复用价格退役/排空门禁；管理确认/原查询页面及真实公共 API/固定镜像闭环已接，见[页面记录](litellm-mig08-deletion-ui-development-20261101.md)；前批后端证据见[模型记录](litellm-mig08-model-delete-development-20261101.md)、[凭据记录](litellm-mig08-credential-delete-development-20261101.md) | 旧组件/记录保留原范围查询及必要清理，不接自动扫描/退役；精确目标/未知查询及凭据全部当前绑定保护仍保留 |
| [NativeUsageExportService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageExportService.java)、旧自定义 CSV 渲染器、[UsageExportControl](../../management/frontend/src/pages/admin/ai-overview/UsageExportControl.tsx) | 原 View 签名、V019 文件、SHA、原期下载/清理 | MIG-10 已接原生 V2 下载；V1 创建 410，概览签名和只服务新建的渲染器退出，见[本批记录](litellm-mig10-native-csv-development-20261101.md)；V1 GET/校验/清理继续保留，实际存量清空后再删下载/清理/存储 | 当前权限及输出前复核、原生 CSV 容量/安全；旧文件维持原会话、范围、SHA 和原有效期，不提前清理或延寿 |
| [AdminTaskTraceReadService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/AdminTaskTraceReadService.java) 及既有日志查回 | 原查回依赖 A09/原准入及 task Key 查询 | MIG-10 已接独立 `GET /enterprise/ai/native-logs`、业务筛选/分页及页面，见[日志增量](litellm-mig10-native-logs-development-20261101.md)；旧查回保持历史职责，不继续 A09/Key 诊断产品化 | 必要后台关联、白名单日志、历史查询组件；不建完整采集平台；实际 writer/完整新链及正式验收另验 |

以上是定向阅读的主要落点，不宣称全库调用图已完成。实施包提交前必须用 `rg` 核对同名导入、HTTP 调用方、SQL 外键/触发器、配置注册、测试夹具和 UI 状态消费；文件存在不等于可整文件删除。

## 2 存量与持久化

| 存量 | 处理方式 | 退出条件 |
| --- | --- | --- |
| 旧活动 task/generation/请求及 UNKNOWN | 停止接受新的旧链工作；已开始执行按原身份中断/收尾及只读查询，不伪造成功或补发；不直接转换成新会话请求 | 无旧链可发送执行及待处理清理责任；永久历史仍可按权限读，不要求费用全量结清才能删除模型 |
| 旧任务 Key/候选/交付 | 原关联精确撤销和清理，不能改成新会话 Key 或交给另一员工；新会话 Key 不被旧任务结束清理误删 | 所有旧可用 Key 已到期或确认撤销；未知清理有明确责任，未完成不删处理器 |
| 旧凭据未发送意图 | 核对确实未发送后按现状终止，保留记录；新保存不续旧 operation | 旧新写/恢复入口关闭，未发送存量已终止 |
| 已发送/未知凭据保存 | 查询原生现状和原结果，不重放秘密；查到对象不伪认原值，无法确认继续待确认 | 必要业务关联迁移且没有依赖旧编排的待处理操作，再退出其专用处理器 |
| 历史价格/部署/报告 | 保留记录原身份与来源；新价格更新不强制写冻结快照，费用读原生日志 | 当前读写/资格不再依赖取消的冻结保证；旧历史仍可追溯 |
| L12/L13/S02/A09 组件与记录 | 本期不继续产品化/专项验收；解除核心依赖、收敛公开入口，保留组件及历史和存量凭据清理 | 不作为整项删代码理由，也不标已完成 |
| 旧 CSV | 原所有者/会话/范围/有效期只读，保持已有清理，不提前删除或延寿 | V1 新建已停；存量文件及清理责任为零，再退出旧下载/清理/专用存储 |

SQL 关注范围包括 V009 基线中的任务/凭据/限额关联、V019 导出、V020–V030 替换/交付/清理、V031–V038 权限同步、V039–V042 登记/准入/期限、V043–V047 权限/来源/闭合。编号只定位现有依赖，不代表整组删除：例如 V029 的撤销清理、V031 的 D01、V047 的真实终态可能仍有用途。已应用文件不改字节，使用新增迁移拆除确已退出的约束/函数/列，不自动清库/清卷。保留历史回执版本，不用改写旧 JSON 达成新合同。

只有必要会话—Key 关联和当前模型—凭据绑定无法用现有结构准确表达时才新增/调整持久化；先选择复用或替换旧关联，不建全量镜像。业务校验围绕信任边界和关键提交，不能为了简化整段删除共享权限/审计。

会话与 Key 分别计时后，状态及清理使用各自实际期限。Java 会话到期立即阻止 Hook 准入，但不等于原生 Key 已到期或删除；必要关联保留至原生期限已过或撤销及存量清理责任确认完成。不能按会话期限提前销毁原生 Key 的未知结果查询和清理依据，也不为到期差异另建清理平台。

## 3 切换顺序与失败处理

L07 调岗不再按安全撤销切换：普通调岗不递增 `auth_version`，不重签或延长原会话及 Key；复用现有会话 Key 更新/读回。固定版 `/team/member_delete` 会删除该用户在指定 Team 下的 Key，只有相关 Key 已迁出或完成安全清理后才按需调用。授权同步失败保留登录、显示未完成并由管理员核对重试；退出/禁用/重置先阻止后续 Hook 准入，必要原生撤销失败继续清理。具体四条及验收见[业务审查第 5.8 节](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)，该旧触发已在普通编辑/导入路径修复，新 Team 成员准备与原 Key 更新已接通；[双客户端本批](litellm-mig04-multiclient-reconciliation-development-20261101.md)完成选定本机整组，未知写入、完整预算/缓存/安全矩阵及实际部署仍待验。

1. **先接新合同和必要关联。** 在隔离环境完成 MIG-01–04 及管理路径对应实施包，明确 Java/Main/Hook/助手的兼容版本；拒绝旧任务 token 语义混入新会话入口。
2. **停止旧新写并列出存量。** 切换窗口禁止新建旧登记、旧任务 Key/轮换、旧秘密保存意图和旧 CSV；用现有状态/日志记录本次范围，不新建迁移平台。旧活动执行先按现有中断/收尾处理，未知只读查询。
3. **协调切换全部调用方。** 受管推理、辅助入口与 Git 同时满足新会话 Key/Hook 合同；管理端切直接保存、基础检查和原生导出。旧客户端/版本不兼容明确提示更新或拒绝，不能自动回旧签名链。
4. **验证后退出专用路径。** 以可执行新链证据及第 2 节存量条件删除无用途 API/worker/UI/配置/SQL 依赖，保留历史/清理/其他用途认证；仅文档或代码零引用不能证明存量责任完成。
5. **失败不重放副作用。** 新链未满足合同则阻止对应新模型请求，保留登录及原结果查询/必要清理；修复后复验受影响部分。任何部署回退都必须核对已有新会话 Key、旧存量和数据库兼容，不能把新记录降格解释成旧任务凭据或自动再执行。实际部署操作另按发布授权进行。

新会话 Key 路径与旧任务 Key 不作为长期可切换的两套正常实现；兼容仅限明确版本的原记录读取/收尾。退出条件不等于恢复复杂模型/凭据引用排空门禁：L17/L18 的手动删除前提仍只有已确认的停用、当前绑定及必要并发保护。

## 4 验证交接

复用现有 NativeV1Contracts、NativeProviderCredential、权限同步/预算/导出 Java 测试，Main NativeExecution/TaskService 与助手测试、Hook `native-policy-v1/tests`、管理浏览器用例及 K/H 入口清单；按新规则改断言，不保留已取消的限额/轮换为必过行为。历史报告文件不重写。

完成要求：新链覆盖计划 AC-01–12 的相应部分、旧路径停止新写、旧记录/文件/凭据责任可解释、公共认证/owner/清理未误删。原有失败或未测只按其实际范围列出，不能靠删除测试、延长超时或拼接旧报告关闭。文档检查和代码验收分别记录。

2026-10-31 MIG-06 阶段出口：新增当前配置 PUT/GET，稳定模型 ID/route 的原生 PATCH 已接通；旧公开价格登记 POST 返回 410，页面不再提供新建旧候选。旧内部注册/成本/诊断消费者尚未全部退出，不能删其历史和未知处理；MIG-07/11 继续解除资格/启用依赖。新增 V057 仅保存稳定当前关联及原命令去重、原写回执/未知查询所需非秘密事实，未改写已应用迁移；必要性和实证范围见[MIG-06 开发记录](litellm-mig06-development-20261031.md)。

2026-11-01 MIG-07 员工目录阶段出口：公开 `/desktop/ai/models` 及 Main 新工作采用 V2 当前保存命令/确切 route，不再依赖活动价格版本；登录 Key 规划直接复用 D01 routes。原有本地 V1/V2 选择按原身份保留，旧格式不能新发会话工作，原结果读取和 Stop 不改写。旧内部执行/诊断消费者及其公开入口尚未全部退出，MIG-11 继续按存量条件处理；没有删除历史记录或改写迁移。组件验证与真实 app-server 本地夹具分别记录，不计实际 LiteLLM/Renderer 同次整链，见[目录记录](litellm-mig07-desktop-catalog-development-20261101.md)。

2026-11-01 MIG-11 入口阶段出口：现有认证过滤器已关闭 14 个 Desktop 旧任务/Key/候选/证明写入口和 4 个网关旧 hold/registration 创建及发送许可写入口，正常身份返回明确 410，先前认证拒绝继续保留；原结果 GET、原目标撤销、请求 cancel/finish/认证失败收尾及当前会话入口保留。没有删除组件、清空存量或改写 V001–V062；延期诊断、旧内部消费者、实际部署/存量及 SQL 依赖仍需逐项处理。本批范围及实际分轮验证见[入口开发记录](litellm-mig11-execution-entry-retirement-development-20261101.md)，不作为 MIG-11 整包或协调切换完成证据。

2026-11-01 MIG-11 延期诊断阶段出口：七个新执行入口在既有认证后关闭；旧诊断工作者对排队/就绪/检查任务仅关闭执行资格并清理原 Key，不再签发/交付。原结果接收、历史与必要清理保留；页面不再新建诊断、启动桌面或按历史报告激活/回退。未删除诊断组件或改写旧迁移，其他旧命令/内部消费者、部署切换和实际存量继续待验。实际分轮检查及限制见[诊断退出记录](litellm-mig11-diagnostic-retirement-development-20261101.md)，不计为 MIG-11 整包完成。

2026-11-01 MIG-11 旧消费者阶段出口：历史报告激活/回退两个 POST 在原认证后关闭；旧激活、模型注册和凭据工作者终止尚未发送/提交的旧任务，不再新建模型、等待秘密或提交旧报告绑定。原成功回执不重复应用，已发送模型/凭据仍保留原对象查询、UNKNOWN 和必要清理。历史 SQL/协议测试使用明确的测试专用夹具，与生产工作者退出检查分别记录；未将旧能力重新接入当前资格或启用链。其余旧内部消费者及 Main 不可达新写代码、部署/实际存量和 SQL 依赖仍待退出；详见[旧消费者增量](litellm-mig11-legacy-consumers-development-20261101.md)，不计为协调切换完成。

2026-11-01 MIG-11 Main 编排阶段出口：删除 `LegacyTaskService` 内旧新建聊天/任务、准备、签发/领取、发送许可与轮换调用路径及失效内存状态；终态新上报已退出，Stop 保留一次原代次围栏及必要清理。原操作 GET、历史 Git/工作台读取和永久归属保持。旧流程测试源码单独归档，不作为现行链路通过证据；[桌面退出记录](litellm-mig11-desktop-legacy-retirement-development-20261101.md)说明实际检查。未宣告其他旧组件、部署、SQL 依赖或存量已退出，未删除未知记录或改写 V001–V062。

2026-11-01 MIG-11 普通登录自动诊断退出：真实企业入口发现 Main 在登录、冷启动和再次登录时仍自动发布旧诊断准备，先建立了三份旧执行证明。已移除普通工作台的自动发布接线，修复后同一场景旧证明/诊断准备请求和七类相关表新增均为零；组件、历史和清理保留，真实线程启动的助手校验不受影响。见[会话入口增量](litellm-mig12-desktop-session-entry-development-20261101.md)。该场景没有实际 LiteLLM 推理，不证明其他旧组件、部署或存量已退出。

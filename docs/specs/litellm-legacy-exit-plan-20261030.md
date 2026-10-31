# LiteLLM 旧链路退出方案与代码依赖清单

日期：2026-10-30；更新：2026-10-31（L07 原地更新及替换设计的确认边界）。依据[业务审查](litellm-integration-business-logic-review-20261028.md)，代码核对提交 `73b32fef87ffe5b9c0bf03e9db499f3f0d8fb8eb`。本文是待执行方案，未删除代码、运行任务、文件或数据库记录。当前任务状态与实施包统一见[执行计划](litellm-a04-implementation-plan.md#4-可执行实施包)。

## 1 退出对象与保留责任

| 链路/实证入口 | 当前依赖 | 退出或调整 | 必须保留/复用 |
| --- | --- | --- | --- |
| [NativeV1Contracts](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1Contracts.java) 的 KeySpecification/generateBody | 单 route、task binding、duration=300s、auto_rotate=false | MIG-01 改 employee/session 多模型、绝对到期对齐；撤出任务级签发前提 | 原生 Key API、可信主体/完整 Tags、非自动轮换；有效会话关联与加密交付 |
| [EnterpriseSessions](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseSessions.java)、[DesktopAuthController](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/DesktopAuthController.java)、[AuthService](../../desktop-app/src/main/auth/AuthService.ts) | 已有八小时登录、me 与撤销；未形成目标即时 Key 交付 | 登录成功即接创建交付与分别就绪状态；refresh 仍只核对，不延寿 | 认证版本、audience/purpose、原会话撤销及 Main 私有秘密 |
| [NativeRequestRegistrationStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeRequestRegistrationStore.java)、[NativeRequestAdmissionStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeRequestAdmissionStore.java) | V2 登记/证明、hold、task 限额和最终发送占用 | MIG-02 退出登记/确认/计次/发送许可写入和专用 HTTP；Hook 改用户会话归属检查 | 服务身份、实际 Key 标识、必要错误/请求 ID、旧结果查询 |
| [hooks.py](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/hooks.py)、[atomic_admission.py](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/atomic_admission.py) | pre-call observe → 等待 Main 证明 → deployment claim | 替换整段依赖，不能只跳过 observe 仍让 claim 依赖旧状态；注册/轮询/任务 deadline 退出 | 原生认证对象一致性、用户会话检查、原生权限预算及网络超时 |
| [NativeExecution](../../desktop-app/src/main/taskExecution/NativeExecution.ts)、[NativeRequestRegistration](../../desktop-app/src/main/taskExecution/NativeRequestRegistration.ts)、[NativeRequestHoldProof](../../desktop-app/src/main/taskExecution/NativeRequestHoldProof.ts)、[TaskService](../../desktop-app/src/main/taskExecution/TaskService.ts) | Main 查找/签名、任务 Key、候选交接、累计期限；各受管入口共用编排 | MIG-03 删除专用发现/证明/轮换/任务计时调用及新记录；同步 preload/shared/前端状态消费 | 真实 thread/turn、owner、journal/原结果、Stop、工作区/工具/审批及有界恢复 |
| [TaskExecutionLimitService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/TaskExecutionLimitService.java) | TASK_LIMITS_V1 调用次数/累计时间/连续失败、SQL 准入/闭合耦合 | 取消额外限制及专用预占/计数/期限门禁；逐一拆调用方和 SQL trigger/function 依赖 | task/thread 永久归属、真实执行/未知事实；不删除 app-server 原有执行管理 |
| [NativeModelPermissionSyncWorker](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelPermissionSyncWorker.java)、[NativeModelPermissionRevocations](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelPermissionRevocations.java) | Team 同步/观察定时、旧/候选 Key 撤销 | MIG-04 改会话 Key 原地更新；若证实更新不足，停止相关开发并提交替换设计待用户确认，不沿用旧候选替换链作为默认回退；同步失败停在可见未完成，管理员核对重试；核查已有自动失败推进，不能沿用为隐式重试 | D01 计算/版本、最新授权覆盖、必要状态；L10 安全失效清理单独保留 |
| [NativeCredentialCleanupWorker](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeCredentialCleanupWorker.java) | 不依赖旧会话仍登录的原 Key 清理重试 | 适配会话撤销与存量旧 Key 精确目标；任务终态不再清理共享 Key | 退出/禁用后原生撤销未确认的继续清理、脱敏错误及结果 |
| [NativeProviderCredentialService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeProviderCredentialService.java)、[Capabilities](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeProviderCredentialCapabilities.java) | replace 预登记、HMAC、claim；resubmit；能力依赖 HMAC，deleteReady=false | MIG-05 直接保存/覆盖，退出专用恢复/API/UI/后台分支及无其他用途 HMAC；更新能力展示 | 原生保存、权限/输入/秘密清理、必要关联、既有日志；不删除其他用途命令认证 |
| [NativeModelCatalogService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCatalogService.java)、[NativeModelCredentialReferences](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeModelCredentialReferences.java) | route=模型/映射/价格组合，credentialAdoptionPlan 关联旧 operation/send_state | MIG-05/06 关联改原生凭据 ID；价格更新不强制新 deployment；解除只服务冻结/采用证明的门禁 | 稳定模型身份、必要业务版本/当前绑定、历史记录和原生价格字段规范化 |
| [NativeModelQualificationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelQualificationService.java)、[ActivationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelActivationService.java) | 选定诊断报告及成本/来源/激活回执影响资格 | MIG-07 接当前部署基础 /health，拆延期报告和秘密采用证明强依赖；费用独立 | 必要当前配置/凭据/价格/授权/预算及并发、未决安全条件，历史报告只读 |
| [NativeModelRetirementIntentRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelRetirementIntentRepository.java)、[DeletionRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelDeletionRepository.java) | 旧退役意图/引用排空/精确删除组件 | MIG-08 取消自动扫描/排空目标，手动模型删除只要求当前停用及并发保护 | 精确原生目标/未知查询；凭据删除仍检查所有当前模型绑定 |
| [NativeUsageExportService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageExportService.java)、[NativeUsageCsv](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageCsv.java)、[UsageExportControl](../../management/frontend/src/pages/admin/ai-overview/UsageExportControl.tsx) | View 快照签名、V019 持久文件、SHA、原期下载及清理 | MIG-10 停止新文件创建，接原生导出；存量清空后删专用渲染/下载/清理/存储 | 当前权限、输出前复核、容量/CSV 安全、旧文件原有效期只读 |
| [AdminTaskTraceReadService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/AdminTaskTraceReadService.java) 及既有日志查回 | 原生日志依赖 A09/原准入及 task Key 查询 | MIG-10 日志独立受权入口；不继续 A09/Key 诊断产品化 | 必要后台关联、白名单日志、历史查询组件；不建完整采集平台 |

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

## 3 切换顺序与失败处理

1. **先接新合同和必要关联。** 在隔离环境完成 MIG-01–04 及管理路径对应实施包，明确 Java/Main/Hook/助手的兼容版本；拒绝旧任务 token 语义混入新会话入口。
2. **停止旧新写并列出存量。** 切换窗口禁止新建旧登记、旧任务 Key/轮换、旧秘密保存意图和旧 CSV；用现有状态/日志记录本次范围，不新建迁移平台。旧活动执行先按现有中断/收尾处理，未知只读查询。
3. **协调切换全部调用方。** 受管推理、辅助入口与 Git 同时满足新会话 Key/Hook 合同；管理端切直接保存、基础检查和原生导出。旧客户端/版本不兼容明确提示更新或拒绝，不能自动回旧签名链。
4. **验证后退出专用路径。** 以可执行新链证据及第 2 节存量条件删除无用途 API/worker/UI/配置/SQL 依赖，保留历史/清理/其他用途认证；仅文档或代码零引用不能证明存量责任完成。
5. **失败不重放副作用。** 新链未满足合同则阻止对应新模型请求，保留登录及原结果查询/必要清理；修复后复验受影响部分。任何部署回退都必须核对已有新会话 Key、旧存量和数据库兼容，不能把新记录降格解释成旧任务凭据或自动再执行。实际部署操作另按发布授权进行。

新会话 Key 路径与旧任务 Key 不作为长期可切换的两套正常实现；兼容仅限明确版本的原记录读取/收尾。退出条件不等于恢复复杂模型/凭据引用排空门禁：L17/L18 的手动删除前提仍只有已确认的停用、当前绑定及必要并发保护。

## 4 验证交接

复用现有 NativeV1Contracts、NativeProviderCredential、权限同步/预算/导出 Java 测试，Main NativeExecution/TaskService 与助手测试、Hook `native-policy-v1/tests`、管理浏览器用例及 K/H 入口清单；按新规则改断言，不保留已取消的限额/轮换为必过行为。历史报告文件不重写。

完成要求：新链覆盖计划 AC-01–12 的相应部分、旧路径停止新写、旧记录/文件/凭据责任可解释、公共认证/owner/清理未误删。原有失败或未测只按其实际范围列出，不能靠删除测试、延长超时或拼接旧报告关闭。文档检查和代码验收分别记录。

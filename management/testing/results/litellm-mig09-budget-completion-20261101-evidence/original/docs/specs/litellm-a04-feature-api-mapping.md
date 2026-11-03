# LiteLLM 功能、原生接口与代码映射

更新：2026-11-01。依据[业务审查](litellm-integration-business-logic-review-20261028.md)。固定参考 core 1.106.0、enterprise 0.1.76、提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`；源码存在、组件已接、本机通过和正式可用是不同证据层次。原固定源码定位和历史开发记录见[历史快照](litellm-a04-feature-api-mapping-history-20261030.md)，本表只定义现行采用方向。

## 1 原生能力与当前接线

| 能力 | 原生 API/能力 | 项目复用与待做 |
| --- | --- | --- |
| 模型新增/查询 | POST `/model/new`、GET `/model/info`、`/v2/model/info` | 复用 `NativeModelApiAdapter/NativeModelRegistrationHandler`，已有创建读回；补实际管理成功收尾 |
| 模型/价格编辑 | PATCH `/model/{model_id}/update` 或 POST `/model/update` | 选择固定版本实际适用合同，接单模型价格编辑；不再限于未使用候选或强制新 deployment |
| 模型启停 | POST `/model/block`、`/model/unblock` | 配合 Java 业务启停及默认/授权同步，原生成功不证明上游已停止 |
| 模型删除 | POST `/model/delete` | 复用精确目标适配；改为管理员手动、已停用/并发复核，不做自动排空 |
| 供应商凭据 | POST `/credentials`、PATCH `/credentials/{name}`；GET 按名称/模型；DELETE 按名称 | 已有创建查询/删除封装；补直接覆盖保存、解除旧 operation 依赖及当前模型绑定删除保护 |
| 基础可用性 | `/health` | Java 针对当前原生部署核对参数、结果、缓存；待接 S01，不需要桌面诊断 Key |
| 会话 Key | POST `/key/generate`、`/key/update`、`/key/delete`，GET `/key/info`/`/key/list` | 现为单路由 300s；改为多模型及与会话同一配置时长、默认 24h，以 duration 原生计时并回读实际期限，不补丁扩展绝对 expires；变更原地更新且不重写 duration，核对字段/缓存/预算归属；若证实不足，停止相关开发并提交替换设计待用户确认，不直接开发替换 |
| 企业/预算 | `/organization/new`、`/organization/update`、`/organization/info`；`/budget/new`、`/budget/info` | 复用现有 Organization/Budget 初始化及调额，补零值和正式条件 |
| 调额完成与缓存 | Organization/Tag/User 各自原生实体更新和查询；原生缓存清除/失效广播 | 原写入回执已知、发送结束且回读匹配后操作完成，缓存未知不持续占用；保留并发及未知原结果核对，不重发；本期只提示“额度已更新”，不做缓存弹窗/帮助/详情/同步状态展示，见[预算设计](litellm-enterprise-budget-design.md#31-调额操作完成) |
| 部门/员工 | `/tag/new/update/info`、`/user/new/update/info`、`/team/new/update/info` | 全祖先 Tag 预算，Team 为直接部门；原生模型限制同步与原生预算分工 |
| 调岗成员关系 | GET `/key/list`、`/team/info`，POST `/team/member_add`、`/key/update`；按需清理才用 `/team/member_delete` | 已接精确原 Key 读取、新 Team 成员添加/确认，再更新原 Key；本批单客户端实际生效。全部相关有效 Key 迁出或失效 Key 安全清理后才按需移除旧成员；member_delete 会删除旧 Team Key，不自动派新 Key，当前未新增调用；多客户端及完整失败/预算范围见[本批记录](litellm-mig04-transfer-membership-development-20261101.md) |
| 原生费用日志 | GET `/spend/logs/v2` | 复用原请求查回/耗时适配，接独立受权日志入口；不强制价格冻结或 A09 原登记 |
| 基础统计 | Organization/Tag/User/Team daily activity 及适用聚合 | 补图表、缓存 token、分组和基础派生值，权限及历史归属先验证 |
| 部门日期消费 | GET `/tag/daily/activity` | 原生已有来源、待接线；单部门 Tag 含下级，不相加父子 Tag |
| 原生 CSV | `/{organization,team,tag,user}/daily/activity/export` | 首期企业概览先接 Organization；返回原生列和值，不补字段、不开 daily_with_keys |

表中 API 使用方向来自已固定源码/既有合同，不代表每个接口/字段已经真实集成。实施需按目标安装版本校验请求/响应、权限、许可、缓存和失败行为，不能借在线新版字段扩大支持范围；也不将技术核实再记为业务待定。

## 2 代码职责与差距

| 代码入口 | 当前事实 | 目标任务 |
| --- | --- | --- |
| [NativeV1Contracts](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1Contracts.java) | 零预算 REQUIREMENT_GAP；Key 单路由、duration=300s | L09/L20：会话多模型与零值合同迁移 |
| [NativeProviderCredentialService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeProviderCredentialService.java) | 预登记、HMAC、发送领取及 resubmit | S03：直接原生保存；旧秘密恢复退出 |
| [NativeModelCatalogService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCatalogService.java) | route 与价格版本耦合，credentialAdoptionPlan 联旧操作 | L02/L04：价格更新与原生凭据关联 |
| [NativeModelQualificationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelQualificationService.java) | 资格仍关联报告/原激活记录 | S01/L14/L15：原生基础检查，解除延期报告强依赖 |
| [NativeModelPermissionSyncWorker](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelPermissionSyncWorker.java) | 已有同步/观察定时路径 | L07：改原地更新和失败人工重试，核查存量 worker 边界，不删安全撤销清理 |
| [NativeBudgetAdjustmentHandler](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBudgetAdjustmentHandler.java)、[NativeBudgetIntentRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBudgetIntentRepository.java)、[AiOperationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/integration/AiOperationService.java) | 原写入确认且回读匹配仍进入 `RECOVERY_REQUIRED`，两个受理检查均视其为占用；实际阻断恢复调额 | L06/L20：按已确认目标完成该类操作，保留命令/版本/并发及未知写入核对；旧核对不覆盖新命令，不删全部状态，不新增表/API/后台缓存确认 |
| [BudgetManagement](../../management/frontend/src/pages/admin/budgets/BudgetManagement.tsx)、[BudgetOperation](../../management/frontend/src/pages/admin/budgets/BudgetOperation.tsx)、[BudgetView](../../management/frontend/src/pages/admin/budgets/BudgetView.tsx) | 现有页面展示缓存采用未知及缓存核对说明 | L19/L20：确认写入后显示“额度已更新”，允许再次调额；移除调额缓存说明及状态展示，本期不另做弹窗/帮助/详情；未知原结果核对保留，运行时及复验待做 |
| [EnterpriseOrganizationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseOrganizationService.java)、[EnterpriseImportService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseImportService.java) | 普通编辑/导入调岗已移除认证版本递增，数据/组织版本及 D01 保留；后端各验证两个 Desktop 会话保持，后续禁用仍失效 | 普通安全规则保持；导入的实际原生多客户端整链仍待验，当前范围见[本批记录](litellm-mig04-transfer-membership-development-20261101.md) |
| [NativeSessionAccessService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAccessService.java)、[NativeSessionAccessRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAccessRepository.java)、[SessionKeyPermissionWrites](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/key_permission.py) | 逐 Key 原写归属、原生更新/读回及管理员核对已接；原操作内准备新 Team 成员后更新原 Key，实际单客户端选定整组通过 | 覆盖全部受影响有效会话；继续验并发/部分/未知、人工重试及预算归属；不新增表、后台任务或提前移除旧成员 |
| [EnterpriseSessions](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseSessions.java)、[NativeSessionKeyCleanupRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyCleanupRepository.java) | 认证版本不符会拒绝会话并进入原 Key 清理 | 保留明确安全事件的认证版本校验、退出/禁用/重置及失败清理；普通组织授权变化不得触发安全撤销，不通过重写会话认证版本规避校验 |
| [NativeRequestRegistrationStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeRequestRegistrationStore.java)、[NativeRequestAdmissionStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeRequestAdmissionStore.java) | 登记、Main 证明、任务限额及发送占用 | L08：退出专用准入流，保留服务认证/会话检查和必要日志 |
| [NativeUsageExportService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageExportService.java) | 快照签名、自定义文件与有效期 | S04：原生即时导出；旧文件只读排空 |
| [NativeUsageApiAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageApiAdapter.java) | 原生基础日统计及耗时来源 | L20–L22：补字段/图表/日志，不建账本 |
| [NativeExecution](../../desktop-app/src/main/taskExecution/NativeExecution.ts)、[TaskService](../../desktop-app/src/main/taskExecution/TaskService.ts) | 登记确认、任务 Key/轮换和有界恢复 | L08–L11：所有入口用会话 Key，删除专用控制，保留 owner/中断/恢复 |
| [Hook](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/hooks.py)、[AtomicAdmission](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/atomic_admission.py) | observe/claim、V2 登记轮询和原子准入 | L08：可信 Key → Java 会话检查，不增加模型补检 |

## 3 保留的来源限制

Tag 当前周期 spend、全部在途预占及准确余额来源未齐；已有部门日消费接口不能被概括为无查询能力。固定版 `/spend/tags` 日期过滤不足，不用于本月消费；`/tag/info`/`/tag/list` 无自身 spend。原生 TTFT/上海日界/历史归属按可靠来源开放，缺失明确说明，已有来源但未接则继续开发。

原生费用按保存结果查询；实际人民币费项、许可、预算和部署验证不由字段回显替代。原生 CSV 缺页面指标不补列。原生健康检查可能实际调用供应商，实施验收仍受原受限付费边界约束，本轮不发请求。

退出对象、SQL/存量/调用方依赖和切换条件见[旧链路退出方案](litellm-legacy-exit-plan-20261030.md)。本期没有独立价格冻结、采用证明、自动退役或诊断编排平台开发任务。

# LiteLLM 功能、原生接口与代码映射

本文保留 2026-11-02 的接口采用记录，参考 core 1.106.0、enterprise 0.1.76 和提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。表内“当前”和“待做”均指该日。现行 1.109.1 的接线和部署状态见[接入架构](litellm-integration-architecture.md)及[社区版执行与验收](litellm-enterprise-license-free-execution-plan-20261127.md)。原固定源码定位和更早的开发记录见[历史快照](litellm-a04-feature-api-mapping-history-20261030.md)。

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
| 调额完成与缓存 | Organization/Tag/User 各自原生实体更新和查询；原生缓存清除/失效广播 | 原写入成功回执已确认、发送结束且回读匹配后操作完成，缓存未知不持续占用；保留并发及未知原结果核对，不重发；本期只提示“额度已更新”，不做缓存弹窗/帮助/详情/同步状态展示，见[预算设计](litellm-enterprise-budget-design.md#31-调额操作完成) |
| 部门/员工 | `/tag/new/update/info`、`/user/new/update/info`、`/team/new/update/info` | 全祖先 Tag 预算，Team 为直接部门；原生模型限制同步与原生预算分工 |
| 调岗成员关系 | GET `/key/list`、`/team/info`，POST `/team/member_add`、`/key/update`；按需清理才用 `/team/member_delete` | 已接精确原 Key 读取、新 Team 成员添加/确认，再更新原 Key；本批单客户端实际生效。全部相关有效 Key 迁出或失效 Key 安全清理后才按需移除旧成员；member_delete 会删除旧 Team Key，不自动派新 Key，当前未新增调用；多客户端及完整失败/预算范围见[本批记录](litellm-mig04-transfer-membership-development-20261101.md) |
| 原生费用日志 | GET `/spend/logs/v2` | 已接独立受权日志；后续使用记录自身 `model_id` 在业务分页前汇总部署日志条数及日明细，见[部署增量](litellm-mig09-log-deployments-development-20261101.md)；不强制价格冻结或 A09 原登记 |
| 基础统计 | Organization/Tag/User/Team daily activity 及适用聚合 | 企业派生指标/趋势已接；同一次 Organization 聚合新增缓存 token、模型名/模型组/Provider 分组、排行及日明细，见[本批记录](litellm-mig09-statistics-groups-development-20261101.md)；部署参考独立使用上行日志来源，不混算；可靠人员历史、真实 writer/CNY/聚合日界仍待核实与验收 |
| 部门日期消费 | GET `/tag/daily/activity` | 已接单部门 Tag 完整分页日期统计及缓存 token，不相加父子 Tag；[部门增量](litellm-mig09-department-usage-development-20261101.md)记录权限及来源限制 |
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
| [NativeBudgetAdjustmentHandler](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBudgetAdjustmentHandler.java)、[NativeBudgetIntentRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBudgetIntentRepository.java)、[AiOperationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/integration/AiOperationService.java) | 已改为确认原写入且回读匹配后 `SUCCEEDED`，复用两处既有终态规则释放占用；已完成操作的迟到核对不观察新额度，本轮实际恢复通过 | L06/L20：保留命令/版本/并发及未知写入核对；PG＋原生 API 夹具覆盖旧核对隔离与未知不重发，实际故障/多实例继续验，见[本轮记录](litellm-mig09-budget-completion-development-20261101.md)；无新增表/API/后台缓存确认 |
| [BudgetManagement](../../management/frontend/src/pages/admin/budgets/BudgetManagement.tsx)、[BudgetOperation](../../management/frontend/src/pages/admin/budgets/BudgetOperation.tsx)、[BudgetView](../../management/frontend/src/pages/admin/budgets/BudgetView.tsx) | 已移除预算卡、调额预览及操作进度的缓存字段/说明，成功仅“额度已更新” | L19/L20：页面响应夹具验证再次明确调额、未知原编号核对及权限回归，见[本轮记录](litellm-mig09-budget-completion-development-20261101.md)；本期不另做缓存弹窗/帮助/详情，完整适用验收继续推进 |
| [EnterpriseOrganizationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseOrganizationService.java)、[EnterpriseImportService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseImportService.java) | 普通编辑/导入调岗已移除认证版本递增，数据/组织版本及 D01 保留；后端各验证两个 Desktop 会话保持，后续禁用仍失效 | 普通安全规则保持；导入的实际原生多客户端整链仍待验，当前范围见[本批记录](litellm-mig04-transfer-membership-development-20261101.md) |
| [NativeSessionAccessService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAccessService.java)、[NativeSessionAccessRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAccessRepository.java)、[SessionKeyPermissionWrites](https://github.com/Linnanli/dasWork/blob/e16645a95a0bc11271d34f3635693d167bcf694f/management/litellm-runtime/native-policy-v1/daswork_native_policy/key_permission.py) | 逐 Key 原写归属、原生更新/读回及管理员核对已接；原操作内准备新 Team 成员后更新原 Key，实际单客户端选定整组通过 | 覆盖全部受影响有效会话；继续验并发/部分/未知、人工重试及预算归属；不新增表、后台任务或提前移除旧成员 |
| [EnterpriseSessions](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseSessions.java)、[NativeSessionKeyCleanupRepository](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyCleanupRepository.java) | 认证版本不符会拒绝会话并进入原 Key 清理 | 保留明确安全事件的认证版本校验、退出/禁用/重置及失败清理；普通组织授权变化不得触发安全撤销，不通过重写会话认证版本规避校验 |
| [NativeRequestRegistrationStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeRequestRegistrationStore.java)、[NativeRequestAdmissionStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeRequestAdmissionStore.java) | 登记、Main 证明、任务限额及发送占用 | L08：退出专用准入流，保留服务认证/会话检查和必要日志 |
| [NativeUsageExportService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageExportService.java) | 快照签名、自定义文件与有效期 | S04：原生即时导出；旧文件只读排空 |
| [NativeUsageApiAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageApiAdapter.java)、[NativeDepartmentUsageApiAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeDepartmentUsageApiAdapter.java) | 组织聚合及部门单 Tag 日期读取复用原生十进制解析，兼容科学计数及尾数；原金额字符串和必要精确合计保留 | L20/L21：按[T01 金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)在统计读取边界直接十进制解析，保持原值及必要合计、有界校验和权限/分页保护；已实现并完成选定本机联验，见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)；预算写入及 CSV 不变；前批[统计增量](litellm-mig09-statistics-groups-development-20261101.md)不改记为完整 writer/CNY 通过 |
| [usageMetrics](../../management/frontend/src/pages/admin/ai-overview/usageMetrics.ts) 及概览/部门/日志金额组件 | 统一金额组件已覆盖概览/部门/日志/分组及图表，均值最终按 8 位展示，排序和合计支持不同小数位 | L21/L22：按[统一展示合同](litellm-management-frontend-design.md#native-statistics-amount-display)共用最多 8 位 HALF_UP，保留完整值、小额非零与未知状态；排序支持不同尺度且合计/均值最终一次舍入，不回写原始数据；选定本机联验通过，见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)，正式未验 |
| [NativeLogApiAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeLogApiAdapter.java)、[NativeLogDeploymentSummary](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeLogDeploymentSummary.java) | 复用独立日志完整候选过滤，在业务分页前汇总原生 deployment；同一响应提供分页日志、全部分组及上海日期明细 | L21/L22：当前日志筛选参考，不冒充日聚合/完整调用次数；2000 个日/组条目限制只影响分组，无新接口/表/采集，见[部署增量](litellm-mig09-log-deployments-development-20261101.md) |
| [PersonUsagePanel](../../management/frontend/src/pages/system/user/PersonUsagePanel.tsx)、[NativeLogs](../../management/frontend/src/pages/admin/ai-overview/NativeLogs.tsx) | 人员详情复用企业管理员独立日志接口，固定员工；切换人员/日期/会话清除原查询，失败隐藏、失权清除详情 | L21/A03：只交付日志参考；部门管理员仍为 UNSUPPORTED，完整人员聚合及可靠受权历史仍开放，三阶段结论见[人员日志增量](litellm-mig09-person-logs-development-20261102.md) |
| [NativeExecution](../../desktop-app/src/main/taskExecution/NativeExecution.ts)、[TaskService](../../desktop-app/src/main/taskExecution/TaskService.ts) | 登记确认、任务 Key/轮换和有界恢复 | L08–L11：所有入口用会话 Key，删除专用控制，保留 owner/中断/恢复 |
| [Hook](https://github.com/Linnanli/dasWork/blob/e16645a95a0bc11271d34f3635693d167bcf694f/management/litellm-runtime/native-policy-v1/daswork_native_policy/hooks.py)、[AtomicAdmission](https://github.com/Linnanli/dasWork/blob/e16645a95a0bc11271d34f3635693d167bcf694f/management/litellm-runtime/native-policy-v1/daswork_native_policy/atomic_admission.py) | observe/claim、V2 登记轮询和原子准入 | L08：当时计划由 Java 检查会话。1.109.1 社区方案已退役该 Hook。 |

## 3 保留的来源限制

Tag 当前周期 spend、全部在途预占及准确余额来源未齐；已有部门日消费接口不能被概括为无查询能力。固定版 `/spend/tags` 日期过滤不足，不用于本月消费；`/tag/info`/`/tag/list` 无自身 spend。原生 TTFT/上海日界/历史归属按可靠来源开放，缺失明确说明，已有来源但未接则继续开发。

原生费用按保存结果查询；实际人民币费项、许可、预算和部署验证不由字段回显替代。原生 CSV 缺页面指标不补列。原生健康检查可能实际调用供应商，实施验收仍受原受限付费边界约束，本轮不发请求。

退出对象、SQL/存量/调用方依赖和切换条件见[旧链路退出方案](litellm-legacy-exit-plan-20261030.md)。本期没有独立价格冻结、采用证明、自动退役或诊断编排平台开发任务。

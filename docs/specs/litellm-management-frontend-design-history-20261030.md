# LiteLLM 管理前端覆盖与字段合同

> 历史快照范围（2026-10-30）：保存本次统一前的方案、阶段状态和证据，正文中的“当前/本轮/下一步”仅适用于其记录日期；不作为新业务目标或新链通过结论。现行内容见[litellm-management-frontend-design](litellm-management-frontend-design.md)；替代关系见[统一 ADR](../adr/2026-10-30-litellm-confirmed-business-alignment.md)。本快照只增加范围说明并将同批文档链接指向历史版本，原正文与证据结论保留。

> 2026-10-30 S04 最新决定（已确认）：使用 LiteLLM 原生统计导出，不额外添加字段。Java 仅做当前权限、可信组织映射和下载接线，不继续维护自定义 CSV 渲染，不补 asOf、币种、耗时或来源列；L21 页面范围保持原决定。旧持久文件按原权限和有效期排空后退出。原生导出仍待开发、待验收，详见[业务审查第 10 节](litellm-integration-business-logic-review-20261028.md#10-s04-原生-csv-导出与旧文件退出2026-10-30)。本条替代旧文中要求自定义 CSV 字段的目标，历史实现和报告保持原范围。

> 2026-10-29 L22 最新范围（已确认）：本期收敛为“原生请求日志查询＋统计 CSV 导出”；A09 任务追踪延期，后续可能使用 Lens，当前未确定接入。独立 Key 诊断不列为 L22 本期交付项，Key 仅作后台关联。原生请求日志入口需与现有 A09 解耦，S04 即时导出仍为已采纳、待开发。已有代码和历史证据保留，业务准入、撤权、中断及必要清理继续按原负责项执行；本条优先于旧 A09/Key/CSV 组合范围，见[业务审查](litellm-integration-business-logic-review-20261028.md)。本轮仅同步此项范围，不将文档决定视为代码已迁移或验收已通过。

> 2026-10-27 四项简化：费用核清与模型资格分开，兼容检查按变更影响选择，未发送凭据意图取消后重新提交，CSV 改为受权即时导出。以[本轮 ADR](../adr/2026-10-27-litellm-diagnostics-recovery-export-simplification.md)及计划 S01–S05 为准；设计已采纳，代码迁移与新验收待完成。

> 2026-10-27 最新口径：按[任务 Key 解耦 ADR](../adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)，持续容器/PID/采集签名及短时观察缺失/到期不再单独使模型不可用或阻断 Key；权限/配置版本变化、未同步和已知生效失败继续按受影响范围显示受阻。部署诊断独立显示，未取得证据不显示通过。代码迁移及新验收待完成，见[计划 3.2](litellm-a04-implementation-plan-history-20261030.md#32-任务-key-门禁简化2026-10-27-采纳)。

> 2026-10-27：PF01–PF08 已完成约定的本机单 worker、Docker Compose/mock 开发与验收，见[当前源码验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。Java 在变化时计算并同步 D01，LiteLLM 执行请求时模型权限；业务控制采用一次最终原子准入，无独立发送许可。目标合同见[性能设计](litellm-native-performance-design-history-20261030.md)，产品剩余任务与正式验收条件见[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。以下按日期保留的旧记录仅表示当时状态。

> 2026-10-21 当前范围以[第二版分支范围](litellm-native-current-scope-history-20261030.md)为准：保留完整企业桌面及必要授权控制；AGT、治理产品、可靠正文/完整采集与独立进程证明不属本期。本文后部按日期追加的旧方案、迁移编号和验证记录只作历史证据。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](litellm-integration-architecture-history-20261030.md#522-首期业务控制与独立证明延期)。

日期：2026-10-15。范围：核对本项目当前 RuoYi React、Java API 与固定 LiteLLM 源码，补齐管理页面设计。**本文是设计与静态核对结果，不是运行验收报告。** 本次未启动服务、调用模型、升级部署或修改业务代码。企业版现有测试使用模拟授权、本地上游及真实 PostgreSQL/Redis，尚无官方企业授权，不能据此宣布企业能力正式可用。

业务规则以[接入架构](litellm-integration-architecture-history-20261030.md)、[企业预算设计](litellm-enterprise-budget-design-history-20261030.md)和已确认的用户决定为准；页面行为见[交互规格](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/docs/product/v1.0/interaction-spec.md)。不复刻 LiteLLM Dashboard，不开放普通管理员直连原生管理 API。以下未明确标注已接的新增 DTO/API 均为**目标合同**，不得当作当前 Controller 已支持的接口；当前实现与分阶段验收以[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)为准。

2026-10-15 范围调整：历史预算快照与人工费用核对工单继续从当前设计和任务删除。**A11 可靠正文链与模型调用的跨系统可信事件采集保留设计，延后开发，不纳入本期实现、验收或发布门禁。** 本期保留当前周期预算、历史用量及原请求/操作的只读来源核对；只用已核验原生 API/日志及现有受信业务记录。预算/Key 受信绑定、授权/撤权、一次 dispatch、业务 UNKNOWN 查回继续执行。AGT 引擎及治理产品移出本期，必要授权与执行安全控制继续保留。历史原型、fixture 和验证报告保留原文，不作为新合同通过依据。

本期不新建正文 manifest/chunk、可靠暂存/归档、容量接纳、正文下载/TTL 链，也不新建用于完整统计追踪的事件队列、重放、全量 retry hooks、采集水位或完整性证明链。没有这些来源的逻辑结果、完整 Provider 尝试/重试、业务端到端百分位及跨系统关联返回 `null` 和 `NOT_INTEGRATED/UNSUPPORTED`，不承诺采集齐全。若原生日志已提供并实测确认网关耗时、TTFT，可独立展示。现有审计、撤权及执行幂等记录保留；不据此要求补建 AGT 治理事件链。

## 1 核对基线与证据

LiteLLM 固定提交为 `246c0e126b6ef09654af058a9f0cb966ad78c18d`，`pyproject.toml` 为 core `1.106.0`，`enterprise/pyproject.toml` 为 `0.1.76`。正式镜像摘要、有效授权、配置摘要及真实供应商人民币定价仍待固定/核对。旧 `1.104.2` OSS、M1 和各历史报告维持原版本与测试范围，不改写成新目标通过。

本项目证据为当前工作树，含用户已有改动，不是一个已发布版本：

| 编号 | 代码证据 | 本次确认 |
| --- | --- | --- |
| P1 | [ai-catalog](../../management/frontend/src/pages/admin/ai-catalog/index.tsx)、[ModelDetail](../../management/frontend/src/pages/admin/ai-catalog/ModelDetail.tsx)、[ProviderDetail](../../management/frontend/src/pages/admin/ai-catalog/ProviderDetail.tsx) | 模型目录/Provider/授权三页签及编辑页面存在；检查、激活/切换、设为默认仍禁用，Provider 启用同样受阻 |
| P2 | [ai.ts](../../management/frontend/src/api/enterprise/ai.ts)、[aiTypes.ts](../../management/frontend/src/api/enterprise/aiTypes.ts)、[Java DTO](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/AiCatalogContracts.java) | 页面请求 Java `/enterprise/ai/*`；现有 DTO 没有本文的完整原生观测字段 |
| P3 | [ModelCatalogService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/ModelCatalogService.java)、[IntegrationStatusController](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/integration/IntegrationStatusController.java) | 草稿/价格版本查业务 PG；同步/健康 UNKNOWN，并列明检查及在线资格未接入；状态接口仅返回 state、unresolvedOperations、asOf，不能当实时原生探测 |
| P4 | [NativePriceEditor](https://github.com/Linnanli/dasWork/blob/76d9cad140be08879017038afbe0eab77799cf62/management/frontend/src/pages/admin/ai-catalog/NativePriceEditor.tsx) | 当前原生价格表单，仅 CNY；不再提交旧 Java 计价上界/舍入合同 |
| P5 | [人员详情](../../management/frontend/src/pages/system/user/detail.tsx)、[首页](../../management/frontend/src/pages/index.tsx)、[企业概览](../../management/frontend/src/pages/admin/ai-overview/index.tsx) | A03 已接有效模型和当前预算只读查询，历史用量未接；企业管理员首页已接原生日统计参考，CNY/上海日界/业务指标仍缺口；部门首页不展示企业总计 |
| P6 | [NativeV1AdminAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java)、[NativeKeyBindingResolver](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeKeyBindingResolver.java) | 已接入受信业务映射的企业 Key 创建/查回/删除；核对 User、Team、Organization、完整 Tags 与允许路由。真实企业授权及全层预算/同次请求验收仍开放 |
| P7 | [M1 历史证据](../../management/releases/enterprise-ai-m1-20261012.json)、[实施计划历史接续](litellm-a04-implementation-history.md#历史实施接续保留原文不作为新方案通过依据) | 旧 Java 配置管理/页面有隔离测试记录；本轮没有重新运行，不证明原生模型/预算/观测链已接通 |

下列 L 编号均指固定提交的可读源码，前端列是能力/数据消费证据，后端列才用于确定来源。源码存在不证明许可证、配置、路由或运行结果合格。

| 编号 | 固定源码 | 核对用途 |
| --- | --- | --- |
| L1 | [networking.tsx](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/networking.tsx#L1309-L1390) | entity daily activity、分页/导出请求及 timezone 参数 |
| L2 | [model_info_view.tsx](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/model_info_view.tsx#L300-L327)、[模型管理](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/model_management_endpoints.py) | deployment/模型详情及成本参数；原生页的每百万 token 单位转换不能代替人民币定价核对 |
| L3 | [HealthChecksTableColumns](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/model_dashboard/HealthChecksTableColumns.tsx#L11-L38)、[health endpoints](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/health_endpoints/_health_endpoints.py#L1178-L1189) | 检查对象、时间、错误与 /health、/health/history、POST /health/test_connection；liveliness 只证明进程存活 |
| L4 | [organization endpoints](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/organization_endpoints.py#L1198-L1241)、[User 表](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/schema.prisma#L299-L327) | Organization/Budget 与 User 的额度、spend、周期 |
| L5 | [tag info](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/tag_management_endpoints.py#L489-L550)、[Tag 表](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/schema.prisma#L698-L710) | POST /tag/info 的 names 输入、按名称返回 Budget；响应没有 Tag 自身 spend，表中虽有也不能假称 API 已返回 |
| L6 | [budget info](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/budget_management_endpoints.py#L212-L239)、[Budget 表](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/schema.prisma#L13-L39) | POST /budget/info，body 为 budgets 数组；Budget 自身没有 spend |
| L7 | [dailyActivityApi](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/UsagePage/dailyActivityApi.ts)、[daily routes](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/daily_activity_routes.py)、[SpendMetrics](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/types/proxy/management_endpoints/common_daily_activity.py#L22-L40) | user/team/tag/organization 等日统计，spend、请求、输入输出/缓存 token、总耗时及有效耗时次数；无业务 task 状态或百分位 |
| L8 | [日志前端类型](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/logs/types.ts#L12-L50)、[TTFT 单元格](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/logs/request/RequestLogsTableColumns.tsx#L253-L269) | 日志 ID、调用 ID、部署、费用、token、耗时/TTFT 和错误展示 |
| L9 | [spend endpoints](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/spend_tracking/spend_management_endpoints.py#L2468-L2589)、[SpendLogs 表](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/schema.prisma#L720-L762) | GET /spend/logs/ui、/spend/logs/ui/{request_id} 及 session 查询；详情可带正文，必须在 Java 过滤 |
| L10 | [cost callback](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/hooks/proxy_track_cost_callback.py#L370-L387)、[CustomLogger](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/integrations/custom_logger.py)、[Usage](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/types/utils.py#L1886-L2009) | 原生 response_cost/归一化 usage 投影；日志默认 0 不足以证明真实零值 |
| L11 | [key info](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/key_management_endpoints.py#L4578-L4631)、[原生 Key 视图](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/templates/key_info_view.tsx) | hash 查询、绑定、models、expires、blocked/status、删除归档；不透传完整对象 |
| L12 | [budget reservation](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/spend_tracking/budget_reservation.py) | 多层原生预占与释放内部实现，不是稳定的“全部在途金额”管理查询 API |
| L13 | [原生导航与角色入口](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/leftnav.tsx#L202-L450)、[router retries 表单](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/router_settings/ReliabilityRetriesSection.tsx)、[Key 创建调用](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/ui/litellm-dashboard/src/components/networking.tsx#L880-L951) | Keys/Playground、组织/Tag/Budget、Usage/Logs、缓存、路由和 Guardrails 等菜单的取舍依据；入口/角色存在不表示本项目采用或可运行 |
| L14 | [User 当前计数与历史用量](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/internal_user_endpoints.py#L1023-L1113) | 原生 User.spend 是随预算重置的运行计数器，历史用量另查 daily activity；v2 的 Team 管理员按当前成员关系获准读取完整 User，不自动按调岗时间切分消费 |
| L15 | [TeamMembership](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/schema.prisma#L801-L810)、[Team 用量范围](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/team_endpoints.py#L6660-L6744) | 原生另有成员在 Team 内的 spend/total_spend 和受权 Team 统计；它们不等于全局 User.spend，也不自动满足本产品发生时部门权限 |

## 2 页面功能与数据覆盖清单

状态分开记录：**R**＝已实现且连接真实业务存储，证据范围受限于 P1–P7；**D**＝已有产品设计，当前完整链未实现；**G**＝本期必须补齐；**N**＝本期有意不开放；**V**＝固定目标运行实测仍未完成。R 不表示原生迁移通过，本轮没有任何页面新增“正式验收通过”结论。

| 页面/原生能力 | 当前本项目覆盖 | 必须补齐或保留缺口 | 状态/责任 |
| --- | --- | --- | --- |
| A04 模型目录/Provider/授权 | R：Java PG 草稿、原生映射/价格版本、业务 D01、原生凭据元数据与操作查询；旧秘密卷路径已移除 | 原生候选实际采用、完整有效成本与能力版本的验收 | G/V，T04/T06/T08/T12 |
| A04 检查/激活/默认 | D：入口存在，检查/激活/设默认受阻；清默认是独立已有动作 | 真实诊断及失败原因、有限调用、停止/清理、CAS 激活，PASSED 与 QUALIFIED 分列 | G/V，T09/T10/X02 |
| A04 价格编辑 | R：P4 已采用原生 CNY 表单，旧价格编辑器已删除 | 完整适用原生费项/成本及依据、实际采用验收；不能把表单声明当完整成本证明 | G/V，T04/T08/X01 |
| A04 健康与接入 | R：明确 UNKNOWN/阻塞原因，没有伪造探测数据 | 按 deployment 的最近检查/成功时间、失败类型、新鲜度、目标/实际版本及许可就绪 | G/V，T08/T09 |
| A03 有效模型/预算、人员统计 | D：设计已有，P5 为 NOT_INTEGRATED | 接 D01 和多层预算投影，复用统一用量口径；不得复用演示数据作真实零使用 | G，T05/X01/T12 |
| A01 AI 概览 | R：企业首页及企业管理员只读 overview/summary 已接原生日记录参考 | 参考数据未获 CNY/上海日界/完整 usage 资格；合格统计、延迟/TTFT、历史范围及钻取仍待接 | G/V，X01/T12 |
| A05 企业/祖先/当前部门/员工预算 | D：新主体方案已有；开发 mock 有部分运行证据 | 稳定主体及周期、额度/spend/限制来源/同步，Tag spend 查询缺口见 5 节 | G/V，EB01–EB06 |
| A01/A05 原生 Usage/Spend 页面能力 | R/D：企业全 Key 原生总计/日计数参考已接，其他指标仍为设计 | 核验模型调用类型、币种/零值/时间边界及可得延迟，人员/部门历史范围无来源则拒绝，未知不可补零 | G/V，MF04–MF07 |
| A09 任务追踪 | 已有任务/代次/准入只读页面，完整工具时间线和业务结果未接入 | **2026-10-29 已确认本期延期**；后续可能使用 Lens，恢复时再定采集与接线范围；已有组件和记录保留 | 延期，不列为 L22 本期验收前置 |
| L22 原生请求日志查询 | 按原准入查回日志及耗时已有组件，当前入口依赖 A09 | 独立受权日志入口、筛选/分页和脱敏详情；Key 仅后台关联，不要求用户输入任务或 Key | G/V，适用 MF08/MF11–MF13；独立入口待开发 |
| A11 正文查询/下载 | D：完整性/归档/期限设计保留，延后开发 | 本期隐藏入口，不接正文/下载 API；原生 messages 不替代可靠正文链 | D/延后，MF09 不属本期门禁 |
| 执行 Key 诊断 | 原 A09/A04 已有部分只读实现和历史验证 | 独立 Key 诊断不列为 L22 本期交付；必要业务记录、撤权、中断及清理由原负责项保留 | 界面专项不列本期门禁；旧实现见第 8 节 |
| CSV 和错误/待核对 | 企业概览旧签名快照 CSV 已接；即时导出待迁移 | 按最新 S04 调用 LiteLLM 原生导出并直接下载，不额外添加字段；存量文件依原权限/有效期排空；待核对只读，不建人工工单或金额调整 | G/V，适用 MF11/MF13，S04 待开发、待验收 |
| Organization/Team/User/Tag 原生管理页 | N：无需照搬 | 企业/部门/员工页面维护业务对象，Java 独占受管绑定；原生 UI 限运维诊断 | N，MF02/MF12 |
| 自由生成长期 Key、团队自助模型授权 | N | 员工只领取受管短期 Key；D01 为业务授权，无通用 Key 新建/延期/复制按钮 | N |
| Playground、公开 Model Hub、任意 Provider/JSON | N | 诊断经 A04 受控 suite；只开放核对过人民币结算/协议的国内模型 | N |
| 自动路由、复杂 fallback 编辑、A/B/实验 | N | 首期稳定业务模型对应受控原生 deployment，可配置 retry/fallback 关闭；401 恢复和实际发送次数仍须验证，不能以关闭配置推定无重复发送 | N/V |
| 响应缓存管理/flush、Redis 控制台 | N | 首期响应缓存关闭，基础设施由运维配置；鉴权预算广播另验，不能用缓存清理按钮修预算 | N/V |
| 原生 Guardrails/策略市场/原生 Audit UI | N：不作为 A08/A10/A11 的替代交付 | AGT 与治理产品移出本期；运维只诊断已配置原生能力，不新增规则产品 | N |
| 客户/项目/Agent、MCP/工具消费、压缩/路由节省、发票/订阅 | N | 首期模型用量统计按已核对来源，不能把所有原生 spend 或“节省”都归为员工模型费用 | N |

## 2026-10-27 凭据恢复与资格页面调整

按[本轮 ADR](../adr/2026-10-27-litellm-diagnostics-recovery-export-simplification.md)和计划 S01–S05，移除 O08 同值重输入口。秘密内存丢失时只展示原操作查询/允许的取消；取消与发送共用服务端 CAS，确认原意图终态为未发送取消后，才允许回到 P08 新表单，读取当前权限/预览/版本，以新命令和候选提交。可以输入不同值；取消响应未知先查原操作，SEND_CLAIMED/UNKNOWN 不显示重提捷径。表单不预填秘密，导航/失权/关闭均清除输入和重发闭包。

资格、功能覆盖、诊断安全收口与费用状态分列；费用待核清不单独禁用已符合资格的激活或模型沿用。实际 Key 未失效、未决执行、配置/许可/授权/预算无效仍阻断相应操作。本轮仅更新页面设计，现有代码/历史浏览器报告不代表新流程通过。

## 3 公共 API、权限与状态

现有 A04 `/enterprise/ai/providers|models|grants|default-model|operations|integration-status` 等路径仍仅正常 Web 企业管理员可用。新观测接口也由 Java 提供，浏览器经 `/api` 前缀；**不能为了部门统计而放宽 A04 通配权限**，实现时按方法/路径分别授权。

A03 当前有效模型另走只读 `GET /enterprise/people/{id}/models`，必须携带唯一 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`，不接受筛选或写入。复用生产 D01 与模型资格计算，返回有效模型 ID/名称、授权继承路径、policyEpoch、organizationVersion 与 asOf；不返回全量拒绝目录、Provider 配置或其他主体的授权集合。企业/部门管理员均需正常 Web 会话及当前人员读取权限；越权与缺失人员均为 404，无权上级的 ID、名称、模式及版本隐藏。此查询不授予执行 Key 或预算权限。人员 DTO 的 models.state=QUERY_AVAILABLE 仅表示该查询入口可用。人员当前预算复用下列预算接口；任一来源确认失权/对象不可见时清除整份详情及其他已读来源，换号或切换人员不保留上一份数据。历史用量仍按独立来源接入，不以当前预算替代。

| API 与目标合同（相对 /enterprise/ai；未注明已接者仍待实现） | DTO/用途 | 权限 |
| --- | --- | --- |
| GET `/overview`；GET `/usage/summary` | 旧 V1 已接 NativeUsageContracts.View；S04 显式升级 LITELLM_NATIVE_USAGE_V2，移除 exportSnapshot，日期仍最多 31 天 | 仅正常 Web 企业管理员及原生版本头；部门/员工/Desktop 拒绝；原生企业和诊断 ID 由服务端确定 |
| GET `/usage/trends`、`/usage/requests`、`/usage/requests/{id}` | 目标 UsageBucket、原生请求日志列表/详情，尚未接入；L22 日志入口独立于 A09，复用已有原请求查回组件 | 当前企业范围；部门/员工筛选须证明获准范围与发生时归属，无法证明则拒绝；Key 仅后台关联 |
| GET `/budgets/effective?subjectType=&subjectId=` | EffectiveBudgetView，固定 cycleMode=CURRENT，企业/祖先/直接部门/员工逐层 | 企业管理员全企业；部门管理员仅获准额度/周期/限制解释和部门用量，员工整体 User.spend 及越权祖先总额/消费隐藏 |
| PUT `/budgets/{subjectType}/{subjectId}` | BudgetChange(LIMIT/REMOVE, amount, expectedVersion, commandId, reason) | 仅企业管理员；对象从业务映射取，不接收 native ID、tags、spend、周期或 resetAt |
| GET `/traces/tasks/{id}`、`/traces/tasks/{id}/generations`、`/traces/tasks/{id}/requests`、`/traces/requests/{id}` | 原 A09 已有 Task/Generation/Request 增量；本期延期，历史实现不作本期产品化前置 | 原企业管理员权限保留，不为延期放宽读取；不自动重跑 |
| GET `/traces/requests/{id}/native-log` | 已接所选原准入的原生日志实时观察，不写持久关联；继续复用，L22 独立入口接线待开发 | 原网关、原凭据及已提交发送归属定向查回；新入口仍须当前组织授权和可信范围，不让页面提交原生 Key |
| GET `/content/attempts/{id}`；POST `/content/attempts/{id}/downloads`；GET `/content/downloads/{id}` | **延后合同，本期不实现/开放**：ContentView、ContentDownloadView | 后续仅企业管理员；创建/下载均重验范围、保留期及每边可读性 |
| GET `/tasks/{taskId}/execution-keys?generation=&page=&pageSize=`、`/tasks/{taskId}/execution-keys/{credentialId}` | 原 Key 诊断已有 TaskKeySummary/TaskKeyDiagnostic 增量；独立诊断界面不列 L22 本期交付 | 原企业管理员权限和脱敏边界保留，不返回 Key 明文/hash，不要求继续产品化本组接口 |
| POST `/usage/exports` | S04 待开发：LITELLM_NATIVE_USAGE_V2 受权调用 LiteLLM 原生导出，原生字段和值直接返回、不补列，最多 10000 行/4 MiB；旧持久文件只读到期后退出 GET/download | 当前正常 Web 企业管理员，查询后/输出前复核同一会话及组织范围；不含正文/凭据，不接受完整旧 View |
| GET `/usage/reconciliations`、`/usage/reconciliations/{id}`；POST `/usage/reconciliations/{id}/refresh` | UsageReconciliationView，原 request/attempt/operation 的待核对来源投影，不另建人工工单 | 仅企业管理员；refresh 仅查询原业务结果/重读来源，不重发模型请求、不修改金额或接受人工结论 |

路径与 DTO 名在实现前纳入 T01 schema，能力响应明确新合同版本 `LITELLM_NATIVE_V1`。旧接口不能静默接受新 payload；只读查询失败不授权重试原写动作。新视图统一返回 `contractVersion, source, evidenceStatus, asOf, watermark, stale, missingFields, reasonCodes`；分页/汇总另含 `snapshotId, scope, timezone, coverage`。asOf 是读取时间，watermark 是来源已接收/已落库进度，不能互相冒充。来源不给完整水位时返回 null，并注明“无法确认采集完整”。

待核对列表只是既有请求/操作的来源缺口筛选，`UsageReconciliationView` 返回 `businessRefs, sourceRefs, businessResultState, costEvidenceState, lastCheckedAt, reasonCodes` 和来源已有的历史记录；`{id}` 定位原请求/操作，不新建工单编号、工单表或独立状态机。`refresh` 仅查询原结果/重读原生来源，没有人工备注、原因/证据录入、指派或结案 payload。自动到达的证据沿原请求/操作幂等关联，来源不提供历史时明确缺失。业务结果与费用证据分别由原权威来源推进，金额释放不解除业务 UNKNOWN，管理员不能手改为已解决。旧来源的人工记录只读保留；A07/A10 的治理复核/处置仅为原规划，非本期建设范围。

金额为十进制字符串或 null，token/次数为非负整数或 null（超 JS 安全整数以字符串传输），时间为 UTC ISO 字符串、界面显示 Asia/Shanghai。`KNOWN/PARTIAL/UNKNOWN/CONFLICT` 描述证据，`UNSUPPORTED/NOT_INTEGRATED/NOT_AUTHORIZED` 描述字段缺失原因，不能混为成功零值。字段级覆盖与总体覆盖分开，API 500/超时保留旧值及截至时间。每 60 秒前台刷新、汇总目标延迟最多 5 分钟是交互目标，未实测达成前显示真实延迟，不声明 SLA。

原生数据没有通用 currency 列。只有与已核对的人民币有效成本身份关联的费用才标 CNY 并进入首期汇总；未知原币种/旧外币记录保留原值并单列，不改标签。`spend` 是按配置计算的网关费用，不是供应商实际扣款。旧 LEGACY_JAVA 与 LITELLM_NATIVE 的来源/期间不可混加或重解释。

适配不直接透传 Dashboard 私有接口：L9 的列表同时有 `/spend/logs/v2` 别名，`/spend/logs/ui` 被隐藏于 OpenAPI，详情仍需核对固定版本实际响应及兼容性。T08 固定查询方法、时间/分页参数、角色和响应白名单后再接入；未来升级失败显示不支持，不回退浏览器直连。日统计的 timezone 使用 JS getTimezoneOffset 约定，上海为 `-480`；但固定版本组织查询的 `include_current_utc_day=False` 会跳过时区日期调整，不能据该参数声称上海分桶。当前仅投影存储日期标签，日界 UNVERIFIED。原生总计的独立 GROUPING SETS 覆盖全 Key，Top Key 截断仅影响明细，Java 不相加该明细作为总计。按历史人员范围授权无法由聚合查询精确表达且无现有受信来源时，本期拒绝该查询并保留缺口，不以新建事件采集补齐。日志响应中的 messages/response/proxy_server_request 等正文必须在 Java 白名单裁剪，不传入 A01/A03/A05/A09。

## 4 A04 字段映射

PF01/PF02/PF08 目标：授权编辑/预览及 A03 有效模型复用同一版本 D01 结果，增加业务期望版本、网关已确认生效版本/摘要、同步阶段/影响范围、错误和观察时间的脱敏状态。具体 DTO 扩展待实现，当前字段不足时显示未接通。保存成功与“网关已生效”分别展示，失败/失鲜不能标可执行；撤权不能在 Java 提交后就显示完成。保留全部祖先/用户交集、deny 和显式空集解释，不改为子部门覆盖。

2026-10-25 新增 A04 授权页“权限同步状态”，通过显式版本的 `native-sync` GET 展示所选主体的期望/计算版本及全企业 Team、旧 Key 进度，见 [T01 只读合同](litellm-a04-t01-contract-checklist-history-20261030.md#451-管理员权限同步进度只读合同)。已收到写入回执、读回匹配、完整网关生效分开；发送前终止与原生删除分开。当前网关生效与模型资格均尚未确认，已确认版本为空。503 保留上次结果并标明当前未知，失权清除视图，主体切换丢弃旧回包；刷新不重试写入或签发 Key。完整生效门禁、持久最近异常和 A03/签发同版本复用仍待后续交付。

当前 IntegrationStatus 仅有 state、unresolvedOperations、asOf，旧 coordinator/servingSet/qualificationGates 已删除。下表描述 ModelView/RevisionView/PriceView/CheckView/IntegrationStatus 的目标扩展，尚未接通字段不能视为当前 API；P3 的现有占位不得直接改成“已同步”。权限列“企”均指正常 Web 企业管理员。

原生诊断操作详情已接 `NativeModelCheckFacts.functionalResult`，只读展示 Java 已接收的原 Main 签名报告；无报告显示“尚未接收”，八项功能状态与原 Key 清理分别呈现。当前报告不授生产资格，实际供应商发送次数、供应商停止及最终费用仍未核验。页面刷新只 GET 原事实，不创建检查、不触发桌面执行或模型调用；完整报告/资格及桌面触发仍按 L14/L19 联验。

模型详情的“选择价格并检查”进入原生价格页，所选价格的前置核对后显示受限检查表单。仅当前 `READY` 且无阻断原因可提交；重新核对版本、原定 CNY 上限后创建三分钟的原操作。回执未知时保留原命令；查看/刷新不创建新检查。操作详情的“在桌面打开原检查”链接仅含原操作 UUID，桌面只对已登录的正常企业管理员显示确认面板，收到链接不自动发起模型调用。用户可明确启动、只读查询或停止原本机检查，退出账户移除入口并丢弃迟到界面结果。当前服务端真实前置仍为 `BLOCKED`；浏览器 `READY` 响应夹具只证明页面合同，不代表在线来源已就绪。

| 页面字段 | Java DTO/API | LiteLLM 数据来源 | 权限范围 | 时效/未知状态 | 验收 |
| --- | --- | --- | --- | --- | --- |
| 业务模型 ID/名称、活动/候选映射与价格 | ModelView.id/alias/active/candidate；GET /models、/{id} | Java 版本关联；L2 的 model_name、model_info.id，GET /v2/model/info 或已验证 /model/info | 企 | 业务提交时间与原生 observedAt 分列；缺关联 NOT_INTEGRATED | MF01：两个业务版本和价格版本不串 deployment，分页完整 |
| 原生部署 ID、受控路由、Provider/upstream、原配置版本 | RevisionView.nativeDeploymentId/nativeRoute/providerModel/configDigest；GET /models/{id}/revisions/{r} | L2 的 model_info.id、model_name、litellm_params.model；原生响应服务端白名单化 | 企，只读安全 ID/模型名 | 原生缺失/不一致为 MISSING/CONFLICT；不回传 endpoint/凭据/完整 params | MF01：只返回白名单、候选不提前被普通 Key 使用 |
| 配置价格、实际采用价格、费项单位/依据 | PriceView.currency=CNY/items/nativeOverrides/effectiveCosts/effectiveCostDigest/costCatalogDigest/adoptionStatus；GET /models/{id}/prices/{p} | 原生 input_cost_per_token、output_cost_per_token、cache_read_input_token_cost 等固定版本支持项，L2/L10 及 Router 实际有效成本；仅 model/info 不足时缺口保留 | 企 | “已保存配置”和“实际采用已核对”分列；缺 cache/额外费项/目录身份不能激活；不从 token 再算费用 | MF02：人民币各适用费项实采，两个价格并存/重启/刷新/迟到事件保持原身份；不混内置美元缺省 |
| 业务状态、DB 写入、进程采用与同步失败 | ModelView.configuration.nativeSync{desiredDigest,observedDigest,state,observedAt,reasonCodes,operationId} | Java 原 operation + 原生资源定向重读及受信实例采用证据，L2 | 企 | SAVED/VERIFYING/CONFIRMED/FAILED/UNKNOWN 分列；HTTP 200/页面重读不证明所有 worker 已采用 | MF03：写成功重载失败、部分副本、丢回执均不误切活动指针 |
| 服务健康、最近检查/成功时间、失败类别 | ModelView.availability{state,observedAt,lastSuccessAt,source,reasonCodes}；CheckView.items/failedStage/errorCode/errorSummary | L3 /health、/health/history 或受控 POST /health/test_connection；实际诊断报告关联 deployment/suite | 企 | 无样本 UNKNOWN，过期 stale；进程存活、单探针成功、完整能力合格分别展示；错误脱敏 | MF03：鉴权/路由/超时/预算/上游/未测可区分；有费用的检查遵守独立诊断门禁 |
| 企业版/版本/预算/许可及依赖就绪 | IntegrationStatus.target/observedVersion/edition/licenseReady/budgetReady/requirementGaps | Java 配置和已验证原生 version/DB/coordination Redis/hook 证据，L3/L12 | 企 | 未取证 UNKNOWN，不以 licenseReady=true 代替 EB 验收；不返回授权内容 | MF12、EB06：mock 与有效官方授权结果分列 |

实际价格读取若仅获得 DB 配置，`adoptionStatus=UNVERIFIED`，不能伪造“实际采用”；目录缺项继承/重载仍遵守详细设计 2.3 的冻结门禁。前端去除新价格的多币种/汇率/通用计费上界/Java rounding 输入，旧价格按原合同只读。每百万 token 等仅是已确认同币种单位换算，不是计费器或外汇换算。

## 5 A05 多层预算字段映射

预算详情按“企业 → 全部祖先部门 → 当前部门 → 员工”显示独立行，**Team 表示直接部门，不重复一行同部门金额上限**；其模型限制由 Java 按授权结果同步，与预算行分别解释。根部门若也是实际部门节点，其 Tag 与企业 Organization 各有独立身份和作用；不能无依据省略任何适用 Tag。每行金额不相加，多个适用上限也不简单取最小值生成新“有效预算”。

预算页只读各原生主体的**当前周期**，`EffectiveBudgetView.cycleMode=CURRENT`；只按业务对象筛选，月度频率/周期及下次重置时间只读，没有历史月份选择器。`/budgets/effective` 不接受历史 period/startDate/endDate 筛选，传入返回 `UNSUPPORTED_FILTER`，不能静默改查当前。用量日期筛选只影响第 6 节的历史消费；A01/A03/A05 的当前预算卡始终显示当前周期及截至时间，钻取时不携带历史预算期间。不设计历史预算执行快照表、采集任务、查询/回放 API 或页面，原有调额操作历史保持只读；daily activity 不随预算重置清零，也不能据其反推历史预算 spend、余额或限额。普通查询快照、组织发生时快照和有效价格快照仍服务于各自原合同。

| 页面字段 | Java DTO/API（/budgets/effective） | LiteLLM 数据来源 | 权限范围 | 时效/未知状态 | 验收 |
| --- | --- | --- | --- | --- | --- |
| 企业/祖先/当前部门/员工、限制路径与绑定状态 | EffectiveBudgetView.layers[].subjectType/subjectId/relation/bindingStatus/organizationVersion | Java 稳定映射、请求时组织快照；L4/L5 与 /team/info、L11 核对 Organization/Team/User/全 Tags | 企全企业；部门仅获准解释，越权祖先隐藏用量 | 缺层/重复 Budget/组织版本不符为未就绪，阻止签 Key | MF04、EB01/EB05：至少三级、兄弟/调岗/部门移动及同名跨企业 |
| 企业额度 | layers[].maxBudget/limitMode/currency | GET /organization/info?organization_id=... 的 litellm_budget_table.max_budget，必要时 POST /budget/info {budgets:[id]}，L4/L6 | 企；部门不泄漏无权企业总额 | 企业必须正额，缺项/REMOVE 拒绝；原生读失败为 null+原因 | MF04、EB02/EB04 |
| 每个部门及祖先额度 | 同上，limitMode=LIMIT/UNLIMITED | POST /tag/info {names:[受信名称]} 返回各 litellm_budget_table.max_budget，L5/L6 | 企；部门按授权字段过滤 | 有来源的 null 是自身不限额；缺来源不能显示不限额；REMOVE 保留对象和周期 | MF04、EB04：首次设限/LIMIT/REMOVE/下调不清 spend |
| 员工额度 | 同上 | GET /user/info?user_id=... 的 user_info.max_budget；L4 | 获准人员 | 无个人限额仍受其余层约束；零输入语义未决返回 REQUIREMENT_GAP | MF04、EB02/EB04，apply_user_budget_to_team_keys 生效 |
| 企业当前原生消费 | layers[].nativeSpend/spendSource/spendObservedAt | Organization.spend；L4 | 企；部门不得读取无权企业整体消费 | 数据库异步更新，不等于含全部预占的实时数，也不是供应商扣款；无权返回 null+NOT_AUTHORIZED | MF04：与原生同一水位核对，跨月/迟到按原生记，不重分摊 |
| 员工整体当前原生消费 | 同上，另含 spendVisibility=FULL/RESTRICTED | GET /user/info 的 user_info.spend；L4/L14，原生全局 User 计数器 | 本管理端首期仅企可看完整值；部门管理员固定 RESTRICTED，nativeSpend=null、缺失原因为 NOT_AUTHORIZED；额度/周期另行验权 | 调岗不拆分/清零 User.spend；不能以部门可见用量替代该字段，不能由差额/比例/导出泄漏隐藏值 | MF04/MF11：同月 A→B 调岗，新部门看不到含 A 消费的整体数、比例或差额；失权清除旧值 |
| 当前/祖先部门当前原生消费 | 同上，暂可 null | **来源缺口**：L5 的 /tag/info 和 /tag/list 未投影 Tag.spend；L6 Budget 无 spend。L7 Tag 日统计只支持时间段统计 | 获准范围，越权祖先隐藏 | 未验证可靠原生只读来源前 SOURCE_UNAVAILABLE；不得把日统计之和冒充预算执行的当前周期 spend，更不能读写 Redis counters 补账 | MF04/V02：确认可用原生查询/官方扩展的只读合同及跨周期一致性后才能标 KNOWN |
| 月度周期、业务时区、下次重置、就绪 | layers[].budgetDuration/budgetResetAt/cycle{timezone,start,end,readiness} | Org 关联 budget_id 的 POST /budget/info 完整 budget_duration/budget_reset_at（organization/info 嵌套不含 reset），Tag 嵌套 Budget、User 自身字段；L4–L6 | 获准范围 | 原生给下次重置时间，不给可靠周期开始时不做固定天数减法；上海自然月边界仅在初始化及当前周期已核对后标确认 | MF04、EB04：创建即 null+1mo，Org/Tag 先 Budget+未来 reset；后改额度不重发周期 |
| 写入/缓存同步、最近核对及失败 | layers[].sync{writeState,cacheState,operationId,observedAt,reasonCodes} | Java 原 operation、实体 API 回执与定向查询、L5 原生广播及运行观察 | 企；部门只读允许的状态 | 写成功与缓存确认分开；Pub/Sub 无全 worker ACK，不能凭 PUBLISH 成功显示“全实例生效” | MF03/04、EB03/04：双实例、丢通知/重启/断 Redis；必要通知补发不改 spend |
| 拒绝原因/限制来源 | EffectiveBudgetView.blockingSources[].subjectRef/type/reason/observedAt | 原生 budget 异常及可信主体关联，L12；模型 D01 限制另列 | 获准范围；越权层只显示“上级预算限制” | 只列已证实命中层，其余为未确认；数值差/最小值不能断言哪层必然拒绝 | MF04：逐层耗尽及估算偏低边界 |
| 在途预占/剩余额度 | reservationAmount=null/reservationStatus=UNAVAILABLE；availableAmount=null | L12 内部实现不是可靠、完整管理查询源，本轮未确认全层公开查询合同 | 获准范围 | 默认显示“在途占用暂不可查，无法提供准确可用余额”；若展示 maxBudget−nativeSpend，只能另名“额度与已记录消费差额（未含在途）”，两值可靠且同水位才算，不能用于准入 | MF04/V03：没有可靠来源仍保持缺口，不建立 Java 预占/余额 |

当前只读实现的币种保留合同：在 CNY 有效成本覆盖尚未核验时，`layers[].maxBudget/nativeSpend/currency` 保持 null；允许读取的精确原始值放 `nativeValues{maxBudget,spend,currency:null,currencyEvidence:UNVERIFIED,spendStatus}` 单列。该组只能标“原生数值，币种未核验”，不能以人民币金额或余额展示。权限过滤同样作用于此原始组，部门管理员 User.spend 不得借此旁路。`cycle.readiness=BOUNDARY_MATCHED` 只表示下次重置匹配观察时的上海月边界；cycle.start、水位、完整周期执行、缓存采用和正式企业预算资格仍分别未知。完整只读 schema 见 [T01 2.6](litellm-a04-t01-contract-checklist-history-20261030.md#26-当前原生预算只读查询)。

当前管理端 `/admin/budgets` 提供逐层只读视图及企业管理员调额工作流，企业管理员和部门管理员共用逐层视图，选择器来自各自获准业务对象；后者没有企业入口或模型编辑权限。前台定时读取，隐藏暂停；瞬时错误保留来源与原时间并标过期，失权/对象丢失/范围变化先清旧数据，切换对象或会话丢弃迟到响应。原生数值按上述无币种组展示；未知、原生 null 不限额及已知零值分开处理。调额页面合同见 T01 2.7/2.8；正式执行资格仍须独立验收，页面验证不证明授权企业预算执行，见 [当前只读页面报告](../../management/testing/results/litellm-native-v1-budget-ui-20261016.json)。

企业 LIMIT 正值；部门/员工 LIMIT 正值或明确 REMOVE。允许下调至已消费以下并提示新请求可能被原生拒绝，不采用旧“结算+预留最低额度”规则。提交后核对原生写入及缓存，未知先查原操作，不能重建主体。失败、取消、TTL、跨周期迟到费用和请求前估算均按原生行为；业务结果未知继续核对，不能据此重复发送。任何运维修正绑定都须经业务映射核对及撤权流程，普通原生 UI 不成为第二写入口。

## 6 A01/A03/A05 请求、费用与趋势字段映射

以下字段复用 UsageSummary/UsageBucket/UsageRequestView；A03 固定人员复用相同服务，A01 与 A05 同口径、同筛选、同 snapshotId。Java 只聚合已认证的原生费用/usage 及业务请求证据，不解析 Provider 私有 JSON/SSE 计价。原生 entity 日统计可用于原生调用维度，不能替代业务 request/attempt 关联。

分期优先于下表的完整目标：本期接经过币种、范围及零值语义核验的原生请求数/成功失败/费用/token/趋势及可得的网关耗时/TTFT。下表涉及新采集链的业务逻辑计数/完整结果分布、全部尝试/重试、端到端 P50/P95、presence/完整性证明和按业务发生日重聚合留作后续设计；没有现有可靠来源时不采集补齐、不显示零、不以原生次数改名替代。无法确认未知事件总数时，unknownCostCount/覆盖率也为 null，不能假设总体完整。

2026-10-22 已接企业概览参考：NativeUsageContracts.View 的 logicalUsageState=NOT_INTEGRATED、nativeCnyCost=null、shanghaiTrendState=UNAVAILABLE、watermark=null。nativeReference 独立显示原生日标签、记录次数/成功失败、输入/输出/总 token 和原始金额，dayBoundary/currencyEvidence/usagePresence=UNVERIFIED，类型 ALL_NATIVE_RECORDED_KINDS；空记录不等于零使用，原生成功不等于任务完成，完整性 UNCONFIRMED。S04 将概览/汇总显式升级 LITELLM_NATIVE_USAGE_V2，移除旧 exportSnapshot 签名/回传，统计缺口不因导出升级为已确认。

当前两条 GET 只接受唯一 startDate/endDate，前后核验管理员会话和组织映射；原生 I/O 不持有 PG 事务，范围变化 409。概览遇到来源故障、错绑、UNKNOWN 或失权隐藏旧计数，前台每 60 秒刷新；与保留旧值的预算视图分别处理。固定源文件摘要、上海日界限制、默认零和历史部门过滤缺口见[来源核验](../../management/testing/native-source-contract/native-usage-source.md)。5 项单元、8 项 PG、1 项实际原生 API、2 项 Chromium 和 6 项离线断言通过，实际 API 使用明确模拟许可/合成日记录，浏览器非空数据为响应夹具，详见[报告](../../management/testing/results/litellm-native-usage-overview-20261022.json)。没有新增供应商调用或费用；本增量不关闭完整 MF05–MF07/MF11/MF13。

2026-10-30 最新目标：将旧“生成 → 原 id 查回 → 下载”改为“导出 CSV”，使用 LiteLLM 原生导出且不额外添加字段。新 POST 只提交当前日期和明确版本，由 Java 按当前权限及可信 Organization 映射调用原生接口并返回原生文件；不再补 sourceAsOf、币种、耗时、说明或自定义合计行，也不改写原生值。页面可继续说明按导出时查询生成，人民币和日界限制沿用既有展示，不承诺文件覆盖 L21 全部页面指标。失败可重新只读导出；失权/范围变化报错，切账号/查询或卸载后忽略迟到响应并释放 Blob。既有 10000 行/4 MiB 下载边界、文件类型/安全文件名及原生 CSV 安全仍须验证，不开放 Key 明细导出。退出自定义 CSV 渲染、exportSnapshot/HMAC、新持久文件及双端 SHA；已有文件按原权限/有效期只读到期，存量清空后退出旧下载。合同见 [T01 2.10](litellm-a04-t01-contract-checklist-history-20261030.md#210-企业概览即时-csv目标合同)。旧报告仅证明原实现，原生接线和 S04/S05 适用范围待验，不扩大历史人员/部门范围。

CSV 当前 8 项单元、14 项 PG、3 项 Chromium 通过，本轮另有 14 项迁移基线通过。真实浏览器 HTTP 包含生成提交后丢回执、只查原结果、重建后端 JVM 及原会话下载；非空统计仍为明确响应夹具，详见[CSV 报告](../../management/testing/results/litellm-native-usage-csv-20261022.json)。没有新增 LiteLLM 或供应商调用，不关闭完整 MF11/MF13。

成功调用耗时参考已接总计、日记录和旧自定义 CSV（历史实现，S04 切换原生导出后不再额外补耗时列，页面能力保留）：`nativeReference.timing` / `days[].timing` 返回适用范围、总毫秒、已计时样本数及加权平均。原生提供样本总和与次数，Java 负责受权查询适配、总日一致性核对及平均值计算；React 展示并以 BigInt 复核。毫秒平均保留最多 3 位小数、HALF_UP，原始数值用精确字符串；有效 0 毫秒保留，无样本平均未知。计时字段异常仅隐藏耗时，保留已核验计数；错范围/失权仍隐藏整个原查询。页面明确仅含成功、非内部、有有效计时的样本，不当作业务端到端或全部请求平均，也不生成 TTFT/P95。完整字段、CSV 列与状态见 [T01 2.11](litellm-a04-t01-contract-checklist-history-20261030.md#211-企业概览原生成功调用耗时参考)，验证见[耗时接入报告](../../management/testing/results/litellm-native-usage-timing-20261022.json)。

| 页面字段 | Java DTO/API（usage/summary、trends、requests） | LiteLLM 数据来源 | 权限范围 | 时效/未知状态 | 验收 |
| --- | --- | --- | --- | --- | --- |
| 逻辑请求、活跃人员、真实 Provider 尝试/重试 | logicalRequests/activeUsers/providerAttempts/retries/attemptCoverage | 逻辑 request/task 由 Java；L9 日志/L10 hooks 关联实际转发。L7 api_requests 是原生统计次数，不保证枚举全部内部 Router 尝试 | 企或获准部门/人员，排除诊断与非模型调用 | 无完整 retry hooks 证据时 providerAttempts/retries=null，单列 nativeCalls；不把日志一行视为一次业务请求/一次真实 Provider 尝试 | MF05：两次原生调用、内部重试、预检拒绝、诊断分别核对上游计数 |
| 成功/失败/取消/未知/进行中、完成成功率 | logicalResults{...}/completionRate{numerator,denominator}；nativeResults 另列 | 业务权威终态/dispatch，L9 status/metadata.status/error_information 及 L7 successful_requests/failed_requests 作原生调用结果 | 同上 | 业务取消/进行中/未知不能由原生两类成功失败或 HTTP 200 推出；分母零为不适用 | MF05：流式 200 后报错、取消有费用、断流、未终结均不误判 |
| 原生费用、未知费用次数、币种/成本版本 | nativeCost/unknownCostCount/costCoverage/effectiveCostDigest | L10 response_cost 与 L9 SpendLogs.spend，L7 spend 仅在币种/身份/完整性可信时汇总；请求 ID/事件 ID 幂等 | 同上 | 缺成本/默认零无证据为 UNKNOWN；部分仅加已知并标下界；不同来源不得重复相加 | MF06：回调重发、日志和回调同笔、迟到/冲突、旧外币；不按 token 重算 |
| 输入/输出/总 token | usage.inputTokens/outputTokens/totalTokens 及各 coverage | L10 标准 usage.prompt_tokens/completion_tokens/total_tokens；L9 同名日志字段；L7 日聚合 | 同上 | 标准化/DB 默认 0 可能丢失“未上报”，必须保留来源 presence；无法证明时 null，不能由列存在认定已确认 | MF06：缺 usage、合法 0、部分/冲突与 Responses 归一化；只有已知输入输出且语义兼容才可求总和 |
| 缓存读/缓存写 token、推理输出 | usage.cacheReadInputTokens/cacheCreationInputTokens/reasoningOutputTokens | L10 标准 usage 的 cache_read_input_tokens/cache_creation_input_tokens 或归一化 prompt_tokens_details.cached_tokens/cache_write_tokens、completion_tokens_details.reasoning_tokens；L7 有缓存两列但无 reasoning 独立汇总列 | 同上 | 每字段保留覆盖，只有已验证归一化含义才作输入/输出子项；不得重复加总。推理未采集时缺口，不解析正文补 token | MF06：缓存读/写/未上报分列；合法 0 保留；跨 Provider 归一化与输入包含关系实测 |
| 网关耗时、平均值、业务端到端耗时、P50/P95 | gatewayDurationMs/avgGatewayMs/logicalDurationMs/p50Ms/p95Ms/timedSamples | L9 request_duration_ms 或同一网关时钟 endTime−startTime；L7 总毫秒/计时次数只含成功、非内部、有效毫秒整数的样本，只足以算这类样本平均；[来源核验](../../management/testing/native-source-contract/native-usage-timing-source.md) | 同上 | 显示适用范围/样本数；0 个样本时平均值未知，有效 0 毫秒可保留。网关耗时不等于业务端到端耗时；无逐条有效样本不算百分位 | MF07：最近秩百分位、样本数、慢失败和重试；A03 成功请求 P95 保持原设计，日平均不能代替 |
| TTFT | ttftMs/ttftSamples/ttftCoverage | L8/L9 completionStartTime−startTime，须已确认流式且时间合法；非流式 completionStartTime=endTime 不适用 | 同上 | 缺首 token 时间 UNKNOWN，非流式 NOT_APPLICABLE；不能拿总耗时或 TTFT=0 填空 | MF07：JSON/SSE、首 token 缺失/取消、毫秒单位；显示适用/有效样本 |
| 日趋势、部门/模型分布及钻取 | buckets[].date/metric/coverage；dimensions；snapshotId | L1/L7 /{user,team,tag,organization}/daily/activity/aggregated，或完整原生事件投影按可信请求发生时范围汇总 | 同上，筛选选项也验权 | 固定上海日界、明确请求创建日/原生调用日两口径；原生按天结果无法换成上海边界时不得直接改日期标签 | MF07/V04：上海 00:00、UTC 换日、跨日重试及迟到；跨祖先/子 Tag 不重复汇总 |

完成成功率仍为“已转发成功逻辑请求 / 已转发终结逻辑请求”，分母含成功/失败/取消/结果未知，排除进行中和预检拒绝。原生调用成功率另名展示。机构趋势和请求创建日费用投影与预算当前周期 spend 是不同口径，跨周期不强行相等，不由 Java 把原生费用重摊回历史预算周期。

Tag 可用于祖先包含后代的聚合，但祖先 Tag 与子 Tag 的结果有重叠；组织总量使用唯一 Organization 来源或去重请求，部门排行榜要明确“直接部门”或“含下级”，不能相加重复行。调岗历史按当时快照及当前可访问性过滤；只有当前 Team 日汇总而无历史范围证据时，部门视图不能直接放行该聚合。受权性无法证明则拒绝查询；已证明授权但采集不完整才可返回部分。不能先分页再在浏览器过滤。

部门人员统计统一标“授权范围内用量”，与第 5 节员工整体预算计数器分开。本期只复用经过范围验证的原生日统计或现有受信业务来源；仅有按 User 汇总而不能过滤发生时部门的数据时返回 `UNSUPPORTED`，不能泄漏完整计数器或补零，不新建采集链解决此缺口。L15 的 TeamMembership 消费只可在成员生命周期、统计覆盖、周期及迟到费用实测通过后作为独立“员工在该 Team 内用量”来源，不是本期必接字段，也不替代部门 Tag/员工 User 的预算消费；不得为填页面而增设重复成员预算。

### 6.1 本期统计字段交付表

L20–L22 按下表逐字段交付，不以完整目标表要求新建采集系统。开发完成要求来源适配、权限/筛选、已知/未知展示及导出一致；本机验收允许显式 mock/合成数据，不能据此标正式金额通过。已有可靠来源但尚未接线属于待开发；只有经来源核对确认无法提供的字段，才可用下列缺失状态完成本期能力说明，并在后续目标中保留缺口。

| 字段/能力 | 本期数据来源与接线 | 无可靠来源时的处理与完成边界 |
| --- | --- | --- |
| 原生请求/成功失败、输入输出 token | 复用已接原生日统计/日志，保留调用类型、分母、范围及零值语义；同筛选用于页面与 CSV | 不能证明 presence 的值保持 null/UNVERIFIED；空记录不等于零，原生次数不改名为业务请求数。已接查询的来源、权限及缺失行为仍须验证 |
| CNY 费用、当前预算/spend | 复用原生成本/消费及预算查询；金额关联已核验人民币价格和模型身份，Java 只做受权投影 | 原始币种不明的数值独立显示，不贴 CNY；CNY 字段保持未知。本机可验证该行为，但真实 CNY/预算的正式验收不能以“显示未知”关闭，不开发汇率转换或 Java 账本 |
| 网关平均/单次耗时 | 复用已接有效样本总毫秒/样本数与原请求日志；明确成功、非内部等适用范围 | 无样本为未知；非法或缺失时只隐藏对应耗时。现有可核验样本必须接通，不用日平均推算 P95 或 TTFT |
| TTFT | 仅复用同时具备可信流式标记、首 token 时间和同一时钟起点的现有记录 | 当前已知日志缺可靠流式标记且首 token 时间可能回退，保留 UNKNOWN/原因；确认非流式才标 NOT_APPLICABLE。缺失展示验收可完成，不为补值新增事件采集 |
| 上海日界趋势 | 仅使用已按上海边界生成的原生结果，或现有、受权且可核验发生时刻的记录投影 | 当前组织日聚合不能靠 timezone 参数重分日，上海趋势保持 UNAVAILABLE；可单列原生日期参考，不能改标签冒充上海趋势。无可用来源时不新建跨日重采集链 |
| 历史部门/人员用量 | 复用能够证明发生时归属且符合当前访问范围的原生或现有业务记录 | 仅有整体 User 汇总时返回 UNSUPPORTED/原因；不得用当前部门成员关系放行完整消费，也不新增成员预算填页面。该能力缺失与查询越权拒绝分别验收 |
| 同筛选原生日志明细与统计 CSV | 只连接已有受信 ID 和已核验维度，保持获准范围与筛选语义一致；CSV 按最新 S04 调用原生导出，不补 asOf 或页面独有指标；采用相同权限和适用筛选，数据可与页面较早查询不同 | 不按时间猜接，不新增持久跨系统关联。可靠来源具备的本期筛选/明细仍须接线；A09 关联和时间线专项延期，不能据此退出原生日志查询 |
| 完整逻辑结果、全部尝试/重试、端到端 P50/P95、采集完整性和正文 | 本期仅保留已有可信记录可说明的局部事实，不追加完整采集能力 | 按既有合同显示 NOT_INTEGRATED/null；完整能力及 A11 延期，不列为本期开发或验收门禁 |

每次来源核对记录具体接口/字段、适用模型/范围和缺失原因，沿用现有 DTO 状态，不为此新建状态机。正式许可/供应商依据未齐仅阻塞对应正式结论；不能阻塞无关页面交付，也不能放宽权限、CNY 来源或 UNKNOWN 保护。后续若取得可用来源，再补对应字段适配和定向验证，不重做已完成页面或引入通用采集平台。

<a id="7-a09a11-关联与正文映射"></a>

## 7 L22 原生请求日志查询与 A09 延期边界

### 7.1 本期原生请求日志查询

2026-10-29 已确认：L22 仅交付“原生请求日志查询＋统计 CSV 导出”。Java 从 LiteLLM 原生日志接口读取，按当前组织权限及可信映射提供员工、部门、模型、日期、状态或请求编号筛选、分页和脱敏详情。日志白名单包括模型、原生请求/调用号、成功失败、错误分类和脱敏原因、时间、可得耗时、Token 和费用；币种及可靠性分开表达，未核验数值不冒充人民币、零消费或业务任务成功。无可信归属的筛选拒绝，不新增 Java 费用账本或完整采集链。

当前已有 `GET /enterprise/ai/traces/requests/{requestId}/native-log`，但仅从 A09 原任务详情按原准入查回，并非独立日志列表。后续复用其查询、耗时和脱敏组件，接通独立日志入口与获准筛选；不要求管理员输入任务编号或 Key 才能查原生日志。已有实现按原网关、凭据和已提交发送归属定向查询 `/spend/logs/v2`，返回前重验会话及版本；这些既有保护继续适用，不把未知或缺失当作未执行或零费用。日志缺失和权限失效清除旧数据。统计 CSV 按第 6 节及 S04 即时查询导出，不与 A09 时间线或 Key 诊断绑定。

### 7.2 A09/A11 后续参考（延期）

**A09 任务追踪本期延期，不继续开发、接线、产品化或专项验收，不作为 L22/S05/L23 本期完成前置。** 后续可能使用 LiteLLM Lens；是否采用、部署版本及 Java/Main 业务事件上报恢复时再定，当前不追加 Lens 接入任务。Lens 可承载已上报的执行步骤，Java/Main 仍负责各自业务事实，不因需要排障建设第二套完整时间线。

现有 `/admin/traces` 的任务状态、代次、准入和凭据组件保留为已有实现，完整工具时间线和业务结果仍未接入。原生查询入口与其解耦待实现；本次文档决定不等于页面已隐藏、接口已移除或独立日志入口已交付。保留已有业务状态、基础错误记录、撤权、中断和必要清理，不删除业务控制表或放宽准入。

A11 内容/分段/归档/下载继续延期，本期无正文读取或基于正文容量的模型接纳门禁；普通管理员菜单隐藏 A11，旧路由直达显示“本期未开放”，不请求正文。以下为延期方案的历史字段参考，恢复时按实际 Lens 或其他方案重审，不要求原样实现全部 DTO、关联或采集链：

| 页面字段 | Java DTO/API（traces、content） | LiteLLM 数据来源 | 权限范围 | 时效/未知状态 | 验收 |
| --- | --- | --- | --- | --- | --- |
| task/generation/thread/turn/request/attempt | TraceView.businessRefs；NativeCallLink.businessRequestId/attemptId | Java 可信执行记录，L10 官方 hooks 建立来源关联；不是原生自动提供的业务对象 | 企；A03/05 只提供获准且非全局追踪的摘要 | 未关联明确 UNLINKED；不按相近时间、用户或模型猜接 | MF08：一 task 多 request/attempt、多代次、重复事件及无关联 |
| LiteLLM 请求号/调用号/上游响应号 | NativeCallLink.nativeRequestId/nativeCallId/providerResponseId | L9 request_id、litellm_call_id；Provider 响应 ID 仅可信原生日志有该来源时返回，字段映射待实测 | 企 | native request_id 不等于业务 requestId。litellm_call_id 可来自客户端 x-litellm-call-id，不能独立作为身份/权限/唯一关联证明；一业务 attempt 可对应多个原生调用 | MF08：ID 重复/伪造/冲突、Router 重试/日志缺失均保留证据，不误去重 |
| deployment、模型、Provider、用户及组织 Tags | NativeCallLink.nativeDeploymentId/modelGroup/provider/subjectSnapshot | L9 model_id/model_group/model/custom_llm_provider/user/team_id/organization_id/request_tags；与受信 Key/Java 发生时路径交叉核对 | 企 | 标签只是扁平集合，层级和名称由可信历史映射解释；客户端普通 metadata 不升级为预算身份 | MF08、EB05：漏祖先、跨企业、变更后迟到及 client tags 覆盖 |
| 原生费用/usage/耗时/TTFT/结果/错误 | NativeCallView.metrics/error{code,type,summary,stage} | 复用第 6 节；L9 status 与 metadata.error_information，L10 原生费用 | 企；A05 只返回安全统计 | 流式状态、业务停止、费用和正文四种结果独立；错误不得泄漏 Key/headers/body/内部地址 | MF05–MF08：错误脱敏、原生空值不补零 |
| 请求/响应正文存在及完整性/归档 | ContentView.request/response{integrity,archiveStatus,hasReadableContent,capturedThrough,expiresAt,reasonCodes} | L9 详情可能返回 messages/response/proxy_server_request、冷存储引用；可靠保存结果及截止位置须来自实际持久化链 | 仅企的 A11；A09/usage 无正文 | 原生空 JSON 可能是未存/移出冷存储，不是空内容证明；有内容不证明完整。不能自动把 PG/冷存储映射成 COMPLETE/ARCHIVED | MF09：可靠暂存/归档失败/部分/未保存/到期、容量不足；保持原 D07 合同 |
| 请求/响应片段及下载 | ContentPartView.offset/nextOffset/body；ContentDownloadView | Java 在原生可用正文/受信正文存储上适配，不能从员工本地对话回填；L9 读取能力待验证 | 仅企，每次读取/下载重验 | 未测分页/容量明确缺口，超限不截断成“完整”；下载过期 24 小时仍不得超过正文 expiresAt | MF09/11：单边可读、分段重试、到期清除已加载内容、下载重验 |

LiteLLM session_id 仅作来源分组提示，不自动等于本产品 task/thread；业务或追踪关联也不扩大组织访问权限。A09/Lens 未接通或业务结果缺失不阻塞本期原生日志查询和统计导出。

<a id="8-执行-key-只读诊断"></a>

## 8 执行 Key 只读诊断（已有实现，独立界面不列本期交付）

2026-10-29：L22 不再单列面向用户的 Key 诊断；A09 延期，L12/L13 诊断流程也按既定决定延期。本节仅记录原 A09/A04 已有实现和历史字段合同，保留代码、受权记录及必要清理，不要求本期继续产品化或补齐完整 MF10 诊断界面。Key 可作服务端关联条件，明文/hash 不下发；原生日志与统计导出不以本节完成为前置。撤权、Main 中断和实际准入验证继续归 L07–L10 等原负责项。

当前增量已在 `/admin/traces` 原任务详情复用凭据查询，保留 `/admin/task-keys` 直达兼容，并有 A04 原检查卡片。任务查询须输入已有业务任务 ID，可限定代次；列表中的业务创建时间和历史签发回执到期明确标注来源，详情的本次原生到期只在原身份匹配时显示。原生查回、业务撤权及清理分别展示；失权、错绑或读取失败清除详情。原请求日志可单独实时查回，持久关联仍未接入，不扩展为通用 Key 管理。

原请求日志详情另显示“原生日志耗时”和“首 token 时间”。总耗时使用原生 `request_duration_ms` 原值（接口可能按起止时间补算），合法零可显示；字段无效仅该项未知。当前列表不能核验流式标记及首 token 时间，首 token 始终显示未知，不从完成开始时间猜测。前端拒绝伪造 TTFT、越界耗时和缺失日志携带旧耗时的响应，错误/失权清除旧数据。它不代表纯模型或业务完成耗时，不改变列表 UNLINKED；细则见 [T01 2.12](litellm-a04-t01-contract-checklist-history-20261030.md#212-原请求原生日志耗时参考)。

员工任务凭据详情另列当前受信主体映射、当前 D01 业务模型授权和当前活动版本/价格/路由。原生 I/O 后在最终组织锁事务内重新读取本地事实：当前映射 MATCHED/MISMATCH/UNKNOWN，变化原因区分完整路径及组织/策略版本；当前模型授权 ALLOWED/DENIED/UNKNOWN，带当前组织/策略/控制版本和拒绝来源；活动映射 MATCHED/CHANGED/UNAVAILABLE，原签发路由保持原样。组织和策略版本一律十进制字符串，避免浏览器精度丢失。主体映射来源为受信 PG，不冒充原生当前成员观察；D01 允许也不证明历史 Key 可运行，当前执行授权仍 NOT_CHECKED，实际请求继续经过租约、预算和运行时准入。错误或响应错绑隐藏整份详情，来源未知字段清空旧值。

| 页面字段 | Java DTO/API（execution-keys） | LiteLLM 数据来源 | 权限范围 | 时效/未知状态 | 验收 |
| --- | --- | --- | --- | --- | --- |
| 绑定员工、直接部门/企业、全部祖先 Tags、业务代次/租约 | ExecutionKeyDiagnosticView.subjects/pathMatches/taskId/generationId/bindingId | L11 info.user_id/team_id/organization_id/metadata.tags 或生成合同的 tags，与业务受信快照核对 | 企；不返回 hash/明文/完整 metadata | 当前绑定与签发时快照分列，不匹配为 MISMATCH，不能仅有 Key 即视为可运行 | MF10、EB05；P6 当前拒绝非空绑定必须先迁移 |
| 允许业务模型/原生部署路由及端点 | allowedModels/allowedRoutes/modelMappingStatus | L11 info.models/allowed_routes，Java route→业务版本映射及当前 D01 | 企，只读白名单 | 签发集不等于当前有效授权；失权/遗漏明确；无任意编辑模型集合入口 | MF10：空集/不匹配/权限撤销，无 master 权限 |
| 到期、禁用/删除、业务撤权/原生撤销 | expiresAt/nativeStatus/businessRevokedAt/revocation{state,observedAt,reasonCodes} | L11 info.expires/blocked/status/deleted_at，加 Java 原撤销操作和定向核对 | 企 | 业务撤权提交与原生删除确认独立；一次 404 不证明从未存在/从未调用，查询失败 UNKNOWN | MF10：300 秒、丢回执、删除归档、缓存撤权、组织变更和长任务换 Key |

不显示明文 Key、复制/再次领取、延长期限、自由新建长期 Key 或修改 Organization/Tag 的操作。必要撤销由任务/人员/模型原业务入口触发，未知只查原操作。原生接口接受 hash 查询，但完整原生返回对象仍须服务端剔除 echo key/token/敏感 metadata。短期 Key 轮换和当前活动 turn 采用继续按 G01/X03 验收，不因诊断页存在宣称通过。

## 9 待验证、验收与开发顺序

| 缺口 | 关闭条件 | 未关闭时页面/执行行为 |
| --- | --- | --- |
| V01 许可/版本/人民币成本 | 固定镜像与有效官方授权，原版授权检查；国内供应商人民币全部适用费项实际采用与成本身份冻结 | 展示未就绪，相关激活受阻；开发 mock/HTTP 200 不记正式通过 |
| V02 Tag 当前周期 spend 来源 | 核对固定版本可用的可靠原生只读查询或官方扩展，并验证当前周期、重置/迟到及水位；表字段存在不算 API 合同 | 部门额度可显示已确认部分，nativeSpend 为缺口，不能伪造预算余额 |
| V03 全层在途预占查询 | 目前未确认可靠完整查询；只在原生提供且经验证后映射，不要求自建 | 预占和准确可用余额 null，差额仅作带说明的非权威信息 |
| V04 统计时间/范围/覆盖 | 本期核对 daily API 上海边界、延迟、去重、同月调岗/迟到费用的权限、整体计数器隐藏及原生零值是否有证据；完整 retry 采集、端到端百分位和采集完整性证明延后 | 无现有来源则 null/未接入；受权性不能证明则拒绝，不能借延期放宽权限；TeamMembership 若采用另验 |
| V05 日志与后续正文链 | 本期核对原生日志查询的脱敏 ID/错误/可得耗时及可信授权范围；A09 任务追踪和 A11 正文及完整采集延期 | 原生日志来源缺失明确说明；A09/Lens/A11 未接通不阻塞 L22，不计为通过 |
| V06 全层预算/缓存/Key | EB01–EB06，User+Org+至少三级 Tag、共享协调 Redis、LIMIT/REMOVE/首次周期/重置、双实例故障、组织变更全部后代撤权 | 原生准备未核对不签执行 Key，写入与同步分列，不补 Java 金额算法 |

性能配套验收另按 PF01/PF02/PF08：同版本展示/签发/同步、授权保存但未生效、部分失败/重试、空集及撤权旧 Key 实际拒绝、失鲜/乱序后恢复均需新证据。页面只展示业务所需脱敏状态，不暴露 Key/headers/原生管理配置；PF 性能指标仅进入测试报告，不新增 SLO 产品。

页面验收编号供任务引用，全部为“待实现/待实测”，不是已通过测试。A09、Key 诊断界面及 MF09 整项延后；MF08 仅验本期原生日志，MF05/MF07/V04/V05 的完整事件依赖部分延后，MF06/MF11/MF13 也只验本期已开放来源、权限和缺口，不通过新增采集填齐字段：

| 编号 | 最小可执行验收 |
| --- | --- |
| MF01 | Java API/浏览器两业务模型/版本及两个价格绑定正确原生资源，普通 Key 不能访问候选，脱敏字段正确 |
| MF02 | 人民币实际定价、适用缓存/额外费项、成本快照/目录身份，两价并存及重载/重启/迟到费用；外币历史不混入 |
| MF03 | 写入/采用/健康/授权四状态、丢回执/部分采用/过期健康与脱敏原因；重查不产生新写动作或新检查 |
| MF04 | 企业/三级祖先/当前部门/员工逐层展示，EB01–EB05；预算只查当前周期，历史期间参数拒绝、切换用量日期不改预算卡，重置前后历史用量仍可查且不反推历史预算；Tag spend 缺口、原生预占不可查及无准确余额的页面状态必须测 |
| MF05 | 本期核对原生次数/成功失败的命名与分母，不替代业务结果；已有业务来源单独列，无完整来源的逻辑状态/尝试/重试显示未接入。完整重试采集及双口径全覆盖延后 |
| MF06 | 本期核对已有原生费用/token、合法零/默认零、缓存/推理缺失及不重复汇总，无 Java 二次计费；无法证明全量覆盖或未知总数则为 null。新可靠回调/事件采集延后 |
| MF07 | 本期核对可查询的上海日界、迟到趋势、同筛选钻取、去重、原生网关耗时/TTFT 及样本；业务端到端 P50/P95 和完整跨日重试链无现有来源则未接入，相关采集延后 |
| MF08 | 仅验本期原生日志入口、筛选/分页、可信组织范围及 ID 伪造/冲突/缺失、错误脱敏；不暴露正文或提供重跑。A09 时间线、业务结果及完整采集专项延期，不为日志关联缺口新增追踪平台 |
| MF09（延后） | A11 权限、请求/响应独立保存/归档/可读性、可靠持久化/容量、部分/过期、分段/下载及无本地补录。保留为后续验收，不计本期门禁 |
| MF10（Key 诊断界面延期） | 保留原历史 Key 诊断合同及证据，不列 L22 本期界面门禁；受信绑定、原生权限、撤权、中断及必要清理仍按 L07–L10 核验，不因界面延期豁免核心控制 |
| MF11 | 部门/人员/调岗范围、筛选选项/总数/导出都验权；同月 A→B 调岗，企业管理员可查原生完整 User.spend，B 管理员该字段为 null+NOT_AUTHORIZED、仅见获准 B 用量，A 请求迟到费用不泄漏到 B；未知历史归属拒绝，失权清值，差额/比例不得旁路泄漏。CSV 按最新 S04 当前权限调用原生导出并在输出前复核，验证适用筛选、原生字段和值一致且无额外列、无 Key 泄漏、CSV 安全、10000 行/4 MiB 及拒绝截断；不再要求文件 asOf、自定义未知状态或 L21 全量指标补齐；存量文件依原权限和有效期排空，不延寿/提前删，不新增持久文件或正文 TTL 链 |
| MF12 | A04 原有企业管理员权限不放宽，新统计读取逐路径授权；原生 UI/管理 token 不下发；许可 mock 与正式证据明确分列 |
| MF13 | 本期验 A01/A03/A04/A05 及 L22 原生日志/统计导出的加载、空、失权、失鲜、部分和未接入状态；A09 和独立 Key 诊断界面不作为本期前置，A11 隐藏且直达显示未开放。待核对只查看/刷新原请求和来源，不新增人工备注、证据写入或结案；刷新不产生新推理或金额写入，业务 UNKNOWN 不因预算释放而重发；历史报告按原范围保留 |

性能部分优先采用[计划 PF01–PF08](litellm-a04-implementation-plan-history-20261030.md#31-性能优化任务2026-10-25-采纳)及新准入合同；以下为保留的产品交付依赖，不再以逐请求 Java D01 或独立发送领取作为目标。

下一步按以下依赖实施，设计和只读空状态可先行，不能先用合成数填满生产页：

1. **T01/T04 冻结字段和来源**：版本化 DTO、逐路径权限、CNY 费项及原生响应样本，冻结当前预算/历史用量分区、来源只读刷新和员工整体消费隐藏规则，优先确认 V02/V03/V04；不可获取项保留显式缺口，不以“做完页面”为由补 Java 账本。
2. **T08/X01 原生适配**：模型/凭据/有效价格、Org/Tag/User/Budget 周期及缓存，迁移 P6 Key 绑定，只读查询可得原生费用/usage。正式企业验收须有效授权；先测 EB 与 MF01–MF06 的本期来源合同，不新建可靠事件采集。
3. **X03 真实执行与最小关联**：真实 Electron/app-server Responses、受信全路径 Key/撤权/换 Key，原有 task/request/attempt 幂等和结果查回、可得费用来源；用定向测试核对一次发送及原生重试边界，不以新建生产观测链替代执行证明。
4. **T09/X02/T10 与 A04 联调**：按 S01/S02 分列本次执行/引用功能、业务资格、诊断停止/Key 清理和费用待核清；费用缺失不单独禁用激活/沿用。按变更影响选择检查，仅改价显示复用依据与新成本/路由最小调用；原生采用、激活/default 和价格迁移继续核对。付费验收独立资格/累计费用控制保留，不将产品估算改成 Java 上界。
5. **T12 本期逐页接数据**：先 A05/人员详情当前预算与可授权用量，再 A01 原生概览、L22 独立原生日志入口及 S04 原生统计 CSV；复用既有日志及下载组件，退出自定义 CSV 渲染，按适用 MF 范围核对组织权限、筛选、分页、脱敏、输出前权限和失败处理。A09 任务追踪延期，Key 仅后台关联，不新增 Key 诊断界面或完整采集；Lens 不列本期前置，A11 不开放。
6. **T11/T13 迁移与交付**：旧来源/未决资源核清后受控退役，固定目标全链、有效授权及 EB06 通过再声明产品可用。任何部署、付费测试或 Git 提交都不是本次文档工作的执行动作。

后续阶段（不定日期、不计本期完成条件）：A09 任务追踪恢复时优先评估复用 Lens，按实际需要确定 Java/Main 事件上报及关联，不预设另建完整自有采集和时间线平台；A11 可靠正文能力继续独立延期，恢复时再确认存储、容量、期限及读取边界。当前不追加部署或接入工作，也不把延期记作验收通过。

本次文档完成不等于 T08–T13/X01–X03、EB01–EB06 或产品整体完成；相关历史 Goal 状态仅代表当时记录。


### 2026-10-16：原生主体初始化管理页面（部分完成）

新增企业管理员专用 `/admin/native-subjects` 和菜单，使用现有业务部门/员工选择器及固定 `LITELLM_NATIVE_V1` 版本头。创建计划只保存原始意图；企业要求正额度，部门明确 LIMIT/REMOVE，员工首次 REMOVE/null；金额保持字符串，零值不转成不限额。原生主体/Organization/Budget/直接部门 Team、原重置时间和各步骤只读，原初始化额度不冒充当前预算。`VERIFIED` 仅表示初始化关联已核对，不代表 CNY 费用、授权、缓存或执行 Key 可用。

明确区分“初始化或推进未发送步骤”和“只核对原结果”。提交前重读完整主体及步骤；版本或步骤变化时不 POST，显式重读后清除原因并重新确认。双击只生成一个命令，未知提交只保留原命令身份，控制器不保存重发回调；400/422/5xx/超时均先查原命令，查询 404 不证明未提交，不重发。409 需明确读取后才能确认新动作；错误合同/主体/动作/expectedVersion/命令信封不能接受，旧身份及关闭后的迟到结果不回填。顶部查询操作可导航到已验证原生回执对应的当前主体步骤，导航不执行写入。

详情 404 清除旧主体，401/403 清除页面和表单；瞬时读取失败保留原初始化事实并提示可能过期，动作禁用到成功重读。列表/详情前台 60 秒读取，隐藏暂停。无原生管理通道时仍可查询保留的业务 PG 元数据。真实固定运行时浏览器链保留原授权检查：原生 Budget 建立并核对，Organization 创建仍 403，步骤为 OBSERVED/UNKNOWN、映射 PLANNED；显式核对及原命令查询不重发创建，不生成执行 Key。合成页面响应另行标注，不能作为企业预算执行证据。

测试数量、镜像/安装清单、失败修复及逐项资源回收见 [主体页面报告](../../management/testing/results/litellm-native-v1-subject-ui-20261016.json)。未修改 Java、迁移、Desktop、app-server、固定参考或授权检查；原 417 项暂存字节保持，未暂存/提交/部署，付费推理仍 0 / CNY0.00，原 CNY1.00 上限保持。下一步接预算调整与同步工作流；有效授权 EB01–EB06、完整 CNY 费用/服务集合采用、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放，Goal 未完成。


### 2026-10-16：预算调整后端已接入，页面待联调

V048 与专用版本化预算入口接入原 command/preview/operation/outbox。企业/部门/员工只接受业务 ID、expectedVersion、明确 LIMIT/REMOVE 与精确金额字符串；企业不可 REMOVE，零值保持 REQUIREMENT_GAP。预览仅查本地受信映射/版本，受理同事务保存不可变意图、控制版本、审计和 202 回执，浏览器不能传原生 ID/Tags/消费/周期。原命令回放只返回原回执。

原 EXECUTE 在短事务内重验当前主体/完整路径/组织版本、原会话、租约及原生未来自然月基线后，永久占用一次发送；事务外仅调用实体更新的 ID+max_budget。丢 ACK、404、超时或占用后崩溃仅查原结果，不重发。尚未开始的过期执行也不由 RECONCILE 代发，可明确取消后新命令。原写 ACK、本地匹配观察、全服务缓存采用分列；只有前两者已核对仍停在 RECOVERY_REQUIRED/VERIFYING_NATIVE，CACHE_ACK_UNAVAILABLE，不能显示全实例已生效。没有新增金额账本、历史预算快照或人工核费工单。

当前预算调整仅有后端开发证据，管理页仍只读；真实固定运行时的原生企业额度修改、有效授权 EB01–EB06、完整 CNY 费用与全服务采用未通过，不能据此签 Key 或授执行。本轮共 195 项不同用例通过：45 项单元、143 项 PG 集成及 7 项真实 HTTP，含 53 项新增；重复单元运行不重复计数。首轮 SQL 失败、测试预期修正和 HTTP 旧迁移断言均保留原记录。测试、首轮迁移失败修复及资源回收见 [本轮报告](../../management/testing/results/litellm-native-v1-budget-adjustment-20261016.json)。未修改企业授权校验、Desktop 或 app-server；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变。

页面后续先读 control 原版本，再预览、明确确认并提交原 command；响应未知保持原编号查回，写入/本地观察/缓存状态分列。不得因 writeState=VERIFIED 显示“全部生效”，不得把未核验原生数值贴 CNY 标签。


### 2026-10-16：当前预算调额页面与原命令查回（开发验证）

`/admin/budgets` 已接企业管理员专用 control → 预览 → 明确确认 → 调额受理 → 原操作进度。部门管理员维持范围过滤的只读视图；无 VERIFIED 映射显示未就绪，不出现提交入口。金额保持十进制字符串，拒绝零、指数、符号及格式超限；企业不能移除上限，部门/员工明确 REMOVE/null。仅提交业务对象与版本化原意图，不传原生 ID、消费、重置时间或币种，不建立金额账本。

预览失效、输入变化或版本变化必须重新预览确认；双击同步锁只允许一次提交。提交超时、5xx、错误回执及查询 404 只保留原命令编号查回，不保存重发回调。受理回执校验原命令、BUDGET_ADJUST、完整业务对象及 operationId；顶部查询操作可返回对应预算对象/原进度。RECONCILE/CANCEL 仅依据重新读取的原操作当前允许动作，预算恢复页面没有 RETRY。来源瞬时故障保留原编号与待查弹窗，暂停新调额；失权或对象/身份/会话切换清除旧视图并隔离迟到结果。

写入回执、本地原结果观察与全部执行缓存采用分别展示，VERIFIED 不显示全部生效；币种、在途和精确余额缺口保持。当前币种未核验的原生数值不贴人民币标签。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。前端合同及验证边界详见 [调额页面阶段报告](../../management/testing/results/litellm-native-v1-budget-adjustment-ui-20261016.json)。浏览器正向调额使用明确页面响应夹具；真实隔离后端验证权限、未就绪与查询回归，不能替代有效授权的企业额度修改验收。上一阶段 195 项后端证据单独保留，不计为本轮重跑。

用户已接受网关首请求确认顺序；接下来实现受信 Main/真实 turn/网关有界等待的签名绑定，并补齐实际运行端来源、完整 CNY 成本/服务集合采用、诊断/激活/退役及全链验收。企业授权检查、固定参考和 app-server 保留；付费调用仍 0、费用 CNY0.00、原累计上限 CNY1.00 不变，不暂存、提交或部署，整体 Goal 继续开放。

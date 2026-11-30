# A04 实施合同清单

> 历史快照范围（2026-10-30）：保存本次统一前的方案、阶段状态和证据，正文中的“当前/本轮/下一步”仅适用于其记录日期；不作为新业务目标或新链通过结论。现行内容见[litellm-a04-t01-contract-checklist](litellm-a04-t01-contract-checklist.md)；替代关系见[统一 ADR](../adr/2026-10-30-litellm-confirmed-business-alignment.md)。本快照只增加范围说明并将同批文档链接指向历史版本，原正文与证据结论保留。

> 2026-10-30 S04 最新决定（已确认）：使用 LiteLLM 原生统计导出，不额外添加字段。Java 仅做当前权限、可信组织映射和下载接线，不继续维护自定义 CSV 渲染，不补 asOf、币种、耗时或来源列；L21 页面范围保持原决定。旧持久文件按原权限和有效期排空后退出。原生导出仍待开发、待验收，详见[业务审查第 10 节](litellm-integration-business-logic-review-20261028.md#10-s04-原生-csv-导出与旧文件退出2026-10-30)。本条替代旧文中要求自定义 CSV 字段的目标，历史实现和报告保持原范围。

> 2026-10-27 四项简化：费用核清与模型资格分开，兼容检查按变更影响选择，未发送凭据意图取消后重新提交，CSV 改为受权即时导出。以[本轮 ADR](../adr/2026-10-27-litellm-diagnostics-recovery-export-simplification.md)及计划 S01–S05 为准。2026-10-28 已实现并定向验证影响 K/H 的 FEES 资格解耦；S01 完整展示/投影、S02 完整按影响检查及 S03/S04 保持开放，S03/S04 不作为本轮 K/H 前置。

> 2026-10-27 聊天历史合同见第 4.5.30 节及[恢复位置核对 ADR](../adr/2026-10-27-litellm-resume-without-full-history-validation.md)：保留归属、恢复配置和当前执行/未决操作检查，恢复只核对最近已确认 turn；取消全部已闭合历史逐项比对及旧快照造成的固定会话轮数限制。2026-10-28 H01–H04 约定的隔离本机开发与验收完成，不改写旧报告或签名向量；当前结果见[验收记录](litellm-l09-l10-acceptance-20261027.md)。

> 2026-10-27 任务 Key 合同见第 4.5.29 节及[任务 Key 解耦 ADR](../adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)：取消持续容器/PID/采集签名、短时认证观察对 Key 的直接和间接门禁。Main 请求签名、业务版本/任务检查、原生认证与撤权保留。2026-10-28 K01–K04 约定的隔离本机开发与验收完成；下列旧来源门禁仅保留历史实现含义，正式条件仍开放。

> 2026-10-27：PF01–PF08 已完成约定的本机单 worker、Docker Compose/mock 开发与验收，见[当前源码验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。Java 在变化时计算并同步 D01，LiteLLM 执行请求时模型权限；业务控制采用一次最终原子准入，无独立发送许可。目标合同见[性能设计](litellm-native-performance-design-history-20261030.md)，产品剩余任务与正式验收条件见[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。以下按日期保留的旧记录仅表示当时状态。

> 2026-10-21 当前范围以[第二版分支范围](litellm-native-current-scope-history-20261030.md)为准：保留完整企业桌面及必要授权控制；AGT、治理产品、可靠正文/完整采集与独立进程证明不属本期。本文后部按日期追加的旧方案、迁移编号和验证记录只作历史证据。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](litellm-integration-architecture-history-20261030.md#522-首期业务控制与独立证明延期)。

日期：2026-10-15。状态：企业及祖先部门额度按[企业预算设计](litellm-enterprise-budget-design-history-20261030.md)改用 Organization/全祖先 Tags；按 [原生能力 ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)更新目标合同；代码迁移和本方案真实验收待完成。旧 M1 与后续分段报告保留，不视为原生模型、凭据、费用和预算链已经通过。行为依据为 [详细设计](litellm-a04-detailed-design-history-20261030.md)，任务依据为 [实施计划](litellm-a04-implementation-plan-history-20261030.md)。

2026-10-15 本期范围：A11 可靠正文链与模型调用跨系统可信事件采集保留设计，延后开发；正文可靠保存/容量接纳/归档/TTL/下载及完整重试、业务百分位、采集水位证明不计本期门禁。本期使用已核验原生查询和现有受信业务记录，缺项明确未接入；不新建采集链填满页面。预算/Key 受信绑定、业务授权/撤权、一次 dispatch、UNKNOWN 原结果查回保留。AGT 引擎及治理产品移出本期，必要授权与执行安全控制继续保留。历史预算快照和人工费用核对工单继续删除；历史实施记录不改写。分期与后续完整合同见[管理前端设计](litellm-management-frontend-design-history-20261030.md)。

## 1 范围与公共合同

### 1.1 入口与身份

| 入口 | 身份与用途 | 边界 |
| --- | --- | --- |
| 现有 A04 `/enterprise/ai/*`，浏览器经 `/api/enterprise/ai/*` | 正常用途的企业管理员 Web 会话 | 配置/授权/检查/操作等读取、预览、轮询、恢复均重验；员工、部门管理员、改密受限会话和桌面 token 拒绝 |
| 新增 overview、usage 读取、effective budget 读取 | 正常 Web 企业管理员或获准部门管理员 | 按[观测 API 权限表](litellm-management-frontend-design-history-20261030.md#3-公共-api权限与状态)逐方法/路径实现；部门范围含筛选选项/总数/字段，越权祖先额度/消费隐藏，不放宽现有 A04 权限 |
| 新增预算写入、trace/content/key 诊断、导出及来源核对 | 正常 Web 企业管理员 | 不授部门管理员；每次读取/下载仍重验；无自由 Key/Tag 编辑、金额结算或手动释放入口 |
| `/enterprise/commands/{commandId}` | 现有命令查询认证；A04 结果另验管理员/Web 用途 | 原编号只返回脱敏回执；失权拒绝，不改变个人改密命令规则 |
| LiteLLM 管理 API | Java 受控服务身份，经私有管理入口 | 不对浏览器/Main 开放 master key、模型和 credential 管理；网络动作在企业 PG 事务外 |
| `/enterprise/internal/ai/*` | 已登记网关的独立服务身份 | 本期只做业务准入、dispatch、所属结果查回与可得原生费用来源；正文/新可信采集延后；拒绝自报主体、金额结算及员工/Web token |
| `/internal/ai/deployment/*` | 已退役的旧配置包接口 | 当前没有生产处理器；不恢复旧协调器认证、执行或清理链 |
| 原生诊断与桌面入口 | 既有服务身份或桌面会话/实例证明，另验资格 | Main → AI-free client → app-server；Renderer 不接收秘密、原始 RPC 或运行配置 |

Web、桌面与网关认证链互斥。内部身份失败直接拒绝，不退回 Web，不以路径排除、`@SaIgnore` 或内网可达代替认证。服务登记、实例持有和任务登记都不授予模型权限。

### 1.2 传输和命令

保留 `commandId,reason,expectedVersion`、规范化版本/keyId、严格未知字段校验、ID 十进制字符串、UUID 运行编号与 UTC 时间。HTTP 200/201/202 使用既有信封；202 只表示受理，实际状态查询原 operation；主体初始化动作按 2.5 查询原命令与主体步骤。未知结果、503、404 不能触发自动创建新命令或重发推理；同号先核对历史元数据，再按固定版本验证。

采用原生来源需要新增严格、显式版本的 DTO/协议和增量迁移。当前 M1、签名请求及历史回执不能仅因文档更新被重新解释；字段上线顺序由所属任务实测。公共错误见详细设计 8.1，包括 `REQUIREMENT_GAP`，不回显上游请求/秘密。页面只保留允许的 `fieldErrors,currentVersion,operationId,correlationId,retryAfterSeconds`。

### 1.3 DTO 与状态归属

| DTO/状态 | 本次合同 |
| --- | --- |
| ProviderView / RevisionView / ModelView | Java 的稳定业务 ID、版本和 D01，关联原生 deployment/credential/configDigest；不回传原生 credential 值和内部地址 |
| PriceView | 完整有效原生成本、目录来源/版本/摘要及 effectiveCostDigest、单位/币种、业务价格版本；Java 不从 token 再计算收费；原 PRICE_V1 字段仅按旧版本解释 |
| GrantView / default / preview | 复用组织交集、版本、policyEpoch、影响预览；原生 Team 预算不能代替任意深度 D01 |
| CheckView | 本次执行/引用功能覆盖、停止/Key 清理事实、当前资格与独立费用状态；费用待核清不单独阻断 QUALIFIED，PASSED 不等于启用 |
| NativeModelCheckFacts.functionalResult | 当前报告绑定检查计划，区分本次 case/引用原报告及未覆盖，旧八项报告按原版本读取；无报告为 null。实际发送/停止未确认仍 UNKNOWN；费用 UNVERIFIED 不推导功能失败或模型无资格 |
| OperationView | 当前来源仅 LITELLM_DB_API；原资源、阶段、回执与核对状态；ACK/观察不代表采用。新路径不提供 RESUBMIT_SECRET；旧 WAITING_FOR_SECRET 只读解释并可安全取消，取消后重提有新号 |
| 费用/预算视图 | 有明确成本依据时才标 CNY，保留原生金额、事件 ID、周期与核对状态；历史报告中的 `LEGACY_JAVA`/外币不重新解释，当前不提供旧账本适配。部门额度写入与异步缓存同步分别展示，投影不成为余额权威 |

新增观测 DTO 使用 `contractVersion=LITELLM_NATIVE_V1`，返回字段级 presence/coverage、source、evidenceStatus、asOf/watermark/stale/missingFields/reasonCodes。原生默认零值不能自动成为已知零；没有可靠来源的 Tag 当前周期消费、全部在途金额及准确可用余额留 null。原生 spend 是网关配置费用，不是供应商扣款；预算周期与按请求发生日统计分开。完整字段与 MF 验收见[管理前端设计第 4–8 节](litellm-management-frontend-design-history-20261030.md#4-a04-字段映射)。

当前合同检查：`EffectiveBudgetView.cycleMode=CURRENT`，历史预算 period/startDate/endDate 参数返回 `UNSUPPORTED_FILTER`，历史日期只影响用量统计，原调额操作历史保留。历史预算快照和人工费用核对工单从当前设计删除，不定义快照采集/回放或工单表/编号/写入合同；`UsageReconciliationView` 只是原请求/操作及来源的只读投影，id 定位原对象，refresh 只查询原结果/重读来源，无人工备注/证据录入/指派/结案 payload。本管理端员工整体 `User.spend` 仅企业管理员可见，部门管理员返回 `nativeSpend=null, spendVisibility=RESTRICTED` 及字段级 `NOT_AUTHORIZED`，额度/周期另行验权。部门用量必须按当前授权与发生时快照过滤，不能用局部汇总替代整体计数器，也不能由比例/差额旁路泄漏。验收按 MF04/MF11/MF13，包含同月调岗、旧请求迟到、失权清值及重复刷新不产生新推理。A11 正文与模型调用可信事件采集保留合同，延后开发/验收；预算绑定、当前授权与执行保护保持本期范围。

保留业务 Provider/模型启停、Check/Operation/cleanup 的公开状态语义。新增原生 phase 采用详细设计 6.1，不把旧 phase 直接改义；业务已提交不能因清理失败倒写。`SKIPPED_REFERENCED` 是清理结果，不能变成启停状态。

Main 原结果使用 `NATIVE_DIAGNOSTIC_SUITE_OUTCOME_V1`，经 `POST /desktop/ai/native-diagnostic-results/{operationId}` 一次提交、GET 原回执查回；仅当前正常管理员桌面会话可用，Web/员工/网关身份不适用。原 Main Ed25519 签名绑定原检查、会话/实例、Key 指纹、原调用记录及固定八项终态，信封最多 32768 字节，不含模型原文、Key 或运行配置。意图与签名摘要先持久保存，重启和丢回执不再 POST。接收后关闭原检查的新领取、确认与发送占用，操作终态需另核原 Key 清理；原报告不可覆盖，生产资格另有权威来源。规范摘要由 Java/Main 共用的固定夹具核对，不能以此代替真实网关整链验收。

## 2 Web 接口实施矩阵

编号、路径和业务权限延续现有 A04。下面是目标职责，不表示新 payload 已实现；价格、KEEP/字段删除、状态来源的变化必须由严格版本和页面一起上线。路径相对 `/enterprise/ai`，C01 例外。

### 2.1 能力与 Provider

| ID | 方法与路径 | 保留业务/改用原生能力 | 任务 |
| --- | --- | --- | --- |
| P01 | GET `/capabilities` | 支持的原生 profile/字段/成本/检查和实际 readiness；含产品差异，不伪造健康 | T04/T08/T09 |
| P02 | GET `/providers` | 业务 Provider 分页与原生来源摘要 | T04/T06 |
| P03 | GET `/providers/{id}` | 脱敏详情及原生关联 | T04/T06 |
| P04 | GET `/providers/{id}/config-revisions` | 不可变业务配置快照 | T04/T08 |
| P05 | GET `/providers/{id}/credential-versions` | 版本/字段名/状态/引用摘要；原生管理响应严格脱敏 | T06/T08 |
| P06 | POST `/providers` | 校验支持协议与合法地址，创建业务草稿 | T04 |
| P07 | PUT `/providers/{id}` | 版本/预览，追加配置版本；不能覆盖旧原生配置 | T04/T08 |
| P08 | POST `/providers/{id}/credentials:replace` | 原生 credential create/受控替换及原 operation；KEEP 支持先验证 | T06/T08 |
| P09 | POST `/providers/{id}/credentials:delete` | 原生 credential 删除与引用保护；字段删除能力先验证 | T06/T08/T11 |
| P10 | POST `/providers/{id}/enable` | 当前凭据恢复 guard；不自动恢复模型 | T05/T10 |
| P11 | POST `/providers/{id}/disable` | 先提交业务拒绝/撤销，再异步撤 Key/处理原生资源 | T05/T09/T10 |
| P12 | DELETE `/providers/{id}` | 无引用才 ARCHIVED；不级联删除原生 credential 或历史 | T04/T11 |

新秘密仅在 P08 受控提交和唯一发送持有者内存使用，由 LiteLLM 加密持久化。秘密丢失时，经 O07 在共用发送锁/CAS 下确认 NOT_STARTED 并提交终态取消后，才按当前权限/版本/预览以新号和新候选提交，可输入不同值。取消 O08 同值恢复及专用内容 HMAC/规范化/密钥环依赖；SEND_CLAIMED/UNKNOWN 只查原结果并适用清理。同号秘密 POST 不重复接收，保留 GET 原结果及通用命令历史核验。KEEP/部分替换不获支持，不回读秘密或建立 Java 秘密库，见[详细设计 3.2.1](litellm-a04-detailed-design-history-20261030.md#321-原生凭据意图与取消后重提)。

### 2.2 模型价格与检查

| ID | 方法与路径 | 保留业务/改用原生能力 | 任务 |
| --- | --- | --- | --- |
| M01 | GET `/models` | 目录分页、授权与当前原生接入状态分开 | T04/T05 |
| M02 | GET `/models/{id}` | 业务详情与当前主体有效授权 | T04/T05 |
| M03 | POST `/models` | 稳定 alias/modelId 草稿，默认无活动映射 | T04 |
| M04 | PUT `/models/{id}` | 显示名/说明更新，alias 不改，不能替代原生配置版本 | T04 |
| M05 | GET `/models/{id}/revisions` | 不可变业务版本与原生关联分页 | T04/T08 |
| M06 | GET `/models/{id}/revisions/{revision}` | 固定版本及 configDigest 详情 | T04/T08 |
| M07 | POST `/models/{id}/revisions` | 固定 Provider 配置/credential 与完整映射；T08 通过原生 model API 建候选 | T04/T08 |
| M08 | POST `/models/{id}/revisions/{revision}/retire` | 原 operation、依赖/排空核对及原生 deployment 删除 | T11 |
| M09 | GET `/models/{id}/prices` | 原生成本配置/来源版本分页，旧价格明确标注来源 | T04/X01 |
| M10 | GET `/models/{id}/prices/{priceRevision}` | 固定配置及单位/币种/证据；不声称原生等同 PRICE_V1 | T04/X01 |
| M11 | POST `/models/{id}/prices` | 受支持的原生成本字段与依据；改变价格建立新原生配置版本 | T04/T08/X01 |
| M12 | GET `/models/{id}/checks` | 固定版本报告分页 | T09 |
| M13 | POST `/models/{id}/checks` | 有限诊断、原生预算/Key、suite/期限/次数与独立许可；缺资格/差异拒绝 | T09/X01/X02 |
| M14 | GET `/model-checks/{checkId}` | 实际子项、原生费用、停止/清理和资格；本期无正文，A11 内容查询延后 | T09 |
| M15 | POST `/model-checks/{checkId}/cancel` | 先撤诊断许可、停止新 dispatch；核对原生费用，不自行释放金额 | T09/X01/X02 |
| M16 | POST `/models/{id}/activate` | 核对原生采用与合格报告，再 CAS 活动版本；候选不得提前业务可用 | T10 |
| M17 | POST `/models/{id}/disable` | 当前业务拒绝与待生效意图撤销，远端清理独立收敛 | T05/T10 |

M07/M11 已接入显式 LITELLM_NATIVE_V1 版本头与独立 DTO，M05/M06/M09/M10 同步区分新旧来源。M07 保存原始原生凭据关联；M11 原子保存候选 CNY 字段/来源依据并受理 MODEL_REGISTER，同号回放不产生新版本或发送。当前目录/依据仍为未核验声明，完整 CNY 来源/原生实际有效成本冻结尚未完成。V044 已实现已冻结候选的内部 MODEL_REGISTER 原 operation、持久一次发送占用、worker 与 UNKNOWN 原部署查回；同号回放原回执，占用后不重发。直接 ACK 和本地观察分开保留，都匹配仍不获得实际采用资格或活动指针，不能据此开放旧入口的原生生产创建/启用。

M13 已增加显式 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1` 的独立检查 DTO：`contractVersion/executionBackend/commandId/reason/expectedVersion/modelRevision/priceRevision/expiresAt/maxBudgetCny`。检查编号、路由、RESPONSES 协议、固定套件及 7 次调用上限由服务端确定；新命令期限为当前 30 秒至 5 分钟内，预算不超过独立诊断主体额度。同号原命令返回原回执，不续期、不另建检查、不再次生成 Key。命令/意图/outbox 同事务受理，原生 MODEL_CHECK worker 已接一次签发、轮询、取消与原 Key 清理；删除丢回执后只读恢复。成本/采用/预算/真实 runner 前置仍未就绪，真实在线请求继续拒绝，隔离测试的 READY 前置替身不授予生产资格；M12/M14 报告与 M16 激活尚未接通。详见[当日开发记录](litellm-a04-development-20261021.md)。

管理页面已接 M13 独立命令：提交前只读重查当前前置条件和模型版本，冻结原期限/预算/版本；未知回执查询原命令，显式重试仍使用相同编号和原内容。`daswork://model-diagnostics/{operationId}` 只携带规范小写 UUID，通过 Main 的单项待打开队列和账户 IPC 白名单打开桌面管理员面板，不携带服务地址、凭据或模型配置，也不自动启动。管理员明确启动才调用已有 `model-diagnostics:start`；刷新和重启恢复只读。打包系统注册、真实 Main/Java/网关整链与生产资格仍需独立验收。

业务 `(modelId,revision,priceRevision)` 固定唯一原生资源和路由，例如 `dw-model-42-r3-p2`，并核对完整有效成本字段、目录身份及 effectiveCostDigest；目录刷新/重启不能改变旧路由价格。候选即使已在 Router 内也不能被普通 Key 使用；诊断依赖有限模型 Key 和业务 hook。原生 model block 会阻断诊断，不能用“已 block”假称可检查。新版本核对完成再切业务指针，不能覆盖在途旧版本成本。

### 2.3 预览操作默认与授权

| ID | 方法与路径 | 目标职责 | 任务 |
| --- | --- | --- | --- |
| C01 | GET `/enterprise/commands/{commandId}` | 原编号脱敏查回；404 不表示未提交 | T02/T03 |
| O01 | POST `/impacts:preview` | 原动作/权限/版本摘要；秘密只含字段动作 | T03 |
| O02 | GET `/impact-previews/{id}/items` | 当前允许的依赖/影响分页；过期或失权拒绝 | T03 |
| O03 | GET `/operations/{id}` | 当前原生 operation 状态及来源 | T03/T08 |
| O04 | GET `/models/{id}/operations` | 模型关联 operation 分页 | T03/T04 |
| O05 | GET `/providers/{id}/operations` | Provider 关联 operation 分页 | T03/T06 |
| O06 | POST `/operations/{id}/recover` | 不接收秘密；RECONCILE/有证据支持的非秘密 RETRY/CLEANUP；SEND_CLAIMED/UNKNOWN 不重发 | T03/T06/T08–T11 |
| O07 | POST `/operations/{id}/cancel` | 秘密意图取消与发送共用锁/CAS，确认 NOT_STARTED 后终态取消并封锁原发送；回执未知先查原号；检查走 M15 | T03/T10/S03 |
| O08 | POST `/operations/{id}/credentials:resubmit` | 旧同值恢复已实现；目标为关闭该入口/页面/允许动作，旧等待意图经 O07 安全取消后走新 P08，不继续原秘密操作 | S03 |
| G01 | GET `/default-model` | 默认、版本、policyEpoch；无默认为 null | T05 |
| G02 | PUT `/default-model` | 合格已启用模型或 null；默认不授予权限 | T05/T10 |
| G03 | GET `/grants/{subjectType}/{subjectId}` | D01 显式/继承与当前有效交集 | T05 |
| G04 | POST `/grants:preview` | 组织/祖先版本和 before/after；不得越父权限 | T05 |
| G05 | PUT `/grants/{subjectType}/{subjectId}` | 当前版本、集合、previewId；业务组织仍由 Java 拥有 | T05 |
| I01 | GET `/integration-status` | 当前只返回 state、unresolvedOperations、asOf；不返回旧协调器或没有来源的采用/资格占位 | T08/T09/X01/X03 |

O01 预览动作保留 PROVIDER_CONFIG/CREDENTIAL_REPLACE/CREDENTIAL_DELETE/PROVIDER_ENABLE/PROVIDER_DISABLE/PROVIDER_DELETE/MODEL_CHECK/MODEL_ACTIVATE/MODEL_DISABLE/REVISION_RETIRE/DEFAULT_SET；授权预览走 G04。预览动作与持久操作 Kind 不等同：当前 Kind 仅 CREDENTIAL_REPLACE、MODEL_CHECK、MODEL_REGISTER、BUDGET_ADJUST、REVISION_RETIRE，检查/激活仍明确不可用。恢复入口存在不代表任何 kind 已实现，必须按当前来源/phase/事实校验。

O08 为新增严格专用合同，后端已接入、完整本期验收仍开放；其 commandId 为新的恢复编号，originCommandId 为原凭据意图，另带 operation expectedVersion/reason 和固定动作的秘密字段。当前管理员恢复不修改原 actor/目标；秘密不进入普通命令/outbox/审计。同号核对、允许动作、取消与页面清除以详细设计 3.2.1 为准。原 43 项 Web 合同保留，本次增加 O08 后目标为 44 项，旧 Controller 不接受新 DTO。新 NativeProviderCredentialController 仅匹配 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`，body 另验 contractVersion/executionBackend。首个原生 profile 仅支持完整非空 apiKey REPLACE；原生 P05 的只读元数据和列表页已接入，V043 另返回显式登记的 nativeModelMappings 数量，complete=false/运行引用未知仍保留；取消后的原生引用封锁不代表迟到发送已停止或物理删除完成，P09 仍待完整引用/原生退役及删除合同完成；显式原生头不会回落旧卷接口。OperationView 增加 executionBackend，Accepted 暂沿原回执字段。

### 2.4 管理观测合同补充

[管理前端设计第 3 节](litellm-management-frontend-design-history-20261030.md#3-公共-api权限与状态)定义 overview、usage、effective budget、trace/content、Key 诊断和来源核对等**新增待实现**路径；不计入上述 A04 目标 44 项接口的实现/验收数量。T01 实现前固定新 schema、查询范围/分页/快照、错误信封、权限及 DTO 字段，不向旧 Controller 静默提交新字段。

必须区分业务 task/request/attempt、原生 request_id/litellm_call_id/deployment、实际 Provider 尝试与费用来源；客户端可设的调用 ID 不构成可信身份。A01/A05 共用同一统计合同，A03 复用获准人员投影；TTFT/P95/cache token 已有产品设计，但待来源、样本和真实链验收。A09 不含正文，本期只展示现有受信来源，逻辑结果/重试/业务 P95 无来源则未接入；A11 可靠保存/归档/期限合同全部延后。原生网关耗时/TTFT 能独立核验才显示，Key 只读诊断不回传明文或 hash。

任务 Key 只读增量固定为 `GET /enterprise/ai/tasks/{taskId}/execution-keys` 和 `GET /enterprise/ai/tasks/{taskId}/execution-keys/{credentialId}`，要求唯一原生版本头、正常企业管理员 Web 会话。列表只接受 `generation?`、`page=1`、`pageSize=20|50|100`，白名单 Summary 为业务凭据 ID、任务/代次、绑定/租约、业务版本/状态、业务记录创建、签发发送占用、历史回执到期、业务撤权时间和清理状态。详情不接受查询参数，只返回所选业务凭据的原签发主体/模型/路由/端点、当前业务 Summary 和定向原生观察。原生查询必须沿原凭据的 service/gateway/admin origin/证书身份，在数据库事务外进行，返回前重验原会话及凭据版本；变更为 409。来源不可用为 UNKNOWN，不暴露原异常；MISSING 不证明从未执行。无写入、领取、续期、复制或再次发模型请求的动作，原生创建时间无来源不补造。此增量不是完整 MF10 或 A09 验收。

员工凭据详情的 `currentSubjects` 从最终组织锁下的当前受信映射解析，state=MATCHED/MISMATCH/UNKNOWN，subjects 仅含当前企业/用户/直属 Team/全部祖先 Tags 及组织/策略版本；未知为 null，来源仅 TRUSTED_BUSINESS_PG，不查询或推断原生当前成员关系。`issuedSubjects` 同样只投影白名单，两者所有组织/策略版本均为十进制字符串。`currentModelAuthorization` 复用当前 ModelGrantPolicy/D01，针对原业务模型 ID 返回 ALLOWED/DENIED/UNKNOWN、当前组织/策略/控制版本及拒绝来源，不返回其他模型目录；UNKNOWN 清空版本与来源。`currentModelMapping` 单列当前活动版本、价格版本和路由，与原签发集比较为 MATCHED/CHANGED/UNAVAILABLE；不可用时值为 null。三者独立于历史原生 Key 观察及业务撤权，`currentAuthorizationState=NOT_CHECKED` 继续表示实际执行准入未核验，不能将 D01 ALLOWED 升格为可执行。诊断主体解析使用已有事务的只读入口，预期映射缺失可返回 UNKNOWN；执行路径的事务与拒绝规则不变。

A09 原业务记录增量固定 `GET /traces/tasks/{taskId}`、`/traces/tasks/{taskId}/generations?page=&pageSize=`、`/traces/tasks/{taskId}/requests?generation=&page=&pageSize=` 和 `/traces/requests/{requestId}`，前缀 `/enterprise/ai`、原生版本头和正常企业管理员 Web 权限不变。`requestId` 为持久化准入 hold ID，另列原 logicalRequestId，不能拿客户端逻辑编号直接定位或猜接原生日志。任务只取原业务主体/状态/版本/创建及当前指针；代次只取原模型/策略/线程/turn/时钟状态；请求只取原任务/代次/业务凭据/绑定/租约、准入状态/版本及确认和发送时间。所有读取在原组织锁下重验当前账号，未知对象 404。原生关联为 UNLINKED，原生请求/调用号为空，业务完成结果为 NOT_INTEGRATED；UPSTREAM_FINISHED 不升级为成功。无正文、owner、nonce、请求摘要、签名/密钥、公钥或完整会话配置，无模型调用或控制动作；水位为空，不宣称完整采集。

原请求日志单独查回固定 `GET /enterprise/ai/traces/requests/{requestId}/native-log`，同一版本头/当前企业管理员 Web 权限，不接受查询覆盖。只使用原持久 hold、原凭据及不可变发送 owner，验证原 service/gateway/admin origin/证书身份、逻辑调用号、指纹、部署、路径及时间窗；原生查询在 PG 外，返回前重验同一会话、当前账号和原 hold/凭据版本，变化为 409。未提交发送为 NOT_QUERIED 且不查询原生日志；匹配为 PRESENT，缺失为 MISSING，来源/身份异常为 UNKNOWN。金额仅原始十进制字符串，币种依据 UNVERIFIED；无值时清空金额/原生 ID，白名单状态仅 success/failure，其他为 UNRECOGNIZED。不返回查询指纹、owner、正文、原始异常或完整原生对象。原生 success 不是业务结果，MISSING 不证明未执行或零费用；不写关联/账本，不重发推理，原 PG 列表仍 UNLINKED。

### 2.5 原生预算主体初始化工作流

以下五个入口要求 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1` 及当前正常企业管理员 Web 会话，部门管理员、员工和 Desktop token 拒绝。它们管理稳定主体的初始化意图与原步骤，不是 EffectiveBudgetView、预算调整或执行资格接口。

| 方法与相对路径 | 输入与结果 |
| --- | --- |
| POST `/native-subjects` | 严格 Create；201 返回原计划 Mapping，只写业务元数据与审计，不发原生请求 |
| GET `/native-subjects` | page/pageSize、可选 subject/subjectId；分页当前保留映射和各写步骤，纯业务 PG 查询 |
| GET `/native-subjects/{id}` | 返回原 Mapping 与 CREATE_BUDGET/CREATE_ENTITY/CREATE_TEAM 的状态、版本及发送/观察时间；不查询或修改原生资源 |
| POST `/native-subjects/{id}:provision` | 严格 Mutation；先提交原命令受理与审计，再按原步骤提交单次发送占用、事务外调用管理 API；202 返回不可变 Receipt |
| POST `/native-subjects/{id}:reconcile` | 严格 Mutation；只核对原 SEND_CLAIMED/UNKNOWN 步骤，NOT_STARTED 即停止，包括后续依赖步骤；202 返回不可变 Receipt |

Create 固定 `contractVersion=LITELLM_NATIVE_V1, executionBackend=LITELLM_DB_API, commandId, reason, subject, subjectId, initialBudgetAction, initialLimit`。subject 仅 ORGANIZATION/DEPARTMENT/USER；subjectId 为业务正整数十进制字符串，企业固定 1。原生 ID/预算 ID/组织 ID/Team/Tag、消费、周期、重置时间和任意额外字段一律不接受，由服务器解析原受信业务主体并生成稳定引用。initialBudgetAction 必须明确 LIMIT 或 REMOVE；金额用最多 20 位整数、18 位小数的普通非负十进制字符串。企业要求 LIMIT 正值；部门允许 LIMIT 正值或 REMOVE+null；User 先 REMOVE+null 建月度周期，后续调额另行实现。数值零返回 REQUIREMENT_GAP，不默认为不限额或禁用。

Mutation 固定 `contractVersion, executionBackend, commandId, reason, expectedVersion`。Receipt 包含原 commandId/subjectRef/action/expectedVersion 和 ACCEPTED；它表示业务动作受理，不表示原生成功、预算执行、运行资格或 Key 可用。相同命令只回原 Receipt，不重新发送或查询；变更原内容返回 COMMAND_CONFLICT。C01 查询原受理，GET 主体读取当前步骤。命令受理后、发送前崩溃不由同号重放自动续做；管理员核对当前状态后，只有新的明确 PROVISION 才可推进原 NOT_STARTED，原 SEND_CLAIMED/UNKNOWN 永远不重新取得发送机会。查询/404/503 不自动创建新命令。

原生管理通道关闭时，已有主体元数据及原动作 Receipt 仍可读取；新的初始化/核对动作返回 NATIVE_MANAGEMENT_UNAVAILABLE。每次发送占用和观察提交重验当前管理员及业务主体，失效账号/部门不能继续建立原生资源；审计失败整体回滚且不发请求。View.currency 固定 CNY，Mapping.initialLimit/initialResetAt 只标记原初始化意图，不能显示成当前额度或预算同步证据。VERIFIED 仅表示这些原初始化步骤已观察匹配，正式预算资格仍要求 EB01–EB06。本轮接口与原生链证据见 [阶段报告](../../management/testing/results/litellm-native-v1-subject-public-workflow-20261016.json)。

### 2.6 当前原生预算只读查询

GET `/enterprise/ai/budgets/effective?subjectType=ENTERPRISE|DEPARTMENT|USER&subjectId=<正整数业务 ID>` 固定 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`。只允许当前正常管理员 Web 会话；部门管理员按独立管理范围读获准业务对象，主部门不授管理权限。仅此精确方法/路径/版本头开放部门只读权限，其余 A04 接口继续企业管理员门禁。历史 `period/startDate/endDate` 返回 422 `UNSUPPORTED_FILTER`；未知、重复字段及原生 ID 输入返回 400。

`NativeBudgetContracts.View` 是请求内只读投影，包含 `contractVersion, cycleMode=CURRENT, snapshotId, scope, timezone, layers, coverage, source, evidenceStatus, asOf, watermark, stale, missingFields, reasonCodes`。snapshotId 是本次查询关联编号，不持久化历史预算执行快照。层序为 Organization、包括实际根节点的全部祖先 Tag、直接部门 Tag、可选 User；Team 只核对直接部门关联，不生成重复金额行。每层独立，不相加、不取最小值生成有效额度。

仅 VERIFIED 稳定映射可调用原生只读 API，实际额度不能回退到 `initialLimit`；缺映射、PLANNED、通道关闭或原生失败返回明确缺口。原生标识/关联 Budget 不匹配、非法额度或周期返回 CONFLICT。有限额度正值；有来源的 null 才是 UNLIMITED，零不变成不限额。查询前后均在短 PG 事务中核对当前账号、独立授权、业务路径/版本及原映射，中间原生 I/O 在事务外；失权 401/404，其他范围变化 409 `BUDGET_SCOPE_CHANGED`，不返回旧路径观察值。

当前原生记录无通用币种列，尚无全费用 CNY 依据。本轮 `maxBudget/nativeSpend/currency=null`；允许读取的精确原始数值只放 `nativeValues{maxBudget, spend, currency:null, currencyEvidence:UNVERIFIED, spendStatus}`，前端必须显示“币种未核验”，不能贴人民币标签或纳入金额汇总。部门 Tag 消费固定缺口，部门管理员 User 整体消费固定 NOT_AUTHORIZED，越权祖先的业务 ID/名称、金额/消费/周期及原生 ID 不返回，也不查询这些祖先的原生 API。不得用日统计、差额、比例或导出补出隐藏消费。

周期直接采用原生 `budget_duration/budget_reset_at`，cycle.start 保持 null；下次上海月边界仅标 BOUNDARY_MATCHED，不升级成正式预算执行资格。过期周期的消费不充当当前值，stale=true。watermark=null；没有调额记录时写入同步 UNVERIFIED，有原意图时投影其独立写入/观察状态，缓存仍 UNKNOWN，原操作 ID 只来自持久关联；预占/准确余额保持 null，blockingSourcesStatus=NOT_INTEGRATED，空列表不表示没有预算阻断。此接口不授 Key 或执行资格，不新增 Java 金额账本。

管理端 `/admin/budgets` 共用逐层只读视图，企业管理员调额工作流见 2.7/2.8。选择器只读获准业务部门/员工，员工搜索每页 20；企业入口仅企业管理员可选。未核验原始值单列且保持字符串，不作人民币或聚合展示。当前查询的 DTO、cycleMode、业务主体必须与请求一致；不一致按 409 清除旧数据。观察器前台 60 秒，隐藏暂停；503/超时保留原值与原读取时间并标可能过期，401/403/404 停止该对象观察并清除，409 清除再查。对象/身份/角色/会话切换隔离迟到响应。首次只读页面阶段无调额写入；当前调额另见 2.8，原生正向金额显示仅有明确 UI 夹具证据，见 [页面报告](../../management/testing/results/litellm-native-v1-budget-ui-20261016.json)。

### 2.7 当前原生预算调整合同

固定版本头 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`，正常企业管理员 Web 会话；部门管理员、员工、Desktop 和待改密会话不得写。路径主体只接受 `ENTERPRISE|DEPARTMENT|USER` 与正整数业务 ID，由服务端解析 VERIFIED 稳定原生映射。

| 入口 | 合同 |
| --- | --- |
| GET `/enterprise/ai/budgets/{subjectType}/{subjectId}/control` | 本地控制版本、映射版本、原 operationId、独立 writeState/cacheState/observedAt/reasonCodes；不返回原生 ID/消费/余额 |
| POST `/enterprise/ai/budgets/{subjectType}/{subjectId}:preview` | body 严格 `contractVersion,executionBackend,expectedVersion,action,maxBudget`；返回原 ImpactPreview 与范围版本/缺口；无原生 I/O |
| POST `/enterprise/ai/budgets/{subjectType}/{subjectId}:adjust` | 上述字段加 `commandId,reason,previewId`；同事务受理后 202 原 Accepted，后续沿 O02/O06/O07 查询/核对/允许取消 |

body 固定 `contractVersion=LITELLM_NATIVE_V1, executionBackend=LITELLM_DB_API`；版本和 ID 均字符串。LIMIT 的 maxBudget 为最多 20 位整数及 18 位小数的正数十进制字符串；无指数/符号/数字强转。企业不可 REMOVE；部门/员工 REMOVE 必须显式 null。零返回 422 REQUIREMENT_GAP。未知字段及原生身份/消费/周期输入拒绝，通用旧 preview 入口不接受 BUDGET_ADJUST。

预览绑定 actor、动作/金额、原控制版本、稳定映射和完整实际祖先/组织版本；受理重新核验并永久保留原意图/回执。每主体最多一个未决预算操作，不能用新编号绕过 UNKNOWN。只有原 EXECUTE 可获取一次 SEND_CLAIMED；过期租约及 RECONCILE 不能获取首次发送，也不能释放/改绑占用。实体更新只发 ID+max_budget，不清 spend、不重发周期或重建对象。只有 NOT_STARTED 才可取消；SEND_CLAIMED 后只核对原结果。

writeState 区分 NOT_STARTED、UNKNOWN、ACKNOWLEDGED、OBSERVED_WITHOUT_ACK、VERIFIED；VERIFIED 仅表示直接 ACK 与本地原对象/额度/周期/消费保留观察同时具备，丢 ACK 不能由匹配读补造。cacheState 当前始终 UNKNOWN，CACHE_ACK_UNAVAILABLE 和 NATIVE_CNY_SOURCE_UNVERIFIED 保留；operation 不标 SUCCEEDED。此阶段不是正式企业预算或人民币执行资格，也不提供历史预算快照；当前页面工作流见 2.8。

### 2.8 当前预算调额页面与原命令查回

`/admin/budgets` 已接企业管理员专用 control → 预览 → 明确确认 → 调额受理 → 原操作进度。部门管理员维持范围过滤的只读视图；无 VERIFIED 映射显示未就绪，不出现提交入口。金额保持十进制字符串，拒绝零、指数、符号及格式超限；企业不能移除上限，部门/员工明确 REMOVE/null。仅提交业务对象与版本化原意图，不传原生 ID、消费、重置时间或币种，不建立金额账本。

预览失效、输入变化或版本变化必须重新预览确认；双击同步锁只允许一次提交。提交超时、5xx、错误回执及查询 404 只保留原命令编号查回，不保存重发回调。受理回执校验原命令、BUDGET_ADJUST、完整业务对象及 operationId；顶部查询操作可返回对应预算对象/原进度。RECONCILE/CANCEL 仅依据重新读取的原操作当前允许动作，预算恢复页面没有 RETRY。来源瞬时故障保留原编号与待查弹窗，暂停新调额；失权或对象/身份/会话切换清除旧视图并隔离迟到结果。

写入回执、本地原结果观察与全部执行缓存采用分别展示，VERIFIED 不显示全部生效；币种、在途和精确余额缺口保持。当前币种未核验的原生数值不贴人民币标签。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。前端合同及验证边界详见 [调额页面阶段报告](../../management/testing/results/litellm-native-v1-budget-adjustment-ui-20261016.json)。浏览器正向调额使用明确页面响应夹具；真实隔离后端验证权限、未就绪与查询回归，不能替代有效授权的企业额度修改验收。上一阶段 195 项后端证据单独保留，不计为本轮重跑。

用户已接受网关首请求确认顺序；接下来实现受信 Main/真实 turn/网关有界等待的签名绑定，并补齐实际运行端来源、完整 CNY 成本/服务集合采用、诊断/激活/退役及全链验收。企业授权检查、固定参考和 app-server 保留；付费调用仍 0、费用 CNY0.00、原累计上限 CNY1.00 不变，不暂存、提交或部署，整体 Goal 继续开放。

### 2.9 企业概览与原生日统计参考

旧 V1 实现：`GET /enterprise/ai/overview` 和 `/enterprise/ai/usage/summary` 已接同一只读服务，要求唯一 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1` 及当前正常企业管理员 Web 会话。只接受唯一 `startDate/endDate`，必须是标准日期、包含两端且最多 31 天；不接受业务人员/部门、原生组织、Key、timezone 或其他筛选覆盖。部门管理员、员工和 Desktop 拒绝；不放宽 A04 其他入口。

`NativeUsageContracts.View` 的旧 V1 返回 snapshotId 和 exportSnapshot。S04 显式升级概览/汇总为 LITELLM_NATIVE_USAGE_V2，沿用 scope、日期、来源/asOf/缺口和精确计数字段，不再返回/签发 exportSnapshot。logicalUsageState=NOT_INTEGRATED、nativeCnyCost=null、shanghaiTrendState=UNAVAILABLE、watermark=null、完整性 UNCONFIRMED 与历史部门范围 NOT_SUPPORTED 保留；读取时间不冒充采集水位。

服务端在组织锁内解析当前账号、组织版本及 VERIFIED 原生企业映射；只有部署固定的独立诊断组织已配置且不与企业冲突才查询。原生 I/O 在 PG 事务外，使用已有私有 HTTPS 管理通道，固定 `/organization/daily/activity/aggregated` 及 organization_ids/exclude_organization_ids/start_date/end_date/api_key_limit=1。回传前重新核验同一 Web 会话、原管理 origin、当前账号及完整组织映射/版本；失权 401/403，范围变化 409 USAGE_SCOPE_CHANGED。缺映射/隔离或原生故障返回 UNKNOWN/null，不回退旧数据或默认零。

白名单只含原生总计/日记录的非负整数计数和原始十进制金额，全部以字符串保持精度；校验唯一范围内日期、每日唯一企业实体、无额外分页及整数日和等于总计。总计由原生独立 GROUPING SETS 覆盖全部 Key，api_key_limit 只截断 Key 明细，不相加祖先 Tag 或预算 spend。模型/Provider/Key 明细、正文和凭据不返回。原始日期按 `nativeDate` 展示，固定版本组织查询即使传 -480 也不会按上海零点重分桶；dayBoundary/currencyEvidence/usagePresence 均 UNVERIFIED。空记录或零 token/金额不证明真实零值，ALL_NATIVE_RECORDED_KINDS 不能改名为纯模型/逻辑请求或供应商尝试。

企业管理员首页已接日期筛选和前台 60 秒刷新，非企业模式保留原项目首页，部门首页不展示企业总计。错误、UNKNOWN、错绑、失权清除旧统计。5 项单元、8 项 PG、1 项真实 LiteLLM API（隔离模拟许可/合成日记录）、2 项 Chromium 及 6 项离线来源断言通过，见[概览报告](../../management/testing/results/litellm-native-usage-overview-20261022.json)。本轮不发模型请求、不建费用账本/新采集链；正式 CNY/许可/预算、上海趋势和历史人员/部门范围仍待完成，后续 CSV 增量见 2.10。

<a id="210-企业概览原查询-csv"></a>

### 2.10 企业概览即时 CSV（目标合同）

2026-10-30 已确认 S04 使用 LiteLLM 原生导出，不额外添加字段；本节替代此前 Java 固定列渲染目标。新 `POST /enterprise/ai/usage/exports` 使用唯一 `X-Daswork-AI-Contract: LITELLM_NATIVE_USAGE_V2`，body 仅 `{contractVersion,startDate,endDate}`，不接收 query 参数、完整 View/金额、snapshot 或原生组织/Key；Java 按当前企业的可信 Organization 映射调用 `/organization/daily/activity/export`，返回原生 `text/csv` 文件响应；其他原生范围和分组仅按既定授权及开放范围接入，不开放 `daily_with_keys`。对应概览/汇总使用同一显式新版本，移除 exportSnapshot；切换后旧 V1 创建/签名关闭，明确拒绝旧写合同，不静默改义。

仅正常 Web 企业管理员可导出。沿用日期最多 31 天和来源窗口、服务器解析的当前范围/诊断隔离；原生 I/O 在 PG 事务外。取得完整有界原生响应后、向浏览器输出字节前，重新核验同一会话/账号、组织版本、完整映射和隔离；失权 401/403、范围变化 409，不返回缓存文件或跨账号迟到结果。

每次导出是新的原生只读查询，可能与屏幕旧查询不同；文件沿用原生字段和值，不额外添加 sourceAsOf、币种、时区、耗时、业务名称、来源/缺失说明或合计行。下载失败可由用户重新导出取得新结果；不生成 operation/持久 exportId，不提供原结果恢复或跨重启原件承诺，不发模型请求。前端切账号/查询、卸载后忽略迟到响应并释放临时 Blob。

原生负责统计和 CSV 编码，Java 不继续使用自定义 CSV 渲染、不重算/换算生产费用或改写原生值；不要求原生文件包含 L21 所有页面指标。币种和日界限制沿用现有页面说明，不向文件补列或将未核验数值改标 CNY。核验实际部署导出字段、转义及公式防护，不泄漏 Key；超过 10000 行或 4 MiB 明确拒绝、不截断。保留安全 filename、no-store/nosniff，token 不入 URL；不新增持久文件、快照验签、文件不可改写约束、双端 SHA 或定时清理。

已有 V019 文件仅按原所有者/原会话/范围和原有效期提供旧 GET/download，不延寿、不提前删；关闭旧创建后沿用清理直到存量清空，再退出旧路由、清理器、自定义 CSV 渲染及无剩余用途的专用存储依赖。以新迁移处理旧表/约束，保留旧迁移 checksum 和报告。

**旧实现验证记录（2026-10-22，仅证明原签名/持久文件合同）：** 当前 8 项单元、14 项真实 PG 及 3 项 Chromium 通过；本轮另有 14 项迁移基线通过，前端类型/lint/构建通过。浏览器真实 POST 提交后注入 503，验证只查原文件、重建 JVM 后沿原会话下载、其他 origin 404 及篡改 409；非空原生数值仍是明确夹具。本轮不调用 LiteLLM 或供应商，完整范围和失败/修复迭代见 [CSV 报告](../../management/testing/results/litellm-native-usage-csv-20261022.json)。这不关闭完整 MF10/MF11/MF13 或 L22。

### 2.11 企业概览原生成功调用耗时参考

原查询的 `nativeReference.timing` 和每个 `days[].timing` 使用同一结构：`state`、`sampleScope`、`totalResponseTimeMs`、`timedRequests`、`meanResponseTimeMs`、`reasonCode`。适用范围固定为 `SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS`，只覆盖原生成功、非内部且具有有效非负整数毫秒的样本；不承诺全部成功调用有样本。原生 metadata 使用 `total_response_time_ms/total_timed_requests`，每日 metrics 使用 `total_response_time_ms/timed_requests`。总计和日记录在同一次受权查询内读取，不增加逐 Key 查询或模型请求。

原始整数均为最多 38 位十进制字符串。样本数大于零时 `OBSERVED`，平均值为总毫秒除以样本数、3 位小数 HALF_UP 后去尾零的字符串；跨日平均使用总和加权，不平均每日平均值。合法 0 毫秒且有样本可显示平均 0。总毫秒与样本数均零时 `NO_SAMPLES`，平均 null、原因 `NO_TIMED_SAMPLES`。缺失/非法字段、样本超过原生成功次数、非零总毫秒却无样本、总计与日记录不一致均使耗时 `UNKNOWN`；总计/每日计时统一清空，保留原已核验计数。来源整体不可用仍沿原 UNKNOWN 行为清空全部参考。前端用 BigInt 验证精确平均值及总日一致性，不经过浮点数转换。

页面显示适用范围、总毫秒、样本数及平均值；旧耗时在缺失或失权时清除。2026-10-22 旧自定义 CSV 曾增加 `timing_state/timing_sample_scope/total_response_time_ms/timed_samples/mean_response_time_ms/timing_mean_rounding/timing_reason`，未知数字留空，舍入约定为 `HALF_UP_3_DECIMAL_PLACES`。旧签名覆盖这些字段，原已生成 CSV 保持不可变；2026-10-30 S04 已改为原生导出，不再要求这些耗时补列，页面查询及耗时展示仍保留。此日汇总不提供 TTFT、逐请求百分位或业务端到端耗时，原生日界/币种/调用类型范围的缺口保留。实际原生 API 联验使用合成日记录，应用结果见[耗时接入报告](../../management/testing/results/litellm-native-usage-timing-20261022.json)。

### 2.12 原请求原生日志耗时参考

沿用 2.4 的原请求 `native-log` 受权查询，不新增查询覆盖或采集链。`nativeObservation.duration` 和 `timeToFirstToken` 均为 `{state,milliseconds,source,reasonCode}`；毫秒是十进制字符串或 null。PRESENT 且原生 `request_duration_ms` 是 0–2147483647 的整数数字时，duration 为 `OBSERVED`，source=`LITELLM_SPEND_LOGS_V2_REQUEST_DURATION_MS`，reasonCode=null。原生 SQL 可能按起止时间补算该字段，Java 不重复计算；不能标作纯模型、业务完成或完整 Provider 尝试耗时。

字段缺失、负值、非数字、小数或越界时 duration 为 `UNKNOWN`，milliseconds/source=null，reasonCode=`NATIVE_DURATION_UNAVAILABLE_OR_INVALID`，原费用和身份等独立核验结果保留。合法零毫秒仍展示。PRESENT 的 timeToFirstToken 固定 `UNKNOWN`，数值/来源=null，原因 `STREAMING_MODE_NOT_VERIFIED`；列表没有可信流式标记，completionStartTime 又可能以 endTime 填充，不从二者差值猜测首 token。非 PRESENT 时两项均 UNKNOWN，数值/来源=null，原因 `NATIVE_LOG_NOT_PRESENT`。

前端校验状态、范围、来源和缺失原因组合，旧字段响应或伪造零 TTFT/超范围耗时/缺失日志仍带旧耗时均隐藏响应。刷新失败、错绑和失权清除旧值。原权限、发送占用、原网关归属和版本复核不变；实时查回不写持久关联、金额账本或推理。来源及实际 API 合成日志边界见[来源说明](../../management/testing/native-source-contract/native-request-timing-source.md)和[接入报告](../../management/testing/results/litellm-native-request-timing-20261022.json)。

### 2.13 同代次首次换 Key 内部准备

2.13–2.24 保留现有分阶段组件合同及开发证据。2026-10-25 目标按第 4.5 节迁移：请求登记/Main 确认不再承担完整准入、任务计次或激活/采用；这些动作统一到最终原子准入。Key ISSUE/CLAIM 与签名清理不删除。旧测试通过不表示 PF03/PF04 已完成。

`NativeCredentialReplacementIntentService.prepare` 是内部业务组件，本身没有 HTTP/IPC 入口；后续公开控制拥有者按 2.14 校验当前请求者、Main 签名、原操作及审计。它只接受新凭据/交付 ID、被替换的原业务凭据 ID 和期望租约序列；服务器从原准备及实际激活来源解析任务、代次、绑定、模型/价格/预算路径、会话/实例和网关身份。原执行必须 RUNNING，原 Key 已领取且 ACTIVE、无清理请求，租约、授权、期限和当前模型仍有效，认证异常/停止/撤权拒绝。复用准入的当前来源核对但不分配虚构 logicalRequestId、不登记 hold 或消耗新发送次数。

V020 的 `enterprise_ai_native_credential_replacement` 固定一个原 Key 的唯一候选，候选仍为未发送 ISSUING；新意图、原生网关归属、事件及替换关系在同一短事务提交。候选须同事务创建，拥有相同 task/generation/binding/lease、完整原生主体/模型/价格及原网关身份，记录原租约序列。并发不同 ID 只有一份准备成功；同号同参数只返回原元数据，包括原 Key 后来撤销时，不重新准备或延长期限。修改参数、借用已单独提交的候选、改写/删除关系均拒绝；提交前撤权使本次全部写入回滚。

准备不等于签发或采用，不修改旧 Key/租约期限、业务任务版本、限额、原准备或原请求；已经发送的旧请求仍可按原身份完成收尾。独立续租后须提交实际新序列，不把新序列补到已签名旧请求。候选调用通用签发明确返回 `NATIVE_CREDENTIAL_REPLACEMENT_NOT_CONNECTED`，PG 仅允许 2.15 独立签名分支取得 send_started_at；仍可撤销未发出的候选，不能因此撤旧 Key。当前只支持原准备 Key 的首次替换准备，未提供多次采用链；后续 2.14 已接 Java 签名续租控制、2.15 已接独立签名的候选签发/一次领取；Main 自动调用及私有通道切换、真实请求采用证明和采用后撤旧仍待开发。原通道继续到期停止，G01/G02 不关闭，范围和失败记录见[本轮报告](../../management/testing/results/litellm-native-key-replacement-intent-20261022.json)。

### 2.14 Main 签名续租与首次候选准备

Java 提供 `DESKTOP_CREDENTIAL_REPLACEMENT_V1` 独立合同，Main 接线仍待开发。意图固定 `schemaVersion=1`、operationId、taskId、generation、preparationOperationId、executionInstanceId、expectedVersion 和 expectedLeaseSequence；租约序列为正且不能溢出。客户端不选择 Key、binding 或 lease ID，Java 从本人原准备记录解析，候选/交付编号由原 operation 派生。

- `POST /desktop/ai/tasks/{taskId}/generations/{generation}/credential-replacement/challenges`：验证当前 Desktop 会话、实例及永久任务归属，返回最长 60 秒且不超过原 session/proof 的挑战；同原意图只读原挑战，不刷新期限。一会话最多 8 个有效未消费挑战。
- `POST /desktop/ai/tasks/{taskId}/generations/{generation}/credential-replacement`：提交 `{intent, challengeId, signature}`。Ed25519 签名覆盖 profile、POST、精确路径、正文摘要、nonce、服务器起止时间、企业、会话、实例、公钥指纹、挑战及操作编号。路径、正文、会话或实例不匹配不能消费挑战；签名不能用于其他操作。
- `GET /desktop/ai/credential-replacements/{operationId}`：永久拥有者的有效 Desktop 会话只查原快照，其他人不可见；不要求旧 proof 仍存活，不取密、不续租、不调用 LiteLLM。丢回执只查原号，签名重放不重做写入。

当前原执行须已激活且 RUNNING，原 Key ACTIVE/已领取、无清理，当前会话/实例、模型与组织授权、策略/目录、任务版本、租约序列及累计期限均须有效。续租一次 CAS、V020 唯一首次候选、V021 原回执、挑战消费和脱敏审计在同一短事务提交，提交前重核；审计失败或晚期撤权全部回滚。有效签名但来源/版本失效保存 REJECTED 原结果。已失效认证、无效签名或事务异常不伪造成功回执。

ACCEPTED 保存原续租前后序列、当时到期及候选 `preparedState=ISSUING`；`executionAuthorized=false`、`adoptionState=UNCONFIRMED`、`oldKeyRevocationState=NOT_REQUESTED`。它不是候选当前实时状态或执行许可。V021 验证回执引用本事务实际新建候选、关系及续租事件；挑战和回执不可改写，消费须在提交时有原回执。原 V001–V020 字节不变。

旧 Key 自身到期、task/generation、累计限额、原准备和原请求不变。旧 SENT 可按原身份收尾，旧未发出的签名仍绑定原租约序列，不能改写成新序列。本续租合同本身不授予候选签发/领取权，独立动作见 2.15。当前只有首次候选，Main 自动续租/通道更新、采用链和撤旧仍待开发。桌面到原期限停止，G01/G02 保持开放。10 项单元及 67 项不同集成检查最终通过；正向为实际 PG 业务组件，HTTP 覆盖拒绝/归属/回滚，登录/原生状态等夹具及三轮失败见[报告](../../management/testing/results/litellm-native-key-replacement-control-20261023.json)。

### 2.15 独立签名的候选签发与一次领取

在 2.14 的 ACCEPTED 原续租/准备回执上，Java 增加 `DESKTOP_REPLACEMENT_KEY_ISSUE_V1` 和 `DESKTOP_REPLACEMENT_KEY_CLAIM_V1` 两份独立签名；不能复用续租签名。意图固定 schemaVersion、operationId、taskId、generation、replacementOperationId、executionInstanceId、expectedVersion、expectedLeaseSequence 和 ISSUE/CLAIM。Java 只从原替换回执解析候选和 delivery，不接受客户端指定 Key/binding/lease。

- `POST /desktop/ai/tasks/{taskId}/generations/{generation}/replacement-key/challenges`：创建或读取原动作挑战，最长 60 秒且不超过原 session/proof；一会话最多 8 个有效未消费挑战，不刷新原期限。
- `POST /desktop/ai/tasks/{taskId}/generations/{generation}/replacement-key:issue`：签名授权、消费、原回执和脱敏审计先原子提交，再在 PG 事务外通过既有原生适配器执行唯一一次创建机会。发送后丢回执保留 ISSUE_UNKNOWN，不能重发或从查询恢复明文。
- `POST /desktop/ai/tasks/{taskId}/generations/{generation}/replacement-key:claim`：独立签名授权后，只能沿原交付的 CLAIMING → Redis GETDEL → CLAIMED 领取一次。交付材料沿用实际加密 Redis 短期存储，回调结束清零；输出失败使候选撤销、原交付失效，不能重领。查询不返回秘密。
- `GET /desktop/ai/replacement-key-operations/{operationId}`：永久拥有者的当前 Desktop 会话只读原 ACCEPTED/REJECTED 授权回执及候选当前非秘密状态，不续租、不取密、不调用原生 API。ACCEPTED 表示动作获准，发送和交付结果仍以候选/交付状态核对；丢回执仅查原号。

授权、原生发送占用、交付发布和领取提交均重核当前原执行、会话/实例、任务版本、原续租序列、旧有效 Key、原网关、模型/组织授权、策略/目录及任务累计期限；提交前再次核对。审计失败或事务内晚期撤权全部回滚。若原生创建后授权失效，不发布材料，保留 ISSUE_UNKNOWN/PENDING，通过原撤销/核对流程清理，不能把“不交付”当作原生资源已删除。原 Key、原准备、task/generation、租约及旧请求事实不改写。

V022 增加不可变动作挑战/原回执、消费必须有回执、每候选每动作唯一接受和跨合同操作编号保护，替换候选签发/交付守卫，仅允许具备各自签名回执且当前来源有效的分支。通用签发/领取仍拒绝候选，原凭据路径保留；V001–V021 字节不变。只有首次候选，不提供多次采用链。`executionAuthorized=false`、`adoptionState=UNCONFIRMED`；签发/领取不授予业务发送权限。后续 2.16 增加实际原生认证及受限暂扣，Main 自动续租、私有取密通道及缓存切换、签名采用和采用后撤旧尚未接通，桌面仍到原期限停止。测试范围和边界见[签发与领取报告](../../management/testing/results/litellm-native-key-replacement-delivery-20261023.json)，G01/G02 和完整 L09 保持开放。

### 2.16 实际原生认证与候选受限暂扣

原私有 mTLS 网关的 post-auth 观察入口仍只接受实际认证后取得的 native Key 指纹，服务器反查凭据，不由请求头/正文选择凭据 ID。V023 新增 `enterprise_ai_native_authenticated_request`，同事务关联原 hold、service/gateway、凭据、logicalRequestId、实际 thread/turn、指纹和摘要，PG 写入 observed_at；不保存正文或明文 Key。记录只允许首次写入，重放不刷新时间、nonce 或期限；不能修改、删除，不能为已发送但没有原认证记录的旧 hold 补造认证事实。此记录用于换 Key 的实际认证来源，不是 Main 采用或发送回执，也不引入 A11 完整事件采集链。

已通过 2.14/2.15 独立签名准备、签发且领取的首次候选，可经该可信认证入口进入 HELD。Java 重核原准备、激活执行、旧/新有效 Key、实际交付、当前会话/实例、任务版本、租约序列、D01/组织授权、模型/策略/目录和任务累计期限，提交前再次核对；候选归属使用新指纹和凭据，其余保持原执行。暂扣期限仍不超过十秒和实际最短业务期限。候选 HELD 的提交必须存在同事务认证关联；通用 observe/currentCommit 仍拒绝候选，无法用候选伪造原 Key 的请求身份或重用原 logicalRequestId。

Main 的本人只读 discover 可按候选的不可变替换关系和精确 task/generation/binding/lease/session/instance/thread/turn 找到该 HELD；发现不授予发送。本阶段候选 CONFIRMED/SEND_CLAIMED 在应用和数据库均关闭，旧 Key 保持原独立状态；后续签名采用与原子撤权见 2.17。原准备、任务累计限额及已发送旧请求不改写；原 Key 的认证、Main 确认、唯一发送及收尾继续按原规则执行。

V001–V022 字节不变，V022→V023 升级、重复执行及故障整体回滚通过。10 项单元和 51 项不同集成通过，包含候选领取前拒绝、来源撤回、重放/并发、晚期撤权整体回滚、不可变记录、原发现隔离及实际 mTLS 原发送链。正向候选使用实际 PG/加密 Redis，原生 Key API 和登录为明确夹具，没有真实 LiteLLM/供应商调用，不是桌面换 Key 整链。详情见[认证来源报告](../../management/testing/results/litellm-native-key-authentication-observation-20261023.json)。该阶段未实现采用，后续 Java 增量见 2.17；Main 自动调用、通道/缓存切换和多次采用链仍待开发，L09/G01/G02 保持开放。

### 2.17 Main 签名采用与旧 Key 业务撤权

Java 复用既有原 hold 的 Main Ed25519 确认合同。只有经 2.14/2.15 独立签名续租、签发/一次领取，并由 2.16 可信 post-auth 留存实际候选认证的请求，才可确认采用。签名覆盖原 hold、owner hash、实际候选指纹、网关、thread/turn、nonce 和期限；交付、ACTIVE、discover 或 GET 均不能代替签名。确认前及提交前重新核对当前会话/实例、任务版本、租约序列、D01/模型/组织授权、策略/目录和累计期限；旧 Key 在首次采用前也必须有效。

V024 的不可变采用记录绑定新旧凭据、实际认证 hold、task/generation/binding/lease/sequence、指纹和确认摘要。Java 在同一短 PG 事务激活实际 turn、记录采用、复用既有业务撤权服务将旧凭据置 REVOKED、交付置 INVALIDATED，并记录审计；采用后的旧 Key 不能进入新 HELD/CONFIRMED/SEND_CLAIMED。候选确认须在提交时具有采用记录，SEND_CLAIMED 必须在采用提交后取得原一次发送许可；直接 SQL 独立确认也不能绕过。并发确认只有一次成功，晚期撤权或审计失败会连同确认、采用、撤旧和事件全部回滚。

已发送的旧请求按原 hold 保留 UNKNOWN/完成收尾，不重新发送。采用后新 Key 的后续认证/确认/发送依赖自身当前来源，不依赖旧 Key 的有效期或清理状态；实际后续 GOAL turn 仍使用原 turn 激活规则，不改写首次 generation 激活事实。轮换不重写原 preparation、业务任务版本、任务累计限额或旧请求。丢确认回复只读取原 hold 的确认状态/摘要，不重做采用或恢复一次发送许可。2.15 的 `adoptionState=UNCONFIRMED` 是原 ISSUE/CLAIM 动作快照，不是当前采用状态。

业务撤权提交时旧 Key 的原生清理为 PENDING，不能宣称已删除。本轮复用既有显式 reconciler，在原生删除 API 夹具确认后记 CONFIRMED，并验证新 Key 仍可继续；该阶段没有新增自动清理 worker 或结束时采用 Key 的清理；后续 Java 签名清理见 2.18，Main 自动调用仍未接通。V001–V023 字节不变，V023→V024 安装/重复执行/故障回滚与完整历史保持通过。10 单元、65 集成通过，含 19 项基线和 46 项采用/来源/发现/原 mTLS 回归，证据见[采用报告](../../management/testing/results/litellm-native-key-adoption-20261023.json)。签名按 Main 合同在 Java 测试中生成，原生 API/登录是明确夹具；未运行 Electron 自动轮换或真实 LiteLLM/供应商。Main 自动调用、通道/缓存切换、多次采用链及完整清理仍待开发，L09/G01/G02 开放。

### 2.18 轮换 Key 的签名清理

沿用 DESKTOP_CREDENTIAL_CLEANUP_V1、独立挑战/签名、原 operationId 和 `credentialOperationId`。V025 的共用历史来源解析函数支持本人任务已接受的原凭据动作，以及候选独立 ISSUE/CLAIM 回执；不接受候选准备操作、拒绝回执或任意 Key ID。候选回执、已消费挑战、task/generation、凭据和交付必须对应。Java 与 PG 回执守卫调用同一规则，签名不能改成清理原 Key、其他任务或其他动作。原 API/schema 没有扩大，仍不返回材料或授予执行。

清理只要求当前合法本人 Desktop 会话和注册实例证明，不依赖原模型/组织授权、策略、任务运行或网关 LIVE 状态；新合法会话可明确签名清理旧会话的原候选。原清理消费、精确目标撤权/交付失效、回执和审计同事务提交；审计失败或事务内会话撤回全部回滚。候选可以尚未采用或已经采用；采用事实、原准备、任务限额和旧已发送请求不改写，已发送候选仍可按原 hold 收尾。

提交后复用既有原生清理 coordinator，外部 API/Redis 不进入 PG 事务。运行配置不可用或删除未确认时保留 REVOKED/PENDING，不宣称删除完成。GET 只返回原清理操作与当前非秘密清理状态，不发起删除、重领或重发；另一个明确签名清理命令可继续核对原目标，只有收到原生删除确认才置 CONFIRMED。同一签名并发只消费一次。

12 单元、55 项不同集成最终通过，覆盖 V025 安装/升级/重复执行/末尾故障整体回滚与原函数/历史保持、原 Key 兼容、候选 ISSUE/CLAIM、PENDING/查询、失权后清理、新合法会话、并发、目标不可替换及回滚，同时回归首次采用和原 HTTP/mTLS。首轮保留 1 项测试夹具重设桩导致的空指针错误；只修测试后，原失败项定向复测通过，697 份生产 class 的 SHA-256 两轮一致。上述通过数按不同用例汇总，不表示一次整套通过。 V001–V024 字节不变，原始证据见[清理报告](../../management/testing/results/litellm-native-key-cleanup-20261023.json)。原生 API/登录为明确夹具，未运行 Electron/真实 LiteLLM/供应商；Main 自动/任务结束时调用、自动清理 worker、多次采用链与通道/缓存切换仍未完成，L09/G01/G02 开放。

### 2.19 Main 轮换签名客户端

Main 的 `ExecutionIdentity` 已接 Java 续租/首次候选、独立 ISSUE/CLAIM 和原操作 GET。严格合同属于 Java 业务接口，不扩展 app-server 协议。规范摘要使用与 Java 相同的固定字段顺序，签名分别绑定 profile、POST 路径、摘要、nonce、期限、企业/会话/实例和原操作；挑战还须与任务/代次、指纹和独立动作一致。续租序列必须可安全递增，不接受非规范数值。持久化回调先接收冻结意图，保存失败、退出或取消时不继续取挑战或签名。

候选动作必须引用已接受的原续租及其版本/续租后序列，当前会话/实例和期限有效；即时回执核对原任务/动作、候选与交付。续租或 ISSUE 响应丢失只 GET 原号。CLAIM 单次 POST 走既有受限字节交付消费者，先查原接受回执再交给 Main 私有回调；无缓存响应头、候选错配、撤销/待清理、回调失败或到期时均不报告成功交付，最终清零。回调失败或响应丢失只恢复原元数据，不再次领取。新的合法拥有者会话可查询历史原意图，不恢复材料或执行权。ACCEPTED/CONSUMED 均不表示原生模型已采用。

该客户端增量时没有 TaskService 自动调度、持久轮换日志、私有通道更新、bearer 缓存切换或真实网关/桌面整链；后续 2.20 已补独立日志。到期停止保持不变，L09/G01/G02 继续开放。测试与原始失败记录见[Main 客户端报告](../../management/testing/results/litellm-native-main-replacement-client-20261023.json)。

### 2.20 Main 轮换持久日志

ThreadOwnerStore 为独立续租与候选 ISSUE/CLAIM 增加 Main 私有持久记录，沿用现有加密文件、串行读改写及原子替换。原操作意图和会话先落盘，回执按规范摘要、企业、任务/代次、原准备、版本/序列、实例及候选/交付关联；确认后的原回执不可覆盖。当前 Java 仅支持首次候选，未知或接受的续租/同类动作不能用新号替代，明确拒绝记录可保留后再提交另一独立操作。轮换编号不得占用同任务尚未执行的聊天/停止步骤或其他任务的保留编号。

新意图要求原实际 turn 为 ACTIVE、未过原截止时刻且已有匹配摘要的签名确认结果；停止、未知或终态拒绝新动作。已保存的同号重开返回历史元数据；任务结束后仍可保存迟到的原回执，不恢复动作权。CLAIM 的交付元数据与接受回执须先在同一次保存中进入 CONSUMING，再推进到 CONSUMED；失败保留 CLEANUP_REQUIRED，不能重置或补领。材料不进入日志。普通任务控制写入可携带陈旧快照，但会保留最新轮换日志，既不能注入新动作，也不能将领取状态回退。候选清理日志接受精确 ISSUE/CLAIM 目标。

原准备回执、原 turn 意图、任务版本和累计限额不因日志写入改变；原 ISSUE/CLAIM 的 UNCONFIRMED 采用快照不被改成已采用。此增量只接持久层与操作编号保留，尚无 TaskService 自动调用、私有通道/缓存切换或实际原生采用；现有到期停止与 L09/G01/G02 保留。验证、原始失败和边界见[持久日志报告](../../management/testing/results/litellm-native-main-rotation-journal-20261023.json)。

新增 28 项日志用例通过；完整 Desktop 为 3753 通过、3 失败、3 跳过，未记整套通过。三份未改动失败文件原样串行复测为 135 通过、1 失败：图表/历史回放两文件 128 项通过，诊断文件 7 通过/1 失败，原 no-stream-deltas 通过，但正向套件返回 UNKNOWN，根因未确定。最终类型检查、完整 lint（0 错误/582 警告）、44/10/35 项 Node 合约和运行时/协议检查通过。 三轮来源与原始类型失败、完整/串行失败均留存；没有放宽期限、断言或超时，没有运行供应商调用，累计 CNY1.00 上限不重置。

### 2.21 Main 候选私有通道交付

Main 私有凭据通道增加候选替换入口，要求调用者先持久化 CONSUMING，再传入接受续租及精确候选 CLAIM 的日志快照。通道校验该快照和仍有效的原持有者，不自行读取持久日志；TaskService 读取/调用尚未接线。核对规范摘要、会话/实例、企业、task/generation、原 Key、候选/交付、版本和租约序列；不改变 thread、binding 或 lease 身份。材料字节和指纹沿用原校验，重复领取、错归属、已消费或待清理状态不能覆盖现有材料。

替换在同一同步步骤安装完整 scope/元数据/独立 RAM 副本，再清零旧副本并重设计时；期限取新租约、候选材料与原创建授权上限的最小值。原执行持有者仍可终止整个通道，退出/撤权继续清零和关闭。回执仍是 UNCONFIRMED，不改为已采用。已有 app-server bearer 缓存、在途旧 helper 回复及真实请求竞态不由 RAM 替换证明。

此阶段仅增加 Main recipient 可选能力并验证实际 helper/本机 socket，不连接 TaskService 自动调用，也不延长原 turn/任务计时。自动续租/领取、有效期限/hold 接线、缓存实际切换、多次链/结束清理继续开放。新增 29 项、四文件 374 项定向回归通过；完整基线、首轮 lint 夹具错误及证据范围见[通道报告](../../management/testing/results/litellm-native-main-candidate-channel-20261023.json)。另修诊断夹具的独立轮询和双取时窗口，生产期限与校验不变，见[回归报告](../../management/testing/results/litellm-native-diagnostic-confirmation-wait-20261023.json)。

完整回归还发现原生终态与本地期限计时器的竞争：终态已收到，但计时器要等结果/日志收尾才清除，可能把已完成信号再中止。现于实际终态或原生结果返回时立即清除，并保留 finally 幂等清理及运行中双时钟期限。可控回归沿用 250/300 毫秒，旧实现稳定失败；修复后 7 项期限检查通过。第一轮完整 3785 通过、1 失败、3 跳过留存；修复后的完整结果见通道报告。

最终完整 Desktop 基线通过：3786 项通过、3 项跳过，316 份测试文件通过、3 份跳过；后续 44/10/35 项 Node 合约全部通过。最终类型检查、完整 lint（0 错误/582 警告）及原生运行时/协议检查通过。完整 Goal、L09/G01/G02 和整链 L23 仍开放。

### 2.22 续租与待发送请求的事务保护

V026 在原企业/AI 控制锁内拒绝推进仍有未过期 HELD/CONFIRMED 请求的租约序列，Java 签名入口将 BINDING_LEASE_REQUEST_PENDING 固定为原 REJECTED 回执，直接 SQL 续租也受守卫约束。原请求、Key、任务版本和累计用量不改写；请求取得一次发送权后，可用新的独立意图续租，原拒绝号仅查询且签名不可重放。已发送请求可继续收尾，过期/取消请求不阻塞，撤销不等待。该保护只约束续租，已接受续租下的候选 ISSUE/CLAIM 不被旧待发送请求阻塞。

结果未知的原操作仍只能 GET 原号；本条只允许在原 REJECTED 已确认后另行授权新意图，不允许重新 POST 原号。Java 与原 SQL hold 写入共用控制锁；观察先到的并发回归实际核对 PG Lock 等待，续租提交后的观察使用新序列。V026 只新增函数、守卫和待发送索引，升级故障整体回滚并保留既有历史。

最终按不同用例去重为 8 项单元与 86 项集成通过，含 21 项完整迁移、9 项租约及签名续租/候选采用回归；并非一次整套通过。第二轮 86 项集成中 84 项通过，2 项新增夹具错误地要求串行签发/领取后的旧 10 秒请求仍可发送；第三轮仅修测试，分别在原新窗口内核对每种动作不被待发请求阻塞，两项复测通过，697 份生产 class 哈希完全相同。首轮另保留 1 项过期确认错误预期抛异常，最终按原 EXPIRED/禁止发送合同核对，生产期限不变。 详见[续租事务报告](../../management/testing/results/litellm-native-renewal-pending-hold-20261023.json)。

本轮只有隔离 PostgreSQL/Redis、真实 Java/Ed25519 与明确原生 API/登录夹具，未升级共享 Compose、未调用供应商。V001–V025 字节不变，供应商调用与费用增量为零，原累计 CNY1.00 上限不重置。TaskService 自动轮换、运行中有效 Key 期限与 hold 归属、原生缓存实际采用、多次链及自动结束清理仍未完成，L09/G01/G02 保持开放。

### 2.23 Main 自动候选交接与运行期限

Main 已接同一执行内的首次自动续租、独立 ISSUE/CLAIM 和私有通道候选交接；先持久 CONSUMING、交付成功后持久 CONSUMED，再更新有效凭据计时。原准备、代次、任务版本和累计限额不重建，原任务/会话/证明的业务期限不可延长。hold 监听保留旧请求归属并接纳精确新候选；旧 CLAIM 的 REVOKED/到期观察不误停已安装的新候选。结束时撤回本机候选并发起精确 ISSUE 清理，丢回执只查原操作，PENDING 不作已删除。

新 turn 意图分别冻结初始凭据期限、服务端原任务期限和保守本地业务上限；旧记录没有后两项时仍按原期限停止。续租仅更新当前活跃凭据的截止点，运行计时沿同一单调时钟起点核对，不重置整个任务时长；候选更早到期时立即收紧。bootstrap 查询的新鲜度不替代原执行授权上限。

后台首次候选编排与原请求监听并行：原 ACTIVE turn 和已确认请求齐备，且接近初始到期时，先保存原意图再签名续租、ISSUE、一次 CLAIM。只有明确原 REJECTED/BINDING_LEASE_REQUEST_PENDING 可用新独立意图有限重试；结果未知即停止新动作，不重 POST、不换号补发。CLAIM 材料先记 CONSUMING，再交付已有 recipient，持久 CONSUMED 后才推进本机有效期限。交付失败或结果未知只保留 CLEANUP_REQUIRED；首个候选之后不继续第二条链。

运行中的 holder 仍由原 CLAIM 持有，候选安装后保留同一取消/注销/终止所有权。新请求只按已 CONSUMED 的精确候选编号、指纹和租约序列发现及确认；历史原请求可在旧 Key 被撤销后继续观察收尾。历史 CLEANUP_REQUIRED 只用于原请求归属，不授新请求权。旧 Key 的状态查询不能撤销正在生效的候选；候选实际采用仍须由 Java 原请求确认事务认定。

结束时本机先失效，独立清理沿原候选 ISSUE 精确发起。候选 ISSUE/CLAIM 回执丢失时先 GET 并原子保存原元数据，再保存清理结果；此恢复不读取材料、不恢复 CONSUMING/CONSUMED。已拒绝候选不再签清理，原结果仍未知则不签新清理。已有清理意图及状态查询同样先补原来源，只 GET 原清理号；PENDING/CONFIRMED 分开保留，不把本机失效当原生删除。

生产 provider 的公开 auth.command 刷新间隔改为 1000 毫秒。固定真实二进制的独立探测在本机合成响应下通过同 turn 工具返回后刷新、并发隔离、手动本地压缩、重启恢复和文件无明文测试材料共 5 项；未实际等满五分钟，也未接生产私有通道和 Java/LiteLLM。不能据此确认真实全链的缓存采用、401/在途旧回复竞态或全部受管入口。

本轮生产 Main/store 的自动交接使用明确 Java/原生回调夹具；固定真实 Codex 二进制另有本机合成模型/命令认证探测，不能拼作同次整链。Electron/Main→Java/PG/Redis→LiteLLM 的自动轮换、实际采用与撤旧竞态、多次候选链、重启/注销后的自动清理重试及通用清理 worker 仍未完成，L09/G01/G02/L23 保持开放。供应商调用与费用增量为零，原累计 CNY1.00 上限不重置。 当前/失败尝试、完整回归和各来源范围见[自动交接报告](../../management/testing/results/litellm-native-main-auto-renewal-20261023.json)；本节更新此前 2.21/2.22 的 Main 接线状态，不改写历史结果。

### 2.24 已发送请求的续期读取与候选自然到期

物理 mTLS 的 `GET /enterprise/internal/ai/native-request-holds/{id}/execution-deadline` 只读取该网关精确归属、已原生认证且已取得一次发送权的原请求，拒绝查询参数；返回 `NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V1`、原 hold/owner/confirmation 摘要、当前租约序列、观察时间、截止和业务上限，固定 `maySend=false`。不更改原 hold、发送占用或累计用量，不授予再次发送。

延长须核对同一 Main 签名续租的已接受原回执及当前租约序列；直接 SQL 推进无效。期限仍受原任务累计时长、会话、执行证明、模型/组织授权和当前业务状态限制。原 Key 因精确候选采用被撤销后，已发送请求可按原归属收尾；其他撤权不放行。网关首次发送后读取，随后每两秒重核；同序列只能缩短，已固定业务上限只能缩短，来源缺失/陈旧/不符即取消原 ASGI 请求且保留发送占用。

V027 只允许已在旧 Key 有效期内签名领取的候选按其自己的期限首次使用；当前会话、证明、租约、授权和任务仍须有效。旧 Key 明确撤销仍拒绝，到期后不能重新 ISSUE/CLAIM。V001–V026 保持原值。

在途读取的 4 项单元、50 项 Java/PG 集成及固定镜像 118 项 Python 回归通过；候选与迁移另有独立回归。 后续 Goal 缺口先失败复现，再增加精确后续 turn 激活核对，15 项针对性 Java 集成与网关 JSON/SSE 11 场景通过。这些组件结果不代表 Electron 自动采用整链成功，当前边界见[开发记录](litellm-a04-development-20261023.md)。

## 3 数据约束和事务合同

### 3.1 数据所有权

Java PG 保留命令/claim/审计、业务 Provider/模型/版本/来源、D01/default、operation/outbox、task/generation/binding/lease；正文索引/容量及新可靠采集扩展延后，已有历史记录保留。原生 deployment、credential、Key、Organization/Tag/Budget/User/Team、spend 与预算权威均在 LiteLLM。Java 只存明确关联/只读投影，不直写 LiteLLM DB。

当前不安装或执行 `budget_account/reservation`、RESERVE/SETTLE/RELEASE 金额账本与 Provider 用量解析。旧 SQL 与 `LEGACY_JAVA` 记录只从 Git 历史追溯，不迁入当前原生基线或改成原生 spend；正常业务不能靠重建原生主体或换 Key 清消费。新增原生对象关联需约束唯一性、版本和删除保护；缺核对不能当零。

### 3.2 事务与外部副作用

| 边界 | Java 事务内 | 事务外/原生所有者 |
| --- | --- | --- |
| TX01 同步写 | 当前权限、原命令、版本/预览、业务变更、回执与审计 | 不调用远端 |
| TX02 异步受理 | 原 command/claim、operation/outbox、目标占用和审计 | 凭据 outbox 仅核对/清理，秘密丢内存不恢复写入；新提交须原未发送意图取消已确认 |
| TX03 凭据变更 | 原不可变元数据、引用、唯一 SEND_CLAIMED CAS；取消与发送共用锁/CAS，终态取消封锁原发送，业务指针 CAS | 秘密仅在首次提交持有者内存中供一次 POST；新版本同号 POST 拒绝再输入，UNKNOWN 不重发；不再有 O08/专用同值 HMAC |
| TX04 诊断 | 当前主体/版本、变更影响、执行 case/引用、实际调用上限/期限、许可/撤销 | 原生 Key/预算，Main 按计划真实执行；费用独立查询不作资格硬前置；诊断撤权/Key 实际失效仍须确认 |
| TX05 激活 | 当前采用证据、资格/权限/停用代次、活动指针及 epoch/CAS/审计 | 原生部署查询与必要加载；DB 200 不等于全实例采用 |
| TX06 停用/恢复 | 保存期望版本、必要业务阻断、撤诊断/候选意图；Provider enable 重验当前 credential | 原生 Key/模型限制及缓存生效另核对，不能凭 Java 提交宣布网关撤权完成；不复活过期任务 |
| TX07 退役 | 最新业务/原生关联依赖、精确资源和删除占用；新增引用同规则 | 查原生对象并按固定 ID 删除；无法防竞态则阻断删除 |

预算检查/预占/最终费用更新由 LiteLLM 执行，不能并入 Java 事务或重做第二次结算。最终准入事务统一处理必要业务状态、调用次数、激活/采用及请求唯一发送占用，不再拆独立发送领取。外部写入与审计无法共享 PG 原子事务，必须保留意图/实际结果和未知核对，不能声称跨数据库事务成功。

预算管理的特殊值按[详细设计 2.4.1](litellm-a04-detailed-design-history-20261030.md#241-预算特殊值与原生映射)：企业 Organization 必填正额度，部门 Tag/员工 User 可暂不限额；创建时建立月度周期（Organization/Tag 显式 Budget 初始化并核对未来重置时间），后续 LIMIT/可选 REMOVE 仅改 max_budget，保留主体/spend/周期；管理输入 null 必须有明确动作，数值 0 产品含义未决返回 REQUIREMENT_GAP，不当必填额度或业务禁用，不重建主体清消费。

### 3.3 历史兼容与迁移

当前采用 V001–V008 加原生专用 V009 的新安装基线，不升级旧 AI 数据；冻结 SQL、通用命令摘要、旧回执和报告不改字节。迁移器在 DDL 前拒绝不兼容旧库，重建须人工明确执行，不自动清库或切部署。通用组织/账号命令仍按原 keyId/canonicalVersion 核对，历史密钥缺失返回 `COMMAND_VERIFICATION_UNAVAILABLE`。原生签名不因新增字段改变旧版本含义；不恢复文件模型 writer 或旧 AI 回放适配。

## 4 跨模块交接合同

### 4.1 凭据与原生资源

LiteLlmAdminAdapter 复用原 key create/info/delete，增加固定目标版本模型/credential/Organization/Tag/Budget/User/Team 管理白名单，具体 API、许可限制与恢复见 [功能映射](litellm-a04-feature-api-mapping-history-20261030.md)。确定 `STORE_MODEL_IN_DB=True`，模型日常变更通过 API；静态配置只管基础设施。`LITELLM_SALT_KEY` 与 DB 备份独立受控，丢失不能假称 credential 恢复成功。

新 Provider 凭据唯一持久存储在 LiteLLM，Java 不新建秘密卷、副本或模型 YAML 包。五分钟 Virtual Key 的 Main 一次性交付仍使用受控临时加密副本，不能把它当 Provider 秘密库。原 T06 卷暂存与孤儿协议已删除；当前 credential 意图使用独立内容 HMAC 和发送占用，并验证原生结果的稳定关联，凭据意图使用普通业务关联，不把预算 Tags 当作秘密内容证明。对象存在或掩码不足以证明原秘密内容。

### 4.2 Java 与原生管理 API

固定目标查询合同：POST `/tag/info` body `{"names":[...]}`，返回按名称对象；POST `/budget/info` body `{"budgets":[...]}`，返回数组。GET `/organization/info?organization_id=` 和 GET `/user/info?user_id=` 分别白名单提取根 spend/嵌套 Budget 与 user_info。Tag info 缺自身 spend、Budget 无 spend，是当前观测来源缺口；表字段不能直接当管理 API。日统计、日志、健康、Key 来源及固定源码证据见[前端设计 L1–L13](litellm-management-frontend-design-history-20261030.md#1-核对基线与证据)，实现先收集真实响应样本与授权结果，不直读/写 LiteLLM DB。

固定版本的响应投影需单独处理：GET `/organization/info` 的嵌套 `LiteLLM_BudgetTable` 不含服务端 `budget_reset_at`，须按原 `budget_id` 另查 POST `/budget/info` 的完整记录，核对关联、额度及周期；根 `spend` 仍取 Organization。Key 创建请求使用 `organization_id`，但 GET `/key/list?return_full_object=true` 的 `UserAPIKeyAuth` 将该列投影为 `org_id`，回读必须与受信企业一致；不能因请求/响应字段不同而跳过归属校验。Organization 调额方法为 PATCH `/organization/update`；Tag 创建前还须确认 Router 已初始化，未就绪时不能消耗创建发送占用。

新写入按 `VALIDATING → APPLYING_NATIVE → VERIFYING_NATIVE → COMMITTING`；凭据 NOT_STARTED 丢内存时可进入 WAITING_FOR_SECRET，经 O08 和发送 CAS 回 APPLYING_NATIVE，operation 状态仍沿用 RUNNING。清理另按排空/删除/核对；完整允许转换由详细设计 3.2.1/6.1 固定。原生返回丢失时按原关联查询，不盲目重做 create/delete/update。凭据查询存在仅证明接收请求进程中的脱敏对象，不能证明当前 DB 行、未知秘密内容或全服务进程采用；真实单进程先验证，多副本仍须当前实际证据。原生机制不能满足必要一致性时保留 G07/差异，不能重新安排按模型容器协调器作为默认补齐。

旧 D01–D10 配置包部署端点、专属签名/fence 和容器协调实现已删除，当前不执行 `LEGACY_PACKAGE` 历史操作；下方旧编号仅用于追溯，不要求恢复端点或配置包。原生服务进程/worker/fleet 的采用、停流与退役证据属于当前原生边界，继续保留。

### 4.3 X01 准入费用正文和依赖查询

| 端口 | 本次目标与兼容边界 |
| --- | --- |
| XAPI01 请求登记/证明 | 经实际原生认证的请求最小登记；Main 自动签名实际 thread/turn、摘要及原 Key 关联。无完整 D01 重算、无计次/激活/采用；正文接纳延后 |
| XAPI02 最终原子准入 | 同一短事务完成必要会话/任务/期限/绑定/限额、原子计次、激活/候选采用及唯一发送占用；无后续独立领取 RPC。模型权限/预算由 LiteLLM 执行，不允许未知自动补发 |
| XAPI03 正文片段（延后） | 保留偏移/序号/字节摘要/可靠水位和正文授权设计，本期不实现/开放；旧数据保持历史合同 |
| XAPI04 费用来源 | 本期优先查询已认证的原生 usage/response_cost/spend，保留原金额/单位/来源及缺口；新可靠回调/事件采集协议延后，旧 V026 正文解析已删除，仅保留历史说明 |
| XAPI05 结果/停止 | 原业务 outcome、取消/断流/停止事实与原生关联；不能据此自行 RELEASE/SETTLE |
| XAPI06 恢复 | 查询原 attempt、执行及可得原生费用状态；正文/新采集水位延后；不授重发许可 |
| CheckAccountingSnapshot / ResourceDependencySnapshot | 原费用来源/未决、水位和最新引用，未知不返回零；快照不是删除许可 |

旧 Key 合同显式迁移：User、Team/Organization、当前主部门及全部祖先 Tags 来自 Java 受信映射，创建后查询核实，客户端不可指定或覆盖。设置并验证 `apply_user_budget_to_team_keys=true`；Tag 扁平，不自动遍历组织树。部署显式配置共享 `general_settings.coordination_redis`、启用预占及 fail closed，只有 Router Redis 不足以证明预算协调。目标版本 hooks 时序、各层联合/拒绝释放、未知成本及 TTL 按 EB01–EB06 实测。

### 4.3.1 已确认五项预算/费用合同

首期仅人民币结算的国内模型，全部有效定价及预算/费用/统计统一 CNY；配置和核对价格，不从 USD 名称推断金额单位，不增加汇率换算。原生请求前估算/预占和请求后费用更新不承诺普遍保守上界；失败、取消/断流、TTL 释放及跨周期迟到消费按原生行为，不增加永久 UNKNOWN 金额占用或 Java 估算/回填算法。业务执行/来源 UNKNOWN、发送及资源依赖合同继续保留，预算释放不授重发或删除许可。

新 User 创建时 null+1mo；Organization/Tag 创建前通过 `/budget/new` 显式初始化 1mo 与未来 budget_reset_at，再绑定实体，企业正额度、部门可 null，核对周期后签执行 Key。以后实体 LIMIT/REMOVE 只提交受信标识与 max_budget，不传 spend/周期/重置时间，不重建主体。用 60 后设 100 保留 60 的目标规则保持；不限额 Tag/Organization、首次设限、次月重置及已有对象迁移按目标版本分别验收。

目标版本 Tag 管理端点已有原生广播，额度通过实体端点更新；Organization/User/Tag 的实际传播与故障逐层验收，必要时 Java 仅补验证过的失效通知。旧 1.104.2 Team 通道与 team_id 键不能照搬给新实体。更新/同步分列，无全 worker ACK，未确认实例由入口隔离；不使用响应缓存清理接口，不写 counters。完整合同见[详细设计 2.4.2/2.4.3](litellm-a04-detailed-design-history-20261030.md#242-创建周期与更新额度合同)。

企业/任意祖先额度采用 Organization + 全祖先 Tags + User 原生联合预占，替代旧 Java/PG 全层同事务金额预留要求；D02-GAP-01 跟踪 EB01–EB06 接入验收，不承诺实际费用零超额。历史成本冻结、非金额任务限额、运行资格及已授权付费验收累计上限保持；Java 薄适配尚未实现。

### 4.4 X02 检查执行器与 X03 桌面

复用真实本机 thread owner、会话/实例持有、签名原编号、task/generation/binding、300 秒 lease、一次性交付与 app-server 采用。Main 不能自报 build 取得资格；可信资格源目前暂无，依赖放行的能力默认拒绝。`TASK_LIMITS_V1` 仅含 maxCalls/maxActiveMillis/maxConsecutiveFailures 三个非金额限额，其冻结、签名和累计语义保留；历史金额/预留来自独立 Gateway 旧合同，按来源迁移，不能与任务限额混淆。

启动顺序统一为[架构 5.2](litellm-integration-architecture-history-20261030.md#52-桌面登录与任务)：创建前可信非秘密配置/auth.command 私有通道 → 真实 thread/owner → task/资格/generation/binding/lease → 领取受限 Key/通道就绪 → 启动真实 turn → 网关暂扣首个已认证请求 → Main 自动签名真实 turn/原请求关联 → 一次最终原子业务准入（必要检查、计次、激活/候选采用及发送占用）→ 原请求至多一次上游 dispatch，无独立领取发送许可。bootstrap 不依赖未知 thread ID，也不授运行。固定 auth.command 的 command/args/cwd 不自动携带 task 上下文，缓存/轮换、进程来源及并发隔离必须实测；不先建占位 Provider 后假设可切换。认证异常按[架构 5.2.1](litellm-integration-architecture-history-20261030.md#521-认证异常终止调用)终止当前调用，暂不修改 Codex core，原 turn 的后续请求不得重获发送权。

真实检查需当前 Electron/Main/client/app-server、真实 native thread/turn 及原生模型/预算/费用关联。Node 中生产 Main 类互操作只证明局部边界；合成 PASSED、普通 HTTP 或历史结果均不能代替 X02/X03。清理职责：T08 先保护原生资源关联，T09 完成诊断撤销/Key/资源清理，T11 负责正式旧版本退役；不以取消为费用清零证据。

### 4.4.1 认证异常终止验收（2026-10-16 当前决定）

暂不修改 Codex core；不把跨 401 自动恢复列为本期能力。以下均为新增待验收要求，历史 401 刷新成功夹具不能替代。

| 场景 | 必须观察到的结果 |
| --- | --- |
| 首次 Key 缺失、过期或失效 | 零上游发送；可靠识别受影响上下文或保持拒绝；原生调用失败结束 |
| 上游返回认证失败 | 保留原发送事实；原 turn/generation 关闭后续 dispatch；无换 Key 续发、Router 认证重试或 fallback |
| 原生刷新、改编号、换 Key、并发及重连 | 服务端阻断先于错误返回；重入不能建立新许可，上游计数不增加 |
| Main/原生错误处理 | 实际终止错误不触发认证恢复；只设 retry=0 不算证据；界面显示失败，不自动续传 |
| 修复认证后重新发起 | 用户明确发起，重新核验当前身份/Key/turn/generation 与首请求确认，不继承旧许可 |
| 原发送结果未知 | 保持 UNKNOWN，仅查原结果，不释放发送权后重发 |
| 普通调用与工具续接 | 独立确认/一次发送继续有效；不误伤合法相同内容，不把 thread ID 当调用 ID |


凭据级拒绝控制组件：POST `/enterprise/internal/ai/native-request-holds/credential-authentication-failed` 仅由独立物理 mTLS 网关通道调用。严格 JSON 为 `{"schemaVersion":1,"presentedKeyFingerprint":"<64 位小写 SHA-256>"}`，最多 2048 字节；禁止查询参数、未知/重复字段、明文 Key、caller task/generation/turn/credentialId。实际生产 hook 尚未接入，必须对实际收到的 Key 求摘要，不能从模型正文或客户端 metadata 选择摘要。 固定版本 `UserAPIKeyAuth.api_key` 会对部分输入原样保留，不能直接将 callback 的归一化字段当作实际 Key 摘要；须从受信 HTTP 认证上下文取得实际呈交值后计算，见[固定源码](../../reference-projects/litellm/litellm/types/proxy/auth/user_api_key_auth.py)。

服务按保留的原生 Key 指纹找到原凭据，只接受其不可变归属的当前 LIVE 网关。task/generation 来自该凭据，不能由失败调用者指定；过期或已撤销 Key 仍可提交拒绝。未知指纹、历史缺归属、跨网关或已撤销服务均拒绝，不能猜测或补造上下文。返回仅含 taskId、generation、detectedAt 和 `NATIVE_AUTHENTICATION_TERMINATED`，重复返回原拒绝事实，不创建 hold、native turn、认证成功或运行资格。

V054 拒绝事实与现有 V052 hold 拒绝共同阻断同一 generation 的新原生凭据签发/领取和 hold 新建/确认/发送；HELD/CONFIRMED 变 REJECTED，SEND_CLAIMED 保留 UNKNOWN 占用，事务失败须整体回滚。原元数据查回、撤权及原快照 Key 清理继续可用。该事实是安全拒绝记录，不属于 A11 正文/跨系统调用采集或金额账本；开发组件通过不替代生产 LiteLLM 认证错误映射和真实 Main/native 全链验收。

### 4.5 PF01–PF08 性能目标合同（2026-10-25）

本节替代旧合同中的“逐请求 Java 完整 D01”“确认时激活/采用后再独立领取发送许可”目标；旧日期记录仅保留实施事实。PF01–PF08 的约定本机单 worker/Compose/mock 开发及验收已完成，当前依据见[源码验收记录](../adr/2026-10-26-litellm-final-source-validation.md)；下表保留目标合同，不是重新打开的待办。多实例正向、正式许可/真实预算与持续容量等未验证部分单列，不能用本机证据替代。规范依据为[性能设计](litellm-native-performance-design-history-20261030.md)，产品剩余执行项见[计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。

| 项目 | 新合同与最小验收 |
| --- | --- |
| PF01 | 保留企业/全部祖先/主部门/用户交集、deny/空集，变化时计算同步。固定版本原生模型校验与业务结果一致，推理路径无全组织/授权/目录重算；Key 仍单模型/路由 |
| PF02 | 授权/调岗/部门移动/模型状态覆盖后代、员工和已有/待领取/候选 Key；保存/同步/生效分列，旧 Key 实际被拒绝才完成。空集不传原生无限制；验证缓存、多实例、重启、乱序/失败和等待 Main 中撤权 |
| PF03 | 最终事务统一必要业务检查、调用次数占用、任务/Goal 激活、轮换采用/撤旧和发送状态。仅剩一次并发只有一个胜者；未知/丢回执/崩溃不退次或重发 |
| PF04 | 登记只接可信原生认证关联，Main 每实际 HTTP 请求自动签名，确认只验不可变关联/证明；无计次/激活/采用和完整业务复核。伪造、重放、过期/关联错误拒绝 |
| PF05 | 同事务复用已核验数据、按实际 ID 定向查询；保留当前失效/并发与提交前期限核对，记录实际 JDBC 执行次数 |
| PF06 | 执行检查仅取消/期限/任务/必要会话/租约；通知丢失、断线和重启有轻量兜底，无全目录/授权读取 |
| PF07 | 定义必要对象锁/原子条件和锁顺序，减少全局根/控制行争用；无事务内网络，等待锁后到期仍拒绝；并发撤销/采用/计次正确 |
| PF08 | 有效权限按版本供目录、签发、同步复用，受影响后代增量重算，乱序不回退；合并脱敏辅助状态读取，保留连接复用与退避 |

内部协议区分最小登记、证明确认、最终准入、轻量状态及原结果收尾；逻辑阶段命名不等于已实现的 enum/DTO。版本切换禁止新旧阶段混用，不能只删除旧 `:claim` 就跳过原子占用。原发送占用/UNKNOWN 记录须保留原语义、可查询且不可重新发送。签名原文字节与既有向量不在本轮重定义，V001–V030 不变，schema/API 改动新增版本与迁移。

“取消独立许可”不涉及管理命令/秘密写入的 SEND_CLAIMED、凭据 ISSUE/CLAIM 私有交付或清理。单个 turn 的多次 HTTP 请求各自确认/计次，首期 retry/fallback/cache 仍关闭。网关最终准入调用在结果可能提交前即设本地不可重发标志；只有本次新鲜成功结果的原执行者可发送，GET 返回 ADMITTED/已占用不能恢复发送。

验收按[性能矩阵](litellm-native-performance-design-history-20261030.md#7-验收与证据)及[当前证据边界](../adr/2026-10-26-litellm-final-source-validation.md)：保留 SQL/阶段耗时、锁等待、辅助请求及拒绝/并发/未知的已有证明；环境不同的时延不混作同环境改善，小样本不声称稳定 p95/p99。网关分别测 JSON/SSE，桌面测实际 app-server SSE；原生预算释放不能改变业务 UNKNOWN。后续只对新改动及实际新增拓扑补适用验证，不以旧组件结果关闭 L23，也不为缺少正式条件重复运行已关闭的 PF 本机范围。

### 4.5.1 管理员权限同步进度只读合同

`GET /enterprise/ai/grants/{type}/{id}/native-sync` 要求当前有效企业管理员 Web 身份，以及唯一的 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`；响应声明 `schemaVersion=NATIVE_PERMISSION_SYNC_V1`。主体沿用 ENTERPRISE/1、现有部门或人员的严格编号，不接受查询参数或写方法。

- `source` 为当前业务配置/权限/组织版本，`projection` 为已持久计算批次及所选主体模型数量。MISSING、STALE、SCOPE_MISSING、CURRENT 分别表示未计算、源版本落后、主体结果缺少、源版本一致。CURRENT 不证明动态资格、原生授权或缓存生效；STALE 保留旧批次及其原版本，不能替换为当前版本。
- `enterpriseTeams` 为显示批次的**全企业**部门计划统计，分别列出未计划、未发送、等待原写入回执、回执未知、已确认写入、仅观察、读回匹配/不匹配/未知/未观察，以及历史批次尚无回执的原写入。写入与读回是可重叠的独立维度，读回匹配不能代替原发送回执。
- `enterpriseKeys` 为**全部保留批次**的原 Key 清理统计。发送前终止与原生删除确认分列；新的允许批次不能隐藏旧批次尚未完成的清理。原清理确认也不证明全部网关认证缓存已经失效。
- 当前尚无完整原生生效证据，`fleetState`、`qualificationState` 保持 UNVERIFIED，已确认生效版本/摘要为空；`blockedReasons` 仅从持久事实推导待完成阶段，不伪造最近一次原生异常。`asOf` 是业务状态查询时间，Team 的 `lastCheckedAt` 是原生读回观察时间，两者不得混用。
- 查询在同一业务快照读取，不触发 D01 重算、计划/发送/重试、Key 签发/采用/撤销或网关探测。响应不含原生 Team/Organization 编号、channel/send token、Key 指纹/别名、秘密交付或敏感绑定。页面刷新只 GET；查询失败保留旧结果并标明当前未知，失权后清除结果，主体/会话切换的晚回包不得进入新视图。

该接口交付进度可见性，签发/采用门禁、原发送无回执的结束恢复、完整网关及缓存生效仍另行实现和验收；只读回归不关闭 PF02 或 L07/L22/L23。

### 4.5.2 原进程 Team 权限写入回执合同

受固定证书通道和 master 认证保护的私有 `POST /daswork/native-team-permission:ready`、`:write`、`:observe` 使用 `schemaVersion=1`、`profile=DASWORK_NATIVE_TEAM_WRITE_V1`。它们仅供 Java 原生管理适配器使用，不是 Renderer、员工或管理员公开业务 API。

- `:ready` 只接受 schemaVersion 和新 UUID requestId，返回同 challenge、原生 processId、READY 和 observedAt。实际安装的固定原生 Team 处理器源码必须匹配已审查摘要；能力缺失、进程不接受写入或容量耗尽时拒绝，Java 不永久占用新发送权、不回退到旧 POST。
- `:write`、`:observe` 精确绑定 requestId、expectedProcessId、intentId、sendToken 和 scope。scope 为 teamId、organizationId、排序且不重复的受管 routes；摘要为键名排序、紧凑 UTF-8 JSON 的 SHA-256。身份字段均为规范 UUID，禁止额外字段、重复 JSON 键、查询参数、路由别名或未受管模型名。
- V034 在原 NOT_STARTED→SEND_CLAIMED 事务保存 sender_process_id；已发送记录不可换进程，历史 null 保持 null。进程内同 intent 只执行一次原 `/team/update` 处理器，保留其原生认证，空权限仅写 blocked=true 而不提交空 models。
- `SUCCEEDED` 仅表示完整原处理器正常返回有效 200 JSON 对象；Java 可以据此补回原 ACK。RUNNING、NOT_FOUND、UNKNOWN、身份不符或原进程不可用都不允许补 ACK、重新发送或解除同 Team 的前序等待。每次查询有新 challenge 和新观察时间；返回不含原生正文或秘密。
- 原结果在原进程内不按 TTL 淘汰，上限 4096 个意图；耗尽拒绝新写但保留查询。原生进程重启不迁移这些记录；Java 重启后的查询仍须使用原持久身份。NOT_FOUND 不能证明旧请求没有发送。

该合同补原进程仍在且原处理器成功时的丢回执恢复。原写入 ACK、Team 读回、完整服务/缓存生效仍为不同事实；不授予签发/采用资格，也不关闭 PF02。设计依据见[原进程回执 ADR](../adr/2026-10-25-litellm-original-team-response-recovery.md)。实际固定原生入口及组件通过范围、两项测试夹具失败和完整未完成边界见[验证报告](../../management/testing/results/litellm-native-permission-original-response-20261025.json)。

### 4.5.3 后台资格变化与权限重算

V035 为每个新权限批次保存不可变 `eligible_routes`，表示该次计算中当前启用且资格可核对的模型/映射/价格路由，先于组织授权交集。历史 NULL 不回填；新批次缺失、非法、重复或活动版本不符的路由由数据库拒绝，各主体范围不得包含资格集合之外的路由。原范围摘要的字节合同不变。

既有两秒固定延迟 worker 在无业务事件时只核对当前模型资格，集合不变不读取完整组织/授权树、不新增批次；集合变化后在同一事务计算 D01、撤销失权 Key 并使原交付失效，清理由既有原 Key 发送/查询流程在事务外执行。资格来源返回 NULL、非法原因或异常时该模型不可用；数据库或提交失败不能确认撤权，后续轮继续核对。资格恢复会触发新计算，已撤销 Key 不复活。并发轮只发布一次同样变化。

调度间隔不构成原生撤权时限。该基线及重复读回均不产生当前签发/采用许可，不能代替完整服务范围、缓存生效和当前资格门禁；旧逐请求检查保留到替代闭环通过。设计见[资格变化 ADR](../adr/2026-10-25-litellm-permission-qualification-poll.md)。

2026-10-25 组件及相关回归 442 项通过、9 项显式开关跳过，零失败。V034→V035、旧历史/函数保持、末尾故障回滚/重试/重复安装及到期/故障/恢复/并发/原 Key 清理均有隔离证据，见[报告](../../management/testing/results/litellm-native-permission-eligibility-20261025.json)。实际完整服务范围及等待 Main 中撤权仍未由这轮组件验收。

后续四项 HELD/CONFIRMED × 授权撤销/资格失效用例，已将生产预览/保存、后台计算、原 Key 撤权和既有请求来源检查连通；允许集合恢复后旧 Key 仍不可确认或发送。16 项定向检查一次通过，原生产 class 未变，见[报告](../../management/testing/results/litellm-native-permission-pending-hold-20261025.json)。Java 目录没有参与该拒绝，不据此判断 SQL helper 扫描；实际原生 HTTP/Main、缓存及完整服务范围仍未验收。

后续实际固定原生认证/ASGI 与策略等待、Java mTLS/PG 已同次连接生产权限保存/计算及撤权；四项等待场景在权限恢复后仍拒绝原请求和同 Key 新请求，上游发送数为零。加上旧实际链和 Java 组件的一轮共 21 项通过，见[认证后等待报告](../../management/testing/results/litellm-native-permission-authenticated-wait-20261025.json)。测试进程代替 Main 签名，原生 Key 删除未执行；外部原生 TCP/TLS、完整同步及缓存/服务范围、新最终事务和旧检查删除仍未验收，不将该轮结果扩大为 PF02/PF03 完成。

### 4.5.4 生产 Team 同步与原生认证缓存的隔离证据

固定单 worker 实际 HTTPS 入口已连接真实授权预览/保存、变化计算和生产持久 Team 写入消费者；预热三个单路由 Key 后，上级收窄同步到直接/子部门，失权请求在原生认证处拒绝，未失权模型及其他部门仍到达认证后夹具。子部门空集通过 blocked 表达，保留原 models；12 次请求、3 次实际 Team 写入不依赖 TTL 等待。54 个不同相关用例跨四轮最终通过，保留主体夹具、无许可 Tags 和错误零日志断言的三次失败，见[报告](../../management/testing/results/litellm-native-permission-sync-cache-20261025.json)。

正向业务准入由明确拒绝夹具替代，许可仅在隔离测试模拟；主体准备、资格/价格/凭据引用为明确夹具，原生生成 Key 未进入业务签发、原清理或候选采用链。该结果不产生完整生效、正式许可或新最终事务回执；真实 Main、重启、额外授权及完整服务范围仍待验证，保留 UNVERIFIED 和原签发/采用门禁。

### 4.5.5 绑定原生进程的 Team 管理读回

> 历史机制说明：2026-10-27 起，该进程关联读回不再是普通任务 Key 的持续前置，目标以 4.5.29 为准；旧代码尚未迁移。管理写入原结果查回及变化时同步核验继续保留。

私有 `POST /daswork/native-team-permission:read` 使用 `schemaVersion=1`、`profile=DASWORK_NATIVE_TEAM_READ_V1`，与写入回执使用同一固定证书管理通道、master 认证及受审查的原生 Team 文件能力。请求仅含 schemaVersion、新 UUID requestId、expectedProcessId、teamId、organizationId，不接收发送 token，也不签发模型请求许可。

原生入口在执行前后核对相同且仍 ACCEPTING 的进程身份，以原生认证和原 `/team/info` 处理器读取。响应只包含 schemaVersion、profile、requestId、processId、teamInfo、teamModelAliases、observedAt；teamInfo 仅保留主体、models/blocked 及核对额外限制所需字段，不返回 Key、成员列表或原生完整正文。Java 核对 challenge、进程、原主体、观察时间、受管路由、额外预算/别名/访问组；旧进程身份、不支持新接口、响应损坏或来源不符均拒绝，不回退到不带进程身份的 GET。

V036 新增 reader_process_id，保存该次读回的实际进程，与 V034 的永久 sender_process_id 分列。历史读回保持 NULL，不补造进程；读回失败清除本次读回进程，保留原发送身份及原 ACK。新进程的 MATCHED 不能补旧进程的 ACK，不能让未知原发送重新取得写入机会；修改 reader 仍须持有原观察租约并更新合法观察，不能仅改身份字段。

该合同证明某个进程返回的原生管理读回，不证明它的认证缓存、完整接流量范围、动态资格或当前 Key 签发/采用已经就绪。保存的 reader 是历史观察，不是永久在线证明；后续生效门禁必须重新关联当前受信服务范围及进程，不能把一次成功沿用至重启后。

同容器、同 HTTPS 地址重启已验证旧进程读回/回执拒绝，新批次使用新 reader，旧 sender/ACK 保持；17 次认证请求、4 次原 Team 更新，没有重复发送或供应商调用。132 个不同 Java 用例跨四轮最终通过，139 项策略回归通过，含迁移回滚/重试、未知原发送与新 reader 分离及失败读回清除；三次原失败保留，见[报告](../../management/testing/results/litellm-native-permission-process-read-20261025.json)。仍为隔离模拟许可、单 worker 和拒绝业务准入夹具，不授予完整生效、签发/采用或 PF03 新事务资格。

### 4.5.6 原生认证 Team 对象与接流量进程关联

> 历史机制说明：持续进程关联及短时认证观察的日常 Key 门禁已由 4.5.29 替代；固定原生版本的认证缓存与撤权验证仍需保留，不能据此将旧缓存视为已失效。

私有 `POST /daswork/native-team-permission:auth-object` 使用 `schemaVersion=1`、`profile=DASWORK_NATIVE_TEAM_AUTH_OBJECT_V1`。请求与 `:read` 相同，仅含 schemaVersion、新 UUID requestId、expectedProcessId、teamId、organizationId；沿 master 认证及固定证书管理通道使用。请求不携带期望路由，不调用完整认证或预算 hook，也不领取发送许可。

进程先核对固定 core 的认证入口、auth_checks、user_api_key_cache 和 dual_cache 四份文件摘要，拒绝 custom_auth，再调用实际认证使用的 `get_team_object`。它是原生缓存优先读取：命中旧缓存时如实返回旧值，未命中时可按原生行为从数据库加载；不强制刷新旧值，不用管理接口读回冒充缓存。响应严格包含 schemaVersion、profile、requestId、processId、teamInfo、teamModelAliases、nativeSources、observedAt；主体字段白名单与 `:read` 相同，不返回成员、Key 或完整缓存对象。getter 最长两秒，操作前后进程必须仍为同一 ACCEPTING 身份。

Java 单独使用认证观察类型，核对完整响应、四份原生摘要、challenge、进程、主体、时效以及别名/访问组等额外授权。逐进程通道核对全部声明容器，在读取后再次确认相同进程/PID 身份，并比较期望 models/blocked；空权限要求 blocked，原 models 可以保留。任一通道缺失、旧缓存不符、重启、签名 PID 来源漂移或总期限耗尽均拒绝；不回退管理读回，不在业务事务中等待网络。

`DOCKER_PUBLISHED_SINGLE_WORKER_V1` 的实际入口来源可关联上述认证观察，无须伪造无关的价格采用记录；仍要求当前签名完整清单、PID/进程关联、固定入口和十秒内观察，仅支持原已声明的直连单 worker 拓扑。声明通道全集本身不证明实际接流量全集。此组件尚未发布持久化权限生效回执、当前批次签发/采用门禁；员工额外限制、旧/候选 Key 清理和原发送不可用恢复继续按执行计划推进。

180 项 Java 检查及 144 项策略回归各在一次完整选择运行中通过，原 XML/命令及镜像身份见[认证对象报告](../../management/testing/results/litellm-native-permission-auth-object-20261025.json)。实际原生 HTTPS 用例观察五次缓存快照：仅修改数据库时旧缓存仍旧，生产同步后收窄并 blocked，同地址重启拒绝旧 UUID。两次故意绕过缓存的数据库修改是明确测试夹具；原 Team 处理器仍只调用四次。逐声明通道及入口关联另有 TLS/PG 与签名来源夹具验证，不能拼成当前实际部署的完整生效回执；UNVERIFIED 不变。

### 4.5.7 当前批次认证观察与普通 Key 签发/采用门禁

> 历史实现合同：本节持续来源及短时观察 TTL 门禁已由 2026-10-27 的 4.5.29 替代，普通 Key 迁移已于 2026-10-28 完成；以下仅记录旧实现，不是新的签发/采用前置。当前业务权限批次、同步和撤权检查继续按新合同执行。

V037 单独保存绑定原 Team 写入计划的认证观察尝试，PENDING 只能完成为 MATCHED/UNKNOWN，已完成记录不可改写或删除。原实现按最新尝试消费，PENDING 也会废除旧成功；2026-10-26 起消费规则由 4.5.16 替代，按最新已完成结果及原期限核对。它没有原生管理写入权，不接管原 sender，不根据管理读回补造认证生效。

生产后台先提交尝试，再在事务外使用 4.5.6 的逐声明通道观察和实际直连入口关联。MATCHED 发布须核对当前期望批次、原 ACK/无写观察、管理读回、主体映射以及入口/PID 来源。认证观察必须发生在本尝试开始之后；有效期为认证观察后十秒与原入口有效期的较早者。新 Java 进程、页面刷新和元数据查询不会续期。

普通执行 Key 的意图准备、原生 ISSUE 前后、CLAIM 两端及候选首次采用，读取当前员工的单路由 desired scope 与当前直接部门 Team 的最新观察；组织绑定、旧权限 Key 清理、实际入口及证据期限同时成立才允许提交，提交前再次核对。缺少来源报 `NATIVE_PERMISSION_NOT_EFFECTIVE`；入口来源变化保留原入口错误。映射诊断、原结果查询和原 Key 清理不取得新用途权限，不因缺新观察受阻。

该门禁不取代现有动态资格、任务/会话、最终发送或金额检查；也没有删除逐请求 D01/独立发送领取。当前支持拓扑未扩大，管理员 V1 生效/资格仍 UNVERIFIED。刷新吞吐、实际部署来源、额外授权及完整旧/候选 Key 撤权整链继续按 PF01/PF02/PF08 验收。取舍见[生效观察 ADR](../adr/2026-10-25-litellm-permission-effectiveness.md)，逐轮验证见[当日开发记录](litellm-a04-development-20261025.md)。

### 4.5.8 认证观察失败的逐对象只读记录

新增独立只读 `GET /enterprise/ai/grants/native-sync/authentication-failures`，只接受单个 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`，管理员当前 Web 身份及权限每次重核。只允许 `page`、`pageSize`，沿用现有分页（20/50/100）；不接受重试、主体或网关选择，不提供写方法。原 `NATIVE_PERMISSION_SYNC_V1` DTO 不变。

返回 `NATIVE_PERMISSION_AUTHENTICATION_FAILURES_V1`、范围 `ENTERPRISE_HISTORY`，分页包含业务部门 ID/当前名称、原 batch/attempt/sequence，以及 `AUTH_OBJECT_READ`、`AUTH_OBJECT_MATCH`、`INGRESS_SOURCE_READ`、`SOURCE_COMMIT` 四种固定失败阶段。分别展示原尝试开始/结束、取得的原生 observedAt（未取得则 null）和本地失败记录时间；原生时间不由页面查询时间补齐。`latestAttempt` 仅说明该 Team 计划是否已有后续尝试，`currentBatch` 仅说明原批次的来源版本是否仍当前，两者不产生执行资格或完整生效结论。

V038 将每次失败与原 V037 UNKNOWN 在同一事务提交，失败记录只可插入一次、不可修改或删除。成功恢复新增后续观察，不删除历史失败；历史 UNKNOWN 没有记录时不反推阶段。只保存固定阶段和时间，不保存异常消息、原生响应正文、地址或秘密。查询不驱动同步/探测/签发/清理，不延长观察期限；管理员失权时清除页面结果，普通查询失败标识保留的旧结果。本项只补认证观察失败，Team 管理写入/原 ACK 恢复的逐对象错误及新准入链仍按计划推进。

### 4.5.9 后台认证观察并发与退避

Team 管理写入保留原单独两秒调度，认证观察改为独立固定数量的周期任务，默认并发 4，可配置 1–16，任务后间隔 250 毫秒；没有待办或选择失败时，同一生效服务实例共用两秒数据库扫描退避。没有按部门建立的无界任务队列，本地选择锁不跨原生网络调用。跨 worker 的排他仍由当前 PG 批次/PENDING 记录负责。

该轮只改变后台供给速度，原 8 秒读取界限、15 秒观察尝试租约、10 秒证据期限以及签发/采用提交前重核保持；当时最新 PENDING/UNKNOWN 均阻断旧成功，PENDING 的后续消费规则见 4.5.16。停止时未决尝试保留，不能通过关闭或重建服务补成 MATCHED。30 部门夹具对比和 31 项检查见[报告](../../management/testing/results/litellm-native-permission-refresh-20261025.json)，设计与实际容量未验收项见[刷新 ADR](../adr/2026-10-25-litellm-permission-refresh-concurrency.md)。这不关闭 PF01/PF02/PF08，也不表示请求路径 D01 或独立许可已移除。

### 4.5.10 V2 登记与 Main 签名证明阶段

PF04 新内部组件以 `NATIVE_REQUEST_REGISTRATION_V2` 区分 V1 hold。登记由实际网关身份、实际认证 Key 指纹、原生 route、每 HTTP 请求逻辑 ID、thread/turn 和请求摘要确定；精确关联准备/绑定/租约及证明 Key，生成不可变 owner、nonce 和较早于来源及十秒上限的期限。数据库按 binding/logicalRequestId 保留一个原登记；重复不改内容、时间或 nonce。V1 与 V2 不可覆盖或互相领取。

Main 证明的规范字节顺序为 profile、`POST`、`/desktop/ai/native-request-registrations/{id}:prove`、id、serviceId、gatewayId、ownerHash、nativeTurnId、route、requestDigest、nonce、issuedAt、expiresAt，各行 LF 分隔且末尾 LF。使用当前 Desktop 会话及已登记实例证明，核对任务归属并验证 Ed25519；V1 签名及变更任一签名字段均拒绝。路由仅接受 `[A-Za-z0-9._:/-]{1,256}`，避免换行歧义。

`REGISTERED → PROVED` 只保存证明摘要；两阶段均不读取 D01/完整模型目录、不占用任务调用次数、不激活 turn 或采用/撤旧，不返回发送能力。完全相同的重复证明返回原元数据，取消/到期不能重新开启。历史不可更新或删除；未决且未到期的登记仍阻止租约 sequence 变化，终止后解除该等待屏障。

V039 与 `NativeRequestRegistrationStore` 是内部组件，当前无新 Spring bean、HTTP 端点或生产 Main/hook 切换。PF03 最终原子事务、单模型当前来源、候选/撤权、UNKNOWN 及生命周期/收尾接线通过前，不移除 V1 检查，也不允许将 V2 证明传入旧 `confirm`/`claim`。当前目标合同与交接见[阶段 ADR](../adr/2026-10-25-litellm-request-registration-v2.md)，不代表 PF03/PF04 已验收。

### 4.5.11 V2 最终原子业务准入阶段

内部 `NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 仅接受当前物理网关和原 PROVED 登记 ID，在同一短事务检查当前业务来源、任务次数/期限，完成真实 turn 激活、候选采用/旧 Key 业务撤权、审计及持久发送占用。模型资格及能力按单模型核对，不读取完整 D01/目录。Main 的签名域和字节仍为 4.5.10；最终准入不产生另一份 Main 签名或独立领取许可。

V040 将原登记与同 ID 的既有发送事实一一关联；HELD/CONFIRMED 仅为该事务内的兼容计数/约束状态，提交时必须为 SEND_CLAIMED，缺认证事实或激活来源不能提交。原证明、owner、摘要、时间和请求关联不能修改。只有首次成功提交的原调用 maySend=true，查询/重复/服务重建均为 false；回执不明只查原 ID，取消/UNKNOWN 不重发、不退次。

首次激活的延迟提交约束也按协议区分：V1 仍须提交 CONFIRMED，不能直接合并发送；V2 必须存在匹配原 PROVED 的准入事实并提交 SEND_CLAIMED。原迁移字节及其他激活、Key、计次与候选来源不因此重写。

未准入登记继续维持租约屏障；已准入后沿原发送生命周期收尾。V1 保持原协议及完整校验。版本化 HTTP/Spring bean 的后续接线见 4.5.12；Main/hook 或运行中期限尚未切换，不得依此删除运行中旧检查；取舍、待验证项与剩余边界见[原子准入 ADR](../adr/2026-10-25-litellm-request-atomic-admission-v2.md)。

### 4.5.12 V2 HTTP、原结果与取消接线

新增 gateway mTLS 的 `native-request-registrations` 登记/读取及 `:admit`、`:cancel`、`:finish`，Desktop 只开放相应发现、读取和 `:prove`。写信封严格使用整数 schemaVersion=2 与明确的登记或最终准入 profile；V1、未知/重复字段、正文模型内容、调用方选择归属及 maySend 输入均拒绝。完整字段、响应和路径见[V2 HTTP ADR](../adr/2026-10-25-litellm-request-http-v2.md)。

Main 发现保留八个精确 task/Key/binding/lease/instance/thread/turn 参数，各一次；V2 可另带一次逗号分隔的 `additionalCredentialIds`，最多 15 个，不得为空、重复或包含主 credentialId。Java 在同一次读取中逐一核对所有凭据的精确不可变来源，跨整个集合只允许一个未过期待证明登记；Main 独立核对返回凭据属于持久保留集合。未知字段、重复参数及多个待证明原件仍拒绝。V1 保留逐凭据发现；已实际采用的前代退出新发现，所有历史原 ID 观察和恢复保留。Main 与 Java 需配套升级，不静默降级协议。

V2 发现和历史读取观察当前 live token、PG 会话/账号及本人来源，发现另核对当前实例证明；不取得业务根/会话写锁，也不产生业务授权。证明提交和最终准入继续使用原锁内当前核对。原生进程/入口网络观察同样只读完整签名来源；证据发布、Key 使用和执行提交仍在原锁内重核，观察不能替代提交门禁。证明仍不计次或激活。原登记与可空发送事实在同一条 SQL 读取，响应使用独立 V2 profile；读取不返回 maySend，不把原 PROVED 改成 V1 CONFIRMED。发送后的状态/版本/时间仍来自既有生命周期。

取消与最终准入按相同锁顺序串行：取消先提交则 CANCELLED、零计次；准入先提交则原证明不动、发送事实 UNKNOWN、次数不退。最终准入只有原首次成功调用可返回 true，丢回执只查询原结果。新旧地址不自动回退；轻量执行期限和 Main/hook 切换尚未接通，旧实际请求保护继续保留。接口两轮去重 133 项最终通过，首轮 404/405 断言失败及测试修正独立保留，见[报告](../../management/testing/results/litellm-native-request-http-20261025.json)；不关闭 PF03/PF04 或整链验收。

### 4.5.13 V2 已准入请求的轻量执行期限

物理网关只读 `GET /enterprise/internal/ai/native-request-registrations/{id}/execution-deadline`，使用原 mTLS 身份及 V2 登记 ID，不接受查询扩展、POST、调用方到期时间或发送标记。返回 schemaVersion=2、`NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V2`、registrationId、ownerHash、confirmationHash、字符串 leaseSequence、observedAt/expiresAt/authorityExpiresAt 和恒为 false 的 maySend；Desktop 控制白名单不开放该地址。

读取要求原 PROVED、同 ID 最终准入、匹配原生认证事实及 SEND_CLAIMED。按原 task/generation/Key/绑定/租约/准备/真实 turn 定向核对当前任务、账号/角色/认证版本、普通 Desktop 会话、实例证明、策略/目录版本、撤销及停止事实，不计算 D01、不加载完整目录、不读取任务调用次数。当前会话读取与原提交检查共用验证规则，但只作已提交状态观察，不取得企业根/控制、任务、请求或会话行锁；物理网关身份共享锁仍保留。新的激活、签发和采用不能复用该无业务行锁的会话读取。

活动期限仍来自原冻结策略、当前 OPEN 时钟及历史 CLOSED 时长，与旧接口共用微秒级上限计算。缺失/UNKNOWN/未闭合历史拒绝；leaseSequence 增加须有原签名续租的已接受回执，原 Key 到期或因真实候选采用而撤销仅保留已发送原请求的继续执行语义。读取不计次、不续租、不激活、不采用、不审计出新发送机会；未准入、UNKNOWN 和完成不能恢复发送。

该接口不保证观察后状态不变。Main/hook 后续须接本地截止计时、停止通知、轻量轮询及断线/重启恢复，失效或查询失败继续停止原请求且不重发。组件两轮分别 97 项及 7 项全部通过，去重 99 项；同请求配对 JDBC 次数 40→8，只证明期限组件。原编译失败、实际时长/累计边界、身份与夹具边界见[报告](../../management/testing/results/litellm-native-request-deadline-20261025.json)和[期限 ADR](../adr/2026-10-25-litellm-sent-request-deadline-v2.md)；Main/hook 尚未切换，不能据此关闭 PF03/PF04/PF06/PF07 或整链性能验收。

### 4.5.14 Main V2 证明、最终结果观察与轮换

Main 新建 bootstrap 请求 schemaVersion=2；Java 返回同版本配置及明确的 `requestAdmissionProfile`。只有 `NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 才创建 `MAIN_NATIVE_TURN_V2`，明确选择 V1 时仍执行完整旧合同；缺失、未知或跨版本配置拒绝，不通过 404 或响应形状推断。Java 默认配置仍为 V1，显式启用 V2 时拒绝旧 schemaVersion=1 bootstrap，Main/网关必须协调切换。

V2 turn 使用独立 `registrations`，V1 `confirmations` 保持原历史语义。每个实际 HTTP 请求先持久化 REGISTERED 原文，再签名和持久化签名摘要，最后最多 POST 一次 `:prove`。签名字节为原 V2 域，包含 route、原始 ISO 时间和末尾 LF；签名、模型正文和秘密 Key 不进入日志。证明阶段不重复读取完整当前任务或 Key 状态，最终业务检查由 Java 最终事务完成。

PROVED 且 execution=null 只证明归属。Main 对该原 ID 继续 GET 原快照，观察到 SEND_CLAIMED/UPSTREAM_FINISHED 后才允许依据实际执行推进轮换；候选连续轮换还须匹配原 credential、lease sequence、指纹和已消费私有交付。仅已安装、已签名或证明回执不能当作候选采用。已观察到执行后停止待准入查询，不将其用于流式期限续期。取消、过期、UNKNOWN 或查询失败关闭继续执行；真实终态立即中断仍在等待的只读查询。

持久日志禁止原文、确认摘要或发送时间被改写，版本及状态不得回退，既有 execution 不得消失。重启恢复只读取已记录原 ID，按 V1/V2 原地址分别恢复，不创建 turn、不重签、不调用最终准入或旧领取接口，不退还次数或授予发送机会。Main 的控制白名单不开放网关专用 admit/cancel/finish/execution-deadline。

Main 接线及组件验证已完成，网关 Python hook 的后续组件进展见下节；显式部署切换及新整链尚未完成。阶段取舍见 [Main ADR](../adr/2026-10-25-litellm-main-request-registration-v2.md)。此合同不表示 PF03/PF04 或新整链已通过。

### 4.5.15 网关 V2 最终准入与原生命周期

网关只从受控环境变量 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE` 选择合同；缺省仍是完整 V1，显式 `NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 才使用独立 V2，未知或空值拒绝启动，不按 404、响应形状或客户端字段降级。Java/Main/网关须协调，当前共享 Compose 尚未切换。

V2 保存实际 HTTP 摘要、网关 UUID、真实 Key 指纹和 thread/turn 提示，只读等待原登记证明。登记/快照严格区分 schema/profile，owner 规范摘要、公钥与不可变 route/摘要/nonce/时间不得改写，后续版本相对最近一次观察不能回退。PROVED 不产生执行，既有 execution 也不能转换成本次发送机会。原生认证主体只能由固定原生入口提供，调用方字段不能替代。

实际 Responses Router 选 deployment 后覆写 `litellm_metadata.model_group` 和 `deployment_model_name`，它们须同时匹配原 route，并具备 deployment 信息；Provider 模型名不能当作业务路由。每个实际 HTTP 请求在 await 前置不可重发标记，只 POST 一次原 `:admit`，严格匹配的新鲜 `maySend=true` / SEND_CLAIMED 才允许继续。没有 V2 `:claim`，也不开放 Main `:prove` 给网关控制客户端。

已准入请求 GET 原 V2 `execution-deadline`，匹配原 registration/owner/confirmation 并保持只读 `maySend=false`；原 ASGI 时钟、租约序列及 authority 上限继续约束。取消/过期/认证异常/来源失败中止原执行；收尾取消并等待后台观察/期限任务退出，只向原 ID cancel/finish，丢准入回执保持 UNKNOWN，不再准入或退次。诊断保留原 V1 七次合同。

最终一次 172 项策略回归全部通过，包含新增 28 项 V2、实际安装 Router JSON/SSE、物理 mTLS、路由变化零发送、401 无重试及原 ASGI 截止。首轮 168 项有一项旧夹具在发送前到期；只修发送后取消夹具并新增原 owner 等待到期用例后完整通过，生产代码两轮相同。Java/Main/原生认证主体、上游内容仍有明确夹具；尚未接实际 Java/PG 与 Main 同次 V2、原生预算预占释放、全部入口或全请求性能，不关闭 PF03/PF04/PF06/PF07/L23。完整证据见[报告](../../management/testing/results/litellm-native-hook-request-admission-20261026.json)与[网关 ADR](../adr/2026-10-26-litellm-gateway-atomic-admission-v2.md)。

### 4.5.16 刷新中的原有效认证证据

> 历史实现合同：本节以短时观察 TTL 决定 Key 可用性的安排已被 4.5.29 替代，不再安排为普通 Key 续证；以下保留旧机制与验证范围。

新 Key 用途按当前 Team 写入计划的最大已完成 sequence 消费认证观察；PENDING 本身不提供权限，也不提前废除上一份仍有效的 MATCHED。没有已完成结果、最新已完成为 UNKNOWN 或原期限已到时仍拒绝。较新 UNKNOWN 后再启动 PENDING，或较旧尝试迟到为 MATCHED，均不能隐藏该失败；Java 重建和元数据读取不能续期。

有效期继续为原生观察后十秒与原入口期限的较早者。当前权限批次、绑定、原 ACK/读回、Key 清理、实际入口/PID 以及提交前重核继续成立；后台选择仍以最新尝试维持十五秒排他和八秒读取上限。V037/V038 历史迁移不改写，不新增模型请求许可或重试 Key 领取。取舍与验证状态见[刷新证据租约 ADR](../adr/2026-10-26-litellm-permission-observation-refresh-lease.md)。

### 4.5.17 Team 认证观察期间的同进程采集刷新

> 历史实现合同：本节刷新连续进程证据的优化不再是任务 Key 或 L09 验收依赖；后续移除日常路径的使用，仍需的部署诊断独立处理，见 4.5.29。

仅 Team 认证观察可在 manifest/trust、host/collector 和完整容器/进程结构均相同时，对采集编号变化完整重读一次。丢弃此前全部通道及认证结果，重新挑战全部通道并读取认证对象；第二次仍刷新、任一进程字段变化或期限耗尽均拒绝。两次共享原网络期限，不延长认证观察或原有效证据期限，不扩大模型/成本/凭据观察及任何写入、领取、模型发送的重试范围。最终来源与直连入口及提交前核对不变。78 项定向检查只证明组件；实际 V2 整链仍待验，见[采集刷新 ADR](../adr/2026-10-26-litellm-team-observation-capture-refresh.md)和[报告](../../management/testing/results/litellm-native-permission-capture-refresh-20261026.json)。

### 4.5.18 V2 登记的原任务运行期限

V041 将 owner 来源期限进一步约束到原任务冻结运行时长减去已关闭前代实际时长，与原 Java 时钟上限保持微秒精度一致，并继续取 Key/租约/实例/会话/preparation 的较早期限。只读取精确任务及其原代次时钟，不恢复 D01/全目录/调用账本扫描或提前计次、激活、采用。Main 原有期限核对不放宽；登记等待仍最多十秒，旧记录与证明保持不可变，超出新来源上限的旧待决登记只能查回/取消。PG 和同次实际 V2 验证状态以[报告](../../management/testing/results/litellm-native-registration-task-deadline-20261026.json)为准，取舍见[ADR](../adr/2026-10-26-litellm-registration-task-deadline.md)。

### 4.5.19 V2 实际同次 SSE 与重载基线

实际 V2 普通员工链使用最小登记、Main 自动签名证明及一次最终准入；同一普通请求只发送一次上游，不调用旧 hold 或独立业务发送领取。重载基线须在原 Main 终态关闭回执 ACCEPTED/CLOSED 后建立，不能将该原活跃路径仍在完成的关闭挑战/提交计作重载新增写入；原“重载不新增执行写入”断言保留。

第七轮保留该测试基线错误，生产模型执行和关闭均已完成；第八轮只修验证等待，9 项控制器单元及 1 项实际 Compose/Main/app-server/LiteLLM SSE 全部通过、无跳过，生产 class 不变。实际权限 worker/认证观察、一次计次、原关闭、重载及原 Key 清理参与；许可、供应商和价格为明确本地夹具。单次最终准入仍为 158 次 JDBC 执行，完整故障/预算/轮换/撤权/重启及同负载性能仍开放，见[实际 V2 报告](../../management/testing/results/litellm-native-atomic-compose-20261026.json)。

### 4.5.20 V2 最终准入减少中间重复核对

V2 在原事务保留入口及 `beforeCommit` 完整当前来源/精确资格核对，删除激活后、发送占用前的中间重复读取。原任务限额、计次、候选采用/撤旧、最终状态期限条件和 PG 延迟守卫不变；V1 原确认/领取分支不变。晚期会话、账号版本、Key、策略、模型、网关撤销与提交前资格到期须整体回滚，不授发送、不消费次数或提交激活。

资格到期测试依据实际 SEND_CLAIMED 阶段，不依据调用序号。优化前 19 项、优化后 82 项及当前构建实际 Compose 10 项分轮全部通过，无跳过；相同测试的三个独立组件样本为 101→82 次 JDBC，前次/本次各一个实际员工样本为 158→120 次。实际一次 SSE、计次、原关闭/重载及清理同次通过。许可/供应商费率仍为本地夹具；公共锁、剩余查询、完整预算/故障/轮换和性能验收继续开放，见[报告](../../management/testing/results/litellm-native-atomic-admission-recheck-20261026.json)与[ADR](../adr/2026-10-26-litellm-atomic-admission-recheck.md)。

### 4.5.21 多次 Key 轮换的不可变归属发现

V1 暂扣与 V2 登记共用的 Desktop 发现，允许原 Key 或同一准备 binding/lease 下受不可变 replacement 约束保护的任意代后继；继续核对 task/generation、本人/企业/会话/认证版本、执行实例与真实 thread。V030 及既有写入约束已保证新后继只能接原 Key 或已实际采用的叶子，查询不递归重算链，不新增迁移。候选已领取而下一次模型 HTTP 尚不存在时返回空集合，不能因此中止合法的后续轮换。

发现不计次、不激活、不采用或授予发送。证明及最终原子准入保持原当前来源、期限、累计限额和一次发送约束，原准备/激活/任务代次不因轮换重写。原实现 V1/V2 均复现第二后继 NOT_FOUND；修复及仅测试归属计数修正后，最终 9 控制器加 15 集成共 24 项全部通过、无跳过。随后同生产构建实际第三轮 10 项全部通过，两次到期后的自动采用、三条普通 SSE/证明/准入/计次、闭合及三把 Key 自动清理同次完成；第三次 JDBC 因观察满额缺失，保留原事实。原实际准入响应超时、公共锁与全部故障/入口范围仍开放。分轮原件、来源与夹具边界见[组件报告](../../management/testing/results/litellm-native-successor-discovery-20261026.json)、[实际报告](../../management/testing/results/litellm-native-atomic-rotation-chain-20261026.json)和[ADR](../adr/2026-10-26-litellm-successor-discovery.md)，不关闭 PF 或 L23。

测试观察后续为最终准入独立保留 64 条，包括短事务；不增加生产 API 或权限。容量为 2 的真实 PG 溢出用例、三个 JDBC 样本与 V1/V2 后继回归共 15 项全部通过，生产 class 与实际轮相同。实际第三次 JDBC 缺口继续保留，见[采集报告](../../management/testing/results/litellm-native-final-admission-observation-20261026.json)。

### 4.5.22 V2 候选采用的最终权限生效核对

> 部分替代：2026-10-27 起，最终提交不再重核持续入口/PID/签名及认证观察 TTL。当前业务授权、版本、撤权、任务状态等可能并发变化的事实仍在最终提交核对，不能将本节的业务检查整体删除；见 4.5.29。

仅 V2 最终准入的数据库内候选采用在最终提交前完整核对权限批次、原生认证证据及入口来源一次。`admit` 独立拥有事务，候选采用、旧 Key 业务撤销、计次、发送占用和审计均须提交成功后才能返回本次发送机会。V1 候选确认及执行 Key 签发/领取继续立即和提交前核对；原 V2 激活的入口/最终来源、任务限额、期限及数据库约束保持。

生产权限计算、同步记录、证据门禁与签名入口的真实 PG/Redis 组件中，晚期批次变化、入口拒绝及自然到期均在实际采用/撤旧/SEND_CLAIMED 写入后拒绝并整体回滚。基线 15 项及优化后 70 项分轮全部通过、无跳过；三个候选样本各由 123 降至 106 次 JDBC，入口核对两次降为一次；首次激活三个样本仍各为 82 次。V1、签发/领取、并发、UNKNOWN 及 V1/V2 两次后继包含在回归中。

原生读取与资格仍为明确夹具，新构建实际 Main/网关/供应商发送及全阶段性能未由本轮验证。原根/控制锁保持；不关闭 PF05/PF07 或 L23，不覆盖此前实际第三次 JDBC 的缺口。逐轮命令、输入、生产 class 和原 XML/样本见[报告](../../management/testing/results/litellm-native-candidate-permission-commit-20261026.json)及[ADR](../adr/2026-10-26-litellm-candidate-permission-commit.md)。

### 4.5.23 双轮换重载基线须等待全部原候选清理

原生终态、原生命周期及原代次关闭回执完成后，双轮换验证须等待两份原候选 ISSUE 各自对应的清理回执均 ACCEPTED，再冻结重载副作用基线。仅第一把通过不能代表最后一把已处理；不得排除清理 POST、只比较上游次数或延长原超时使断言通过。重载后全部既有执行副作用计数仍须不变，不能重新签发、领取、轮换、准入、发送或提交清理。该等待仅是验证前置条件，不新增生产协议或恢复重发。

新构建实际第四轮三条 SSE/两次采用及完整 120/144/144 次 JDBC 已记录，但整轮因重载 POST 29→31 失败；原结果保留。验证器已改为等待全部原候选，原 20 秒及严格比较保持，新实际复验待完成，见[第四轮报告](../../management/testing/results/litellm-native-candidate-permission-actual-attempt1-20261026.json)。

第五轮在第三次最终准入响应超时后结束，没有到达本节重载断言：客户端原两秒响应头等待失败，服务端随后提交，原请求 UNKNOWN、第三次上游发送为零。该失败不能作为全部候选清理前置条件已验证的证据，见[第五轮报告](../../management/testing/results/litellm-native-candidate-permission-actual-attempt2-20261026.json)。

### 4.5.24 权限后台空闲选择不占企业写锁

Team 计划、领取及认证观察先按原资格谓词做只读预查；为空时结束本轮，不取得企业根/控制写锁、不写状态或调用原生接口。正向预查只作提示，必须在原事务、原锁内按同一谓词重新选择后才能预留或执行。预查后提交的新工作由下一原周期发现，不能延长旧认证证据或恢复未知原写入的发送机会。

后台认证观察的选取与成功/失败发布共用原本机锁，在开启事务、获取连接之前排队，避免多个发布等待者占满共享连接池；网络观察仍按原有界并发执行。跨进程次序、当前来源、认证 PENDING 排他及失败历史仍由原 PG 事务/锁/守卫核对，前台 Key/准入不依赖该本机锁。相同真实 PG 四连接池断言已验证等待占用 4→1，当前整链性能仍以[验收报告](../../management/testing/results/litellm-pf-performance-progress-20261026.json)为准。

计划预查还须包含失效 NOT_STARTED 的作废分支；即使没有当前可规划范围，也继续作废原未发送计划。Team 原 worker token、同 Team 未知原写入排他、ACK 归属、认证 PENDING 排他及原调度/超时均保持。实际写入的 V033/V037 守卫与最终业务准入仍取公共锁，本项不代表 PF07 整体完成。

六项真实 PG 场景覆盖三个空闲入口、两类预查后的并发源变化及无当前批次时作废旧计划。原实现基线 15 项中 12 通过、3 项空闲锁断言失败；优化后一次 94 项全部通过，无跳过。三个空闲入口在持锁事务释放前完成，根锁调用均为零，原生接口与持久状态未改变；原未知写入/ACK、并发观察及最终准入相关回归同轮通过。两轮测试/配置相同，仅两份预期生产源码及四份关联 class 变化。逐轮证据见[组件报告](../../management/testing/results/litellm-native-permission-idle-locks-20261026.json)及[空闲锁 ADR](../adr/2026-10-26-litellm-permission-idle-locks.md)。

同构建实际第六轮 10 项全部通过、无跳过，三条 SSE/证明/最终准入/计次、两次到期后采用、CLOSED、三把 Key 自动清理与全部原候选清理后的严格重载均通过。最终事务 120/144/144 次 JDBC、1,319/1,557/1,569 毫秒；HTTP 1,373/1,699/1,578 毫秒，原期限不变。输入/配置/class 同轮冻结，与 94 项组件构建一致，原 28 容器完整、所属 Compose 无残留。两段各 350 个只读样本仍观察到实例公共锁争用；不把离散样本换算为连续等待或此前超时的唯一原因。该轮的许可/认证及供应商/价格含开发夹具，不关闭 PF07 或同负载性能，见[实际报告](../../management/testing/results/litellm-native-permission-idle-actual-20261026.json)。

### 4.5.25 V2 原生 HTTPS 与 Java mTLS/PG 双传输故障合同

`NativeTurnActivationIT#businessActualAtomicNativeTransportUsesOneFinalAdmissionAndNeverRecoversSend` 显式启用 `daswork.native.atomic-normal-calls=true` 后，分别用 JSON/SSE 验证成功、已提交但丢准入回执、等待确认期间撤权后恢复、准入前取消、原证明自然过期和供应商 401。使用固定原生镜像的真实 HTTPS、受限 Key 认证、Router、本地 Provider HTTP 和 Java Jetty mTLS/PostgreSQL；各场景独立数据库，运行期间冻结源码、配置及生产 class。

Main 原证明只到 PROVED 时，不激活、不计次或采用凭据。撤权后恢复不得复活原 Key；取消和自然到期也不得向上游发送。最终准入继续按精确原凭据和单模型业务来源检查，测试拒绝完整 D01 或目录加载。每个实际 HTTP 请求至多提交一次 `:admit`，没有独立业务发送 `:claim`，配置中的 retry/fallback 不得产生第二次上游发送。

丢准入回执时保留原已提交计次及 UNKNOWN，上游零发送；查询和重复准入只能返回原状态，不能恢复发送机会或退次。供应商 401 只发送一次，记录认证异常并保留原 UNKNOWN。成功响应须正常收尾到 UPSTREAM_FINISHED，SSE 必须先收到 delta 才释放本地完成屏障；传输完成不等于已核验业务成功，没有独立业务结果来源时已消费和未决调用计数均保留为一，不能用原生 `completed` 清除未决计数。

测试进程仅代签原 V2 Main 证明，主体、凭据准备和价格为明确夹具。该合同不替代真实 Desktop/Main/app-server 故障、原生预算预占/释放、正式企业许可、CNY 费用或全部入口验收，PF03/PF04/PF06 和 L23 保持开放。

首轮共 21 项中 19 通过、2 失败、无跳过：十二个联验中的两个成功场景均在新增测试错误要求未决计数为零处失败，其余十个故障场景及九项控制器通过。原运行 2,251 份输入、50 份配置及 746 份生产 class 均未变，原 28 容器完整保留。仅修测试预期及失败证据保存后，第二轮相同选择 **21 项全部通过、无跳过**；2,251 输入、50 配置及 746 份 class 同轮不变且与此前实际构建一致，原 28 容器精确保留。十二个场景均无独立发送领取，SSE delta 先于完成；第二轮原件与 34 份摘要见[通过报告](../../management/testing/results/litellm-native-atomic-transport-20261026.json)。原失败、XML 和 31 份原件摘要见[首轮报告](../../management/testing/results/litellm-native-atomic-transport-attempt1-20261026.json)。

### 4.5.26 V2 当轮执行证明的会话来源复用

V2 激活入口和提交前检查分别调用执行实例服务，从原锁定会话检查及精确实例读取取得当轮 `DesktopOrigin`；同一轮不再先独立调用一次相同会话检查。返回结果只在当前事务使用，提交前不得沿用入口结果，也不接受客户端或调用者构造的会话来源。

原 public void 执行证明接口及 V1 激活路径保持原语义。根/控制/会话锁、实际 PG 时间、精确实例及其会话归属、单模型资格、任务限额和数据库守卫均保留。自然过期、错误实例/会话、撤销、认证版本变化及账号禁用仍须拒绝；激活后的晚期失效使计次、采用、撤旧和发送占用全部回滚。

首次激活和候选采用各保存三个真实提交事务的 JDBC 执行样本。优化前后测试源码及配置相同，生产源码变化只允许精确执行证明服务和激活服务；不将组件查询减少解释为实际桌面或并发百分位通过。基线 29 项及优化后 72 项分轮全部通过、无跳过，三个首次样本均为 82→78 次 JDBC，三个候选样本均为 106→102 次；入口及晚期账号禁用、并发计次、UNKNOWN、候选/Goal 和旧链回归参与。组件归档时实际新构建双轮换尚待复验，后续结果见下。原件及 54 份摘要见[组件报告](../../management/testing/results/litellm-native-proof-origin-reuse-20261026.json)，取舍见[会话来源复用 ADR](../adr/2026-10-26-litellm-proof-origin-reuse.md)。

实际第七轮新构建随后 **10 项全部通过、无跳过**，完成三条 SSE/证明/最终准入/计次、两次自然到期后采用、CLOSED、三把 Key 自动清理先于兜底及全部原候选清理后的严格重载。最终事务 116/140/140 次 JDBC、1,515/1,274/1,640 毫秒，HTTP 1,586/1,282/1,646 毫秒；原五分钟 Key、两秒响应期限保留。2,251 输入、50 配置及 746 份 class 同轮未变，class 与 72 项组件完全一致，原 28 容器精确保留，所属 Compose 无残留。34 份原件摘要见[实际报告](../../management/testing/results/litellm-native-proof-origin-actual-20261026.json)。这是独立实际运行，不是同负载百分位；许可/认证及供应商/CNY 仍有开发夹具、付费零，公共锁、原生预算和完整 PF/L23 继续开放。

### 4.5.27 已采用前代 Key 退出新请求发现

Main 复用精确候选、租约序列、指纹及 V1 签名确认结果或 V2 最终执行记录的既有采用判定，派生已采用候选的前代 Key 集合。只从新请求发现中排除这些 ID；领取、安装、到期或只有 V2 PROVED 均不能代替实际采用。未采用候选仍与父 Key 一起发现，连续采用后不重复查询已撤销前代。

全部历史凭据/租约序列、原请求 ID 观察和恢复不删；UNKNOWN 只读原结果，不能新建发送机会或返回调用次数。原归属校验、Java 最终准入、原生模型权限、取消、期限和 100–1,000 毫秒退避保留，不由发现集合推断原生缓存已清理。

原循环六项中四通过、V1/V2 两项采用后仍多查旧 Key 的断言失败；优化后四文件 290 项全部通过，无跳过。受控发现循环和实际加密 journal 重开/精确采用分别验证，不将身份/原生模拟组件冒充实际 HTTP 性能；完整桌面及新构建联验仍待完成。27 份原件摘要见[组件报告](../../management/testing/results/litellm-native-discovery-pruning-20261026.json)，取舍见[发现 ADR](../adr/2026-10-26-litellm-adopted-key-discovery.md)。

桌面 QA 已分轮归档：五项静态/原生合同检查通过；第二轮完整测试 3,852 通过、12 失败、3 显式跳过，并跨越多次休眠。失败的三文件原样复测 289 项全部通过，Node 合同另为 44/10/35 项通过；不将分轮复测记成一次全量通过。43 份原件/组件摘要已独立核对，见[QA 报告](../../management/testing/results/litellm-native-discovery-pruning-qa-20261026.json)。新构建实际双轮换正在执行，辅助 HTTP 对照待取证。

### 4.5.28 来源检查计划复用

V044 仅复用六个来源函数的执行计划，保留 VOLATILE、原完整 SQL 判断、当前时钟、调用者权限及所有逐写/提交守卫；不缓存权限结果或延长期限。后台 PID map/入口观察用一个只读一致快照核对采集头和父原件，不能作为签发或准入权限；锁内最终来源仍按最新数据核对。认证到入口的同一进程采集刷新在原八秒内最多完整重观察一次，不合并不同采集结果；当前来源/权限 99 项回归通过，1 项显式容量 opt-in 跳过。新装/重复升级/失败回滚逐字核对原检查正文；V044 专项 78 项回归和当前真实 Main/app-server 双轮换链已通过。性能样本、历史失败、原资源恢复和正式许可限制统一见[当前验收 ADR](../adr/2026-10-26-litellm-final-source-validation.md)。

### 4.5.29 任务 Key 与持续进程采集解耦

2026-10-27 已采纳设计；2026-10-28 K01–K04 约定本机开发与验收完成，13 个适用 V2 入口及必要基线通过，正式条件仍开放。本文前部或历史记录中的相反要求以本节及[新 ADR](../adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)为准，实施顺序见[计划 K01–K04](litellm-a04-implementation-plan-history-20261030.md#32-任务-key-门禁简化2026-10-27-采纳)，结果见[当前验收记录](litellm-l09-l10-acceptance-20261027.md)。

| 合同 | 必须验证的行为 |
| --- | --- |
| 取消直接依赖 | 在业务/配置版本未变化且已确认原生同步的条件下，不提供持续采集，或采集到期/失败/签名不合法，均不单独阻断 Key 准备、签发、发布、领取、轮换、首次采用和最终准入；诊断证据本身仍判为不可用 |
| 取消间接依赖 | 上述情形不经模型资格、目录、D01、报告沿用、激活/切换或 SQL 来源约束撤销业务可用性；模型、凭据、价格和受信业务版本不符仍须拒绝，不能把所有资格强制为通过 |
| 变化时核验 | 授权/组织/模型/路由/凭据/价格及已知部署/重启变化时，只限制受影响的未确认版本；同步失败、旧事件乱序和原生写入 UNKNOWN 不得被当作已生效 |
| 原生认证与撤权 | LiteLLM 校验原生 Key、模型权限、期限和预算；已领取/待领取/候选 Key 与原生缓存的撤权须实际验证，不能凭管理 ACK 或等待 Key TTL 完成 |
| 业务控制保留 | 错误 Main 请求签名、失权会话、跨任务归属、已停止/到期、超限等继续拒绝；候选采用、旧 Key 业务撤权、计次和发送占用仍在一次最终事务内成立 |
| UNKNOWN 保留 | 丢回执只查询原意图/原结果；不重复创建 Key，不重复领取或发送，不以取消采集门禁恢复旧发送机会 |
| 调度与权限 | 普通 Key 及受管入口验收无需持续 Engine/procfs 采集及其宿主 PID、SYS_PTRACE、Docker socket 权限；部署诊断独立，不伪造缺失证据 |

实现需覆盖 Java 和数据库的全部直接/间接守卫；已应用迁移不改写，新约束变更新增迁移。复用现有版本、同步及清理记录，不新增资格表、逐请求探针或续证任务。旧 PF/进程采集测试仅保留原证明范围，新合同须以对应当前源码的新结果验收。

### 4.5.30 聊天历史验证简化与恢复位置核对

2026-10-27 已采纳设计；2026-10-28 H01–H04 约定本机开发与验收完成，13 个适用 V2 入口及必要基线通过，正式条件仍开放。以[恢复位置核对 ADR](../adr/2026-10-27-litellm-resume-without-full-history-validation.md)为依据，实施见[计划 H01–H04](litellm-a04-implementation-plan-history-20261030.md#33-聊天历史验证简化2026-10-27-采纳)，结果见[当前验收记录](litellm-l09-l10-acceptance-20261027.md)；本节覆盖旧全量历史、完整快照和固定会话轮数要求，保留必要的独立控制。

| 合同 | 负责层与必须验证的行为 |
| --- | --- |
| 归属保留 | Java 核对当前会话/账号、永久 task owner 和 task/thread 关联，Main 核对账号隔离的本地 owner 与实际原生 thread；跨账号/任务/thread 仍拒绝，不能仅凭原生 thread ID 认领 |
| 恢复配置保留 | Main 核对原生恢复回执及本次授权的模型、工作区/根、审批和 sandbox；相应设置不符或恢复交接期间出现非预期活动仍拒绝，不用历史比对替代配置校验 |
| 执行与未决保留 | 当前真实 turn/Goal 终态、必要受管活动、原请求/签名及影响闭合的未决业务操作由 Main/Java 原职责核对；关键提交继续检查任务版本、停止/期限/限额和并发状态 |
| 最近位置核对 | Main 从原终态与 Java ACCEPTED 闭合取得最后实际 turn/结果、闭合操作及任务版本；显式恢复前通过现有原生 API 有界读取末尾元数据，核对编号/终态及当前状态，拒绝异常追加、回退、最近 turn 缺失，不逐项比较该 turn 的历史条目 |
| 取消全量依赖 | 不扫描全部已闭合轮次，不重算全部旧条目清单/摘要；更早条目缺失/变化、旧活动快照不可读或原生分页 `nextCursor` 非空，不单独阻断准备、恢复、Key 交付、当前闭合或下一轮执行；页面/排障读取不授发送权 |
| 连续 Goal | 仍由原生推进；自动 turn 取本次 GOAL 授权、实际观察与请求登记，不要求收齐 `goalSnapshots` 或完整旧历史。中间 turn 不关闭 generation，Goal 非 active 且最后实际 turn 结束、闭合相关业务操作核清后只闭合一次 |
| 解除容量绑定 | 覆盖 64 turn 和 workflow、nativeTurns/Goal、准备/凭据/清理/生命周期/闭合追加数组及索引字节上限的累计耦合；用现有加密日志的活动索引、分段/分页和原结果查回支持长会话，不单纯调高常量或清空计数 |
| 失败与 UNKNOWN | 恢复读取失败仅使该次恢复不可继续，不撤销已有闭合；末尾冲突不覆盖原引用。丢回执仅查原操作，未决状态不通过新 task/generation/Key 或重发绕过，attach/刷新/历史读取零新执行 |
| 兼容 | 复用既有意图、终态、闭合引用和任务版本；若闭合证据/签名含义变化须明确新版本/profile，旧签名字节与回执不变。旧格式仅原结果查回及迁移，不能回退到全量门禁或编造空快照/摘要；必要 SQL 变更新增迁移 |

验收同时覆盖“应继续”和“应拒绝”：旧条目变化/旧快照缺失但最近位置和当前状态正确时可继续；异常末尾、配置不符、跨归属、并发活动及未决业务操作仍拒绝。普通会话与连续 Goal 超过原 64 turn、跨越其他旧追加数组边界，在足够业务限额下可继续，且重启/分页/压缩后的原操作查回、发送占用和累计计数保持。记录恢复读取的条数，不随旧轮数增长；不以放大超时或容量证明完成。

保留单次页面/活动窗口和实际存储资源保护，不新增历史证明表、哈希链、扫描任务或完整历史副本。上游停止、进程停止、费用结清与业务闭合仍分别报告；`runtimeQualified=false` 不变，LiteLLM 的原生 Key/模型权限/预算不由本合同替代。旧入口及 PF 结果只保留原证据范围，H04 本机新验收已完成，未验证与外部条件见当前验收记录。

### 4.5.31 诊断费用与模型资格分离

**当前范围（2026-10-30）：** S01 按[业务审查最新处理意见](litellm-integration-business-logic-review-20261028.md#s01s05)接 LiteLLM 原生模型端点基础可用性检查，解除 L12/L13、S02 对启用流程的强依赖。以下为原诊断方案合同；费用未知不为零、费用缺失不单独阻止使用等适用原则继续保留，不将已延期诊断执行、专用 Key 或报告复用列入当前 S05 前置。

Java 资格、激活/worker、可用模型与任务 Key 路径不得因原报告费用缺失/晚到单独拒绝。费用沿既有原生来源显示待核清/UNVERIFIED，未知不为零；费用错误若揭示执行/报告身份错绑，按该实际错误处理。功能覆盖、当前配置/成本、授权/许可、预算、采用以及诊断撤权/Key 实际失效和必要引用清理仍为资格条件，未决执行/原生写不放行。付费验收独立资格与累计上限不变。覆盖费用缺失/晚到时可激活、Key 未失效仍拒绝、费用变化不误撤已激活版本及受限付费验收独立控制；S01/S05 待验。

### 4.5.32 按变更影响检查与证据引用

**状态更新（2026-10-30，承接 2026-10-29 决定）：S02 整项延期。** 以下保留原方案历史合同，不作为本期开发、启用或 S05/L23 验收前置；历史局部证据仅证明原范围。

先冻结当前候选、功能输入摘要、变更分类、待执行 case、引用报告/case/理由和实际调用/期限/费用上限。首次/影响不明跑完整套件；仅改价核对新成本/路由和真实 Main/client/app-server 最小调用，引用功能输入等价的未受影响证据。参数、模型、凭据/端点/协议或 runtime 改变后重验受影响项，不确定则全验。报告和资格分别核验本次执行与原签名引用，不重绑旧 deployment/价格或伪造跳过通过；复用项不计本次调用/费用，不要求固定七条日志。新合同/签名显式版本化，复用既有存储，不新增复用证明表；覆盖错误分类、失效引用、并发改版及预算/次数，S02/S05 待验。

### 4.5.33 未发送凭据意图取消后重提

**当前范围（2026-10-30）：** 本节原“取消后重提”目标已被[审查文档第 9 节直接保存方案](litellm-integration-business-logic-review-20261028.md#9-s03-凭据保存与恢复流程简化2026-10-30)替代。S05 验证直接调用原生接口、允许覆盖、权限、未知结果查询及旧机制退出，不再实现或验收以下原子取消/新候选重提合同；下文仅保留原方案记录。

只有与发送占用共用锁/CAS 的取消提交能确认原 NOT_STARTED 永不再发送；取消回执未知先查原操作。确认后以当前权限/预览/版本、新 commandId/operation/候选重新提交，可输入不同值。SEND_CLAIMED/UNKNOWN 不得借新意图绕过，仍只核对/清理原结果。退出 O08、RESUBMIT_SECRET 和专用同值内容 HMAC/规范化/密钥环；新版本同号秘密 POST 一律拒绝重复输入，GET 查询原回执，普通 outbox 不存秘密。保留历史核验、通用命令签名、ACK/引用/封锁，旧等待记录可安全取消；无剩余依赖后才移除专用密钥，以新迁移处理旧结构。覆盖取消/发送竞态、崩溃、丢回执、旧等待、新版本和输入清除，S03/S05 待验。

### 4.5.34 受权即时 CSV 与旧文件退出

以 2.10 的 LITELLM_NATIVE_USAGE_V2 接入 LiteLLM 原生 CSV，不接受浏览器快照/金额。Java 只做权限、可信组织映射、原生接口调用和下载；文件保留原生字段和值，不额外添加字段、不改写为自定义 UNKNOWN、不补文件 asOf 或 L21 页面独有指标。输出前重核原会话/账号/组织范围，验证日期/来源窗口、适用分组、原生响应一致、无 Key 泄漏、CSV 安全和 10000 行/4 MiB。失败可重新受权读取，不创建模型请求、持久文件/导出意图、全快照 HMAC、文件 SHA 回传或新清理任务。旧文件只读到原有效期，排空后退出旧 GET/download/清理、自定义渲染及无剩余用途的专用存储；不改旧迁移。覆盖失权/范围变化、失败重导、超限无部分文件、公式防护及旧文件退出；原生接线和 S04/S05 适用范围待验。

### 4.5.35 简化改造验收（纳入 L23）

S05 保留编号用于追溯，作为 L23 的简化改造验收清单，不新增业务模块、验收平台、数据库表或独立交付出口。按各任务最新决定及实际影响核对：

- S01：原生模型端点基础可用性检查及配置/启用接线，费用未知或晚到不单独阻止使用，未知金额不填零；不依赖 L12/L13 或 S02，也不在每次员工请求前增加健康检查。
- S03：当前权限和输入校验、原生凭据直接保存、允许管理员覆盖、必要业务关联、未知结果查询、秘密不泄漏及旧入口退出；不恢复专用预登记、同值恢复或原子取消后重提。
- S04：原生 CSV 字段和值原样返回，不补业务列或页面独有指标；验证权限、既定容量/安全边界、失败重导，以及旧文件按原有效期排空和无剩余用途的旧依赖退出。
- 受影响链路：仅对变更涉及的模型配置、启用、员工调用、组织撤权、中断与清理补验。S02、L12/L13、A09 及独立 Key 诊断不列为本期前置；已有代码对延期项的强依赖须在实际负责项解除并验证，不能只改文档。

复用现有测试、脚本和报告；已覆盖且适用的证据直接引用，新增、变更及缺口按影响补验，不重复执行整链。K/H、PF、L11 已完成证据保留原范围，不因本次清单调整重新打开。按 L23 分别记录开发交付、本机验收和正式验收，列明实际通过、失败、未测及真实供应商费用、原生预算、许可和部署等外部条件；未测不记通过，正式条件不推翻已证明阶段。

**当前状态（2026-10-30）：清单已调整，尚未完成验收。** S01 仅有原费用解耦局部证据，原生基础检查与相关接线、S03/S04 迁移及其联验仍待完成；本次文档更新不表示实现或验收通过。

## 5 模块落点和复用改动

| 现有位置 | 处理方式 |
| --- | --- |
| `enterprise/EnterpriseStore`、sessions/filter、组织/命令/审计 | 保留业务职责、用途认证、同号恢复与当前权限 |
| `enterprise/model/` 与 `integration/` | 保留业务草稿/版本/预览/operation 及原生资源/API 薄适配；旧包协调器已删除 |
| `enterprise/credential/` | 原生凭据意图/发送占用、引用、脱敏观测和原操作核对；旧卷/孤儿恢复已删除 |
| `enterprise/gateway/` | 本期保留业务准入、原生 hold、所属结果和可核验来源；正文/容量及新采集延后；旧 GatewayPricing、GatewayProviderUsage 和金额账本实现已删除 |
| `enterprise/execution/` | 保留桌面身份、实例持有、任务代次、资格及受控 Key 交付；不计价 |
| `management/frontend/src/pages/admin/ai-catalog/`、API/types | 保留 `/admin/models` 页面，新增来源/差异/原生恢复显示，秘密输入受控清除 |
| Main/shared/preload 与 AI-free client | 保留 app-server 基座与白名单；禁止直调模型或修改 app-server |
| 企业 migrations、测试与 gateway 部署 | 新增迁移/目标企业版隔离与正式授权证据分别记录；旧文件/报告保留，本次不升级部署 |

路径均为职责范围，具体源码清单见旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。进入代码开发时按 [管理端边界](../../management/AGENTS.md)读取指定 ruoyi 技能；本文不创建任何实现。

## 6 环境与配置交接清单

| 编号 | 必须提供的配置或证据 | 缺失时行为 |
| --- | --- | --- |
| E01 | 隔离企业 PG/Redis、LiteLLM DB/Redis、迁移基线和备份来源 | 不碰现有库，不声称真实验收 |
| E02 | 通用 command/指纹的历史 keyId/规范化/轮换；原意图与发送/取消 CAS | 不重做旧命令，缺原核验密钥仍拒绝历史核验；新秘密不依赖专用同值 HMAC，UNKNOWN 不以重提绕过 |
| E03 | LiteLLM DB credential 加密、稳定 salt 与恢复证据 | 不双写、不恢复旧卷迁移；原生 credential 未核实则阻断 |
| E04 | 独立服务身份/信任根、管理与模型网络面、固定允许字段 | 失败不退 Web，不暴露 master key |
| E05 | 固定 core 1.106.0 + enterprise 0.1.76 镜像/源码/配置、实际授权就绪及薄适配版本 | 开发 mock、旧 OSS 与正式有效授权结果分列；生产使用按有效企业许可执行 |
| E06 | 实际原生加载/缓存重载、部署/进程采用、固定本地成本目录及有效成本快照、必要多副本证据 | DB 成功/唯一 deployment 不证明采用或价格冻结；刷新/重启改变旧成本则阻断 |
| E07 | 受支持 Provider/profile/出口、模型/成本/能力和完整运行输入输出限制 | 草稿如实显示缺项，未知成本不按零上线 |
| E08 | 官方人民币价格、原生费用采用和已确认五项规则；受限付费验收单独核对累计费用控制 | 产品估算无普遍保守保证；独立资格/未决依赖仍拒绝，付费验收累计 CNY 1.00 不重置，当前实际 0 次/CNY 0.00 |
| E09 | Organization/User/全祖先 Tags 联合约束、Team/Key 归属、显式月度周期、特殊值/缓存/coordination Redis 故障及 EB01–EB06；正文容量/归档留后续，不计本期 | 不签漏祖先 Key，企业必填、零值未决不透传，REMOVE 不重建主体；不自建金额账本，不承诺实际费用零超额 |
| E10 | suite/runtime、功能输入/变更分类、执行与引用计划、实际次数/期限及独立运行资格来源 | 首次/影响不明完整套件；不伪造引用通过、不以 HTTP 替代；付费验收独立资格不放宽 |
| E11 | 真实 Electron 创建前 bootstrap、auth.command 来源/任务隔离/缓存轮换、全入口 Key 采用、thread/turn/401/撤销/恢复 | 缺真实采用、认证失败终止/零重发或单次发送证据，不关闭 X03/T13 或对应资格门禁 |
| E12 | 迁移/备份恢复、生产容量/HTTPS/告警与未决差异记录 | 只报告实际范围，文档交付不关闭生产门禁 |

值保存在受控配置与报告，能力接口仅返回脱敏版本/上限/阻塞原因。责任归对应后端/网关/桌面/部署任务，未确定环境值不虚构。G01–G07 与 [D02 差异](litellm-integration-architecture-history-20261030.md#123-原生能力与产品规则差异)继续单独跟踪。

## 7 验收夹具和交付核对

| 编号 | 当前必须覆盖的事实 | 任务 |
| --- | --- | --- |
| F01 空实例/表单 | 真实业务草稿、原生来源/缺项、分页与表单；无模型不假造可用 | T04/T07/T12 |
| F02 身份/组织 | Web/桌面/服务身份互斥、D01 祖先交集、组织移动/失权/默认 | T05/X03 |
| F03 命令/旧密钥 | 通用签名/历史密钥核验、旧回执不变、新秘密合同同号拒绝再输入与 GET 查回；退出专用恢复依赖不误删其他用途 | T02/T03/T06/T08/T12/S03 |
| F04 原生秘密恢复 | NOT_STARTED 丢内存、取消/发送并发及回执未知；取消确认后新号/新候选提交；SEND_CLAIMED/404 不重发、不借新意图绕过；失权/输入清除、DB+salt/引用/KEEP 边界 | T03/T06/T08/T12/S03 |
| F05 诊断/预算费用 | 各层正值/零/null/REMOVE/耗尽及并发共享、缓存/周期故障、两价并存/目录刷新/重启/迟到成本身份、实际 native 子项 | X01/X02/T08/T09 |
| F06 原生 API 发布故障 | create/query/reload 实际采用、崩溃/丢响应/部分采用、失权/停用；不切未确认指针 | T08/T10/T12 |
| F07 换密恢复 | 独立诊断不开放员工，Provider guard、模型逐个激活与并发换密 | T06/T09/T10 |
| F08 延迟删除 | 最新引用、旧清理遇回退、同名新资源、在途/未知与共享 Gateway 保护 | T08/T11 |
| F09 员工全链 | 当前 Electron 创建前可信配置/auth.command 来源与多任务隔离、缓存/Key 轮换、真实 task/turn、认证异常终止且无重发、可得原生费用来源、撤销无新请求；正文与完整采集延后 | X03/T13 |

F05 逐项记录 D02-GAP-01～06：五项已确认产品规则与有界周期/缓存证据按架构 12.3 验收，企业/祖先额度按 EB01–EB06 跟踪接入验收，历史成本冻结继续按 D02-GAP-03 跟踪。新增人民币价格采用、Organization/Tag 显式周期与 null→LIMIT/REMOVE、可信全路径 Key、组织变更、原生广播失败/断连/多 worker 与升级复测；不靠旧 Java 测试证明新行为。产品估算不保证保守上界，独立付费验收累计费用控制和运行资格未满足前仍不执行付费调用。

本次只交付设计与合同一致性；所有代码迁移、运行与全链通过状态由新实施证据确认。历史接续记录在下方保留，其已验证含义仅限原实现与当时范围。

管理前端按[MF01–MF13/V01–V06 分期](litellm-management-frontend-design-history-20261030.md#9-待验证验收与开发顺序)交付：本期验人民币价格、多层预算、可得原生统计/日志、现有业务来源与 Key、逐路径权限及缺口状态；MF09 整项及完整事件采集依赖部分延后，不作为本期失败或通过项。本期已开放能力须有真实 API/浏览器证据。本次静态对照不将任何 MF/V 项记作运行通过；历史原生/Java 局部报告维持原范围。

## 历史实施接续（保留原文，不作为新方案通过依据）

以下记录对应变更前的实现和当时验收范围。涉及 Java 计价/金额账本、秘密卷、配置包及容器协调的内容仅供兼容与迁移追溯；后续目标以本文上方原生方案为准。原签名、业务身份、正文和已授权历史操作仍按各自原合同核对。

## 2026-10-13 任务限额合同接续

V034 已实现 TASK_LIMITS_V1 的三个服务端冻结正整数、独立 PG 摘要、原 task 当前指针和原 attempt 调用占用。缺配置或旧历史缺计数不产生默认许可/零值；新会话、部署值变化、UNKNOWN、取消和结算不重置累计次数。所有未知已消费调用保留失败额度，task 关闭及活动时间上界耗尽均阻止原 HELD 派发。原 request/attempt/预算/正文和调用占用共同提交及回滚，数据库保护覆盖历史不可改绑及来源完整性。

11 项相关单元、分批 152 项真实集成，以及实际 Electron/native/PG 和生产 Main/后台互操作两项用例通过；末轮改动范围独立复跑 43 项。见 [限额报告](../../management/testing/results/x01-task-execution-limits-20261013.json) 与 [固定合同](litellm-execution-proof-v1-history.md#task_limits_v1任务冻结限额与原调用记录)。当前计时是保守上界，原生区间关闭、下一代次/thread 恢复、正向资格、凭据采用与 Provider 派发均未关闭门槛；内部 fixture 不替代全链验收。T08–T13、X01–X03 继续按原条件推进，付费调用/费用为零，上限 CNY 1.00 不重置。

### 2026-10-13 提交时 owner 来源核对

V035 增加 owner/request 的延迟来源约束和统一原实例→控制→task 锁顺序；READ COMMITTED 防止等待后沿用旧快照。缺限额且有执行历史的 Desktop owner 不能提交，已配置的执行历史仍须属于原 task/thread；旧不一致历史要求核对，迁移失败原样回滚，元数据缺配置不受错误放行或补零。原 V001–V034 保留。

11 项相关单元、167 项不同真实集成与两项当前端到端通过；其中真实 Electron/native 与 Node/Main 互操作分别记录，后者不替代原生验收。290 项源码/构建一致，33 个 Java 容器和两个隔离项目无残留；首两轮夹具失败保留并修复复跑。见 [提交来源报告](../../management/testing/results/x01-task-execution-commit-sources-20261013.json)。未授独立资格、正向 PREPARED、Key 采用或 dispatch，未升级现有部署；T08–T13、X01–X03/Goal 仍开放，累计调用/费用为 0，CNY 1.00 上限不重置。

### 2026-10-14 首次 PREPARED 的提交合同

V036 的生产首次准备拥有者已接入原签名事务：独立资格及当前模型选择/策略/价格/能力和原限额核对后，原挑战、版本、generation/binding/lease/ISSUING 凭据意图、计时/指针/资源引用、原回执与审计原子提交。来源或晚期回执失败整体回滚；PG 组件核对实际锁等待、升级和晚期 DDL 回滚，Main 严格私存原回执且只给 Renderer 返回无执行权限的状态。原 PREPARED 仍禁止 turn 写入、激活/关闭、续租和 attempt 预留。完整合同见 [持有与控制协议](litellm-execution-proof-v1-history.md#v036首次-prepared-事务与原准备回执)。

当前 13 项不同 Java 单元、176 项不同真实集成、Desktop 2836 项及 44/10/23 项附加基线通过，Desktop 保留原有 3 项跳过；类型、lint、构建和两项实际端到端通过。真实 Electron/native/系统 safeStorage 验证当前默认拒绝；Node/Main 互操作单独记录，组件 PREPARED 不授资格。295 项源码/构建一致，33 个 Java 容器与两个项目无残留，完整成功及失败证据见 [本批报告](../../management/testing/results/x03-generation-preparation-20261014.json)。独立资格与完整费用上界仍缺，正向签名准备/原生采用、绑定、dispatch、检查/激活/恢复/退役和全链均未验收；累计 Provider 调用/费用为 0，原 CNY 1.00 上限不重置，T08–T13、X01–X03/Goal 保持开放。

### 2026-10-14 准备凭据的当前来源合同

V037 为内部发行/领取原语增加准备阶段来源核对；原 PREPARED/PENDING 可以领取原有限 Key，binding 不随 Key ACTIVE 激活。写入及提交时必须保持原账号/会话/实例、资格期限、策略/目录/价格/映射、原限额/活动上界/指针和原 LIVE sequence=1 lease；退出、账号或目录变化、原期限耗尽均拒绝继续领取。撤销和清理允许在来源失效后完成，Key 删除不代表原生停止。最初 lease 创建早于最终回执，原 V036 延迟约束仍要求首次准备整体提交完整回执及未发送的 ISSUING 意图。完整合同见 [准备凭据协议](litellm-execution-proof-v1-history.md#v037准备阶段的一次性凭据领取)。

本批 13 项不同 Java 单元、216 项不同真实集成和当前构建的两项实际端到端通过，无跳过；晚期账号版本变化使事务回滚且实际 create 请求为 0。真实 Electron/native 只验收默认拒绝与归属/恢复，Node/Main 不替代 native；PG 组件不授独立资格。严格 E2E 类型及 fixture lint 通过，298 项源码/构建一致，49 个测试容器及两个隔离项目无残留。原失败、源码、XML/JAR 和日志见 旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。公开签名凭据拥有者、真实采用/turn/binding、一次性 dispatch 与 A04 后续任务仍开放；费用 0，原 CNY 1.00 上限不重置，Goal 未完成。

### 2026-10-14 原准备凭据的签名控制合同

V038 固定 ISSUE/CLAIM 的原方法、路径、规范正文摘要、nonce、期限、enterprise/session/instance/fingerprint、challenge/operation；action 与原 preparationOperationId 不可互换。挑战消费、原 ACCEPTED/REJECTED 结果及审计同事务；丢结果只查询原 metadata。拒绝、并发与审计回滚真实 HTTP 验证，数据库禁止消费无回执、延长期限、更换意图及跨控制命名空间。独立资格重验不读取 Main 自报或 PG fixture 放行，原运行配置不代表资格。完整规则见 [签名凭据协议](litellm-execution-proof-v1-history.md#v038公开签名凭据控制与一次性交付)。

本批 17 项不同 Java 单元、227 项不同真实集成通过，无跳过；严格 E2E 类型和修改夹具 lint 通过。当前 V038/JAR 的真实 Electron/native/系统 safeStorage 与生产 Main/真实后台 Node 各 1 项通过，仅验收默认资格拒绝、原 owner/限额及退出和重启，Node 不替代 native。307 项源码/构建哈希一致，53 个明确 Java 测试容器及两个实际项目独立确认无残留。 实际启用的配置工厂与独立 Redis/固定 HTTPS LiteLLM 已作为内部组件验证；有资格的公开领取 HTTP、Main 采用与原生执行正向链尚未验收，组件不替代独立资格。原失败和检查证据见 [本批报告](../../management/testing/results/x03-signed-native-credential-control-20261014.json)。独立可信资格来源仍暂无，生产保持默认拒绝；原生 Main 凭据采用、可信 turn/binding、一次性 dispatch、权威关闭/恢复，以及诊断、激活、退役、页面和全链仍按完成条件开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整费用上界未合格；现有部署不升级、不自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 ISSUE 控制合同

新增 Main 专有凭据 proof schema，规范正文/固定签名合同与 V038 Java/PG 原向量一致；意图、动作、路径、enterprise/session/instance/fingerprint、原准备、摘要与期限逐项核对。控制回执严格拒绝 Key、未知字段、越权执行状态、错配来源及错误状态码。safeStorage owner 索引新增有界 credentialOperations；原意图和首次控制回执不能更改或删除，原 task/generation/credential 操作共用唯一命名空间。受控 preload/IPC 拒绝 renderer 提供原准备、版本、实例、签名、动作或 Key。ACCEPTED 只代表原后台授权记录，不是当前 Key、native 采用或执行许可。见 [Main ISSUE 协议](litellm-execution-proof-v1-history.md#main原issue与私有恢复)。

本轮定向单元 69 项通过；桌面全量 2849 项通过、3 项既有跳过，release/reference/native verifier 原检查均通过。Main/Renderer 类型、严格 E2E 类型、lint 和桌面构建通过；当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 各 1 项通过，两个实际 Compose 项目独立确认无残留。309 项源码/构建哈希一致。 本轮真实 Main 签名在真实后台被独立资格拒绝并持久回执，丢响应和退出后的原结果只读恢复通过；真实 Electron 验证无 PREPARED 来源和注入字段在发送前拒绝。见 [阶段报告](../../management/testing/results/x03-main-credential-issue-control-20261014.json)。独立可信资格来源仍暂无，生产保持默认拒绝；本轮未发送 CLAIM、未领取或采用 Key、未创建 turn 或授 dispatch。原生采用、可信 turn/binding、一次性派发、原授权与发送间崩溃恢复、权威关闭及下一代次恢复，诊断、激活、退役、页面和完整正向验收仍开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 CLAIM 私有接收与零 turn 采用边界

Main 新增原 CLAIM 的私有签名发送和一次性 byte 接收层。原意图先交给保存回调，调用者仍须接入原持久拥有者，挑战沿 V038 固定 profile/action/path/source/hash/期限核对；一次签名 POST 之后，拒绝、丢响应、解析或本地消费失败只 GET 原 metadata，不重发签名或材料回调。当前尚未把 CLAIM 接入 owner 持久记录或 Renderer 入口，回调消费只说明本地 byte 消费，不证明 app-server 采用、资格、turn 或 dispatch；后续仍须连接原持久恢复及明确撤销/清理拥有者。

材料最多使用 4 KiB 缓冲；只有通过字段白名单和字节语法的非秘密 prefix 才进入 JSON.parse。原 operation、固定 no-store/no-cache/nosniff、严格 schema、UUID、19–259 字节 ASCII sk-、SHA-256 指纹和原生 300 秒期限逐项检查，未知/重复/转义字段拒绝。原准备/session/proof 权限期限单独控制接收和回调，Key 自身较晚的到期时间不能延长原权限。每个 stream chunk、完整材料缓冲及回调视图随后清零；退出、阻塞 stream、材料或权限过期、回调失败不能返回成功，不能把临时材料加入普通结果、日志或 Renderer。

当前生产 Main `EnterpriseNativeThreadHost` 与锁定 binary 的真实零 turn 探测确认：原 thread 在同一物理 host generation 中可 read，但普通 resume、更换 Provider 的 resume、unsubscribe 后的 resume 均返回 -32600/no rollout found；settings/update 返回成功响应，其生成协议仅支持模型等设置，不含 Provider/config 切换。不能通过假历史、额外 turn、重建原 thread 或改 app-server 掩盖这一边界。后续受控网关与凭据命令必须在创建 thread 前配置；现有目录/host 尚无可信配置和可认证的凭据通道，暂不消费真实 Key。该探测只观察锁定版本协议，不证明任何 Provider HTTP 或正向采用。

定向单元 97 项、Main/Renderer 类型、严格 E2E 与探测类型、完整 lint（0 error、584 项既有 warning）、桌面构建通过。当前构建的真实 Electron/native/系统 safeStorage 与 Main/真实 Java/PG/Redis 两项 E2E 通过；新增实际 CLAIM 签名默认资格拒绝、持久原结果、丢回应 GET-only、退出丢弃和本人新会话只读 metadata，材料回调为 0。两个实际 Compose 项目和临时探测 profile 已独立确认无残留。材料正向 byte 测试仅为单元中的合成材料，不替代可信资格、公开正向领取或 native 验收。原失败、冻结源码及完整回归结果见 [本轮 CLAIM 接收与协议边界报告](../../management/testing/results/x03-main-credential-claim-receiver-20261014.json)。

本轮完整桌面回归随后通过 2882 项测试，保留 3 项既有跳过；原 release/reference/native verifier 分别通过 44/10/23 项。官方生成协议一致性、生产 runtime 边界扫描与锁定 app-server 的无凭据真实合同检查通过。311 项源码/构建哈希及 18 项源码快照一致，其中本轮保存 6 项变动快照；Java V038 测试 JAR、已部署 JAR 和锁定 native 均未改。此前 227 项真实 Java 集成仅为历史覆盖，不计作本轮新运行。

独立可信资格来源仍暂无，生产默认拒绝；Main 原领取的持久恢复、可信 bootstrap/原生采用、turn/binding、一次性派发、原授权与发送间恢复、权威关闭/下一代次、诊断/激活/退役/页面及全链仍开放。累计付费调用 0、费用 CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 CLAIM 持久记录与只读状态恢复

Main 原 CLAIM 现已接入加密 thread owner：发送前保存 UNCONFIRMED 原意图，材料交付前保存原 ACCEPTED 回执和 CONSUMING，回调完成后保存 CONSUMED；消费状态单向推进，原意图/回执不可替换，Key 不持久化。CONSUMED 只表示 Main 私有接收回调完成，不授运行资格、采用或 dispatch。落盘失败、失去回应、退出、原租约到期和崩溃遗留均保留 CLEANUP_REQUIRED，尚未实现真实网关撤销确认。私有 recipient 必须先确认受控 native 通道就绪，当前 Main 尚无生产 adapter，因此不会消费真实 Key。

新增受控 credentialStatus 只接受原 requestId/clientTaskId；本人当前正常会话只 GET 原 ISSUE/CLAIM 元数据，未知/外人操作拒绝，原 native history 缺失也不能重建 thread 或重复材料。领取保持 Main 私有，preload/IPC 无 CLAIM 入口。新会话可查询原结果，不能迁移原 session/instance 领取权。回执比较规范化字段顺序；新 CLAIM 必须先保存无回执的原意图，状态不可回退。

本轮针对性单元 122 项、桌面全量 2902 项通过，保留 3 项既有跳过。Main/Renderer 类型、严格 E2E 类型、lint（0 error、584 项既有 warning）、构建、协议与 runtime 边界检查通过。当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 两项 E2E 通过；两个项目独立确认无资源残留。新 journal 正向消费与故障恢复测试使用明确的组件夹具，不替代独立资格、真实 gateway/native 正向验收。原失败、修复、冻结源码和验收边界见 [本轮 CLAIM 持久恢复报告](../../management/testing/results/x03-main-credential-claim-journal-20261014.json)。

独立可信资格来源仍暂无，生产默认拒绝；原 native 创建前的可信网关/凭据命令、实际采用与撤销/清理确认、turn/binding、一次性 dispatch、关闭及下一代恢复、诊断/激活/退役/页面及全链仍待完成。Java 源码和 V038/已部署 JAR 未改，此前 227 项 Java 集成仅为历史结果。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级部署、未自动暂存/提交，T08–T13、X01–X03 和 Goal 未完成。

## 2026-10-14：原凭据签名清理控制（V039，当前范围已验证）

新增独立 `DESKTOP_CREDENTIAL_CLEANUP_V1` 合约。清理签名只绑定本人 task 与原 ISSUE/CLAIM operation，后台从不可变原接受回执解析目标；PG 撤销、交付失效、签名消费、清理回执及元数据审计同事务提交。旧资格/租约或原会话失效后，当前合法拥有者仍可撤销，清理不授领取、采用、运行或 dispatch 权限。尚未发送的原意图可确认无需外部 Key 清理；已发送/结果未知的 Key 保持 PENDING，只有原 Key 摘要核对及实际删除才能确认。

Main 持久保存原清理意图，响应丢失与原请求重试仅查询原结果，新合法会话可读取历史元数据。首个回执不可变，后续网关清理观察只能向确认推进；preload 仅接受本地原 credential request ID，拒绝裸 credential/delivery ID、Key、执行实例或权限注入。网关 CONFIRMED 不证明本地原生材料销毁，也不关闭 binding/账务时钟，本地 CLAIM 继续保留 CLEANUP_REQUIRED。修复接受路径普通审计误含通用 credential 对象的问题，使用固定元数据投影，保留原审计禁止凭据对象的约束。

本批当前源码验证通过：Java 21 项单元及 114 项真实集成；Main 107 项定向单元；Desktop 全量 2,916 项通过、3 项原有跳过；类型、lint（0 错误、584 项既有警告）、生产构建及协议检查通过；发布/参考/原生边界脚本分别 44/10/23 项通过；当前真实 Electron/native 与 Node 中生产 Main 类对真实后台的两项端到端测试通过。原全量并发运行的历史 App 用例 5 秒超时日志保留，App 文件单独 125 项及全量双 worker 复跑均通过，未改断言或超时。14 个 Java 测试容器及两个 E2E 项目的容器/网络/卷均已逐项确认删除。结果及失败修复记录见 [Main 原凭据清理阶段报告](../../management/testing/results/x03-main-credential-cleanup-control-20261014.json)。真实 HTTP 的正向清理使用明确标注的内部 PG 准备来源夹具；固定 LiteLLM 的实际原 Key 清理采用隔离离线配置，这些不能替代可信资格或 Electron/native 推理采用验收。可信资格来源仍暂无，生产默认拒绝；原 native 创建前的可信 bootstrap/原生采用、一次性 dispatch、关闭/恢复、资源引用、诊断/激活/退役/页面及全链仍待完成。累计付费调用 0、CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级部署、未自动暂存/提交，T08–T13、X01–X03 和 Goal 未完成。

## 2026-10-14：T08 实际宿主执行端崩溃恢复（当前范围已验证）

新增仅测试用的子 JVM，运行生产 DockerPackageLoader、真实 PG 权威及 Docker。实际 create/start 已成功但 CLI 回执被扣留时终止宿主 JVM；较高 fence 从原容器收敛，原 start 时间保持，实际动作各只有一次。另一场景在 CLI 尚未转发 create 时终止宿主，等待真实 PG 时钟使租约过期；原未决意图拒绝缺失证明和另一副本新增动作，保留资源及引用，迟到的原 CLI 实际创建后按原 ID 收敛。该场景不证明 daemon 内部已受理但未决的写入。

当前冻结代码定向验证 4 项单元、3 项真实集成通过；随后完整相关回归 10 项单元、17 项真实集成全部通过，无失败、错误或跳过，保留原九项物理加载断言。14 个当批测试容器及两类测试网络均已确认无遗留。仅两份 Java 测试源码新增/修改，生产源码、当前构建 JAR 和旧部署 JAR 哈希未变，测试子 JVM 类不进入生产 JAR。报告见 旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。

完整 T08 仍未验收：观察器崩溃、daemon 内部未决写入、工作者续租/长期过期、旧代理业务退役、实际在途排空及最终引用释放仍待补齐。内部测试证书不代替独立可信运行资格；该来源仍暂无，原 native 创建前的可信 bootstrap、采用与一次性 dispatch 及 T09–T13/X01–X03 全链仍未完成。累计付费调用 0、费用 CNY 0.00、原上限 CNY 1.00 不重置；完整在线费用上界尚未合格，本轮未读取 Provider 配置。未升级部署、未暂存或提交，Goal 保持 active。

## 2026-10-14：T08 历史旧代理条件删除（当前范围已验证）

D10 现支持有不可变历史登记及执行器归属的非当前、无模型秘密绑定代理。授权和副作用前重验当前租约、原资源与非当前身份；全部 LIVE/UNKNOWN 引用须由所属权威另行结清，删除入口不自动释放候选引用。当前代理继续受 V022 PG 约束保护。主机沿用同环境互斥与 create/start 未决核对，核对精确原 containerId、固定脚本/image/env/mount/network 后仅删除已停止的容器，不 stop/kill/force。原删除意图和缺失事实持久化后才清理该代理控制材料并确认资源；回执未知时保留材料和原步骤，较高 fence 只核对原 ID。节点删除行为保留。

首轮 4 项单元、2 项真实集成中 1 项失败，修复新增用例对 Spring 延迟提交异常的错误预期；第二轮 4 项单元、1 项集成失败，修复新增用例对现有执行器冲突错误码的错误预期，补充原容器仍已停止的断言。第三轮完整相关回归的 HTTP 套件发现跨用例 PG reset 与宿主目录不一致：前一用例已将宿主 fence 提高，后一用例重置 PG 却复用该目录，生产按较低 fence 正确拒绝。修复只同步重置测试所属目录，并先确认无所属容器残留，用例内 fence 及生产规则不改。三轮失败日志/XML/冻结源码保留；随后第四轮全部 7 项 HTTP 用例通过。最终当前代码相关验证为 10 项单元、55 项真实集成无失败、错误或跳过：单元、物理加载、资源权威及接收集合取本轮第三轮的通过结果，HTTP 取第四轮完整复跑；对应未修改代码哈希重新核对，不以第三轮失败构建冒充通过。实际旧代理 rm、回执丢失/原步骤高 fence 恢复、当前代理保护、UNKNOWN 引用阻断、错误执行器、未登记历史和脚本篡改拒绝、运行中替代代理保留均已核对。证据见 旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。

候选引用由明确标注的内部夹具结清，停止旧代理也是本轮物理删除前置条件；这不证明 T11 真实请求/代次/UNKNOWN 业务排空或旧代理完整退役。测试资源逐项确认已回收，旧部署 JAR 未改，未升级部署、未暂存或提交；Desktop/client 无代码改动，本轮未重复其检查。独立可信资格仍暂无，原 native bootstrap/采用、一次性 dispatch、诊断/激活/恢复/页面及 T08–T13/X01–X03 全链仍未完成。新增付费调用 0，累计 0、CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格，Goal 保持 active。


### 原生凭据输入页面阶段补充（2026-10-15）

P08/O08 页面使用独立秘密输入合同与命令控制器；不能复用旧 useCommand 的原闭包重试。能力接口仅描述本地配置，原生执行 backend 与 originCommandId 由操作详情给出。验证包含一次提交、发送后立即清空、404 只查回、409 重新输入、O08 新编号/旧意图以及最新版本变化不发送；浏览器正向写入使用明确标注的响应夹具，真实 PG 命令和固定原生 HTTP 分别由各自集成测试验证，不能合称完整端到端授权验收。采用/引用核查和 P09 保持未完成。

### 2026-10-16：原生实际成本采样接入（部分完成）

新增固定 C 本地目录的 146 个价格字段及内容身份清单、严格只读成本适配器、V046 不可变样本和 M10 安全观察字段。worker 通过前后目录身份及原 deployment 取样，把实际费率/声明目录不符、继承费项未解决与人民币来源未核验分开返回；失败重查不能沿用旧结果，取消竞态和一次发送语义保留。三个 GET 无进程身份，只能标注 MANAGEMENT_CHANNEL_SAMPLE，currencyEvidence/freezeState 始终 UNVERIFIED；未知费项不补零、不增加 Java 计价公式。不改固定 reference 或授权检查；有效授权企业验收、完整 CNY 来源/全服务成本冻结/采用及后续 T08–T13/X01–X03 仍待完成。


开发运行时的刷新探测暴露了额外缺口：重载成本目录后，原 deployment 的实际成本入口可能不可读。测试按真实响应记录 `MATCHED_MANAGEMENT_SAMPLE` 或 `UNAVAILABLE_QUALIFICATION_REFUSED`；可读时必须与原完整价格摘要一致，不可读时必须拒绝资格。隔离进程重启后再次进行相同探测。此类探测通过只表示实际结果被如实保留且缺失时拒绝，不能计为成本冻结验收通过；当前依赖层非精确目标发行环境，也不能据此认定目标正式运行时已通过或已修复。原币种、全服务采用和冻结门禁继续保留。


本轮最终选定 147 项相关 Java 检查通过（37 项单元、110 项真实 TLS/PG/HTTP 合同及开发探测），前端 lint/应用类型、测试类型和生产构建通过；此前失败及夹具修正记录保留。合同检查通过不等于冻结资格通过：最终探测确认 Docker 重启重新分配了宿主动态端口，刷新地址并重建 TLS 后管理通道正常，两个原价格版本摘要相同；目录重载前后两次均出现原 deployment 成本入口不可读，适配器正确拒绝新资格。旧端口造成的“重启未恢复”结果不作为运行时失败证据。`costFreezeAcceptance=NOT_PASSED`，CNY 来源/全服务采用未核验，模型保持未启用。固定参考和授权校验未改，付费推理仍为 0、CNY0.00；完整目标继续开放。证据见 [本轮成本观察报告](../../management/testing/results/litellm-native-v1-cost-observation-20261016.json)。


### 2026-10-16：空 Router 的成本回放诊断与独立补丁（仍部分完成）

固定 C 的 ProxyConfig 在空列表时省略 Router 的 model_list 参数；Router 只在参数非 null 时登记活跃集合。离线三种构造对照和真实 HTTP 证明：默认空启动后 DB 增加的模型仍在服务列表，但目录重载会丢失其成本项。新增 [cost-replay-v1 集成补丁](../../management/litellm-runtime/cost-replay-v1/README.md)，只把原 WeakSet 登记移到列表分支之后；源/补丁/结果 SHA256 锁定，拒绝修改 Git 工作树、源漂移和补丁漂移。固定 reference 与原镜像保持；显式构建另一标签，不升级既有部署、不改变授权校验或价格算法。

补丁版真实 HTTPS/PostgreSQL 验证中，两个独立价格在重载、重启、再次重载后均与原完整价格摘要相同，原生删除后重载不恢复旧成本；无授权 Organization 403 继续成立。24 项成本/模型单元检查、补丁版 5 项及未修改原版对照 5 项源码 HTTP 合同均通过（29 个不同 Java 用例、34 次模式执行）；原版对照仍如实记录重载后拒绝资格，不代表冻结通过。离线另覆盖三种初始化的删除/discard 回放边界，以及五项补丁应用保护。

这是带显式本地变更的开发依赖环境证据。完整目标依赖/Rust、有效授权 EB01–EB06、人民币完整费用来源、各服务实例身份/集合/采用/切换及迟到费用仍未核验；currencyEvidence/freezeState 保持 UNVERIFIED，模型未激活，不能宣称 T08/X01 或成本冻结验收通过。其后继续 Org/全部祖先 Tag/Budget/User/直接部门 Team/Key、可信 Main/client/真实 app-server 链、诊断/激活/安全退役/页面及 T13。证据见 [成本回放阶段报告](../../management/testing/results/litellm-native-v1-cost-replay-20261016.json)。


### 2026-10-16：精确目标运行时构建入口（构建中，未验收）

新增 [原生目标运行时构建](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/README.md#固定参考运行时)，从干净固定提交导出源码，安装 core 1.106.0 / enterprise 0.1.76 / extras 0.4.108 的实际 wheel，冻结 Python/Cargo 锁并要求 Rust 1.98.0。独立 profile 和镜像标签记录 cost-replay-v1 补丁；校验实际包版本、导入位置、已编译桥、目录/schema/Prisma 引擎及镜像内清单。真实接口测试新增显式目标模式、Rust 函数调用和重启断言，默认源码夹具不静默替代目标镜像。

构建/校验脚本语法、10 项固定源哈希与增强后的 Java 测试编译通过；原源码夹具的 5 项 HTTPS/PG 合同回归通过，原无授权 Organization 403 及价格重载/重启/删除断言保持。本次补充时完整目标镜像仍在下载系统包，尚无镜像摘要、Rust 编译或目标 HTTP 通过证据；不得将源码回归算作目标运行时验收。首次外部 Dockerfile frontend 网络失败已记录，改用内置 BuildKit frontend，依赖和版本锁不放宽。后续状态以 [目标运行时阶段报告](../../management/testing/results/litellm-native-v1-target-runtime-20261016.json) 更新为准。

本轮测试的 3 个容器、1 个卷和 1 个网络已逐项核对清理；构建任务继续运行。参考源和授权校验保持，原 417 项暂存字节不变，未部署、暂存或提交；累计付费调用 0 / CNY0.00，原 CNY1.00 上限不重置。正式有效授权、完整 CNY 费用与服务集合采用、T08–T13/X01–X03 和 Goal 均未完成。


### 2026-10-16：原生模型与价格只读页面（部分完成）

模型详情新增“LiteLLM 映射”和“LiteLLM 价格”，以显式 LITELLM_NATIVE_V1 头接入 M05/M06/M09/M10。页面展示原生凭据来源、固定映射、CNY 声明与依据、管理通道成本样本，保留费率字符串和嵌套原生值；声明匹配、实际币种、费用冻结和全部服务采用分开显示，未知费项不补零。503 保留原记录及错误，切换版本移除旧样本；原生错误不回落旧合同。M07/M11 输入页面仍待完成。

3 项浏览器检查通过：1 项真实后端/PG 原生空查询、1 项明确标注的目录响应展示夹具、1 项历史模型/价格正向回归。展示夹具验证精确字符串、嵌套价格值、未核验状态及失败保留；不等于原生公共 HTTP 正向写入或全链验收。前端 lint/应用类型、测试类型、测试 lint 和生产构建通过。5 个容器、2 个卷、1 个网络的捕获标识及本次运行/Compose 标签库存均核对为空；容器/网络只捕获短 ID，不宣称完整 ID 生命周期审计。参考源、授权检查、417 项暂存内容保持，付费推理 0 / CNY0.00，原累计 CNY1.00 上限不变。

实际目标镜像、有效授权预算、完整 CNY 成本及服务集合采用、原生输入/激活/引用退役、可信 Main/client/真实 app-server 和 T13 继续开放。证据见 [原生模型只读页面阶段报告](../../management/testing/results/litellm-native-v1-model-read-ui-20261016.json)。


### 2026-10-16：目标运行时工具链固定修正（仍未验收）

构建实测确认 Wolfi 的通用 rust 包选择 1.99.0，与固定源码要求的 1.98.0 不符，已仅取消该次构建。改为 Rust 官方 1.98.0 发布清单中按架构固定的 rustc/cargo/rust-std 压缩包及 SHA256，在安装 Python 依赖前核对实际编译器；不放宽源码、Python 或 Cargo 锁。清除构建专用 uv 缓存中的 litellm 项目 wheel，避免只改 Python Router 补丁时误用其他补丁状态的缓存。7 项离线清单/内容校验保护通过；新的镜像构建继续执行，未产生的镜像、编译与目标 HTTP 不计通过。后续以 [目标运行时阶段报告](../../management/testing/results/litellm-native-v1-target-runtime-20261016.json) 的时间点状态为准。


### 2026-10-16：原生 M07 映射输入与 P05 配置来源（部分完成）

P05 公共记录增加原凭据固定的 Provider 配置版本，读取持久化来源，不随当前配置变化，也不回传秘密或内容证明。模型详情增加 M07 原生映射草稿输入，使用显式原生合同；按同一配置筛选有原写入回执的凭据。切换 Provider/配置清除依赖选择；历史配置决定协议字段；原生凭据查询不回落历史卷。409 重读后保留非秘密输入并重新确认，未知结果查询原命令并仅以原编号/原内容显式重试。保存不注册、不启用模型，ACK 不代表全部服务采用。

前端 lint/应用类型、测试类型、测试 lint、生产构建及 7 项浏览器检查通过。浏览器包含 3 项真实原生空查询、3 项明确的状态/展示/命令响应夹具和 1 项历史模型价格正向回归；不宣称真实原生正向浏览器写入。PG/单元跨两次执行共 39 次、33 个去重场景的最终结果通过：首轮新增夹具错误使用不存在的列，保留失败记录，修正后两项配置来源/脱敏检查和 4 项单元重跑通过。两轮 PG 的各 2 个完整容器 ID 及各 1 个卷均已核对回收；浏览器 5 个完整容器 ID、2 个卷、1 个完整网络 ID 和本轮标签库存均核对为空。

M11 原生价格输入、真实正向公共 HTTP/浏览器写入、精确目标运行时、有效授权 EB01–EB06、完整 CNY 费用/全部服务采用、受信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放。固定参考源码、原授权校验及 417 项暂存内容保持；付费推理累计 0 / CNY0.00，原 CNY1.00 上限不变。证据见 [原生映射输入阶段报告](../../management/testing/results/litellm-native-v1-model-input-20261016.json)。


### 2026-10-16：原生 M11 三项价格候选输入（部分完成）

模型价格页增加显式 LITELLM_NATIVE_V1 / LITELLM_DB_API 候选输入，读取原生映射来源，仅允许资料齐全、有原凭据 ACK 来源且未退役的映射；ACK 不作为全部服务采用证明。输入、输出及缓存读取三项 CNY/token 单价按十进制字符串原文提交，缺项不补零，显式零价须提供依据。页面保存共同价格依据原文、采集时间、目录身份声明及最早可激活时间；目录身份仍为调用方声明，不能算实际目录或人民币计价证明。其他费项、分层和多模态价格尚不能在此登记，三项声明不能替代完整成本核验。

409 显式重读模型后保留输入并重新确认；未知结果冻结原内容，查询原命令并仅显式重试原编号/原内容。受理后进入原注册操作页面，仅显示 ACCEPTED，模型不会自动启用。前端 lint/应用类型、测试类型、测试 lint 和生产构建通过。浏览器跨两轮 8 次执行，7 个去重场景的最终结果通过：首轮 6 项通过，价格响应夹具在冲突重读后再次保存时等待超时，失败记录保留；补充按钮可用状态与请求数断言后，单独重跑该场景通过。浏览器包括 3 项真实原生空查询/输入门控、3 项明确的响应夹具和 1 项历史正向回归；其中新增价格夹具覆盖必填、零价依据、十进制原文、409 重读、未知结果恢复和仅受理状态，不等于真实原生公共 HTTP 或浏览器正向写入。两轮各 5 个完整容器 ID、各 2 个卷、各 1 个完整网络 ID 及本轮标签库存均核对回收。

真实原生正向公共 HTTP/浏览器写入、精确目标运行时、有效授权 EB01–EB06、完整 CNY 成本/冻结/全部服务采用、原生主体/Key、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放。固定参考源码、原授权校验及 417 项暂存字节保持；本轮无推理调用，累计付费推理 0 / CNY0.00，原 CNY1.00 上限不变。证据见 [原生价格输入阶段报告](../../management/testing/results/litellm-native-v1-price-input-20261016.json)。


### 2026-10-16：精确目标安装运行时与真实原生合同（部分完成）

Linux/amd64 目标镜像已构建，并按不可变镜像 ID 在禁网容器重复核对已安装 core 1.106.0、enterprise 0.1.76、extras 0.4.108、Rust 1.98.0 编译桥、200 项冻结依赖、Router 补丁身份、固定成本目录及离线 Prisma 引擎。镜像使用显式 daswork-router-cost-replay-v1 本地补丁，参考源仍为干净固定提交；不是未修改的上游镜像。此前最终清单校验失败已定位为 Python 元组写入 JSON 后变为数组：现生成 JSON 稳定的清单项，并在保存前检查往返类型；6 项离线检查确认版本、桥内容和依赖漂移仍拒绝，未放宽完整清单比较。原失败和诊断记录保留。

成品镜像的 5 项真实 LiteLLM HTTPS/PG 合同全部通过，包含实际 Rust gil_stats 调用、无授权 Organization 403、原生凭据脱敏/加密、Budget/User/Tag 周期与额度变更，以及业务/原生双库的凭据及 M07/M11 持久意图。两项候选成本在目录重载、进程重启及再次重载后保持匹配，删除后不复活。双库业务路径从领域服务进入，尚不能算 Spring 公共 HTTP/浏览器正向写入。禁网校验容器以及本次 Maven 捕获的完整容器、卷和网络标识均核对回收，不作全局清理。

这完成了所选安装运行时合同范围；实际人民币费用来源、完整费用冻结、全部服务采用及有效授权 EB01–EB06 仍未核验，currencyEvidence/freezeState 维持 UNVERIFIED，模型不授激活。其后继续原生公共写入、主体/Key 生产装配、可信 Main/client/真实 app-server、诊断/激活/退役及 T13。417 项暂存内容、固定参考和原授权校验保持；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变。证据见 [目标运行时阶段报告](../../management/testing/results/litellm-native-v1-target-runtime-20261016.json)及 [安装清单](../../management/testing/results/litellm-native-v1-installed-runtime-manifest-20261016.json)。


### 2026-10-16：管理端公共 HTTP 原生正向写入（部分完成）

新增 opt-in `NativeManagementPublicHttpIT`：真实 Spring 随机端口、setup/login 与 Redis 会话，经公共控制器的 P05 凭据、M07 映射和 M11 价格候选，连接已核验精确安装镜像的证书固定 HTTPS 管理通道；业务与原生数据库相互独立。测试显式要求并核对不可变镜像 ID，容器内严格安装清单通过。单项完整正向链通过，包含无登录拒绝、缺少原生版本头/未知字段拒绝、原命令回放保持原 202 回执、新旧版本读取分流、原生库凭据加密、业务库/响应/日志不含原凭据，以及旧 secret 记录/价格项均未新建。

首轮价格提交 409 暴露真实全局 Jackson 将 BigDecimal 写成字符串，而原生成本解析只接受数字的问题；用项目实际序列化模块的单项 PG 回归复现到同一解析拒绝点。修复只在原生请求、不可变成本快照及观察快照使用独立精确数字编解码，公共金额字符串合同保持；PG 注册夹具改用真实全局模块，并检查原生 TLS 传输为数字、18 位小数及 38 位数值往返精度、公共严格类型拒绝。原失败记录保留，修复后针对性单元与全部原生模型注册 PG 回归通过。

原生凭据 ACK 后仍为 ADOPTION_UNVERIFIED；M07 只关联该受理来源；M11 三项合成 CNY 价格完成真实注册及成本回读，操作保留 RECOVERY_REQUIRED / NATIVE_MODEL_CNY_SOURCE_UNVERIFIED，currencyEvidence/freezeState 仍 UNVERIFIED，模型未启用且激活入口拒绝。本次保留原授权检查，Organization 无授权仍 403，未使用 license mock、未调用 Provider。它补齐管理端公共 HTTP 正向合同证据，尚不等于真实浏览器正向链、完整费用冻结、服务采用或有效授权 EB01–EB06 验收。

三次调用捕获的 14 个完整容器 ID、8 个卷及 2 个隔离网络均核对清理。417 项暂存内容与固定参考保持，付费推理仍 0 / CNY0.00、原 CNY1.00 上限不变。运行方式见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L486)，证据见 [本轮报告](../../management/testing/results/litellm-native-v1-public-http-20261016.json)。下一步继续真实浏览器正向入口、主体/Key 生产装配及可信 Main/client/真实 app-server，再补诊断/激活/退役和 T13。


### 2026-10-16：真实浏览器原生正向链（部分完成）

新增 opt-in Playwright 正向用例，使用真实 Chromium、打包前端/Java、业务 PG、独立原生 PG、两个 Redis 和已核验的固定目标 LiteLLM 镜像；原生管理通道走临时 CA/固定服务证书 HTTPS，不替换页面响应、不注入授权 mock、不调用 Provider。Provider/模型空草稿通过真实管理 API 准备；P05 凭据、M07 完整映射和 M11 三项合成 CNY 价格均从真实页面输入并提交。三个写请求分别只出现一次，均携带原生合同头；随后核对原操作、原生加密凭据/模型记录及业务不可变成本样本，未新增旧 secret 记录或价格项。

凭据写入回执不提升为采用证据；价格候选回读与声明匹配，但币种依据、冻结及实际采用仍待核验，注册操作保持 RECOVERY_REQUIRED / NATIVE_MODEL_CNY_SOURCE_UNVERIFIED，业务模型仍未启用。两次执行同一完整浏览器场景均通过；首轮保存证据时发现默认 HTML 报告记录合成凭据输入，已仅删除该轮生成 HTML、保留 JUnit/终端日志/无秘密运行时证明，并将原生 opt-in 报告限制为 list/JUnit、运行时证明独立落盘后复跑通过。trace/截图/video 保持关闭。测试类型和定向 lint 通过；本轮无产品代码变更，因此沿用上一轮已构建的前后端产物。

两次执行合计 14 个完整容器 ID、4 个卷、2 个隔离网络及对应标签库存均核对回收；复跑捕获的临时 TLS 目录也已删除。固定参考及原授权检查保持，417 项暂存字节保持；累计付费推理 0 / CNY0.00，原 CNY1.00 上限不变。此证据只补齐管理端真实浏览器原生写入，不等于有效授权 EB01–EB06、实际人民币扣费、完整费用冻结或全部服务采用。主体/Key 生产装配、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放。运行方式见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L550)，证据见 [本轮报告](../../management/testing/results/litellm-native-v1-positive-browser-20261016.json)。


### 2026-10-16：原生主体生产装配与无授权查询恢复（部分完成）

`NativeManagementConfiguration` 在原有可选管理通道中装配 `NativeV1AdminAdapter`、`NativeSubjectService` 和 `NativeKeyBindingResolver`，主体装配显式要求 CNY；构造不发送原生写入、不签发执行 Key，也不要求交付 Redis。未启用管理通道时无需 TLS/主体配置。原生预算及 Key 元数据改用独立 `NativeProtocolJson` 保留数字和小数精度，成本证据复用同一编码器，公共金额字符串与安全整数展示合同保持。以真实项目 Jackson 模块复现预算小数和超过 JavaScript 安全整数范围的组织版本被编码为字符串，原失败证据保留；修复后数字类型、18 位小数、完整受信主体/祖先标签、原有严格解析和成本注册回归通过。错误 Key 回执的重复字段、尾随内容和非法 UTF-8 保持 UNKNOWN，不交付材料。

接入同时发现首次 setup 直接递增实例组织版本而未同步 AI 控制版本；真实并发初始化回归复现不一致，修复为复用 `store.bumpOrgVersion()`，在原事务中更新实例版本、控制版本/epoch 及组织变更 outbox，审计失败整体回滚。原生数据库 UTC 无时区时间的测试读取显式指定 UTC，未为断言修改生产周期。

扩展真实 `NativeManagementPublicHttpIT`，在现有公共 P05→M07→M11 链后，通过实际 Spring 主体服务连接同一精确安装运行时：首次创建独立 Budget，核对 100.01 原生数值、1mo 和冻结的未来重置时间；Organization 仍被原授权检查拒绝，CREATE_BUDGET 为 OBSERVED、CREATE_ENTITY 为 UNKNOWN，映射保持 PLANNED。再次处理只查询原 Organization，原生访问日志确认创建仅发送一次，原预算/原主体/原命令结果及原发送版本保持，改初始额度冲突被拒绝。Desktop 身份不能计划或初始化主体，未核验组织不能生成受信 Key 绑定，原生执行 Key 行仍为零。本项主体验证走内部生产服务，尚未新增主体公共 API，未完成执行 Key 签发/撤销路径迁移。

本轮保留 core 1.106.0 / enterprise 0.1.76 固定源码与授权检查，没有 license mock 或绕过，运行时使用已披露的成本重放补丁。有效授权 EB01–EB06、实际 CNY 费用冻结和预算执行仍未验收。下一步迁移 `GatewayCredentialIntentService`/`GatewayCredentialService` 及 `NativeCredentialConfiguration` 的实际执行 Key 路径：冻结原生模型/价格与受信完整组织快照，明确历史记录合同，在签发/领取/派发前复核并处理撤销；之后接可信 Main/client/真实 app-server，再完成诊断、激活、退役与 T13。实际独立回归数及资源回收记录见 [本轮报告](../../management/testing/results/litellm-native-v1-subject-assembly-20261016.json)，运行方式见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L586)。累计付费推理仍 0 / CNY0.00，原 CNY1.00 上限与 417 项暂存字节保持。


### 2026-10-16：执行 Key 原生合同与领取协调器（部分完成）

V047 为每条执行 Key 冻结合同：历史记录保留 LEGACY_PACKAGE_V1 与原路由；新原生记录固定 LITELLM_NATIVE_V1、原生模型/价格版本、受信任务员工和完整 Organization/User/直接部门 Team/全部祖先 Tag、组织版本及 policy epoch。未核验主体、缺失原生价格路由或失效的原始 Provider 凭据来源拒绝签发，不回落旧合同；未激活的原生候选不改变仍选中历史价格的合同。原生产意图、生成准备与可选 Key 运行时已接入该解析器，未新增签发公共入口。

签发仍先提交唯一 ISSUE_UNKNOWN 发送机会，再在 PG 事务外调用对应原生适配器；领取继续使用加密 Redis、单次 GETDEL 和临时字符数组清零。签发、激活、领取及其提交检查当前归属/价格/原凭据来源，组织移动、epoch/版本变化或凭据取消时拒绝继续使用。撤销和 UNKNOWN 清理按原合同与原快照查询/删除，即使当前解析器不可用也不重绑定或重发。历史未知结果不会因升级获得新发送机会。迁移不生成 Key、交付或资格记录；重复迁移及后段 DDL 故障回滚均已验证。

本轮 135 项不同场景通过，含新增 26 项真实 PG/加密 Redis + 明确原生 API mock、相关迁移/准备和 7 项真实公共 HTTP 回归；既有 LiteLLM 1.104.2/enterprise 0.1.71 仅用于历史合同回归，不算固定目标证据。开发过程中的编译、DDL 语法和夹具错误及修正保留记录。固定 core 1.106.0 / enterprise 0.1.76 参考源码及授权校验保持，没有 license mock 或绕过；本轮未运行目标环境正向执行 Key 推理，也未完成 Main/client/真实 app-server 采用、派发前复核及并发/轮换/重启隔离。主体公共工作流、实际 CNY 全费用/全部服务采用、有效授权 EB01–EB06、诊断、激活、退役及 T13 继续开放；A11 仍延期。累计付费推理 0 / CNY0.00，原 CNY1.00 上限及 417 项暂存字节保持。证据见 [本轮报告](../../management/testing/results/litellm-native-v1-execution-key-contract-20261016.json)；复现方式见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L605)。


### 2026-10-16：原生主体初始化管理页面（部分完成）

新增企业管理员专用 `/admin/native-subjects` 和菜单，使用现有业务部门/员工选择器及固定 `LITELLM_NATIVE_V1` 版本头。创建计划只保存原始意图；企业要求正额度，部门明确 LIMIT/REMOVE，员工首次 REMOVE/null；金额保持字符串，零值不转成不限额。原生主体/Organization/Budget/直接部门 Team、原重置时间和各步骤只读，原初始化额度不冒充当前预算。`VERIFIED` 仅表示初始化关联已核对，不代表 CNY 费用、授权、缓存或执行 Key 可用。

明确区分“初始化或推进未发送步骤”和“只核对原结果”。提交前重读完整主体及步骤；版本或步骤变化时不 POST，显式重读后清除原因并重新确认。双击只生成一个命令，未知提交只保留原命令身份，控制器不保存重发回调；400/422/5xx/超时均先查原命令，查询 404 不证明未提交，不重发。409 需明确读取后才能确认新动作；错误合同/主体/动作/expectedVersion/命令信封不能接受，旧身份及关闭后的迟到结果不回填。顶部查询操作可导航到已验证原生回执对应的当前主体步骤，导航不执行写入。

详情 404 清除旧主体，401/403 清除页面和表单；瞬时读取失败保留原初始化事实并提示可能过期，动作禁用到成功重读。列表/详情前台 60 秒读取，隐藏暂停。无原生管理通道时仍可查询保留的业务 PG 元数据。真实固定运行时浏览器链保留原授权检查：原生 Budget 建立并核对，Organization 创建仍 403，步骤为 OBSERVED/UNKNOWN、映射 PLANNED；显式核对及原命令查询不重发创建，不生成执行 Key。合成页面响应另行标注，不能作为企业预算执行证据。

测试数量、镜像/安装清单、失败修复及逐项资源回收见 [主体页面报告](../../management/testing/results/litellm-native-v1-subject-ui-20261016.json)。未修改 Java、迁移、Desktop、app-server、固定参考或授权检查；原 417 项暂存字节保持，未暂存/提交/部署，付费推理仍 0 / CNY0.00，原 CNY1.00 上限保持。下一步接预算调整与同步工作流；有效授权 EB01–EB06、完整 CNY 费用/服务集合采用、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放，Goal 未完成。


### 2026-10-16：首请求确认决定

2026-10-16 用户已接受“网关首请求确认”。启动真实 turn 本身不授予上游发送许可；网关对到达的已认证请求设置有界等待，Main 取得真实 turn ID 后通过受认证签名操作确认原 task/generation/binding/lease 与当前业务权限，确认和请求须指向同一受限 Key、原生实例及原 attempt。超时、退出、撤销、来源/关联不符均不得向上游发送。网关收到 Key 的认证请求才提供采用观察，本地 byte 消费、领取回执和 Main 自报均不能代替；该设计已确认，真实 Electron/native 正向链及 OS 进程来源仍待实现与验收。原生 `x-client-request-id` 为 thread ID，不能当成 turn、唯一请求或一次发送凭证。工具续接和多次模型调用各自按原逻辑请求/attempt 处理；认证异常按[当前终止策略](litellm-integration-architecture-history-20261030.md#521-认证异常终止调用)中断调用，不继续 401 自动恢复。


### 2026-10-16：首请求签名确认的本机协议验证（非生产接通）

新增真实 native + 明确签名网关夹具验证：9 个真实 turn、11 次网关 POST、8 次本机上游调用；确认前、超时及撤权均零上游。原生收到上游 401 后刷新到不同 Key，第二次 POST 仍属原 attempt，上游只发送一次；工具续接另建 attempt、重新确认。发送结果未知保留原占用。完整 JSON 内容摘要可在对象键顺序变化时关联本机认证重试，但只算候选；不能单独充当授权/可信原生来源，生产还须核对数字、重复键、合法相同内容与多 worker。

33 项验证器单元（含 10 新增）、11 项原生流程检查和 10 项 auth/cache 回归通过，共 54 项不同检查；只有本机合成签名/权限/Key/网关/上游，初始合成 Key 可由夹具命令取得，未接生产 bootstrap、OS 身份、Electron Main、LiteLLM hook、公开签名 API 或 PG 持久占用。G01–G03、X03/E11/F09 和正式企业预算/CNY 验收保持开放。阶段报告见 [首请求协议本机验证](../../management/testing/results/litellm-native-request-hold-20261016.json)；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变，未暂存/提交/部署，Goal active。


### 2026-10-16：PG 原请求暂扣存储边界

新增 V049 与内部 `GatewayRequestHoldStore`：冻结原 owner/可信逻辑请求 ID、PG 固定截止时间、签名确认、单向发送占用、UNKNOWN 及只读原结果。binding + 逻辑请求 ID 不得重开；内容摘要只用于原 ID 的内容绑定，不能单独作为原逻辑调用身份。不同逻辑 ID 可携带相同内容，原 ID 换 turn/内容必须拒绝。该 ID 的生产受信来源、认证重试关联与数字/重复键/编码合同尚未冻结。

`NATIVE_REQUEST_HOLD_STORE_V1` 是内部组件 profile，不是已交付公开 Desktop 签名 API；组件无生产 bean/路由/Authority，缺失 Authority 时默认拒绝。不得把测试中的正向回调注册为生产资格/激活来源，也不得据此绕过 V036 PREPARED 的独立版本化激活保护。G01–G03、X03/E11/F09 与企业授权/CNY 预算门禁继续开放。阶段证据见 [PG 暂扣报告](../../management/testing/results/litellm-native-request-hold-store-20261016.json)。


### 2026-10-16：原生暂扣纳入任务累计限额（开发验证）

V050 将原生暂扣与旧调用合并计入同一份任务冻结策略，Java 快照和 PG 写入使用统一计数来源。HELD/CONFIRMED 在原截止时间内占名额；未发送超时、取消或拒绝释放名额，原 ID 仍不可重开。SEND_CLAIMED/UNKNOWN/UPSTREAM_FINISHED 始终计入累计调用及未决失败空间；传输完成和后来旧调用成功均不能抹去原生未决结果。没有权威原生结果来源时保持保守计数，不将其标为业务成功。

原生发送要求原 generation 已 RUNNING，且原任务、指针、时钟、冻结限额和期限仍有效；提交前再次检查，晚期任务关闭、时间超限或暂扣到期会整笔回滚。PREPARED 只能暂扣，V036 真实 turn 激活保护保留。新原生暂扣缺少原冻结限额即拒绝，历史记录不补造零计数；本轮不新增金额账本、正文链或资格发行源。

当前源码通过 8 项单元、61 项真实 PG 集成，共 69 项不同测试，其中 15 项新增；覆盖最后名额并发、单 SQL 多行、原生/旧调用交叉、UNKNOWN、期限及晚期回滚、V049→V050 升级重复与 DDL 回滚。生产 Authority、真实 turn 激活、Main 签名 API、可信逻辑请求/OS 来源和 LiteLLM hook 尚未接通，正式企业授权/CNY/预算验收及完整 Goal 继续开放。付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置；未新增暂存/提交/部署。证据见 [原生累计限额报告](../../management/testing/results/litellm-native-request-hold-limits-20261016.json)。


### 2026-10-16：签名确认与真实 turn 激活事务（开发验证）

V051 新增不可变激活回执，保留原 PREPARED 回执、Key 领取、租约和任务计时原事实。暂扣服务验签后，在同一短事务中写入 CONFIRMED、绑定原生 turn，并将原 generation / binding / task 转为 RUNNING / ACTIVE / RUNNING，任务版本仅递增一次；提交前来源失效则全部回滚。后续工具续接只复用同一 turn 的激活关系，每个逻辑请求仍独立签名、受累计限额约束并只能领取一次发送许可；不同 turn、终止后重开和改写激活记录均拒绝。

NativeTurnActivationService 是内部激活 owner，未注册请求 Authority 或 HTTP 入口。它每次确认/发送及提交前核对当前会话、证明公钥、独立运行端资格、原生 Key、完整组织归属、模型授权和原价格版本；ModelGrantPolicy 增加原生价格快照及原生凭据原始关联的读取，旧资格门禁保留。独立资格发行源、受信 process generation / logical request ID、Main 签名 API / 真实 turn 入口与 LiteLLM hook 仍未接通，生产默认拒绝；不将正文 metadata、线程 ID 或签名持有本身视为完整授权。

本轮 135 项不同测试通过，含 16 项新增真实 PG 测试；覆盖首次激活、并发、错签、撤权、提交前撤回、续接、不可变性和 V050→V051 重复迁移及晚期 DDL 回滚。激活正向运行端资格、价格和 Native API 是明确内部夹具；另有原生 Key / Redis 兼容回归使用仓库既有镜像（实测 core 1.104.2 / enterprise 0.1.71），未执行推理，两者均不代表目标 1.106.0 / 0.1.76 的正式企业授权、CNY 或预算验收。企业授权校验保持原样，付费推理 0 / CNY0.00，原累计上限 CNY1.00 未重置。完整 Goal 继续开放，未暂存、提交或部署。证据见 [真实 turn 激活报告](../../management/testing/results/litellm-native-turn-activation-20261016.json)。


### 2026-10-16 Main 原暂扣请求签名控制落地

已接入原 hold 的 Desktop GET/签名 confirm：Main 私钥核对冻结完整归属和真实 turn；回包丢失后只查原结果，当前合法登录可查本人历史元数据，不能继承旧会话确认权。提交复核当前 Desktop 会话/实例及永久任务归属；确认不携带发送权，实际网关仍须通过 mTLS 与一次发送 CAS。未向 Renderer/preload 暴露控制接口，原 10 秒期限及 UNKNOWN 语义保留。

最终后端 69 项、桌面全量 2,925 项通过，3 项既有跳过；新增 19 个测试方法，typecheck/lint 和发布/原生合约检查通过。早期隔离环境缺失、socket 限制、并发渲染超时及提交来源失效均另行保留，不计通过证据。

生产 Authority、独立运行端/逻辑请求来源、可信真实 turn 调用方、bootstrap/采用链和 LiteLLM 认证 hook 仍待接通；默认缺源拒绝放行。本轮不代表固定企业版本/CNY 正式验收或 T08–T13 全部完成；授权校验、app-server 和暂存区保留，付费推理 0 次，A11 继续延后。详见 [本轮验证记录](../../management/testing/results/litellm-native-request-hold-control-20261016.json)。


### 2026-10-16：网关暂扣控制与认证异常终止组件（开发验证）

新增仅经实际 mTLS 网关访问的暂扣 observe/GET/claim/cancel/finish/authentication-failed 控制接口。observe 以认证后的 Key 摘要定位原生凭据，仍须独立 Authority；原摘要、turn 和内容不可替换。GET 不返回发送许可，重复 claim 或丢回应不能恢复已领取许可，Main 签名确认继续走独立 Desktop 入口。

V052 保留原 task/generation 的不可变认证失败记录，在同一短事务中将待发送暂扣拒绝、已领取暂扣转为 UNKNOWN，并阻断原 generation 的新暂扣、确认及发送许可。Key 轮换、换逻辑编号、重连和迟到传输完成均不能重开；失败记录写入回滚则全部状态一起回滚。失败前已经领取的许可保留为已占用/在途，不能据此声称已撤回真实上游请求，也不伪造 generation 关闭或业务成功。

最终候选通过 65 项后端测试（20 单元、44 PG、1 真实 HTTP/mTLS 激活用例）、35 项验证器单元、12 项真实原生协议检查及 4 项迁移检查。真实固定 app-server 在本机夹具中接收 HTTP 400 / NATIVE_AUTHENTICATION_TERMINATED 后结束失败；网关认证异常零上游，上游认证异常保留一次已发送，均未刷新续发；两种场景启用 request/stream retry=2。V051→V052 升级、重复执行及末尾 DDL 失败回滚通过。初轮两条新断言失败及修复另存证据，不计通过结果；此前 24 项激活和 21 项网关 HTTP 回归在触发器修正前通过，不重复计入最终候选 65 项。

生产 LiteLLM post-auth/逐 deployment 发送/认证异常 hook、首次无效 Key 的可靠归属、Electron Main 调用与失败显示、bootstrap 和独立运行端/请求来源仍未接通。正向运行资格、Key、价格、上游和本机网关均为明确夹具；当前不构成固定企业版授权/CNY/预算或员工全链验收。Codex core、app-server、参考源码和授权校验未改，暂存区保持；付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置，未暂存、提交或部署，完整 Goal 继续 active。证据见 [认证终止组件报告](../../management/testing/results/litellm-native-authentication-termination-20261016.json)。


### 2026-10-16：固定 LiteLLM 原生认证异常 hook（开发组件）

新增项目自有 ASGI 包与可选派生镜像入口：保留原生启动/认证/预算/企业授权检查，在原生配置加载后注册首位回调。只从实际单个 Bearer Authorization 值计算摘要；正文、metadata 或原生归一化 `api_key` 不能替代实际 Key。实际请求内的认证异常先关闭后续发送，再通过物理 mTLS、CA/主机名及原服务证书固定提交凭据级拒绝；只发送 schemaVersion 和摘要，原 task/generation 由 Java 保留映射决定。同一请求并发失败回调共用原控制请求；HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 终止原生 401 刷新重放，SSE 终止事件后不转发后续数据。

固定目标 core 1.106.0 / enterprise 0.1.76 中的原生启动、HTTP 认证、回调及 Router 本地合成 401 已验证；配置重试和 fallback 后仅发送一次本地 Provider 请求。mTLS 回执和正向 admission 仍为明确测试夹具，不能视为真实 Java/PG 或生产运行资格。控制端不可用时中断本次调用，但不伪造持久拒绝；跨 worker/generation 的不确定结果仍须与生产 admission 联验。

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](../../management/testing/results/litellm-native-authentication-hook-20261016.json)。


### 2026-10-16 原生认证终止至 Java/PG 联合验证

固定 core 1.106.0 / enterprise 0.1.76 镜像中的实际原生 Key，已覆盖删除、过期、封禁后的 Responses 认证失败，并通过项目 Python 回调、物理 mTLS、Java 入口和实际 PostgreSQL 取得原任务/generation 的不可变拒绝回执。数据库拒绝写入回滚时，调用仍中断且没有持久回执；移除注入故障后的显式新请求才写入成功。调用者直接提交已知 Key 摘要无法选中原任务。实际镜像清单及五个策略模块摘要逐例核验。

业务、运行端、价格准备和 Java 侧 Key 映射仍为明确内部夹具；原生 Key 由实际原生管理 API 创建。该结果不代表 Java 真实 Key 签发/交付、独立运行端资格、正常首请求确认/发送、Main/native 完整链或正式企业 CNY 预算验收。生产正常推理继续默认拒绝。Codex core/app-server、参考源码与企业授权检查未改；付费推理累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。命令、回归结果、失败记录与清理结果见[联合验证报告](../../management/testing/results/litellm-native-authentication-mtls-20261016.json)。


### 2026-10-22：原生 M11 分时价格（部分完成）

`LITELLM_NATIVE_V1` 的价格输入增加可选 `offPeakPricing`，包含全部三个 `CNY_PER_TOKEN` 费率、`windows[{hoursUtc,weekdays}]` 和窗口依据 `sourceIndex`。费率继续使用十进制字符串和逐项来源；零价须记录依据。时段采用 UTC `HH:mm-HH:mm`，ISO 星期 1–7 按可选 `weekdayTimezone` 判断，仅接受 `UTC` 或 `Asia/Shanghai`；缺省继续采用原生 UTC，旧请求和价格摘要不补字段。时段和星期列表不能为空或含重复项，不接收任意原生参数或其他时区。

Java 将它映射为原生 `model_info.off_peak_pricing` 数值对象（不放入 `litellm_params`），完整保存于不可变 `effective_cost_snapshot`；分时费率、窗口和已声明的 `weekday_timezone` 均纳入新配置摘要。未提供分时价格时，原命令 JSON、原标量成本摘要和规格指纹保持兼容。恢复只重建原配置；改价、改窗口或改星期时区必须产生新价格版本/deployment，同编号改内容仍返回 `COMMAND_CONFLICT`。

后续增加可选 `offPeakDates`：1–366 个不重复的合法 `YYYY-MM-DD` 日期，按 `weekdayTimezone` 全天使用分时价，提供日期时必须显式提供时区。Java 排序后映射到原生 `off_peak_dates`，日期使用同一 `sourceIndex` 的日历依据，并纳入原命令、有效成本快照及摘要；改日期须新版本。同一编号改日期仍冲突。未填日期时不补字段，原合同保持兼容。

管理端支持日期输入、非法日期提示和只读展示；费用仍由 LiteLLM 计算，无汇率转换。固定上游版本不会识别新增日期，必须使用独立 [off-peak-dates-v1](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/off-peak-dates-v1/README.md) profile；实际进程的成本采用读回另核对原生计价模块内容证明，旧实现仅回显配置不能通过。该扩展不自动推断中国法定节假日、调休或日历有效期，也不提供周末排除规则；不自动证明来源完整、人民币真实收费、完整采用或生产资格。验证与剩余项见[开发记录](litellm-a04-development-20261022.md)。

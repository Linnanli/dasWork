# A04 实施合同清单

> 2026-10-21 当前范围以[第二版分支范围](litellm-native-current-scope.md)为准：保留完整企业桌面及必要授权控制；AGT、治理产品、可靠正文/完整采集与独立进程证明不属本期。本文后部按日期追加的旧方案、迁移编号和验证记录只作历史证据。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](litellm-integration-architecture.md#522-首期业务控制与独立证明延期)。

日期：2026-10-15。状态：企业及祖先部门额度按[企业预算设计](litellm-enterprise-budget-design.md)改用 Organization/全祖先 Tags；按 [原生能力 ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)更新目标合同；代码迁移和本方案真实验收待完成。旧 M1 与后续分段报告保留，不视为原生模型、凭据、费用和预算链已经通过。行为依据为 [详细设计](litellm-a04-detailed-design.md)，任务依据为 [实施计划](litellm-a04-implementation-plan.md)。

2026-10-15 本期范围：A11 可靠正文链与模型调用跨系统可信事件采集保留设计，延后开发；正文可靠保存/容量接纳/归档/TTL/下载及完整重试、业务百分位、采集水位证明不计本期门禁。本期使用已核验原生查询和现有受信业务记录，缺项明确未接入；不新建采集链填满页面。预算/Key 受信绑定、业务授权/撤权、一次 dispatch、UNKNOWN 原结果查回保留。AGT 引擎及治理产品移出本期，必要授权与执行安全控制继续保留。历史预算快照和人工费用核对工单继续删除；历史实施记录不改写。分期与后续完整合同见[管理前端设计](litellm-management-frontend-design.md)。

## 1 范围与公共合同

### 1.1 入口与身份

| 入口 | 身份与用途 | 边界 |
| --- | --- | --- |
| 现有 A04 `/enterprise/ai/*`，浏览器经 `/api/enterprise/ai/*` | 正常用途的企业管理员 Web 会话 | 配置/授权/检查/操作等读取、预览、轮询、恢复均重验；员工、部门管理员、改密受限会话和桌面 token 拒绝 |
| 新增 overview、usage 读取、effective budget 读取 | 正常 Web 企业管理员或获准部门管理员 | 按[观测 API 权限表](litellm-management-frontend-design.md#3-公共-api权限与状态)逐方法/路径实现；部门范围含筛选选项/总数/字段，越权祖先额度/消费隐藏，不放宽现有 A04 权限 |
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
| CheckView | 原生费用来源、子项、停止/清理事实与独立资格；PASSED 不等于 QUALIFIED |
| OperationView | 当前来源仅 `LITELLM_DB_API`；原资源、阶段、回执与核对状态；MODEL_REGISTER 仅支持原生后端及 RECONCILE/CANCEL，ACK/本地观察不代表采用；WAITING_FOR_SECRET/RESUBMIT_SECRET 仅适用原生凭据意图，Web 不见内容 HMAC |
| 费用/预算视图 | 有明确成本依据时才标 CNY，保留原生金额、事件 ID、周期与核对状态；历史报告中的 `LEGACY_JAVA`/外币不重新解释，当前不提供旧账本适配。部门额度写入与异步缓存同步分别展示，投影不成为余额权威 |

新增观测 DTO 使用 `contractVersion=LITELLM_NATIVE_V1`，返回字段级 presence/coverage、source、evidenceStatus、asOf/watermark/stale/missingFields/reasonCodes。原生默认零值不能自动成为已知零；没有可靠来源的 Tag 当前周期消费、全部在途金额及准确可用余额留 null。原生 spend 是网关配置费用，不是供应商扣款；预算周期与按请求发生日统计分开。完整字段与 MF 验收见[管理前端设计第 4–8 节](litellm-management-frontend-design.md#4-a04-字段映射)。

当前合同检查：`EffectiveBudgetView.cycleMode=CURRENT`，历史预算 period/startDate/endDate 参数返回 `UNSUPPORTED_FILTER`，历史日期只影响用量统计，原调额操作历史保留。历史预算快照和人工费用核对工单从当前设计删除，不定义快照采集/回放或工单表/编号/写入合同；`UsageReconciliationView` 只是原请求/操作及来源的只读投影，id 定位原对象，refresh 只查询原结果/重读来源，无人工备注/证据录入/指派/结案 payload。本管理端员工整体 `User.spend` 仅企业管理员可见，部门管理员返回 `nativeSpend=null, spendVisibility=RESTRICTED` 及字段级 `NOT_AUTHORIZED`，额度/周期另行验权。部门用量必须按当前授权与发生时快照过滤，不能用局部汇总替代整体计数器，也不能由比例/差额旁路泄漏。验收按 MF04/MF11/MF13，包含同月调岗、旧请求迟到、失权清值及重复刷新不产生新推理。A11 正文与模型调用可信事件采集保留合同，延后开发/验收；预算绑定、当前授权与执行保护保持本期范围。

保留业务 Provider/模型启停、Check/Operation/cleanup 的公开状态语义。新增原生 phase 采用详细设计 6.1，不把旧 phase 直接改义；业务已提交不能因清理失败倒写。`SKIPPED_REFERENCED` 是清理结果，不能变成启停状态。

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

新秘密在 P08 受控写入口输入，原意图证明从未取得发送机会时可经新增 O08 同值重输，持久化均只由 LiteLLM 加密完成。旧秘密卷及迁移路径已删除。原生 API 不能安全保留未提交字段时要求完整重新输入或返回 `REQUIREMENT_GAP`，不能回读秘密到页面，不能为 KEEP 新建 Java 秘密库。内容 HMAC、NOT_STARTED/SEND_CLAIMED 和恢复 DTO 见[详细设计 3.2.1](litellm-a04-detailed-design.md#321-原生凭据意图与同值重输)。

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
| O06 | POST `/operations/{id}/recover` | 不接收秘密；RECONCILE/有证据支持的 RETRY/CLEANUP，凭据 NOT_STARTED 丢内存转等待，SEND_CLAIMED 不重发 | T03/T06/T08–T11 |
| O07 | POST `/operations/{id}/cancel` | 只取消当前允许的未生效意图；检查走 M15；已生效不能假取消 | T03/T10 |
| O08 | POST `/operations/{id}/credentials:resubmit` | 原生版本后端已接入、页面待联调；仅 WAITING_FOR_SECRET+NOT_STARTED，同值重输、独立恢复命令及发送 CAS，异值 409/缺原密钥 503 | T03/T06/T08/T12 |
| G01 | GET `/default-model` | 默认、版本、policyEpoch；无默认为 null | T05 |
| G02 | PUT `/default-model` | 合格已启用模型或 null；默认不授予权限 | T05/T10 |
| G03 | GET `/grants/{subjectType}/{subjectId}` | D01 显式/继承与当前有效交集 | T05 |
| G04 | POST `/grants:preview` | 组织/祖先版本和 before/after；不得越父权限 | T05 |
| G05 | PUT `/grants/{subjectType}/{subjectId}` | 当前版本、集合、previewId；业务组织仍由 Java 拥有 | T05 |
| I01 | GET `/integration-status` | 当前只返回 state、unresolvedOperations、asOf；不返回旧协调器或没有来源的采用/资格占位 | T08/T09/X01/X03 |

O01 预览动作保留 PROVIDER_CONFIG/CREDENTIAL_REPLACE/CREDENTIAL_DELETE/PROVIDER_ENABLE/PROVIDER_DISABLE/PROVIDER_DELETE/MODEL_CHECK/MODEL_ACTIVATE/MODEL_DISABLE/REVISION_RETIRE/DEFAULT_SET；授权预览走 G04。预览动作与持久操作 Kind 不等同：当前 Kind 仅 CREDENTIAL_REPLACE、MODEL_CHECK、MODEL_REGISTER、BUDGET_ADJUST、REVISION_RETIRE，检查/激活仍明确不可用。恢复入口存在不代表任何 kind 已实现，必须按当前来源/phase/事实校验。

O08 为新增严格专用合同，后端已接入、完整本期验收仍开放；其 commandId 为新的恢复编号，originCommandId 为原凭据意图，另带 operation expectedVersion/reason 和固定动作的秘密字段。当前管理员恢复不修改原 actor/目标；秘密不进入普通命令/outbox/审计。同号核对、允许动作、取消与页面清除以详细设计 3.2.1 为准。原 43 项 Web 合同保留，本次增加 O08 后目标为 44 项，旧 Controller 不接受新 DTO。新 NativeProviderCredentialController 仅匹配 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`，body 另验 contractVersion/executionBackend。首个原生 profile 仅支持完整非空 apiKey REPLACE；原生 P05 的只读元数据和列表页已接入，V043 另返回显式登记的 nativeModelMappings 数量，complete=false/运行引用未知仍保留；取消后的原生引用封锁不代表迟到发送已停止或物理删除完成，P09 仍待完整引用/原生退役及删除合同完成；显式原生头不会回落旧卷接口。OperationView 增加 executionBackend，Accepted 暂沿原回执字段。

### 2.4 管理观测合同补充

[管理前端设计第 3 节](litellm-management-frontend-design.md#3-公共-api权限与状态)定义 overview、usage、effective budget、trace/content、Key 诊断和来源核对等**新增待实现**路径；不计入上述 A04 目标 44 项接口的实现/验收数量。T01 实现前固定新 schema、查询范围/分页/快照、错误信封、权限及 DTO 字段，不向旧 Controller 静默提交新字段。

必须区分业务 task/request/attempt、原生 request_id/litellm_call_id/deployment、实际 Provider 尝试与费用来源；客户端可设的调用 ID 不构成可信身份。A01/A05 共用同一统计合同，A03 复用获准人员投影；TTFT/P95/cache token 已有产品设计，但待来源、样本和真实链验收。A09 不含正文，本期只展示现有受信来源，逻辑结果/重试/业务 P95 无来源则未接入；A11 可靠保存/归档/期限合同全部延后。原生网关耗时/TTFT 能独立核验才显示，Key 只读诊断不回传明文或 hash。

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

## 3 数据约束和事务合同

### 3.1 数据所有权

Java PG 保留命令/claim/审计、业务 Provider/模型/版本/来源、D01/default、operation/outbox、task/generation/binding/lease；正文索引/容量及新可靠采集扩展延后，已有历史记录保留。原生 deployment、credential、Key、Organization/Tag/Budget/User/Team、spend 与预算权威均在 LiteLLM。Java 只存明确关联/只读投影，不直写 LiteLLM DB。

当前不安装或执行 `budget_account/reservation`、RESERVE/SETTLE/RELEASE 金额账本与 Provider 用量解析。旧 SQL 与 `LEGACY_JAVA` 记录只从 Git 历史追溯，不迁入当前原生基线或改成原生 spend；正常业务不能靠重建原生主体或换 Key 清消费。新增原生对象关联需约束唯一性、版本和删除保护；缺核对不能当零。

### 3.2 事务与外部副作用

| 边界 | Java 事务内 | 事务外/原生所有者 |
| --- | --- | --- |
| TX01 同步写 | 当前权限、原命令、版本/预览、业务变更、回执与审计 | 不调用远端 |
| TX02 异步受理 | 原 command/claim、operation/outbox、目标占用和审计 | 非秘密步骤可由工作者执行；凭据 outbox 仅核对/清理，NOT_STARTED 丢内存转 WAITING_FOR_SECRET，不自动恢复写入 |
| TX03 凭据变更 | 原不可变意图/隔离用途内容 HMAC、引用、唯一 SEND_CLAIMED CAS、业务指针 CAS；O08 独立恢复回执/审计 | 秘密仅内存中供占用持有者一次 POST，LiteLLM 加密持久化；占用后崩溃/未知不可重发；不保留旧秘密卷 |
| TX04 诊断 | 固定主体/版本/suite/次数/期限、许可/撤销及业务 task | 原生 Key/预算、Main 执行；费用状态由原生来源核对 |
| TX05 激活 | 当前采用证据、资格/权限/停用代次、活动指针及 epoch/CAS/审计 | 原生部署查询与必要加载；DB 200 不等于全实例采用 |
| TX06 停用/恢复 | 立即拒绝新 dispatch、撤诊断/候选意图；Provider enable 重验当前 credential | 原生 Key revoke/model block 等收敛；不使过期任务复活 |
| TX07 退役 | 最新业务/原生关联依赖、精确资源和删除占用；新增引用同规则 | 查原生对象并按固定 ID 删除；无法防竞态则阻断删除 |

预算检查/预占/最终费用更新由 LiteLLM 执行，不能并入 Java 事务或重做第二次结算。一次 dispatch 事务仅处理业务许可/请求唯一性。外部写入与审计无法共享 PG 原子事务，必须保留意图/实际结果和未知核对，不能声称跨数据库事务成功。

预算管理的特殊值按[详细设计 2.4.1](litellm-a04-detailed-design.md#241-预算特殊值与原生映射)：企业 Organization 必填正额度，部门 Tag/员工 User 可暂不限额；创建时建立月度周期（Organization/Tag 显式 Budget 初始化并核对未来重置时间），后续 LIMIT/可选 REMOVE 仅改 max_budget，保留主体/spend/周期；管理输入 null 必须有明确动作，数值 0 产品含义未决返回 REQUIREMENT_GAP，不当必填额度或业务禁用，不重建主体清消费。

### 3.3 历史兼容与迁移

当前采用 V001–V008 加原生专用 V009 的新安装基线，不升级旧 AI 数据；冻结 SQL、通用命令摘要、旧回执和报告不改字节。迁移器在 DDL 前拒绝不兼容旧库，重建须人工明确执行，不自动清库或切部署。通用组织/账号命令仍按原 keyId/canonicalVersion 核对，历史密钥缺失返回 `COMMAND_VERIFICATION_UNAVAILABLE`。原生签名不因新增字段改变旧版本含义；不恢复文件模型 writer 或旧 AI 回放适配。

## 4 跨模块交接合同

### 4.1 凭据与原生资源

LiteLlmAdminAdapter 复用原 key create/info/delete，增加固定目标版本模型/credential/Organization/Tag/Budget/User/Team 管理白名单，具体 API、许可限制与恢复见 [功能映射](litellm-a04-feature-api-mapping.md)。确定 `STORE_MODEL_IN_DB=True`，模型日常变更通过 API；静态配置只管基础设施。`LITELLM_SALT_KEY` 与 DB 备份独立受控，丢失不能假称 credential 恢复成功。

新 Provider 凭据唯一持久存储在 LiteLLM，Java 不新建秘密卷、副本或模型 YAML 包。五分钟 Virtual Key 的 Main 一次性交付仍使用受控临时加密副本，不能把它当 Provider 秘密库。原 T06 卷暂存与孤儿协议已删除；当前 credential 意图使用独立内容 HMAC 和发送占用，并验证原生结果的稳定关联，凭据意图使用普通业务关联，不把预算 Tags 当作秘密内容证明。对象存在或掩码不足以证明原秘密内容。

### 4.2 Java 与原生管理 API

固定目标查询合同：POST `/tag/info` body `{"names":[...]}`，返回按名称对象；POST `/budget/info` body `{"budgets":[...]}`，返回数组。GET `/organization/info?organization_id=` 和 GET `/user/info?user_id=` 分别白名单提取根 spend/嵌套 Budget 与 user_info。Tag info 缺自身 spend、Budget 无 spend，是当前观测来源缺口；表字段不能直接当管理 API。日统计、日志、健康、Key 来源及固定源码证据见[前端设计 L1–L13](litellm-management-frontend-design.md#1-核对基线与证据)，实现先收集真实响应样本与授权结果，不直读/写 LiteLLM DB。

固定版本的响应投影需单独处理：GET `/organization/info` 的嵌套 `LiteLLM_BudgetTable` 不含服务端 `budget_reset_at`，须按原 `budget_id` 另查 POST `/budget/info` 的完整记录，核对关联、额度及周期；根 `spend` 仍取 Organization。Key 创建请求使用 `organization_id`，但 GET `/key/list?return_full_object=true` 的 `UserAPIKeyAuth` 将该列投影为 `org_id`，回读必须与受信企业一致；不能因请求/响应字段不同而跳过归属校验。Organization 调额方法为 PATCH `/organization/update`；Tag 创建前还须确认 Router 已初始化，未就绪时不能消耗创建发送占用。

新写入按 `VALIDATING → APPLYING_NATIVE → VERIFYING_NATIVE → COMMITTING`；凭据 NOT_STARTED 丢内存时可进入 WAITING_FOR_SECRET，经 O08 和发送 CAS 回 APPLYING_NATIVE，operation 状态仍沿用 RUNNING。清理另按排空/删除/核对；完整允许转换由详细设计 3.2.1/6.1 固定。原生返回丢失时按原关联查询，不盲目重做 create/delete/update。凭据查询存在仅证明接收请求进程中的脱敏对象，不能证明当前 DB 行、未知秘密内容或全服务进程采用；真实单进程先验证，多副本仍须当前实际证据。原生机制不能满足必要一致性时保留 G07/差异，不能重新安排按模型容器协调器作为默认补齐。

旧 D01–D10 配置包部署端点、专属签名/fence 和容器协调实现已删除，当前不执行 `LEGACY_PACKAGE` 历史操作；下方旧编号仅用于追溯，不要求恢复端点或配置包。原生服务进程/worker/fleet 的采用、停流与退役证据属于当前原生边界，继续保留。

### 4.3 X01 准入费用正文和依赖查询

| 端口 | 本次目标与兼容边界 |
| --- | --- |
| XAPI01 业务准入 | 原身份/当前 D01、固定 task/generation/binding、模型活动配置及资格；正文接纳容量延后；原生预算交 LiteLLM，不产生 Java 金额 reservation |
| XAPI02 dispatch | 当前许可、期限/撤销/任务次数及唯一 request/attempt；允许一次上游发送；仍需原生预算通过，不允许新 ID 自动补发 |
| XAPI03 正文片段（延后） | 保留偏移/序号/字节摘要/可靠水位和正文授权设计，本期不实现/开放；旧数据保持历史合同 |
| XAPI04 费用来源 | 本期优先查询已认证的原生 usage/response_cost/spend，保留原金额/单位/来源及缺口；新可靠回调/事件采集协议延后，旧 V026 正文解析已删除，仅保留历史说明 |
| XAPI05 结果/停止 | 原业务 outcome、取消/断流/停止事实与原生关联；不能据此自行 RELEASE/SETTLE |
| XAPI06 恢复 | 查询原 attempt、执行及可得原生费用状态；正文/新采集水位延后；不授重发许可 |
| CheckAccountingSnapshot / ResourceDependencySnapshot | 原费用来源/未决、水位和最新引用，未知不返回零；快照不是删除许可 |

旧 Key 合同显式迁移：User、Team/Organization、当前主部门及全部祖先 Tags 来自 Java 受信映射，创建后查询核实，客户端不可指定或覆盖。设置并验证 `apply_user_budget_to_team_keys=true`；Tag 扁平，不自动遍历组织树。部署显式配置共享 `general_settings.coordination_redis`、启用预占及 fail closed，只有 Router Redis 不足以证明预算协调。目标版本 hooks 时序、各层联合/拒绝释放、未知成本及 TTL 按 EB01–EB06 实测。

### 4.3.1 已确认五项预算/费用合同

首期仅人民币结算的国内模型，全部有效定价及预算/费用/统计统一 CNY；配置和核对价格，不从 USD 名称推断金额单位，不增加汇率换算。原生请求前估算/预占和请求后费用更新不承诺普遍保守上界；失败、取消/断流、TTL 释放及跨周期迟到消费按原生行为，不增加永久 UNKNOWN 金额占用或 Java 估算/回填算法。业务执行/来源 UNKNOWN、发送及资源依赖合同继续保留，预算释放不授重发或删除许可。

新 User 创建时 null+1mo；Organization/Tag 创建前通过 `/budget/new` 显式初始化 1mo 与未来 budget_reset_at，再绑定实体，企业正额度、部门可 null，核对周期后签执行 Key。以后实体 LIMIT/REMOVE 只提交受信标识与 max_budget，不传 spend/周期/重置时间，不重建主体。用 60 后设 100 保留 60 的目标规则保持；不限额 Tag/Organization、首次设限、次月重置及已有对象迁移按目标版本分别验收。

目标版本 Tag 管理端点已有原生广播，额度通过实体端点更新；Organization/User/Tag 的实际传播与故障逐层验收，必要时 Java 仅补验证过的失效通知。旧 1.104.2 Team 通道与 team_id 键不能照搬给新实体。更新/同步分列，无全 worker ACK，未确认实例由入口隔离；不使用响应缓存清理接口，不写 counters。完整合同见[详细设计 2.4.2/2.4.3](litellm-a04-detailed-design.md#242-创建周期与更新额度合同)。

企业/任意祖先额度采用 Organization + 全祖先 Tags + User 原生联合预占，替代旧 Java/PG 全层同事务金额预留要求；D02-GAP-01 跟踪 EB01–EB06 接入验收，不承诺实际费用零超额。历史成本冻结、非金额任务限额、运行资格及已授权付费验收累计上限保持；Java 薄适配尚未实现。

### 4.4 X02 检查执行器与 X03 桌面

复用真实本机 thread owner、会话/实例持有、签名原编号、task/generation/binding、300 秒 lease、一次性交付与 app-server 采用。Main 不能自报 build 取得资格；可信资格源目前暂无，依赖放行的能力默认拒绝。`TASK_LIMITS_V1` 仅含 maxCalls/maxActiveMillis/maxConsecutiveFailures 三个非金额限额，其冻结、签名和累计语义保留；历史金额/预留来自独立 Gateway 旧合同，按来源迁移，不能与任务限额混淆。

启动顺序统一为[架构 5.2](litellm-integration-architecture.md#52-桌面登录与任务)：创建前可信非秘密配置/auth.command 私有通道 → 真实 thread/owner → task/资格/generation/binding/lease → 领取受限 Key/通道就绪 → 启动真实 turn → 网关暂扣首个已认证请求 → Main 签名真实 turn 绑定并确认当前权限 → 原 attempt 单次上游 dispatch。bootstrap 不依赖未知 thread ID，也不授运行。固定 auth.command 的 command/args/cwd 不自动携带 task 上下文，缓存/轮换、进程来源及并发隔离必须实测；不先建占位 Provider 后假设可切换。认证异常按[架构 5.2.1](litellm-integration-architecture.md#521-认证异常终止调用)终止当前调用，暂不修改 Codex core，原 turn 的后续请求不得重获发送权。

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
| E02 | 原 command/指纹及新隔离用途 secretContentHmac 的 keyId、规范化/轮换策略；原意图与发送占用 | 不重做旧命令；缺原密钥 503，未知写不重发，NOT_STARTED 才同值重输 |
| E03 | LiteLLM DB credential 加密、稳定 salt 与恢复证据 | 不双写、不恢复旧卷迁移；原生 credential 未核实则阻断 |
| E04 | 独立服务身份/信任根、管理与模型网络面、固定允许字段 | 失败不退 Web，不暴露 master key |
| E05 | 固定 core 1.106.0 + enterprise 0.1.76 镜像/源码/配置、实际授权就绪及薄适配版本 | 开发 mock、旧 OSS 与正式有效授权结果分列；生产使用按有效企业许可执行 |
| E06 | 实际原生加载/缓存重载、部署/进程采用、固定本地成本目录及有效成本快照、必要多副本证据 | DB 成功/唯一 deployment 不证明采用或价格冻结；刷新/重启改变旧成本则阻断 |
| E07 | 受支持 Provider/profile/出口、模型/成本/能力和完整运行输入输出限制 | 草稿如实显示缺项，未知成本不按零上线 |
| E08 | 官方人民币价格、原生费用采用和已确认五项规则；受限付费验收单独核对累计费用控制 | 产品估算无普遍保守保证；独立资格/未决依赖仍拒绝，付费验收累计 CNY 1.00 不重置，当前实际 0 次/CNY 0.00 |
| E09 | Organization/User/全祖先 Tags 联合约束、Team/Key 归属、显式月度周期、特殊值/缓存/coordination Redis 故障及 EB01–EB06；正文容量/归档留后续，不计本期 | 不签漏祖先 Key，企业必填、零值未决不透传，REMOVE 不重建主体；不自建金额账本，不承诺实际费用零超额 |
| E10 | suite/真实工具夹具、次数/期限、native runtime 和独立资格来源 | 不合成通过、不用 HTTP 替代；目前资格源暂无 |
| E11 | 真实 Electron 创建前 bootstrap、auth.command 来源/任务隔离/缓存轮换、全入口 Key 采用、thread/turn/401/撤销/恢复 | 缺真实采用、认证失败终止/零重发或单次发送证据，不关闭 X03/T13 或对应资格门禁 |
| E12 | 迁移/备份恢复、生产容量/HTTPS/告警与未决差异记录 | 只报告实际范围，文档交付不关闭生产门禁 |

值保存在受控配置与报告，能力接口仅返回脱敏版本/上限/阻塞原因。责任归对应后端/网关/桌面/部署任务，未确定环境值不虚构。G01–G07 与 [D02 差异](litellm-integration-architecture.md#123-原生能力与产品规则差异)继续单独跟踪。

## 7 验收夹具和交付核对

| 编号 | 当前必须覆盖的事实 | 任务 |
| --- | --- | --- |
| F01 空实例/表单 | 真实业务草稿、原生来源/缺项、分页与表单；无模型不假造可用 | T04/T07/T12 |
| F02 身份/组织 | Web/桌面/服务身份互斥、D01 祖先交集、组织移动/失权/默认 | T05/X03 |
| F03 命令/旧密钥 | 原编号/恢复编号、隔离内容 HMAC 轮换/缺旧密钥、异值 409、同值并发恢复 CAS、旧版本兼容 | T02/T03/T06/T08/T12 |
| F04 原生秘密恢复 | NOT_STARTED 丢内存/O08、SEND_CLAIMED 前后崩溃/丢回执/404 不重发、取消/失权/输入清除、DB+salt/原生凭据引用保护/KEEP 差异 | T03/T06/T08/T12 |
| F05 诊断/预算费用 | 各层正值/零/null/REMOVE/耗尽及并发共享、缓存/周期故障、两价并存/目录刷新/重启/迟到成本身份、实际 native 子项 | X01/X02/T08/T09 |
| F06 原生 API 发布故障 | create/query/reload 实际采用、崩溃/丢响应/部分采用、失权/停用；不切未确认指针 | T08/T10/T12 |
| F07 换密恢复 | 独立诊断不开放员工，Provider guard、模型逐个激活与并发换密 | T06/T09/T10 |
| F08 延迟删除 | 最新引用、旧清理遇回退、同名新资源、在途/未知与共享 Gateway 保护 | T08/T11 |
| F09 员工全链 | 当前 Electron 创建前可信配置/auth.command 来源与多任务隔离、缓存/Key 轮换、真实 task/turn、认证异常终止且无重发、可得原生费用来源、撤销无新请求；正文与完整采集延后 | X03/T13 |

F05 逐项记录 D02-GAP-01～06：五项已确认产品规则与有界周期/缓存证据按架构 12.3 验收，企业/祖先额度按 EB01–EB06 跟踪接入验收，历史成本冻结继续按 D02-GAP-03 跟踪。新增人民币价格采用、Organization/Tag 显式周期与 null→LIMIT/REMOVE、可信全路径 Key、组织变更、原生广播失败/断连/多 worker 与升级复测；不靠旧 Java 测试证明新行为。产品估算不保证保守上界，独立付费验收累计费用控制和运行资格未满足前仍不执行付费调用。

本次只交付设计与合同一致性；所有代码迁移、运行与全链通过状态由新实施证据确认。历史接续记录在下方保留，其已验证含义仅限原实现与当时范围。

管理前端按[MF01–MF13/V01–V06 分期](litellm-management-frontend-design.md#9-待验证验收与开发顺序)交付：本期验人民币价格、多层预算、可得原生统计/日志、现有业务来源与 Key、逐路径权限及缺口状态；MF09 整项及完整事件采集依赖部分延后，不作为本期失败或通过项。本期已开放能力须有真实 API/浏览器证据。本次静态对照不将任何 MF/V 项记作运行通过；历史原生/Java 局部报告维持原范围。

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

新增 [原生目标运行时构建](../../management/litellm-runtime/README.md)，从干净固定提交导出源码，安装 core 1.106.0 / enterprise 0.1.76 / extras 0.4.108 的实际 wheel，冻结 Python/Cargo 锁并要求 Rust 1.98.0。独立 profile 和镜像标签记录 cost-replay-v1 补丁；校验实际包版本、导入位置、已编译桥、目录/schema/Prisma 引擎及镜像内清单。真实接口测试新增显式目标模式、Rust 函数调用和重启断言，默认源码夹具不静默替代目标镜像。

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

三次调用捕获的 14 个完整容器 ID、8 个卷及 2 个隔离网络均核对清理。417 项暂存内容与固定参考保持，付费推理仍 0 / CNY0.00、原 CNY1.00 上限不变。运行方式见 [测试说明](../../management/testing/README.md#原生管理公共-http-正向合同)，证据见 [本轮报告](../../management/testing/results/litellm-native-v1-public-http-20261016.json)。下一步继续真实浏览器正向入口、主体/Key 生产装配及可信 Main/client/真实 app-server，再补诊断/激活/退役和 T13。


### 2026-10-16：真实浏览器原生正向链（部分完成）

新增 opt-in Playwright 正向用例，使用真实 Chromium、打包前端/Java、业务 PG、独立原生 PG、两个 Redis 和已核验的固定目标 LiteLLM 镜像；原生管理通道走临时 CA/固定服务证书 HTTPS，不替换页面响应、不注入授权 mock、不调用 Provider。Provider/模型空草稿通过真实管理 API 准备；P05 凭据、M07 完整映射和 M11 三项合成 CNY 价格均从真实页面输入并提交。三个写请求分别只出现一次，均携带原生合同头；随后核对原操作、原生加密凭据/模型记录及业务不可变成本样本，未新增旧 secret 记录或价格项。

凭据写入回执不提升为采用证据；价格候选回读与声明匹配，但币种依据、冻结及实际采用仍待核验，注册操作保持 RECOVERY_REQUIRED / NATIVE_MODEL_CNY_SOURCE_UNVERIFIED，业务模型仍未启用。两次执行同一完整浏览器场景均通过；首轮保存证据时发现默认 HTML 报告记录合成凭据输入，已仅删除该轮生成 HTML、保留 JUnit/终端日志/无秘密运行时证明，并将原生 opt-in 报告限制为 list/JUnit、运行时证明独立落盘后复跑通过。trace/截图/video 保持关闭。测试类型和定向 lint 通过；本轮无产品代码变更，因此沿用上一轮已构建的前后端产物。

两次执行合计 14 个完整容器 ID、4 个卷、2 个隔离网络及对应标签库存均核对回收；复跑捕获的临时 TLS 目录也已删除。固定参考及原授权检查保持，417 项暂存字节保持；累计付费推理 0 / CNY0.00，原 CNY1.00 上限不变。此证据只补齐管理端真实浏览器原生写入，不等于有效授权 EB01–EB06、实际人民币扣费、完整费用冻结或全部服务采用。主体/Key 生产装配、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放。运行方式见 [测试说明](../../management/testing/README.md#真实浏览器原生管理正向链)，证据见 [本轮报告](../../management/testing/results/litellm-native-v1-positive-browser-20261016.json)。


### 2026-10-16：原生主体生产装配与无授权查询恢复（部分完成）

`NativeManagementConfiguration` 在原有可选管理通道中装配 `NativeV1AdminAdapter`、`NativeSubjectService` 和 `NativeKeyBindingResolver`，主体装配显式要求 CNY；构造不发送原生写入、不签发执行 Key，也不要求交付 Redis。未启用管理通道时无需 TLS/主体配置。原生预算及 Key 元数据改用独立 `NativeProtocolJson` 保留数字和小数精度，成本证据复用同一编码器，公共金额字符串与安全整数展示合同保持。以真实项目 Jackson 模块复现预算小数和超过 JavaScript 安全整数范围的组织版本被编码为字符串，原失败证据保留；修复后数字类型、18 位小数、完整受信主体/祖先标签、原有严格解析和成本注册回归通过。错误 Key 回执的重复字段、尾随内容和非法 UTF-8 保持 UNKNOWN，不交付材料。

接入同时发现首次 setup 直接递增实例组织版本而未同步 AI 控制版本；真实并发初始化回归复现不一致，修复为复用 `store.bumpOrgVersion()`，在原事务中更新实例版本、控制版本/epoch 及组织变更 outbox，审计失败整体回滚。原生数据库 UTC 无时区时间的测试读取显式指定 UTC，未为断言修改生产周期。

扩展真实 `NativeManagementPublicHttpIT`，在现有公共 P05→M07→M11 链后，通过实际 Spring 主体服务连接同一精确安装运行时：首次创建独立 Budget，核对 100.01 原生数值、1mo 和冻结的未来重置时间；Organization 仍被原授权检查拒绝，CREATE_BUDGET 为 OBSERVED、CREATE_ENTITY 为 UNKNOWN，映射保持 PLANNED。再次处理只查询原 Organization，原生访问日志确认创建仅发送一次，原预算/原主体/原命令结果及原发送版本保持，改初始额度冲突被拒绝。Desktop 身份不能计划或初始化主体，未核验组织不能生成受信 Key 绑定，原生执行 Key 行仍为零。本项主体验证走内部生产服务，尚未新增主体公共 API，未完成执行 Key 签发/撤销路径迁移。

本轮保留 core 1.106.0 / enterprise 0.1.76 固定源码与授权检查，没有 license mock 或绕过，运行时使用已披露的成本重放补丁。有效授权 EB01–EB06、实际 CNY 费用冻结和预算执行仍未验收。下一步迁移 `GatewayCredentialIntentService`/`GatewayCredentialService` 及 `NativeCredentialConfiguration` 的实际执行 Key 路径：冻结原生模型/价格与受信完整组织快照，明确历史记录合同，在签发/领取/派发前复核并处理撤销；之后接可信 Main/client/真实 app-server，再完成诊断、激活、退役与 T13。实际独立回归数及资源回收记录见 [本轮报告](../../management/testing/results/litellm-native-v1-subject-assembly-20261016.json)，运行方式见 [测试说明](../../management/testing/README.md#原生主体装配与无授权恢复)。累计付费推理仍 0 / CNY0.00，原 CNY1.00 上限与 417 项暂存字节保持。


### 2026-10-16：执行 Key 原生合同与领取协调器（部分完成）

V047 为每条执行 Key 冻结合同：历史记录保留 LEGACY_PACKAGE_V1 与原路由；新原生记录固定 LITELLM_NATIVE_V1、原生模型/价格版本、受信任务员工和完整 Organization/User/直接部门 Team/全部祖先 Tag、组织版本及 policy epoch。未核验主体、缺失原生价格路由或失效的原始 Provider 凭据来源拒绝签发，不回落旧合同；未激活的原生候选不改变仍选中历史价格的合同。原生产意图、生成准备与可选 Key 运行时已接入该解析器，未新增签发公共入口。

签发仍先提交唯一 ISSUE_UNKNOWN 发送机会，再在 PG 事务外调用对应原生适配器；领取继续使用加密 Redis、单次 GETDEL 和临时字符数组清零。签发、激活、领取及其提交检查当前归属/价格/原凭据来源，组织移动、epoch/版本变化或凭据取消时拒绝继续使用。撤销和 UNKNOWN 清理按原合同与原快照查询/删除，即使当前解析器不可用也不重绑定或重发。历史未知结果不会因升级获得新发送机会。迁移不生成 Key、交付或资格记录；重复迁移及后段 DDL 故障回滚均已验证。

本轮 135 项不同场景通过，含新增 26 项真实 PG/加密 Redis + 明确原生 API mock、相关迁移/准备和 7 项真实公共 HTTP 回归；既有 LiteLLM 1.104.2/enterprise 0.1.71 仅用于历史合同回归，不算固定目标证据。开发过程中的编译、DDL 语法和夹具错误及修正保留记录。固定 core 1.106.0 / enterprise 0.1.76 参考源码及授权校验保持，没有 license mock 或绕过；本轮未运行目标环境正向执行 Key 推理，也未完成 Main/client/真实 app-server 采用、派发前复核及并发/轮换/重启隔离。主体公共工作流、实际 CNY 全费用/全部服务采用、有效授权 EB01–EB06、诊断、激活、退役及 T13 继续开放；A11 仍延期。累计付费推理 0 / CNY0.00，原 CNY1.00 上限及 417 项暂存字节保持。证据见 [本轮报告](../../management/testing/results/litellm-native-v1-execution-key-contract-20261016.json)；复现方式见 [测试说明](../../management/testing/README.md#执行-key-原生合同回归)。


### 2026-10-16：原生主体初始化管理页面（部分完成）

新增企业管理员专用 `/admin/native-subjects` 和菜单，使用现有业务部门/员工选择器及固定 `LITELLM_NATIVE_V1` 版本头。创建计划只保存原始意图；企业要求正额度，部门明确 LIMIT/REMOVE，员工首次 REMOVE/null；金额保持字符串，零值不转成不限额。原生主体/Organization/Budget/直接部门 Team、原重置时间和各步骤只读，原初始化额度不冒充当前预算。`VERIFIED` 仅表示初始化关联已核对，不代表 CNY 费用、授权、缓存或执行 Key 可用。

明确区分“初始化或推进未发送步骤”和“只核对原结果”。提交前重读完整主体及步骤；版本或步骤变化时不 POST，显式重读后清除原因并重新确认。双击只生成一个命令，未知提交只保留原命令身份，控制器不保存重发回调；400/422/5xx/超时均先查原命令，查询 404 不证明未提交，不重发。409 需明确读取后才能确认新动作；错误合同/主体/动作/expectedVersion/命令信封不能接受，旧身份及关闭后的迟到结果不回填。顶部查询操作可导航到已验证原生回执对应的当前主体步骤，导航不执行写入。

详情 404 清除旧主体，401/403 清除页面和表单；瞬时读取失败保留原初始化事实并提示可能过期，动作禁用到成功重读。列表/详情前台 60 秒读取，隐藏暂停。无原生管理通道时仍可查询保留的业务 PG 元数据。真实固定运行时浏览器链保留原授权检查：原生 Budget 建立并核对，Organization 创建仍 403，步骤为 OBSERVED/UNKNOWN、映射 PLANNED；显式核对及原命令查询不重发创建，不生成执行 Key。合成页面响应另行标注，不能作为企业预算执行证据。

测试数量、镜像/安装清单、失败修复及逐项资源回收见 [主体页面报告](../../management/testing/results/litellm-native-v1-subject-ui-20261016.json)。未修改 Java、迁移、Desktop、app-server、固定参考或授权检查；原 417 项暂存字节保持，未暂存/提交/部署，付费推理仍 0 / CNY0.00，原 CNY1.00 上限保持。下一步接预算调整与同步工作流；有效授权 EB01–EB06、完整 CNY 费用/服务集合采用、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放，Goal 未完成。


### 2026-10-16：首请求确认决定

2026-10-16 用户已接受“网关首请求确认”。启动真实 turn 本身不授予上游发送许可；网关对到达的已认证请求设置有界等待，Main 取得真实 turn ID 后通过受认证签名操作确认原 task/generation/binding/lease 与当前业务权限，确认和请求须指向同一受限 Key、原生实例及原 attempt。超时、退出、撤销、来源/关联不符均不得向上游发送。网关收到 Key 的认证请求才提供采用观察，本地 byte 消费、领取回执和 Main 自报均不能代替；该设计已确认，真实 Electron/native 正向链及 OS 进程来源仍待实现与验收。原生 `x-client-request-id` 为 thread ID，不能当成 turn、唯一请求或一次发送凭证。工具续接和多次模型调用各自按原逻辑请求/attempt 处理；认证异常按[当前终止策略](litellm-integration-architecture.md#521-认证异常终止调用)中断调用，不继续 401 自动恢复。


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

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](../../management/litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](../../management/testing/results/litellm-native-authentication-hook-20261016.json)。


### 2026-10-16 原生认证终止至 Java/PG 联合验证

固定 core 1.106.0 / enterprise 0.1.76 镜像中的实际原生 Key，已覆盖删除、过期、封禁后的 Responses 认证失败，并通过项目 Python 回调、物理 mTLS、Java 入口和实际 PostgreSQL 取得原任务/generation 的不可变拒绝回执。数据库拒绝写入回滚时，调用仍中断且没有持久回执；移除注入故障后的显式新请求才写入成功。调用者直接提交已知 Key 摘要无法选中原任务。实际镜像清单及五个策略模块摘要逐例核验。

业务、运行端、价格准备和 Java 侧 Key 映射仍为明确内部夹具；原生 Key 由实际原生管理 API 创建。该结果不代表 Java 真实 Key 签发/交付、独立运行端资格、正常首请求确认/发送、Main/native 完整链或正式企业 CNY 预算验收。生产正常推理继续默认拒绝。Codex core/app-server、参考源码与企业授权检查未改；付费推理累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。命令、回归结果、失败记录与清理结果见[联合验证报告](../../management/testing/results/litellm-native-authentication-mtls-20261016.json)。

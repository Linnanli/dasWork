# LiteLLM 企业及祖先部门额度设计

> 历史快照范围（2026-10-30）：保存本次统一前的方案、阶段状态和证据，正文中的“当前/本轮/下一步”仅适用于其记录日期；不作为新业务目标或新链通过结论。现行内容见[litellm-enterprise-budget-design](litellm-enterprise-budget-design.md)；替代关系见[统一 ADR](../adr/2026-10-30-litellm-confirmed-business-alignment.md)。本快照只增加范围说明并将同批文档链接指向历史版本，原正文与证据结论保留。

> 2026-10-27：PF01–PF08 已完成约定的本机单 worker、Docker Compose/mock 开发与验收，见[当前源码验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。Java 在变化时计算并同步 D01，LiteLLM 执行请求时模型权限；业务控制采用一次最终原子准入，无独立发送许可。目标合同见[性能设计](litellm-native-performance-design-history-20261030.md)，产品剩余任务与正式验收条件见[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。以下按日期保留的旧记录仅表示当时状态。

> 2026-10-21 当前范围以[第二版分支范围](litellm-native-current-scope-history-20261030.md)为准：保留完整企业桌面及必要授权控制；AGT、治理产品、可靠正文/完整采集与独立进程证明不属本期。本文后部按日期追加的旧方案、迁移编号和验证记录只作历史证据。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](litellm-integration-architecture-history-20261030.md#522-首期业务控制与独立证明延期)。

日期：2026-10-15。状态：按用户要求采用 LiteLLM 企业版原生预算能力；开发测试已有有界证据，Java 适配、正式授权环境及真实 Desktop 全链待验收。本文细化[接入架构](litellm-integration-architecture-history-20261030.md)的 D02-GAP-01，替代此前“仅开源版、企业及祖先额度无原生落点”的设计。历史 ADR 与报告保留原结论。

## 1 决策与保证范围

企业额度使用 Organization，部门及任意深度祖先额度使用多个 Tag，员工额度使用 User。Java 计算组织路径、配置预算及创建受限 Key；请求前检查/预占、请求后费用更新和释放全部由 LiteLLM 执行。Java 不建立余额、金额预留、扣费账本或第二套估算器。

“硬额度”在本方案中表示：每次请求都必须接受企业、全部适用部门和员工的原生预算约束，任一层被原生机制拒绝，就不能发送上游。采用 LiteLLM 的请求前估算和共享预占，不再要求旧 D02 的 Java/PG 全层同事务金额预留，也不承诺实际费用绝不超额。估算偏低、跨月迟到费用、失败/取消/TTL 释放按已确认的原生语义处理；业务一次 dispatch 与原生预算不是跨库事务。

首期仍只有人民币：定价、预算、消费与展示统一 CNY。历史成本冻结、业务执行 UNKNOWN、一次发送、模型授权 D01 和独立运行资格按原合同继续执行。

## 2 版本、许可与验收边界

- 目标验证组合为 LiteLLM core `1.106.0`（参考提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`）、enterprise `0.1.76`；最终部署固定镜像摘要、源码/包及配置摘要。本次只调整设计，未升级当前部署。
- 旧 `1.104.2` OSS 报告只证明当时的 User/Team 等范围，不能代替此版本的 Organization/Tag/预算缓存验收；模型、凭据、hooks 和成本配置也要完成目标版本回归。
- 开发测试可按仓库 [Enterprise License](../../reference-projects/litellm/enterprise/LICENSE.md)开展；未修改授权检查的企业版联调/验收需要有效授权，可使用官方试用。生产使用按有效企业许可及对应条款执行，不把试用或开发 mock 当作生产资格。
- 现有企业版测试以开发环境的授权判定 mock、本地上游和真实 PG/Redis 运行。它证明所测后端行为，不证明官方授权激活、真实供应商收费或真实 `/v1/responses` Desktop 链已通过。

## 3 稳定主体与预算映射

| 业务对象 | LiteLLM 原生对象 | 额度与约束 |
| --- | --- | --- |
| 企业 | Organization + 独立 Budget | 企业必填正额度；该企业全部受管 Team/执行 Key 必须归属同一 Organization；不用实例全局额度代替企业额度 |
| 部门 | 独立 Tag + 独立 Budget | 一个部门一个稳定 Tag，创建时可不限额但必须有月度周期；该部门及全部后代的请求均绑定该 Tag |
| 主部门归属 | Team | Key 的直接部门/原生组织容器，Team 归属企业 Organization；本方案不重复配置同一部门金额上限，默认 `max_budget=null` |
| 员工 | User | 员工独立可选额度和月度消费；启用并验收 `apply_user_budget_to_team_keys=true`，防止带 Team 的 Key 跳过 User 预算 |
| task/generation 的执行凭据 | 五分钟 Virtual Key | 绑定受信 User、Team/Organization 及完整部门 Tag 集，保持有限模型/路由；不按每个短期 Key 复制共享额度 |

Tag 命名使用不可变业务 ID，例如 `dw-ent-<enterpriseId>-dept-<departmentId>`；名称全局唯一、包含企业范围，不使用可变部门名称。每个企业/部门独占自己的 Budget，不能让两个部门意外共用一个预算对象。Java 保存业务 ID → 原生 ID/Budget ID、组织版本、绑定摘要及同步状态，spend 权威仍在 LiteLLM。

例如“企业 E → 研发部 A → 平台组 B → 员工 U”：

```text
Organization E：10,000 元/月
Tag A：3,000 元/月（包含 A 及所有下级）
Tag B：1,000 元/月（包含 B 及所有下级）
User U：200 元/月
执行 Key：user=U，team=B，organization=E，tags=[A, B]
```

一次费用 10 元分别进入 E、A、B、U 的各自统计，这是同一笔请求的不同汇总维度；企业总消费不能通过相加祖先与子部门 spend 得到，否则重复统计。B 的兄弟部门请求也绑定 A，共享 A 的额度，但不绑定 B。

LiteLLM Tag 是扁平对象，没有本产品部门树语义。Java 必须计算“当前主部门及其全部祖先”的去重集合；不能只绑定叶子 Tag、只在请求正文传 Tag，或期待 Team 自动向上递归。预算 Tag 不授予模型权限，D01 由 Java 在变化时计算并同步，LiteLLM 按原生模型限制执行请求权限；不再逐请求回 Java 重算。

## 4 主体创建、周期与额度更新

### 4.1 创建与首次消费

1. 创建企业时配置独立 Organization 及必填预算，创建部门时配置 Team、独立 Tag/Budget，创建员工时配置 User。对象写入与业务库不在同一事务，沿用原命令/operation 查询核对未知结果。
2. Organization/Tag 的预算优先通过 `POST /budget/new` 显式创建：配置 `budget_duration="1mo"` 和下一次 Asia/Shanghai 自然月月初 00:00 对应的 UTC `budget_reset_at`，企业传正 `max_budget`，可选部门传 `null`。随后 `/organization/new` 或 `/tag/new` 绑定返回的 `budget_id`；User 通过 `/user/new` 配置 null+1mo。启用原生重置任务，时区 Asia/Shanghai、重置时间 00:00。
3. 定向查询对象/Budget，确认稳定归属、金额、周期及未来重置时间，再允许签发执行 Key。Tag 不能只以 `/tag/new` 的 HTTP 200 作为就绪：现有测试观察到直接创建预算的初始 `budget_reset_at` 为 null，首次重置附近出现 spend 未保留，原因未完整定位；显式 Budget 初始化后首笔消费保留的路径已通过测试。
4. 正金额 Tag 的显式周期路径已有证据；不限额 Tag/Organization 从创建开始持续记消费、以后首次设限及后续自然月重置，还须在目标版本联合复验。不得把旧 User/Team 结果直接算作这些层已通过。已有无周期对象单独迁移，未核对前不开放受管执行。

Java 只配置并核对原生周期；不自己执行月结、不清 spend、不首次汇总回填。创建阶段的 `budget_reset_at` 初始化是原生配置，和以后只改额度的规则不冲突。

### 4.2 以后只修改额度

管理员提交业务主体、明确 LIMIT/REMOVE、金额及原版本/命令；Java 从受信映射选择原生对象，浏览器不能提交 native ID、spend、周期或 Tag 集。

企业 LIMIT 经 `/organization/update` 修改额度；部门 LIMIT 经 `/tag/update` 修改额度；员工经 `/user/update`。只提交受信对象标识与 `max_budget`，不重发 `budget_duration`/`budget_reset_at`，不重新绑定新 Budget，不重建主体。已用 60 后设 100 的目标是保留已用 60；是否允许请求由原生估算与剩余额度决定，Java 不另算权威余额。

部门/员工允许 REMOVE → 自身 `max_budget=null`，其他适用层继续约束；目标版本必须验证 null 的实际持久与缓存行为。企业缺项/null/REMOVE 拒绝，数值 0 的产品含义仍未决定，返回 `REQUIREMENT_GAP`。下调至已消费以下不抹去消费，新请求按原生规则拒绝；在途请求及费用继续核对。

### 4.3 缓存与生效状态

目标版本 `/tag/new`、`/tag/update`、`/tag/delete` 源码已有 `evict_and_broadcast`，优先调用实体管理端点使用原生失效机制；不要用裸 `/budget/update` 修改已绑定预算后假定所有实体缓存已刷新。Organization/User 与 Tag 更新必须逐层完成双实例、多 worker 的运行验收。

旧 1.104.2 Team 的 `team_id:<ID>` 补发协议仅是旧版本证据，不能照搬成 Tag/Organization 缓存键。目标版本如仍有广播缺口，Java 仅在核对正确缓存键和内部协议后补发原生失效通知，不修改预算 counters/spend，不用 `/cache/delete`/`flushall`。额度写入与缓存同步分别显示；异步 Pub/Sub 无全 worker ACK，PUBLISH 成功和页面重读都不等于全量生效。未确认新额度的实例应由部署入口隔离；恢复复测后再接流量。

## 5 执行 Key、原生预占与并发

1. Java 根据当前企业、员工主部门和组织版本计算完整部门路径，核对全部主体存在及周期就绪。调用 `/key/generate` 绑定受信 `user_id`、`team_id`，核对 Team 的 `organization_id` 及 Key 回读的 `org_id`（生成请求字段为 `organization_id`）；Key 的服务端持久元数据绑定完整预算 Tags（目标版本生成/查询合同中的 `tags`/`metadata.tags`），同时按当前已同步有效权限限制所选单个模型/路由与 300 秒期限；空集不签 Key，同步失鲜不交付。创建后定向查询核对，不匹配不交付。
2. 员工不能改变预算主体或预算 Tag。受控入口拒绝覆盖相关字段，目标最终准入只定向核对必要绑定/业务版本，不重算组织树/模型授权；不能以客户端 `metadata.tags` 作为预算身份。已有测试验证空 Tag/替换 Tag 不能移除 Key 上的 Tag，但真实 Responses JSON/SSE 及全部别名仍要复验。
3. LiteLLM 检查所有适用预算，使用共享原生预占后才向上游发送；费用完成后更新原生 spend。任一层拒绝不能调用 Provider，Java 只映射拒绝及原生状态，不执行第二次预留/结算。原生失败释放不解除业务 UNKNOWN 或一次发送占用。
4. 所有接流量进程连接同一 LiteLLM PG，并显式配置同一 **`general_settings.coordination_redis`**；只有 `router_settings.redis_*` 不足以启用本预算协调。`disable_budget_reservation` 不得设为 true，使用 `fail_closed_budget_enforcement=true` 并实测断连/故障拒绝；未知价格不能按免费放行。鉴权缓存 Redis 和预算协调的配置分别核对。

诊断 Key 也绑定所属企业及固定诊断主体的受信部门路径；检查自身的次数、期限和费用限制叠加执行，不能通过无组织 Key 绕过企业预算。

已测两网关共享父 Tag 上限 0.05、每请求原生费用/估算 0.028：8 个并发请求中 1 个成功、7 个预算拒绝，父/子 Tag 最终 spend 均为 0.028。它证明该配置与该负载的共享预占，不能推广为任意并发/故障/估算下绝不超额，也不能代替 Organization + User + 全祖先 Tag 同时生效的产品验收。

## 6 调岗、部门移动与历史归属

组织/主部门变更在 Java 提交新组织版本、policyEpoch/outbox 和审计，计算受影响后代与员工的权限/预算路径，并同步原生限制及撤销旧 Key。覆盖活动、准备/待领取和轮换候选，不等五分钟 TTL。Java 保存是期望变更，不等于全部网关已撤权；须核对实际接流量范围的 Key/缓存，确认旧 Key 被原生拒绝后记录生效版本。未确认时限制新签发/采用；旧 Key 无法确认阻断时采用经验证的网关拒绝或入口隔离。失败重试、乱序及多副本处理见[性能设计第 3 节](litellm-native-performance-design-history-20261030.md#3-权限计算投影与生效)，不能改用每次完整 Java D01 复核代替同步闭环。

不原地把旧请求改成新 Tag，不把旧 spend 转移/清零。已接受的在途请求保留请求时企业/部门路径及 Key 来源，迟到费用按原生机制记入原绑定对象及实际更新周期；调岗后的新请求采用新路径。重命名保留原 ID/Tag/Budget；删除或归档须保留被在途/UNKNOWN/费用/历史查询依赖的原对象，不能用重建消除预算消费。

消费读取权限由 Java 按本产品规则执行，不能继承原生当前 Team 成员关系授权就返回员工完整数据。本管理端首期 User.spend 仅企业管理员可见；部门管理员该字段固定 null+NOT_AUTHORIZED，额度/周期/限制解释分别验权，禁止通过比例或差额泄漏隐藏消费。部门人员用量仅查询当前授权与发生时部门/祖先快照的交集，调岗前的迟到消费保持原归属；来源无法表达该范围时返回未支持或拒绝。TeamMembership 的成员消费属于独立 Team 统计，非必接字段，不替代 User/Tag 预算计数器，不为页面增设成员预算。

## 7 原生 API 与实施分工

PF01/PF02 增补 Java 受控的 Team/员工/Key 模型限制同步及缓存生效核对；具体固定版本接口/限制交集须先验证，不因原有预算 API 通过而认为模型权限同步已通过。Team 仍表示直接部门，允许承载受控模型限制但不重复部门金额上限。PF03–PF08 优化 Java 请求路径，不重写原生金额预占/费用算法。

| 能力 | Java 适配调用 | 约束 |
| --- | --- | --- |
| 企业 | POST `/organization/new`；PATCH `/organization/update`；GET `/organization/info` | 固定企业映射及 Budget，查询后核对 Team/Key 归属；不是实例全局预算 |
| 部门预算 | POST `/tag/new`、`/tag/update`、`/tag/info` | info 输入 `{"names":[...]}`；一个稳定 Tag/Budget 对应一个部门；不配置 Tag 模型路由/授权 |
| 月度预算初始化 | POST `/budget/new`、`/budget/info` | info 输入 `{"budgets":[...]}`；初始化周期后绑定 Organization/Tag；后续额度通过实体端点修改并核对缓存 |
| 员工与部门容器 | POST `/user/new`、`/user/update`、`/team/new`；GET `/user/info`、`/team/info` | User 独立额度；Team 绑定 Organization，不重复部门金额约束；组织成员关系按目标 API 验证 |
| 执行 Key | POST `/key/generate`、`/key/delete`；GET `/key/info` | 有限模型/路由、受信主体及完整 Tags、300 秒；原结果未知先核对 |

全部是服务端私网白名单调用，master/管理 token 不进入浏览器、员工 Key 或日志。管理页面继续由本项目开发，预算页按企业/部门/用户展示额度、原生消费、来源/周期/同步状态；不直接开放 LiteLLM 管理 UI 或任意原生 JSON 代理。

T08 负责原生 API/映射/周期/Key 绑定；X01 负责原生执行与费用来源/拒绝/故障；T05/X03 负责组织版本、撤权及真实新 Key 采用；T07/T12 负责页面。Java 可以开发这些薄适配；正式授权与真实运行验收在相应集成阶段完成，不要求等试用才开始编码。

### 7.1 预算页面读取合同

字段、权限、时效与验收以[管理前端设计第 5 节](litellm-management-frontend-design-history-20261030.md#5-a05-多层预算字段映射)为准。企业 GET `/organization/info` 从根 spend 和嵌套 Budget 读取；嵌套投影不含重置时间，须以其 budget_id 查询 POST `/budget/info` 完整周期，关联/额度/周期一致才可使用。员工 GET `/user/info` 从 user_info 读取；每层主体的原生 ID、周期、重置时间、额度写入与缓存同步分列，不显示一笔相加的“多层总余额”。部门管理员只能看已授权人员/部门范围，不显示越权祖先/兄弟部门总额和消费。

仅读取当前预算周期，`EffectiveBudgetView.cycleMode=CURRENT`；预算按对象过滤，不接历史月份或日期范围参数，传入返回 `UNSUPPORTED_FILTER`。历史日期只用于用量统计，不影响当前预算卡。历史预算快照及人工费用核对工单已从当前设计和任务删除，不设快照表/采集任务/回放 API 或工单表/编号/写入 API；也不以 daily activity 反推历史预算 spend/限额/余额。原有调额操作历史保留。待核对仅为原请求/操作的只读来源投影，查看关联、查询原结果和刷新原生来源；自动证据按原对象关联，业务 UNKNOWN 不能因原生释放而解除。A11 可靠正文链与模型调用可信事件采集保留设计、延后开发，不属于本期预算接入/页面验收条件；预算绑定、原生执行及业务 UNKNOWN 查回仍需本期完成。

固定源码的 POST `/tag/info` 响应虽含 `litellm_budget_table`，却没有 Tag 自身 spend；POST `/budget/info` 的 Budget 本身也没有 spend。因此部门消费暂标 `SOURCE_UNAVAILABLE`，T08 先验证受支持的查询/可信原生事件来源，不能因为表中存在 spend 就宣称管理 API 已返回，也不能用日趋势汇总伪造当前预算周期消费。原生周期消费与按请求发生日统计可能因迟到费用不同。

未确认可靠的全部在途预占查询前，`reservationAmount`、`availableAmount` 返回 null。可选展示“额度与已记录消费差额（未含在途）”，仅在两项均已知且权限允许时提供，并保留来源/截至时间；不将差额用于准入。spend 是配置价格计算的网关费用，不代表供应商实扣。验收补 MF04/MF12 与 V01–V03，已通过的局部预算开发测试不覆盖这些页面数据缺口。

## 8 证据与完成条件

开发测试证据见[企业版验证报告](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-enterprise-validation-20261015/REPORT.html)、[HTTP 31 项](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-enterprise-validation-20261015/http-acceptance.json)、[并发 Tags](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-enterprise-validation-20261015/concurrent-tags.json)和[显式周期 6 项](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-enterprise-validation-20261015/initialized-tag-check.json)。开发授权 mock 的范围限制随报告保留，不能记为完整上线资格。

| 验收项 | 完成所需证据 |
| --- | --- |
| EB01 企业与组织隔离 | 两企业同部门展示名不串 Tag/Budget；企业总额覆盖全部 Team/Key；缺企业归属拒绝 |
| EB02 全层联合约束 | Organization + User + 至少三级部门 Tags 同时生效；分别耗尽任一层均拒绝且上游计数为零；调整 Tag 顺序不绕过，兄弟部门共用祖先额度 |
| EB03 并发与故障 | 双实例多 worker、共享协调 Redis、跨 Key 末笔竞争、Redis 断连/恢复/进程重启、失败释放与消费核对；记录原生估算允许的边界 |
| EB04 周期与修改额度 | 可选主体创建 null+1mo、首次消费前未来重置时间、用 60 后首次设 100、LIMIT/REMOVE/下调、缓存传播与通知丢失、次月重置/迟到费用，均不重建或清历史 |
| EB05 可信绑定与组织变更 | 客户端伪造/空/替换 Tags、跨企业 ID、直接部门和祖先遗漏、调岗/部门移动全部后代/员工/已有及候选 Key 的原生拒绝、缓存实际生效且不等 TTL，新 Key 路径与在途原归属；同月调岗及旧请求迟到后，部门管理员仍不见整体 User.spend，仅获准发生时范围用量，未知归属拒绝 |
| EB06 真实授权与 Desktop | 原版授权检查+有效 license、目标镜像/配置；网关 `/v1/responses` 分别验 JSON 与 SSE，真实 Electron/Main/app-server 验原生 SSE；核对同次请求的受限 Key、原生预算和 CNY 费用来源。本地上游测试不能替代真实收费；A11 正文可靠采集不属本期 |

EB01–EB06 分别记录开发交付、本机验收和正式验收，状态见[剩余任务总表](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。本机单 worker/mock 通过只关闭对应开发范围；有效许可、真实 CNY/收费及 EB03 多实例正向缺证据时保留待正式验收，不重新要求实现已交付功能。本文“JSON 验收”指非流式的一次性 JSON 响应；SSE 为流式事件传输，其事件也可携带 JSON。桌面由固定 app-server 使用原生流式链路，不增加桌面非流式开关或独立模型客户端。

D02-GAP-01 的状态调整为“企业版原生方案已选定、开发测试部分通过、产品接入与验收未完成”。它不再是待 Java 补齐的通用预算算法缺口；在 EB01–EB06 及适用 G01–G07 完成前也不能标记为全部关闭。


## 10 当前预算调整后端边界（2026-10-16）

V048 与专用版本化预算入口接入原 command/preview/operation/outbox。企业/部门/员工只接受业务 ID、expectedVersion、明确 LIMIT/REMOVE 与精确金额字符串；企业不可 REMOVE，零值保持 REQUIREMENT_GAP。预览仅查本地受信映射/版本，受理同事务保存不可变意图、控制版本、审计和 202 回执，浏览器不能传原生 ID/Tags/消费/周期。原命令回放只返回原回执。

原 EXECUTE 在短事务内重验当前主体/完整路径/组织版本、原会话、租约及原生未来自然月基线后，永久占用一次发送；事务外仅调用实体更新的 ID+max_budget。丢 ACK、404、超时或占用后崩溃仅查原结果，不重发。尚未开始的过期执行也不由 RECONCILE 代发，可明确取消后新命令。原写 ACK、本地匹配观察、全服务缓存采用分列；只有前两者已核对仍停在 RECOVERY_REQUIRED/VERIFYING_NATIVE，CACHE_ACK_UNAVAILABLE，不能显示全实例已生效。没有新增金额账本、历史预算快照或人工核费工单。

当前预算调整仅有后端开发证据，管理页仍只读；真实固定运行时的原生企业额度修改、有效授权 EB01–EB06、完整 CNY 费用与全服务采用未通过，不能据此签 Key 或授执行。本轮共 195 项不同用例通过：45 项单元、143 项 PG 集成及 7 项真实 HTTP，含 53 项新增；重复单元运行不重复计数。首轮 SQL 失败、测试预期修正和 HTTP 旧迁移断言均保留原记录。测试、首轮迁移失败修复及资源回收见 [本轮报告](../../management/testing/results/litellm-native-v1-budget-adjustment-20261016.json)。未修改企业授权校验、Desktop 或 app-server；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变。

完整 HTTP/金额/恢复合同见 [T01 2.7](litellm-a04-t01-contract-checklist-history-20261030.md#27-当前原生预算调整合同)。


### 2026-10-16：当前预算调额页面与原命令查回（开发验证）

`/admin/budgets` 已接企业管理员专用 control → 预览 → 明确确认 → 调额受理 → 原操作进度。部门管理员维持范围过滤的只读视图；无 VERIFIED 映射显示未就绪，不出现提交入口。金额保持十进制字符串，拒绝零、指数、符号及格式超限；企业不能移除上限，部门/员工明确 REMOVE/null。仅提交业务对象与版本化原意图，不传原生 ID、消费、重置时间或币种，不建立金额账本。

预览失效、输入变化或版本变化必须重新预览确认；双击同步锁只允许一次提交。提交超时、5xx、错误回执及查询 404 只保留原命令编号查回，不保存重发回调。受理回执校验原命令、BUDGET_ADJUST、完整业务对象及 operationId；顶部查询操作可返回对应预算对象/原进度。RECONCILE/CANCEL 仅依据重新读取的原操作当前允许动作，预算恢复页面没有 RETRY。来源瞬时故障保留原编号与待查弹窗，暂停新调额；失权或对象/身份/会话切换清除旧视图并隔离迟到结果。

写入回执、本地原结果观察与全部执行缓存采用分别展示，VERIFIED 不显示全部生效；币种、在途和精确余额缺口保持。当前币种未核验的原生数值不贴人民币标签。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。前端合同及验证边界详见 [调额页面阶段报告](../../management/testing/results/litellm-native-v1-budget-adjustment-ui-20261016.json)。浏览器正向调额使用明确页面响应夹具；真实隔离后端验证权限、未就绪与查询回归，不能替代有效授权的企业额度修改验收。上一阶段 195 项后端证据单独保留，不计为本轮重跑。

用户已接受网关首请求确认顺序；接下来实现受信 Main/真实 turn/网关有界等待的签名绑定，并补齐实际运行端来源、完整 CNY 成本/服务集合采用、诊断/激活/退役及全链验收。企业授权检查、固定参考和 app-server 保留；付费调用仍 0、费用 CNY0.00、原累计上限 CNY1.00 不变，不暂存、提交或部署，整体 Goal 继续开放。

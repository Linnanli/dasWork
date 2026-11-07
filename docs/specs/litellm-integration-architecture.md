# LiteLLM 接入架构设计

> 2026-11-07 范围调整：本期目标为单个 LiteLLM 服务实例。多实例部署、相关实现、跨节点预算／权限／缓存协调及专项验收延期至 [Issue #8](https://github.com/Linnanli/dasWork/issues/8)，详见[后期计划](litellm-multi-instance-deferred-plan-20261107.md)。下图中的 LiteLLM 按本期单实例理解；部门及全部祖先 Tag＋Budget、多个员工／客户端的业务能力及既有职责边界继续保留。多实例历史结果不作为本期已交付或正式通过的依据。

更新：2026-11-02。依据[已确认业务决定](litellm-integration-business-logic-review-20261028.md)与[当前范围](litellm-native-current-scope.md)。本文件是目标架构；旧链路仍在运行时代码中，迁移状态由[执行计划](litellm-a04-implementation-plan.md)唯一维护。整理前方案和日期记录见[历史快照](litellm-integration-architecture-history-20261030.md)。

## 1 组件与数据所有权

```mermaid
flowchart LR
  Admin[管理前端] --> Java[Java 身份、组织与业务管理]
  UI[桌面 Renderer] --> Preload[白名单 preload]
  Preload --> Main[Main 登录与私有凭据]
  Main --> Java
  Main --> Client[AI-free client]
  Client --> App[Codex app-server]
  App --> Lite[LiteLLM 原生认证、模型权限、预算]
  Lite --> Hook[Hook 用户与会话检查]
  Hook --> Java
  Lite --> Provider[供应商]
  Java --> API[LiteLLM 私网管理与查询 API]
  API --> Lite
  Java --> BusinessDB[(业务 PostgreSQL)]
  Lite --> NativeDB[(原生 PostgreSQL 与 Redis)]
```

图中 Hook 是同次模型请求的必要检查，检查失败或不可用即拒绝向供应商发送；不是旁路通知。具体回调时机按固定版本验证，不能在 Java 检查前已发送上游。

| 层 | 权威职责 | 不承担的职责 |
| --- | --- | --- |
| Java | 账号/登录会话、组织及 D01 计算、可信主体映射、Key 与会话关联；原生管理接线、权限过滤及必要状态/审计 | 不代理模型推理，不逐请求校验模型权限，不计费/预占，不建统计账本或复制原生库 |
| LiteLLM | Provider/模型/供应商凭据、Virtual Key 原生认证及模型限制、费用日志、原生预算/限流、管理和统计 API | 不拥有 Java 组织树与登录会话 |
| Hook | 经受认证服务通道向 Java 查询账户、会话、Key 归属；拒绝无效或不可确认的关联 | 不持久登记请求、不等待 Main 签名、不计任务次数或累计期限、不另加零授权检查 |
| Main | 登录 Token、会话 Virtual Key、本机 owner、可信运行配置与助手取密、中断/原结果查询 | 不把秘密交 Renderer，不建立 LLM client，不声称证明 OS 或官方程序身份 |
| AI-free client / app-server | 原生连接、生成协议、thread/turn、模型执行、sandbox、审批和工具 | 不改变 app-server 源码来伪造协议能力 |
| 页面及 preload/shared | 管理表单、脱敏状态、白名单业务入口及 schema | 不接原始 RPC、管理凭据、已保存 Key 或通用宿主文件系统 |

业务 PG 与 LiteLLM PG 为逻辑隔离数据库及服务账号，不要求部署两个 PostgreSQL 服务实例。Java 只调用原生 API，不直读写原生表或预算 Redis counters。LiteLLM 自有 PG/Redis 的持久化、缓存及预算协调仍按部署验证；企业会话/交付缓存与其分开。

## 2 身份、凭据与组织

管理端使用正常用途 Web 会话；Desktop 登录 Token 只用于 Java 业务接口；Virtual Key 用于模型请求；Master Key 仅由受控服务端管理。Supplier API Key 只保存于 LiteLLM 原生凭据存储，Java 接收时不写入可恢复秘密副本。Main 保存自己的登录和模型凭据，不等于 Java 建供应商秘密库。

D01 继续复用已有组织继承计算：企业有效模型集合与所有适用显式允许集取交集，再减去适用拒绝集；INHERIT 不加交集，EXPLICIT 空集拒绝全部。Java 在组织/授权/配置变化时计算并同步原生限制；模型请求由 LiteLLM 校验。原生空 `models` 不能未经验证当作拒绝全部，正确映射及零授权拒绝由实施核实，不添加 Java 请求时补检。

企业为 Organization + Budget；全部部门祖先为稳定 Tag + 独立 Budget；员工为 User；Team 仅表示直接部门并归属企业，不重复部门预算。Tag 不授予模型权限。Key 绑定可信完整路径和有效模型集，客户端不能指定原生主体、Tags、api_base、Provider 密钥或扩大路由。

## 3 正常登录和模型请求

1. Java 签发正常用途 Desktop 登录会话，使用服务端会话时长配置，默认 24 小时（86400 秒），不续期。成功登录后立即创建该员工＋客户端会话唯一的 Virtual Key 并交付 Main；不等待 task/thread 或首次请求。受限改密会话不授模型使用资格。
2. Java 用签发时刻加本会话时长计算 `session.expiresAt`；LiteLLM `/key/generate` 接收同一时长的原生 `duration`（默认 `24h`），按原生创建时刻计算 Key 到期。两者分别计时，不要求时间戳相等，不扩展绝对到期接口。时长由 Java 的单一配置来源提供并固定于本次会话，后续配置调整只影响新会话；可从已有签发/到期事实还原时长，不为此新增配置镜像或状态表。
3. 同一 Key 覆盖多个获授权模型并跨对话使用。登录成功与模型凭据就绪分别表达；结果未知先查原关联，交付重试取回原 Key 及原生实际到期值，不重新创建或发送 duration 延长既有 Key。仅在已确认未创建且原会话仍有效时，才可完成首次创建。
4. Main 经现有受认证助手/私有通道把 Key 供给 app-server。模型选择仍通过业务目录与受控配置完成，不能把共享 Key 解释为不同员工共享本机 owner。
5. app-server 发送模型请求。LiteLLM 执行原生认证、模型权限、预算/限流；Hook 根据实际认证 Key 的服务端关联核对用户/会话及归属。即使 Key 的原生期限晚于 Java 会话，Hook 仍拒绝失效会话；Key 先到期则原生拒绝。Java 不要求请求登记、Main 证明、任务计次或发送许可。
6. 各层保留请求 ID、已有 thread/turn 关联和脱敏结果。原生费用从 LiteLLM 查询；缺日志不补零，不新建登记、价格冻结或完整采集平台。

网络超时、原生预算/限流和既有必要并发控制继续由原负责层承担。未知执行只查原结果，不能自动补发；不把删除旧发送许可记录解释成放开未经验证的重试/fallback/cache 或其他入口。实际受管入口及开关按现有白名单、固定版本和受影响验收处理。

## 4 变更、失效和中断

Java 分别管理登录身份与当前业务授权。普通调岗、组织路径及模型授权变化不递增 `auth_version`，保留数据/组织版本并触发既有 D01 重算；不改写旧会话中的认证版本。认证版本校验、禁用/密码重置等既有安全撤销继续保留，管理角色/管理范围收窄等独立规则不因普通调岗调整被取消。

组织、Team、Tags、模型授权变化按原地更新现有 Key 实施，保持原会话归属、Key 身份和到期时刻，不恢复五分钟周期轮换。同步失败显示未完成，由管理员重试；旧权限可能继续有效，不因此撤销会话、不另加 Hook 模型检查或后台重试平台。超时/部分成功先读原生现状，按最新授权完成剩余操作，防止旧重试覆盖新授权。

同步复用现有会话 Key 服务：最新业务数据 → D01/可信组织绑定 → `/key/update` → 原 Key 读回及效果核对，覆盖全部受影响的有效客户端会话，不重写 duration。需要调整 Team 成员关系时，先核对目标映射/成员关系，再确认相关 Key 已迁出旧 Team；失效 Key 完成必要安全清理后，才按需移除旧成员。固定版 `/team/member_delete` 会删除该用户在指定 Team 下的 Key，不能在迁移失败、部分成功或结果未知时提前调用。实现及分阶段验收见[现行计划](litellm-a04-implementation-plan.md)，不新增表、后台任务或替换交付接口。

固定版换 Team 会用已保存的旧模型列表校验目标 Team。原 Key 仍有模型时，在同一已跟踪原操作内先调用原生 `/key/update`，仅提交原 Key 标识、`models=[]` 和 `blocked=true`；明确成功后再提交完整目标 Team/模型/Tags，不改 Key 身份、秘密、期限或预算。此收窄步骤只用于换 Team，不影响同 Team 的普通授权更新，也不复制原生模型别名或访问组权限判断。收窄未确认成功时不继续迁移；收窄成功而后续失败时保持原 Key，可能暂时不可调用，登录仍保留并显示未完成。未知先查询同一原操作，明确失败后的人工重试先读当前状态并计算最新目标，不自动恢复旧权限或重放旧目标。

更新成功须核对实际效果：被撤模型不可调用、保留模型仍可调用；零授权正确同步后所有模型被拒绝。Team/Tags 更新的预算归属、鉴权缓存、多 worker 及在途请求行为按固定版本验证。按 2026-10-31 指示，若实际核实发现原地更新不能满足具体限制、归属或隔离要求，停止相关开发，说明场景和证据并提交替换 Key 设计，待用户确认后再实施；不得直接进入替换开发，替换也不列为本期默认验收项。具体处理见[业务审查第 5.8 节](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)。

退出撤销当前会话及 Key；禁用、密码重置、本机恢复撤销全部相关会话及 Key。先提交 Java 会话失效，后续进入 Hook 校验的请求必须拒绝；原生撤销失败由已有清理能力继续处理，状态不得伪报成功。此安全事件处理不适用于单纯组织授权同步失败。

Main 得知登录失效或用户停止时通过 app-server 中断受影响执行。单对话 Stop 不撤销会话共享 Key；其他对话保持独立。已获准/发送请求、工具停止、上游停止和费用结清分别观察，不由 Key 删除推断。当前 owner、恢复配置及最近已确认 turn 的有界恢复检查保留，取消任务限额不删除原结果与未决事实。

## 5 管理与查询

- L02/L03：添加、编辑单模型价格；Java 精确规范化输入和单位，LiteLLM 管价格生效与费用日志。改价不强制新价格版本/deployment，不承诺严格在途旧价冻结。
- L04/S03：直接调用原生凭据保存，允许管理员覆盖，不需要专用预登记/HMAC 同值恢复。未知写查询原生现状，查到对象存在不证明本次秘密保存成功。
- S01/L14/L15：当前原生部署基础 `/health` 检查和必要业务条件满足后启用；诊断报告、费用到达状态独立展示，不等待延期的 L12/L13/S02。
- L16：停用、凭据更新、绑定生效、明确恢复分别确认；正常改凭据不强制停用，停用恢复不强制改凭据，不自动恢复其他共享凭据的模型。
- L17/L18：停用模型和解除全部当前模型绑定的凭据，分别由管理员确认删除；提交处复核目标及并发状态，不做自动退役/完整引用排空。
- L20–L22：预算、基础统计和常用图表、原生日志、原生 CSV 由 Java 做权限和必要适配；CSV 原生字段和值原样返回，不补列或自定义渲染。历史部门归属与当前权限同时约束查询。
- 调额管理复用原生实体更新、现有操作和控制版本。原写入成功回执已确认、发送结束且回读匹配后，Java 完成本次操作并释放占用；缓存未知不阻塞下一次明确调额。写入未知继续原编号核对且不重发，旧核对不覆盖新意图。缓存清除和广播由 LiteLLM 承担，不新增 Java 缓存确认流程；本期只提示“额度已更新”，不做缓存弹窗、帮助、详情或同步状态展示。完整边界见[预算设计第 3 节](litellm-enterprise-budget-design.md#31-调额操作完成)，本轮接线及选定实际下调/恢复结果见[三阶段记录](litellm-mig09-budget-completion-development-20261101.md)；单进程通过不能证明多实例缓存传播或正式验收完成。

2026-11-02 历史日志接线：原生日志自身 Organization、请求时直属 Team 及对应稳定 Tag 与查询者当前独立部门管理授权共同决定可见记录。Java 复用现有权限服务和不可替换的主体映射，在合计/业务分页前过滤，I/O 前后复核实际 Web 会话及有效范围；不登记日志写入 origin，不新增历史账本或采集链。祖先 Tag 单独不足以放行子部门，当前员工主部门不授权全部历史。独立日志页面及人员详情开放该受权子集；移出员工从 `/admin/native-logs` 按业务编号复用同一 GET 查询，无需放开当前人员资料，不新增后端 API、历史目录或持久化。入口交付及分轮结果见[本批入口记录](litellm-mig09-history-entry-development-20261102.md)。完整人员聚合、历史树补齐和部门 Tag 日聚合不因此开放。合同及证据见[T01](litellm-a04-t01-contract-checklist.md#49-受权直属部门历史日志2026-11-02-增量)和[本批记录](litellm-mig09-scoped-history-development-20261102.md)。

2026-11-02 已确认的统计金额数据流：LiteLLM 原生 JSON 数字 → Java 在统计读取边界直接按 `BigDecimal` 有界解析 → 既有 DTO 十进制字符串 → 前端统一展示函数。Java 保留原生返回数值及既有必要合计，不先经二进制浮点或在读取时舍入；前端用未舍入值排序、计算，最终金额文本最多 8 位小数 HALF_UP，保留完整返回值可查看。例如原生 `6.0599999999999996e-05` 返回为数值相同的 `0.000060599999999999996`，页面显示 `0.0000606`，该读取与展示流程不回写原生费用。

统计响应不新增业务数据库副本；必要业务观测仍按原用途保存。本方案不修改全局 JSON 配置、价格/预算输入写入或原生 CSV。原生金额计算、累计、落库和聚合精度仍由 LiteLLM 负责，兼容读取不能恢复上游已损失的精度或证明 CNY 正式验收。

各层职责、保存边界及方案取舍统一见[业务决定第 7.3 节](litellm-integration-business-logic-review-20261028.md#native-statistics-amount-decision)，价格写入与统计读取衔接见[详细设计第 2.1 节](litellm-a04-detailed-design.md#21-价格写入与统计金额读取边界)。数值读取合同由[T01](litellm-a04-t01-contract-checklist.md#native-statistics-amount)维护，展示规则由[前端合同](litellm-management-frontend-design.md#native-statistics-amount-display)维护。只读数据流已接线，选定本机同次验证见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)；正式验收未执行，本次文档整理不扩大验收范围。

详细规则分别见[管理设计](litellm-a04-detailed-design.md)、[预算设计](litellm-enterprise-budget-design.md)、[前端设计](litellm-management-frontend-design.md)及[T01](litellm-a04-t01-contract-checklist.md)。

## 6 实现与发布边界

当前固定参考为 core 1.106.0、enterprise 0.1.76，参考提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。许可、完整人民币费项、预算及实际部署单独验收；mock 不证明正式资格。独立设备/进程证明延期，不标 `runtimeQualified=true`；AT-PIPE/AT-BUNDLE 等既有发布约束保留。

跨层必要变化是会话 Key 关联与受认证 Hook 查询；它们复用已有会话、Key 管理、服务认证和交付能力，替代任务凭据与多阶段请求控制，不能另建登记平台。持久化只保存必要会话关联及状态；实施时按代码依赖选择复用或增量迁移，已应用 SQL 不改写。具体退出、存量和故障处理见[退出方案](litellm-legacy-exit-plan-20261030.md)。

## 历史章节引用兼容

以下仅保留旧产品规格、ADR 和证据的章节链接，跳转到整理前快照；不增加当前任务或验收门禁。当前目标以本文前述章节及现行计划为准。

<a id="123-原生能力与产品规则差异"></a>

- 历史章节：[12.3 原生能力与产品规则差异](litellm-integration-architecture-history-20261030.md#123-原生能力与产品规则差异)。

<a id="521-认证异常终止调用"></a>

- 历史章节：[5.2.1 认证异常终止调用](litellm-integration-architecture-history-20261030.md#521-认证异常终止调用)。

<a id="522-首期业务控制与独立证明延期"></a>

- 历史章节：[5.2.2 首期业务控制与独立证明延期](litellm-integration-architecture-history-20261030.md#522-首期业务控制与独立证明延期)。

<a id="533-业务执行与原生-turn-的对应关系2026-10-19-确认"></a>

- 历史章节：[5.3.3 业务执行与原生 turn 的对应关系（2026-10-19 确认）](litellm-integration-architecture-history-20261030.md#533-业务执行与原生-turn-的对应关系2026-10-19-确认)。

<a id="54-五分钟-key-与长任务"></a>

- 历史章节：[5.4 五分钟 Key 与长任务](litellm-integration-architecture-history-20261030.md#54-五分钟-key-与长任务)。

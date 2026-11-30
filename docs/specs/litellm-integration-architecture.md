# LiteLLM 接入架构设计

新部署使用单实例 LiteLLM 社区版 1.109.1、原生 Proxy 和项目扩展 `litellm/daswork_enterprise`。官方授权版 1.109.1 用于行为对照。多实例、跨节点预算及权限协调留在 [Issue #8](https://github.com/Linnanli/dasWork/issues/8)。[部署说明](../../deployments/daswork/README.md)

社区版部署和验收状态见[现行执行计划](litellm-enterprise-license-free-execution-plan-20261127.md)。早期设计见[历史快照](litellm-integration-architecture-history-20261030.md)。

## 1 组件与数据所有权

```mermaid
flowchart LR
  Admin[管理前端] --> Mgmt[Nginx 管理 API]
  Mgmt --> Java[Java 身份、组织与会话 Key]
  UI[桌面 Renderer] --> Preload[白名单 preload]
  Preload --> Main[Main 登录与私有凭据]
  Main -->|桌面登录与 V3| Mgmt
  Main --> Client[AI-free client]
  Client --> App[Codex app-server]
  App -->|HTTPS Responses| Inference[Nginx 推理入口]
  Inference --> Lite[LiteLLM 原生鉴权与预算]
  Lite --> Provider[供应商]
  Java -->|私网 HTTPS 管理与查询| Lite
  History[历史请求查询与清理] -.->|可选私网 mTLS 9443| Java
  Java --> BusinessDB[(业务 PostgreSQL)]
  Lite --> NativeDB[(原生 PostgreSQL 与 Redis)]
```

推理入口只转发 Responses POST。LiteLLM 在本进程执行原生鉴权，旧的逐请求 Java Hook 已退出。网关身份由 Java 统一登记，桌面 V3 和历史请求共用此身份。历史 `9443` mTLS 只服务存量接口，其监听可独立关闭。

| 层 | 权威职责 | 不承担的职责 |
| --- | --- | --- |
| Java | 账号/登录会话、组织及 D01 计算、可信主体映射、Key 与会话关联；原生管理接线、权限过滤及必要状态/审计 | 不代理模型推理，不逐请求校验模型权限，不计费/预占，不建统计账本或复制原生库 |
| LiteLLM | Provider/模型/供应商凭据、Virtual Key 原生认证及模型限制、费用日志、原生预算/限流、管理和统计 API | 不拥有 Java 组织树与登录会话 |
| Main | 登录 Token、会话 Virtual Key、本机 owner、可信运行配置与助手取密、中断/原结果查询 | 不把秘密交 Renderer，不建立 LLM client，不声称证明 OS 或官方程序身份 |
| AI-free client / app-server | 原生连接、生成协议、thread/turn、模型执行、sandbox、审批和工具 | 不改变 app-server 源码来伪造协议能力 |
| 页面及 preload/shared | 管理表单、脱敏状态、白名单业务入口及 schema | 不接原始 RPC、管理凭据、已保存 Key 或通用宿主文件系统 |

当前 Compose 为业务和 LiteLLM 分别运行 PostgreSQL，使用独立网络、数据卷和账号。Java 通过私网管理 API 读写 LiteLLM。共享 Redis 的库 0 用于管理会话和缓存，库 2 用于原生预算协调。交付 Redis 独立运行，存放短期加密副本。[部署服务与网络](../../deployments/daswork/README.md#网络与升级)

## 2 身份、凭据与组织

管理端使用正常用途 Web 会话；Desktop 登录 Token 只用于 Java 业务接口；Virtual Key 用于模型请求；Master Key 仅由受控服务端管理。Supplier API Key 只保存于 LiteLLM 原生凭据存储，Java 接收时不写入可恢复秘密副本。Main 保存自己的登录和模型凭据，不等于 Java 建供应商秘密库。

D01 继续复用已有组织继承计算：企业有效模型集合与所有适用显式允许集取交集，再减去适用拒绝集；INHERIT 不加交集，EXPLICIT 空集拒绝全部。Java 在组织/授权/配置变化时计算并同步原生限制；模型请求由 LiteLLM 校验。原生空 `models` 不能未经验证当作拒绝全部，正确映射及零授权拒绝由实施核实，不添加 Java 请求时补检。

企业为 Organization + Budget；全部部门祖先为稳定 Tag + 独立 Budget；员工为 User；Team 仅表示直接部门并归属企业，不重复部门预算。Tag 不授予模型权限。Key 绑定可信完整路径和有效模型集，客户端不能指定原生主体、Tags、api_base、Provider 密钥或扩大路由。

## 3 正常登录和模型请求

1. Java 签发正常用途 Desktop 登录会话，使用服务端会话时长配置，默认 24 小时（86400 秒），不续期。成功登录后立即创建该员工＋客户端会话唯一的 Virtual Key 并交付 Main；不等待 task/thread 或首次请求。受限改密会话不授模型使用资格。
2. Java 用签发时刻加本会话时长计算 `session.expiresAt`；LiteLLM `/key/generate` 接收同一时长的原生 `duration`（默认 `24h`），按原生创建时刻计算 Key 到期。两者分别计时，不要求时间戳相等，不扩展绝对到期接口。时长由 Java 的单一配置来源提供并固定于本次会话，后续配置调整只影响新会话；可从已有签发/到期事实还原时长，不为此新增配置镜像或状态表。
3. 同一 Key 覆盖多个获授权模型并跨对话使用。登录成功与模型凭据就绪分别表达；结果未知先查原关联，交付重试取回原 Key 及原生实际到期值，不重新创建或发送 duration 延长既有 Key。仅在已确认未创建且原会话仍有效时，才可完成首次创建。
4. Main 经现有受认证助手/私有通道把 Key 供给 app-server。模型选择仍通过业务目录与受控配置完成，不能把共享 Key 解释为不同员工共享本机 owner。
5. app-server 通过 Nginx 发送 Responses 请求。LiteLLM 按原生 Key 及其有效期校验认证、模型权限、预算和限流。Java 会话到期后，清理服务处理关联 Key 的撤销。每次推理请求以 LiteLLM 此时的 Key 状态为准。
6. 各层保留请求 ID、已有 thread/turn 关联和脱敏结果。原生费用从 LiteLLM 查询；缺日志不补零，不新建登记、价格冻结或完整采集平台。

网络超时、原生预算/限流和既有必要并发控制继续由原负责层承担。未知执行只查原结果，不能自动补发；不把删除旧发送许可记录解释成放开未经验证的重试/fallback/cache 或其他入口。实际受管入口及开关按现有白名单、固定版本和受影响验收处理。

## 4 变更、失效和中断

Java 分别管理登录身份与当前业务授权。普通调岗、组织路径及模型授权变化不递增 `auth_version`，保留数据/组织版本并触发既有 D01 重算；不改写旧会话中的认证版本。认证版本校验、禁用/密码重置等既有安全撤销继续保留，管理角色/管理范围收窄等独立规则不因普通调岗调整被取消。

组织、Team、Tags、模型授权变化原地更新现有 Key，保持会话归属、Key 身份和到期时刻。同步失败时会话继续有效，页面显示未完成。管理员重试前读取原生现状，再按最新授权完成剩余操作。同步完成前旧权限可能继续有效。

同步复用现有会话 Key 服务：最新业务数据 → D01/可信组织绑定 → `/key/update` → 原 Key 读回及效果核对，覆盖全部受影响的有效客户端会话，不重写 duration。需要调整 Team 成员关系时，先核对目标映射/成员关系，再确认相关 Key 已迁出旧 Team；失效 Key 完成必要安全清理后，才按需移除旧成员。固定版 `/team/member_delete` 会删除该用户在指定 Team 下的 Key，不能在迁移失败、部分成功或结果未知时提前调用。同一把 Key 调岗及退出的实测范围见[社区版会话复测](litellm-enterprise-license-free-execution-plan-20261127.md#2026-11-29-开发环境清理与复测)。

固定版换 Team 会用已保存的旧模型列表校验目标 Team。原 Key 仍有模型时，在同一已跟踪原操作内先调用原生 `/key/update`，仅提交原 Key 标识、`models=[]` 和 `blocked=true`；明确成功后再提交完整目标 Team/模型/Tags，不改 Key 身份、秘密、期限或预算。此收窄步骤只用于换 Team，不影响同 Team 的普通授权更新，也不复制原生模型别名或访问组权限判断。收窄未确认成功时不继续迁移；收窄成功而后续失败时保持原 Key，可能暂时不可调用，登录仍保留并显示未完成。未知先查询同一原操作，明确失败后的人工重试先读当前状态并计算最新目标，不自动恢复旧权限或重放旧目标。

更新成功须核对实际效果：被撤模型不可调用、保留模型仍可调用；零授权正确同步后所有模型被拒绝。Team/Tags 更新的预算归属、鉴权缓存、多 worker 及在途请求行为按固定版本验证。按 2026-10-31 指示，若实际核实发现原地更新不能满足具体限制、归属或隔离要求，停止相关开发，说明场景和证据并提交替换 Key 设计，待用户确认后再实施；不得直接进入替换开发，替换也不列为本期默认验收项。具体处理见[业务审查第 5.8 节](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)。

退出撤销当前会话及 Key。禁用、密码重置和本机恢复撤销全部相关会话及 Key。Java 先提交会话失效，再对原关联 Key 发起原生撤销。撤销失败或结果未知时，现有清理机制继续查回及处理。期间推理仍由 LiteLLM 按原生 Key 状态判断。

Main 得知登录失效或用户停止时通过 app-server 中断受影响执行。单对话 Stop 不撤销会话共享 Key；其他对话保持独立。已获准/发送请求、工具停止、上游停止和费用结清分别观察，不由 Key 删除推断。当前 owner、恢复配置及最近已确认 turn 的有界恢复检查保留，取消任务限额不删除原结果与未决事实。

## 5 管理与查询

- L02/L03 添加与编辑单模型价格。Java 按固定源码生成的 1.109.1 字段清单校验输入和单位。LiteLLM 管理生效价格与费用日志，改价沿用当前 deployment。指定日期价格能力在管理接口明确拒绝。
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

社区构建与定价字段清单共用 LiteLLM 1.109.1 固定源码。发布时按不可变镜像 ID 核对依赖、许可证状态、原生运行组件和镜像内的定价源码。实际供应商费用、预算以及部署范围分别验收。独立设备及进程证明延期，AT-PIPE 和 AT-BUNDLE 门禁继续适用。[社区运行时构建](../../deployments/daswork/images/litellm-community/README.md)

当前会话流程复用会话、Key 管理和交付服务，持久化必要关联及状态。历史任务凭据和请求控制依照原用途查询与清理。[存量退出方案](litellm-legacy-exit-plan-20261030.md)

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

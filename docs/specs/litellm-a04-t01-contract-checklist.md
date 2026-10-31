# LiteLLM 现行接口与验收合同（T01）

更新：2026-10-31。依据[已确认业务决定](litellm-integration-business-logic-review-20261028.md)。下列“目标”接口/字段用于后续实施，不表示服务已支持；旧端点及 DTO 仍按原版本解释。整理前合同、签名和实施记录见[历史快照](litellm-a04-t01-contract-checklist-history-20261030.md)。任务状态见[执行计划](litellm-a04-implementation-plan.md)。

## 1 公共边界

| 调用方 | 认证及权限 | 允许用途 |
| --- | --- | --- |
| 管理前端 | 正常 Web 会话；A04、预算写入、首期日志与导出为企业管理员 | 管理和受权查询，浏览器经既有 `/api` 代理，不接 Master Key |
| 获准部门管理员 | 既有 Web 只读方法/范围 | 预算/基础统计按对象及字段验权，不自动开放日志/导出写入口 |
| Main | 正常 Desktop 会话，受限改密会话不授模型资格 | 登录、会话 Key 交付、业务目录及本人执行；秘密不进 Renderer |
| Hook | 既有受认证网关服务通道 | 以实际认证 Key 的可信标识查账户/会话/归属；员工/Web Token 不可代替 |
| Java → LiteLLM | 私网受控服务身份 | 白名单管理/查询 API，不直读原生数据库 |

保留严格 JSON/未知字段校验、UUID 运行关联号、十进制字符串 ID/金额、UTC 时刻和业务错误信封。网络 I/O 不包在业务 PG 长事务中；提交易变状态时复核权限、归属或版本。错误只返回脱敏分类、失败检查点、必要关联号和可执行下一步，不回显秘密、敏感头或完整上游异常。

通用 `commandId/reason/expectedVersion` 仅继续用于确有业务并发/命令语义的操作，不能重新成为 S03 凭据保存预登记前置。未知结果查询不产生新推理/写入，HTTP 202 只表示受理。请求登记被取消后，不能把日志查询或恢复读取当作新发送许可。

## 2 Desktop 与 Hook 目标合同

现有 `/desktop/auth/login`、`/me`、改密及退出路径继续保留，详见[企业会话合同](../../management/enterprise-contract.md#desktop-会话后端绝对路径)。正常登录/改密后换发 NORMAL 会话，由 Java 立即建立并交付会话 Key；不用等待首次聊天。

以下命名是待实现合同，和旧任务级 `LITELLM_NATIVE_V1` 凭据响应区分；不得原地把旧 DTO 的 binding/generation 改义。跨层变化只为必要会话关联和 Hook 查询，复用现有认证/交付/日志，不新增请求状态机。

| 目标接口 | 输入与服务端事实 | 输出及错误 |
| --- | --- | --- |
| 正常登录响应扩展 | 原账号密码输入不变；Java 固定 employee/sessionRef 与八小时 expiresAt | 原登录字段 + Main 私有 `modelCredential{state,expiresAt,reasonCode?,key?}`；仅 READY 含本次受保护交付的 key，其他状态不得含 key；Main 消费秘密后只向 Renderer 返回脱敏状态 |
| `POST /desktop/ai/session-key:deliver`，目标 `LITELLM_SESSION_V1` | 当前正常 Desktop Token；无 userId、task、模型或自定 expiresAt。作为登录立即交付的补偿/重试入口，服务端按原会话关联核对已有创建结果 | 复用上述 modelCredential DTO；READY 时受保护交付原 Key 及原 expiresAt；失败/未知返回实际状态；不以每次调用生成新 Key，不重新给予八小时 |
| `GET /desktop/ai/session-key`，同目标版本 | 当前正常 Desktop Token | 仅状态、到期时刻和脱敏原因，不在只读响应重复交付 Key |
| `POST /enterprise/internal/ai/session-admission`，目标 `LITELLM_SESSION_ADMISSION_V1` | 受认证服务身份；实际原生认证 Key 的可信标识、requestId；Java 从自身关联读取用户/会话，不采信请求自报主体 | 仅同次账户/会话/归属检查结果；失败/不可用拒绝。无登记 id、nonce、Main 签名、task 计数或持久发送许可 |

登录成功和 Key 就绪分别表达：`READY`、明确失败、结果待核对不得混成“登录失败”或“模型已就绪”。创建/交付重试复用原会话的必要关联和既有受保护交付能力；不得只查询明文不可回读的原生凭据元数据就伪称已交付。未恢复交付时保留未就绪，不自动多发有效 Key。可变状态仍在交付提交处核对会话有效。

一个 employee/sessionRef 只使用一个会话 Key，多模型/多对话复用；native expiresAt 必须与 session.expiresAt 相同。若原生以 duration 接收，按服务端原绝对期限映射并核对实际回读，重试不得从当前时间另算八小时。无登录续期/Key 续期/自动周期轮换。

L07 本期原地更新该 Key，身份和秘密不变，Main/助手继续使用原 Key；上述交付接口不承担替换 Key 的交付。本期不增加替换通知、版本或交付合同。按 2026-10-31 指示，只有实际核实发现原地更新无法满足具体场景时，才停止相关开发并提交替换设计通知用户，待确认后再调整接口及实施；不能仅因临时失败进入替换流程。

Hook 不能在此 API 增加模型授权/零授权检查；D01 在变更时同步，LiteLLM 校验模型权限、预算和限流。请求通过检查只描述当时事实，不保证后续会话不会失效，不是可复用许可。服务间认证及本机助手认证继续保留；不声称验证官方客户端或 OS 进程。

## 3 管理写入合同

下表复用现有业务资源及适配器；新增/改变的响应须显式版本化，只有语义改变的接口升级。目标 `LITELLM_NATIVE_MANAGEMENT_V2` 是本轮实施命名，不更改已存原回执版本。

| 能力/接口 | 目标输入 | 结果与提交约束 |
| --- | --- | --- |
| 模型新增/编辑：复用 models/revisions 管理入口，补原生更新接线 | 业务模型、Provider/凭据关联、当前业务版本、模型参数及单模型 `pricing`；不接任意原生身份/秘密字段 | 保存与读回当前原生配置；priceRevision/deployment 不再因每次改价强制新建；价格表单精确转换见详细设计 |
| `POST /enterprise/ai/providers/{id}/credentials:save`（目标 V2） | 业务 Provider/目标凭据引用、API Key 输入；不要求旧 operation/preview/HMAC/baseCredentialVersion | 直接原生保存后返回脱敏标识、保存状态及原因/关联号；允许管理员覆盖，不新增编辑冲突阻断。明确失败可重新提交，未知先查现状 |
| 旧 `credentials:replace/resubmit` | 旧合同只在迁移存量处理范围解释 | 停止新建旧保存意图；最终退出恢复 API/UI，旧已发送/未知仅查询；不得自动把旧命令变成新 V2 写入 |
| 原生基础检查：复用模型业务入口新增受控检查动作 | 业务模型/当前配置版本，服务端选择 native deployment | 定向 `/health` 的对应部署/配置/时间及脱敏结果；HTTP 200 或旧缓存不算通过；不创建诊断 Key |
| 现有 `/models/{id}/activate`、default 设置/清除 | 明确所选对象和必要业务版本 | 当前基础检查、配置/价格/授权/预算条件及提交处并发核对；不要求延期完整报告，不伪造报告 |
| 停用/恢复 | 明确 Provider/模型及作用范围 | 保存、绑定、恢复接单分别确认；不自动启用其他共享凭据对象；复杂 rollback 本期延期 |
| 模型手动删除：业务资源删除动作 | 精确业务目标、当前版本、管理员确认 | 提交处仍停用且不被并发启用，调用 `/model/delete`，结果同步；不要求复杂引用排空 |
| 凭据手动删除：业务凭据删除动作 | 精确业务目标、管理员确认 | 当前所有模型绑定为空，含停用模型；并发绑定保护与原生 DELETE，历史记录不当当前绑定 |
| 现有 grants 修改/撤销及 `/{type}/{id}/native-sync` | 当前业务授权及已有并发版本 | 原地更新受影响会话 Key；期望/实际状态分列。失败人工重试，未知先核对，不强退会话、不让旧重试覆盖新授权；若证实更新无法满足场景，停止相关开发并提交替换设计待用户确认，不直接替换 |
| 现有预算主体/调额入口 | 主体业务 ID、LIMIT 非负金额或允许的 REMOVE；既有命令及版本 | LIMIT 0 → 原生 0；REMOVE → null；企业不支持 REMOVE。只改额度、不改周期/spend，具体见预算设计 |

供应商秘密只在本次请求内传递，不写日志/outbox。结果待确认不等于未发送；对象存在/掩码可见不足以证明本次 Key 已保存。原生保存已确认后业务关联提交失败，保留实际原生事实并核对关联，不能自动重放秘密写入。

## 4 查询与原生导出合同

保留现有 `/enterprise/ai/overview`、`/usage/summary` 等业务路径与可信 Organization 映射；新增基础字段/图表和日志适配时复用现有查询服务。前端字段和权限以[前端合同](litellm-management-frontend-design.md)为准。

| 查询 | 输入 | 输出边界 |
| --- | --- | --- |
| 当前预算 | 受权业务主体；拒绝历史月份/startDate/endDate | 当前额度、周期、可靠 spend、字段缺失/无权及核对时间；Tag 日统计不充当预算计数 |
| 基础统计/趋势 | 合法日期及开放业务维度 | 原生请求/结果/token/缓存/费用/有效耗时、常用图表及分组；原生成功不等于业务完成 |
| 原生日志独立入口，目标 `GET /enterprise/ai/native-logs` | 受权员工/部门/模型/日期/状态/请求号和分页；禁止自由 Key/native ID | 白名单 ID、模型、状态、脱敏错误、时间、可得耗时/token/费用；不依赖 A09 原登记 id，不返回正文/Key/hash |
| 即时 CSV，目标 `POST /enterprise/ai/usage/exports` + `LITELLM_NATIVE_USAGE_V2` | 当前日期及已开放分组；不接受旧 snapshot/HMAC、Key 或任意原生参数 | 原生 CSV 文件；Java 输出前复核权限，最多 10000 数据行/4 MiB，安全文件名、no-store/nosniff，无额外列或改值 |
| 旧 V1 export `GET /{id}`、`/{id}/download` | 原文件 ID + 原会话/权限/范围 | 仅原有效期内只读，不能延寿、提前删或当 V2 新文件创建；存量清空后退出 |

原生导出使用适用版本 `/{organization,team,tag,user}/daily/activity/export` 的已开放权限范围，首期先企业 Organization；不开放 daily_with_keys。日期/分页/容量/CSV 安全由固定接口验证；不安全或超限拒绝，不截断或自定义重渲染。失败可重新受权只读导出，不恢复管理操作、不触发模型调用。

历史归属无法证明时不开放查询；字段来源缺失返回 UNKNOWN/UNSUPPORTED 等原有语义，原生金额币种未核验不贴 CNY。CSV 沿用原生字段和值，不补币种/asOf/来源/耗时或自有 UNKNOWN；页面继续说明其限制。同范围适用字段比较，不强制文件和先前页面同一快照。

## 5 兼容及提交条件

- 新目标协议不得回退到旧请求登记或旧任务 Key；网关/Java/Main/助手须协调切换，版本不兼容明确拒绝，不同时扩大两个准入面。
- 旧原操作、签名向量、已发送/UNKNOWN、历史 journal 和文件保持原语义；停止新写后只保留必要原结果查询和清理。不得通过迁移抹掉已发事实或误删共享会话 Key。
- S03 移除的是专用保存编排；公用管理命令、其他用途 HMAC/服务认证不整体删除。L12/L13/S02 延期不授权删除其组件或历史，必要清理仍可运行。
- 已应用迁移不改字节。现有列/表/worker 在新写已停、调用方已迁移且存量责任完成后才删除；新表/跨层接口须说明必要性并优先复用，见[退出方案](litellm-legacy-exit-plan-20261030.md)。

## 6 合同验收与旧编号

| 原编号 | 2026-10-30 目标范围 |
| --- | --- |
| A04-01/02/03/18 | 权限、原生模型/凭据管理及直接保存；允许覆盖、秘密隔离、未知查询；不再验专用预登记/同值恢复 |
| A04-04/05 | 单模型适用人民币价格、原生更新与费用日志、原生预算；取消强制价格冻结/新 deployment 及旧价专项实验 |
| A04-06/07 | D01 同步、原生模型权限、同一 Key 原地更新及实际效果、失败人工重试与部分成功核对；替换不列默认验收项 |
| A04-08/09 | 本期原生基础检查及普通开发/集成验证；L12/L13 完整诊断产品专项延期 |
| A04-10/11/12/14/15 | 本期管理命令、启用/default/停用及恢复的必要并发和未知处理；复杂历史回退延期 |
| A04-13/19 | 手动删除，模型先停用、凭据先解除当前绑定；自动退役取消，无完整引用排空前置 |
| A04-16/17 | 原生 DB/salt 及配置恢复适用条件；凭据更新/所选模型恢复，不强制专用诊断 |
| G01/G02 | 会话 Key 即时交付、八小时同到期、多模型/多对话、全部受管入口及 Hook；不再验默认轮换/逐请求签名 |
| G03 | 独立设备/进程证明延期，不标通过 |
| G04–G07、EB01–EB06 | 本期适用费用/许可、预算、故障恢复、原生 API 与部署条件，取消项不混入 |
| K/H/PF、L11 | 历史已通过范围保留；受影响的新链补验，不能迁移通过状态 |
| MF01–MF13 | 按前端合同对应本期能力；MF09（A11）、A09 和独立 Key 诊断不作本期门禁 |
| S05 | 纳入 L23，验 S01/S03/S04 变更与受影响链路；S02 整项延期 |

完整场景和阶段出口见[计划验收](litellm-a04-implementation-plan.md#5-验收要求与证据)。本轮纯文档只检查内容、链接、差异及规则，不运行应用/供应商测试。

## 历史章节引用兼容

以下仅保留旧产品规格、ADR 和证据的章节链接，跳转到整理前快照；不增加当前任务或验收门禁。当前目标以本文前述章节及现行计划为准。

<a id="4523-双轮换重载基线须等待全部原候选清理"></a>

- 历史章节：[4.5.23 双轮换重载基线须等待全部原候选清理](litellm-a04-t01-contract-checklist-history-20261030.md#4523-双轮换重载基线须等待全部原候选清理)。

<a id="4515-网关-v2-最终准入与原生命周期"></a>

- 历史章节：[4.5.15 网关 V2 最终准入与原生命周期](litellm-a04-t01-contract-checklist-history-20261030.md#4515-网关-v2-最终准入与原生命周期)。

<a id="4525-v2-原生-https-与-java-mtlspg-双传输故障合同"></a>

- 历史章节：[4.5.25 V2 原生 HTTPS 与 Java mTLS/PG 双传输故障合同](litellm-a04-t01-contract-checklist-history-20261030.md#4525-v2-原生-https-与-java-mtlspg-双传输故障合同)。

<a id="212-原请求原生日志耗时参考"></a>

- 历史章节：[2.12 原请求原生日志耗时参考](litellm-a04-t01-contract-checklist-history-20261030.md#212-原请求原生日志耗时参考)。

<a id="213-同代次首次换-key-内部准备"></a>

- 历史章节：[2.13 同代次首次换 Key 内部准备](litellm-a04-t01-contract-checklist-history-20261030.md#213-同代次首次换-key-内部准备)。

<a id="215-独立签名的候选签发与一次领取"></a>

- 历史章节：[2.15 独立签名的候选签发与一次领取](litellm-a04-t01-contract-checklist-history-20261030.md#215-独立签名的候选签发与一次领取)。

<a id="216-实际原生认证与候选受限暂扣"></a>

- 历史章节：[2.16 实际原生认证与候选受限暂扣](litellm-a04-t01-contract-checklist-history-20261030.md#216-实际原生认证与候选受限暂扣)。

<a id="217-main-签名采用与旧-key-业务撤权"></a>

- 历史章节：[2.17 Main 签名采用与旧 Key 业务撤权](litellm-a04-t01-contract-checklist-history-20261030.md#217-main-签名采用与旧-key-业务撤权)。

<a id="218-轮换-key-的签名清理"></a>

- 历史章节：[2.18 轮换 Key 的签名清理](litellm-a04-t01-contract-checklist-history-20261030.md#218-轮换-key-的签名清理)。

<a id="219-main-轮换签名客户端"></a>

- 历史章节：[2.19 Main 轮换签名客户端](litellm-a04-t01-contract-checklist-history-20261030.md#219-main-轮换签名客户端)。

<a id="220-main-轮换持久日志"></a>

- 历史章节：[2.20 Main 轮换持久日志](litellm-a04-t01-contract-checklist-history-20261030.md#220-main-轮换持久日志)。

<a id="223-main-自动候选交接与运行期限"></a>

- 历史章节：[2.23 Main 自动候选交接与运行期限](litellm-a04-t01-contract-checklist-history-20261030.md#223-main-自动候选交接与运行期限)。

<a id="4517-team-认证观察期间的同进程采集刷新"></a>

- 历史章节：[4.5.17 Team 认证观察期间的同进程采集刷新](litellm-a04-t01-contract-checklist-history-20261030.md#4517-team-认证观察期间的同进程采集刷新)。

<a id="4518-v2-登记的原任务运行期限"></a>

- 历史章节：[4.5.18 V2 登记的原任务运行期限](litellm-a04-t01-contract-checklist-history-20261030.md#4518-v2-登记的原任务运行期限)。

<a id="4519-v2-实际同次-sse-与重载基线"></a>

- 历史章节：[4.5.19 V2 实际同次 SSE 与重载基线](litellm-a04-t01-contract-checklist-history-20261030.md#4519-v2-实际同次-sse-与重载基线)。

<a id="4520-v2-最终准入减少中间重复核对"></a>

- 历史章节：[4.5.20 V2 最终准入减少中间重复核对](litellm-a04-t01-contract-checklist-history-20261030.md#4520-v2-最终准入减少中间重复核对)。

<a id="4524-权限后台空闲选择不占企业写锁"></a>

- 历史章节：[4.5.24 权限后台空闲选择不占企业写锁](litellm-a04-t01-contract-checklist-history-20261030.md#4524-权限后台空闲选择不占企业写锁)。

<a id="4527-已采用前代-key-退出新请求发现"></a>

- 历史章节：[4.5.27 已采用前代 Key 退出新请求发现](litellm-a04-t01-contract-checklist-history-20261030.md#4527-已采用前代-key-退出新请求发现)。

<a id="4-跨模块交接合同"></a>

- 历史章节：[4 跨模块交接合同](litellm-a04-t01-contract-checklist-history-20261030.md#4-跨模块交接合同)。

<a id="451-管理员权限同步进度只读合同"></a>

- 历史章节：[4.5.1 管理员权限同步进度只读合同](litellm-a04-t01-contract-checklist-history-20261030.md#451-管理员权限同步进度只读合同)。

<a id="452-原进程-team-权限写入回执合同"></a>

- 历史章节：[4.5.2 原进程 Team 权限写入回执合同](litellm-a04-t01-contract-checklist-history-20261030.md#452-原进程-team-权限写入回执合同)。

<a id="453-后台资格变化与权限重算"></a>

- 历史章节：[4.5.3 后台资格变化与权限重算](litellm-a04-t01-contract-checklist-history-20261030.md#453-后台资格变化与权限重算)。

<a id="458-认证观察失败的逐对象只读记录"></a>

- 历史章节：[4.5.8 认证观察失败的逐对象只读记录](litellm-a04-t01-contract-checklist-history-20261030.md#458-认证观察失败的逐对象只读记录)。

<a id="4510-v2-登记与-main-签名证明阶段"></a>

- 历史章节：[4.5.10 V2 登记与 Main 签名证明阶段](litellm-a04-t01-contract-checklist-history-20261030.md#4510-v2-登记与-main-签名证明阶段)。

<a id="4511-v2-最终原子业务准入阶段"></a>

- 历史章节：[4.5.11 V2 最终原子业务准入阶段](litellm-a04-t01-contract-checklist-history-20261030.md#4511-v2-最终原子业务准入阶段)。

<a id="4513-v2-已准入请求的轻量执行期限"></a>

- 历史章节：[4.5.13 V2 已准入请求的轻量执行期限](litellm-a04-t01-contract-checklist-history-20261030.md#4513-v2-已准入请求的轻量执行期限)。

<a id="4514-main-v2-证明最终结果观察与轮换"></a>

- 历史章节：[4.5.14 Main V2 证明、最终结果观察与轮换](litellm-a04-t01-contract-checklist-history-20261030.md#4514-main-v2-证明最终结果观察与轮换)。

<a id="26-当前原生预算只读查询"></a>

- 历史章节：[2.6 当前原生预算只读查询](litellm-a04-t01-contract-checklist-history-20261030.md#26-当前原生预算只读查询)。

<a id="211-企业概览原生成功调用耗时参考"></a>

- 历史章节：[2.11 企业概览原生成功调用耗时参考](litellm-a04-t01-contract-checklist-history-20261030.md#211-企业概览原生成功调用耗时参考)。

<a id="221-main-候选私有通道交付"></a>

- 历史章节：[2.21 Main 候选私有通道交付](litellm-a04-t01-contract-checklist-history-20261030.md#221-main-候选私有通道交付)。

<a id="457-当前批次认证观察与普通-key-签发采用门禁"></a>

- 历史章节：[4.5.7 当前批次认证观察与普通 Key 签发/采用门禁](litellm-a04-t01-contract-checklist-history-20261030.md#457-当前批次认证观察与普通-key-签发采用门禁)。

<a id="4526-v2-当轮执行证明的会话来源复用"></a>

- 历史章节：[4.5.26 V2 当轮执行证明的会话来源复用](litellm-a04-t01-contract-checklist-history-20261030.md#4526-v2-当轮执行证明的会话来源复用)。

<a id="455-绑定原生进程的-team-管理读回"></a>

- 历史章节：[4.5.5 绑定原生进程的 Team 管理读回](litellm-a04-t01-contract-checklist-history-20261030.md#455-绑定原生进程的-team-管理读回)。

<a id="210-企业概览原查询-csv"></a>

- 历史章节：[210-企业概览原查询-csv](litellm-a04-t01-contract-checklist-history-20261030.md#210-企业概览原查询-csv)。

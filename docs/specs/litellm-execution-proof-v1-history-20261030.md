# Desktop 执行实例持有证明与当前业务准入 V1

> 历史快照范围（2026-10-30）：保存本次统一前的方案、阶段状态和证据，正文中的“当前/本轮/下一步”仅适用于其记录日期；不作为新业务目标或新链通过结论。现行内容见[litellm-execution-proof-v1](litellm-execution-proof-v1.md)；替代关系见[统一 ADR](../adr/2026-10-30-litellm-confirmed-business-alignment.md)。本快照只增加范围说明并将同批文档链接指向历史版本，原正文与证据结论保留。

> 2026-10-27：PF01–PF08 已完成约定的本机单 worker、Docker Compose/mock 开发与验收，见[当前源码验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。Java 在变化时计算并同步 D01，LiteLLM 执行请求时模型权限；业务控制采用一次最终原子准入，无独立发送许可。目标合同见[性能设计](litellm-native-performance-design-history-20261030.md)，产品剩余任务与正式验收条件见[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。以下按日期保留的旧记录仅表示当时状态。

2026-10-21 当前合同。完整企业桌面与必要授权控制保留，独立系统服务、设备/OS/进程证明移出本期。当前范围见[第二版范围](litellm-native-current-scope-history-20261030.md)；旧 V030–V082 分阶段说明、旧账本/正文及独立模式合同封存于[历史记录](litellm-execution-proof-v1-history.md)，不作为当前开发要求。已签名逻辑正文与签名向量不因本轮清理改变。

本协议只把 Main 当前已核对的 NORMAL Desktop 会话与本进程公钥绑定。公钥持有证明不能证明软件来源、OS 身份或运行资格，不能直接授予 task、binding、租约、原生 Key 或模型 dispatch。后续控制请求还需要独立的挑战、防重放和真实任务归属检查。

实现位于 Main 的 `taskExecution/ExecutionIdentity.ts`、后台 `enterprise/execution/` 和原生数据库 V009 基线。私钥为每个 Main 进程生成的 Ed25519 `KeyObject`，只留在内存；仅导出 SPKI 公钥。Renderer/preload 不接收私钥、公钥、会话引用、实例引用或保存的 token。身份登记失败时受管执行继续不可用，账户登录、改密和退出仍可使用。

## 固定入口

三个入口均由后台核对实际 Desktop token、NORMAL 用途、原始会话、账户版本和撤销事实；Web token 和密码修改用途不能使用。请求不允许查询参数、未知字段、重复 JSON 键或类型自动转换。

| 方法与路径 | 请求 | 结果 |
| --- | --- | --- |
| POST `/desktop/ai/instances/challenges` | `schemaVersion: 1`、Main 生成的 UUID `requestId`、标准 Base64 SPKI `publicKey` | 后台选择挑战和实例 UUID、32 字节随机 nonce、PG 时间及固定原始期限 |
| POST `/desktop/ai/instances/registrations` | `schemaVersion: 1`、原 `challengeId`、标准 Base64 签名 | 原挑战消费与实例记录在同一短事务提交 |
| GET `/desktop/ai/instances/{executionInstanceId}` | 无正文 | 当前原来源会话下的既有证明；用于丢失回执核对 |

同一原会话和 requestId 的重复挑战返回原 nonce、实例、公钥和期限，过期或消费后也不能延长期限；换公钥返回 409。每个来源最多 8 个尚未消费且未到期的挑战。挑战有效期为 PG 签发时间起 60 秒，且不超过原 Desktop 会话期限。

## 签名编码

只接受 Ed25519：SPKI DER 公钥必须为规范编码的 44 字节，签名为 64 字节，均使用标准 Base64。公钥指纹为 SPKI DER 的 SHA-256 小写十六进制。所有 UUID 使用小写规范形式。

正文摘要的输入是固定顺序、无空格的逻辑正文，排除签名字段，UTF-8 编码后取 SHA-256：

```json
{"schemaVersion":1,"challengeId":"00000000-0000-4000-8000-000000000001"}
```

该向量摘要为 `24eac7d5b2d23073770972bb1858720ba0be50661f12a1c1958e8db765bd8b6d`。

签名输入按以下顺序以 ASCII 编码，每项之间一个 LF，最后一项之后仍有一个 LF；时间直接使用挑战中的后台 ISO 字符串，不由客户端重排或重新格式化：

```text
EXECUTION_PROOF_V1
POST
/desktop/ai/instances/registrations
bodyHash
nonce
issuedAt
expiresAt
enterpriseId
sessionRef
executionInstanceId
keyFingerprint
challengeId
requestId
```

Main 在签名前核对方法、路径、正文摘要、原会话/企业、requestId、公钥指纹及期限；收到登记后还核对原实例、原来源、登记时刻和原会话期限。后台从原挑战重建签名输入，不信任客户端提交的期限或资格。

## 消费与恢复

后台在网络会话核对后进入短事务，再检查 PG 中当前来源、账户版本和撤销事实，锁定原挑战，验证签名、一次性消费并登记。重复登记返回 409；错误签名、外来来源、到期及提交故障不留下已消费但未登记的状态。数据库约束挑战和实例原字段不可变，消费不可回退，实例期限等于原 Desktop 会话期限。

登记响应丢失时 Main 只 GET 原服务端实例 ID，不重发签名。登出、受限用途、来源更换或关闭进程会清除内存密钥和证明，并取消旧请求；迟到结果不能被采用。正常重启恢复原会话后生成新进程密钥和新实例，不能复用上一个进程的私钥。非正常退出先按既有 OPEN/CLEAN 协议撤销旧会话。

登记结果固定为 `proofStatus: VERIFIED` 和 `runtimeQualified: false`。业务模型资格与真实凭据采用仍需独立验收；OS/binary 证明不属本期。

## 已签名代次控制

服务端只支持 `TRUSTED_MAIN_V1`。原准备记录冻结业务检查时刻、企业、actor/authVersion、session、executionInstance、公钥指纹及有效期；独立证明 reference/version/qualifiedAt 均为空。旧独立模式配置拒绝启动，旧记录不能转成当前准入。Main 签名证明持有私钥，不能证明 OS/原生进程来源；`runtimeQualified` 始终为 false。

| 方法与路径 | 用途 |
| --- | --- |
| POST `/desktop/ai/tasks/{taskId}/generations/challenges` | 当前 NORMAL Desktop 来源、进程实例持有证明、永久任务 owner 和已登记 native thread 核对后签发原操作挑战 |
| POST `/desktop/ai/tasks/{taskId}/generations` | 使用原逻辑意图、challengeId 与 Ed25519 签名提交一次；路径与正文 taskId 必须相同 |
| GET `/desktop/ai/operations/{operationId}` | 当前任务 owner 查询原不可变操作回执；新合法会话可核对旧来源回执，不改原来源、不重发旧签名 |

逻辑意图为以下固定顺序的 ASCII JSON；selection 非空时，内层按 `modelId,revision,priceRevision,policyEpoch,catalogVersion,capabilityDigest` 排序，所有版本为正十进制字符串且不超过 Java long，UUID 为小写规范形式：

```json
{"schemaVersion":1,"operationId":"00000000-0000-4000-8000-000000000001","taskId":"00000000-0000-4000-8000-000000000001","expectedVersion":"1","executionInstanceId":"00000000-0000-4000-8000-000000000001","nativeThreadId":"thread.1","contextMode":"REUSE","resumeFromGeneration":null,"selection":null}
```

`executionMode` 缺省沿用 TURN 字节；连续 Goal 的意图只接受 `executionMode: "GOAL"`，存在时追加到上述逻辑 JSON 的最后并参与摘要与签名。缺省向量 SHA-256 为 `b3240c2635141c6fa138f7c1a47f49880842dab1f5808e10c330744c4a922143`。签名输入逐行使用下列字段，每行一个 LF，末尾也有 LF；时间保留后台原字符串：

```text
DESKTOP_GENERATION_CREATE_V1
POST
/desktop/ai/tasks/{taskId}/generations
bodyHash
nonce
issuedAt
expiresAt
enterpriseId
sessionRef
executionInstanceId
keyFingerprint
challengeId
operationId
```

挑战沿用 PG 原时间起最多 60 秒，且不超过原会话与实例期限；同一来源最多 8 个未消费有效挑战，重读原操作不刷新 nonce 或期限。任务创建、代次控制和管理员 AI 操作共用不可冲突的 operation 命名空间，数据库锁与约束覆盖并发插入。意图与原来源不可更换，错误签名、篡改、外来来源、路径/正文不匹配及到期不消费。

有效签名的一次性消费、拒绝回执和审计在同一短事务提交，随后才返回 409/503。审计/数据库失败整体回滚；延迟约束阻止只消费挑战而缺原回执。当前任务版本冲突、状态不可运行、活动代次、模型资格缺失及准备能力未连接都有固定拒绝码。

准备阶段在同一事务核对签名、当前会话、task/thread owner、版本、当前选择及冻结限额，读取当前版本且已同步的有效权限/受信组织映射及所选模型资格后，可以提交 PREPARED；不再为后续每个模型请求重算完整 D01。generation、binding、lease、凭据申请、计时/指针、原回执与审计整体提交或回滚。PREPARED 不表示 Key 已领取、真实 turn 已启动或请求已获发送权；没有生产模型资格来源时继续明确拒绝。

回执丢失只 GET 原 operation，不重发签名、不创建新 turn、不刷新原期限。拒绝回执不可改写。Main 通过加密日志保留原意图、准备/凭据操作及结果；Renderer 仅通过受控业务 API 获得脱敏状态，不接收签名私钥、完整配置或已保存凭据。

## 凭据与请求控制

ISSUE/CLAIM 沿原准备执行，继续核对当前会话、实例、Key/原网关绑定、限额及有效期；模型/组织范围读取当前版本权限结果与受信路径，未同步不能签发/采用。执行 Key 的私有一次领取保留，不属于被取消的独立模型请求发送领取。领取不证明模型采用或最终准入。具体签名字段及规范字节沿既有 `DesktopCredentialProof` 与 Main proof schema；[原 V038 向量记录](litellm-execution-proof-v1-history.md#v038公开签名凭据控制与一次性交付)只核对字节合同，其中旧独立模式前置已退出当前实现。

网关经原生认证/模型权限校验后最小登记请求，Main 自动签名真实 task/generation/thread/turn、原 Key、请求摘要及 hold 关联，每个实际 HTTP 请求单独确认。登记/确认只处理必要关联和证明，不占任务调用次数、不激活或采用候选，不重复完整业务检查。一次最终原子准入集中定向核对必要会话/账号/任务/期限/限额，同时计次、激活真实 turn、采用轮换 Key/撤旧业务权限及记录唯一发送占用；取消后续独立发送许可 RPC。原生预算独立执行，不是跨库事务。认证异常终止原调用，UNKNOWN 不退次、不重发，只查原结果；Key 删除、费用释放或 HTTP 结束不证明原生已停止。阶段/丢回执/版本迁移详见[性能设计第 4/6 节](litellm-native-performance-design-history-20261030.md#4-每个实际-http-请求的目标流程)。

## TASK_LIMITS_V1：任务冻结限额与原生调用来源

服务端同时配置三个正整数：`enterprise.ai.tasks.max-calls`（`ENTERPRISE_AI_TASKS_MAX_CALLS`）、`max-active-seconds`（`ENTERPRISE_AI_TASKS_MAX_ACTIVE_SECONDS`）、`max-consecutive-failures`（`ENTERPRISE_AI_TASKS_MAX_CONSECUTIVE_FAILURES`）。三个都缺失时只允许元数据，部分配置或非法值拒绝。创建任务时冻结，不因登录或部署变更重置。

规范 ASCII JSON 仍为 `{"maxCalls":"3","maxActiveMillis":"120000","maxConsecutiveFailures":"2"}`；`policy_ref` 是 `TASK_LIMITS_V1:` 加该字节串 SHA-256，PG 独立核对。

现有实现的调用额度取自 `enterprise_ai_native_request_hold`，活动时长取自 `enterprise_ai_task_generation_clock`，旧 HELD/CONFIRMED 预占及 SEND_CLAIMED 历史仍按原语义处理。PF03 目标改为登记不计次，在最终准入事务原子占用调用次数和发送状态；剩余一次的并发最多放行一个。激活、候选采用及计次一起提交或回滚。已经准入/占用的调用不因失败、取消、费用释放或 UNKNOWN 退次，响应丢失/提交不明只查原请求，不从查询再次取得发送机会。新迁移不得把旧已占用记录变为可重发、重置累计限额或重复计次；具体状态/schema 待版本化实施，冻结 V001–V030 不改。费用与预算仍由 LiteLLM 负责，不与旧金额账本或正文容量绑定。

活动时间采用 PG 来源的保守上界，包含准备、等待及未知区间。只按已登记的原生终态、取消或确认未启动来源及不可变闭合回执关闭原区间；本期 Main 上报不升级成独立进程停止证明。旧执行未核清时不允许下一代次。普通新执行建立新 generation，turn 内 steer 沿用；连续 Goal 可跨原生 turn 沿用同一个 GOAL generation，后续 turn 单独保留原 hold/签名来源，不能改写首次回执。

## 聊天历史与恢复位置（2026-10-27 采纳）

以[恢复位置核对 ADR](../adr/2026-10-27-litellm-resume-without-full-history-validation.md)和 [T01 4.5.30](litellm-a04-t01-contract-checklist-history-20261030.md#4530-聊天历史验证简化与恢复位置核对)为当前目标，实施见[计划 H01–H04](litellm-a04-implementation-plan-history-20261030.md#33-聊天历史验证简化2026-10-27-采纳)，代码及新验收尚未完成。

原账号/task/thread 归属、恢复后的模型/工作区/审批/sandbox、当前执行终态及影响闭合的未决业务操作检查必须保留。Main 恢复时复用最近 ACCEPTED 闭合对应的最后实际 turn/终态及任务版本，仅做有界核对，确认原生末尾和当前状态；异常追加、回退或缺失即拒绝本次恢复，不逐项比较全部已闭合历史及条目。Java 验签、核对业务状态并出具闭合回执，不重新读取原生聊天历史；闭合事实不因历史读取失败被撤销，原未决操作也不因此取得重发机会。

已接受闭合和原操作回执可直接复用；更早条目变化或旧活动快照缺失不单独阻断准备、恢复、凭据交付或当前执行闭合。连续 Goal 保留实际 turn 关联及最后终态，不要求收齐全部历史快照。当前执行使用自身原生终态及必要业务状态闭合，不以收齐完整活动条目为前置；业务闭合不等于上游停止或费用结清。

取消完整旧快照、64 turn、其他追加数组/索引容量与整个会话轮数的绑定，复用加密 journal 的分段/分页和原操作查回；累计调用/时长/失败限额、发送占用、原不可变意图/回执及未决事实保留，不通过迁移或新建任务清零。保留单次读取、活动窗口与实际资源保护，不新增历史证明系统。

若现有闭合 evidence/schema 或签名正文的含义需改变，必须使用明确的新合同版本/profile，旧 V1/V2 规范字节和回执含义保持；不得以空摘要、假快照或放松旧 schema 实现。旧格式仅作原结果查回和迁移，必要数据库约束使用新迁移，不修改已应用文件。本轮没有修改任何签名实现、向量或数据库。

## 运行中轻量检查

PF06 只读取当前取消、期限、任务及必要会话/租约状态，不再遍历组织/授权或加载模型目录；通知配合轻量轮询和断线恢复，不因丢通知或退避放宽期限。PF05/PF07 保留并发/过期检查，定向查询、同事务复用及必要对象锁，网络等待在事务外。模型撤权由原生同步闭环完成。上述均待实施，不改变已发布签名向量。

## 验证与能力缺口

当前验证入口见[管理端测试说明](../../management/testing/README.md)。模型检查/激活及生产资格、真实企业授权下的同次请求、受限 Key 实际采用和 CNY 成本/预算仍按各自证据验收；组件 fixture、签名成功和 `executionAuthorized=false` 回执不关闭这些缺口。本轮仅更新文档；PF01–PF08 均需新的行为及性能证据，旧报告不自动关闭新架构验收。

# 历史：Desktop 执行实例与控制协议分阶段记录

> 本文封存清理前的分阶段说明，保留签名向量与当时证据。旧独立准入、Java attempt/金额/正文合同不是当前实现。当前合同见[执行实例持有证明](litellm-execution-proof-v1.md)与[本期范围](litellm-native-current-scope.md)。本文“当前”“后续”仅指各记录原日期。

# Desktop 执行实例持有证明 V1

2026-10-16 当前首期策略：用户确认按现有业务控制调用，独立客户端系统服务及设备/OS/进程证明延期。V055 和 ExecutionAdmissionPolicy 采用服务端 TRUSTED_MAIN_V1；准备记录冻结业务范围，独立证明字段为空，runtimeQualified 仍为 false。当前会话、持有签名、任务/Key/组织/模型/预算、首请求真实 turn 确认及一次发送继续核验，认证异常终止，不改 Codex core。后文各 V033–V054 阶段的默认独立资格拒绝属于原策略记录；INDEPENDENT_RUNTIME_V1 仍保留该检查，不能据此阻断首期业务模式，也不能把新模式写成独立证明通过。完整边界见[架构 5.2.2](litellm-integration-architecture.md#522-首期业务控制与独立证明延期)。生产正常 hook/Main 接线及全链验收仍待完成，历史报告不改写。

2026-10-19 执行范围更新：普通聊天每次用户新执行对应一个 generation；turn 内 steer 沿用；一次连续 Goal 执行跨多个原生 turn 共用一个 generation。准备意图可选 `executionMode: "GOAL"`，仅该值可用，字段存在时追加到规范正文的最后并参与摘要/签名；缺省不改变旧 V1 字节。V082 将其冻结为 GOAL，旧记录默认 TURN。首次激活与 task version 增量不变，后续真实 Goal turn 单独保存原暂扣/签名来源；不能改写首次回执，不能在普通执行中暗中扩大范围。闭合使用最后已登记 Goal turn，仍要求全部请求操作核清。凭据有效期、撤权和换 Key 策略独立于 turn 数量；当前到期停止，透明长任务续期仍待验证。细节以[架构 5.3.3](litellm-integration-architecture.md#533-业务执行与原生-turn-的对应关系2026-10-19-确认)和[5.4](litellm-integration-architecture.md#54-五分钟-key-与长任务)为准。

> 2026-10-14 方案更新：本文保留现有 V1 签名、身份、任务归属和原拒绝回执合同，不能因架构变更重新解释已签名字段。涉及原价格/金额/预算的合同仅按旧版本核对；新费用/预算采用 LiteLLM OSS，原生接入字段须显式版本化后真实验收。可信资格缺口与 app-server 边界不变，详情见 [ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)和 [T01](litellm-a04-t01-contract-checklist.md)。

本协议只把 Main 当前已核对的 NORMAL Desktop 会话与本进程公钥绑定。公钥持有证明不能证明软件来源、OS 身份或运行资格，不能直接授予 task、binding、租约、原生 Key 或模型 dispatch。后续控制请求还需要独立的挑战、防重放和真实任务归属检查。

实现位于 Main 的 `taskExecution/ExecutionIdentity.ts`、后台 `enterprise/execution/` 和 V030。私钥为每个 Main 进程生成的 Ed25519 `KeyObject`，只留在内存；仅导出 SPKI 公钥。Renderer/preload 不接收私钥、公钥、会话引用、实例引用或保存的 token。身份登记失败时受管执行继续不可用，账户登录、改密和退出仍可使用。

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

后台在网络会话核对后进入短事务，再检查 PG 中当前来源、账户版本和撤销事实，锁定原挑战，验证签名、一次性消费并登记。重复登记返回 409；错误签名、外来来源、到期及提交故障不留下已消费但未登记的状态。V030 约束挑战和实例原字段不可变，消费不可回退，实例期限等于原 Desktop 会话期限。

登记响应丢失时 Main 只 GET 原服务端实例 ID，不重发签名。登出、受限用途、来源更换或关闭进程会清除内存密钥和证明，并取消旧请求；迟到结果不能被采用。正常重启恢复原会话后生成新进程密钥和新实例，不能复用上一个进程的私钥。非正常退出先按既有 OPEN/CLEAN 协议撤销旧会话。

登记结果固定为 `proofStatus: VERIFIED` 和 `runtimeQualified: false`。G01/G02/G03、预算运行资格、OS/binary 校验、真实任务与凭据采用的完整验收仍需后续链路完成。

## 已签名代次控制与原拒绝回执

V033 和 `DesktopGenerationProof/Service/Controller` 开放 Main 的代次控制请求。当前只实现真实签名核对和持久拒绝；没有 PREPARED 正向分支，不创建 generation、binding、租约、Key 或 dispatch 许可。独立执行端资格端口没有生产放行实现；用户已确认暂无可信签发来源。`ExecutionRuntimeQualificationGate` 在同一 PG 事务内核对独立证据的完整原作用域与期限，缺来源返回 `RUNTIME_NOT_QUALIFIED`，来源歧义、故障或证据不匹配返回 `RUNTIME_QUALIFICATION_UNAVAILABLE`，Main 自报 build 不能成为资格。

| 方法与路径 | 用途 |
| --- | --- |
| POST `/desktop/ai/tasks/{taskId}/generations/challenges` | 当前 NORMAL Desktop 来源、进程实例持有证明、永久任务 owner 和已登记 native thread 核对后签发原操作挑战 |
| POST `/desktop/ai/tasks/{taskId}/generations` | 使用原逻辑意图、challengeId 与 Ed25519 签名提交一次；路径与正文 taskId 必须相同 |
| GET `/desktop/ai/operations/{operationId}` | 当前任务 owner 查询原不可变操作回执；新合法会话可核对旧来源回执，不改原来源、不重发旧签名 |

逻辑意图为以下固定顺序的 ASCII JSON；selection 非空时，内层按 `modelId,revision,priceRevision,policyEpoch,catalogVersion,capabilityDigest` 排序，所有版本为正十进制字符串且不超过 Java long，UUID 为小写规范形式：

```json
{"schemaVersion":1,"operationId":"00000000-0000-4000-8000-000000000001","taskId":"00000000-0000-4000-8000-000000000001","expectedVersion":"1","executionInstanceId":"00000000-0000-4000-8000-000000000001","nativeThreadId":"thread.1","contextMode":"REUSE","resumeFromGeneration":null,"selection":null}
```

该向量 SHA-256 为 `b3240c2635141c6fa138f7c1a47f49880842dab1f5808e10c330744c4a922143`。签名输入逐行使用下列字段，每行一个 LF，末尾也有 LF；时间保留后台原字符串：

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

有效签名的一次性消费、拒绝回执和审计在同一短事务提交，随后才返回 409/503。审计/数据库失败整体回滚；延迟约束阻止只消费挑战而缺原回执。当前任务版本冲突、状态不可运行、活动代次、资格缺失和后续准备能力未连接都有固定拒绝码。回执保留实际观察的任务版本、原请求版本、原来源与正文摘要，固定 `state=REJECTED,runtimeQualified=false,executionAuthorized=false`，禁止历史改写；不能把 V023 的 READY 元数据当作 PREPARED 授权。

Main 在请求挑战前，先核对真实 native thread、本地永久 owner、当前目录与后台任务版本，并以系统 safeStorage 保存原意图。目录只沿显式当前选择生成签名选择，不自动采用默认模型。提交丢回执只 GET 原 operation；未能核对的旧意图阻止新操作。账号切换丢弃迟到结果，新合法会话只查回原操作。Renderer/preload 的 prepare 输入仅含 requestId 和 clientTaskId，返回脱敏拒绝原因；私有意图、会话、实例、版本、模型配置及签名不交给 Renderer。

同一进程中的真实 native 读取与签名控制不证明重启恢复。锁定 binary 的零 turn thread 在关闭后没有持久历史，新 prepare 必须返回 NATIVE_UNAVAILABLE；已保存原拒绝回执仍可查询，不重建 thread 或重做签名。任务限额及内部计数合同见下节；正向资格、真实代次/turn 拥有者、原生凭据采用及一次性 dispatch 仍须后续实现和真实验收。

## TASK_LIMITS_V1：任务冻结限额与原调用记录

V034 的限额、当前代次指针、计时来源和 attempt 调用占用分别独立保留，均不授运行资格。后台部署必须同时配置以下三个正整数；秒转毫秒须在 long 范围内，无小数、空白或前导零。三个值都缺失时仅允许任务元数据，不建立限额或执行许可；部分缺失或非法配置拒绝启动该服务，不能套默认值。

| Spring 属性 | 环境变量 | 含义 |
| --- | --- | --- |
| `enterprise.ai.tasks.max-calls` | `ENTERPRISE_AI_TASKS_MAX_CALLS` | 整个任务最多派发的调用数，含所有代次、重试和模型工具循环调用 |
| `enterprise.ai.tasks.max-active-seconds` | `ENTERPRISE_AI_TASKS_MAX_ACTIVE_SECONDS` | 整个任务可用活动时间上限 |
| `enterprise.ai.tasks.max-consecutive-failures` | `ENTERPRISE_AI_TASKS_MAX_CONSECUTIVE_FAILURES` | 连续失败及尚未核清调用占用的额度 |

三个值按以下 ASCII JSON 顺序规范化，数字使用十进制字符串；`policy_ref=TASK_LIMITS_V1:` 加该字节串的 SHA-256。PG 独立计算并核对摘要，不能提交不匹配的策略。配置值在真实新任务的创建事务中冻结，与 owner、thread、回执和审计一同提交；后续登录、服务重建或部署配置改变不改原值。旧任务若已有 generation/request 而缺原计数来源，拒绝补写零值。

```json
{"maxCalls":"3","maxActiveMillis":"120000","maxConsecutiveFailures":"2"}
```

每个原 attempt 的调用占用从 `HELD` 开始，预留与 request、预算、正文同事务提交；相同 exchange 查询原回执，不新增占用。首次 `RESERVED→DISPATCHED` 将占用改为 `CONSUMED`，PG 记录原时间和任务内单调调用序号。只有 `RESERVED→REJECTED` 且账务为 `RELEASED` 的已确认未派发 attempt 才转 `RELEASED`；已派发后，失败、取消、UNKNOWN 或费用结算均不减少累计次数。禁止重新派发、重置 RESERVED、删除历史或改写已知终态。

已知连续失败按调用序号核对：最新已知成功之后的 FAILED/CANCELLED 计入失败；所有仍 DISPATCHED/UNKNOWN 的调用继续占用失败额度，包括较早序号的未知调用。较晚成功和费用结算不能抹掉这些未知调用。当前已消费次数加 HELD 不得超过次数上限；已知失败加未知调用加 HELD 不得超过失败上限。新预留额外占一个名额，派发原 HELD 不再占第二个名额；均在 PG 控制与原 task 锁内重算，裸 SQL 也执行同样保护。

当前内部代次接入仅接受第一次、实际 thread 非空的 generation，并原子建立 PG 计时来源和当前指针。该来源计算保守活动时长上界，包含准备、等待及 UNKNOWN；它尚不是实际 native 活动区间测量。PG 时间或来源无法核对、时长为负或溢出时拒绝；到达上限后，新预留及原 HELD 派发均拒绝。CLOSED 元数据不关闭计时、不放行下一代次；STOPPING/CLOSED 只把来源保留为 UNKNOWN，不能重新 OPEN。后续必须连接独立核对的未启动/原生停止来源及版本化关闭合同，才能关闭原活动区间并顺序追加代次、thread 和指针；当前不能通过改状态、换会话、结束费用或伪造时间来恢复。

迁移不为历史内部记账行制造资格、限额、指针或计数。这些非 Desktop 原始夹具保留原内部组件行为，但公开准入和诊断执行拥有者必须核对完整冻结限额及真实资格；缺限额的真实 Desktop owner 不能新增 generation/request/attempt。当前签名代次接口仍只提交拒绝回执，未开放正向 PREPARED、原生 turn 绑定、凭据采用或 Provider 出口。PG 组件测试中的明确内部 fixture 不替代这些全链验收。

### V035：提交时 owner 与累计来源

V034 的插入前存在性检查不能看到另一事务尚未提交的 Desktop owner；在同事务较晚登记 owner 或并发等待父记录时，不能只靠该检查保证提交事实。V035 保留 V034 原文件，在 generation/request/attempt 和 owner 写入前统一取得原实例、控制行、task 锁；限额、pointer、clock、call 的直接写入也先取得同一实例锁。短事务必须使用 `READ COMMITTED`，其他隔离级别返回 `TASK_EXECUTION_ISOLATION_UNSUPPORTED`，避免等待锁后继续沿用看不到新 owner 的旧快照。

延迟来源约束覆盖 generation、request、owner、冻结限额、pointer、call 和 attempt。提交时若已有 Desktop owner、缺原冻结限额且存在 generation/request，返回 `TASK_LIMITS_NOT_CONFIGURED`；配置完整时，已有 generation 的 thread 必须属于该任务，原指针、clock 和 attempt 占用仍需完整一致。只有元数据且无执行历史的 owner 可保留缺配置状态。新增 owner 不能收养另一 thread 的历史，也不能将非 Desktop 旧记账行改成缺来源的 Desktop 运行事实。

升级若发现上述已提交的不一致历史，返回 `TASK_EXECUTION_HISTORY_REQUIRES_RECONCILIATION` 并整体回滚；保留原记录及迁移 checksum，不补零或生成资格。DDL 后段失败也恢复原函数和触发器。上述来源约束不授运行资格、PREPARED、租约、Key、turn 绑定或 dispatch；旧非 Desktop 内部记录保留仍不代表公开调用许可。


## V036：首次 PREPARED 事务与原准备回执

V036 接续 V033–V035，保留旧迁移及全部原拒绝回执。首次 `REUSE`、`resumeFromGeneration=null` 的请求，在原签名控制事务内依次核对当前 NORMAL 会话、原实例持有证明、永久 task/thread owner、task 版本/状态、独立资格来源、当前模型目录/策略/价格/能力摘要和原冻结空指针。无独立生产资格来源时仍提交原 `RUNTIME_NOT_QUALIFIED` 拒绝；Main 自报或数据库中的组件 fixture 不能成为资格签发来源。

上述检查通过后，同一事务将 task 版本 CAS 加一，追加首个 PREPARED generation 和原 thread，建立 PENDING binding、原 PG 300 秒租约及 ISSUING 原凭据申请/事件，保留独立资格原作用域/版本/期限、原选择和限额 policyRef，再提交不可变 PREPARED 操作回执及审计。计时和指针仍由原 V034 触发器派生；资源引用沿 V032 同事务登记。`GatewayCredentialIntentService` 只有 PG 依赖，不发送原生 Key 请求、不建立 Redis 交付或模型出口。任何来源、回执或审计失败整体回滚，包括挑战消费和 task 版本。

`enterprise_ai_generation_preparation` 是已核对资格的历史来源记录，不是资格签发服务。数据库将其与原已消费挑战、task/thread、session/instance/public fingerprint、当前策略/目录/模型价格和原 frozen limits 联系起来；延迟约束要求原 generation/binding/lease/credential/receipt 全部提交。PREPARED 占用活动代次唯一槽位，不能追加第二个代次。原准备事务内禁止把 ISSUING 改成已发送意图；PG 事务外的单次凭据副作用继续由 V028 拥有者负责。

原操作查询新增 `state=PREPARED,errorCode=null,httpStatus=200` 分支；保留 V1 原 profile、正文摘要和原来源，`version=expectedVersion+1`。Main 私有 `preparation` 仅有 generation、bindingId、credentialId、credentialDeliveryId、ISSUING 初始状态与原租约 id/sequence/issuedAt/expiresAt；不含 Key、完整 provider 配置或原始 app-server RPC。这里返回的是原准备结果，查询不会重新申请、刷新期限或将历史拒绝改成准备。Main 校验完整有界回执及原显式首次 REUSE 意图，按原 operation 保存。Renderer 只看到 operationId、PREPARED 和 `executionAuthorized=false`；拒绝分支继续保留固定 reasonCode。

PREPARED 尚不允许 `requireCurrent`、租约续期、attempt 预留、native turn 写入或改成 READY/RUNNING/STOPPING/CLOSED。凭据准备仅在原资格期限、NORMAL session、实例证明与 policyEpoch 仍有效时查询同一来源；到期/退出保留原记录，不刷新或补发。原生实际采用、可信 bind-turn、未启动/停止证据、区间关闭、恢复和一次性 dispatch 要通过后续明确拥有者接续，不以 PREPARED、Key 创建成功或费用结算充当执行事实。

本批真实 PG 组件夹具明确标记 `pg-component-fixture:no-runtime-attestation`，只验证生产准备拥有者及原数据库约束；未注册测试资格 bean 或模拟公开接口放行。生产默认拒绝与真实 Electron/native 回归单独记录，不将这些组件结果计为正向资格或推理验收。累计付费调用/费用继续为 0，原 CNY 1.00 上限不重置。

当前代码的 13 项不同 Java 单元、176 项不同真实集成、完整 Desktop 2836 项和两项真实端到端均通过；原失败、迁移/并发 XML、源码/构建快照、实际 safeStorage/native 证据与隔离资源清理见 [首次准备阶段报告](../../management/testing/results/x03-generation-preparation-20261014.json)。实际资格、凭据采用、turn/binding、派发和全链仍按原完成条件开放。

## V037：准备阶段的一次性凭据领取

Main 必须在 `turn/start` 前取得受管凭据；如果领取要求代次已可执行，就会阻断这一顺序。V037 接续 V036 的原准备来源，允许内部凭据协调器在 PREPARED/PENDING 阶段提交一次发行意图、通过固定 LiteLLM 300 秒协议建立 Key 和原加密交付，再按原 session/instance 领取。Key 成功只把原凭据置为 ACTIVE，保留 PENDING binding 和无 turn 的 PREPARED generation；只有后续可信原生 turn 拥有者才可激活 binding。历史非 Desktop 组件保留既有行为，旧迁移文件不改。

`enterprise_ai_prepared_credential_source_is_current` 核对原准备来源、task 版本/永久 owner、当前 NORMAL 会话和账号 authVersion/状态、原实例 fingerprint/期限、保留资格期限、当前 policy/catalog/模型价格、原冻结指针及活动时间上界。初始租约先于最终准备回执构建；V036 原延迟约束仍在提交时要求完整不可变回执。内部来源函数不是资格签发服务或公开授权入口，公开凭据拥有者还必须独立核对可信资格与当前主体权限。

发行和交付写入在语句及提交时核对原 credential/delivery/lease/recipient、固定 RESPONSES 和当前准备来源。原 lease 仍是 sequence=1、PG 原期限，不能通过领取续租；退出、资格/限额到期、账号或当前模型策略变化后拒绝继续。准备事务内不得提交发送意图的原断言和 V036 约束保留。撤销、交付失效和原 Key 清理在来源失效后仍可执行，不重建明文或刷新原期限。

领取仍先在 PG 不可逆提交 CLAIMING，再事务外执行 Redis GETDEL，最后重核原来源并提交 CLAIMED 后短暂回调；一次性材料随后清零。并发或回执丢失不能重新领取，消费后的失败沿原撤销/核对路径保留。PG 禁止 PREPARED binding 被裸 SQL 或 Key 成功改成 ACTIVE；真实 turn 绑定、运行资格、实际 app-server 采用、dispatch、权威关闭和恢复继续由后续拥有者接续，不以 Key、CLAIMED 或清理确认代替这些事实。

V037 本批真实 PG/Redis/固定 LiteLLM 组件、迁移和扩大回归分批去重 216 项、13 项不同 Java 单元通过，无跳过；包含晚期账号版本变化后的提交回滚与实际 create 请求计数为 0。当前构建的 Electron/native 与 Main/后台两项用例仅验收默认资格拒绝、归属和恢复，不验收内部准备凭据的公开发行或原生采用。298 项源码/构建一致，49 个测试容器及两个实际项目无残留；失败与最终源码/XML/JAR/日志见 旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。独立资格及完整费用上界仍缺，累计付费调用/费用为 0，原 CNY 1.00 上限不重置，Goal 保持 active。

## V038：公开签名凭据控制与一次性交付

公开固定入口为 `POST /desktop/ai/tasks/{taskId}/credential-challenges`、`POST /desktop/ai/tasks/{taskId}/credentials:issue`、`POST /desktop/ai/tasks/{taskId}/credentials:claim` 和 `GET /desktop/ai/credential-operations/{operationId}`。仅当前 NORMAL Desktop 来源可调用；task 永久 owner 和当前进程原持有证明仍须匹配。原操作查询允许本人新合法会话只读历史元数据，不迁移原领取权限。

Intent 规范 JSON 固定字段顺序：`schemaVersion=1, operationId, taskId, expectedVersion, executionInstanceId, preparationOperationId, action`；版本用正整数字符串，UUID 规范化，action 仅 `ISSUE` 或 `CLAIM`。签名 profile 为 `DESKTOP_CREDENTIAL_ISSUE_V1` / `DESKTOP_CREDENTIAL_CLAIM_V1`；LF 行依次为 profile、POST、对应固定路径、bodyHash、nonce、issuedAt、expiresAt、enterpriseId、sessionRef、executionInstanceId、keyFingerprint、challengeId、operationId，并包含末尾 LF。服务端只接受原 intent 和原准备 operation；动作互换或原来源/正文更换不消费。原 PG 最多 60 秒期限受 session/实例期限共同限制，同一 session 最多 8 个未到期未消费挑战，不刷新旧挑战。

原签名授权短事务锁定当前来源、task 和挑战，核验真实 Ed25519 签名后消费一次，核对当前版本/状态、独立运行资格、原准备资格作用域/版本/原期限、当前原模型目录/策略/权限/价格/能力摘要及 V037 原来源。缺资格持久保存 REJECTED；ACCEPTED 还要求实际运行配置可用及原 ISSUING 或 ACTIVE/AVAILABLE 交付状态。原挑战消费、不可变结果及审计一起提交或回滚；数据库立即/延迟约束核对原来源和状态，消费无结果及跨 admin/task/generation/credential 命名空间被拒绝。ACCEPTED 不是运行许可，也不证明外部发送完成。

提交后原协调器在每个发行、领取短事务重新调用独立资格及当前权限拥有者；外部 Key 管理和 Redis GETDEL 不进入 PG 事务。发行沿原 ISSUE_UNKNOWN 单次发送机会，不重建原凭据；领取沿原 CLAIMING→GETDEL→CLAIMED，只有消费原签名的这次成功请求可取得短期材料。普通 GET 和审计只保留原摘要/状态，不回传或重放 Key。领取响应明确 no-store，Key 仅经 ASCII 有界 byte 输出，临时 byte/char 回调随后清零；输出失败沿原撤销/核对路径处理。

`enterprise.ai.native-credential.enabled` 默认关闭；显式实际配置工厂只提供后台 Key 管理和独立临时交付存储。TLS 管理源/信任/pin、管理 Key 与 delivery Redis 地址/密码/database/规范 AES-256 key 必须完整；运行配置不签发运行资格、不提供推理路径。原生实际采用仍只能经 Main 与 Codex app-server。当前独立资格来源暂无，生产拒绝；PG fixture 和内部配置组件不替代独立证据。

本批 17 项不同 Java 单元、227 项不同真实集成通过，无跳过；严格 E2E 类型和修改夹具 lint 通过。当前 V038/JAR 的真实 Electron/native/系统 safeStorage 与生产 Main/真实后台 Node 各 1 项通过，仅验收默认资格拒绝、原 owner/限额及退出和重启，Node 不替代 native。307 项源码/构建哈希一致，53 个明确 Java 测试容器及两个实际项目独立确认无残留。 原失败、最终证据及验证边界见 [本批报告](../../management/testing/results/x03-signed-native-credential-control-20261014.json)。独立可信资格来源仍暂无，生产保持默认拒绝；原生 Main 凭据采用、可信 turn/binding、一次性 dispatch、权威关闭/恢复，以及诊断、激活、退役、页面和全链仍按完成条件开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整费用上界未合格；现有部署不升级、不自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### Main原ISSUE与私有恢复

Main 的 `EnterpriseDesktopCredentialProof` 使用 V038 固定 canonical JSON 和 LF 签名合同。ISSUE 挑战必须完全匹配当前 Main 原私有证明、原会话、task/operation/action/bodyHash，最长 60 秒并同时受 proof/session 期限限制；有限回执必须匹配原 preparation/version/instance/摘要和动作。Main ISSUE 方法拒绝 CLAIM，普通 GET 严格解析无材料回执。

原私有 owner 索引在 schemaVersion=1 上兼容增加可选 `credentialOperations`（每 owner 最多 128）。记录为原 intent、原 sessionRef、首次 receipt 或 null；原操作不能删除、换意图、换来源或改写首次回执。每条 intent 必须对应同一 owner 的原 PREPARED，expectedVersion/instance/session 均匹配；ACCEPTED 中的 credential/delivery ID 还必须匹配原准备。原 task/generation/credential operation ID 全局唯一，索引仍只由 Main 经系统 safeStorage 保存，并保留原私有目录、文件、原子 rename/fsync 和容量限制。

白名单业务入口 `enterprise-task:issue-credential` 仅接收 requestId/clientTaskId。新 ISSUE 要求原本人 NORMAL 会话、原实例、当前原 native history 和 task READY/version，Main 从私有记录取得原 preparation；未知原 ISSUE 或已 ACCEPTED 原授权禁止替换发送。重复原 request 只返回首次已存结果或 GET 原 metadata；本人新合法会话能只读恢复历史，不继承原发行或材料领取权。HTTP 拒绝、丢响应、退出与重启均不重放原签名。Renderer 只收到有限 REJECTED/ACCEPTED 和 executionAuthorized=false，原准备、凭据/交付 ID、session/instance、摘要及材料不回传。ACCEPTED 不是外部 Key 已生成、已采用或可执行的证明。

本轮定向单元 69 项通过；桌面全量 2849 项通过、3 项既有跳过，release/reference/native verifier 原检查均通过。Main/Renderer 类型、严格 E2E 类型、lint 和桌面构建通过；当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 各 1 项通过，两个实际 Compose 项目独立确认无残留。309 项源码/构建哈希一致。 原失败和真实证据见 [本轮报告](../../management/testing/results/x03-main-credential-issue-control-20261014.json)。独立可信资格来源仍暂无，生产保持默认拒绝；本轮未发送 CLAIM、未领取或采用 Key、未创建 turn 或授 dispatch。原生采用、可信 turn/binding、一次性派发、原授权与发送间崩溃恢复、权威关闭及下一代次恢复，诊断、激活、退役、页面和完整正向验收仍开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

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


### 2026-10-16 锁定 native 的启动取密、缓存与 401 本机探测

新增 `desktop-app/scripts/verify-native-provider-auth-cache.mjs`，通过项目 AI-free AppServerClient/StdioTransport 驱动锁定的实际 app-server。七个独立 Provider 上下文、真实 thread/turn 和本机合成 Responses 服务只保存合成 token 指纹及请求计数。取密端点只是无生产认证能力的测试夹具；未连接企业 Key、LiteLLM、真实 Provider 或企业网关。原轮换脚本共享夹具辅助函数，并隔离 HOME/CODEX_HOME、遥测和系统代理，本机 token 不经代理路由。

实测结果：初始化 session 时已有取密调用；无材料仍可创建 thread，并可在材料就绪后启动正常 turn。若从未取得材料仍主动启动 turn，原生会发送一次无 Authorization 请求，收到夹具 401 后失败，故 auth.command 失败本身不能替代 Main/网关闸门。默认缓存及显式 0 会跨 turn 复用旧 token；1000 ms 配置在下一次请求取得新 token。request_max_retries/stream_max_retries 均为 0 时，同一 turn 的过期 token 仍产生 401→刷新→200 的两次 POST；持续 401 为两次 POST 后失败，刷新命令不可用则首次旧 token 的 401 后失败。所有请求核对实际 thread/turn 与独立关联标签；关联标签不是认证。

本次新增十项检查通过，包含 13 个真实 turn / 15 次本机模型 HTTP POST；原脚本短周期的活动 turn 工具续接、双任务隔离、手工本地压缩、进程重启恢复和无明文持久化五项检查也重新运行通过，包含 6 次本机 HTTP。没有重新运行五分钟等待，也不把短周期结果当长任务资格。两个探测均确认进程退出、本机服务关闭和隔离文件清理；原始失败与最终源码/测试摘要保留在[本轮报告](../../management/testing/results/litellm-native-auth-cache-401-20261016.json)。

创建后且 turn 前主动触发取密与可信采用确认仍未获得协议证据；不能用 thread/start、Main byte 回调或此合成夹具认定企业运行时合格。下一步须确定受认证的创建意图/task/generation broker 与采用确认位置，接入原 Main 签名领取，继续真实 turn 绑定和网关同 attempt 至多一次上游发送验证。G01/X01/X03、有效授权 EB01–EB06 与实际 CNY 成本门禁保持开放；未修改 app-server 或企业授权校验，付费调用 0 / CNY0.00，原累计 CNY1.00 上限不变。

复现（仓库根目录，先安装锁定依赖）：

```bash
npm --prefix desktop-app run build:codex-app-server-client
node desktop-app/scripts/verify-native-provider-auth-cache.mjs /absolute/path/auth-cache-evidence.json
node desktop-app/scripts/verify-native-provider-key-refresh.mjs /absolute/path/refresh-evidence.json
```


### 2026-10-16：已接受的网关首请求确认顺序

2026-10-16 用户已接受“网关首请求确认”。启动真实 turn 本身不授予上游发送许可；网关对到达的已认证请求设置有界等待，Main 取得真实 turn ID 后通过受认证签名操作确认原 task/generation/binding/lease 与当前业务权限，确认和请求须指向同一受限 Key、原生实例及原 attempt。超时、退出、撤销、来源/关联不符均不得向上游发送。网关收到 Key 的认证请求才提供采用观察，本地 byte 消费、领取回执和 Main 自报均不能代替；该设计已确认，真实 Electron/native 正向链及 OS 进程来源仍待实现与验收。原生 `x-client-request-id` 为 thread ID，不能当成 turn、唯一请求或一次发送凭证。工具续接和多次模型调用各自按原逻辑请求/attempt 处理；认证异常按[当前终止策略](litellm-integration-architecture.md#521-认证异常终止调用)中断调用，不继续 401 自动恢复。

该决策更新当前目标顺序，以上历史探测结果仍保持原证据范围；本轮未新增真实 native 或 Electron 采用通过项。


### 2026-10-16：首请求签名确认的本机协议验证（非生产接通）

真实锁定 app-server 经项目 AI-free client 驱动 9 个真实 turn，通过显式签名暂扣夹具产生 11 次网关 HTTP POST、8 次计数的本机上游请求。确认前零上游；确认超时/撤权均零上游；错误密钥、篡改真实 turn 和重放确认拒绝；工具续接在同 turn 中建立独立 attempt 并再次等待确认；两个并发 thread 各自隔离。上游 401 后，原生刷新到不同合成 Key 并发起第二次 POST，仍只保留原 attempt、上游次数为一；发送后断连保留 UNKNOWN，不能重开发送机会。

原 auth/cache 探测新增全字段解析后摘要断言：两组真实 401 恢复前后原始 body 字节摘要不同，但完整 JSON 内容一致，源于对象字段顺序。保留全部字段、标量和数组顺序的规范化摘要只作为本机重试关联候选，不能作为授权、可信原生来源或唯一原请求证明；生产需冻结跨语言数字/重复键/编码合同并覆盖合法重复内容、重试与多 worker。不能使用原始 body 字节哈希、thread ID 或任意客户端关联标签单独识别一次发送。

本轮 33 项验证器单元（含 10 项新增夹具断言）、11 项新原生流程检查及 10 项既有 auth/cache 检查通过，共 54 项不同检查；前两次较早通过运行不重复计数。签名逐项绑定企业/会话、task/版本/generation、授权版本/policyEpoch、binding/lease/序列、执行实例/原生进程代次、真实 thread/turn、Key 指纹、请求摘要、原 attempt、nonce 和期限；夹具在实际发送占用前再核对当前范围。脚本 lint 通过，实际进程退出、本机连接关闭、隔离 CODEX_HOME 无合成明文 Key 及临时目录清理均已核对。

只有 app-server 和 AI-free client 为真实执行组件。网关、业务权限、签名密钥、凭据和上游均为本机内存夹具，初始合成 Key 已可由夹具命令取得；没有验证生产创建前可信 bootstrap/OS 来源、Electron Main、LiteLLM hook、公开签名接口、持久 PG 占用或多 worker。该夹具不进入生产 Main，也不关闭 G01–G03、X03/E11/F09、企业授权/CNY/预算门禁。下一步实现这些生产控制点和原结果查询，再用真实独立授权来源复验。未修改 app-server、固定参考、授权检查、Java、迁移或部署；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变，未暂存/提交，Goal 继续 active。

完整证据与源文件摘要见 [本机首请求验证报告](../../management/testing/results/litellm-native-request-hold-20261016.json)。


### 2026-10-16：PG 暂扣/占用原语的开发验证

内部 `NATIVE_REQUEST_HOLD_STORE_V1` 与前述内存夹具 profile 分离，尚不是已接通的公开 Main 协议。原范围快照、逻辑请求 ID、thread/turn、原 attempt、网关 owner、摘要、nonce 和 PG 期限全部进入签名；只有 Ed25519 验签成功且受信 Authority 在同一短事务内完成真实 turn 绑定，才可持久 CONFIRMED。SEND 前再次核验完整冻结范围及 Authority，单次占用提交后方能临时返回 maySend。禁止调用者把组件包在外层事务中提前取得未提交许可。

持久记录和 append-only 状态历史不能修改 owner、期限或 nonce；EXPIRED/CANCELLED/UNKNOWN 不重开。UNKNOWN 只允许原上游的迟到传输结果收敛，不能视为业务成功、费用结算或原生权威关闭。binding + 可信逻辑请求 ID 标识原调用，摘要负责内容绑定；同一 turn 中不同逻辑 ID 可有相同内容，原 ID 不能换 turn/内容。逻辑 ID 的真实分配/核验及请求关联尚未实现，不能由客户端自报、仅 body hash 或随机交换编号替代。

V049 升级/重复与晚期 DDL 回滚、真实 PG 并发确认/占用、重启、丢回应、错误签名/换公钥、撤权、换 Key 保留原槽、期限及晚期提交失败均已验证。正向业务资格/激活/限额回调只存在于测试，不注册 bean；本轮不新增独立可信资格源，不修改 PREPARED 激活规则。真实 Main 签名 API、当前业务 Authority、可信 OS/进程来源、生产网关/LiteLLM hook、多 worker 请求关联及实际上游至多一次仍待完成。证据及精确测试计数见 [PG 暂扣报告](../../management/testing/results/litellm-native-request-hold-store-20261016.json)。


### 2026-10-16：原生暂扣纳入任务累计限额（开发验证）

V050 将原生暂扣与旧调用合并计入同一份任务冻结策略，Java 快照和 PG 写入使用统一计数来源。HELD/CONFIRMED 在原截止时间内占名额；未发送超时、取消或拒绝释放名额，原 ID 仍不可重开。SEND_CLAIMED/UNKNOWN/UPSTREAM_FINISHED 始终计入累计调用及未决失败空间；传输完成和后来旧调用成功均不能抹去原生未决结果。没有权威原生结果来源时保持保守计数，不将其标为业务成功。

原生发送要求原 generation 已 RUNNING，且原任务、指针、时钟、冻结限额和期限仍有效；提交前再次检查，晚期任务关闭、时间超限或暂扣到期会整笔回滚。PREPARED 只能暂扣，V036 真实 turn 激活保护保留。新原生暂扣缺少原冻结限额即拒绝，历史记录不补造零计数；本轮不新增金额账本、正文链或资格发行源。

当前源码通过 8 项单元、61 项真实 PG 集成，共 69 项不同测试，其中 15 项新增；覆盖最后名额并发、单 SQL 多行、原生/旧调用交叉、UNKNOWN、期限及晚期回滚、V049→V050 升级重复与 DDL 回滚。生产 Authority、真实 turn 激活、Main 签名 API、可信逻辑请求/OS 来源和 LiteLLM hook 尚未接通，正式企业授权/CNY/预算验收及完整 Goal 继续开放。付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置；未新增暂存/提交/部署。证据见 [原生累计限额报告](../../management/testing/results/litellm-native-request-hold-limits-20261016.json)。


### 2026-10-16：签名确认与真实 turn 激活事务（开发验证）

V051 新增不可变激活回执，保留原 PREPARED 回执、Key 领取、租约和任务计时原事实。暂扣服务验签后，在同一短事务中写入 CONFIRMED、绑定原生 turn，并将原 generation / binding / task 转为 RUNNING / ACTIVE / RUNNING，任务版本仅递增一次；提交前来源失效则全部回滚。后续工具续接只复用同一 turn 的激活关系，每个逻辑请求仍独立签名、受累计限额约束并只能领取一次发送许可；不同 turn、终止后重开和改写激活记录均拒绝。

NativeTurnActivationService 是内部激活 owner，未注册请求 Authority 或 HTTP 入口。它每次确认/发送及提交前核对当前会话、证明公钥、独立运行端资格、原生 Key、完整组织归属、模型授权和原价格版本；ModelGrantPolicy 增加原生价格快照及原生凭据原始关联的读取，旧资格门禁保留。独立资格发行源、受信 process generation / logical request ID、Main 签名 API / 真实 turn 入口与 LiteLLM hook 仍未接通，生产默认拒绝；不将正文 metadata、线程 ID 或签名持有本身视为完整授权。

本轮 135 项不同测试通过，含 16 项新增真实 PG 测试；覆盖首次激活、并发、错签、撤权、提交前撤回、续接、不可变性和 V050→V051 重复迁移及晚期 DDL 回滚。激活正向运行端资格、价格和 Native API 是明确内部夹具；另有原生 Key / Redis 兼容回归使用仓库既有镜像（实测 core 1.104.2 / enterprise 0.1.71），未执行推理，两者均不代表目标 1.106.0 / 0.1.76 的正式企业授权、CNY 或预算验收。企业授权校验保持原样，付费推理 0 / CNY0.00，原累计上限 CNY1.00 未重置。完整 Goal 继续开放，未暂存、提交或部署。证据见 [真实 turn 激活报告](../../management/testing/results/litellm-native-turn-activation-20261016.json)。


### 2026-10-16 Main 原暂扣请求签名控制落地

已接入 `GET /desktop/ai/native-request-holds/{id}` 与 `POST /desktop/ai/native-request-holds/{id}:confirm`。入口要求当前 NORMAL Desktop 会话；提交时复核 PG 会话、实例证明及本人永久任务归属，确认仍绑定原企业、session/authVersion、实例与完整 Owner。Main 使用进程私钥签名原真实 turn、请求摘要、nonce 及未经改写的微秒时间戳；POST 回包丢失或拒绝后只查询原 ID，不重发签名。新合法登录可查本人原元数据，不能继承旧会话的确认权。撤销网关注册会阻止确认，但不阻止本人读取原结果。

确认结果不含 `maySend`，也不提供 Desktop claim 路由。实际网关仍须通过原 mTLS 身份和独立的一次发送 CAS；持久 `SEND_CLAIMED`/`UNKNOWN` 元数据不能再次授权发送。Main 不伪造网关 Principal，不向 Renderer/preload 暴露签名或请求控制接口。原 10 秒期限、原子激活和一次发送语义保留。

本轮新增 19 个测试方法；最终后端 69 项通过，桌面全量 2,925 项通过、3 项既有跳过，typecheck/lint、44 项发布合约、参考分析与原生边界合约通过。并发验证中出现过渲染超时及提交期来源失效；最终按较低并发完成桌面检查，再单独运行后端，未放宽时限或授权。隔离验证漏复制的只读资源及 sandbox socket 限制分别补齐/复验，早期失败不算通过证据。

当前仅完成控制入口与组件验证。生产 `GatewayRequestHoldStore.Authority`、独立 OS/build/process 资格及逻辑请求来源、可信真实 turn 调用方、原生私有 bootstrap/采用链和 LiteLLM 已认证请求 hook 仍待接通；缺失 Authority 时观察、确认和发送均拒绝，多来源配置拒绝启动。不把 Main 声明、原生 metadata 或测试夹具当作生产资格。固定 core 1.106.0 / enterprise 0.1.76 的正式授权、CNY 定价及企业预算验收和其余 T08–T13 仍未完成；企业授权校验、app-server 源码和暂存区未改，本轮付费推理 0 次。A11 正文/跨系统可靠采集继续延后，不引入金额账本或人工费用工单。

证据：[本轮验证记录](../../management/testing/results/litellm-native-request-hold-control-20261016.json)。

### 2026-10-16 当前决定：认证异常中断，暂不修改 Codex core

用户已接受认证异常中断当前调用，撤下本期 Codex core 稳定逻辑请求 ID 扩展。先前 401 刷新/重发和内容摘要关联夹具报告保持原事实，不作为继续自动恢复的产品承诺。网关首请求确认与内部持久 hold 仍保留；具体终止、原 turn/generation 阻断及用户重新发起规则以[架构 5.2.1](litellm-integration-architecture.md#521-认证异常终止调用)为准。

已有实测表明 request_max_retries/stream_max_retries=0 仍可能触发 401 认证恢复，因此网关终止错误映射、并发阻断和 Main 失败收敛必须另做真实原生验证。本次只记录决定，未改运行代码，未获得新策略的正向验收；运行端独立来源和请求归属仍未补齐，生产资格门禁继续开放。


### 2026-10-16：网关暂扣控制与认证异常终止组件（开发验证）

新增仅经实际 mTLS 网关访问的暂扣 observe/GET/claim/cancel/finish/authentication-failed 控制接口。observe 以认证后的 Key 摘要定位原生凭据，仍须独立 Authority；原摘要、turn 和内容不可替换。GET 不返回发送许可，重复 claim 或丢回应不能恢复已领取许可，Main 签名确认继续走独立 Desktop 入口。

V052 保留原 task/generation 的不可变认证失败记录，在同一短事务中将待发送暂扣拒绝、已领取暂扣转为 UNKNOWN，并阻断原 generation 的新暂扣、确认及发送许可。Key 轮换、换逻辑编号、重连和迟到传输完成均不能重开；失败记录写入回滚则全部状态一起回滚。失败前已经领取的许可保留为已占用/在途，不能据此声称已撤回真实上游请求，也不伪造 generation 关闭或业务成功。

最终候选通过 65 项后端测试（20 单元、44 PG、1 真实 HTTP/mTLS 激活用例）、35 项验证器单元、12 项真实原生协议检查及 4 项迁移检查。真实固定 app-server 在本机夹具中接收 HTTP 400 / NATIVE_AUTHENTICATION_TERMINATED 后结束失败；网关认证异常零上游，上游认证异常保留一次已发送，均未刷新续发；两种场景启用 request/stream retry=2。V051→V052 升级、重复执行及末尾 DDL 失败回滚通过。初轮两条新断言失败及修复另存证据，不计通过结果；此前 24 项激活和 21 项网关 HTTP 回归在触发器修正前通过，不重复计入最终候选 65 项。

生产 LiteLLM post-auth/逐 deployment 发送/认证异常 hook、首次无效 Key 的可靠归属、Electron Main 调用与失败显示、bootstrap 和独立运行端/请求来源仍未接通。正向运行资格、Key、价格、上游和本机网关均为明确夹具；当前不构成固定企业版授权/CNY/预算或员工全链验收。Codex core、app-server、参考源码和授权校验未改，暂存区保持；付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置，未暂存、提交或部署，完整 Goal 继续 active。证据见 [认证终止组件报告](../../management/testing/results/litellm-native-authentication-termination-20261016.json)。

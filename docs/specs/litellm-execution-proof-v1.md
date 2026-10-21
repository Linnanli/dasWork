# Desktop 执行实例持有证明与当前业务准入 V1

2026-10-21 当前合同。完整企业桌面与必要授权控制保留，独立系统服务、设备/OS/进程证明移出本期。当前范围见[第二版范围](litellm-native-current-scope.md)；旧 V030–V082 分阶段说明、旧账本/正文及独立模式合同封存于[历史记录](litellm-execution-proof-v1-history.md)，不作为当前开发要求。已签名逻辑正文与签名向量不因本轮清理改变。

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

当前合法请求在同一控制事务中核对签名、当前会话、task/thread owner、版本、模型/组织授权、当前选择及冻结限额后，可以提交 PREPARED。generation、binding、lease、凭据申请、计时/指针、原回执与审计整体提交或回滚。PREPARED 不表示 Key 已领取、真实 turn 已启动或请求已获发送权；没有生产模型资格来源时继续明确拒绝。

回执丢失只 GET 原 operation，不重发签名、不创建新 turn、不刷新原期限。拒绝回执不可改写。Main 通过加密日志保留原意图、准备/凭据操作及结果；Renderer 仅通过受控业务 API 获得脱敏状态，不接收签名私钥、完整配置或已保存凭据。

## 凭据与请求控制

ISSUE/CLAIM 沿原准备执行，服务端再次核对当前会话、实例、模型/组织授权、Key 绑定、原网关归属、限额与有效期。只领取受限 Key，不以领取成功代替模型采用或发送许可。具体签名字段和规范字节沿既有 `DesktopCredentialProof` 与 Main proof schema；[原 V038 向量记录](litellm-execution-proof-v1-history.md#v038公开签名凭据控制与一次性交付)只用于字节合同核对，其中旧独立模式前置已退出当前实现。

网关暂扣已认证请求，Main 将真实 task/generation/thread/turn、原 Key 和 hold 绑定签名；当前权限及来源通过后，才能确认该原请求的一次发送权。认证异常终止原调用及后续发送；UNKNOWN 只查询原结果。不能因 Key 删除、费用释放或 HTTP 结束推断原生进程已停止。

## TASK_LIMITS_V1：任务冻结限额与原生调用来源

服务端同时配置三个正整数：`enterprise.ai.tasks.max-calls`（`ENTERPRISE_AI_TASKS_MAX_CALLS`）、`max-active-seconds`（`ENTERPRISE_AI_TASKS_MAX_ACTIVE_SECONDS`）、`max-consecutive-failures`（`ENTERPRISE_AI_TASKS_MAX_CONSECUTIVE_FAILURES`）。三个都缺失时只允许元数据，部分配置或非法值拒绝。创建任务时冻结，不因登录或部署变更重置。

规范 ASCII JSON 仍为 `{"maxCalls":"3","maxActiveMillis":"120000","maxConsecutiveFailures":"2"}`；`policy_ref` 是 `TASK_LIMITS_V1:` 加该字节串 SHA-256，PG 独立核对。

当前调用额度取自 `enterprise_ai_native_request_hold`，活动时长取自 `enterprise_ai_task_generation_clock`；`TaskExecutionLimitService` 在原控制/task 锁和短事务中重算。暂扣占位，原请求的一次发送不重复占位；已发送调用不因失败、取消、费用结算或 UNKNOWN 减少累计次数，未核清调用继续占用失败额度。费用与预算由 LiteLLM 原生负责，不再与旧 Java request/attempt、金额账本或正文容量捆绑提交。

活动时间采用 PG 来源的保守上界，包含准备、等待及未知区间。只按已登记的原生终态、取消或确认未启动来源及不可变闭合回执关闭原区间；本期 Main 上报不升级成独立进程停止证明。旧执行未核清时不允许下一代次。普通新执行建立新 generation，turn 内 steer 沿用；连续 Goal 可跨原生 turn 沿用同一个 GOAL generation，后续 turn 单独保留原 hold/签名来源，不能改写首次回执。

## 验证与能力缺口

当前验证入口见[管理端测试说明](../../management/testing/README.md)。模型检查/激活及生产资格、真实企业授权下的同次请求、受限 Key 实际采用和 CNY 成本/预算仍按各自证据验收；组件 fixture、签名成功和 `executionAuthorized=false` 回执不关闭这些缺口。本轮不补这些功能。

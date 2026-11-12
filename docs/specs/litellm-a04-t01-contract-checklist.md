# LiteLLM 现行接口与验收合同（T01）

更新：2026-11-02。依据[已确认业务决定](litellm-integration-business-logic-review-20261028.md)。下列“目标”接口/字段用于后续实施，不表示服务已支持；旧端点及 DTO 仍按原版本解释。整理前合同、签名和实施记录见[历史快照](litellm-a04-t01-contract-checklist-history-20261030.md)。任务状态见[执行计划](litellm-a04-implementation-plan.md)。

## 1 公共边界

| 调用方 | 认证及权限 | 允许用途 |
| --- | --- | --- |
| 管理前端 | 正常 Web 会话；A04、预算写入、首期日志与导出为企业管理员 | 管理和受权查询，浏览器经既有 `/api` 代理，不接 Master Key |
| 获准部门管理员 | 既有 Web 只读方法/范围 | 预算/基础统计及第 4.9 节受权日志按对象和记录验权；不扩展其他 AI 管理及导出权限 |
| Main | 正常 Desktop 会话，受限改密会话不授模型资格 | 登录、会话 Key 交付、业务目录及本人执行；秘密不进 Renderer |
| Hook | 既有受认证网关服务通道 | 以实际认证 Key 的可信标识查账户/会话/归属；员工/Web Token 不可代替 |
| Java → LiteLLM | 私网受控服务身份 | 白名单管理/查询 API，不直读原生数据库 |

保留严格 JSON/未知字段校验、UUID 运行关联号、十进制字符串 ID/金额、UTC 时刻和业务错误信封。网络 I/O 不包在业务 PG 长事务中；提交易变状态时复核权限、归属或版本。错误只返回脱敏分类、失败检查点、必要关联号和可执行下一步，不回显秘密、敏感头或完整上游异常。

通用 `commandId/reason/expectedVersion` 仅继续用于确有业务并发/命令语义的操作，不能重新成为 S03 凭据保存预登记前置。未知结果查询不产生新推理/写入，HTTP 202 只表示受理。请求登记被取消后，不能把日志查询或恢复读取当作新发送许可。

## 2 Desktop 与 Hook 目标合同

现有 `/desktop/auth/login`、`/me`、改密及退出路径继续保留，详见[企业会话合同](../../management/enterprise-contract.md#desktop-会话后端绝对路径)。正常登录/改密后换发 NORMAL 会话，由 Java 立即建立并交付会话 Key；不用等待首次聊天。

以下命名和旧任务级 `LITELLM_NATIVE_V1` 凭据响应区分；不得原地把旧 DTO 的 binding/generation 改义。跨层变化只为必要会话关联和 Hook 查询，复用现有认证/交付/日志，不新增请求状态机。2026-10-31 已实现下表会话 Key 的 GET/POST、持久创建关联、加密原秘密重复交付、正常登录/改密响应扩展，以及 Main 私有接收/恢复。随后已接 Java 会话检查及新 Hook factory；推理运行时、助手和部署尚未协调切换，未通过新链验收，分别见[MIG-01](litellm-mig01-development-20261031.md)和[MIG-02](litellm-mig02-development-20261031.md)记录。

| 目标接口 | 输入与服务端事实 | 输出及错误 |
| --- | --- | --- |
| 正常登录响应扩展 | 原账号密码输入不变；Java 固定 employee/sessionRef 与会话 expiresAt，时长取服务端配置、默认 24 小时 | 原登录字段 + Main 私有 `modelCredential{contract:'LITELLM_SESSION_V1',state,expiresAt,reasonCode?,key?}`；其中 expiresAt 为原生 Key 实际期限，区别于登录会话期限；仅 READY 含本次受保护交付的 key，其他状态不得含 key；Main 消费秘密后只向 Renderer 返回脱敏状态 |
| `POST /desktop/ai/session-key:deliver`，目标 `LITELLM_SESSION_V1` | 当前正常 Desktop Token；无 userId、task、模型、自定时长或 expiresAt。作为登录立即交付的补偿/重试入口，服务端按原会话关联核对已有创建结果 | 复用上述 modelCredential DTO；READY 时受保护交付原 Key 及其原生实际 expiresAt；失败/未知返回实际状态；不以每次调用生成新 Key，不重新给予完整时长 |
| `GET /desktop/ai/session-key`，同目标版本 | 当前正常 Desktop Token | 仅状态、到期时刻和脱敏原因，不在只读响应重复交付 Key |
| `POST /enterprise/internal/ai/session-admission`，目标 `LITELLM_SESSION_ADMISSION_V1` | 受认证服务身份；实际原生认证 Key 的可信标识、requestId；Java 从自身关联读取用户/会话，不采信请求自报主体 | 仅同次账户/会话/归属检查结果；失败/不可用拒绝。无登记 id、nonce、Main 签名、task 计数或持久发送许可 |

已实现的 GET/POST 均要求唯一的 `X-Daswork-AI-Contract: LITELLM_SESSION_V1`，拒绝查询参数；POST 仅接收 JSON `{}`，正文最多 512 字节。响应沿用业务信封，data 为 `{contract,state,expiresAt,reasonCode?}`，仅 READY 的 POST 含本次私有交付的 `key`。当前状态为 READY/PENDING/UNAVAILABLE/EXPIRED；运行时未配置返回 UNAVAILABLE，不伪称模型已就绪。尚无创建关联时 POST 可首次创建；已有发送归属后，即便原 alias 暂查无结果也不能证明请求未在途，只保留 PENDING，不重发创建。副本丢失则 UNAVAILABLE，不用新 Key 掩盖交付失败。

登录成功和 Key 就绪分别表达：`READY`、明确失败、结果待核对不得混成“登录失败”或“模型已就绪”。创建/交付重试复用原会话的必要关联和既有受保护交付能力；不得只查询明文不可回读的原生凭据元数据就伪称已交付。未恢复交付时保留未就绪，不自动多发有效 Key。可变状态仍在交付提交处核对会话有效。

已实现的登录/改密交付发生在账户签发事务提交后，从刚签发的 Sa-Token 会话取得原来源，不使用登录请求缺失或改密请求残留的旧 Actor。模型运行时未配置、创建未知或交付暂不可用时保留账户登录成功。受限登录及 reset-login 不附模型凭据。Main 独立校验账户与模型凭据，秘密仅进入既有系统加密会话文件；Renderer 只得到可选 `modelCredential{state,expiresAt,reasonCode}`，不含合同、Key 或内部关联。现有账户 getState 刷新（含既有定时/焦点刷新）在 NORMAL 且未就绪时调用固定补偿 POST；READY 不重复领取，EXPIRED 不申请续期，补偿不能改变已知原生期限。Main 推理路径消费仍属于 MIG-03。

一个 employee/sessionRef 只使用一个会话 Key，多模型/多对话复用。会话与 Key 使用同一服务端配置时长，默认 86400 秒；Java 按签发时刻计算 session.expiresAt，原生 `/key/generate` 接收同一时长的 duration（默认 `24h`）并计算 Key.expiresAt。两者无需精确相等，不提交或补丁扩展绝对 expires。会话签发后固定其时长；配置变化不改既有期限，首次创建重试使用原会话时长，不能改用新配置。已创建 Key 的重试只查询/交付原结果，不再 generate 或 update duration；结果未知先查询，只有确认未创建且会话仍有效才可首次创建。无登录续期/Key 续期/自动周期轮换。

合同验收核对默认 24 小时、同一时长传递、原生实际期限回读及 Main 对两种 expiresAt 的区分；模拟两个到期先后均须拒绝相应请求。会话到期而原生 Key 尚未到期时，Hook 必须拒绝且零上游；Key 先到期则由原生认证拒绝。不能通过写 duration 对齐两个时间戳，也不把正常计时差异当成替换 Key 场景。

L07 本期原地更新该 Key，身份和秘密不变，Main/助手继续使用原 Key；上述交付接口不承担替换 Key 的交付。本期不增加替换通知、版本或交付合同。按 2026-10-31 指示，只有实际核实发现原地更新无法满足具体场景时，才停止相关开发并提交替换设计通知用户，待确认后再调整接口及实施；不能仅因临时失败进入替换流程。

2026-11-01 已确认的调岗合同：普通编辑及导入调岗、组织路径或模型授权变化不递增 `auth_version`，原登录 Token/会话及 Key 保持，不重签、不续期；数据/组织版本继续更新并触发现有 D01/会话 Key 同步服务。原生 `/key/update` 更新 Team/完整 Tags/模型限制并省略 duration，随后读回核对全部相关有效会话 Key。若需清理旧 Team 成员，必须先确认相关 Key 已迁出或完成安全清理；失败/未知/部分成功不得调用会删除该用户旧 Team Key 的 `/team/member_delete`。不增加客户端替换通知或新的交付字段。

管理接口区分业务期望与原生实际生效，未完成不返回为已生效。同步失败报错、管理员核对重试，超时先查回、部分成功只补剩余项，不强退或删除原 Key；零授权成功同步后登录保持，由 LiteLLM 拒绝模型请求。退出、禁用、重置等既有安全失效及认证版本检查继续保留，原生撤销失败由必要清理重试处理。原生写入 ACK 与实际权限/预算效果分别验收，详见[业务审查第 5.8 节](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)。

Hook 不能在此 API 增加模型授权/零授权检查；D01 在变更时同步，LiteLLM 校验模型权限、预算和限流。请求通过检查只描述当时事实，不保证后续会话不会失效，不是可复用许可。服务间认证及本机助手认证继续保留；不声称验证官方客户端或 OS 进程。

已实现的 Hook POST 仅接 JSON `{contract:'LITELLM_SESSION_ADMISSION_V1',presentedKeyFingerprint,requestId}`，拒绝查询、重复/多余字段及超过 2048 字节的正文；受信服务身份只能来自独立物理 mTLS connector。指纹必须为实际原生认证 Key 的 SHA-256，requestId 由网关生成。成功业务信封的 data 为 `{contract,requestId,checkedAt}`，不含登记、签名、任务计数或发送许可。每次上游尝试重新查询，不缓存成功回执；失败终止同次 HTTP 请求。Java 复用 V050 关联、Sa-Token 与当前 PG 账户/撤销状态，不重复做模型权限判断；外部读取后重核可变状态，不新增请求持久化。

### 2.1 当前员工模型目录与 Main 选择（2026-11-01 开发接线）

`GET /desktop/ai/models` 仍只接受当前正常 Desktop Token，不接查询参数、主体或模型过滤输入；响应升级为 `schemaVersion:2`。顶层仍为 `enterpriseId/policyEpoch/catalogVersion/organizationVersion/defaultModelId/models/reasonCodes/observedAt/runtimeQualified:false`。每个模型返回 `{id,alias,displayName,revision,configurationCommandId,route,capabilityDigest,capabilities}`，不再要求或返回 `priceRevision`。仅返回已确认保存且通过当前资格、启用及 D01 的当前绑定；只有旧价格绑定的历史模型不进入新目录，增加 `NATIVE_CURRENT_CONFIGURATION_REQUIRED` 原因码。未取得当前 D01 或资格来源已变化时返回 409 `NATIVE_PERMISSION_SOURCE_UNAVAILABLE`，查询不重新计算或发布权限。

登录 Key 规划复用同一份 D01 当前 USER scope 的确切 routes，不再通过旧价格 DTO 重建路由。目录 V2 的能力摘要绑定当前保存命令和路由；Main 私有新选择为 `{schemaVersion:2,modelId,revision,configurationCommandId,route,policyEpoch,catalogVersion,capabilityDigest}`。Renderer 继续只消费既有模型显示列表和业务 ID。新启动在现有副作用边界复核当前选择，并将服务端确切 route 交给 Codex app-server；配置、能力或权限变化使旧选择失效，不自动选默认模型。没有逐请求 Java 登记、签名或新发送许可。

新目录严格拒绝 V1/混合字段，需协调发布 Main 和 Java，不隐式回退旧价格合同。已有 V1/V2 本地历史记录仍按原选择格式读取、查询和停止，不改写价格身份；新会话工作拒绝以旧格式新发。旧内部执行合同只保留原消费者及存量处理，完整旧入口退出属于 MIG-11。开发及本机实证范围见[员工目录记录](litellm-mig07-desktop-catalog-development-20261101.md)，尚未完成实际 Java/LiteLLM/Renderer 同次整链及正式验收。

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
| 现有预算主体/调额入口 | 主体业务 ID、LIMIT 非负金额或允许的 REMOVE；既有命令及版本 | LIMIT 0 → 原生 0；REMOVE → null；企业不支持 REMOVE。只改额度、不改周期/spend；原写入成功回执已确认、发送结束且回读匹配后完成，缓存未知不持续占用；未知写入仍核对不重发，详见下述调额目标合同及预算设计 |

供应商秘密只在本次请求内传递，不写日志/outbox。结果待确认不等于未发送；对象存在/掩码可见不足以证明本次 Key 已保存。原生保存已确认后业务关联提交失败，保留实际原生事实并核对关联，不能自动重放秘密写入。

### 2026-11-01 调额完成与缓存边界

复用现有预算预览、调额、控制读取及原操作/动作接口，不新增缓存确认端点、状态表或后台任务。保留业务主体权限、命令去重、当前版本及同主体并发写入保护，原生 I/O 在 PG 事务外。原受理回执保持原含义，不因后来完成改写原回执；终态通过既有原操作查询取得。

当原意图写入成功回执已确认、原发送结束、当前原生主体/额度及 Budget/周期等保持约束回读匹配时，复用既有操作 `state=SUCCEEDED`，结束调额占用，允许带当前版本的新明确命令；`cacheState=UNKNOWN` 本身不得产生 `RECOVERY_REQUIRED` 或 `BUDGET_OPERATION_IN_PROGRESS`。仅为兼容保留的缓存字段如实为未知，不伪造采用回执，不新增完成字段或声称全部实例已生效。

Java 的受理响应只表示已接受本次命令；LiteLLM 写入成功响应也仍须配合读回核对，均不能单独触发页面成功提示。原操作达到上述终态后才提示“额度已更新”。不增加固定缓存等待时间或“缓存生效中”业务状态，各请求仍由 LiteLLM 按其实际采用的预算状态执行。

写入超时、回执缺失、回读不可达/不匹配或原发送未结束时，继续原编号查询/核对及必要占用，不重发原写入；仅匹配到额度不证明原发送已结束。旧操作查询/核对不能更新后来明确调额的额度、当前操作指针或终态。此前仅因缓存未知而待恢复的已确认写入复用同一核对流程收口，不能通过批量删状态或清空历史绕过保护。

页面成功只提示“额度已更新”。本期不做缓存弹窗、页面帮助、详情或缓存同步状态展示，不显示“缓存更改生效中”；统计缓存 token 等其他功能不受影响。完整操作及界面要求分别见[预算设计](litellm-enterprise-budget-design.md#31-调额操作完成)和[前端预算合同](litellm-management-frontend-design.md#4-预算字段)。本轮已接线，并分别通过 PG＋原生 API 夹具的连续调额/未知不重发/旧核对保护、页面响应夹具和选定实际下调拒绝/上调恢复，见[三阶段记录](litellm-mig09-budget-completion-development-20261101.md)；最新[预算恢复联验](litellm-mig09-budget-recovery-development-20261102.md)第三轮修复回执对象绑定后，分别通过页面夹具及实际原生回读/ACK 故障、Java 重建、页面核对、连续调额和同版本并发；丢 ACK 保持 UNKNOWN，原 ACK 缺失的完成、跨月、原生崩溃/在途租约、多实例及正式验收继续开放。

2026-11-02 对象投影修复：Accepted/OperationView 的 `targetId` 保持纯业务十进制 ID，新增 `targetType` 来自原操作不可变类型；预算同时校验两者，不能只核对同数值 ID。预览的复合目标格式独立保留。旧纯 ID 回执缺类型时，经原操作 GET 只读核对后在内存中补齐；不改历史、不重新提交，核对不可用保持待查。该兼容仅适用于字段上线前存量，在确认不再需要查询此类回执后可移除；新完整类型回执不增加查询。

### 2026-11-01 模型手动删除后端（MIG-08）

新增 `DELETE /enterprise/ai/models/{id}/configuration/deletion`，显式 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`。严格 JSON 为 `contractVersion/executionBackend/commandId/reason/expectedVersion/confirmed`；必须明确确认且提交处仍停用，服务端选择确切原生身份。当前未决配置写入先查询原结果，不以任务、Key、费用或诊断历史排空作为前置。

同路径 GET 只接受可选原 `commandId`；不新建命令或重发 DELETE。状态为 `NOT_REQUESTED/SENDING/UNKNOWN/FAILED/DELETED`；`SENDING` 只是受理待核对，不保证原进程仍运行。公开结果含业务模型及版本、原命令、原确认时间、观察时间/可见性、脱敏检查点和 `PROCESS_LOCAL` 范围，不包含原生目标 ID、route、端点或秘密。原命令受理结果不改写。

删除受理/未知期间阻止配置写入及重新启用，已删除对象及历史只读保留。原生发送确认与其后的本机不可见共同成立才同步删除状态；无确认的查无对象仍待核对。确定未发送的失败只允许管理员新命令明确提交，发送后包括 4xx 在内的异常不授权自动重试。共享凭据保留。凭据删除后端及管理页面现已接通，本机页面闭环见[最新记录](litellm-mig08-deletion-ui-development-20261101.md)，正式验收未完成；前批后端分层证据见[模型删除记录](litellm-mig08-model-delete-development-20261101.md)及[凭据删除记录](litellm-mig08-credential-delete-development-20261101.md)。

### 2026-11-01 凭据手动删除后端（MIG-08）

新增正常 Web 企业管理员的 `DELETE /enterprise/ai/providers/{id}/credentials/deletion`，显式 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`。严格 JSON 为 `contractVersion/executionBackend/commandId/reason/expectedVersion/expectedCredentialGeneration/confirmed`；版本及凭据修改代次必须与当前值相同，必须明确确认。服务端从 Provider 关联选择确切原生名称，不接受调用方指定原生目标或秘密。同路径 GET 只接受可选原 `commandId`。

当前绑定由现有记录推导：当前映射（含停用模型）、最近确认保存及其后未决写入、尚未被确认保存取代的旧活动部署。仅改草稿映射不解除实际部署的旧绑定；后续保存确认成功或模型已确认删除后，旧记录只作历史，不要求任务、Key、费用或诊断引用排空。删除受理/未知期间持久阻止新增绑定和凭据覆盖，发送 I/O 不占用业务事务。

返回 `NOT_REQUESTED/SENDING/UNKNOWN/FAILED/DELETED`，包含当前 Provider 版本/凭据代次、原命令、非秘密凭据名称、原确认/观察时间、可见性、脱敏错误、`WORKER_LOCAL` 范围及 `currentTarget`。原发送确认及其后本机查无对象共同成立才清除当前关联；查无对象本身不算成功。同号只查原结果，确定未发送失败需新命令明确提交，未知不重发。后续明确保存不改写原删除终态，`currentTarget` 区分后来保存的凭据，旧命令不能删除新值。管理页面及公共 HTTP/浏览器/固定镜像原生同次删除闭环现已通过，见[最新记录](litellm-mig08-deletion-ui-development-20261101.md)；正式许可、多实例传播及完整新链仍未验。

### 2026-11-01 手动删除页面（MIG-08）

模型详情及凭据页复用上述专用 DELETE/GET 和现有管理员命令恢复，不增加业务规则、持久状态或后台任务。勾选确认绑定当前对象版本、凭据代次及删除状态；变化后旧确认失效，409 必须重新核对和确认。发送丢响应后保留原编号，只提供原结果 GET，404 或错命令不能触发重发；刷新页面后可手工输入原编号查回。历史删除结果不决定当前凭据能否删除，后续保存须新代次、新确认、新命令。查询失败隐藏旧回执，撤权清除管理员内容。

模型删除后配置/映射标记为历史，只读查询保留，编辑、检查和启用入口关闭。`nativeCredentials.deleteReady` 仅表示本机配置了原生管理适配，可接受删除输入；不证明原生在线、许可、全部服务采用或删除成功。成功仍取自上述原确认与后续观察。分层验收及未验证项见[本批记录](litellm-mig08-deletion-ui-development-20261101.md)。

### 2026-10-31 当前模型配置与价格接线（MIG-06）

本节保留 2026-10-31 接线记录。日期能力的现行实现见[Runtime 裁剪方案](../adr/2026-11-08-litellm-runtime-simplification-proposal.md#2026-11-11-日期探测裁剪)。

已实现的当前配置使用显式 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`；上表 V2 为目标命名，不会改写既有 V1 回执。以下为新增路径，不复用旧价格登记 DTO；不能据此认定启用、费用或正式验收已完成。

- `PUT /enterprise/ai/models/{id}/configuration`：严格 JSON 接收 `contractVersion/executionBackend/commandId/reason/expectedVersion/priceSource/pricing`，并且只选 `mappingRevision` 或 `mapping{providerId,providerConfigVersion,upstreamModel,upstreamVersionOrAlias,inputTypes,contextTokens,maxOutputTokens,requiredCapabilities}` 之一。Java 解析当前 Provider 原生凭据名称及端点，不接调用方提交的 native ID、API Key、任意运行参数或 headers。
- `pricing={currency:'CNY',changes:{原生费项名:{action,unit?,amount?,value?}}}`。`KEEP` 或省略字段保留覆盖，首次保存不设置；`SET` 的四项普通 token 价以 `CNY_PER_MILLION_TOKENS` 和十进制字符串 `amount` 传入，Java 只转换一次；按秒两项使用 `CNY_PER_SECOND`，高级字段使用 `NATIVE/value`。零必须明确 `SET/amount:'0'`。同字段不重复提交。
- `CLEAR` 只开放固定源码实际移除 null 的七项：输入/输出 token、输入/输出字符、缓存读/写和 tiered_pricing；其他费项返回 `NATIVE_PRICE_CLEAR_UNSUPPORTED` 422，不能以零冒充清空。`INHERIT_INPUT` 只用于缓存读取，解析明确的新输入价或已读回的输入覆盖；没有明确来源返回 409，不采用未知缺省价。固定阶梯价格要求有限且递增的两个边界；null 无界范围返回 `NATIVE_PRICE_STRUCTURE_UNSUPPORTED` 422。
- `GET /enterprise/ai/models/{id}/configuration/pricing-schema` 返回固定成本目录身份、字段清单和可清空项，以及 `offPeakDatesSupported/offPeakDatesState`（SUPPORTED/NOT_PRESENT/UNAVAILABLE）。日期能力复用私有 `native-process:observe` 的新鲜请求号和已导入计价文件摘要，只描述所达进程，不能推定多副本整体采用。未确认支持时禁用日期输入，普通时窗不受影响。分时价保留原生 `model_info.off_peak_pricing` 位置，受控时窗表单按 UTC 小时和声明时区的星期；高级金额使用原生单位，服务端不做币种转换。
- `GET /enterprise/ai/models/{id}/configuration?commandId=原命令号` 只观察原对象。缺省查询当前保存。返回 `modelId/modelVersion/commandId/mappingRevision/state/current/readState/observedAt/overrides/priceSource/errorCode` 和合同字段；不返回原生 ID、端点、完整 specification 或秘密。`overrides` 仅含明确覆盖，十进制值以字符串投影，不把内置回退标成已核验人民币。
- `GET /enterprise/ai/models/{id}/configuration/effective-cost` 为独立只读费用采样，不接查询参数、原生 ID 或命令号。Java 从当前业务关联定位已确认保存，复用原成本适配器；原生 I/O 不持有业务锁，输出前重核管理员资格和当前配置/供应商关联。返回合同字段及 `modelId/commandId/mappingRevision/state/observedAt/currencyEvidence/scope/pricing/sources/errorCode`；不返回端点、原生 ID、目录摘要、凭据或 specification。`pricing` 为固定白名单字段，所有数值（包括嵌套高级块）以原生单位的十进制字符串显示，来源逐顶层字段区分 `EXPLICIT_OVERRIDE/NATIVE_FALLBACK`；缺失不补零。状态为 `NOT_SAVED/CONFIGURATION_UNCONFIRMED/AVAILABLE/UNAVAILABLE/SUPERSEDED`，只有 AVAILABLE 携带当前采样值。币种固定 `UNVERIFIED`，范围为 `MANAGEMENT_CHANNEL_SAMPLE`；采样不写配置回执、审计命令或费用资格，不放行基础检查/启用。配置未确认时不查费用，配置或绑定变化时丢弃旧值；读取失败不沿用旧采样，管理员撤权仍按原认证错误拒绝。

原业务命令记录只允许一个发送者，原生 HTTP 不在 PG 事务内。首次创建原生模型后保留同一 ID/route，后续价格编辑调用原生 PATCH，不创建旧 priceRevision、注册 operation 或新 deployment。`SAVED` 需要原写回执和当前配置匹配的进程局部回读；`UNKNOWN/SENDING` 不自动重放创建或更新。GET 匹配但原写回执丢失仍为 UNKNOWN；允许管理员核对后以新命令修改已明确观察到的同一对象。查询不可达不改写历史 SAVED 为当前健康，配置已变化也不提升旧结果为当前成功。旧公开 `POST /models/{id}/prices` 返回 410，历史读取保留。

日期写入前由 Java 核对扩展，不能确认或未安装时分别记 `BEFORE_NATIVE_WRITE:NATIVE_PRICE_RUNTIME_UNVERIFIED/UNSUPPORTED`、REJECTED，尚未发送模型配置；这类确定未发送不进入未知创建阻塞。实际接收 `/model/new` 或严格 UUID PATCH 的自有进程再次检查自身已安装实现，不接受只回显日期字段的运行时。模型写入口要求管理认证，之后仍执行原生认证和授权；没有修改原生计价或企业许可。普通价格不依赖可选的扩展查询。

当前费用采样复用原成本适配器：以服务端模型身份及本次配置命令核对实际 `/utils/model_info`，前后核对固定本地目录。已通过上述独立只读入口接入模型详情，页面分别展示覆盖、回退、未提供、零价、失效及读取失败状态；原生回退不直接标人民币。金额未做汇率转换；这不是费用资格，也不增加价格账本或代替独立日志查询。

配置保存批次见[MIG-06 配置记录](litellm-mig06-development-20261031.md)，后续费用与日期限制见[MIG-06 原生费用记录](litellm-mig06-native-cost-development-20261031.md)，当前查询及页面见[MIG-06 有效费用展示](litellm-mig06-effective-cost-development-20261031.md)。已补固定原生 token、纯按秒、128k 严格阈值及多模态费用计算/日志、同模型更新后连续执行的单进程合成联验，见[费项补验](litellm-mig06-fee-branches-development-20261031.md)；内置工具等其余适用费项、全部执行缓存、多副本、基础检查/启用及真实人民币费用仍独立验收。

MIG-07 已交付内部 `NativeModelHealthApiAdapter`，要求当前配置前后相符、目标部署唯一及受控实时分支标记；原生不健康与无法确认分别处理。私有原生 `/health` 仅接受管理认证和唯一部署 ID，背景缓存模式拒绝。已通过实际固定原生、本机 HTTPS 合成上游的同部署更新/恢复及缓存拒绝检查，见[基础记录](litellm-mig07-health-foundation-development-20261031.md)。公开动作及页面随后已接；当前配置资格查询另见下述合同，启用后端及本地资格生产端随后已接，详见后述增量；员工 Desktop 目录/选择/启动合同现已接线（本批范围见后述），其余管理整合及实际新链仍待验，不能仅凭检查授予使用权限。

`POST /enterprise/ai/models/{id}/configuration/health` 要求当前正常 Web 企业管理员、唯一合同头和 `{contractVersion,executionBackend,commandId,reason,expectedVersion,configurationCommandId}`，不接查询参数。服务端定位已确认的当前原生配置；首次提交持久化原命令后最多发送一次定向检查，同命令重放不补发。`GET` 同一路径只接可选 `commandId`，仅查本地原结果，不查询原生或供应商。公开 DTO 为合同字段及 `modelId/commandId/configurationCommandId/state/current/observedAt/errorCode/scope`，不返回秘密、原生 ID 或上游原文。状态为 `NOT_CHECKED/SENDING/PASSED/FAILED/UNVERIFIED/REJECTED/SUPERSEDED`；进程中断后仍为未确认，不自动恢复发送。管理员明确以新命令提交属于新的可能收费检查。

配置或凭据变化后旧结果为 SUPERSEDED，历史原观测不改写。凭据覆盖发送前递增非秘密失效代次，丢响应也使旧检查失效；同 Provider 检查与覆盖通过 PostgreSQL 会话 advisory lock 互斥，覆盖之间仍可并发，不冻结编辑版本。原生 I/O 不持有业务事务锁；输出前重核当前管理员及来源。新增 V058 仅保存原检查回执及失效代次，复用已有命令、审计和查询，不增加诊断 Key、套件、费用账本或后台任务。页面读取失败隐藏旧通过，查询和未知结果处理不自动 POST。实现与本机证据见[检查命令记录](litellm-mig07-check-command-development-20261031.md)。

### 当前配置资格查询增量（2026-10-31）

`GET /enterprise/ai/models/{id}/configuration/qualification` 使用正常 Web 企业管理员和 V1 合同头，不接查询参数、原生 ID 或调用方资格声明。Java 复用当前配置及最新匹配检查，锁外读取原生配置与实际费率，返回前复核当前管理员和易变来源。无模型调用、无新的基础检查或写入。状态为 `CONFIGURATION_READY/BLOCKED/SUPERSEDED`，DTO 为合同字段及 `modelId/modelVersion/configurationCommandId/mappingRevision/healthCommandId/healthState/healthObservedAt/state/blockedReasons/priceEvidence/observedAt/scope`；`priceEvidence` 为 `REVIEWED_CNY/UNVERIFIED`，范围固定 `MANAGEMENT_CHANNEL_CONFIGURATION`。原生身份、端点、秘密、审核摘要不返回页面。

本查询只判断当前配置条件，不修改启用/default 或员工资格。独立 CNY 审核扩展支持无旧价格版本的当前原生完整费率；费用晚到/缺失、历史专用报告及冻结证明均不是前置。来源变化丢弃旧价格资格，查询失败页面隐藏旧通过。授权、预算和最终启用提交独立负责。输入格式、必要增量及阶段证据见[开发记录](litellm-mig07-current-qualification-development-20261031.md)；当前启用及本地资格增量见后述合同。

### 当前配置权限路由增量（2026-11-01）

D01 内部路由新增 `modelId/modelRevision/configurationCommandId/route`，绑定当前映射、已确认保存命令及原生稳定身份；历史 `modelId/modelRevision/priceRevision` 保持原解释。两种格式不能混合，当前格式不伪造价格版本，同路由配置命令变化也要重新计算权限。V059 发布时复核当前启用/映射/保存命令及原生身份；计算复用同次资格目录，Team 和会话同步使用其确切路由。会话 `/key/update` 保持原 Key 和有效期，默认 24 小时时长不变。

该权限路由批次只接通内部合同及消费端；随后当前资格生产端和启用后端已按下述增量接通。定向 PG 与策略夹具不代表实际原生缓存、多 worker 或正常调用权限已通过，原批次边界见[开发记录](litellm-mig07-current-routes-development-20261101.md)。


### 当前配置启用与本地资格增量（2026-11-01）

`POST /enterprise/ai/models/{id}/configuration/enable` 要求正常 Web 企业管理员、V1 合同头及 `{contractVersion,executionBackend,commandId,reason,expectedVersion,configurationCommandId}`，不接查询参数、原生 ID、秘密、调用方审核证明、检查选择或旧价格版本。先核验原命令重放，再复用当前配置、最新匹配基础检查及原生实际费率的独立 CNY 审核。原生读取不占用业务事务。锁内复核当前管理员/来源和 CAS，保存启用依据后再核对当前原生配置；仅 `CONFIRMED` 且来源仍当前可进入本地资格目录。

`GET` 同一路径只接必填 `commandId`，读取原回执，无原生 I/O；同命令重放只查原结果。DTO 为合同字段及 `modelId/commandId/configurationCommandId/modelVersion/state/errorCode/current`，状态 `VERIFYING/CONFIRMED/UNVERIFIED`。`current` 表示仍选中的同源启用绑定，不代替授权、预算或实时原生状态。核对失败、提交后来源变化或进程中断保持未确认，不自动补发；管理员可以用当前版本和新命令明确重核同一配置。命令公共结果保留原受理回执，终态由本 GET 查询；错误只返回分类。

V060 仅增加私有当前启用回执及模型指针，保存配置/检查、凭据失效代次、停用代次、独立 CNY 依据与采样时间；旧激活回执强制关联诊断和旧价格版本，不能直接复用。复用现有业务命令、CAS、审计、控制 outbox、D01 及权限同步，不新增后台任务、价格版本、账本或推理授权层。历史回执和 V001–V059 字节保留。

当前配置进入 `ModelGrantPolicy` 后不回退历史诊断资格。最新检查失败/未确认、配置或凭据变化、停用代次变化、CNY 依据失效和未决模型修改都阻断资格；重新检查通过可复用仍当前的启用依据。现有授权/default/停用和明确恢复后端已做定向 PG 验证，详见[后端记录](litellm-mig07-current-enable-development-20261101.md)。当前启用页面及专用原编号查询已交付，所选浏览器响应夹具回归通过；员工 Desktop 目录/选择/启动合同已按下述 V2 接线；实际原生、完整桌面及正式许可/CNY 闭环仍待验，详见[页面记录](litellm-mig07-current-enable-ui-development-20261101.md)。

页面只用本启用 GET 查回原命令终态，404、错误身份回执或读取失败不提供重发；`VERIFYING` 保持待核对，`current=false` 仅展示历史确认。版本冲突须重新读取当前资格与模型，再明确以新编号提交。读取中及失败隐藏旧回执，撤权或会话代次变化清除表单并拒绝迟到响应；这些页面检查不代替服务端最终资格和 CAS。

## 4 查询与原生导出合同

保留现有 `/enterprise/ai/overview`、`/usage/summary` 等业务路径与可信 Organization 映射；新增基础字段/图表和日志适配时复用现有查询服务。前端字段和权限以[前端合同](litellm-management-frontend-design.md)为准。

| 查询 | 输入 | 输出边界 |
| --- | --- | --- |
| 当前预算 | 受权业务主体；拒绝历史月份/startDate/endDate | 当前额度、周期、可靠 spend、字段缺失/无权及核对时间；Tag 日统计不充当预算计数 |
| 基础统计/趋势 | 合法日期及开放业务维度 | 原生请求/结果/token/缓存/费用/有效耗时、常用图表及分组；原生成功不等于业务完成 |
| 原生日志独立入口 `GET /enterprise/ai/native-logs` + `LITELLM_NATIVE_LOGS_V1`，已接 §4.4 | 受权员工/部门/模型/日期/状态/请求号和分页；禁止自由 Key/native ID | 白名单 ID、模型、状态、脱敏错误、时间、可得耗时/token/费用；不依赖 A09 原登记 id，不返回正文/Key/hash |
| 即时 CSV，目标 `POST /enterprise/ai/usage/exports` + `LITELLM_NATIVE_USAGE_V2` | 当前日期及已开放分组；不接受旧 snapshot/HMAC、Key 或任意原生参数 | 原生 CSV 文件；Java 输出前复核权限，最多 10000 数据行/4 MiB，安全文件名、no-store/nosniff，无额外列或改值 |
| 旧 V1 export `GET /{id}`、`/{id}/download` | 原文件 ID + 原会话/权限/范围 | 仅原有效期内只读，不能延寿、提前删或当 V2 新文件创建；存量清空后退出 |

原生导出使用适用版本 `/{organization,team,tag,user}/daily/activity/export` 的已开放权限范围，首期先企业 Organization；不开放 daily_with_keys。日期/分页/容量/CSV 安全由固定接口验证；不安全或超限拒绝，不截断或自定义重渲染。失败可重新受权只读导出，不恢复管理操作、不触发模型调用。

历史归属无法证明时不开放查询；字段来源缺失返回 UNKNOWN/UNSUPPORTED 等原有语义，原生金额币种未核验不贴 CNY。CSV 沿用原生字段和值，不补币种/asOf/来源/耗时或自有 UNKNOWN；页面继续说明其限制。同范围适用字段比较，不强制文件和先前页面同一快照。

### 4.1 企业原生指标及趋势页面增量（2026-11-01）

页面复用 `LITELLM_NATIVE_V1` 企业概览同次查询的 `nativeReference.totals/days/timing`，未新增接口或改写旧导出签名字段。成功率使用同范围成功次数/原生次数，成功＋失败不能与原生次数对齐时仅该指标未知；平均原始金额使用同范围原始金额/原生次数。十进制运算保留大数精度；成功率仍按两位百分数 HALF_UP。2026-11-02 已确认的金额展示目标统一见[金额只读兼容合同](#native-statistics-amount)，替代本批原六位金额展示规则，选定本机结果见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)，正式未验；微小正值不显示成零，零分母为不适用，不转成零或业务完成率。

请求、上报 token、原始金额和有效成功样本平均耗时趋势复用已有 ECharts，每次仅切换本地视图。每日数据与表格同源，不重分桶、不增加查询；缺失日期与无计时样本留空，有效零毫秒样本保留。图形刻度允许近似；金额提示和表格按[统一展示合同](litellm-management-frontend-design.md#native-statistics-amount-display)显示舍入值并保留查看完整返回值的入口，其他指标沿用既有精度。币种、token 上报完整性及上海日界沿原字段保持未核验，不能用图表推断余额、完整性或真实零使用。

当批交付与分轮检查见[开发记录](litellm-mig09-basic-trends-development-20261101.md)。该批不含部门 Tag/缓存增量，后续见 §4.2；企业缓存 token 和三种原生分组的后续增量见 §4.5，可靠历史范围仍待接线，V2 原生导出仍属 MIG-10；不修改 V1 CSV 字段或存量责任。

### 4.2 部门单 Tag 日期查询（2026-11-01 增量）

`GET /enterprise/ai/usage/departments/{departmentId}` 接收 `startDate/endDate`，必须提交 `X-Daswork-AI-Contract: LITELLM_NATIVE_DEPARTMENT_USAGE_V1`。仅该精确 GET 路由允许正常 Web 企业/部门管理员；其余 AI 管理权限不扩展。日期沿用最多 31 天合同，重复或多余参数拒绝，不开放客户端 Tag、Key、Organization 或分页标识。此接口独立于当前预算、企业 V1 签名快照及旧导出。

服务端按当前权限解析可信单部门 Tag；查询前后核对组织/部门版本、稳定映射、当前账号及实际 Web 会话，原生 I/O 不持有 PG 事务。固定原生接口分页的是原始记录，各页总计与同日片段均须完整合并，整数列逐项核对；不得相加父子/祖先 Tag。响应仅含 `scope/range/state/nativeReference` 等脱敏来源信息及缺失原因，次数、token、缓存读/创建输入 token、原始金额为十进制字符串，不透传原生明细。

`OBSERVED` 只说明拿到全部所需分页的原生参考，仍保持 `dayBoundary/currencyEvidence/usagePresence=UNVERIFIED` 与 `completeness/paginationConsistency=UNCONFIRMED`。无原子游标、稳定页数不能保证迟到数据完整。实现每页 50 条、最多 100 页、总查询 10 秒，沿用 256 KiB 管理响应上限；容量、时限或分页变化丢弃整份观察，返回 `UNKNOWN + null`，不截断成成功结果；无可靠历史权限来源时部门管理员为 `UNSUPPORTED + null`，不得借员工全局消费补齐。诊断组织映射缺失或冲突也保持未知。页面故障、失权及范围错绑隐藏旧结果；统计日期不改变当前预算周期，日金额不填入预算消费/余额或人民币字段。

实现、分轮失败修正和三阶段边界见[本批记录](litellm-mig09-department-usage-development-20261101.md)。实际推理 writer、完整受权历史、上海日界、CNY 及正式企业能力仍独立验收。

### 4.3 企业原生 CSV V2（2026-11-01 增量）

已接 `POST /enterprise/ai/usage/exports`，Header 和 JSON `contractVersion` 都固定为 `LITELLM_NATIVE_USAGE_V2`。JSON 仅含 `contractVersion/startDate/endDate/grouping`；日期最多 31 天，分组仅 `daily`、`daily_with_models`。必须为正常 Web 企业管理员，Java 将业务企业映射为可信 Organization；不开放客户端原生主体/Key、用户分组、任意原生参数或旧 snapshot/HMAC。原生来源为固定版 `GET /organization/daily/activity/export`。

返回 `text/csv;charset=UTF-8`、安全的 `organization-usage-{startDate}-{endDate}-{grouping}.csv`、`no-store/nosniff`。复用固定 TLS 管理通道，JSON 响应仍限 256 KiB；CSV 单次 10 秒、最多 10000 数据行及 4 MiB，流式响应在有界内存中完整核验后交付。前后核对当前账号、实际 Web 会话/来源、组织版本与映射，原生 I/O 不持有 PG 事务。原生固定 17 列原文保留，包括原生本就为空的 `api_key/key_alias/user_id/user_email` 列；这些列非空、跨企业/日期、字段变形、无效 UTF-8、危险公式或疑似秘密文本均整份拒绝，不改列、改值或重渲染。原生已加单引号的安全公式文本保持原样。原始金额、日界、完整性仍未核验。

公共错误为 `NATIVE_ORGANIZATION_UNVERIFIED` 409、`USAGE_SCOPE_CHANGED` 409、原生来源不可用 503、CSV 安全失败 502、行数/字节超限 413；认证/授权沿用 401/403。失败允许再次明确发起只读导出，不走管理写入恢复或自动补发。前端直接下载 Blob，切换日期/会话或离开页面丢弃迟到文件，使用后释放 URL；统计概览来源未知也不依赖旧签名来开放导出。

V1 POST 返回 `USAGE_EXPORT_V1_RETIRED` 410；概览兼容字段 `exportSnapshot` 固定 `UNAVAILABLE + NATIVE_EXPORT_V2_REQUIRED`，不再生成 HMAC。原 V1 文件 GET、原会话/权限/范围/有效期和 SHA 验证及到期清理继续保留，存量未证明清空前不删除这些责任。本批实际证据与三阶段结论见[开发记录](litellm-mig10-native-csv-development-20261101.md)，合成日记录不充当 writer、CNY 或正式许可验收；后续独立日志见 §4.4。

### 4.4 独立原生日志（2026-11-01 增量）

已接 `GET /enterprise/ai/native-logs`，必须提交 `X-Daswork-AI-Contract: LITELLM_NATIVE_LOGS_V1`。正常 Web 企业管理员及具有可靠部门映射和当前管理授权的部门管理员可用；仅开放此精确版本 GET，不扩展其他 AI 管理权限。参数封闭为 `startDate/endDate/employeeId/departmentId/modelId/status/requestId/page/pageSize`。日期最多 31 天，业务编号为十进制字符串，状态仅 `success/failure`，公开请求/调用号仅安全字符、最多 256 字符且拒绝 Key/hash；页码 1–10000、每页 1–50。未知、重复或任意原生参数拒绝，不要求任务、原登记或会话 Key。

Java 将业务范围解析为已核验 Organization、可选 User、稳定部门 Tag 及模型当前/历史路由；原生 I/O 前后核对实际 Web 会话、当前账号、组织版本和映射/路由，外部 I/O 不持有 PG 事务。固定版 `/spend/logs/v2` 没有 Organization 筛选，复用固定 TLS 通道在候选最多 10000 条、每页 20 条、整体 10 秒、每响应 256 KiB 内完整读取，再按记录本身的 Organization 和历史部门及祖先 Tags 过滤，最后业务分页；可用原生精确筛选减少员工、单路由模型、状态和请求/调用号候选。超限、超时、重复、缺页、计数变化整次失败，不暴露全局计数、返回部分结果或引入持久采集/缓存。

上海日期转换为 UTC 范围；下一日午夜再次按半开区间排除。响应仅包含公开 ID、模型路由、原生状态、脱敏错误分类、时间及可得耗时/token/原始金额；数值为十进制字符串，缺失/非法为 null，不填零。未知原生状态为 `UNRECOGNIZED`，显式成功筛选不把缺失状态推断为成功。金额币种、完整性、流式 TTFT 来源仍未核验；空结果不能证明未执行或零费用，原生成功不等于业务完成。Key/hash、owner、metadata、URL、敏感头及正文不回传。

V1 日志响应增加可空 `organizationDays`。企业管理员仅按日期查询时，按记录的原 Organization 过滤，以请求开始时刻的上海日期升序汇总全部已匹配日志，包含其他分页与无部署编号记录。日期元素复用 `shanghaiDate/metrics`。范围异常、读取失败和数据容量仍沿用原日志保护，迟到记录在明确重查后归入原开始日。受限部门管理员或包含员工、部门、模型、状态、请求号的查询无此字段值。完整性继续为 `UNCONFIRMED`，币种继续为 `UNVERIFIED`。

公共失败沿 401/403；映射未核验和范围变化为 409，模型不存在为 404，原生不可用/容量/时限/分页变化为 503。页面独立查询和分页，失败隐藏旧值；编辑筛选、日期/会话变化及离开页面丢弃迟到结果，允许明确手动重查。前端复核同查询响应，只保留白名单字段。实现、分轮结果及三阶段结论见[开发记录](litellm-mig10-native-logs-development-20261101.md)；合成日志不作为实际 writer、完整性、CNY、多实例或正式许可验收。

### 4.5 企业缓存 token 与原生分组（2026-11-01 增量）

复用 `GET /enterprise/ai/overview` 和 `LITELLM_NATIVE_V1`，输入仍仅日期，正常 Web 企业管理员权限及可信 Organization/诊断排除不变。一次原生 `/organization/daily/activity/aggregated` 同时提供总计、每日记录、缓存 token 和三种分组；`api_key_limit=1` 仅限制原生逐 Key 列表，不从该列表计算总计或分组。查询前后复核现有会话、组织版本和映射，原生 I/O 不持有 PG 事务；不新增表、接口、采集或后台任务。

2026-11-12 默认部署补充：独立诊断的新调用已退出，企业概览无需配置旧诊断主体即可读取可信 Organization 的原生记录参考。原生查询始终精确限定业务 Organization，并核对返回的每日 Organization 分组。缺少诊断主体配置时，原生数据可核对则返回 `OBSERVED / PARTIAL`，同时返回 `coverage.diagnosticIsolation=UNVERIFIED` 和 `DIAGNOSTIC_ISOLATION_UNVERIFIED`，页面明确提示无法确认是否包含历史诊断调用。已配置独立诊断 Organization 时显式排除，已知与业务 Organization 重合时整份参考保持 `UNKNOWN`。部门 Tag 日查询仍按第 4.2 节核验诊断范围。

`nativeReference` 增加 `cacheTokens` 和 `groupings`，每日记录也增加 `cacheTokens`。缓存读取/创建输入 token 分别为十进制整数字符串，属于原生子项，不再次加到输入或总 token。缺失、非法或总计与日记录不一致时缓存字段为 `UNKNOWN + null`，保留可靠计数。`groupings` 固定 MODEL、MODEL_GROUP、PROVIDER，分别来自原生 `models/model_groups/providers`；每项含原生标签、同范围总计和每日明细，次数/token/原始金额保持精确字符串。单维度缺失、不安全、超界或计数冲突时仅该维度未知；来源失败则按原合同清除整份旧统计。

模型名和模型组不映射成业务模型或 deployment；原生缺少模型标签时可能省略该组，Provider 的 `unknown` 保持原生语义，不补“未归组”零桶或推算占比。本聚合没有可靠 deployment ID；部署分组使用第 4.6 节独立日志来源，不把模型名当成 deployment。白名单仅输出安全原生标签及指标/日期，不透传 Key、hash、metadata 或原生主体。沿用单响应 256 KiB，上限每维度 2000 个日/组条目，超出明确未知而非截断成功。

前端复核同范围和分组汇总，按次数、总 token 或未舍入原始金额精确排序，图显示前 10 项，分页表保留全部已返回项并可展开日明细。切换分组/指标只改本地视图，不另发查询；图形刻度可近似，金额提示和表格采用[统一展示合同](litellm-management-frontend-design.md#native-statistics-amount-display)，完整返回值继续保留。币种、日界、数据完整性及真实零使用仍未核验，不贴 CNY、不用统计替代预算消费或余额。本项是缓存 token 用量，不恢复本期延期的调额缓存传播说明。实际开发、分轮本机及正式边界见[本批记录](litellm-mig09-statistics-groups-development-20261101.md)，金额兼容新目标不改写该批历史结论。

### 4.6 当前日志筛选下的部署分组（2026-11-01 增量）

复用第 4.4 节日志接口、V1 合同及原有业务筛选，不增加端点、原生 ID 输入、表、缓存、采集或后台任务。固定版 `/spend/logs/v2` 返回记录自身 `model_id`；经原有企业、发生时部门 Tags、员工及模型路由过滤后，在业务分页前对完整有界匹配记录汇总。原有候选 10000 条、整体 10 秒及原生每响应 256 KiB 限制不变，输出前沿用现有会话/范围复核。

日志行增加可空安全 `deploymentId`；缺失、非法或疑似秘密/hash 的编号为 null，不按当前配置、模型名或 Team 推测。V1 响应增量 `deployments` 含 `state/dateBasis/unassignedRows/groups/reasonCode`，`dateBasis=LOG_START_TIME_ASIA_SHANGHAI`。每组含原生部署编号、合计及按记录开始时刻转换的上海日期明细；指标为日志条数、原生成功/失败/未识别状态条数、输入/输出/总 token 和原始金额，均保持十进制字符串。任一组成记录缺少有效值，则对应日/组数值合计为 null，其他可靠值保留。未归组只报告受权日志条数，不输出原始异常编号。

汇总最多 2000 个部署/日条目；超过时仅部署参考返回 `UNAVAILABLE + NATIVE_LOG_DEPLOYMENT_CAPACITY`，不截断成功，已有日志分页仍可查看。前端剥离额外字段，核对日期、各层汇总、总日志数和当前可见行；缺失增量或分组异常时仅隐藏该参考，兼容原 V1 日志；日志本身不符原合同仍整次拒绝。

页面明确为“当前日志筛选结果”，排行按日志条数展示前十，分页表保留全部组且可展开上海日期明细。展开不另发查询，分组覆盖日志其他业务页；编辑筛选、失权、来源失败或离开页面按原日志生命周期清旧值。日志条数不是完整调用次数，不与组织日聚合混算，也不证明 writer、零使用、CNY 或预算余额。该上海日期只描述已返回日志的开始时刻，不改变组织日聚合日界。开发、本机及正式阶段分别见[部署分组记录](litellm-mig09-log-deployments-development-20261101.md)。

### 4.7 人员详情原生日志（2026-11-02 增量）

A03 人员详情复用第 4.4 节独立日志的同一业务入口和 V1 合同，固定当前员工编号；翻页及其他筛选均保留该员工，日期最多 31 天。企业管理员可跨历史部门查询本企业该员工的日志参考，历史部门筛选仍使用记录自身 Tags，不按当前主部门搬移或猜测归属。服务端权限、主体映射、容量和前后会话/范围复核保持，前端固定编号不替代安全校验，不新增 API、表或采集链。

部门管理员按第 4.9 节读取发生时直属部门与当前管理授权相交的日志子集，不通过当前人员管理范围放行员工全部历史，也不以全局 `User.spend` 补值。人员日期聚合、无法可靠归属的记录及完整受权历史仍需独立核验；本入口只提供日志参考，不修改人员 DTO 中完整使用统计尚未接入的语义。来源、币种、完整性和空记录限制沿第 4.4–4.6 节。

进入页面不自动查询日志；修改日期或切换人员/会话代次清除旧结果并丢弃迟到响应，翻页沿用原业务筛选，来源失败隐藏旧值，失权清除人员详情。开发及本机、正式阶段分别见[本批记录](litellm-mig09-person-logs-development-20261102.md)；各轮结果单独记录，响应夹具和实际原生读取不拼成同次整链。

<a id="native-statistics-amount"></a>

### 4.8 原生统计金额只读兼容（2026-11-02 已确认）

适用于本期已开放的原生统计、日志金额读取及其既有必要分页/分组合计；优先修复组织概览与部门日期统计。接口仍返回已有金额字符串，不新增端点、字段、持久化状态、表、采集或后台任务。预算输入/写入、价格单位转换、权限与版本/并发保护不因本节放宽；预算回执、消费基线及诊断 Key 等必要观测记录继续按原用途保留。

- **JSON 解析边界**：原生金额数字直接按 JSON 中的十进制数值解析为 `BigDecimal`，不能先经 `double/float` 再转十进制。兼容科学计数法和合法浮点尾数，不能单因小数位超过 18 就判为未知；输出十进制字符串，数值不舍入、不按 token 重算或换币，不要求科学计数法、末尾零等字面形式相同。只在统计读取范围配置，不修改全局 JSON 或预算写入解析规则。
- **有界校验**：保留严格 JSON、非负、数字长度、有效数字及指数/展开长度保护；原生输入有效数字上限沿用 38，指数与展开长度须有明确有限上限并覆盖原生合法浮点输出和本次 21 位小数。现实现复用严格 JSON 后，金额解析文本最多 128 字符、scale 为 -308 至 324、整数位最多 309；先核对再展开。既有最多 10000 条记录的精确合计可超过输入的 38 位有效数字，输出最多 313 位整数、324 位小数（共 638 字符），不能因合计有效数字变多而截断或舍入。先检查再展开，拒绝非有限数、异常长数字及异常指数，不能无限制移除保护。次数/token 仍按整数合同校验，主体、历史权限、完整分页、响应大小、超时和查询后复核保持。
- **必要计算**：Java 既有分页、同日片段及分组合计使用未舍入的 `BigDecimal`；不另建消费账本，不用分项重定价替代原生总额。整数计数保持严格核对；不新增原生浮点金额总计与分项的十进制绝对相等要求，也不通过舍入伪造一致。前端排序按未舍入的十进制字符串比较，不能继续假定全部金额最多 18 位小数；均值使用原始总额与可靠次数，最终展示时才舍入。
- **展示与导出**：概览、部门、日志、分组和图表金额共用[前端金额合同](litellm-management-frontend-design.md#native-statistics-amount-display)。舍入仅生成显示文本，不覆盖接口值；原生 CSV 字节及字段值保持原样，不能用舍入文本重渲染文件或作逐字值比对。
- **来源与职责**：保留原生返回值不等于恢复 LiteLLM 已损失的精度。原生计价、累计、存储和聚合精度由 LiteLLM 负责；本次不修改原生计费链或升级固定版本。币种、日界、完整性和正式费用验收不因兼容读取或显示变整齐而升级。

统计读取的保存边界按[业务决定第 7.3 节](litellm-integration-business-logic-review-20261028.md#native-statistics-amount-decision)执行。原生 JSON 数字规范化为十进制字符串是数值保真，不要求逐字保留响应；例如 `6.0599999999999996e-05` 与 `0.000060599999999999996` 数值相同，后者与 `0.0000606` 数值不同。组织、部门等不同原生查询分别保留各自结果，不能因页面显示相同就覆盖原值或把两者视为精确相等；预算核对仍沿原合同执行。

本节验收必须覆盖：

1. 原生 JSON 数字 `6.0599999999999996e-05` 读取为数值等同的 `0.000060599999999999996`，接口原值保留、页面显示 `0.0000606`；科学计数法、零、不同小数位和大数均不发生额外浮点损失。
2. 负数、非有限数、异常数字长度/指数明确拒绝，整数、实体、权限/撤权、分页及容量保护继续有效；未知与已知零分开，不因金额兼容暴露 Key、秘密或正文。
3. 超过 18 位小数的不同尺度金额正确排序；合计和平均值先用原值计算、最后一次展示舍入，按[前端边界样例](litellm-management-frontend-design.md#native-statistics-amount-display)核对。不同查询返回的尾数各自保留，即使显示相同也不能回写为同一金额；查询结果及原生 CSV 不被展示格式改写，统计读取不新增业务数据库副本。
4. 使用当前同一构建复验已有失败的实际原生 writer → API → Java → 页面路径及受影响日志/分组；保留每日 writer 八轮失败，单元/响应夹具不能代替实际同次联验。开发交付、本机验收、正式验收分别记录；实际开发、本机和正式结论见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)；单次选定通过不改变未验项。

### 4.9 受权直属部门历史日志（2026-11-02 增量）

复用第 4.4 节独立 GET、V1 字段及人员详情，不增加公开接口、表、持久化状态、后台任务或历史采集账本。固定版 writer 保存请求时 `organization_id/team_id/request_tags`，日志 v2 返回这些字段；既有主体映射的部门 Team 唯一且不可替换，因此原 Team 可定位发生时直属部门。当前员工主部门、当前 Team 成员关系及祖先 Tag 单独均不能授权历史。

Java 复用 `EnterpriseScopeService.visibleDepartmentIds` 解析当前独立管理授权（含 `include_children`），批量读取这些部门同企业的 VERIFIED 稳定 Team/Tag 映射。无范围或指定部门不在范围为 404；任一所需映射缺失/未核验为 409，不以已知部分冒充完整范围。企业管理员仍按企业历史范围查询。原生 I/O 前后核对当前账号、实际 Web Token、组织版本、全部有效范围映射及原有模型路由；读取不再为日志登记管理写入 origin，会话持久化安全边界及其他管理写入不变。

部门管理员日志必须同时满足记录自身 Organization、原直属 Team 在当前授权内、记录含该直属部门对应 Tag；之后再叠加原员工/部门祖先 Tag/模型/状态/请求号筛选，最后进行分组合计和业务分页。直属授权不因祖先 Tag 覆盖子部门；缺失、未知或矛盾的发生时身份不展示，不输出被排除条数、Team、Tag、owner 或原生总计。祖先筛选仍依据日志原 Tags，不按现部门树重写历史路径。当前权限只授权当前范围内稳定部门的历史；本增量不补齐缺失身份或历史树关系。

原有 10000 候选、10 秒、完整分页和输出边界保持。查询期间撤权、范围变化、退出或认证版本变化丢弃整份结果。页面说明仅为受权日志子集，固定人员编号不是安全边界；编辑筛选/日期、切换人员/会话或失权继续清除旧值。空结果不能证明未使用，日志合计不能代替完整调用量、人员日统计或预算消费。缺少直属身份的 Tag 日聚合仍不能向部门管理员开放，完整人员聚合继续未接入；CSV 权限不变。

独立页面 `/admin/native-logs` 复用同一 GET 和 V1，不要求员工当前人员详情可读；正常 Web 企业/部门管理员具有菜单入口。URL 只接受一个可选正整数 Long 范围业务 `employeeId`，非法、重复或其他参数不发查询；有固定员工时禁止编辑编号，取消固定后清空旧值再手动查询。人员详情 404 不证明人员存在或不存在，仅提供受控固定员工跳转，不放开人员资料；后端历史授权仍由上述原归属与当前范围共同决定。进入页面不自动查询，不新增人员姓名/历史目录接口；日期、固定员工、会话身份变化或失败/失权清除旧值，迟到响应不得覆盖新范围。

原受权查询开发及分轮本机证据见[前批记录](litellm-mig09-scoped-history-development-20261102.md)，独立页面及调岗后查询见[入口增量](litellm-mig09-history-entry-development-20261102.md)；正式验收未执行，完整人员聚合、完整历史、CNY 和多实例继续开放。

## 5 兼容及提交条件

- 新目标协议不得回退到旧请求登记或旧任务 Key；网关/Java/Main/助手须协调切换，版本不兼容明确拒绝，不同时扩大两个准入面。
- 旧原操作、签名向量、已发送/UNKNOWN、历史 journal 和文件保持原语义；停止新写后只保留必要原结果查询和清理。不得通过迁移抹掉已发事实或误删共享会话 Key。
- S03 移除的是专用保存编排；公用管理命令、其他用途 HMAC/服务认证不整体删除。L12/L13/S02 延期不授权删除其组件或历史，必要清理仍可运行。
- 已应用迁移不改字节。现有列/表/worker 在新写已停、调用方已迁移且存量责任完成后才删除；新表/跨层接口须说明必要性并优先复用，见[退出方案](litellm-legacy-exit-plan-20261030.md)。

2026-11-01 MIG-11 入口退出增量：认证后的公开旧 Desktop 任务/代次/凭据/候选 POST 及 hold 确认/registration 证明，网关旧 hold 创建/claim、registration 创建/admit，返回 `LEGACY_EXECUTION_WRITE_RETIRED` 410。身份边界仍先执行，失效/Web/受限会话或不受信服务不能借退役路径绕过认证。原记录 GET、精确凭据撤销及网关原请求 cancel/finish/认证失败收尾保留；当前会话 Key 和 Hook 入口不改义。只退役这些公开写入口，不宣称延期诊断、旧内部消费者、部署存量或全部 SQL 责任已退出。实现及三阶段结论见[开发记录](litellm-mig11-execution-entry-retirement-development-20261101.md)。

2026-11-01 后续诊断退出增量：Web 新诊断命令、Desktop 诊断 bootstrap/readiness/Key claim/发送确认、网关诊断 hold 创建/claim 在原认证后返回 `NATIVE_DIAGNOSTIC_EXECUTION_RETIRED` 410。旧诊断工作者不再签发或交付 Key，只经原租约/outbox 先关闭执行资格再清理原 Key；UNKNOWN 不补发。历史读取、原结果接收及精确清理保留，当前配置检查/启用独立。页面撤下新建/桌面启动/历史报告激活与回退入口，保留组件及历史事实。其他旧命令、协调部署、真实存量及 SQL 依赖仍待退出；本批范围见[诊断记录](litellm-mig11-diagnostic-retirement-development-20261101.md)。

## 6 合同验收与旧编号

| 原编号 | 2026-10-30 目标范围 |
| --- | --- |
| A04-01/02/03/18 | 权限、原生模型/凭据管理及直接保存；允许覆盖、秘密隔离、未知查询；不再验专用预登记/同值恢复 |
| A04-04/05 | 单模型适用人民币价格、原生更新与费用日志、原生预算；取消强制价格冻结/新 deployment 及旧价专项实验 |
| A04-06/07 | D01 同步、普通编辑/导入调岗不递增认证版本且会话保持、全部相关有效会话 Key 原地更新及 Team/完整 Tags/预算实际效果、成员清理不误删、失败/未知/部分成功人工核对重试、零授权原生拒绝且登录保持；替换不列默认验收项 |
| A04-08/09 | 本期原生基础检查及普通开发/集成验证；L12/L13 完整诊断产品专项延期 |
| A04-10/11/12/14/15 | 本期管理命令、启用/default/停用及恢复的必要并发和未知处理；复杂历史回退延期 |
| A04-13/19 | 手动删除，模型先停用、凭据先解除当前绑定；自动退役取消，无完整引用排空前置 |
| A04-16/17 | 原生 DB/salt 及配置恢复适用条件；凭据更新/所选模型恢复，不强制专用诊断 |
| G01/G02 | 会话 Key 即时交付、默认 24 小时及同一时长分别计时、任一失效拒绝、多模型/多对话、全部受管入口及 Hook；不再验默认轮换/逐请求签名 |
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

# 企业管理 W02 实施契约

A04 的 M1（T02–T07）旧目标已完成严格的 `/enterprise/ai/*` 配置草稿、授权/默认配置、停用、操作/预览、版本化凭据及真实页面联调。行为合同见 [A04 页面与接口详细设计](../docs/specs/litellm-a04-detailed-design.md)，实际证据见 [实施记录](../docs/specs/litellm-a04-implementation-plan.md)和 [M1 交付记录](releases/enterprise-ai-m1-20261012.json)。线上检查、业务启用及真实 dispatch 依赖后续任务；本页的 W02 合同继续适用，`NOT_INTEGRATED` 保留其实际未接入含义。

2026-10-14 新目标采用 LiteLLM OSS 原生模型/凭据/Virtual Key、费用与预算，Java 只保留项目业务边界；见 [ADR](../docs/adr/2026-10-14-litellm-oss-native-capabilities.md)和 [T01 合同](../docs/specs/litellm-a04-t01-contract-checklist.md)。不新增 Java 通用计价/金额账本或按模型配置包发布。旧回执/字段/签名仍按原版本核对，新原生字段需要显式迁移，本文不表示相关代码已上线，也不修改 W02 身份与命令语义。

业务模式由服务端 `enterprise.enabled` 决定，旧开发部署保持关闭；新验收部署启用。所有下列 HTTP 路由相对后端 `/enterprise`，前端仍经 `/api` 代理。ID 返回十进制字符串，时间返回 ISO-8601 UTC；角色为 `ENTERPRISE_ADMIN / DEPARTMENT_ADMIN / EMPLOYEE`，账号状态为 `PENDING / ACTIVE / DISABLED`。

响应沿用 `{code:200,msg,data}`；失败使用实际 HTTP 状态及 `{code,msg,errorCode,correlationId,retryAfterSeconds?}`。普通业务写请求带 `commandId`、`reason`，修改已有对象另带 `expectedVersion`；直接凭据保存按下节合同执行。命令结果和普通响应不包含密码、哈希或重置码。以下字段之外可增加脱敏元数据，不能扩大权限。

## MIG-05 原生凭据直接保存（2026-10-31，开发中）

以下路径相对 `/enterprise/ai`，要求当前 Web 企业管理员及唯一 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`，不接受查询参数：

- PUT `/providers/{id}/credentials` 只接收 `{contractVersion:'LITELLM_NATIVE_V1',executionBackend:'LITELLM_DB_API',reason,apiKey}`；`apiKey` 是非空 JSON 字符串，最长 8192 字符，不接受数组、旧命令/预览/版本字段或重复字段。成功 data 为 `{contractVersion,executionBackend,providerId,nativeCredentialName,state:'SAVED',acknowledgedAt}`。
- GET 同一路径只返回 `{contractVersion,executionBackend,providerId,nativeCredentialName,presence:'PRESENT'|'ABSENT',fieldNames,scope:'WORKER_LOCAL',observedAt,submittedValueConfirmed:false}`；不回传明文或脱敏尾段，不证明本次输入或其他进程采用。
- 旧 POST `/providers/{id}/credentials:replace`、`/operations/{id}/credentials:resubmit` 对已授权管理员返回 HTTP 410 / `LEGACY_CREDENTIAL_WRITE_CLOSED`，不解码旧输入、不创建意图；旧 `credential-versions` 及操作查询保留。

保存不预登记操作、不计算凭据 HMAC、不冻结编辑版本，管理员可以覆盖同一原生对象。Java 复用既有授权、短事务和成功审计，HTTP 调用在 PG 事务外；原生回执后只记录必要名称关联和回执时间。V055 保留已有原生名称，新 Provider 使用稳定的 `dw-provider-{id}-managed`。

丢响应、无效回执或最终关联/审计提交失败返回 HTTP 503 / `NATIVE_CREDENTIAL_SAVE_UNCONFIRMED`，附脱敏 `providerId/nativeCredentialName/checkpoint/causeCode`；不重放原写，查询不改成 `SAVED`。管理员再次完整输入属于新的覆盖修改。保存成功也不代表模型已可调用。当前模型业务关联已接新名称；原生配置/价格及旧 HMAC 消费者仍待 MIG-06/07 联合迁移，本节不宣称整个实施包或正式验收完成；证据和剩余见[开发记录](../docs/specs/litellm-mig05-development-20261031.md)。

### 当前模型业务映射

同样要求当前 Web AI 管理员和 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`：

- `PUT /enterprise/ai/models/{id}/mapping`：输入 `SaveMapping`，包含 V1/原生 backend、既有业务命令 `commandId/reason/expectedVersion`、可选 `baseRevision`、Provider/配置版本及模型参数；拒绝 `credentialVersion`、原操作 ID、客户端指定的原生名称和秘密。服务端解析 Provider 已保存的原生名称，原子提交映射历史、当前指针、版本、既有命令结果及审计。返回 `RevisionResult`，新记录的 `nativeCredentialName` 为关联名称，`credentialVersion=null`，状态为 `BOUND_CONFIGURATION_UNVERIFIED`。
- `GET /enterprise/ai/models/{id}/mapping`：返回 `{contractVersion,executionBackend,modelId,modelVersion,mapping}`；未建立新关联时 `mapping=null`。不从旧回执或最新历史行推断当前绑定。
- 旧 `POST /enterprise/ai/models/{id}/revisions` 返回 410 / `LEGACY_MODEL_MAPPING_WRITE_CLOSED`，在旧输入解码前关闭；原 GET 列表/详情继续查询历史。旧行仍显示旧版本/原操作核对状态，不补写为当前名称绑定。

映射业务命令复用现有并发版本、未知结果查询及去重机制，不登记凭据秘密或发送许可。此 PUT 不调用原生模型 API，不提交价格、不执行检查或启用模型；完整配置及管理闭环由 MIG-06/07 接通。V056 复用既有映射表增加名称，并在模型上增加当前指针，不新建表或后台任务；V001–V055 不改写。

## MIG-07 当前端点检查（2026-10-31，开发中）

`POST /enterprise/ai/models/{id}/configuration/health` 只接正常 Web 企业管理员，合同头为 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`，输入为 `{contractVersion,executionBackend,commandId,reason,expectedVersion,configurationCommandId}`；原因最多 500 字，不接查询参数、原生地址或部署 ID。服务端选择当前已确认保存的配置，原命令最多发送一次，重放及未知结果查询均不补发供应商请求。

`GET` 同一路径只接可选 `commandId`，仅查询本地回执。输出为 `{contractVersion,executionBackend,modelId,commandId,configurationCommandId,state,current,observedAt,errorCode,scope:'MANAGEMENT_CHANNEL_ENDPOINT_CHECK'}`，状态为 `NOT_CHECKED/SENDING/PASSED/FAILED/UNVERIFIED/REJECTED/SUPERSEDED`。配置或凭据变化使旧结果失效；凭据覆盖丢响应也不能继续使用旧通过。读取失败时页面隐藏旧通过，管理员明确提交新命令才会再次探测并可能产生费用。检查独立于费用、授权、预算及模型启用；资格/启用/default 尚未迁移。实现与本机范围见[开发记录](../docs/specs/litellm-mig07-check-command-development-20261031.md)。

## 公共 Java 接口

包 `org.dromara.web.enterprise`，位于 ruoyi-admin。核心服务提供：

- `EnterpriseActor` record：`long userId, String login, String role, String purpose, long authVersion`。
- `EnterpriseSessions.requireActor()`：从当前请求取已校验 Actor；`requireEnterpriseAdmin()` 与 `requireManagement()` 可由调用方检查 role。
- `EnterpriseStore.jdbc()` 返回 JdbcTemplate；`tx(Supplier<T>)`；`lockInstance()` 锁控制行；`user(long)` 返回数据库 snake_case 字段 Map。
- `EnterpriseStore.command(actor, commandId, type, target, input, Supplier<Map<String,Object>>)`：控制行锁、同事务命令去重与结果落库；同编号不同操作者/内容拒绝。回调使用 `audit(actor, action, objectType, objectId, before, after, reason)` 保存同事务成功审计。结果 Map 原样作为响应 data。
- `EnterpriseException(String code, String message, int httpStatus)`。
- `CredentialDeliveryService.issue(actor,userId,kind)`：生成随机临时凭据、更新用户批次/到期/认证版本，返回 `{deliveryId,expiresAt,kind}`，不含明文；`claim(actor,deliveryId)` 一次返回 `{deliveryId,expiresAt,items:[{userId,login,credential,kind}]}`。issue/claim 独立加密副本存非持久化 Redis，PG 只存交付元数据；遗失/副本丢失须显式重发，不自动生成。
- `EnterpriseScopeService.requireEnterpriseAdmin(actor)`、`visibleDepartmentIds(actor)`、`canReadPerson(actor,id)`、`requirePersonRead(actor,id)`。

组织服务向导入提供校验/写入辅助方法，具体签名由组织与导入负责人直接协调；不得绕过 Store.command 外层事务或审计。

## 数据库扩展（PostgreSQL）

保留上游表结构和稳定 ID，无演示用户、部门、角色及业务数据。固定三角色由部署 SQL 建立（role_key 同上述枚举），复用 sys_user_role，单用户只关联一个固定角色。

- sys_user 扩长 user_name64、nick_name80、email254、password255；新增 `job_number varchar(64), account_status varchar(16) NOT NULL DEFAULT 'PENDING', disabled_previous_status varchar(16), version bigint NOT NULL DEFAULT 1, auth_version bigint NOT NULL DEFAULT 1, credential_hash varchar(255), credential_kind varchar(16), credential_generation bigint NOT NULL DEFAULT 0, credential_expires_at timestamptz`。账号 lower(user_name) 唯一且不排除 disabled/deleted；非空工号唯一。
- sys_dept 扩长 dept_name80、email254；新增 `dept_code varchar(64), version bigint NOT NULL DEFAULT 1`，code 唯一且不可变。
- `enterprise_instance(id integer PRIMARY KEY CHECK(id=1), state varchar(24), first_admin_id bigint, root_dept_id bigint, organization_version bigint NOT NULL DEFAULT 1, version bigint NOT NULL DEFAULT 1, initialized_at timestamptz, setup_password_hash text)`；新库显式插入 NOT_INITIALIZED 控制行。
- `enterprise_management_scope(user_id bigint, dept_id bigint, include_children boolean NOT NULL DEFAULT true, PRIMARY KEY(user_id,dept_id))`。
- `enterprise_command(command_id varchar(128) PRIMARY KEY, actor_id bigint, command_type varchar(64), target varchar(128), request_hash varchar(64), result jsonb, created_at timestamptz)`。
- `enterprise_audit(id bigserial PRIMARY KEY, actor_id bigint, actor_login varchar(64), action varchar(64), object_type varchar(32), object_id varchar(128), before_value jsonb, after_value jsonb, reason varchar(500), result varchar(32), created_at timestamptz)`。
- `enterprise_delivery(id varchar(128) PRIMARY KEY, user_id bigint, generation bigint, kind varchar(16), expires_at timestamptz, claimed_at timestamptz, invalidated_at timestamptz, created_by bigint, created_at timestamptz)`；无可恢复凭据列。
- `enterprise_import_row(batch_id,row_number,result jsonb,created_at)`：每行结果与成功行变更、审计同事务提交，主键 `(batch_id,row_number)`。
- `enterprise_import_batch(id varchar(128) PRIMARY KEY, actor_id bigint, kind varchar(16), mode varchar(16), state varchar(24), file_hash varchar(64), organization_version bigint, preview jsonb, result jsonb, created_at timestamptz, expires_at timestamptz)`。

新增业务组织/角色/人员修改均递增 organization_version；导入保留预览版本作为观察元数据，提交逐行检查对象版本和当前权限，其他无关组织变动不阻断全文件。审计前后值保留必要发生时组织快照，历史不重写。

2026-11-01 L07 目标补充：普通员工主部门调整（含导入更新）、组织路径及模型授权变化不递增 `auth_version`，保留数据/组织版本并触发既有 D01/会话 Key 同步，原登录会话和 Key 身份/秘密/各自原期限保持。核对新 Team 映射和成员关系后，通过原生 `/key/update` 更新全部相关有效会话 Key 的 Team/完整 Tags/模型限制，省略 duration 并读回核对；确认相关 Key 已迁出或完成必要安全清理后，才按需移除会删除旧 Team Key 的成员关系。失败/未知/部分成功报未完成，由管理员先核对再重试，不强退或删除原 Key；零授权成功同步后登录保持，模型请求由原生拒绝。退出/禁用/密码重置等安全失效、认证版本检查和必要清理继续保留，管理角色/管理范围收窄的独立安全规则不变。详细规则见[业务审查第 5.8 节](../docs/specs/litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)；实际交付和分阶段验收统一见[实施计划](../docs/specs/litellm-a04-implementation-plan.md)，不新增接口、表或后台任务。

## HTTP 接口

### 初始化、会话与凭据

- GET `/setup/status` -> `{mode:'TEMPLATE'|'ENTERPRISE',state:'NOT_INITIALIZED'|'READY'|'BLOCKED'}`。模板模式此接口也公开可用。
- POST `/setup` `{enterpriseName,login,name,password,confirmPassword,commandId}` -> `{state:'READY'}`，企业名称必填，1–80 字且不含控制字符。全新部署需先启动 LiteLLM 并配置管理通道，可以暂时没有模型。后端先同步企业、根部门和首位管理员，核验原生标识、独立月度预算及直属 Team，再在一个事务中创建根部门和首位企业管理员，发布关联并标记 READY。并发提交仅一次生效。失败时不开放登录，保留已完成的网关步骤，使用原企业、管理员信息和密码重试。根部门可改名，不能删除、停用或移动。后续部门统一挂在根部门下，新增时未指定上级则默认根部门；新增人员必须选择存在且启用的主部门。
- POST `/auth/login` `{login,password}` -> `{token,purpose:'NORMAL'|'PASSWORD_CHANGE',user:{id,login,name,role,state},expiresAt?}`。不将 token 写URL或日志。
- GET `/auth/me` -> `{id,login,name,role,state,version,purpose,expiresAt?}`。
- POST `/auth/activity` `{}`：只由真实界面交互触发续空闲，节流30秒；轮询/SSE不调用。
- POST `/auth/change-password` `{password,confirmPassword,commandId}` -> 与登录相同会话返回结构；受限凭据校验原到期及批次。
- POST `/auth/reset-login` `{login,code}` -> PASSWORD_CHANGE 会话。
- POST `/auth/logout` `{}` -> `{}`。
- POST `/people/{id}/credentials` `{kind:'INITIAL'|'RESET',expectedVersion,commandId,reason}` -> `{deliveryId,expiresAt,kind,version}`。
- POST `/deliveries/{id}/claim` `{}` -> 上述一次领取 DTO；普通详情/命令结果只含交付状态。
- GET `/deliveries/{id}` -> `{deliveryId,state,expiresAt,kind}`。
- GET `/commands/{commandId}` -> `{commandId,result}` 或不存在；业务命令仅当前企业管理员可查。本人可查询自己的改密命令元数据；原操作者降级后不会保留业务结果访问权。所有结果均不含敏感值。

### 管理端插件中心

启用企业原生网关管理后，已完成改密的有效 Web 会话可以访问 `/skills-hub/`。普通员工与部门管理员可以浏览已发布的市场、上传和管理本人提交。企业管理员还可以查看全体提交、扫描、拒绝、确认发布、恢复已核验的历史版本、下架和重新上架。员工进入该页不会获得组织管理或原生管理接口的访问权限。

插件中心的条目和提交沿用 LiteLLM 字符串 ID，变更以原生更新时间或修订号校验并发。批准还须提供最新扫描 ID 与归档摘要。恢复和重新上架前，Java 核对目标归档与已批准提交的扫描报告。无法查证时拒绝操作。完整字段和错误场景见[插件中心接口和验证记录](testing/skills-hub/README.md#java-接口)。

### Desktop 会话（后端绝对路径）

以下路径不加 `/enterprise` 前缀。客户端只能提交账号凭据，由服务端固定 `audience=DESKTOP`。2026-10-31 确认的目标为：普通 Desktop 会话时长默认 24 小时（86400 秒），无空闲续期；与会话 Key 共用服务端时长配置，分别计算到期，配置变化只影响新会话。MIG-01 已实现时长配置、V049/V050、会话 Key 创建关联、加密重复交付、登录/改密即时交付和 Main 私有接收/恢复；Java 会话检查与新 Hook factory 随后已接；Main 推理、助手及部署尚未协调切换，不能据此宣称新模型链已生效。Web 管理会话及受限临时凭据仍按原期限规则执行。服务端保存独立会话引用、认证版本、原期限和 token 指纹，明文仅存 Sa-Token/私有 Redis。`enterpriseId` 是数据库持久企业标识，`sessionRef` 是本次会话引用；两者均不授予执行实例或模型调用资格。会话 Key 的即时交付、私有 modelCredential.expiresAt 和失效拒绝合同见[T01 第 2 节](../docs/specs/litellm-a04-t01-contract-checklist.md#2-desktop-与-hook-目标合同)。

- POST `/desktop/auth/login` `{login,password}` -> `{token,purpose,user,expiresAt,sessionRef,enterpriseId,modelCredential?}`。INITIAL/RECOVERY 可进入受限改密，普通入口不接受 RESET。仅 NORMAL 包含私有模型凭据状态，READY 时交付原秘密；模型未就绪不改变账户登录成功。
- POST `/desktop/auth/reset-login` `{login,code}` -> 相同结构，固定 `purpose=PASSWORD_CHANGE`，期限不超过原重置码期限。
- GET `/desktop/auth/me` -> 公开用户字段和 `{purpose,expiresAt,sessionRef,enterpriseId}`，不返回 token。
- POST `/desktop/auth/change-password` `{password,confirmPassword,commandId}` -> 新 DESKTOP/NORMAL 会话及私有 modelCredential；消费临时凭据、递增认证版本及撤销旧 Web/Desktop 授权同事务提交，提交后按新签发会话交付 Key。
- POST `/desktop/auth/own-password` `{oldPassword,password,commandId,expectedVersion}` -> 新 DESKTOP/NORMAL 会话及私有 modelCredential；`expectedVersion` 使用正整数十进制字符串，仅 NORMAL 可调用。
- POST `/desktop/auth/logout` `{}` -> `{}`，先提交不可撤销的 PG 历史，再移除 Redis 映射和实际会话。

MIG-01 新增正常 Desktop 会话专用入口：GET `/desktop/ai/session-key` 只读状态，POST `/desktop/ai/session-key:deliver` `{}` 创建或重复交付原会话 Key。两者须携带唯一 `X-Daswork-AI-Contract: LITELLM_SESSION_V1`，不接查询参数，POST 最多 512 字节。状态 DTO 为 `{contract,state,expiresAt,reasonCode?}`，仅交付 READY 时附私有 `key`；登录响应将同一 DTO 放入 modelCredential。Main 已在既有账户 getState 刷新中对未就绪 NORMAL 会话调用补偿 POST，使用原 token/sessionRef，不延长期限、不申请替换；READY/EXPIRED 不再领取。PG 只保留冻结规格、发送归属、原生指纹/实际期限及密文摘要，秘密加密存入既有隔离 Redis，TTL 不超过 Java/原生两期限的较早者；副本缺失、未知创建或失效不补发新 Key。本机检查使用原生 API/D01 夹具，不替代真实 LiteLLM/Hook/推理链验收。

MIG-02 新增 POST `/enterprise/internal/ai/session-admission`，仅独立物理 mTLS 服务可用，不能用 Web/Desktop Token 或转发头替代。请求/响应字段及限制见[T01](../docs/specs/litellm-a04-t01-contract-checklist.md#2-desktop-与-hook-目标合同)。Java 只按自身 Key 指纹关联检查真实正常会话、账户和撤销状态；新 Hook 在每次 Router 发送前查询。没有新请求登记、Main 签名、任务限额或持久发送许可。新 factory 仅接受会话 profile，Main/助手及部署仍待 MIG-03 协调迁移，开发和本机组件证据见[MIG-02 记录](../docs/specs/litellm-mig02-development-20261031.md)。

请求拒绝查询参数、未知字段、重复 JSON 字段及类型转换，UTF-8 请求正文最多 8192 字节，`commandId` 必须为 UUID。Desktop 与 Web token 不能交叉使用受保护入口；Desktop 管理员也不能调用 Web 配置及模板接口。受限 Desktop 会话仅允许 me、改密和退出，未接入的 Desktop 路由拒绝。上述包含 token 的回应只由 Main 接收，不能直接传给 Renderer。

改密命令回执只保留原提交的 `authVersion` 等无凭据元数据，换发会话必须匹配该版本。提交后若又发生认证变更，或者用新会话重放旧命令，不换发 token；历史回执缺该字段也拒绝换发。响应丢失时使用新密码重新登录，不从历史命令恢复 token。后台任务还需先检查真实 Redis 会话，再在短 PG 事务内重新核对原主体、版本、期限与撤销；当前会话原语尚未接入任务/租约/Key 生命周期。

V030 增加 NORMAL Desktop 固定入口 POST `/desktop/ai/instances/challenges`、POST `/desktop/ai/instances/registrations` 和 GET `/desktop/ai/instances/{id}`。服务端选择原挑战、实例、nonce 和 PG 60 秒期限；Ed25519 签名覆盖方法、路径、固定正文摘要、原来源和实例。消费与登记同事务，重复签名不重放，丢失回执只查询原实例。Main 私钥仅在本进程内存，重启重新登记；私钥和实例引用不进入 Renderer。详情见 [持有证明 V1](../docs/specs/litellm-execution-proof-v1.md)。结果固定 `runtimeQualified=false`，不代表 OS/binary 合格，也不新增任务或模型调用入口。

Main 启动时通过 `DASWORK_ENTERPRISE_API_BASE_URL` 选择企业模式：正式应用只接受 HTTPS，开发运行允许本机回环 HTTP。非空配置无效或依赖不可核对时保持企业入口关闭；配置缺省为既有个人模式。企业模式不迁移个人历史、不构造个人模型/聊天运行时或注册其业务 IPC；Renderer 在取得明确个人模式回应后才加载个人 App。企业受管运行时仍待实例、任务与网关资格完成，当前企业账户界面不开放模型调用。

`desktopApp.enterprise` 仅提供 getState、login、resetLogin、changePassword、ownPassword、logout 和 cancel。Main 校验主窗口来源及严格输入/输出；UUID requestId 仅用于同一窗口取消关联，不是会话或执行实例证明。改密 commandId 由 Main 生成，自主改密版本来自即时 me。Renderer 只取得模式、账户状态、公开用户、原期限、固定错误及可选模型就绪状态 `{state,expiresAt,reasonCode}`，不取得 token、sessionRef、enterpriseId、Key、服务地址或原始运行配置。秘密输入在提交、取消、放弃、失权及卸载时清除，不写入 localStorage。Main 的严格私有模型 DTO 和账户 DTO 分别校验：模型字段缺失/无效降为未就绪，受限会话携带模型字段拒绝；正常会话中的模型秘密与实际期限复用下述加密文件，不新增 Renderer 凭据存储。

Main 使用 Electron safeStorage 保存 `userData/enterprise/session.json`，文件只含版本及密文；macOS/Linux 目录 0700、文件 0600，临时文件同步后原子替换并同步目录。拒绝符号链接、宽松权限、损坏密文、不可用系统加密和 Linux basic_text/未知后端。企业配置目录由一个 Main 持有；竞争进程拿锁失败后立即退出，不等待 ready。该锁仅保护本机并发写入，不授予执行实例资格。

Main 在使用或恢复 bearer 前先持久写入 OPEN；正常关闭排空请求后成功写入 CLEAN 才允许下次自动恢复。存储故障不能写成 CLEAN。旧格式或未正常关闭的活动会话先转为原地址待撤销记录，不能查 me 或复用该会话；远端退出未确认时阻止新登录。正常恢复仍须核对真实 me 的原主体、来源、用途与期限，不向变更后的服务地址移植 bearer。退出先持久保存非活动撤销意图，再发送原地址退出。取消已知迟到/已采用会话会撤销它，窗口关闭取消在途请求。本机实际磁盘拒写、远端退出故障和 SIGKILL 后恢复已通过隔离验收，见 [崩溃恢复报告](testing/results/x03-main-session-crash-20261013.json)；完整实例、任务与模型执行资格仍未关闭。

### 组织与人员

- GET `/departments` -> `{items:[{id,code,name,parentId,parentCode,status:'ACTIVE'|'DISABLED',version}]}`，无权限祖先不返回。
- POST `/departments` `{code,name,parentId?,commandId,reason}` -> 部门 DTO（含 `isRoot`）；未指定上级时挂到企业根部门，不创建第二个根部门。
- PUT `/departments/{id}` `{name,parentId?,expectedVersion,commandId,reason}` -> 部门 DTO。
- GET `/departments/{id}/impact?parentId=...` -> `{childCount,memberCount,historyCount,version,models:{state:'NOT_INTEGRATED'},tasks:{state:'NOT_INTEGRATED'}}`。
- POST `/departments/{id}/status` `{status,expectedVersion,commandId,reason}`；DELETE `/departments/{id}` body `{expectedVersion,commandId,reason}`。
- GET `/people?departmentId&includeChildren=true&search&state&role&page=1&pageSize=20` -> `{items,total,page,pageSize}`。
- 人员 DTO `{id,login,name,departmentId,departmentCode,departmentName,jobNumber,email,role,state,version,updatedAt,managementScopes:[{departmentId,includeChildren}],models:{state:'NOT_INTEGRATED'},usage:{state:'NOT_INTEGRATED'},tasks:{state:'NOT_INTEGRATED'}}`。
- POST `/people` `{login,name,departmentId,jobNumber?,email?,commandId,reason}` -> 人员 DTO + `{deliveryId,expiresAt}`。
- GET `/people/{id}` -> 人员 DTO。
- PUT `/people/{id}` `{name,departmentId,jobNumber?,email?,expectedVersion,commandId,reason}` -> 人员 DTO。
- GET `/people/{id}/impact?departmentId=...` -> `{version,managementScopesUnchanged:true,historyUnchanged:true,models:{state:'NOT_INTEGRATED'},budget:{state:'NOT_INTEGRATED'},tasks:{state:'NOT_INTEGRATED'}}`。
- PUT `/people/{id}/role` `{role,managementScopes:[{departmentId,includeChildren}],expectedVersion,commandId,reason}` -> 人员 DTO。
- POST `/people/{id}/status` `{state:'ACTIVE'|'DISABLED',confirmationLogin,expectedVersion,commandId,reason}` -> 人员 DTO（重新启用恢复之前状态，不强制ACTIVE）。
- GET `/people/{id}/history?page=1&pageSize=20&action&result` -> `{items,total,page,pageSize}`；条目 `{id,actorLogin,action,before,after,reason,result,createdAt}`，仅企业管理员。

### 导入

- GET `/imports/capacity` -> `{configured,validated,maxBytes,maxRows}`；只有configured&&validated可上传。
- GET `/imports/template?kind=DEPARTMENTS|PEOPLE` -> xlsx。
- POST `/imports/preview` multipart `{file,kind:'DEPARTMENTS'|'PEOPLE',mode:'ADD'|'UPDATE'|'UPSERT'}` -> `{batchId,kind,mode,state,version,counts:{added,updated,moved,errors},rows:[{rowNumber,action,object,before,after,errors:[{code,message}]}]}`。
- GET `/imports/{batchId}` -> 同预览 DTO，完成后另含result。已开始但未完成为`COMMITTING`，另含`progress:{batchId,state:'COMMITTING',processedRows,totalRows,counts,items,rows}`；`rows`合并已处理行状态，`items`含成功行及凭据交付引用，无密码。已开始的批次可在预览过期后续跑；旧版本已有行结果的批次同样视为已开始。
- POST `/imports/{batchId}/commit` `{commandId,expectedVersion,reason}` -> `{batchId,state:'COMMITTED',counts,items:[{id,login?,code?,deliveryId?,expiresAt?}],rows:[{rowNumber,object,action,state:'SAVED'|'FAILED',errors}]}`；无密码。
- 首次提交在公共命令预留的同一事务内将批次标记为`COMMITTING`，随后按预览动作和对象版本逐行保存。UPSERT的新增行不会转为更新并覆盖预览后出现的对象；文件内重复账号/部门编码错误在提交时保留。预览过期只阻止尚未开始的批次，续跑仍校验当前权限、预览版本和原命令内容。
- GET `/imports/{batchId}/errors` -> 无密码的CSV错误报告（产品上传仍仅xlsx）。

## 验收隔离

新 Compose 项目/端口/PG数据卷/Redis命名空间均独立；不得清空旧库。尚未接入W03/W04不计I01/I06通过。I02需要真实API、PG与脱敏审计证据，失败/未测不得标绿。

## 来源限速与运维审计

来源限速默认使用连接对端地址。只有 `enterprise.trusted-proxy-hosts` 显式配置的对端才可使用单个有效 IP 字面量的 `X-Real-IP`；不接受客户端自行提交的 `X-Forwarded-For`。Compose 仅配置内部 `frontend`，Nginx 覆盖来源头；直接运行后端默认不信任代理头。

`daswork-admin recover-admin` 不启动 HTTP 服务。它校验真实 Unix 身份，在终端读取原因和账号确认，仅恢复已有、未禁用的企业管理员。成功审计随凭据变更提交；不存在、禁用、确认不符或事务失败等拒绝结果另以独立事务记录脱敏失败审计。部署宿主的 sudo 规则及运维身份必须在交付环境验收。

## 原模板菜单和企业会话适配

- GET `/enterprise/navigation`：返回当前用户的原模板路由树、兼容原页面的脱敏 `userInfo`、`modules` 仅返回工作流 `workflow` 和 Admin 监控 `admin` 的启用状态。企业管理员读取数据库中的现有菜单。部门管理员仅得到原用户菜单及其上级目录，人员数据限定在授权范围内且只读。前端补首页，人员统一使用“系统管理 → 用户管理”（`/system/user`），详情为 `/system/user/:id`；删除“组织人员”入口及 `/admin/people` 列表、详情路径，不重定向，保留原用户页面的查询参数。
- GET `/enterprise/roles`：仅企业管理员，返回三个固定角色和实际成员数。没有自定义角色或逐项授权入口。
- 原 `/system/user`、`/system/dept` 页面和完整表单保持为主体，查询 DTO 由 templateAdapter 适配；`/system/role` 接入固定角色页面；旧非 GET 接口关闭。原只读人员、部门、角色选项只向企业管理员开放，用于公告、岗位等模板表单。
- 字典、参数、菜单、岗位、公告、客户端、OSS 配置、日志、在线用户和缓存接口沿用原控制器权限校验；统一过滤器先验证企业账号、会话用途、认证版本、闲置及绝对到期，只允许正常企业管理员使用。
- 会话适配只对正常企业管理员提供模板内部 `superadmin` 标记及菜单权限通配符；数据库仍保存一个固定业务角色，不为部门管理员或临时会话赋予此标记。
- 原模板服务继续使用既有日志、防重复提交和参数校验；企业账号、组织写入继续使用企业版本/命令/事务审计合同。
- SSE 通过 Authorization 请求头连接，消息轮询及 SSE 不触发企业活动续期。已移除的代码生成、演示和 Snail AI 接口不再开放。保留的可选模块未启用时，已有菜单仍显示未启用提示。

## 2026-10-08 模板能力恢复补充

- 人员 DTO 增加 `phoneNumber/gender/remark/avatar/avatarUrl/createdAt/posts/postIds`，创建与修改复用原资料字段。岗位必须存在、启用且属于主部门；`postIds:[]` 显式清空。部门 DTO/写入增加 `deptCategory/orderNum/leader/phone/email/status`。
- GET `/people` 增加 `login/name/phoneNumber/beginTime/endTime`；状态 `ENABLED` 同时匹配待设置密码和已启用。GET `/people/export` 返回真实 XLSX，按当前筛选与权限导出，最大 10000 条，超限明确拒绝。
- DELETE `/people/{id}` `{commandId,reason,expectedVersion,confirmationLogin}`：逻辑删除、旧会话失效、账号不复用、保留历史。POST `/people/delete` `{commandId,reason,items:[{id,expectedVersion,confirmationLogin}]}`：1–100 人的原多选删除，一个命令事务；任一冲突或最后管理员保护拒绝则本次多选不删除。
- POST `/people/{id}/unlock` `{commandId,reason,expectedVersion}`：清除该账号连续登录失败等待，不启用已禁用账号或清除来源限流；原 GET 解锁旁路关闭。
- GET/PUT `/profile`：正常会话本人资料；写入带命令和读取版本，只能修改本人姓名、手机、邮箱、性别及头像。POST `/profile/avatar` multipart 图片复用原 OSS 服务，校验 PNG/JPEG、5 MiB、4096×4096；需部署可用 OSS。
- POST `/auth/own-password` `{oldPassword,password,expectedVersion,commandId}`：正常会话自主改密，15–128 字符策略，验证旧密码，旧会话撤销并换发正常会话；普通命令结果只存改密完成元数据，不存密码或令牌。
- 企业成功写入同时产生脱敏 `sys_oper_log`，不复制密码、重置码或请求正文；事务提交后清除原姓名/部门缓存。企业登录结果接入原登录日志。
- 新增部门和员工必须通过 LiteLLM 同步，未通过时失败，业务记录和初始密码都不生效。V074 在既有主体表保留待创建对象的标识摘要，使新的命令号或导入批次可复用同一组标识。首次初始化另存临时密码哈希以核对重试者，完成时清除。网关调用在事务外执行，确认未发送或参数被明确拒绝的步骤允许再次提交，结果未知的步骤只读回原标识。没有后台重发和历史补录。
- 企业、根部门、下级部门、员工初始均不限额。当前预算允许逐层设限、设为零或移除上限，不改其他层、已用金额和周期。模型授权需要另行配置。
- 导入预览不写业务数据。提交按文件顺序逐行重验并独立事务保存。新增行在同步失败时记录该行错误，后续行继续核验，父部门失败不会把子部门挂到根部门。行错误不阻止其他行，每行失败仅回滚该行。文件解析/容量错误拒绝上传，权限撤销或本地存储不可用时停止并保留已成功行。相同批次已完成行跳过，结果可重查；修复失败行需另开批次。更新空选填字段保持旧值，导入不修改角色、密码、状态或岗位。部门父行须先于子行。
- 导入开始前在独立事务中预留公共 `commandId` 及操作者/内容摘要，完成结果仍落在 `enterprise_command`。同编号用于另一批次或另一种操作时，在处理任何行之前拒绝；处理中查询命令结果返回不存在，可按原编号继续提交或查询批次行结果。V006 持久保存预留记录，不包含密码或令牌。
- 人员模板原五列兼容，新下载模板增加可选 `phoneNumber/gender/remark`；不接受角色/密码列。批次结果、错误报告、普通日志不含凭据。

V007 在已初始化旧库补建名为“企业”的根部门，将原顶级部门挂在它下面并重算祖级；仅将尚无部门的首管理员归属到根部门，保留有效成员归属、管理范围和已删除部门历史。迁移与记录同事务提交，重复执行不重复创建；无效树或初始化状态不一致时拒绝迁移。新空库仅增加结构，根部门由 Web 初始化创建。

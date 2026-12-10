# MIG-03 Main 与全部入口迁移记录

日期：2026-10-31。当前实施包为**开发中**；目标与阶段统一见[实施计划](litellm-a04-implementation-plan.md#4-可执行实施包)。实际 Main TaskService 已接入 V3 配置、原登录会话 Key 和 V2 owner/workflow，普通发送、续聊、Goal/steer 及 Git 生成共用该入口；新正常请求不再调用旧签名、登记、领取或轮换链。已接通符合原合同的旧 V1 已闭合线程续聊，保留原归属、历史观察和安全清理。部署 profile 尚未协调切换，真实 Java/LiteLLM/桌面同次联验及工具、压缩、长执行等验收未完成，不能标记 MIG-03 整包通过。下文前三批为各批交付时的历史范围，当前状态以第四批和“下一步”为准。

## 第一批：会话助手通道

[NativeCredentialChannel](../../desktop-app/src/main/taskExecution/NativeCredentialChannel.ts) 复用已有回环认证、HMAC 握手、加密回包、受校验助手资源和秘密排除策略，新增明确的 session 模式。它只绑定企业、员工、登录会话及实际原生线程；安装的是 Main 已接收的 `LITELLM_SESSION_V1` 私有登录交付，不需要 task/generation、领取操作或逐请求签名。受限会话、禁用员工、异主/异会话、期限改变、未就绪或到期 Key 均拒绝；没有替换或续期方法。

每个原生连接保存同一会话 Key 的本机私有副本，重复助手读取仍返回原值。关闭一个连接仅擦除该副本并调用其原有停止回调，没有原生 Key 删除或 Java 撤销调用；其他连接的同一 Key 不受影响。会话原期限与 Key 实际期限分别保存，允许 Key 晚于 Java 会话到期，本机通道在较早期限停止。计时同时受单调时钟约束；较长配置时长按系统定时器最大范围分段安排，不新增刷新任务。

[credential-helper](../../desktop-app/resources/enterprise-native/credential-helper.mjs) 的认证信封保持 V1，session TOKEN 回包增加严格的 V2/`LITELLM_SESSION_V1` 标记，接受原生实际长期限。旧任务/诊断 TOKEN 的 V1 结构和 300 秒约束保留，不能通过只放大旧 TTL 混用新合同。助手资源 SHA-256 同步更新，校验仍在启动前执行。

新增模式是因为旧 claim 合同强制 task/generation 身份，且助手硬拒绝超过 300 秒的凭据；直接扩大旧上限会掩盖未迁移的调用方。复用同一物理通道避免第二套认证服务，没有增加网络端点、数据库表、持久请求状态、模型客户端或后台工作者。原 TaskService 当前仍调用旧模式；停止旧新写和删除无用途旧依赖属于后续协调切换，不能提前宣称完成。

## 第一批：会话线程启动配置

[Java 服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/NativeThreadBootstrapService.java)和[Main 合同](../../desktop-app/src/main/taskExecution/NativeThreadBootstrap.ts)在原 `GET /desktop/ai/native-bootstrap-config` 增加显式 V3。查询仅含 `schemaVersion=3`、`creationOperationId` 和 `clientTaskId` 两个关联号；不登记任务，不接受客户端指定的企业、员工、会话、Key、模型或执行实例证明。真实 Desktop bearer 解析当前账号及会话，在事务外核对活跃登录，再在短事务中复用当前 PG 只读核对和受信网关配置；不创建旧证明、generation、hold、请求登记或发送许可。

回包为 `NATIVE_THREAD_BOOTSTRAP_CONFIG_V3`，固定 `credentialContract=LITELLM_SESSION_V1`、`requestAdmissionProfile=LITELLM_SESSION_ADMISSION_V1`，保留账号/会话来源、Java 原会话到期、网关与原生 provider 配置。配置观察最长 60 秒且不超过原会话，不改变会话或 Key 的期限；`runtimeQualified` 和 `executionAuthorized` 继续为 false。Main 的新合同严格校验结构、原意图归属、期限及既有 HTTPS `/v1` 边界，旧版本不被解释成 V3。

服务端仅在 `enterprise.ai.native-credential.request-admission-profile=LITELLM_SESSION_ADMISSION_V1` 时返回 V3；旧 profile 拒绝 V3，新 profile 拒绝 V1/V2，均不自动回退。本轮没有更改部署默认配置或切换 Main；后续必须协调调用方、Hook 和部署配置。原版本共用输出字段由一个私有函数构建，保留原语义并定向回归；没有新建第二套配置服务。

## 第一批验证与阶段边界

组件定向检查覆盖生产助手进程、24 小时及更长配置时长、超过旧 300 秒的虚拟时间推进、两个到期先后、跨主体拒绝、同会话多通道、单通道关闭和墙钟回拨。实际固定版 app-server 探针使用生产通道/助手、AI-free client 和本地 Responses 夹具；其范围不包含 Java、LiteLLM 原生认证/授权/预算、Renderer 或全部模型入口。

通道新旧模式合计 85 项定向测试通过；新增会话文件恢复后另行复验 18 项通过，与前述 85 项重叠。bootstrap 的 TypeScript 新旧合同合计 69 项通过，Java 控制器及会话服务 10 项单元通过；6 项实际 Java 登录/PG/Redis HTTP 与 2 项旧 bootstrap PG 回归通过，含 V3 归属、原期限、无旧执行状态新增、Web 拒绝、注销拒绝及新旧配置互斥。原生探针在同一 Key、两个模型、两个连接上观察到 5 次本地模型请求，真实间隔超过 300 秒后仍采用原 Key，两个原生进程均正常退出；这不等于单次持续执行超过 300 秒、Goal 全流程或正式模型/预算验收。

Desktop 完整单测为 3829 通过、2 失败、3 跳过；两项失败均为默认 5 秒超时。定向复测其中一项通过，另一项仍超时，临时 30 秒诊断通过；生产和测试配置未放宽，不能改记整套基线通过。完整 lint 为 0 错误、580 条既有警告，node/web 类型检查通过；发布、参考分析和 Codex verifier 脚本分别为 44/10/35 项通过，运行时边界和固定协议检查通过。

最终命令、源码摘要、失败与范围在[结构化结果](../../management/testing/results/litellm-mig03-session-channel-20261031.json)中记录。首次通道/发布测试的 loopback 限制及 Java Mockito 本机附加限制保留，解除对应沙箱限制后按原命令复验；不改测试预期。测试清单命令曾误写新增会话测试文件，已恢复并复验，原有文件未被该命令修改。原 MIG-01/MIG-02 报告保留原范围，不改写成当前新链证据。

本轮 11 个已记录测试容器已独立核对回收，原生探针临时目录已删除；没有修改其他容器。供应商调用和费用增量为零，原累计 CNY1.00 上限不重置。原有暂存区、70 份受保护文件及 MIG-01/MIG-02 证据保持原字节；既有 SQL 迁移和 app-server 源码没有改写。

## 第二批：Main 读取与原生连接（2026-10-31）

[NativeSessionBootstrapReader](../../desktop-app/src/main/taskExecution/NativeSessionBootstrapReader.ts) 只使用已登录 Main 私有会话，先由调用方保存不可变的 V3 原意图，再对固定 Java 配置路径发起一次 GET。它不依赖旧 ExecutionIdentity 的注册/签名或 pending 队列，不创建 Key，不接收外部 URL，不调用模型接口。回包有大小上限、明确版本、账号/会话/原期限校验，过期、异主、旧版本、携带秘密或不允许的重试策略均拒绝；退出/原期限及请求超时会取消读取。错误只保留脱敏检查点，不透出正文、凭据、服务器消息或 Zod 输入。调用方的持久意图回调和当前会话检查尚待接入 TaskService。

[NativeCreation](../../desktop-app/src/main/taskExecution/NativeCreation.ts) 与 [NativeThreadHost](../../desktop-app/src/main/taskExecution/NativeThreadHost.ts) 在原有物理连接、目录及 app-server 客户端内接受显式 V3，不另建模型客户端或连接框架。V3 按原 Java 会话期限建立已实现的 session 通道，完成助手认证及真实 thread/start 或显式 thread/resume 后，只能通过 Main 私有的 consumeSession 安装原登录交付。V3 拒绝旧 claim recipient，未安装 Key 不发送 turn，也不消耗一次执行尝试；一个连接仅安装一次，没有更新期限、替换或续期入口。

V1/V2 的本地日志类型和校验保持原语义，连接读取可按显式版本分流。原生恢复继续检查永久企业/员工/task、原目录配置、最近实际结束位置、工作区、审批、sandbox 和当前空闲状态；新会话配置不将旧观察当成当前授权。冷读取只使用原目录查原生元数据，没有会话 Key 或新的 turn。旧任务恢复、历史未知结果查询与安全清理仍保留；本批没有切换旧新写入口。

新增读取函数是因为旧配置读取强制等待执行实例证明，且只接受 V1/V2。它复用当前 Java 路径和 AuthService 的可信后端 URL 规则，以一个无状态固定路由函数替代对旧证明客户端的依赖；没有增加持久化表、服务端路由、后台任务或通用网络能力。新旧连接共用原 Host，仅将版本化 bootstrap 和凭据安装方式分流，便于 TaskService 完成协调切换后退出旧写依赖。

36 项 Main 读取和 183 项新旧连接/会话通道/bootstrap 定向检查通过；另将旧 Key 定时测试夹具的 200 毫秒期限改为助手握手后签发，修复慢调度时安装前已过期的问题，67 项旧通道回归通过。没有延长生产期限或放宽拒绝条件。固定版 app-server 实测由生产读取组件和 NativeThreadHost/NativeCreation 创建两个真实线程并完成会话 Key 安装；原生协议观察仅有两次 thread/start，没有模型 turn。该探针的 Java 配置/登录/Key 为夹具，意图保存为内存回调，不包含真实 Java、LiteLLM、TaskService、owner/journal 或 Renderer；不能替代本机新链或正式验收。

第二批 Desktop 完整单测为 3904 通过、3 失败、3 跳过，327 个文件中 2 个失败、322 个通过、3 个跳过。完整执行载入的是修正前的定时夹具，该项失败保留，修正后的 67 项复验另记；另外两项仍为第一批已记录的 TaskService 默认 5 秒超时，本批没有修改 TaskService 或这两个用例。按原默认超时定向复测时，三次连续工作流仍超时，Stop 用例通过，不能据此改记完整基线通过。完整 lint 为 0 错误、579 条警告，最终变更文件 lint 无警告；node/web 类型检查通过，发布、参考分析和 Codex verifier 脚本分别为 44/10/35 项通过，运行时边界和固定协议检查通过。

本批完整检查、真实启动探针、源码摘要及保护检查见[第二批结构化结果](../../management/testing/results/litellm-mig03-main-host-20261031.json)。第一批报告保留原字节及范围。当前开发交付为部分完成；新链本机验收和正式验收仍未执行。

## 第三批：既有日志的会话版本（2026-10-31）

[NativeSessionWorkflow](../../desktop-app/src/main/taskExecution/NativeSessionWorkflow.ts) 定义明确的 V2 owner/workflow 元数据；[ThreadOwnerStore](../../desktop-app/src/main/taskExecution/ThreadOwnerStore.ts) 复用原加密页、单一原子索引、串行写入队列和操作 ID 占用文件。旧 V1 对象及读取方法保持原合同；新对象通过显式 `SESSION_V2` 引用读取，旧写入不会丢弃新头，新写入不会丢弃旧记录。旧单文件文档首次新增会话头时迁入已有分段格式，不另建存储服务、表、后台任务或公开文件接口。新旧版本共用永久账号/clientTask/thread 归属及操作 ID 冲突检查；原有 2048 个活跃 owner 技术容量边界保留，没有新增任务次数或累计时间配额。

新结构仅保存输入摘要、原账号/会话/期限及所选模型配置、V3 bootstrap 和真实原生执行事实。创建前必须先保存原配置意图和回包，再保存创建尝试；已知线程和私有安装事实保存后才允许记录 turn 尝试。未知不能改回可执行状态，已经发起的尝试和实际 ID 不得擦除或替换；原连接返回的晚到 ID/终态仍可记下，但不会自动获得闭合或重发资格。Goal 保存首个及最新实际 turn ID，不为每个原生 turn 增加请求登记或发送许可。消息正文、Key、旧证明、generation、领取和服务端闭合回执不进入新合同。

同一永久 owner 每次只保留当前工作流。仅最新已记录实际终态和有界原生活动核对的闭合位置可接收显式新输入，旧工作流与新头在同一次索引提交中归档；按原请求 ID 或 Stop ID 读取，以及最多 32 条的历史分页，均不启动原生执行。提交失败留下的占用不授予执行权；缺失或损坏的历史不能跳过、重建或通过重用原 ID 补发。Stop 明确保存 `localCacheState`，不使用旧 `credentialCleanupState` 冒充共享 Key 撤销。旧 V1 thread 接入新工作流的迁入仍待协调，不用新 owner 改写其永久归属或旧证据。

37 项新日志与 6 项既有加密分页检查通过，覆盖交替新旧写入、冷读取、前置事实、跨版本冲突、未知/晚到响应、Goal、多工作流归档、并发续聊、提交失败和损坏页。完整基线中，两项多工作流文件集成用例触及默认 5 秒；仅这两项显式设置 15 秒等待，最终 43 项按当前源码复验通过，没有更改生产期限、旧 TaskService 用例或全局测试超时。首次定向检查的同步参数断言和未发布占用读取问题已经修正，原始失败输出保留。

本批 Desktop 完整单测为 3938 通过、6 失败、3 跳过，328 个文件中 4 个失败、321 个通过、3 个跳过。完整执行载入的是前述两项新测试修正前的等待时间，失败原样保留；另外四项位于未改动的旧诊断日志、Git 读取和 TaskService 测试。诊断日志用例的“仅一个成功”断言通过，但胜出的 nonce 与它假定的第一个调用不一致；生产队列先等待 realpath，因此调用顺序不能直接证明入队顺序，此处仅记录证据，不改变旧合同。另三项为默认 5 秒超时。四项按原默认超时定向复测后，诊断日志、Git 读取和 Stop 用例通过，三次连续工作流仍超时；完整基线结论仍为失败，不能将定向结果合并为整套通过。完整 lint 为 0 错误、579 条警告，最终变更文件 lint 无警告；node/web 类型检查通过。发布、参考分析和 Codex verifier 脚本分别为 44/10/35 项通过，运行时边界和固定协议检查通过。

真实固定版 app-server 启动探针已改用生产 ThreadOwnerStore：GET 前冷读到原配置意图，thread/start 前保存创建尝试，两个实际线程的 ID 及私有安装事实均冷读一致；停止第一份缓存后，第二个原连接仍能读取线程元数据。探针使用临时 AES 夹具实现 SecretStorage、隔离 Java 登录/配置/Key，不是 OS 钥匙串或真实 Java/LiteLLM。只有两次 thread/start 和一次 thread/read，零 turn/start，不能据此认定模型请求、原生预算、TaskService 或 Renderer 已接通。首次探针误以为活跃头列表有固定顺序，已改按原操作 ID 比较，失败和复验分别保留。

本批检查、启动探针和源码摘要见[第三批结构化结果](../../management/testing/results/litellm-mig03-session-workflow-20261031.json)。前两批报告保持原字节及历史范围。开发仍为部分交付；实际入口接线、新链本机验收和正式验收未完成。

本批没有启动测试容器或供应商调用，费用增量为零；探针已等待原生 Host 关闭并删除自有临时目录，没有另行取得 OS 进程退出审计。原暂存区、70 份受保护文件及前七份报告保持原字节；未改写已应用 SQL、app-server 或 AI-free client 源码。

## 第四批：实际 Main 入口切换（2026-10-31）

[TaskService](../../desktop-app/src/main/taskExecution/TaskService.ts) 已成为 Main 的当前实现。它从 AuthService 的私有登录交付读取同一会话 Key，不向 Renderer 返回秘密；在原生动作前依次保存原意图、V3 配置、创建尝试、实际 thread ID、私有安装事实和 turn 尝试。只有实际终态及原 Host 的有界原生活动核对满足闭合条件，才接受显式新输入。重复请求只读原结果，退出、停止、晚到 ID/终态和冷启动遗留 OPEN 均不会取得重发资格；冷查只核对原线程的已知实际 turn，结果仍保持闭合未确认。

普通发送、续聊、原生 Goal/steer、工作台恢复及 Git 文案生成使用同一 TaskService 和 NativeThreadHost。Goal 记录首个及最新实际 turn，不逐 turn 登记。账户和模型目录网络核对在日志队列外完成，提交时重查原 ID 占用和当前会话，避免一个对话的目录等待阻塞另一对话 Stop。Main 初始化 ExecutionIdentity 时关闭自动注册；仅存量凭据清理和明确的管理员诊断 readiness 可按需建立其原有证明。旧清理的证明归属核对移到持久意图回调前，修正按需注册尚未发生就提前拒绝的问题。当前 TaskService 的旧控制入口只允许原记录查询及凭据清理，拒绝旧 create/prepare/issue 等新写；没有新增模型客户端、模型直连或额外任务配额。

单对话 Stop 先持久保存本地停止意图，再中断该原连接并清除其私有缓存；新快照使用明确的 `SESSION_LOCAL_STOP_V1`/`localCacheState`。工作台和 Git 状态不再将缓存清除显示成共享 Key 撤销，Git 初始生成及接收前取消的占位也不沿用旧清理字段。写盘失败仍撤回本地连接，但不能回报已保存；其它对话继续使用同一登录 Key。会话与 Key 的原期限不变，已有 READY 交付不允许被同会话另一秘密、期限或状态替换。

旧 V1 迁入复用同一永久 owner、原加密页和原子索引：仅当前已接受闭合的原生位置可以成为新会话工作流的显式前驱；索引保留原 V1 页并引用当前 V2 页，原请求占用、归属、原目录及历史合同不被改写。历史分页明确返回跨版本边界，旧 Stop/清理可更新保留的 V1 页，不覆盖新工作流。新增引用是为了让同一原线程继续使用新链，同时保持原未知查询和清理责任，没有另建数据库表、存储服务或后台工作者。

原 TaskService 暂移为 [LegacyTaskService](../../desktop-app/src/main/taskExecution/LegacyTaskService.ts)，当前外层仅将其用于原记录读取、停止及清理；其中已不可从 Main 正常入口到达的旧新写实现尚待 MIG-11 按退出条件裁除。旧 257 项测试明确属于该历史实现，不能作为会话新链验收。保留这段过渡依赖的目的与退出条件仅为历史责任，不作为新正常请求前置。

最终新会话入口 30 项与会话日志 37 项联合检查通过，包含目录阻塞时其它对话仍可保存 Stop；存量 Stop/清理相关 34 项及 Git 取消/页面 28 项定向检查通过。原 V1 已闭合线程迁入、冷读原记录、跨版本分页、旧 Stop 后新头不被覆盖及继续显式续聊的独立用例通过。此前六文件联合检查 198 项、追加故障与管理员诊断检查 37 项的结果另存，数量存在重叠。测试覆盖 Goal/steer 编排、永久归属、未知零补发、同会话交付不可替换、并发续聊和写盘失败；夹具结果不能代替实际原生 Goal、工具或长执行验收。

[当前入口原生探针](../../desktop-app/scripts/verify-enterprise-session-task-service.mjs) 使用生产 TaskService、读取器、加密页存储、助手和固定 app-server，实际完成 6 次 turn/start、6 次隔离 TLS 模型请求和 6 次配置 GET，旧控制调用为零。观察到原线程续聊、另一模型的新对话、仅停止原连接、其它对话继续、Git 真实原输出及归档，并在重建服务后核对原记录和 attach 不补发；321 份本机配置、历史及日志文件中没有私有登录和模型 Key。7 个原生进程已独立核对退出，自有临时目录删除。Java、模型目录和 Responses 为隔离夹具，SecretStorage 为临时 AES 实现，没有实际 LiteLLM、供应商、Renderer 或 OS 钥匙串验收；原累计 CNY1.00 上限不重置，本批费用增量为零。

第四批完整 Desktop 单测为 3974 通过、3 失败、3 跳过，329 个文件中 2 个失败、324 个通过、3 个跳过。失败为旧链三次连续工作流、旧链最新工作流 Stop 和未修改的文件读取用例默认 5 秒超时；原输出保留，不放宽旧测试。该整套执行早于最后的 Git 占位、按需清理接线及目录移出队列修复，最终受影响代码另行定向复验，不合并成整套通过。按原默认超时定向复测后，文件读取通过，两项旧链工作流仍超时。最终完整 lint 为 0 错误、579 条既有警告，20 个变更文件 lint 无警告；node/web 类型、发布 44 项、参考分析 10 项、verifier 35 项、运行时边界与固定协议检查通过。完整检查、失败复测及源码摘要见[第四批结构化结果](../../management/testing/results/litellm-mig03-task-session-20261031.json)。前三批及 MIG-01/MIG-02 报告保持原字节和原范围。

## 下一步

- 协调 Main、Hook、Java 与部署 profile，补同一当前构建的实际 Java/LiteLLM/Main/Renderer 联验；目前尚不能据此确认用户已可在实际环境完成会话新链聊天。
- 补实际原生 Goal/steer、审批/工具后续、压缩/辅助和超过旧 300 秒持续执行；已通过的编排测试与旧通道间隔检查只适用于各自范围。
- 按 MIG-11 退出条件裁除已不可达的旧正常请求、轮换和任务额外限额实现，保留原记录未知查询、诊断组件及必要安全清理，不恢复新正常请求的旧前置。
- 继续后续实施包，分别验证授权原地更新、退出/禁用撤销、人民币费用和预算、实际部署及适用发布门禁。

当前没有已证实需改变业务规则的冲突，也没有要求批准的替换 Key 方案。MIG-03 尚未完成开发交付、新链本机或正式验收。

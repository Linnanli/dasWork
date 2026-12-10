# LiteLLM 原生接入开发记录：2026-10-22

本轮补 L02/L03 的原生分时价格配置，整体计划仍未完成。沿用用户授权的无企业许可证开发测试模式；报告见[机器汇总](../../management/testing/results/litellm-native-off-peak-price-20261022.json)。

## 已交付

- M11 价格输入支持可选分时价格：完整输入/输出/缓存读取 CNY/token 费率、UTC 时段、ISO 星期、来源和零价依据。管理端可以输入并显示这些内容，不做币种转换或费用计算。
- Java 映射到固定 LiteLLM 的 `model_info.off_peak_pricing`，保存完整不可变成本配置，费率或窗口变化均进入新摘要和新价格版本。恢复重建原配置，同编号改内容继续拒绝。
- 原固定单价合同、成本摘要和规格序列化保持兼容；没有修改已冻结 V001–V009，也不需要新增数据库表或迁移。
- 模型配置回读核对分时声明，有效成本采样核对完整嵌套数值；发现额外或漂移的价格不能冒充原配置。

## 验证

- 最终 Java：40 项单元测试、4 项 PG/原生集成测试通过。包括固定源码身份、原版 Organization 无许可仍返回 403、两个价格部署并存、分时配置有效成本回读、目录重载、服务重启及删除后不复活。
- 此前另有 86 项价格注册 PG 集成测试通过；该轮在修正原生字段位置之前执行，记录独立保留，不冒充最终源码下再次跑完这 86 项。
- 原生首次定向集成 4 项中 1 项失败：将分时声明放进 `litellm_params`，配置回读存在，但原生成本未采用。根据固定源码改为 `model_info.off_peak_pricing` 后，最终上述定向验证通过；没有改原生算法或放宽匹配断言。
- Chromium：空来源拒绝、固定价输入、分时价输入共 3 项通过，覆盖十进制原文、零价依据、缺窗口拒绝、409 重读和不确定结果的同编号同内容重试。使用真实 Java/PG/Redis 和构建后的页面；价格注册响应明确为测试夹具，不代表浏览器完成真实原生注册。
- 管理端应用/测试类型检查、oxlint 和生产构建通过。首个构建调用因 `max` 不在子命令 PATH 中失败，改用已安装工具的明确路径后通过，未修改依赖。
- `git diff --check` 通过，V001–V009 与 HEAD 逐字节相同。浏览器资源及本轮原生测试容器清理完成。未改 Desktop、AI-free client 或 app-server，未运行与本轮无关的完整桌面回归。

## 仍未完成

原生 UTC/星期窗口不能表达中国法定节假日和调休例外；供应商采用这些规则时，不能把固定星期配置认定为完整计费。其他适用费项、真实人民币收费、完整服务采用、预算执行及在线检查的真实就绪来源仍需完成。`currencyEvidence/freezeState=UNVERIFIED` 与真实前置 `BLOCKED` 保留，不凭配置写入或本轮测试授生产资格。

本轮供应商请求 0 次，新增费用 CNY 0；历史累计费用未重新核算，不重置原累计 CNY 1.00 上限。未部署、暂存或提交。

## 停滞核对与执行器状态修正

推进中长期停留在组件开发和局部验证，尚未跑通管理员检查到业务激活的完整流程。核对时发现预检无条件返回 `CHECK_EXECUTOR_NOT_CONNECTED`，但持久 worker 和原生检查 handler 已实现；预算、成本、配置采用及当前桌面套件就绪仍有实际缺口，不能把这些原因混作“执行器未接入”。

已将执行器判断接到实际 Spring worker：调度器已启动、尚未关闭且恰好存在一个对应后端/操作的 handler 才算本机可派发。未启动、关闭、缺少或重复注册继续阻断。预检总状态根据阻断列表生成；其余未闭合条件保留，因此本轮没有使在线检查变为可用，也不授予生产资格。页面提示同步改为“检查执行器尚未就绪”。

定向 Java 验证 32 项通过，包括 Spring 自动接线/关闭、调度状态、handler 冲突、预检仍保留其他阻断、原检查命令与 handler 行为。命令在 `management/backend` 执行：

```sh
./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am -Dtest=AiOperationWorkerTest,NativeModelDiagnosticPreflightServiceTest,NativeModelCheckCommandServiceTest,NativeModelCheckHandlerTest -Dsurefire.failIfNoSpecifiedTests=false test
```

首次沙箱内执行因 Mockito 无法挂载 JVM agent 而失败，原日志保留于 `/tmp/litellm-a04-preflight-executor.log`；获准在沙箱外运行后，上述 32 项全部通过，最终日志为 `/tmp/litellm-a04-preflight-executor-final.log`。这轮未验证真实 Main/Java/网关整链、预算执行或供应商收费，未修改 Desktop、app-server 或数据库迁移；新增付费调用和费用仍为零。

## 业务激活命令与管理端入口

停滞的主要原因是此前按组件推进、反复局部验证，没有优先闭合“真实检查 → 业务资格 → 激活 → 员工调用”。本轮补齐 L15 的激活工作流，并继续明确保留真实资格缺口；无企业许可证不影响这部分开发测试。

- 新增带原生版本头的激活 API、`MODEL_ACTIVATE` 持久操作、worker 和 V012 迁移。受理固定原检查、映射、价格、凭据、组织及控制版本；执行与提交均重新核对，业务指针、版本、策略事件和成功回执在同一事务提交。
- 同一编号同一内容查回原受理结果；并发切换只能保留一个待处理操作。候选变化、失权、停用或资格变化进入明确恢复状态，取消不切换。待处理激活纳入退役依赖，不能提前删除目标映射。
- 管理端从功能检查报告进入激活预览，展示服务端阻断；丢失受理回执时只能查询原结果或显式重试原编号与原内容。激活本身不新增授权或默认模型。
- 未接入生产 `AiModelQualification` 实现，当前真实预览仍返回 `QUALIFICATION_NOT_CONNECTED`。测试中的正向资格为隔离夹具，不能据此称模型已上线；费用、成本/凭据采用、诊断预算、当前 Main 就绪和完整在线诊断仍待真实来源与联验。L14/L15/L19 和整体计划继续保持未完成。

验证结果见[机器汇总](../../management/testing/results/litellm-native-business-activation-20261022.json)：

- 激活集成测试 12 项和版本头路由测试 1 项最终通过；另有当前迁移基线 7 项、操作恢复 12 项、检查意图 2 项、模型授权 8 项、退役不变量 4 项通过。上述是分组验证的结果，不代表一次整组命令全部成功。
- 最后一轮组合回归先出现 1 处测试断言错误：默认模型不存在时用 `queryForObject` 读取空结果。改为检查记录数为零后，重跑激活 12 项及路由 1 项全部通过；其余已通过分组没有重复执行。前期联调还修正了 outbox 状态/列名和控制事件约束，保留失败日志。
- V011→V012 的失败回滚、重试/重复安装及新安装通过；数据库验证脚本也通过未知历史/校验和拒绝、事务回滚和重试。冻结 V001–V009 与 HEAD 逐字节相同。
- Chromium 激活测试 1 项通过，覆盖缺资格阻断、预览、丢回执查原结果及同编号同内容重试。使用真实 Java/PG/Redis 和构建后的管理端；检查、资格、激活及 operation 响应明确使用夹具，数据库未产生实际激活，不冒充原生端到端成功。
- 管理端应用/测试类型检查、oxlint、生产构建和 `git diff --check` 通过。签名结果接收测试在共用夹具提取后 6 项通过；未改 Desktop、AI-free client 或 app-server，未重复完整桌面回归。

本轮付费模型调用 0 次，新增费用 CNY 0；不重置历史累计 CNY 1.00 上限。未部署、暂存或提交。

## 原检查业务绑定与失效

继续核对 L14 时发现，原检查意图没有冻结 Provider/模型停用代次和凭据版本，激活也未比较原检查与候选的原生部署编号。Provider 停用后再启用或报告来自另一部署时，仅凭模型/价格和功能通过不能复用原报告。

- 新增 V013，由原检查事务读取真实业务表生成不可变绑定：模型、映射、价格、配置摘要、Provider/配置、凭据版本及 Provider/模型停用代次。不接受调用者自行提供快照，不回填历史报告的缺失信息。
- worker 观察、签发 Key/发送占用及激活意图/回执均重新核对；激活同时比较原生部署和成本摘要。停用再启用后旧报告不能继续发起调用或激活；原报告及历史空绑定仍能查询。
- 管理端功能报告展示绑定匹配、已变化或无法核对。绑定匹配仅说明原身份一致，不能代替生产资格。历史和变更报告需要重新检查。
- 原激活正向测试曾使用不同部署编号，现已改为绑定原报告部署；签名发送测试的旧夹具没有绑定、凭据引用及启用状态，被新校验拒绝后补齐测试前提，没有放宽生产校验。

生产 `AiModelQualification` 实现、费用/人民币来源、配置实际采用、诊断预算和当前 Main 套件就绪仍未接通。本轮只补齐真实资格判定所需的原报告身份及失效条件，L14/L15 和完整计划继续保持未完成。无企业许可证不影响这些开发测试，也不把模拟许可作为正式企业验收。此轮新增付费调用 0 次、费用 CNY 0，历史累计上限保持 CNY 1.00；未部署、暂存或提交。

验证结果见[原检查绑定机器汇总](../../management/testing/results/litellm-native-check-business-binding-20261022.json)：

- 最终分组结果为激活集成 19 项、迁移基线 8 项、检查意图 2 项及路由单元 1 项通过。组合运行时检查意图夹具缺少新绑定产生 1 项错误；修正夹具后仅重跑检查意图 2 项及路由 1 项，均通过，不将组合失败日志改写为整组成功。
- 本轮较早版本另有 handler 单元 10 项、报告接收 6 项和清理 worker 6 项通过；这些结果保留各自执行时的源码范围，不替代最终 Key/发送校验验证。
- V012→V013 升级、故障整体回滚、重试/重复安装及历史空绑定保持为空通过；数据库脚本的新装、历史/校验和/未知对象拒绝、事务回滚和重试通过。V001–V009 与 HEAD 逐字节一致。
- Chromium 1 项通过，覆盖当前绑定和变化后的页面显示、原编号查回/重试及只读刷新。使用真实 Java/PG/Redis 和构建后的页面，检查/前置/报告响应明确为夹具；数据库 operation 数量保持零，不冒充真实诊断或激活。
- 管理端应用/测试类型检查、oxlint、生产构建、文档链接和 `git diff --check` 通过。本轮未修改 Desktop、AI-free client 或 app-server，未重复完整桌面回归。

## 诊断预算前置的真实读取来源

预检此前无条件返回 `NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED`，而独立诊断主体解析器已经读取企业及祖先部门预算。本轮将这条来源接入前置判定，并补齐原读取缺少的周期、调整版本和时效校验。整体计划仍未完成，验证范围见[预算来源机器汇总](../../management/testing/results/litellm-native-diagnostic-budget-source-20261022.json)。

- 读取原生 Organization 和全部祖先部门 Tag/Budget，核对主体、原生编号、预算编号、企业正额度及当前上海自然月重置边界；部门可沿用原生不设限状态。过期、未来或错误周期读数均拒绝，整批读取后再次检查时效。
- 读取每层业务预算控制版本及调整操作。未决或无法核实的调整继续拒绝；原生读取前后及原命令事务中重核业务来源，不能在预算变更期间复用旧前置。
- 预算路径摘要升级为 V2，包含各层控制身份、版本及操作引用。复用现有摘要字段，不修改数据库迁移；历史摘要不自动升级，原操作仍可查询和清理，不能借旧摘要重新签发 Key。
- 完整来源核对通过时仅移除预算“未接入”原因；已配置来源读取失败时返回预算“未核验”。凭据采用、完整服务集合、部署采用、CNY/成本冻结及当前 Main 套件就绪仍分别阻断。Java 不计算费用、预占金额或可用余额。
- 补充独立诊断主体配置说明和无密钥示例；没有修改部署配置或 `.env.local`，没有触发推理或写入原生预算。

最终验证为同一组 Maven `verify`：49 项单元测试、3 项 PostgreSQL 集成测试通过。单元测试包括预检 13 项、原检查命令 6 项、管理配置 3 项、原生适配器格式 26 项和预算解析器 1 项。集成测试包括原检查意图 2 项及预算路径 1 项，后者使用真实迁移/主体/预算控制表和明确的原生适配器回读夹具，验证全部祖先读取及中途控制版本变化拒绝；不代表有效企业许可下的原生预算执行。适配器格式测试同样使用本地 TLS/响应夹具，不冒充真实企业网关。

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests \
  -pl ruoyi-admin -am \
  -Dtest=NativeDiagnosticSubjectResolverTest,NativeModelDiagnosticPreflightServiceTest,NativeModelCheckCommandServiceTest,NativeManagementConfigurationTest,NativeV1AdminAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  "-Dit.test=NativeSubjectIT#diagnosticBudgetPathUsesEveryCurrentControlAndRefusesChangesDuringNativeReads,NativeModelCheckIntentIT" \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

命令在 `management/backend` 执行，最终日志 `/tmp/litellm-a04-diagnostic-budget-verified.log`。首次编译因测试 Mockito 匹配器命中 `JdbcTemplate.queryForList` 两个重载而失败，改为 `anyString()` 后通过；失败日志 `/tmp/litellm-a04-diagnostic-budget-source.log` 保留，没有放宽生产校验。较早的 23 项单元/1 项集成测试仅为当时版本证据，以最终 49/3 结果为准。管理端提示改动的本地 oxlint 通过；没有重复完整前端构建、类型检查或浏览器回归，也未改 Desktop、AI-free client 或 app-server。

后续资格来源核对发现，生产 `AiModelQualification` 仍无实现；V009 还明确要求现有 `MANAGEMENT_CHANNEL_SAMPLE` 的 `currencyEvidence/freezeState` 保持 `UNVERIFIED`。因此不能把已有功能报告或配置匹配直接当作“模型可上线”，也不能只删除固定阻断来宣称接通。仍需接入真实成本/CNY/采用事实、当前 Main 就绪、清理及未决费用核清来源，再完成诊断到激活、员工调用的整链；企业许可证缺失仅影响正式企业预算验收，不阻止这些开发测试。

本轮付费模型调用 0 次，新增费用 CNY 0；不重置历史累计 CNY 1.00 上限。`git diff --check`、文档链接检查通过，冻结 V001–V009 与 HEAD 逐字节一致；本轮无数据库迁移变更，未重复迁移验证脚本。未部署、暂存或提交。

## 当前 Main 的短时诊断就绪来源

继续消除没有真实判定来源的固定阻断：已有 Main runner，但 Java 无法判断当前管理员是否有可启动诊断的桌面。本轮接通 Main 签名观察、Java 接收、预检和原检查事务的来源重核。机器结果见[就绪来源报告](../../management/testing/results/litellm-native-diagnostic-readiness-source-20261022.json)。这一步没有使完整在线预检或生产资格通过。

- Main 在管理员工作台初始化完成后，核对私有存储、固定凭据 helper 和实际共享 app-server 版本/initialize 握手，每 20 秒尝试上报一次；探测限时 8 秒，不并行重入，不创建 turn 或调用供应商。失败报告不可用；停用、换号或退出后不再发布旧账户结果，上报失败不影响普通聊天。
- 复用原 Main Ed25519 身份和受控桌面请求通道。Java 严格核对固定字段、签名、当前管理员/正常桌面会话、执行实例和时效。V014 只追加最长 60 秒的观察，拒绝旧序号、过期或撤销来源；同记录重试不续期，后来的 UNAVAILABLE 不能被旧 READY 重试覆盖。
- Web 预检只使用同一管理员的有效观察，原检查提交事务重核原记录及业务来源。原命令回执查询继续优先返回，不因当前桌面变化重复创建操作或 Key。刷新得到等值会话对象仍可上报，token 或账户变化停止旧发布器。
- 来源仅表示最近一次 Main 可启动探测，不代表持续在线、完整 suite 通过、实际供应商结果或独立设备/OS 证明。生产信任范围仍是 `TRUSTED_MAIN_V1`；没有新建 Renderer 接口、独立模型 client 或改动 app-server。现有成本样本的 `UNVERIFIED`、凭据/全部服务/部署采用及完整预算执行阻断继续保留。

最终后端定向 `verify` 通过 28 项单元测试及 6 项 PostgreSQL 集成测试：就绪接收 3、跨语言签名向量 1、预检 14、原结果路由 3、检查命令 7；集成覆盖原检查意图 2、签名就绪来源 4。集成使用真实 PG、会话/执行证明及真实 Ed25519 签名，Main 探测输入明确为测试夹具，不冒充桌面到 Java 的同次端到端运行。

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests \
  -pl ruoyi-admin -am \
  -Dtest=NativeModelDiagnosticPreflightServiceTest,NativeModelCheckCommandServiceTest,DesktopNativeDiagnosticReadinessControllerTest,NativeDiagnosticReadinessObservationTest,DesktopNativeDiagnosticResultControllerTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeDiagnosticReadinessIT,NativeModelCheckIntentIT \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

命令在 `management/backend` 执行，日志 `/tmp/litellm-a04-diagnostic-readiness-java-verified.log`。较早同一 V014 SQL 的迁移分组通过基线 9 项及就绪 4 项，覆盖 V013→V014 失败回滚、重试/重复安装和不自动生成业务权限；该分组保留当时源码快照，不合并成最终一次全组成功。数据库验证脚本新装、重复、历史/校验和/未知对象拒绝与故障重试通过；冻结 V001–V009 与 HEAD 逐字节一致。

桌面完整 `npm test` 最终退出 0：Vitest 3666 项通过、3 项按配置跳过；后续发布合同 44、参考分析脚本 10、Codex 校验脚本 35 项通过。最终就绪定向测试另有 7 项通过，包含等值会话刷新、账户变化、超时不重入、签名/回执及与 Java 相同的 payload 摘要。完整回归与最后会话辅助函数修正的执行时段重叠，因此最新实现以定向 7 项及最终类型/lint 检查补证，不宣称又重跑一次完整桌面套件。

桌面类型检查通过；完整 lint 无错误、582 条已有警告，最终四个修改文件定向 lint 无输出并退出 0。架构边界与固定 app-server 协议一致性检查通过；固定 `0.158.0-alpha.2.1` 的真实进程 initialize、模型目录和临时线程合同通过，没有创建推理 turn。管理端仅改中文原因提示，本地 oxlint 通过，未重复完整管理端构建、类型检查或浏览器回归。AI-free client 源码未改；完整桌面 pretest 的 client build 通过，未另跑 client QA。

保留失败及修正过程：

- 首个桌面定向用例因原生 `AbortSignal.timeout` 不随 Vitest 假时钟推进而失败；仅修正测试时间源，生产超时约束保留。
- 首次完整桌面回归在沙箱内遇到 Unix socket `EPERM`，独立 socket 探针复现；核实属于本任务后停止该轮，退出 143，不计为通过。允许本地 socket 的环境重跑上述完整套件成功，最终日志 `/tmp/litellm-a04-diagnostic-readiness-desktop-authorized.log`。
- 后端组合验证的旧迁移数量断言仍为 13，未知迁移夹具又使用新增的 V014；更新新装计数至 14、将未知版本改为 V999 后，最终 28/6 和数据库脚本通过。原 V013 连续前缀测试仍保持 13，未放宽生产历史核验。

当前仍缺可靠的成本/CNY、凭据及完整部署采用、费用核清和生产 `AiModelQualification` 来源，之后才能完成真实诊断→资格→激活→员工同次调用。无许可证仅阻断正式企业预算验收，开发测试继续；不会通过删除阻断或把 `MANAGEMENT_CHANNEL_SAMPLE` 改成已核验来授资格。

## 声明进程的原凭据内容核对

继续补齐 L04/L12 的真实来源。先前 Router 观察只能确认模型行元数据，无法确认进程加载的凭据内容；本轮增加独立私有核对，整体计划继续未完成。结果见[凭据采用来源报告](../../management/testing/results/litellm-native-credential-adoption-source-20261022.json)。

- 新增 `:credential-adoption` 私有进程读通道，沿用 master Key、证书 pin、原进程 challenge 和正文/期限限制。核对未 block 的唯一 DB Router 行及原凭据引用后，调用固定 LiteLLM 的 `load_credentials_from_list`，用原意图和专用历史密钥计算内容 HMAC；Java 不发送期望 hash，不接收 api_key。直接覆盖、缺失凭据/密钥、进程变化及观察期间停流均不通过。
- 验证密钥通过 `DASWORK_NATIVE_CONTENT_PROOF_FILE` 启动加载，格式、权限和轮换要求见[运行说明](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/README.md)。它与 Java 已有专用内容密钥对应，未新增 Provider 秘密持久层。未配置时保留未核验；本轮未替实际部署配置密钥，未部署新镜像。
- Java 从真实模型凭据引用读取原写入意图，要求原生 ACK、配置一致、Provider 启用且无取消/关闭。逐声明进程比较原内容 HMAC，网络后和原检查受理事务内重核原意图、印章及发送权威；纯查询回读推进日志版本不使原内容失效。公共页面仅增加声明进程凭据已核对状态，不暴露 HMAC 或原密钥标识。
- 仅在全部声明通道核对成功时移除 `NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED`，完整服务集合、成本/CNY、费用核清及生产 `AiModelQualification` 仍未接通。不能据此关闭 L04/L12/L14，不能称生产凭据已资格通过，也不能拼成同一次真实员工正向链。

验证结果：

- 固定 LiteLLM 镜像 `daswork/litellm-native-runtime:246c0e12-cost-replay-v1` 只读挂载当前策略、断网运行，99 项通过。包括 Java 既有独立二进制向量与 Python 同值、精确 Unicode/空白、历史密钥、实际 Router/凭据加载器、私有文件限制、错误引用/内容及停流并发；没有供应商推理。日志 `/tmp/litellm-a04-credential-adoption-native.log`。
- Java 定向单元/TLS 49 项、真实 PostgreSQL 2 项通过。首次 TLS 测试将转换得到的 Long Map 与 JSON 解析的 Integer Map 直接比较，导致夹具断连；改为按协议 JSON 比较，同时保留数值类型断言，原 49 项及两项 PG 最终通过。日志 `/tmp/litellm-a04-credential-adoption-java.log`（失败）及 `/tmp/litellm-a04-credential-adoption-java-verified.log`（通过）。未把 HTTP 夹具当作真实网关整链。
- 当前前端改动的本地 oxlint、测试类型和应用类型检查通过。pnpm 入口曾两分钟无输出，核实并终止本轮进程后直接调用仓库已安装的同一工具通过；无输出的终止轮次不记为通过。未重复完整桌面回归；本轮无桌面行为改动。实际镜像完整联验夹具已要求包含新增 credential.py 的八个策略模块，本轮未重建/运行该完整镜像联验。

本轮没有新增 SQL 迁移，没有修改冻结 V001–V009。新增付费调用 0 次、费用 CNY 0；历史累计 CNY 1.00 上限保持，未部署、暂存或提交。下一步仍是成本/CNY、完整服务范围及生产资格来源与在线诊断闭合，不再重复已通过的局部检查来代替整链进展。

此轮付费模型调用 0 次、新增费用 CNY 0，不重新核算或重置历史累计 CNY 1.00 上限。临时数据库由测试回收；没有修改部署配置或 `.env.local`，未部署、暂存或提交。`git diff --check` 与修改文档的本地链接核对通过。

## 声明进程的实际加载价格核对

继续补齐 L03/L04 的来源，整体计划仍未完成。先前的管理通道采样无法确认同一个服务进程；本轮新增实际价格核对，并保留独立的结算币种、价格保持、完整服务范围及生产资格要求。结果见[成本来源报告](../../management/testing/results/litellm-native-process-cost-source-20261022.json)。

- 私有 `:cost-adoption` 请求沿用 master 认证、证书 pin、新 challenge 和原进程身份；不提交期望价格。在原生模型 reconcile 锁内读取实际 `litellm.model_cost[deploymentId]`，核对 Router/成本表中的原模型、凭据及价格元数据，目录必须强制本地且前后不变。读取不调用模型、不计算费用，也不返回凭据或原始参数。
- Java 保留 JSON 小数精度，通过固定成本 schema 拒绝未知收费项，再将完整实际价格与数据库不可变版本快照比较。额外费用、价格变化、进程变化、缺少通道均拒绝；不会退回 Router 元数据后宣称价格已采用。价格目录不符合固定版本时返回成本未核验原因。
- 所有声明通道通过后，预检显示实际加载价格或完整声明配置已核对；网络读取后及原检查提交事务内重核价格来源。仅移除旧采样的缺失/价格不符等阻断，`NATIVE_CNY_SOURCE_UNVERIFIED`、`NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED`、完整范围及生产资格仍分别保留。未修改 V009 原采样的 `UNVERIFIED`，没有新增 Java 计价算法、汇率服务或金额账本。
- 页面只显示核对状态，不回传原凭据印章或内部成本读回包。未新增部署配置或生产放行开关；当前运行镜像未重建，整链资格未通过。

验证使用固定断网 LiteLLM 镜像并只读挂载当前策略，104 项通过，含真实 Router 成本登记、价格变化/未知费用、当前应用入口及原生成本目录的联接断言。Java 定向 59 项单元/TLS 和 3 项真实 PostgreSQL 集成通过；后端 TLS 响应仍是明确夹具，不拼接成 Java 到真实网关的同次完整运行。前端修改文件 oxlint 和应用类型检查通过。当前策略仍为八个模块；未重复完整 Desktop、浏览器或新镜像联验。

本轮没有新增 SQL 迁移，冻结 V001–V009 未改。新增付费调用 0 次、费用 CNY 0；历史累计 CNY 1.00 上限不重置。下一项仍需将可靠的 CNY/跨重启价格保持、完整服务范围及原生费用状态接入生产资格，再验证检查、激活和员工调用的完整开发测试链路；组件通过不能关闭这些工作。

## 所选报告的生产资格判定与激活回执追溯

新增 `NativeModelQualificationService`，在本地事务内核对原检查的完整业务绑定、签名报告内容摘要、当前配置/成本/部署、Provider 与原凭据、映射/价格完整性、退役状态及报告结束后的最新 Key 缺失观察。激活显式传入所选 checkId，不能由资格实现另选报告；员工模型策略则通过最新实际激活回执找到原检查，不以任意较新功能报告授予资格。活动模型版本和业务控制版本在激活时正常递增，不将其误判为原报告失效。

独立成本、完整服务范围、原报告费用三类本地来源必须分别唯一、可核对，并绑定原报告摘要及原成本身份；缺失、重复、异常或串用报告均受阻。当前这些真实来源尚未全部建设，生产环境仍不会仅凭功能 `PASSED` 取得资格。集成测试中的三类通过结果是显式权威夹具，验证真实命令/worker/CAS/回执和员工策略接线，不代表真实 LiteLLM 资格验收。

报告详情改为返回当前生产资格与具体受阻原因，页面显示对应中文；原签名报告、供应商停止未知及费用观察状态分别保留。详情查询不发送推理或网关请求，没有新增计价算法、许可证绕过或生产放行配置。

验证见[资格接线报告](../../management/testing/results/litellm-native-qualification-wiring-20261022.json)：8 项单元测试、34 项 PostgreSQL 集成测试、2 项 Chromium 响应夹具通过，管理端应用/测试类型检查、修改文件 oxlint 及生产构建通过。浏览器使用当前 Java 构建、真实 PG/Redis 与构建后的页面；资格结果和原生前置响应明确为夹具。首次编译的两处导入错误已修正；首次集成的 7 项错误来自前置夹具遗漏原 Key claim，补齐显式原始 claim 后重跑全部目标用例通过，未放宽生产外键或检查条件。浏览器夹具迁移清单同步包含已有 V014。

本轮没有新增 SQL 迁移、修改冻结 V001–V009 或 app-server，也没有修改 Desktop 推理路径。新增付费调用 0 次、费用 CNY 0，历史累计 CNY 1.00 上限保持；未部署、暂存或提交。L14 的实际来源和整链尚未完成，后续应补对应真实来源，不把本轮夹具接线通过当作生产资格。

## 原检查费用观察与 FEES 来源

本轮补齐“原生费用查回后没有保留为资格来源”的接线。机器结果见[费用来源报告](../../management/testing/results/litellm-native-diagnostic-fee-source-20261022.json)。费用只由现有受权查询读取 LiteLLM `/spend/logs/v2`，没有新增模型请求、金额计算、汇总或结算账本。

- V015 只追加原报告、调用占用、Key、部署、成本摘要、业务绑定及固定管理通道一致的费用观察；原报告提交前的查询仍只作即时显示。每次提交重新核对管理员及原会话；新缺失、失败或身份不符使旧成功失效，较旧查询延迟写入不能覆盖较新观察。
- 真实 FEES 判定要求原套件的 7 项调用全部有成功费用，且读回发生在原报告及最新 Key 清理观察之后。明确的零费用保留为已知零，不把缺失当零；重复请求冒充另一项调用、篡改原报告、换通道、失效会话和修改旧观察均不能授予该来源。
- 该来源只证明原生调用费用已观察到；币种仍为 `UNVERIFIED`、供应商最终结算仍为 `UNKNOWN`。COST 与 SERVING_FLEET 来源仍分别受阻，功能签名报告不改写，模型不会因此取得生产资格。
- 原生 HTTP/TLS 响应、既有 Main 结果、模型/凭据与通道均为明确的开发夹具；PostgreSQL 迁移、费用追加、约束、生产 FEES 判定和 Spring 接线使用真实实现。没有 Java 到真实 LiteLLM 的本次收费样本，也未完成检查/激活/员工同次整链。

V001–V014 保持原文件；只新增 V015。首次集成验证暴露 PostgreSQL 对 `{1,256}` 正则重复计数的兼容问题，已改为显式长度约束和字符白名单，保留失败记录。前端产品代码没有变化，仅更新测试环境的迁移清单。付费请求及新增费用为零，原累计 CNY 1.00 上限不变；未部署、暂存或提交。

本轮最终定向验证通过：32 项 Java 单元、36 项 PostgreSQL/后端接口集成测试；前端测试 TypeScript 与改动夹具 lint 通过。新装与 V014→V015 失败回滚/重试/重复执行通过，16 个两轮测试容器均已回收。未改动前端产品或 Desktop，本轮不重复其既有完整构建和浏览器验证。

## Java与真实原生进程的配置联验

本轮把此前分开的 Java 响应夹具与 Python 原生观察连成同一条实际配置通道。结果见[真实配置联验报告](../../management/testing/results/litellm-native-process-configuration-20261022.json)。`NativeProcessConfigurationIT` 通过真实证书和 pin 连接当前策略镜像、实际 LiteLLM/Prisma 与独立 PostgreSQL；不使用企业许可替身，不调用推理。

- Java 原生适配器实际创建命名凭据及两个独立 deployment/价格版本，从同一进程读回完整实际价格和原意图 HMAC；两版本不同且均精确匹配各自配置。
- 原生 `POST /reload/model_cost_map` 后逐版比较，随后保留原生数据库、证书、地址与盐值重启进程；新进程 UUID 改变，原进程身份拒绝，两个价格版本及凭据 HMAC 均保持一致。删除第一版后其 Router 采用为空，第二版价格不变。两次查询原生 SpendLogs 均为零。
- 真实联验发现项目入口没有开放既有原生重载 API；现已精确开放该 POST，仅私有 master 可达，原生认证/管理员角色检查继续运行，停流后拒绝。方法、尾斜杠、子路径、缺失/错误/重复认证及停流约束由策略测试覆盖；没有重写原生重载补丁。无许可证的 Organization API 仍返回 403。
- 实际加载模块与仓库当前八个 Python 模块逐文件摘要相同，原生 runtime 安装清单核验通过。费率、凭据及业务模型身份是明确的虚构测试值，供应商地址为 `.invalid`；Java 测试网络允许宿主机直连，不宣称断网。策略单元使用同一镜像的独立断网容器。

最终通过 105 项策略测试、15 项 Java 单元及 1 项实际配置联验；Java 最终日志 `/tmp/litellm-a04-native-configuration-java-owner.log`，策略最终日志 `/tmp/litellm-a04-native-configuration-python-final.log`。失败过程保留：初次内部网络无法发布宿主端口；之后文件复制保留宿主 UID，严格验证密钥加载拒绝。测试改为不暴露 PG 端口、原生仅绑定本机 HTTPS，并以 root/0600 临时文件传入验证密钥，没有放宽生产文件检查。首次策略并行运行的 1.2 秒期限测试未发送请求即到期，最终分开运行原 105 项全部通过，生产期限和用例断言均未修改。

从仓库根目录离线构建独立测试 tag，核实基础 ID 后再构建，不覆盖正式部署：

```sh
docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}'
# 基础 ID：sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12
docker build --pull=false --network=none \
  -t daswork/litellm-native-policy:246c0e12-configuration-v1 \
  management/litellm-runtime/native-policy-v1
docker image inspect daswork/litellm-native-policy:246c0e12-configuration-v1 --format '{{.Id}}'
# 本轮实际 ID：sha256:e12d15ef1bf4a34160b4d83d94b5d759b0a1796ef04f26e6bb61bb78dbd2f3a3
```

在 `management/backend` 执行；重新构建后须使用实际检查到的 ID，测试会核对运行容器及源码摘要：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests \
  -pl ruoyi-admin -am -Dtest=NativeProcessApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeProcessConfigurationIT \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.configuration=true \
  -Ddaswork.native.configuration-image=daswork/litellm-native-policy:246c0e12-configuration-v1 \
  -Ddaswork.native.configuration-image-id=sha256:e12d15ef1bf4a34160b4d83d94b5d759b0a1796ef04f26e6bb61bb78dbd2f3a3 verify
```

本轮 12 个 Java 测试容器及策略测试容器均已回收，V001–V015 未改，无新增迁移或 Desktop/管理端界面改动。新增付费调用与费用为零，原累计 CNY 1.00 上限不变；未部署、暂存或提交。实际国内模型的完整人民币费率/日历、迟到费用身份、完整服务范围、生产资格和检查→激活→员工同次整链仍待完成，不能把本次单进程配置联验视为计划完成。

## 人员有效模型与当前预算只读接线

本轮推进 L20，结果见[人员查询报告](../../management/testing/results/litellm-native-person-ai-read-20261022.json)。人员详情的“有效模型与预算”从占位提示改为两个独立的真实只读查询；历史使用统计仍为未接入，整体计划未完成。

- 新增 `GET /enterprise/people/{id}/models`，要求唯一原生合同头，不接受额外筛选或写入。复用生产 D01/业务资格计算，在组织锁内重核当前 Web 管理员及人员范围，返回有效模型、继承路径、版本与读取时间。不返回全量拒绝目录、其他主体的授权集合或 Provider 配置；无权上级的 ID、名称、模式和版本隐藏。人员 DTO 的 `models.state=QUERY_AVAILABLE` 只说明查询可用，不等于有模型可用。
- 当前预算复用原有查询服务及逐层展示，保留原生绑定、周期、同步、来源和未知值。部门管理员仍看不到员工整体 User.spend 或越权祖先金额。没有增加推理、预算写入、汇率换算、金额计算或账本。
- 查询按人员和当前身份代次隔离；模型或预算任一来源确认失权/人员不可见即清除整份详情及编辑/凭据弹窗。临时读取失败保留原模型读取时间并明确标旧；响应串用另一人员时清除模型结果。真实调岗后的预算读取 404 已由浏览器验证整份清值。
- 正向模型资格在 Java 授权算术测试中使用显式资格夹具，页面正向结果使用显式响应夹具。真实 Java/PG/Redis 的人员查询验证空的有效模型结果、未知预算来源、权限和只读行为；不宣称真实资格模型或原生人民币金额已通过。

后端最终 1 项接口单元、10 项 D01 PostgreSQL 和 21 项预算 PostgreSQL 用例通过。首次预算回归夹具仍断言 V014，实际已有 V015；仅同步测试数量断言后通过，没有修改迁移或预算规则。测试 TypeScript 起初把运行时 API 拉入 NodeNext 检查，已分离公共类型文件；应用/测试类型检查、改动文件 oxlint 与最终生产构建通过。

Chromium 首轮运行人员新用例、共用预算和原人员管理共 16 项，15 项通过；一项正向显示夹具的“刷新”选择器忽略按钮图标，定位不到页面按钮而超时，修正为页面范围内的图标兼容选择器后仅定向重跑该项。原失败日志和页面上下文保留，不将首轮记为全通过。原始结果及重跑结论见机器报告。

本轮没有新增迁移，V001–V015 与上一报告摘要一致，V001–V009 仍与 HEAD 一致，app-server 未改。无 Desktop 或 AI-free client 改动，未重复其整套回归。新增付费调用 0 次、费用 CNY 0，历史累计 CNY 1.00 上限不重置；未部署、暂存或提交。L20 的历史用量、真实资格模型与正式预算金额仍待验，下一项继续聚焦成本/CNY、完整服务范围及检查→激活→员工同次调用的主链。

上述失败项最终定向重跑 1 项通过，首轮 15 项及本次 1 项合计 16 个涉及用例均已通过。未重复运行已通过且未改动的其余用例。最终 Java、浏览器首轮/重跑及生产构建日志分别为 `/tmp/litellm-a04-person-ai-java-final.log`、`/tmp/litellm-a04-person-ai-browser.log`、`/tmp/litellm-a04-person-ai-browser-retry.log`、`/tmp/litellm-a04-person-ai-web-build-verified.log`。

## 分时星期时区与原价格迟到回调

本轮回到 L02/L03 成本主链，补齐 LiteLLM 已有 `weekday_timezone` 的管理端与 Java 接线，并增加真实原生日志计价/费用 payload 的迟到回调验证；结果和精确范围见[本轮报告](../../management/testing/results/litellm-native-cost-identity-20261022.json)。

- 分时价格可明确选择 `UTC` 或 `Asia/Shanghai` 判断星期，时段继续填写 UTC。Java 把该值保存到原价格快照并映射到 `model_info.off_peak_pricing.weekday_timezone`，成本摘要、原命令冲突和实际读回核对包含该字段。旧请求不补字段，仍沿用原生 UTC；不重写旧价格或迁移。其他时区、任意本地参数与节假日扩展继续拒绝。
- 真实配置联验在第一价格使用合成的上海周一全日分时费率，第二价格保持独立固定费率。经真实 Java HTTPS 写入、目录重载和数据库启动加载后，读回完整价格；探针直接使用读回值调用原生费用函数，核对 UTC 周日/上海周一和 UTC 周一/上海周二的不同结果。该合成周一规则仅验证时区传递，不能冒充 DeepSeek 的真实时段规则。
- `check-late-cost.py` 从实际 Router deployment 取得原 `model_info`，使用固定原生 `Logging.response_cost_calculator` 和 `get_logging_payload`。旧请求建立后增加同路由新价格、重载、从原定义重建 Router及删除另一价格版本，6 项回调均核对原金额、request ID 和 deployment ID。这里的费用对象未写入 SpendLogs；重建 Router 后重放 Python 回调夹具不代表崩溃后可以恢复未送达回调。
- 首两次离线探针分别因夹具未正确初始化原生日志对象、仅携带 deployment ID 而缺少 Router 的完整价格元数据失败。已改为原生初始化方法和 `Router.get_deployment` 返回的信息，保留失败日志，当前脚本通过无网络容器及真实配置联验中的调用验证。没有修改计价公式、原版授权检查或生产资格枚举。

本轮再次核对 [DeepSeek 官方人民币价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)：实际 Flash 报价仍区分输入缓存/未缓存、输出、空闲/高峰，以及中国法定节假日；Search/Fetch 另有独立计费规则。星期时区并未解决节假日表达、其他费用适用性、供应商最终收费或完整服务范围。COST/SERVING_FLEET 资格来源与完整检查→激活→员工链仍未闭合，不能把本轮离线回调验证标为生产冻结通过。

本轮没有新增迁移、Desktop/client 或 app-server 改动；V001–V015 保持原摘要。新增付费调用 0 次、费用 CNY 0，历史累计 CNY 1.00 上限不重置；未部署、暂存或提交。当前完整目标继续有效。

验证通过：43 项 Java 单元、89 项 PostgreSQL 注册/版本集成、1 项真实原生配置集成，以及 3 项 Chromium 价格表单用例；应用/测试 TypeScript、改动文件 oxlint 和生产构建通过。当前探针在只读无网络容器完成 6 项回调检查，在原生进程重载和真实重启两阶段各完成 6 项回调及 2 项星期日界检查。6 个 Java 测试容器、浏览器专用项目及独立探针已核对回收；正式人民币来源、真实费用落库和完整在线主链未验收。

## 显式全天日期与原生计价实现核对

旧固定运行时能保存未知日期配置，却仍按普通星期/时段计价。新增独立 [off-peak-dates-v1](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/off-peak-dates-v1/README.md) profile：保留原 Router 成本回放补丁，在原生分时判断和类型中加入 `off_peak_dates`，命中日期全天使用现有分时价。输入限制为 1–366 个唯一、合法的 ISO 日期，并显式指定 UTC 或 Asia/Shanghai。它不自动推断国家日历或调休，也不提供周末排除规则；实际供应商日历依据及有效期仍未闭合。

Java 的公开 DTO、白名单、不可变价格快照、原命令冲突、原生成本摘要和管理端输入/展示已接该字段。相同命令改日期仍冲突，新日期须新价格版本；未提供日期的旧请求不补字段。日期继续引用共同的价格/窗口依据，费用由原生函数计算，没有增加 Java 计价或汇率转换。

价格回显之外，策略核对实际安装的原生计价模块文件身份，只在日期实现匹配时返回扩展证明；私有进程入口和 Java 都检查精确证明，缺失、错误、多余字段或旧实现均拒绝。安装校验器另核对三个补丁文件的实际导入路径及内容，保留原单文件 profile 的清单兼容。

本轮真实配置联验的首次运行暴露私有进程入口仍按旧字段集校验，导致合法日期证明返回 409；已修正入口合同并保留失败记录，再用重建后的镜像复验。此前 Java 缺少日历时区的校验分支产生 NPE，已改为规范拒绝；补丁单测还修正了测试 Python 版本和 macOS 临时目录规范化问题，没有降低生产校验。详细次数、镜像身份、原始日志摘要和最终结果见[日期规则报告](../../management/testing/results/litellm-native-off-peak-dates-20261022.json)。

该项只补日期表达、配置及原生计价采用，不关闭 L02/L03/L04/L14。成本/CNY 与完整服务范围的真实资格来源仍缺，固定预检阻断继续保留；尚未跑通完整检查→激活→员工同次链路。完整服务范围还需以实际流量入口和部署清单为依据，不能把声明容器集合改名当作完整证明。本轮付费调用及新增费用为零，原累计 CNY 1.00 上限不重置；V001–V015 与固定参考工作树保持原样，没有 Desktop/client/app-server 改动，也未部署、暂存或提交。

最终定向检查通过：43 项 Java 单元/TLS、2 项 PostgreSQL 注册/版本集成、1 项 Java 到真实原生进程的配置集成；6 项补丁/安装身份单测、成品策略镜像的 29 项成本/进程入口检查，以及旧运行时的 2 项拒绝对照；3 项 Chromium 表单用例、应用和测试类型检查、修改文件 oxlint 与生产构建。新计价探针在禁网成品运行时覆盖 19 项窗口/日期/时区样本和 10 类非法规则；真实配置联验在重载、重启两阶段还各用实际读回价格核对 2 项日期结果，同时保留 6 项迟到回调及 2 项星期边界验证。原默认运行时通过当前安装校验器，未放宽其旧清单。9 个两轮 Java 测试容器均已确认回收，当前无测试标签的容器、网络或卷残留；浏览器夹具完成自动回收。完整 Desktop、全套后端及供应商收费未重复运行，不列为本轮通过项。

## 独立人民币价格依据的前置与提交校验

新增部署固定的 `NativeCnyPriceSource`，不接受价格表单自授“已核验”。审核文件固定业务实例、模型/映射/价格版本、完整成本和实际价格摘要、全部保留依据及有效期；部署路径与原始字节 SHA-256 独立配置。缺配置保持阻断，部分配置或无效文件拒绝启动；替换或撤回审核需重启服务，未增加热撤销、汇率或 Java 计价。格式和审核责任见[说明](../../management/testing/native-source-contract/native-cny-price-source.md)。摘要保证内容与部署审核一致，实际供应商价格及全部费用仍由配置人员核对。

诊断前置先完成声明进程的实际价格核对，才尝试独立人民币依据；匹配后只移除 `NATIVE_CNY_SOURCE_UNVERIFIED`。检查提交的原事务再次核对实例、版本、依据、有效期和同一部署审核。未加载价格、实例或价格改变、依据不匹配、到期及替换审核均拒绝。旧管理通道采样自身的 `currencyEvidence/freezeState` 保持未核验；价格保持、完整服务范围及模型采用阻断不变，也没有直接提供 COST/SERVING_FLEET 生产资格。

34 项定向 Java 单元/接口测试及 1 项隔离 PostgreSQL 注册集成通过，见[来源报告](../../management/testing/results/litellm-native-cny-source-20261022.json)。集成用例从实际业务库读取实例、不可变映射/价格及保留依据，但网关与独立审核均为明确合成夹具，不宣称真实供应商人民币结算。没有新增运行时补丁、迁移或 Desktop/管理端页面改动；本轮不重复前次已通过的原生镜像和浏览器验证。付费调用及新增费用为零，原累计 CNY 1.00 上限不重置；整体计划仍未完成。

## 价格版本保持的实际判定接线

此前已验证价格重载行为，但生产前置没有对应来源，仍固定报告价格保持未核验。本轮将实际安装的原生 Router、日志费用模块及费用计算模块身份，通过私有成本观察交给 Java；仅在全部声明进程的完整价格及能力匹配时移除该项阻断。没有修改原生计价公式或再开发成本回放补丁。缺能力的旧运行时仍可读取价格，不能据此取得价格保持判定。

原检查提交要求同一 deployment/路由/成本和不超过 10 秒的观察。修正历史价格快照的占位缺口投影：快照原样保留，当前预检仅在相应来源有效时移除已解决的币种/保持缺口，其他缺口继续拒绝。独立人民币审核的有效期还必须覆盖诊断 Key 完整期限，命令回放不延长任何期限。

51 项不同 Java 单元、成品镜像的 32 项 Python 检查及 1 项实际 LiteLLM/Prisma/PostgreSQL 配置联验通过。联验保留两价并存、原凭据 HMAC、重载、同地址进程重启、旧进程拒绝、迟到回调和日期探针，并核对新增保持能力及未开放的模型更新路由；SpendLogs 仍为零，合成回调不代表费用落库。四个测试容器已确认自动回收，V001–V015 摘要及 app-server 未变。镜像、日志、命令和具体限制见[本轮报告](../../management/testing/results/litellm-native-price-retention-20261022.json)。

当前只接通诊断前置中的价格保持条件，尚未提供原报告绑定的 COST 资格或完整接流量服务范围；这两处仍阻断后续主链。实际供应商人民币审核未配置，完整检查→激活→员工同次调用未验收。本轮无新增迁移、付费调用、部署或 Git 提交；原累计 CNY 1.00 上限不重置。下一项直接推进资格与完整范围来源的接线，既有通过项引用原结果。

## 原检查成本来源与资格接线

V016 将完整成本、独立人民币审核、声明进程的价格保持来源随原检查事务保存；必须早于 Key 下发及原报告，不允许事后补造或改写。生产 COST 判定核对原检查、报告摘要、当前业务绑定、完整原生价格及部署固定的有效审核。审核缺失、替换、到期或价格/身份变化均失效。此处保存和核对 LiteLLM 原生事实，没有新增 Java 计价、汇率换算或金额账本。

资格、激活和员工可用模型列表统一处理历史价格快照中的两个已解决占位字段；原快照保留，其他价格缺口仍阻断。原生费用与完整服务范围仍须各自提供来源，不能凭 COST 通过取得完整资格。

15 项不同 Java 单元及 42 项真实 PostgreSQL 集成检查通过：34 项激活回归、6 项新增成本来源检查、2 项迁移安装/升级/失败回滚/重复检查。初次运行暴露的 MISSING 观察字段、原 Key 领取前置及 JSON 应用上下文夹具缺失均已修正，未放宽生产约束；重复测试不累加数量。14 个测试容器均已回收。V001–V015 摘要未变，只新增 V016；未应用生产迁移，app-server 未改。日志摘要及测试边界见[报告](../../management/testing/results/litellm-native-cost-qualification-20261022.json)。

成本来源集成使用明确合成审核与进程观察；激活成功回归使用显式资格夹具，分别验证生产接线，不构成真实网关诊断到员工调用的完整联验。实际供应商审核、完整接流量范围和完整主链仍未完成，计划保持未完成。新增 Provider 调用及费用均为零，原累计 CNY 1.00 上限不重置。

## 直连入口、原检查服务范围与报告资格接线

此前声明通道证明了本次观察到的进程，但不能仅凭容器清单确认流量入口。本轮新增 `DOCKER_PUBLISHED_SINGLE_WORKER_V1`：完整清单恰有一台主机、一个服务和一个副本，实际 Docker 发布必须对应配置的 IPv4 字面量 HTTPS origin，ENTRYPOINT 和参数显式固定单 worker。采集前后核对 Engine、全部同范围容器、镜像内容 ID、入口 PID、启动时间、重启次数、命令摘要和端口；不把未知 DNS/LB 拓扑回退为直连。镜像 pin 可精确命中内容 ID 或 RepoDigest，没有仓库摘要时不编造字段。

入口观察使用独立签名域，Java 保留原字节并复验最新原 host 来源和当前 PID map；来源最长 60 秒。预检还须通过原通道的模型、凭据、完整价格和保持能力核对，匹配后仅移除范围及模型采用两项阻断。V017 在原检查 ACCEPTED 事务中保存不超过 10 秒的同一模型/进程观察，禁止在 Key 或报告后补造。SERVING_FLEET 判定只接受原检查、报告摘要、成本和当前业务绑定，来源刷新只允许原容器及原进程；更换进程后旧报告失效。独立 OS 证明、连续事件和退役许可仍未提供。

46 项 Python 采集器、40 项 Java 单元、70 项不同 PostgreSQL 集成、1 项实际 native Docker 检查及数据库校验脚本通过；重复运行不累加。真实容器检查使用固定成品镜像、独立 Prisma 初始化和 PostgreSQL，核对实际发布入口及 namespace PID 1，并确认额外容器和重启后的旧来源拒绝。首次运行因采集器误拒 Docker 的 64 位网络 ID 失败，修正为同时支持合法网络名与内容 ID 后通过，仍拒共享 PID/host 网络。首次 Java 编译的不存在工具方法已修正；系统 LibreSSL 不支持 Ed25519 的测试调用改用既有 OpenSSL 3。失败日志与最终结果均保留。

Java 签名/PID 读取及原报告 SQL 检查使用明确合成进程/通道或入口权威 mock；实际 Docker 检查没有验证真实 PID map 到 Java 原检查的完整链。两者独立记录，不拼成主链通过。配置/采集/签名/上传与复现见[入口说明](../../management/testing/native-source-contract/native-direct-ingress.md)，原始日志和资源回收见[报告](../../management/testing/results/litellm-native-direct-ingress-20261022.json)。V001–V016 保持原摘要，仅新增 V017，未应用生产迁移或改动 app-server。本轮 Provider 调用和新增费用均为零，原累计 CNY 1.00 上限不重置。

收尾核对修正实际 Spring 合同用例和数据库验证脚本的过时迁移断言，并验证真实 Spring 装配与并发初始化、当前 V017 安装/重复/拒绝/回滚。上述 70 项包含该 Spring 单项；数据库脚本另记，不把重复安装步骤累加为 JUnit 用例。24 个本轮测试容器及两个独立 native 网络已核对回收。

完整目标继续有效：下一步在同一受控开发环境接通诊断、报告和激活，核对实际预算/Main/人民币来源及签名链。暂无企业许可证只限制正式企业能力验收，不阻塞已授权的组件接线和开发测试。实际环境和供应商审核、其他部署拓扑、员工同次正向调用及计划余项继续按原条件验收。

## 实际 Electron 诊断与 Java 原报告同次联调

此前 Main 的完整套件、Java 的一次 Key 交付和签名报告分别验证。本轮新增 `NativeDiagnosticWorkbenchIT` 和 `verify-workbench-native-diagnostic.mjs`，直接启动生产 Electron 工作台及项目固定 app-server，连接生产 Java 控制器、隔离 PostgreSQL/Redis。登录后实际 Main 完成实例注册、签名就绪上报、私有 Key 领取、七次原生模型请求的逐项签名确认和发送占用，工具回合使用同一共享注册表；八项功能结果全部通过，原报告签名提交一次，查询原结果没有再调用模型。生产数据库写入约束保持启用，原 Key 明文不经过 Renderer。

检查受理、原生 Key/readback、登录上下文和本地 HTTPS 模型响应是显式夹具；网关夹具调用真实 Java hold/confirm/claim 服务，但没有经过实际 LiteLLM 策略的 HTTP/mTLS 通道。本轮不验证检查预检及签发 worker、原生预算、供应商费用、生产资格或激活。原结果仍为 `providerStopped=UNKNOWN`、`costState=NOT_EVALUATED`、`productionQualified=false`，不因功能通过改写这些状态。

初次 Java 编译因夹具 TLS 证书读取的 checked exception 失败，移到事务外修正。随后两轮暴露已受理检查夹具遗漏目标版本/原意图字段，按生产原记录要求补齐并增加启动前检查；第三轮在实际 Main 完成首项签名确认后，被 V013 的发送约束拒绝，原因是夹具 Provider 仍为默认 DRAFT。将明确的已受理前置补成 ENABLED 后，最终整链通过，没有放宽生产校验。前次失败还实际验证了 Main 提交 FAILED 原报告及本机进程退出。早期日志被后续同名运行覆盖，失败原因如实保留于汇总，最终完整日志和 XML 摘要可核对。

4 项原报告单元检查和 1 项完整桌面/Java 联调通过；Desktop 生产构建及 Node/Web 类型检查、新脚本 ESLint/语法检查通过。没有重复全套 Desktop/Java 测试，没有新增迁移或修改 app-server。四轮 12 个所属容器均已确认回收，最终 9 个观察到的原生子进程均正常退出；未独立核对每个网络/卷。命令、源码/构建身份、最终原始计数和限制见[联调报告](../../management/testing/results/litellm-native-diagnostic-workbench-20261022.json)。新增供应商调用及费用均为零，原累计 CNY 1.00 上限不重置，未部署或 Git 提交。

下一步直接将已通过的 Main→Java 原报告链接入真实 LiteLLM 开发测试运行时的检查受理、Key 签发、预算和网关策略，再核对原 Key 清理、费用与资格激活。已有 Main/Java 通过项引用本次原结果，不重复扩展组件测试代替该主链进展。整体计划保持未完成。

## 同次桌面诊断接入真实 LiteLLM 开发运行时

`NativeDiagnosticWorkbenchIT` 新增显式原生模式，实际 Electron/Main、固定 app-server、生产 Java/PG/Redis、真实 LiteLLM 运行时组成同次链。`NativeModelCheckKeyIssuanceService` 使用真实操作租约和数据库发送占用，通过原生接口签发一次仅限候选 Responses 路由、七次上限及 0.10 生命周期预算的诊断 Key。原生成回调交付 Redis 密文，Main 私有领取一次；原生认证后经物理 mTLS 接口 observe/发现 Main 签名确认/claim，七次实际 Responses、八项功能结果和一次原签名报告均通过。原 Key 经原生删除并查回缺失，属于实际适配器清理，尚未验证清理 worker 在同次操作收敛。

联调发现并修复配置接线缺陷：固定原生 `ProxyConfig.is_yaml` 只加载 `.yaml/.yml`，测试曾以 `.json` 交付配置，导致上海时区被忽略。实际用户月重置读回为 `2026-11-01T00:00:00Z`，预期应为 `2026-10-31T16:00:00Z`。现修正相关夹具路径，并在生产 ASGI 工厂提前拒绝不支持的扩展名，避免静默使用默认预算配置。新本地镜像 ID 为 `sha256:4e6faaf6539c849b13cac750500c9bbb77fd821e8ed146d531f05406a8577cd5`，原生运行时清单和全部策略模块摘要已核对。有效 YAML 实际启动/认证边界与扩展名拒绝两项测试通过。

先前四次失败分别为 Router 初始化顺序、用户周期不符及其实际值定位、候选原创建确认夹具遗漏；每轮使用独立环境，没有重发未知的原创建或放宽数据库约束。各轮独立日志保留；第二至四轮脱敏证据另存，第一轮原生路径观察未单独保留。本次 4 项原结果单元检查、1 项完整桌面/真实 LiteLLM 联调及脚本语法/lint 通过，最终 Main 观察到的 9 个原生进程已退出。

修正 YAML 路径后，另运行既有员工 Main/Java 原生拒绝用例，1 项真实集成检查通过；该用例不模拟企业许可，原生 Key 的 tags 仍返回 403，没有模型调用，不能作为员工正向执行通过。包含前述五轮诊断与本次回归的 35 个所属容器均按日志中的原 ID 独立查询为不存在，未单独审计全部网络或卷。

业务检查受理、诊断主体及预算路径预检和登录上下文仍为明确夹具，完整检查 handler 调度由用例驱动，许可仅按用户授权在隔离入口模拟；Provider 为本地合成 Responses。原生 `/v1/models` 后台发现 13 次返回 404，八项诊断仍通过，不能据此宣称所有模型目录入口可用。预算边界、真实供应商人民币来源/费用、资格激活和员工正向执行仍待同次联验，整体计划继续未完成。新增供应商调用 0 次、费用 CNY 0.00，原累计 CNY 1.00 上限不重置，未部署、修改生产迁移或 Git 提交。完整原结果见[本次报告](../../management/testing/results/litellm-native-diagnostic-litellm-workbench-20261022.json)。

## 生产检查工作者、自动清理与原生费用同次联调

本轮在同一联调入口增加显式 `desktop-diagnostic-worker` 模式，复用生产 `AiOperationWorker`、`NativeModelCheckHandler` 及清理 worker。Spring 管理的工作者以生产定时器、租约与 outbox 推进 `CHECK_DEPLOYING → CHECK_READY → CHECKING → CLEANUP`；为保留一次交付的短 TTL，在 Main 首次 bootstrap 后启动真实定时器，用例只等状态，不手动提交阶段，不再从外部定时写 Key 观察。实际 Main 私有领取一次受限 Key、物理 mTLS 的七次调用、八项功能结果和一次原签名报告均通过。原 Key 由生产清理 worker 以一次带租约的删除占用撤销并查回缺失，原操作最终为 `SUCCEEDED / CLEANUP CONFIRMED`。

在原报告与 Key 清理之后，管理员 Web 身份沿生产 `NativeModelCheckSpendLogReadService` 读取实际 `/spend/logs/v2`，七项原生成功费用分别与原 call claim、Key、deployment、通道和报告绑定，通过 V015 追加观察及生产 `NativeModelQualificationFeeSource` 判定；读取前 FEES 未通过，七项读取后通过。每次原生金额为合成费率下的 `0.00003`，币种证据仍为 `UNVERIFIED`；Main 原报告中的 `costState=NOT_EVALUATED`、`providerStopped=UNKNOWN` 保持原值，没有把原生费用读回当作供应商人民币结算或完整生产资格。

首轮实际诊断及自动清理已通过，随后费用查询因用例误传桌面身份被生产 Web 权限正确拒绝；修正为独立 Web actor 后整链通过，没有修改生产鉴权或放宽约束。两轮日志、首轮脱敏结果和 XML 分开保留；最终 1 项同次联调与 4 项原报告单元检查通过，Java 测试源码编译通过。新增改动集中于联调入口及证据，没有重复全套 Desktop/Java 测试、修改迁移或 app-server。12 个所属容器均按原 ID 独立查询确认不存在，最终 9 个观察到的原生进程已退出；未逐个审计网络或卷。

业务检查受理、诊断主体与业务预算路径预检、认证上下文仍为明确夹具，原生组织/部门/月预算是真实初始化，但预算边界未验收。许可仅在用户授权的隔离入口模拟，模型响应与费率为本地测试输入；真实 CNY 来源、COST/完整服务范围、资格激活和员工同次正向执行继续开放。新增供应商调用及费用均为零，原累计 CNY 1.00 上限不重置，未部署或 Git 提交。完整命令、当前源码/镜像及原结果见[工作者与费用报告](../../management/testing/results/litellm-native-diagnostic-worker-fees-20261022.json)。

## 本机 Docker Compose 开发整链

用户明确以本机 Docker Compose 为开发测试目标。本轮盘点发现旧验证项目只运行 PostgreSQL/Redis，`deployments/ai-gateway-validation` 本身是历史归档，没有当前 Compose 清单；未恢复旧原型或修改其数据库。新增[隔离清单的历史说明](../../management/testing/history-hold-v2-20261110.md)和 `NativeDiagnosticComposeEnvironment`，以独立项目统一持有业务 PG、Redis、原生 PG 及固定 LiteLLM，Java 控制器/工作者和实际 Electron 保留在宿主进程。所有发布端口绑定本机回环、数据库使用 tmpfs；不自动拉取镜像、不读取 `.env.local`，随机凭据与证书位于权限受限的临时目录。实际镜像 ID 和全部原生策略模块摘要继续核对。

第三轮 1 项整链与 4 项相关单元检查通过，131 份 Java 测试源码编译及 Node 语法/ESLint 通过。实际 Main 完成一次私有 Key 领取、七次受控原生 Responses、八项功能结果和原签名报告；生产工作者自动清理原 Key，原操作收敛 `SUCCEEDED / CLEANUP CONFIRMED`。七份 `/spend/logs/v2` 原日志通过生产 FEES 判定，金额来自本地虚构费率，币种证据仍为 `UNVERIFIED`；原报告的 Provider 停止未知、成本未核验与生产资格 false 均保持。

首轮基础设施启动间隔较长，夹具在此前创建的五分钟会话已过期，桌面登录失败、零模型调用。改为基础设施就绪后才创建原会话与检查意图，不延长生产期限。第二轮原生 Key 签发成功，但 Main 留在准备阶段；夹具把最多二十秒的工作者等待放入同样二十秒超时的 bootstrap 请求，存在超时竞争。该次原 HTTP 错误码未保留，不将推断写为已确证生产故障。现由本机随机路径的隔离测试驱动启动真实工作者，只读等到 `CHECKING` 后才启动 Main 原检查；该路径不进入生产控制器，不手动推进阶段，不重复签发未知 Key。第二轮原 Key 已由工作者删除，亦为零模型调用；原失败结果和 XML 分开保存。

三轮共 12 个原容器 ID 已独立查询确认不存在，各项目容器、网络和卷均为空；最终 9 个观察到的原生进程已关闭，原有验证 PG/Redis 仍保持运行。当前 Compose 使用模拟许可测试启动器和端口 8443，尚未满足生产单 worker 直连入口/PID 来源；业务检查受理、诊断主体/预算解析、登录与本地模型仍是夹具，不能通过完整服务范围、COST/CNY、激活或员工正向门禁。生产代码、迁移和 app-server 未在本轮修改，没有新增供应商调用或费用，原累计 CNY 1.00 上限不重置。详细命令、环境身份、原始产物摘要及清理见[本轮报告](../../management/testing/results/litellm-native-diagnostic-compose-20261022.json)，整体计划继续未完成。

## 真实企业/部门主体与预算解析同次联验

继续沿用户指定的本机 Compose 入口，新增显式 `desktop-diagnostic-subjects` 模式。生产 `NativeSubjectService` 通过正常命令、审计、11 步持久发送占用和真实原生 API，建立企业与根/父/叶三级部门的四份 `VERIFIED` 映射；这些主体和预算没有使用复制模式绕过约束。原生专用诊断 Team/User 以组织成员关系预置，生产 `NativeDiagnosticSubjectPin` 加载固定文件，`NativeDiagnosticSubjectResolver` 实际核对成员、四层预算的月周期/金额及当前控制版本。原受理检查固定解析结果，生产 Key 工作者再次解析并核对本地来源，再交付 Main；业务检查受理本身仍是夹具。

核对固定镜像内的真实源码后，确认 `/user/new` 接受 `organizations` 并建立成员关系，不填充旧 `User.organization_id`；`team_id` 也可能为空。修正 `NativeV1AdminAdapter.verifyDiagnosticUser`：用户必须是 `internal_user`、没有用户级上限且只属于专用 Team；任何非空旧字段仍必须一致，组织身份改由原生 `/organization/info` 的唯一、同组织、普通用户成员关系证明。空/重复/错误成员、额外 Team、冲突旧字段和用户预算均保持拒绝。固定镜像与四份相关本地源码摘要一致，未修改原生许可或数据库。

26 项适配器单元和 4 项原结果单元通过。首次在文件系统沙箱内运行时，本机 HTTPS 端口绑定被拒绝；获得本机网络执行权限后全部通过，没有改测试判定。首次真实主体整链的前四项成功，第五项 `multi_turn_first` 原生返回 400、未到本地 Provider，原错误正文未保留，根因未知。补充仅含固定错误类别、耗时和有界响应摘要的观测，并使失败用例等候原 worker 清理；第二轮八项诊断、七次调用、原签名报告、一次签发/领取/删除和七份原生费用均通过，原操作最终 `SUCCEEDED / CLEANUP CONFIRMED`。该次重跑不构成首次 400 的根因修复，L23 保留未解决项；未盲目修改生产超时、预算或允许原未知写重发。

最终 1 项整链通过，七份 FEES 来源有效、币种证据仍 `UNVERIFIED`，完整业务资格 false；本地响应和费率不能证明真实人民币结算。两轮 8 个 Compose 容器和 3 个断网源码探针按原 ID 独立查为不存在，两个项目网络/卷均空，原 PG/Redis 仍运行；最终 Main 的 9 个原生进程已退出。未重复全套 Desktop/Java、修改迁移或 app-server，没有供应商调用或新增费用，累计 CNY 1.00 上限未重置。命令、失败原始产物、来源摘要和清理见[主体与预算报告](../../management/testing/results/litellm-native-diagnostic-subjects-20261022.json)。后续仍需将成本/凭据/价格及入口/PID 纳入真实检查受理，再完成资格、激活与员工链，计划未完成。

## 企业默认模型的设置与清除界面

本轮补齐 L19 的实际界面缺口：原默认编辑器只提交 `modelId=null`，现在可以搜索、分页选择已启用且有活动映射的模型，或明确选择清除。选择列表不授予资格，后台仍在预览与提交时核验；默认也不扩大员工权限。修改表单使旧预览失效，受阻或过期预览不能提交；版本冲突必须重读、重做预览，回执丢失保留原命令查询，失权清除界面。

最终 4 项 Chromium 在隔离 Compose 的编译后页面通过。其中一项使用真实 Java/PG，验证未取得资格的模型被拒绝，以及初始无默认值时显式清除成功、版本从 1 变为 2；其余三项使用明确响应夹具验证正向设置、搜索与重新预览、未知回执、冲突/失权和预览过期。没有把响应夹具记为真实模型资格、激活或员工调用通过。

应用和测试 TypeScript、lint、生产构建及既有 79 项前端单元通过。当前安装的 pnpm 与项目版本不一致，包装命令尝试切换依赖时因非交互环境失败；未重装依赖，改用已安装二进制执行相同检查组件。前两轮浏览器失败分别涉及按钮加载图标的可访问名称、搜索按钮文字和测试初始化依赖；修正测试后完整四项重跑通过，失败日志与 XML 保留。共用夹具的迁移数量断言同步至实际 V001–V017，迁移文件未改。

复现时先按测试说明构建后端和前端，再在 `management/frontend` 执行 `pnpm exec playwright test tests/e2e/ai-default-model.spec.ts --project=chromium --workers=1`；正常入口自动生成合法测试编号。本轮使用合法编号 `a04d1023` 的最终运行及前两轮原结果、命令和摘要见[默认模型界面报告](../../management/testing/results/litellm-native-default-model-ui-20261022.json)。首轮手动编号不符合八位十六进制合同，导致全局兜底清理拒绝；各 worker 已自行清理，另行核对三轮测试标签下容器/网络/卷均为空，20 个已记录容器不存在。记录的容器集合不代表覆盖所有失败 worker 的历史重建。

本轮没有后端、Desktop/client、app-server 或原生计价改动，没有供应商调用和新增费用；累计 CNY 1.00 上限保持不变。真实资格模型设置默认及与员工调用联动、回退和退役仍开放，L15/L19 和整体计划继续保持部分实现。

## Compose 实际直连入口与同次桌面诊断

本轮继续推进真实检查受理所依赖的部署入口。将 Prisma 初始化移至一次性任务，网关按精确 uvicorn CLI 工厂、显式单 worker、TLS 4000 启动；测试许可夹具只通过隔离目录的 `sitecustomize` 注入，须同时满足两个显式开关及专用数据库范围，生产安装文件与许可检查未改。证书增加本机 IPv4 SAN，以便真实 TLS 请求采用直连合同要求的 IPv4 origin。

生产 Docker 采集器会查询项目全部容器与企业/环境归属范围，原测试把基础设施也放在同一项目，因而不能满足单服务直连合同。现由基础设施项目持有业务 PG、Redis、原生 PG 和初始化任务，网关项目只持有一个实际服务，共享本次专用网络；没有修改采集器或过滤掉额外容器。实际采集在桌面运行前及报告后分别进行，并通过生产 TLS 进程接口核对 namespace PID 1。

最终 1 项整链通过：实际 Electron/app-server、生产 Java 工作者、四层主体/预算解析、七次原生 Responses、八项诊断、原签名报告、自动 Key 删除与七份成功费用读回均完成，操作为 `SUCCEEDED / CLEANUP CONFIRMED`。41 项相关 Java 单元在首轮已通过，后两轮未重复。隔离许可 guard 的四种无效环境拒绝及 uvicorn 专用 preload 检查通过；宿主 Python 3.9 缺少 `sys.orig_argv` 的测试 harness 初次失败已通过 `create=True` 修正，不改变成品解释器或 guard。

第一轮桌面八项已通过，随后入口采集失败；其临时日志被自动清理，原错误原因保持未知。第二轮将脱敏 source 和固定错误日志保留到 target，复现 `WORKBENCH_HOST_SOURCE_INCOMPLETE / INVALID_DOCKER_METADATA`，定位上述同项目基础设施问题。项目拆分后第三轮整链通过，不把第二轮错误码冒充第一轮已保留证据。三轮 15 个所属容器和四个项目的容器、网络及卷均已独立核对为空，最终九个观察到的原生子进程全部退出。

本增量只有真实 Docker 入口与容器内进程身份，尚无实际 Linux host procfs PID map、受信采集签名/上传及 Java 原检查 V017 绑定。检查受理/目录及登录仍为明确夹具，模型响应和费率为本地合成输入；原报告仍为 Provider 停止未知、成本未核验、生产资格 false。下一步接通真实 PID 来源与原检查前置，不把已有入口观察当成完整服务范围、人民币收费或员工正向通过。命令、原始产物摘要、失败和清理范围见[本轮报告](../../management/testing/results/litellm-native-diagnostic-ingress-compose-20261022.json)。无新增供应商调用或费用，原累计 CNY 1.00 上限不重置；V001–V017、app-server 和现有部署数据未改，完整计划保持未完成。

## 同次真实 Linux PID 来源、测试签名与 Java 接纳

继续以用户指定的本机 Compose 为目标。临时采集容器使用实际 Engine 的宿主 PID namespace 和真实 `/proc`，核对摘要固定的 Linux Docker CLI、Engine ID 与原容器集合；没有伪造平台、替换 procfs 或注入 PID。无网络、根目录只读，移除全部 capabilities 后仅增加 `SYS_PTRACE` 读取进程身份，全部辅助容器受本次资源所有者跟踪并清理。CLI 来自 Docker 官方 `29.2.1-cli` 的 Linux amd64 镜像层，完整层 SHA-256 和 ELF 摘要均核对，不替换全局工具。

生产 host/census/PID/direct-ingress 采集及 Ed25519 签名函数保持原合同。四份原字节由临时测试密钥分别签名，经生产 Java 服务按顺序接纳，随后重新读取当前 PID 链，并通过固定 TLS 通道匹配 namespace PID 1、namespace inode 和启动 ticks。最终三次采集及 Java 接纳均通过；这是 service 级集成，不是正式公钥、HTTP 上传或原检查 V017 绑定验收。

最终 1 项整链通过，八项桌面诊断、七次原生调用/费用、生产自动 Key 清理同次完成，操作为 `SUCCEEDED / CLEANUP CONFIRMED`，九个观察到的原生进程退出。本轮没有重复已通过的单元测试。首轮因移除全部 capabilities 而报 `PROCFS_IDENTITY_UNAVAILABLE`，增加所需权限后首组实际采集/签名/Java 读回通过；第二轮桌面八项通过，但最终复查报 `PID_MAP_PROCESS_SET_CHANGED`，整项仍失败。第二轮没有留存该瞬间额外进程的身份，不能断言就是健康探针；随后将已知会周期启动进程的容器内健康检查改为宿主 HTTPS 就绪读取，第三轮完整通过。原采集器的集合变化拒绝没有放宽，成功重跑不证明采样间无短命进程。静态工具包下载超时和镜像拉取短读保留为工具准备失败，最终使用官方精确镜像层并核对完整摘要。

实际完整 PID map 稳定保留两个进程：Python ASGI 入口及其 `query-engine-debian-openssl-3.0.x` 子进程。另从真实 `/proc/PID/exe` 读取名称/摘要用于诊断，两轮成功采集的二进制摘要一致；该文件明确 `usedAsWorkerClassificationAuthority=false`，没有用它排除子进程。当前生产 worker 通道要求容器恰有一个 OS 进程，因此仍不能取得完整服务范围。下一步需补受信的固定运行拓扑及辅助进程核对，再纳入原检查；不能直接删除额外进程 guard 或缩小清单。

三轮 22 个已记录所属容器和六个 Compose 项目的容器/网络/卷均独立确认不存在。早前用于查找 CLI 的自动删除探针未保留容器 ID，不纳入这组逐 ID 清理声明。来源、命令、原失败、二进制/源码/产物摘要及清理范围见[PID 报告](../../management/testing/results/litellm-native-diagnostic-engine-pid-20261022.json)。许可、业务受理/目录/认证、模型响应与费率仍为明确开发夹具；无实际供应商调用或新增费用，累计 CNY 1.00 上限不重置。V001–V017、app-server、旧部署数据和供应商配置未改，完整计划保持未完成。

### 已签署执行文件身份与 Python/Prisma 进程核对

为解决上一轮实际两进程与单进程规则不符的问题，新增可选 PID V2：完整保留所有进程，在真实 `/proc/<pid>/exe` 上核对正在运行的 ELF 原字节、文件身份与摘要，并签署 `executableName`、`executableSha256`。它使用独立 Ed25519 V2 签名域，Java 严格按版本接纳并用既有表保存原字节。默认 V1 不变，不能混用签名或偷偷携带 V2 字段。部署固定的 V2 worker 通道配置要求同一镜像、预先核对的 Python/Prisma 摘要、namespace PID 1 入口及同 namespace 的直接 Prisma 子进程，必须恰有两个系统进程；只对入口发实际 TLS challenge。没有删除辅助进程或按进程名直接放行。

历史直连入口现在每次重核完整当前结构：即使入口未变，辅助进程摘要变化或出现额外进程也会使原观察失效。该重核只读已签署来源，不在业务锁内访问网络。Spring 装配确认实际通道配置作为同一个结构校验来源注入入口服务；无明确配置不能借用旧观察通过。

50 项 Python、29 项不同 Java 单元及 27 项集成通过（26 项真实 PostgreSQL/HTTP，另 1 项本机 Compose 整链）。新增数据库用例验证 V2 原字节/签名保留、V1 签名不能重放到 V2，以及入口未变而辅助进程已变时拒绝历史来源。整链三次采集均使用真实 Linux Engine `/proc`、独立 V2 签名和生产 Java 接纳，实际 TLS 均匹配一个模型 worker，原清单完整保留 Python 与 Prisma 两进程；八项桌面诊断、七份 FEES 及生产 worker 自动 Key 清理通过，最终 `SUCCEEDED / CLEANUP CONFIRMED`。

首轮 Python 使用系统 OpenSSL 缺少 Ed25519，改为既有 OpenSSL 3 路径后 50 项通过。首轮 Java 中 21 项通过，7 项因沙箱禁止端口/JVM attach 未能执行，取得相应本机执行权限后全部通过；没有自动审批拒绝。新增 Spring 装配夹具先后缺少组织监听器和 CacheManager，两轮均在 Docker/集成启动前失败；补齐明确测试监听器及无操作缓存后，最终装配和整链通过。10 个本轮记录的容器与两个项目的容器/网络/卷均独立确认不存在，临时私钥目录已删除。完整命令、失败与 29 份源码归档及原始产物摘要见[进程配置报告](../../management/testing/results/litellm-native-worker-process-profile-20261022.json)，合约见[PID V2 与 Prisma 配置](litellm-compose-fleet-inventory-contract.md#2026-10-22带执行文件身份的-pid-v2-与-prisma-进程配置)。

本轮打通明确部署结构的实际核验，尚未在这套 Compose 中使用 `NativeModelCheckCommandService` 原受理，也未证明 V017 成本/服务来源同事务绑定；开发公钥直接 service 接纳不代表 HTTP 上传或生产信任登记。独立 CNY 审核、真实供应商费用、企业预算边界、正式许可、资格激活及员工同次正向执行继续开放，历史第 5 项原生 400 根因也未关闭。供应商调用和新增费用为零，累计 CNY 1.00 上限不重置；V001–V017、app-server、旧部署数据和供应商配置未改，整体计划保持未完成。

## 同次 Compose 模型、凭据和价格观察

新增显式配置观察模式。临时 HMAC 密钥只挂载给本轮隔离原生进程；实际写入命名凭据和本地模型后，生产 `NativeWorkerChannelService` 在实际签名 PID V2 和固定 Python/Prisma 结构下核对模型版本、原内容 HMAC、完整费率及 Router/logging/calculator 保留，`NativeDirectIngressService` 关联同一个 worker。三次采集均保留两系统进程。

1 项 Compose 整链通过（13:07:28，日志 `/tmp/litellm-a04-compose-configuration-it-20261022-01.log`），八项桌面诊断、七份原生费用和自动 Key 清理通过；本轮仅新增测试夹具/接线，未重复上一轮生产回归。8 个记录的容器与两个项目的容器/网络/卷已独立确认清理。30 份源码和 85 份产物摘要已归档，见[配置观察报告](../../management/testing/results/litellm-native-diagnostic-configuration-20261022.json)。

仍是本地 HTTP 响应、合成价格和创建意图；原检查受理、部分目录和 V017 原检查来源绑定尚为夹具。费率原生采用已验证，人民币来源仍未验证；本轮付费供应商调用及增量费用均为零，累计 CNY 1.00 上限不重置。

## 本机 Compose 原检查准入及原报告来源

新增显式原检查准入模式：保留创建/目录/登录和合成 CNY 审核输入，去掉检查、检查意图、成本/入口来源及报告的预置。Main 实际签名登记就绪后，由生产前检读取真实配置和当前签名 PID/入口，生产命令事务生成检查/操作 UUID，保存原业务绑定、V016/V017 和 outbox。精确重放返回同一操作，原检查/命令均只有一份。随后走实际 Electron/Main/app-server、生产 Java/PG/Redis、原生受限 Key 和 mTLS 策略。

第二轮 1 项整链通过（13:24:39），四次完整 PID/配置采集、八项诊断、七份原生费用、自动 Key 清理、原报告 COST/SERVING_FLEET/FEES 均通过；Node 语法及定向 ESLint 通过。首轮在创建前置夹具中被数据库发送人/时间顺序约束拒绝，补齐夹具后通过，生产约束不变。两轮 15 个容器、四个 Compose 项目和私有目录已独立确认清理。45 份源码、122 份产物摘要与失败记录见[原检查准入报告](../../management/testing/results/litellm-native-diagnostic-original-admission-20261022.json)。

不将合成 CNY 审核当作供应商价格来源；原创建流程、完整资格/候选激活、默认/员工正向及安全退役仍待验证。本轮供应商付费调用与增量费用为零，累计 CNY 1.00 上限不重置。

## 本机 Compose 完整资格、激活及默认模型

原检查准入后，生产资格服务实际合并原报告及 COST/SERVING_FLEET/FEES；所选报告和活动版本均无阻断。生产激活预览/命令交给实际定时 worker，持久化唯一激活意图与原子回执，精确重放保持同一操作；未预置活动指针或替换资格权威。Java 默认服务验证激活前拒绝、激活后设置、清除和旧命令重放不覆盖当前清除状态。

1 项 Compose 整链通过（13:47:13），原检查八项诊断、七份费用及自动清理同次通过。9 个所属容器、两个项目和私有目录已独立确认清理。57 份源码和 131 份产物摘要见[激活与默认报告](../../management/testing/results/litellm-native-diagnostic-activation-default-20261022.json)。只新增测试接线，生产约束及 V001–V017 不变。创建/目录/登录、模型响应和 CNY 审核仍为合成输入，正式供应商来源、浏览器真实写入、员工正向、并发切换与安全退役继续开放。付费调用和费用增量均为零，累计 CNY 1.00 上限不重置。

## 员工受限调用：期限校验排障

按用户确认继续使用本机 Compose、隔离模拟许可和本地模型响应。普通员工经实际主体映射、完整祖先部门路径、模型资格/激活/授权、Java 任务及代次准备，实际原生 Key 签发和一次领取已到达 Main。首轮被测试代理遗漏的 `Pragma`、`X-Content-Type-Options` 响应头拦下，代理现转发原响应头，生产取密校验保持不变。

第三轮捕获同一次原始请求：服务端期限为 `06:25:40.788378Z`，Main 扣除往返耗时后的本地截止为 `06:25:40.429Z`。此前用本地截止校验服务端归属，正常的 359 毫秒差异导致确认前拒绝。现将经过认证且绑定原任务/准备/会话/实例/代次的服务端期限保存在 Main 原 turn 意图中；归属仍受原服务端期限、租约和凭据期限约束，本地计时和到期中止继续使用更早的截止。旧日志缺少此字段时保留原严格行为，不补造新权威。

定向回归覆盖合法原暂扣、服务端期限越界、异任务期限及本地先到期中止；续接测试夹具补齐自身第二代原期限。Desktop 全量首轮 3,666 项通过、2 项失败、3 项跳过；失败涉及历史消息回放超时与诊断结果 `UNKNOWN`，单 worker 定向复测 3 项均通过，保留首轮失败，不将其改记为全量通过。lint 返回 0 错误、582 警告，改动文件定向 lint 零警告；类型检查、构建和后续三组 Node 合约检查通过。

第四轮未进入员工调用，在管理员诊断就绪阶段失败，原细节未留存，根因未定；测试驱动现记录就绪耗时，为“先采集实际配置、再等工作者 CHECKING”的组合流程提供独立总等待，生产 bootstrap、准入和期限不变。第五轮就绪 HTTP 200 用时 25.575 秒，第七项流式请求返回 `NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE`，只有六次发送占用，原操作失败且 Key 清理确认。新增测试过滤器只记录 hold 控制请求的方法、路径、状态、耗时和固定错误码，不读取凭据交付正文；不通过放宽生产控制超时解释该故障。

第六轮 1 项 Compose 整链通过（15:02:44），八项管理员检查后由实际资格/激活服务开放模型，再用普通员工完成一次原生 SSE 请求。Main 私钥登记、Java 原任务/代次准备、原生完整主体绑定的受限 Key 签发/一次领取、真实 thread/turn、物理 mTLS 暂扣、Main 签名确认、唯一发送占用、`COMPLETED` 回执及 Java `CLOSED` 均关联同一执行；Key 最终为 `REVOKED / CONFIRMED`。本地模型响应共八次，其中管理员七次、员工一次；诊断七份费用通过，尚未查询原员工请求的 native spend。

六轮共 56 个所属容器和 12 个 Compose 项目的容器/网络/卷及私有目录已独立确认清理。97 份源码、643 份产物摘要及原始失败见[员工整链报告](../../management/testing/results/litellm-native-diagnostic-employee-20261022.json)。第四轮就绪失败、第五轮流式 400 和更早的多轮 400 不因随后通过而关闭；Desktop 全量两项首次失败也保留。非流式 JSON、供应商 CNY/正式企业预算、长任务换 Key、并发切换及退役仍待验。供应商调用与费用增量均为零，原累计 CNY 1.00 上限不重置。

## 原员工请求费用读回及传输验收范围

费用薄适配器复用原有诊断记录校验，增加普通执行读取：只能由原 Key 快照、原生到期时间和独立提交的发送编号确定查询，固定指纹、部署、路径和时间窗，拒绝多条或身份不符的记录。金额保留原始精度，币种依据仍为 `UNVERIFIED`；Java 不重新计价或增加账本。本增量尚未新增员工费用查询 HTTP 接口或页面。

费用相关 35 项单元通过（适配器 29、诊断读取服务 6）。第七轮在员工 `CLAIMING_FAILED` 结束，Java 收到 CLAIM POST 但只留有 ISSUE 回执，没有 hold/turn 激活；当时未保留领取 HTTP 错误码，根因未知。随后在临时测试代理记录状态、耗时、安全头是否存在及白名单错误码，不保存凭据领取正文。第八轮 1 项 Compose 整链通过（15:49:36），实际普通员工 SSE 完成、代次闭合、原 Key 撤销/查回确认，并从 LiteLLM 原生 `/spend/logs/v2` 一次查得同一请求的成功费用。原发送编号、指纹、部署和路径均匹配，原始金额字符串为 `0.00003`，来自本地合成价格/响应，不能据此宣称供应商人民币结算或正式企业预算通过。

八轮累计 76 个所属容器和 16 个项目的容器/网络/卷及私有目录独立确认清理。101 份源码、242 份本增量产物摘要见[原员工费用报告](../../management/testing/results/litellm-native-employee-spend-20261022.json)；第六轮报告的可覆盖产物此前已复制至独立归档，原摘要全部保持可核对。脚本语法、定向 lint/格式、文档本地链接和差异检查通过；Desktop 生产代码自第六轮未改，不重复全量测试，也不消除前述首次全量失败。第七轮领取失败本次未复现，仍未关闭；第五轮和更早的流式 400 继续保留。供应商调用及费用增量均为零，累计 CNY 1.00 上限不重置。

按用户澄清，L08 明确为“网关验非流式完整 JSON 和 SSE，桌面验原生 SSE 整链”。SSE 事件内容也可以是 JSON；这里非流式 JSON 指一次完整 HTTP 响应。当前桌面成功只覆盖一条正常网关 SSE 路径，已有 ASGI 错误终止/传输异常/到期取消单元不能替代网关独立集成验收。该集成范围、正式 CNY/许可/预算、长任务换 Key、并发切换和安全退役仍开放。

## 网关 JSON/SSE 独立集成与组织预算入口修复

新增显式 `NativeGatewayTransportIT`，使用独立本机 Compose、固定原生镜像、原生组织/用户/Team/三级 Tag 与受限 Key、物理 mTLS。业务 hold/确认由明确测试控制夹具提供，供应商仍是本地响应，不能作为 Main/员工身份或正式企业授权的证据。

第四轮 1 项集成（11 场景）通过：完整 JSON、SSE 客户端收到首段后供应商才允许完成；两种模式均覆盖权威不可用、供应商 401 终止及预算耗尽拒绝；SSE 另覆盖失败事件、截断和实际在途期限取消。预算用例先观察同组织原消费，再把额度下调到正数 `0.000001`，实际 PATCH、读回及两次上游零发送的 422 均通过。原始消费 `0.00005999999999999999` 由原生返回，币种仍为 `UNVERIFIED`，不是人民币结算或准确余额。

前三轮失败均保留：第一轮共享部署在 401 后返回 429，路由冷却符合固定源码，但原始错误类别未保留，不能断言原因已证实；后续各场景使用独立部署，保留原生冷却。第二轮数值 0 预算被产品缺口拒绝，改为正数低于已用金额，不改业务约束。第三轮揭示实际缺陷：Java 正确 PATCH `/organization/update`，自有 `process.py` 却只允许 POST，导致 404；修复为 PATCH，错误 POST/别名仍拒绝，原生鉴权和静默排空保持。新增回归用例在旧镜像确实失败，修复后入口 26 项通过。

新测试镜像 `daswork/litellm-native-policy:246c0e12-budget-patch-v1`，ID `sha256:8d5d95ef09a7eb0f8fa51dbdb6f3f4a075c2c7a7858ef050d2b87cb80ecb311c`；由旧固定镜像离线构建，没有覆盖旧 tag。实际运行清单及八个策略模块摘要与当前源码核对通过。该网关轮使用独立固定镜像；随后工作台默认值也更新为此镜像，并单独完成下面的第九轮整链复验。历史报告保留各自原镜像和来源。

Python 组合 41 项中 40 项通过、1 项失败，失败为原有 `test_installed_router_is_cancelled_with_one_send_to_a_local_provider`：到期取消发生时尚未观察到预期的第一份上游请求。单独复测仍失败，预建客户端的定位尝试未解决，试验源码/结果已冻结并恢复原测试；不放宽 1.2 秒期限或一次发送断言，根因继续开放。独立 Compose 的 SSE 在途期限场景已观察一次真实本地发送、未完成和 `transportFinished=false`，不覆盖或抹去该单元失败。失败/截断的 SSE 可以结束 HTTP 传输，但没有 `response.completed`，两种状态分开记录。

四轮 20 个已记录 Compose 容器、8 个项目的容器/网络/卷均独立确认清理。第四轮冻结 318 份文件（307 份源码），原始结果、摘要、命令和失败保留见[网关传输报告](../../management/testing/results/litellm-native-gateway-transport-20261022.json)。本轮没有修改 Desktop/app-server、已执行迁移或已部署服务；供应商调用和费用增量为零，累计 CNY 1.00 上限不重置。L08 正式 CNY/预算、L09/L11、L16–L23 及 Goal 均未关闭。

### 新策略镜像的完整员工链复验

工作台固定镜像更新为 `246c0e12-budget-patch-v1` 及上述精确 ID，第九轮于 17:39:51 完成，1 项集成通过。原检查准入、八项诊断、七份费用、三类来源、生产激活及默认设置/清除后，普通员工 Main/app-server 完成一次 SSE、一次发送和 Java 代次闭合；原生费用原样读回 `0.00003`，原 Key 撤销并确认。

337 份源码和 440 份文件已冻结，证据对应回退开发前的源码；后续修改须单独验证。九轮累计 86 个已记录容器、18 个项目的容器/网络/卷均确认清理。登录、创建/目录、CNY 审核及模型响应仍是显式本地夹具，币种为 `UNVERIFIED`；正式许可/预算/CNY、短期限 Python 用例和历史失败继续开放。见[新镜像员工链报告](../../management/testing/results/litellm-native-budget-patch-employee-20261022.json)。

## 显式原生模型版本回退

新增独立回退命令与 HTTP 入口，继续复用原激活 worker、版本 CAS、唯一原子回执及恢复流程；预览以 `rollback:true` 与普通激活隔离。V018 保存不可变的历史激活原回执，数据库拒绝缺少历史身份、篡改身份或向普通激活补挂回退身份。V001–V017 内容保持不变。回退目标必须曾成功激活、当前非活动，且重新通过当前凭据、价格、检查及业务资格；不会恢复旧默认或旧授权，也不改写进行中请求的身份。

42 项激活/回退集成、13 项迁移基线和 1 项入口单元通过；覆盖实际并发、资格变化、原目标恢复和提交时 CAS 失败。浏览器激活、回退两项通过，确认禁用状态、原命令重试和只读刷新。后端测试的历史原回执由真实激活产生，但后续版本、新检查及资格为明确隔离夹具；浏览器受理和未知结果使用响应夹具，真实数据库操作数为零。没有启动 LiteLLM 或进行供应商付费调用，不能据此关闭原生回退整链、正式资格或人民币预算验收。

首轮后端两项夹具错误已修正；第三轮数据库正确拒绝缺少历史身份，测试误期待查询异常而非提交异常，现断言精确底层错误并通过。扩大合约首轮 73 项中 72 项通过，一项仍期待已过时的“资格未接通”；修正为草稿缺少活动版本并排除旧原因后，该项定向通过，原全量失败保留。首轮浏览器精确名称匹配未包含加载图标，修正定位器后保留禁用断言并通过。原始结果、256 份最终源码、五轮后端及两轮浏览器归档见[回退报告](../../management/testing/results/litellm-native-model-rollback-20261022.json)。18 个已记录后端容器均确认不存在，两轮浏览器专属标签下容器/网络/卷为空；未声称后端资源清单穷尽。

凭据恢复、实际原生回退与员工链、在途/UNKNOWN 影响、打包唤起及退役仍待完成；旧短期限 Python 用例及历史失败保留。供应商费用增量为零，累计 CNY 1.00 上限未重置，Goal 继续执行。


## 原生 Router 短租约测试准备修正

本轮只调整 `test_app.py` 的已发送请求取消测试。1.2 秒业务租约不变；先用独立本地 Responses 响应预热固定镜像中的 Router，并等待真实原生成功日志回调完成，再安装业务回调和开始受管请求。预热单独计数、不得占用业务 claim；受管调用仍要求一次真实发送、到期取消、连接断开、一次 claim 与 `transportFinished=false`。没有跳过原生日志或增加业务期限。

最终 `test_process test_app test_startup` 组合 41 项通过，单项验证包含在组合中、不累加。此前 41 项中的失败、四次未充分等待的预热尝试和诊断失败均保留，详见[本轮报告](../../management/testing/results/litellm-native-deadline-test-preparation-20261022.json)。安全时序观察发现，预热成功日志约 1.23 秒的延迟执行会占用随后准入的短租约；冷准备耗尽期限时仍应拒绝，本测试专门验证已发出请求后的取消。

固定镜像与生产策略未修改。六个具名测试容器已确认不存在；这不是全部历史诊断容器的穷尽盘点。无真实供应商调用或新增费用，不重置累计 CNY 1.00 上限；正式企业预算及整体计划仍未完成。


## A04 原检查执行凭据只读诊断

新增原生版本头限定的 `GET /enterprise/ai/native-model-checks/{operationId}/execution-key` 和 A04 原检查“执行凭据诊断”卡片。当前 Web 企业管理员在同一组织锁下读取原意图与最新日志，白名单只包含专用诊断主体/祖先 Tags、原模型/路由/端点、期限及观察和清理状态。读取不签发、领取、刷新原生 Key 或调用模型；原有查回/清理仍在原业务入口。

签发主体不冒充员工，当前主体和执行授权显示未核验；模型绑定一致不授执行资格。缺少来源的原生创建时间、业务撤销时间为空；最新 UNKNOWN/MISSING、指纹冲突或原身份未登记时不带回旧的到期读数。浏览器读取失败、错绑或失权清除旧展示。

最终 9 项单元与 1 项真实 PostgreSQL 原日志集成通过，1 项 Chromium 响应夹具通过；管理端应用/测试类型、lint 和生产构建通过。单元补齐两个旧费用夹具的绑定查询，集成的旧迁移数量断言由 14 更新到 18；第二个意图集成方法未运行。浏览器首轮功能通过，但我选用的标签含非十六进制字符，使全局回收钩子报错；独立核对无残留后以合法标签完整重跑通过。两轮 Java/浏览器源码、原始报告及失败均保留，详见[机器报告](../../management/testing/results/litellm-native-check-key-diagnostic-20261022.json)。

浏览器的检查/凭据响应为明确夹具，不代表同次实际 LiteLLM 查询；原日志集成中的操作读取为夹具，正常 SQL 来源约束及当前管理员核验保留。两轮浏览器标签下容器/网络/卷为空，四个已记录后端容器不存在；后端盘点不作穷尽声明。无真实供应商调用或新增费用，累计上限不重置。L22 的员工任务凭据、A09、CSV 及整体计划仍未完成。


## 员工任务凭据只读查询

新增正常企业管理员 Web 的任务/代次凭据分页和单业务凭据查询，带唯一原生版本头。列表来自原 PG 生命周期，不读取每一条原生 Key；详情使用原协调器并核对原 service/gateway/admin origin/证书身份，在事务外查询原生 API。返回前重新验证原管理员会话和业务凭据版本，期间撤权返回 VERSION_CONFLICT；换网关不能把旧 Key 误判为缺失。

管理端 `/admin/task-keys` 只按已有任务 ID 查询，不开放新建、复制、再次领取、续期或撤销。界面区分业务创建时间、历史签发回执到期、本次原生观察、业务撤权和清理确认。最新原生异常为 UNKNOWN，不泄漏异常原文；缺失不改变原业务状态，当前主体及执行授权保持未核验。完整 A09/原生日志关联和 CSV 尚未接入。

最终 1 项入口单元、2 项真实 PostgreSQL/Redis 集成、2 项 Chromium 通过；浏览器一项实际 HTTP 验证空任务/未知任务/非法查询无写入，另一项凭据页面为明确响应夹具。新集成沿用原签发流程，原生适配器仍为明确夹具；同时验证原签发/领取并发用例。管理端应用与测试类型、lint、生产构建通过。首轮 Mockito 重设行为触发旧校验、NodeNext 类型模块引入值依赖、表格重复标题定位器失败均修正并保留，未放宽业务规则。详见[机器报告](../../management/testing/results/litellm-native-task-key-diagnostic-20261022.json)。

六个明确记录的后端测试容器均不存在，两轮浏览器专属标签的容器/网络/卷为空；不作全环境盘点声明。没有实际 LiteLLM/供应商调用、Desktop 或迁移修改，新增费用零，累计 CNY 1.00 上限不重置。L22 和整体 Goal 仍在执行，后续继续任务生命周期来源及 A09 接线。

## A09 已有任务、代次与准入事实

管理端 `/admin/traces` 已接正常 Web 企业管理员只读入口，原 `/admin/task-keys` 保留为同页入口。页面读取原 PG 任务、当前代次指针、分页代次及原准入记录，并按持久化准入记录 ID 查看详情；逻辑请求参考相同的记录不会合并。当前来源为受信业务 PG，原生日志保持 UNLINKED，采集水位为空，业务完成和工具时间线尚未接入；网关传输结束不能当作业务成功。

最终 1 项入口单元、2 项真实 PG 集成和 3 项 Chromium 通过，管理端类型、测试类型、lint、生产构建通过。浏览器包含实际 Java HTTP 的空任务/代次/准入查询，非空追踪及凭据页面为明确响应夹具。原准入集成沿用隔离业务/运行时权威夹具；首轮新用例创建第二个根部门被约束拒绝，修正为使用原根部门后通过，生产约束未修改。来源、原失败及限制见[追踪报告](../../management/testing/results/litellm-native-task-trace-20261022.json)。

四个确切后端测试容器不存在，浏览器标签 a04e2201 下容器/网络/卷为空；不作全部历史资源盘点声明。本轮无原生或供应商调用、无新增费用，未修改 Desktop 或迁移。后续继续所选原请求的原生日志只读查回，L22、CSV、当前主体/授权及正式预算验收仍开放。


## 原准入请求日志单独查回

原请求新增管理员只读接口及页面卡片。只能沿原已提交发送的凭据、网关和不可变 owner 定向查回，原生 I/O 在 PG 外；回传前重验同一 Web 会话、当前账号和原请求/凭据版本。未发送不查询，原始金额保留精度与 UNVERIFIED，缺失不推断零费用，原生成功不推断业务完成。查询不写关联或金额账本，不发起推理；PG 列表仍为 UNLINKED，业务结果和水位未接入。

30 项单元（入口 1、原生适配器 29）、2 项真实 PG/Redis 集成和 3 项 Chromium 通过，前端类型/lint/生产构建通过。后端原生 API、当前会话与运行准入权威为明确测试夹具；浏览器非空响应同样为夹具，实际 HTTP 检查空列表、未知对象和参数白名单。本增量没有实际 LiteLLM/供应商调用，不能替代正式原生、人民币费用或企业预算验收。首轮新测试遗漏任务限额，被生产约束拒绝，现只补独立测试任务的冻结限额，未改生产规则。

两轮后端各冻结 371 份源码、380 份文件，前端冻结 454 份源码及共 524 份文件。六个精确后端容器确认不存在，浏览器 a04f2201 标签的容器/网络/卷为空。首份资源审计遗漏 Docker 的另一种“不存在”文案而记录 ERROR，原件保留，修正后的独立只读审计确认清理；没有改动其他资源。详细原始来源及摘要见[日志查回报告](../../management/testing/results/litellm-native-task-request-log-20261022.json)。当前主体/授权诊断、持久关联、CSV 及其他计划项继续开放，累计 CNY 1.00 上限不重置。

## 员工凭据当前主体和模型授权诊断

在原员工凭据只读详情中增加三份独立本地事实：当前企业/用户/直属 Team/完整祖先路径和组织/策略版本；复用 D01 的当前业务模型授权及拒绝来源；当前活动模型版本、价格版本和路由与原签发集的比较。原生 I/O 后在最终组织锁事务内读取，原会话/凭据版本重验保留。主体来源为受信业务 PG，不声称刚核验原生成员；D01 允许不表示历史 Key 可运行，实际执行授权仍 NOT_CHECKED。公开版本全部使用十进制字符串。

4 项单元和 4 项实际 PG/Redis 集成通过，包含原绑定变更/缺祖先拒绝、原生日志和旧凭据只读回归；三项 Chromium、Oxlint、源码/测试类型和生产构建通过。实际组织移动在原生查询期间提交后，返回当前新路径和历史旧快照；真实生产资格缺少激活原回执时仍拒绝。正向资格为明确独立夹具，原生 API/非空页面也为夹具，没有 LiteLLM 或供应商调用。

首轮前端误用 ESLint，未执行 lint，已保留原结果并改为项目 Oxlint。首轮后端发现诊断内部的主体解析异常通过嵌套事务把最终只读事务标为 rollback-only；现提供仅供该诊断使用的既有事务读取入口，仍执行同一锁和校验，原执行 resolve/requireCurrent 的事务行为不变。测试同时补上生产已配置的组织控制监听器。两轮后端与两轮前端源码/结果独立冻结，八个精确后端容器不存在、a0402201 浏览器标签资源为空；来源和失败详见[当前状态报告](../../management/testing/results/litellm-native-task-key-current-state-20261022.json)。执行准入、持久关联、CSV 和完整 MF10 等继续开放，不重置 CNY 1.00 累计上限。

## 企业概览与原生日记录参考

企业管理员首页已接日期范围和原生全 Key 总计/日记录，新增唯一原生版本头的 `/enterprise/ai/overview`、`/enterprise/ai/usage/summary`。日期包含两端最多 31 天，原生企业和独立诊断组织均由服务端确定；不接收浏览器原生筛选。读取前锁定受信组织映射，原生 HTTPS 查询在 PG 外，回传前重验同一 Web 会话、管理 origin、账号和组织版本。部门/员工/Desktop 拒绝，部门首页没有全企业计数。来源异常、错绑、UNKNOWN 或失权隐藏旧结果；不写主体、Key、费用或控制动作。

固定原生组织查询忽略上海日界调整，按存储的日期标签分组；传 `timezone=-480` 不能修正。原生 token/费用默认零没有 presence 证明，组织日表也包含多种调用，原始金额没有逐条合格 CNY 身份。因此页面分别显示参考记录及未核验原因，业务指标未接、CNY=null、上海趋势不可用、完整性未知。没有把原生日记录或预算 spend 改名为已确认模型用量，也不新建计价/采集平台填缺口。来源摘要及限制见[核验说明](../../management/testing/native-source-contract/native-usage-source.md)。

5 项单元、8 项真实 PG、1 项实际 LiteLLM API、2 项 Chromium、6 项离线来源断言通过；前端 Oxlint、源码/测试类型和生产构建通过。真实原生 API 使用隔离模拟许可和手工合成日记录，覆盖多 Key 总计不受 Top Key 限制、诊断/其他企业隔离、当前预算计数器归零后历史日记录保留，以及空范围仍不具零值资格；没有发起推理。浏览器包含真实 Java HTTP 缺口/过滤/权限验证，非空数据为明确响应夹具。首轮新 PG 测试因 Mockito 泛型 varargs 推断错误令初始化夹具失效，修正为局部 String 后八项通过，生产约束未改；首轮浏览器标题定位器匹配隐藏测量单元，改为列标题定位后通过。原失败均保留。

三轮后端、两轮前端及离线来源分别冻结。首份前端清单包含 32 份构建生成的 .umi 文件，原清单保留，独立验证排除这些生成文件后确认 459 份真实来源未变；后续清单直接排除生成目录。浏览器与最终 JAR 摘要一致，668 份生产 class 逐份一致。七个精确后端容器不存在，源码标签 a0412201、浏览器标签 a0422201/a0422202 的容器/网络/卷为空，不作全环境盘点声明。详情见[概览报告](../../management/testing/results/litellm-native-usage-overview-20261022.json)。无 Desktop/迁移改动、无新增供应商调用或费用，CNY 1.00 累计上限不重置；L21、历史人员/部门用量、正式费用/许可/预算和整体 Goal 继续开放。

## 企业概览同查询 CSV 导出

L22 新增原查询导出：GET 概览即时签名完整响应和原 Web 权限范围，不写快照；用户明确 POST 后保存固定列 CSV。原 snapshotId 同时为导出 id，不重新查询原生统计，重复相同请求返回原文件。签名密钥缺失只禁用导出；回执丢失只 GET 原 id。查回和下载重验原账号/authVersion/Web origin、组织版本、企业映射及诊断隔离配置；跨会话 404、范围变化 409、失权拒绝、到期 410。前端核对元数据和文件 SHA-256，账户/查询变化隔离迟到结果。

V019 只保存明确生成的短期文件，V001–V018 与前一增量冻结来源逐份一致。固定白名单总计/日记录含来源和缺口，未知数值留空，原生金额不改成人民币；引号/换行及前导空白/控制符/BOM 后的公式前缀处理有验证。最多 10000 行、4 MiB、原 asOf 后 24 小时，应用统计 90 天上限可能更早到期；因日界未知，按查询起日 UTC 零点减 14 小时计算保守边界，后生成不能续期。数据库禁止改写和未到期删除，定时批量清理到期文件。此限制不证明原生保留期或完整性，不是预算历史或正文存储。

最终代码 8 项单元、14 项真实 PG、3 项 Chromium 通过；本轮首轮另有 14 项迁移基线通过，V019/基线测试后续未变。浏览器真实 POST 提交后返回注入的 503，再只查原导出；重建实际后端 JVM、保留原 PG/Redis 和页面会话后成功下载，其他 Web origin 404、签名响应篡改 409。统计非空页面仍为明确响应夹具，本轮没有实际 LiteLLM 或供应商调用。

首轮到第三轮后端均通过，依次补充签名密钥缺失场景和毫秒 asOf，避免 PG 微秒归一化影响前端核对。首轮浏览器三项通过后，复核发现 Map.of 的字段迭代顺序不能作为跨 JVM 的持久权限摘要；改为固定排序并新增重启下载验证，第四轮后端和第二轮浏览器通过。初次静态检查 shell 没有 errexit，保留日志后将 Oxlint、应用/测试 TypeScript 分别执行，均明确退出 0；生产构建通过，后续只有测试文件变化，复用资产逐份核对一致。

四轮后端和两轮前端分别冻结来源/结果，十个精确后端测试容器不存在，两轮浏览器专属标签的容器/网络/卷为空。详情、产物 SHA 和验证边界见 [CSV 报告](../../management/testing/results/litellm-native-usage-csv-20261022.json)。新增模型调用 0、费用 0，CNY 1.00 累计上限不重置。完整 CNY/上海日界/人员部门历史统计、A09 持久关联、实际执行准入、退役及全链交付继续开放；整体 Goal 未完成。

## L21 原生耗时样本来源

CSV 增量后继续核对可得耗时。固定 LiteLLM 的日写入仅记录成功、非内部调用、有效非负整数 request_duration_ms 的计时；失败/缺失/非法值不计，合法 0 毫秒计 1 个样本。原生日总毫秒只能除以 timed_requests（metadata 名为 total_timed_requests），不能除以全部请求，也不能从日平均计算 P95。该来源不包含 TTFT 或逐请求百分位；其调用类型和原生日界仍有原有缺口。

新增断网探针，校验四份实际原文件摘要后提取并执行纯 helper 原函数体：9 项用例及 5 组写入/汇总/映射/default 等来源检查通过，原文件、有限行号证据、脚本及结果分别归档。固定镜像 ID 已核对，a0442201 标签容器/网络/卷为空。没有运行完整写入 worker、原生 API 或模型，没有新增应用 DTO/页面/CSV 耗时字段；这些接线及真实来源验证继续执行。详见[来源说明](../../management/testing/native-source-contract/native-usage-timing-source.md)和[机器报告](../../management/testing/results/litellm-native-usage-timing-source-20261022.json)。新增调用/费用仍为 0，L21 和整体 Goal 保持开放。

## L21 成功调用耗时参考接入

将原生总毫秒/有效样本数接入同一企业受权查询的总计与日记录，并显示在概览和原签名快照 CSV。平均值按样本数加权、最多 3 位小数 HALF_UP，用精确字符串传递，前端以 BigInt 复核。有效 0 毫秒保留，无样本平均未知；非法计时、缺字段或总日冲突只隐藏耗时，保留已核验计数。失权、错范围和来源整体异常沿原逻辑隐藏旧查询。未新增采集链、费用账本、迁移或桌面模型路径。

11 项单元、14 项真实 PG、1 项实际 LiteLLM API 及 3 项 Chromium 通过，前端 Oxlint、源码/测试类型和生产构建通过。实际 API 使用隔离模拟许可与合成日记录：10000 毫秒/5 样本平均 2000，单日 10000/4 平均 2500，合法 0/1 为 0，空日期无样本；诊断/其他企业隔离及预算计数重置后保留历史通过。浏览器非空计时为明确响应夹具，真实 HTTP 验证原 CSV 丢回执只查回、重建 JVM 后原会话下载。完整 writer、供应商实际耗时、样本覆盖、TTFT/P95 仍未验证，CNY/上海日界等缺口不变。

两轮后端、两轮前端分别冻结来源与结果，浏览器 JAR 与实际 API 构建摘要一致，677 份生产 class 保持一致，全部 19 份迁移未变。五个精确测试容器不存在，实际 Compose 标签 a0452201 的容器/网络/卷为空；首次资源审计缺 Docker 路径、第二次浏览器标签键错误的记录保留，第三次按真实配置重新核对。原来源探针 9+5 结果继续引用此前冻结报告，不计本轮重跑。详见[耗时接入报告](../../management/testing/results/litellm-native-usage-timing-20261022.json)。新增供应商调用/费用均为 0，累计 CNY 1.00 上限不重置，L21 和整体 Goal 继续开放。

## 执行计划的期限测试记录校正

复核旧传输报告时发现，计划仍将短期限用例列为待定位，但已有后续[期限准备报告](../../management/testing/results/litellm-native-deadline-test-preparation-20261022.json)及原 `test_process test_app test_startup` 41 项通过记录；当前测试 SHA 与该报告一致。现同步两处过时描述，历史失败报告不改写。这次额外复核单项 1 项、`test_app test_native test_policy` 36 项均通过，属于补充验证，不再计为新实现或新的 41 项结果；日志/来源分别保存在 `/tmp/litellm-a04-deadline-regression-attempt-01-20261022`、`/tmp/litellm-a04-deadline-regression-attempt-02-20261022`。两轮专属标签资源为空，无供应商调用；生产期限及 L10/L23 其他门禁保持原要求。


## 原请求原生日志耗时接入

继续 L21/L22，在既有原请求受权查回中接 `request_duration_ms`，Java 仅接受原生 Int 范围内非负整数，页面保留十进制字符串及合法零。原生接口会为数据库空字段按起止时间补算，应用不重新相减；缺失/异常只令耗时未知，原费用、状态和身份独立保留。首 token 时间没有可信流式标记，completionStartTime 又存在结束时间回退，因此维持 UNKNOWN，不读正文或新建采集链。原权限、原网关与发送归属、PG 外查询及返回前会话/版本核验不变。

36 项单元、1 项真实 PG/Redis 原请求权限回归、1 项实际固定 LiteLLM HTTPS/Prisma/PG 合成日志测试和 3 项 Chromium 通过。实际 API 验记录 1234、合法零、空字段回退为 2000、负值局部未知；浏览器非空日志为明确响应夹具，核对展示、缺失/伪造/超范围拒绝、错绑/失权清值和只读行为。前端 Oxlint、源码/测试类型及生产构建通过。首轮测试断言误加另一 DTO 导致编译失败、pnpm 启动器 fetch 失败及资源审计预期五个但实际六个容器的错误均保留；分别修正测试作用范围、直接运行已有本地同等检查、按两个 JVM 各自清理容器的六个精确 ID 核对，未修改生产规则。

六个精确容器已不存在，两个本轮专属标签的容器/网络/卷为空，实际 API 与浏览器使用同一 JAR，678 份生产 class 和 19 份迁移保持一致。本轮供应商调用 0、费用增量 0；实际 API 使用模拟许可与合成日志，不执行完整 writer 或真实模型，不计正式企业/CNY/TTFT 验收。结果见[接入报告](../../management/testing/results/litellm-native-request-timing-20261022.json)，合同见 [T01 2.12](litellm-a04-t01-contract-checklist.md#212-原请求原生日志耗时参考)，来源见[核验说明](../../management/testing/native-source-contract/native-request-timing-source.md)。整体目标继续开放。

## L09 同代次首次换 Key 的内部准备

增加内部 `NativeCredentialReplacementIntentService` 和 V020 的不可变替换关系。从仍有效、已实际激活的原准备 Key 冻结同一 task/generation/binding/lease 下的唯一候选，复用当前身份/会话/实例、模型与组织授权、策略/目录、租约序列、任务期限和停止/认证终止核对；提交前重核。候选、网关归属、事件与关系同事务持久化，同号只回原元数据，并发另一候选或变更意图拒绝。没有虚构逻辑请求或发送次数，不改原 Key 到期、租约、任务版本/累计限额、原准备和已发送请求事实。独立续租后准备要求实际新序列，旧签名请求不改写。

此阶段没有公开签名轮换接口，不生成原生 Key、不交付材料、不切换 Main 通道或声称已采用。通用签发和 PG 明确阻止候选发送，未发送候选可撤销，旧 Key 保持独立。当前仅是原准备 Key 的首次替换意图，公开签名续租/轮换、候选签发/一次领取、多次采用链、Main 缓存更新、真实请求采用证明和采用后撤旧仍待接通。桌面继续按原期限停止，G01/G02 和完整 L09 保持开放。

最终 5 项单元及 73 项不同的 PG/Redis 检查通过：15 项基线、27 项替换准备/原业务准入、31 项现有 Key 生命周期。第一轮新触发器的 old 别名与 OLD 内置记录冲突，1 失败/5 错误；改为 original_key 后原 27 项整组通过。第二轮扩大现有生命周期检查，30 项通过，唯一失败为旧用例写死 14 份迁移而实际 20；改为重复迁移前后完整历史相同后，仅该项第三轮通过。重复不累加，不称一次全套通过；681 份生产 class 在第二、三轮相同。V001–V019 字节不变，V019→V020 升级、故障回滚和重复执行通过。

14 个日志返回的精确容器 ID 均已独立确认不存在，未操作共享环境。首次审计因 exec 默认 PATH 找不到 Docker CLI，补齐路径后只读核对通过，原失败保留。没有真实 LiteLLM、许可或模型调用，没有新增供应商费用，原 CNY 1.00 上限不重置。未修改 Desktop/app-server，不宣称预算、CNY 或长任务验收。源码、原日志/失败、逐项结果和资源核对见[本轮报告](../../management/testing/results/litellm-native-key-replacement-intent-20261022.json)，合同见 [T01 2.13](litellm-a04-t01-contract-checklist.md#213-同代次首次换-key-内部准备)。

## L09 Main 签名续租与首次候选准备（2026-10-23）

Java 增加 DESKTOP_CREDENTIAL_REPLACEMENT_V1 独立签名合同，Main 自动调用仍待接线。接口要求 Main 提交 schemaVersion、原 operation/task/generation/preparation/instance、当前任务版本及租约序列；Java 只从本人原准备记录确定旧 Key、binding 和 lease，并从 operation 派生候选/交付编号。挑战最长 60 秒且不超过原 session/proof，一会话最多 8 个未消费挑战。签名覆盖 profile、方法、路径、正文摘要、nonce、服务端期限、企业、会话、实例及原操作，不能移作签发/领取或其他任务。

POST /desktop/ai/tasks/{taskId}/generations/{generation}/credential-replacement/challenges 创建或只读返回原挑战，POST 相同前缀 /credential-replacement 消费签名。当前身份、原准备/真实激活、模型和组织授权、策略/目录、原有效 Key、租约序列及累计执行期限均须可核对。租约 CAS 续一次、V020 唯一候选、V021 原结果与审计同一短事务提交，提交前重核；失败不留下半次续期。原 Key 到期、task/generation、累计限额、原准备和已发送请求不变；旧未发送签名不能改写成新租约序列。

GET /desktop/ai/credential-replacements/{operationId} 只查原快照，包括原续租前/后序列和当时的到期、候选 ISSUING；永久拥有者的新有效桌面会话可查回，其他人不可见。签名重放只提示查原操作，GET 不续租、不取 Key、不查询 LiteLLM；状态字段明确 executionAuthorized=false、adoptionState=UNCONFIRMED。有效签名但来源/版本已失效保存 REJECTED 原结果；认证失效或事务整体失败不把副作用变成成功。回执不确定时仅查原号，不自动重发。

V021 增加不可变挑战/原结果和消费必须有回执的延迟约束，扩展统一操作编号命名空间；ACCEPTED 原结果必须与本事务的实际续租事件、候选、替换关系、原拥有者及当前任务版本一致。原 V001–V020 字节不变。没有候选原生签发/领取、Main 通道切换、实际请求采用或撤旧；V020 的候选发送屏障继续生效。桌面仍按原到期停止，不宣称已完成透明轮换、长任务或 G01/G02。
10 项单元及 67 项不同集成检查最终通过：16 项数据库基线/升级、27 项既有替换/业务准入、18 项新签名续租业务、6 项实际 HTTP。第一轮默认沙箱禁止回环 HTTPS bind，3 项单元通过、5 错误且未启动集成；后续使用获准的本地测试执行。第二轮 8 项单元通过，61 项集成中 50 通过、6 失败/5 错误：接受回执直接送审计触发已有通用凭据保护，四项 HTTP 在旧迁移数夹具即停止。改为复用原脱敏白名单投影，不放宽审计保护；迁移夹具改为当前声明文件名。第三轮 10 单元、24 集成全部通过；基线和原 27 项代码未变，沿用第二轮结果，不重复计数或宣称一次全套通过。

688 份生产 class 已核对；第二至三轮生产变化仅审计投影的可见性与控制服务的投影调用。463 份测试源码冻结、每轮日志/JUnit/失败及最终逐用例结果均保留。三轮日志中的 14 个精确容器均已确认不存在，无共享环境写入。过期挑战采用明确旧时间戳夹具，不缩短生产期限。正向续租是实际 PG 业务组件验证，HTTP 覆盖拒绝、归属和回滚；没有实际 LiteLLM、许可证或供应商调用，新增费用 CNY0.00，累计 CNY1.00 上限不重置。完整源码及边界见[签名控制报告](../../management/testing/results/litellm-native-key-replacement-control-20261023.json)。

## L09 独立签名的候选签发与一次领取（2026-10-23）

在原签名续租/首次候选回执上增加 DESKTOP_REPLACEMENT_KEY_ISSUE_V1 和 CLAIM_V1 两份合同，不能复用续租签名；Java 从原回执解析候选、delivery、任务和网关，客户端不能选 Key/binding/lease。授权消费、原结果和脱敏审计先原子提交，实际原生创建在 PG 外复用原 coordinator 的单次发送；加密 Redis 短期交付及 CLAIMING/GETDEL/CLAIMED 一次领取复用原生命周期。每个提交点重核原执行、当前身份/授权、模型/策略/目录、任务版本、续租序列和累计期限；审计失败或事务内撤权全部回滚。

丢原生创建回执保留 ISSUE_UNKNOWN，不能重发或通过查询恢复明文。领取回调结束清零，输出失败撤销候选并失效原交付；原 Key 保持独立。创建期间失权不发布材料，UNKNOWN/PENDING 须由原撤销/核对流程确认清理，不能当成资源已删除。原 GET 只返回动作授权快照和候选当前非秘密状态；ACCEPTED、ACTIVE 或 CLAIMED 均不证明执行采用。候选业务请求准入仍拒绝，Main 自动调用、私有通道/缓存切换、实际请求采用、撤旧和多次采用链尚未开发。桌面仍按原期限停止，L09/G01/G02 保持开放。

V022 增加独立挑战/回执、每候选每动作唯一接受、消费必有回执和统一操作编号保护，只为各自已签名且当前来源有效的候选开放原生发送/交付分支；通用入口仍拒绝。V001–V021 不改。最终 10 项单元和 101 项不同集成通过：17 项基线/升级、33 项原续租/候选准备、14 项新签发/领取、6 项实际 HTTP、31 项原 Key 生命周期。第一轮 99 项集成中 90 通过、2 失败/7 错误：新夹具写死任务版本 2，但准备和真实激活已推进至 3，正确地在发送前被拒绝。改为读取当前版本，增加陈旧版本/序列专门拒绝用例，并补全模拟生成异常时的材料清零；未改生产校验、时钟或迁移。第二轮 10 单元及全部 14 项新集成通过，含此前被版本问题遮蔽的撤权检查；其余结果沿用第一轮，不重复计数或宣称一次完整后端通过。

两轮各冻结 468 份来源；696 份生产 class 摘要完全相同。日志、逐用例 JUnit、失败和二进制摘要保留，15 个精确测试容器均已确认不存在，无共享环境写入。正向为实际 PG/加密 Redis 业务组件，原生 API 和登录传输是明确模拟输入，HTTP 覆盖拒绝和边界；没有真实 LiteLLM、许可证或供应商调用，新增费用 CNY0.00，累计 CNY1.00 上限不重置。详见[签发与领取报告](../../management/testing/results/litellm-native-key-replacement-delivery-20261023.json)与 [T01 2.15](litellm-a04-t01-contract-checklist.md#215-独立签名的候选签发与一次领取)。

## L09 实际原生认证与候选受限暂扣（2026-10-23）

V023 增加实际 post-auth 指纹与原 hold 的不可变关联，保留 service/gateway、凭据、logicalRequestId、thread/turn 和摘要；PG 固定首次观察时间，不保存正文或明文 Key。已分别签名准备、签发并领取的首次候选，经可信 mTLS post-auth 入口和当前原业务来源重核后可进入 HELD；本人 Main 可按精确归属发现。通用观察不能放行候选，提交时缺实际认证关联被拒绝；候选确认/发送仍关闭。未领取、授权/会话/策略/旧或新 Key 失效均拒绝，晚期撤权或记录失败使暂扣与来源全部回滚。

原 Key、原准备、task/generation、累计限额和旧请求事实不改写；原认证、Main 确认与一次发送继续执行原规则。该来源证明受信网关已用候选认证，尚不证明 Main 已采用；不撤旧，也不构成 A11 完整采集链。Main 自动续租、私有通道/缓存切换、签名采用、撤旧与多次采用链仍待开发，L09/G01/G02 开放。

10 项单元与 51 项不同集成通过，包含 18 项基线/升级及新候选认证、原业务授权/发现、原生认证和实际 mTLS 发送链回归。原 V001–V022 SHA-256 全部一致；冻结源码、命令、日志/JUnit、二进制及精确容器回收保留。只使用隔离 PG/加密 Redis 和明确原生 API/登录等夹具，没有真实 LiteLLM、许可证或供应商调用，没有写共享 Compose。新增费用 CNY0.00，累计 CNY1.00 上限不重置。见[认证来源报告](../../management/testing/results/litellm-native-key-authentication-observation-20261023.json)与 [T01 2.16](litellm-a04-t01-contract-checklist.md#216-实际原生认证与候选受限暂扣)。

## L09 Main 签名采用与旧 Key 业务撤权（2026-10-23）

Java 复用原实际 hold 的 Main 确认签名，V024 留存实际候选指纹/认证 hold/归属/租约序列/确认摘要的不可变采用事实。在同一短 PG 事务激活实际 turn、采用候选并复用既有撤权服务撤销旧 Key 新请求权限与交付，候选采用提交后才可一次发送。未领取、无实际认证、签名错误、来源失效和独立 SQL 确认均拒绝。并发只采用一次；审计失败或晚期撤权回滚确认、采用、撤旧和事件，原 hold 可在当前期限内重新正常确认。

旧已发送请求保留 UNKNOWN 和完成收尾。新 Key 的后续认证/确认/发送不依赖旧 Key 存活或删除，后续 GOAL turn 仍走实际激活；原准备、generation 首次激活、任务版本和累计限额不改写。丢回复查询不重新采用或恢复一次发送许可，原 ISSUE/CLAIM 快照不改写成当前采用。原生清理先为 PENDING，既有显式核对在删除 API 夹具确认后才记 CONFIRMED。本轮没有新增自动清理 worker，结束时采用 Key 的清理、多次采用链和 Main 自动续租/领取/通道/缓存切换仍未接通，L09/G01/G02 开放。

10 单元和 65 集成通过，含 19 项基线/升级、46 项采用及当前来源/发现/原 mTLS 回归。V001–V023 SHA-256 全部一致；冻结来源、命令、日志/JUnit、二进制和精确容器回收均保留。仅隔离 PG/Redis 与明确原生 API/登录夹具，没有 Electron 自动轮换、真实 LiteLLM/许可证/供应商验证，未写共享 Compose。供应商调用增量 0、费用 CNY0.00，累计 CNY1.00 上限不重置。见[采用报告](../../management/testing/results/litellm-native-key-adoption-20261023.json)与 [T01 2.17](litellm-a04-t01-contract-checklist.md#217-main-签名采用与旧-key-业务撤权)。

## L09 轮换 Key 的签名清理（2026-10-23）

V025 让 Java 和既有 PG 回执守卫共用清理来源函数，接受本人原凭据动作或候选 ISSUE/CLAIM 已接受回执；不接受准备操作、拒绝回执或任意 Key。沿用独立 Main 清理签名，当前合法会话可在业务授权/策略/任务/网关撤回后清理旧目标，也可清理旧会话候选，不授予材料/运行/发送。撤权、交付失效、签名消费、回执和审计同事务提交；审计失败或晚期会话撤回整体回滚，候选签名不能改为清理原 Key。

事务外复用原 coordinator 的原生删除。配置不可用或未确认删除保持 PENDING；GET 不重试，另一个明确签名清理命令才能继续核对，收到确认后才为 CONFIRMED。采用事实、原准备、任务限额和已发送请求保留。Main 自动轮换、通道/缓存切换、多次链、自动/结束时调用和自动清理 worker 仍待开发，L09/G01/G02 开放。

12 单元、55 项不同集成最终通过，含 20 项基线和候选/原 Key 清理、采用及原 HTTP/mTLS 回归。首轮保留 1 项测试夹具重设桩导致的空指针错误；只修测试后，原失败项定向复测通过，697 份生产 class 的 SHA-256 两轮一致。上述通过数按不同用例汇总，不表示一次整套通过。 冻结来源、原命令/日志/JUnit、二进制与精确容器回收保留，V001–V024 SHA-256 全部一致。原生 API/登录为明确夹具，未运行 Electron/真实 LiteLLM/供应商或全套后端/Desktop 检查，未写共享 Compose。供应商调用增量 0、费用 CNY0.00，累计 CNY1.00 上限不重置，见[清理报告](../../management/testing/results/litellm-native-key-cleanup-20261023.json)与 [T01 2.18](litellm-a04-t01-contract-checklist.md#218-轮换-key-的签名清理)。

## L09 Main 轮换签名客户端（2026-10-23）

Main 已补独立签名续租、候选 ISSUE/CLAIM 和原操作只读恢复。先保存冻结意图，再取挑战签名；候选动作绑定原接受续租、任务版本/租约序列、当前会话/实例及精确候选/交付。丢响应或领取回调失败只查原号，不重发或重领；受限字节消费者校验无缓存合同并清零材料，Renderer 无新增入口。

新增 16 项 proof 与 44 项客户端测试，另回归原身份 115 项；修正新测试的 null 参数、未用变量和返回类型后，包含两份未修改图像测试的最终定向 191 项通过。首轮完整 npm test 的 Vitest 为 3726 通过、2 失败、3 跳过；两份失败文件不在本次改动内，原文件串行复测全通过，未改变超时或断言，完整套件仍记失败，不推断根因。后续未被 npm test 执行的发布/参考分析/Codex 脚本已单独运行，44/10/35 项通过。最终类型检查通过，完整 lint 0 错误/582 警告，本次四份代码文件 0 错误/0 警告；运行时边界和协议合同校验通过。

两轮各冻结 1829 份来源；轮次间只改两份新测试，Main 生产代码 SHA-256 相同，原始命令/失败/日志/JSON 与 Node 身份均保留。没有运行实际 Java/PG/Redis、Electron 换 Key、LiteLLM 或供应商链路，未修改 app-server 或共享 Compose。供应商新增调用 0、费用 CNY0.00，累计 CNY1.00 上限不重置。TaskService 自动调用、持久轮换日志、私有通道/原生缓存、多次采用链及自动/结束清理仍待开发，到期停止和 L09/G01/G02 门禁保留。

原始证据见[Main 客户端报告](../../management/testing/results/litellm-native-main-replacement-client-20261023.json)与 [T01 2.19](litellm-a04-t01-contract-checklist.md#219-main-轮换签名客户端)。

## L09 Main 轮换持久日志（2026-10-23）

Main 私有 ThreadOwnerStore 已增加独立续租/首次候选和 ISSUE/CLAIM 的原子日志：原意图与会话先落盘，规范回执精确关联原准备、任务/代次、版本/序列及候选；已知原回执不可改写。未知或已接受候选不能另建，明确拒绝保留后可另立独立意图。同号重开只返回原元数据，任务结束后可接收迟到原回执，新动作仍要求未到期且已确认的 ACTIVE turn；停止、未知和终态均拒绝。

领取交付与接受回执先同次保存为 CONSUMING，再推进 CONSUMED；错误保留 CLEANUP_REQUIRED，不重置、重领或保存明文材料。陈旧普通任务保存会保留最新原子日志；轮换编号同时避开所有预留聊天/停止步骤和其他任务编号，候选清理日志绑定精确 ISSUE/CLAIM。原准备/turn 意图、任务版本和累计限额不变，动作接受/交付不代表原生采用。

此轮未接 TaskService 自动调度、私有通道/原生 bearer 缓存切换、多次采用链或结束清理；没有修改 app-server、Java、共享 Compose 或运行供应商调用，新增费用 CNY0.00，累计 CNY1.00 上限不重置。完整 Goal 和 L09/G01/G02 继续开放。来源与验证见[持久日志报告](../../management/testing/results/litellm-native-main-rotation-journal-20261023.json)与 [T01 2.20](litellm-a04-t01-contract-checklist.md#220-main-轮换持久日志)。

新增 28 项日志用例通过；完整 Desktop 为 3753 通过、3 失败、3 跳过，未记整套通过。三份未改动失败文件原样串行复测为 135 通过、1 失败：图表/历史回放两文件 128 项通过，诊断文件 7 通过/1 失败，原 no-stream-deltas 通过，但正向套件返回 UNKNOWN，根因未确定。最终类型检查、完整 lint（0 错误/582 警告）、44/10/35 项 Node 合约和运行时/协议检查通过。

第一轮 290 项定向通过后，补同任务预留编号校验和 7 项用例；第二轮 28 项通过，但新 stop 夹具多带 clientTaskId 导致类型错误。仅删除该测试字段后进入第三轮，生产代码与第二轮相同，未修改失败文件、断言或期限。三轮各冻结 1830 份范围内来源，完整日志/JSON、原始命令、Node 身份与摘要均保留。诊断文件两个不同用例的失败均留在 L23，不能用原用例复测通过推断根因已修复。

## L09 Main 候选私有通道与诊断夹具（2026-10-23）

私有通道增加候选替换能力，校验接受续租、候选 CLAIM、已持久化 CONSUMING 交付及原归属，沿用字节/指纹校验；同步安装独立 RAM 副本、清零旧副本并更新计时。新租约和材料不能越过原创建授权上限，原执行者仍能终止通道；接受回执不改成已采用。新增 29 项及四文件 374 项定向回归通过。首轮 lint 保留 1 项测试辅助函数缺少返回类型错误，随后仅补测试类型，生产代码不变；最终完整结果见[通道报告](../../management/testing/results/litellm-native-main-candidate-channel-20261023.json)。

诊断 UNKNOWN 后续取得两类夹具证据：慢日志提交超过独立 vi.waitFor 默认 1 秒；双取时将最长 10 秒窗口构造成 10,001 毫秒。现等待真实提交并受原信号约束、同一观察共用一次取时，保留生产校验、原期限、测试超时和断言；受控延迟 1.2 秒回归、最终 19 项和三轮各 9 项通过。中间追踪及原始失败保留，不能倒推每次历史错误来自同一原因，见[诊断报告](../../management/testing/results/litellm-native-diagnostic-confirmation-wait-20261023.json)。

helper 是实际固定资源子进程，通道使用实际本机 socket；续租/候选回执、业务来源和模型请求为明确夹具。TaskService 尚未调用替换，原 turn/任务仍不续长，已有缓存及在途旧回复没有实际采用证明。自动调度、期限/hold 接线、多次链、结束清理及 G01/G02/L23 继续开放。供应商费用增量 CNY0.00，累计 CNY1.00 上限不重置。

第一轮完整 Desktop 为 3785 通过、1 失败、3 跳过。失败堆栈及可控回归证明，原生终态已收到后，本地期限计时器仍会在结果/日志收尾期间触发；这不是仅靠调整测试等待解决的问题。NativeExecution 现于实际终态或原生结果返回时立即清除计时器，并保留 finally 幂等清理；运行中期限不变。原 250/300 毫秒在可控时钟下稳定 RED，修复后 7 项期限检查通过。原始失败与最终完整复测分轮留存，见通道报告。

最终完整 Desktop 基线通过：3786 项通过、3 项跳过，316 份测试文件通过、3 份跳过；后续 44/10/35 项 Node 合约全部通过。最终类型检查、完整 lint（0 错误/582 警告）及原生运行时/协议检查通过。完整 Goal、L09/G01/G02 和整链 L23 仍开放。


## L09 续租与待发送请求（2026-10-23）

V026 在原企业/AI 控制锁内拒绝推进仍有未过期 HELD/CONFIRMED 请求的租约序列，Java 签名入口将 BINDING_LEASE_REQUEST_PENDING 固定为原 REJECTED 回执，直接 SQL 续租也受守卫约束。原请求、Key、任务版本和累计用量不改写；请求取得一次发送权后，可用新的独立意图续租，原拒绝号仅查询且签名不可重放。已发送请求可继续收尾，过期/取消请求不阻塞，撤销不等待。该保护只约束续租，已接受续租下的候选 ISSUE/CLAIM 不被旧待发送请求阻塞。

最终按不同用例去重为 8 项单元与 86 项集成通过，含 21 项完整迁移、9 项租约及签名续租/候选采用回归；并非一次整套通过。第二轮 86 项集成中 84 项通过，2 项新增夹具错误地要求串行签发/领取后的旧 10 秒请求仍可发送；第三轮仅修测试，分别在原新窗口内核对每种动作不被待发请求阻塞，两项复测通过，697 份生产 class 哈希完全相同。首轮另保留 1 项过期确认错误预期抛异常，最终按原 EXPIRED/禁止发送合同核对，生产期限不变。 测试期间 472 份冻结源文件保持不变，保留三个尝试及精确增量差异，见[续租事务报告](../../management/testing/results/litellm-native-renewal-pending-hold-20261023.json)。

本轮只有隔离 PostgreSQL/Redis、真实 Java/Ed25519 与明确原生 API/登录夹具，未升级共享 Compose、未调用供应商。V001–V025 字节不变，供应商调用与费用增量为零，原累计 CNY1.00 上限不重置。TaskService 自动轮换、运行中有效 Key 期限与 hold 归属、原生缓存实际采用、多次链及自动结束清理仍未完成，L09/G01/G02 保持开放。


## L09 Main 自动候选交接与清理恢复（2026-10-23）

Main 已接同一执行内的首次自动续租、独立 ISSUE/CLAIM 和私有通道候选交接；先持久 CONSUMING、交付成功后持久 CONSUMED，再更新有效凭据计时。原准备、代次、任务版本和累计限额不重建，原任务/会话/证明的业务期限不可延长。hold 监听保留旧请求归属并接纳精确新候选；旧 CLAIM 的 REVOKED/到期观察不误停已安装的新候选。结束时撤回本机候选并发起精确 ISSUE 清理，丢回执只查原操作，PENDING 不作已删除。

本轮生产 Main/store 的自动交接使用明确 Java/原生回调夹具；固定真实 Codex 二进制另有本机合成模型/命令认证探测，不能拼作同次整链。Electron/Main→Java/PG/Redis→LiteLLM 的自动轮换、实际采用与撤旧竞态、多次候选链、重启/注销后的自动清理重试及通用清理 worker 仍未完成，L09/G01/G02/L23 保持开放。供应商调用与费用增量为零，原累计 CNY1.00 上限不重置。 详见[自动交接报告](../../management/testing/results/litellm-native-main-auto-renewal-20261023.json)与 [T01 2.23](litellm-a04-t01-contract-checklist.md#223-main-自动候选交接与运行期限)。

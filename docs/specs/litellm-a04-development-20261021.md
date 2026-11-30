# LiteLLM 原生接入开发记录（2026-10-21）

对应[执行计划](litellm-a04-implementation-plan.md)的 L01/L02/L12–L14/L19，代码基线为 `c2840237ff7f33d655da09303a412f67a6547e12`，新增内容尚在工作区。用户已确认暂无企业许可证，允许按开发测试模式继续。本文不关闭正式企业验收，也不将 mock 结果作为生产能力。

## 本轮已实现

诊断 Key 的原生成回调现在通过[签发接线服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckKeyIssuanceService.java)串联原发送占用、原生 ACK、原 Key 观察和一次密文发布。原发送占用一旦提交，重新执行只能观察原 Key；生成回执丢失、ACK 后崩溃或 Redis 发布失败均不再生成或补发明文。该服务已接入下述检查命令和 operation worker，尚未串联真实 Main/app-server 套件。

[Java 交付服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/NativeDiagnosticKeyDeliveryService.java)先提交不可删除的 PG 发布记录，再向隔离 Redis 写入 AES-GCM 密文；交付窗口最多 25 秒，并小于原检查及原生 Key 的到期时间。领取时先提交 `CLAIMING`，再在事务外执行 Redis `GETDEL`，最后重新校验并提交 `CLAIMED`，随后才输出 Key。失败状态不回滚成可再次领取。

新增 Main 专用入口：

- `GET /desktop/ai/native-diagnostic-keys/{operationId}`：只读原交付元数据。
- `POST /desktop/ai/native-diagnostic-keys/{operationId}:claim`：由原管理员当前桌面会话、执行实例和 Ed25519 签名绑定的单次领取；回包禁止缓存。

[Main 领取协调器](../../desktop-app/src/main/taskExecution/NativeDiagnosticKeyDelivery.ts)在 POST 前将原领取意图写入现有加密日志。Key 通过有界字节读取器交给 Main 回调，用后清零；Renderer/preload 未新增秘密接口。并发只允许一次领取；重启、丢回执或日志丢失后的恢复不重新 POST，也不重新签发 Key。读回的原检查、指纹和期限必须一致。

[检查命令](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckCommandService.java)通过显式原生版本头受理固定模型/价格版本、CNY 预算和有限期限，服务端生成原 operation/check 及固定 7 次调用的 suite。原生命令、意图及 outbox 同事务提交；重复编号返回原回执，期限过后也不重建检查。候选前置、独立诊断主体及额度须先核对，事务内再确认业务版本和主体快照；当前真实前置仍受成本、采用、预算和 runner 缺口阻断，单元测试中的 READY 替身不改变生产行为。

[原生 MODEL_CHECK worker](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckHandler.java)已接 `CHECK_DEPLOYING → CHECK_READY → CHECKING`、3 秒观察间隔及取消。当前租约每次都核对；到期、失权、候选变化、预算耗尽或 Key/交付结果不明时先进入 `CLEANUP`。它不提供 RETRY，不构造 SUCCEEDED、合格报告或模型资格。调度延迟只影响下一次观察，显式取消可立即排队。

[原 Key 清理 worker](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckKeyCleanupWorker.java)只删除原 ACK 对应、指纹与期限一致的 Key。V010 在保留人工当前会话校验的同时，增加精确 event/worker/fence/operationVersion 的独立清理路径：调用权限已关闭、原命令已提交且当前租约有效时，原管理员会话过期后仍可收敛清理。删除前先持久占用；删除丢回执后不再发送，只查询原 Key。未知保持 UNKNOWN；本轮未修改冻结 V001–V009，也未升级既有部署。

[专用 Main 诊断运行时](../../desktop-app/src/main/taskExecution/NativeDiagnosticRuntime.ts)使用原检查上下文及独占私有目录，经同一 AI-free client、`HostCodexConnection` 和打包凭据 helper 创建原生线程，不伪造普通任务身份。Key 仅进入经认证的内存通道；实际 thread/turn 回调有界接收，失联、取消或到期关闭原运行时，不重新创建或重放。现有任务运行时继续使用原任务合同。后续已补共享注册表工具处理，完整 suite 协调与在线 runner 尚未接通。

[真实原生验证器](../../desktop-app/scripts/verify-native-diagnostic-runtime.mjs)使用固定 app-server 可执行文件和合成 Key，验证真实 initialize、thread/start、Key 不落盘、测试自有进程退出及原目录不可再次启动。首次退出核对发现先 shutdown、后释放租约会触发底层 10 秒等待；已改为先等待租约释放，再关闭物理连接，并新增异步释放顺序回归。该验证不发起 turn，不访问模型供应商，不能替代 7 次真实模型调用的 suite 证据。

## 已运行的验证

以下为较早的交付阶段验证，详细命令、报告摘要、源码摘要和测试范围见[诊断交付验证结果](../../management/testing/results/litellm-native-diagnostic-key-delivery-20261021.json)。新增检查命令、worker 和专用运行时的本轮验证另行记录，历史结果不回写成覆盖后续代码。

| 检查 | 结果与实际范围 |
| --- | --- |
| Java 相关单元测试 | 25 项通过；真实签名，JDBC/网关/身份等按用例使用 mock |
| PG/Redis 集成测试 | 7 项通过；真实 PostgreSQL 17、Redis 7.4、AES-GCM、PG 交付约束与 `GETDEL`；身份来源使用测试替身，父级候选/检查数据为隔离夹具，不证明检查受理或正式许可 |
| 原生企业开发联验 | 另有 30 项合同/适配器单测、3 项集成测试通过；固定源码 HTTPS/PG，模拟企业授权，仅用于开发，不调用 Provider，详见[独立结果](../../management/testing/results/litellm-native-enterprise-development-20261021.json) |
| Main 领取/日志/恢复专项 | 20 项通过；真实签名和本地日志，HTTP 为测试响应 |
| Desktop 全量 Vitest | 3587 项通过、3 项跳过；未将跳过计为通过 |
| Desktop 附加检查 | 发布合约 44、参考分析 10、Codex 验证器 35 项通过 |
| Desktop 类型检查与 lint | 类型检查通过；lint 为 0 error、582 warning，改动文件未出现 lint 告警；未顺手格式化其他文件 |

集成用例覆盖并发领取、无有效登记的执行实例、取消与撤权、原生观察过期、密文损坏/丢失、发布中断、进程恢复和输出回执丢失。首次 Desktop 全量运行因沙箱拒绝监听本地端口出现 `listen EPERM`；允许测试监听本地端口后，当前全量运行通过。未为此放宽生产规则。

企业开发联验复用仓库已有的测试启动器，只在指定隔离测试数据库下通过 `unittest.mock` 模拟许可；非夹具数据库会拒绝启动。已验证额度修改保留原自然月周期及合成 spend、Organization/User/Team/三级祖先 Tags 绑定、普通与诊断 Key 的生成/查询/删除及缓冲区清零。该测试使用旧依赖层的固定源码开发镜像，不等于精确正式发行环境；没有验证真实费用、正式许可、完整多层预算拦截或员工模型调用。

新增检查命令、worker 和 V010 的[本轮 Java 验证结果](../../management/testing/results/litellm-native-diagnostic-command-worker-20261021.json)：75 个单元测试类合计 407 项通过、1 项原有 `@Disabled` 跳过；11 个集成测试类合计 202 项全部通过，Maven `BUILD SUCCESS`。覆盖检查命令去重、调度延迟/即时取消、V010 新安装与升级回滚、原 Key 一次领取和 worker 清理，以及受影响的企业合同、主体、预算及执行凭据回归。26 个本轮测试容器已只读核对为全部移除。真实 PG/Redis 约束与各用例声明的替身分别记载；该结果仍不证明正式许可、真实费用、完整诊断或报告资格。冻结 V001–V009 与 HEAD 逐字节一致。

新增专用 Main 运行时的[本轮验证结果](../../management/testing/results/litellm-native-diagnostic-runtime-20261021.json)：

| 检查 | 结果与实际范围 |
| --- | --- |
| 运行时、凭据通道、普通任务创建及单项执行器专项 | 4 个文件、135 项通过；私有目录、helper 和通道为真实本地组件，单元测试中的 app-server 连接为替身 |
| 固定 app-server 真实诊断启动 | initialize、真实 thread/start、内存 Key 不落盘、自有进程退出及原目录不可重放全部通过；零 turn、零 Provider 调用 |
| Desktop 全量首次运行 | 3593 项通过、3 项跳过、1 项历史消息回放界面测试超过 5 秒；命令退出 1，未记为全量干净通过 |
| 失败界面文件单独复跑 | `App.test.tsx` 全部 124 项通过；未修改该界面代码或测试，也未提高超时；首次失败记录保留 |
| Desktop 附加检查 | 发布合约 44、参考分析 10、Codex 验证器 35 项分别运行并通过 |
| 类型、lint 与原生合同 | Node/Web 类型检查、运行时边界、生成协议合同及真实 app-server 合同通过；lint 为 0 error、582 条既有 warning，专项改动文件无告警 |

本次真实启动验证仅证明专用运行时基础；未将单元测试的模拟 turn 或真实无 turn 启动组合成完整诊断成功，也未生成报告资格。

后续工具回合接线复用 `DesktopHostCapabilityRuntime.registry`，新增仅原诊断可见的 `daswork_app.native_diagnostic_echo`，普通线程与 MCP/Pipe 列表不可见。工具执行受原 operation、实际 thread/turn、挑战值和一次执行约束；返回另一个随机值，用于核对模型确实收到工具结果。`tools_request` 与 `tools_result` 绑定同一实际 turn，分别保存不同 hold 和 logical request；第二项确认仅由实际工具执行回调启动。逻辑请求上限按该回合两次调用计入 7 次总额。

[真实工具回合验证器](../../desktop-app/scripts/verify-native-diagnostic-tool-roundtrip.mjs)通过固定 app-server、打包 helper、生产 Main 运行时/执行器/日志及共享注册表，完成两次本地 HTTPS 模型请求、工具结果续接、两项独立确认和进程退出。身份/签名 API、网关观察和派发为明确的测试替身，未验证真实 Java/PG/LiteLLM 授权及预算，不关闭 L13。调试中修复了两项问题：夹具将 `/v1/models` 目录查询误判为额外模型调用；运行时只读取文本 delta，遗漏没有 delta 的最终 `item/completed` 文本。现在按消息 ID 接收最终文本，避免与已收到的片段重复，并保留实际 delta 数供流式检查使用。采用 Key 前的无凭据目录查询在夹具返回 401，不算模型调用。

工具回合阶段的[独立验证记录](../../management/testing/results/litellm-native-diagnostic-tool-roundtrip-20261021.json)保留当步源码摘要和真实原生夹具结果：专项 5 个文件、47 项测试通过；Desktop 全量 3610 项通过、3 项跳过，附加发布合约 44、参考分析 10、Codex 验证器 35 项全部通过，`npm test` 退出 0。Node/Web 类型检查、原生运行时边界及生成协议合同通过；lint 为 0 error、582 条既有 warning，改动文件无告警。历史全量失败仍保留在先前报告，本次结果不回写覆盖历史记录。Java 本步未改动，沿用其独立报告，不重复运行 Maven。

后续已补齐[固定完整 suite runner](../../desktop-app/src/main/taskExecution/NativeDiagnosticSuiteRunner.ts)：先持久保存原检查意图，再启动专用进程并协调原 Key 交付；按顺序检查连接、中文、真实工具请求/结果、多轮上下文、实际文本流和输入超限。本地原生验证使用 6 个实际 turn、7 个不同逻辑请求，工具两项共享一个实际 turn；输入超限在 Main 拒绝且不增加请求。取消、到期、授权撤回、连接丢失或结果未知均停止原流程，不重试模型请求。

Main 已在[工作台入口](../../desktop-app/src/main/index.ts)创建账户隔离的诊断服务，复用现有共享工具注册表和打包 helper，并通过 `AccountIpcScope` 注册启动、查询、取消三个业务接口。Preload 仅接受原 operation ID，只返回脱敏业务状态；账户切换、会话到期和退出立即撤销入口并停止原进程。重复启动复用原检查，刷新只读；重启后残留的运行记录显示 `UNKNOWN`、要求核对原结果，不创建替代进程或重新领取 Key。结果日志保留原 case、实际 turn/请求/确认 ID、输出摘要及实际流片段数，不保存 Key 或模型原文。

[完整 suite 原生验证器](../../desktop-app/scripts/verify-native-diagnostic-suite.mjs)已用真实 app-server、生产 Main runner/执行器/日志、原生 helper 及共享工具注册表完成全部 8 项检查，并确认原生进程关闭。模型 HTTP 响应、身份与网关仍为明确的本地夹具；该结果不证明供应商能力、原生费用、Java 报告或生产资格。Main 返回的 `providerStopped=UNKNOWN`、`costState=NOT_EVALUATED`、`productionQualified=false` 保持独立，不从进程退出或功能通过推导供应商停止和费用完成。完整 suite 与 Main 接线的独立证据保存在[本步验证记录](../../management/testing/results/litellm-native-diagnostic-suite-20261021.json)，不覆盖早期报告。

完整 suite 与 Main 接线阶段验证：专项 6 个文件、47 项测试通过；Desktop 全量 3635 项通过、3 项既有跳过，308 个文件通过、3 个文件跳过，附加发布合约 44、参考分析 10、Codex 验证器 35 项全部通过，`npm test` 退出 0。Node/Web 类型、生成协议合同和原生运行时边界检查通过；lint 为 0 error、582 条既有 warning，专项改动文件无告警。该步未执行完整 Electron 页面触发或真实 Java/网关联验；Java 未改动，不重复运行 Maven。

## 原诊断结果上报与展示

[Main 结果协调器](../../desktop-app/src/main/taskExecution/NativeDiagnosticReporter.ts)在 suite 结束后，先持久保存上报意图，再由原 Main 身份对脱敏结果签名；签名摘要落盘后才允许一次 POST。回执丢失、重启或重复操作只 GET 原回执，不重新签名、上报或发起模型调用。Java 与 Main 共用[固定摘要夹具](../../management/testing/fixtures/native-diagnostic-outcome-v1.json)，核对原 operation/check、Main/会话、Key 指纹、实际 thread/turn/hold/确认及有序的八项结果，不发送正文或秘密。

[Java 接收服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/DesktopNativeDiagnosticResultService.java)校验真实 Ed25519 签名及原调用记录；[V011](../../management/database/enterprise/migrations/V011__native_diagnostic_results.sql)将原结果保存为不可变记录，拒绝覆盖及报告接收后的新领取、确认和发送占用。首次接收需要原 Main 当前有效；已接收结果在原桌面会话仍有效时可由当前合法身份查回，不要求旧 Main 仍有效。worker 收到终态报告后进入原 Key 清理，只有功能通过且清理已确认才结束为操作成功；取消仍优先，未知结果保留未知，操作成功不授予生产资格。

[管理端操作详情](../../management/frontend/src/pages/admin/ai-catalog/OperationDetail.tsx)已增加原功能报告及八项状态，并分别显示运行进程关闭、报告接收时间和发送占用。实际供应商发送次数、供应商停止、费用与生产资格仍按各自来源保持未核验；没有报告时显示未接收，不能用调用占用推导通过。页面触发桌面执行和完整 Chromium 联验仍未完成。

Java 本步 19 项相关单元测试通过；V011 新装/升级/失败回滚、原结果约束及 HTTP 合同分别通过 6、6、73 项集成测试，另外 106 项受影响回归通过。首次集成运行有两项测试仍断言迁移数为 10，已随 V011 修正并复跑通过；首次失败记录保留。各项真实组件与替身范围、Desktop 及管理端检查结果另记在[结果上报验证记录](../../management/testing/results/litellm-native-diagnostic-result-submission-20261021.json)，不改写前面阶段报告。

Desktop 本步全量为 3648 项通过、1 项失败、3 项跳过，命令退出 1；失败是既有 `TaskService` 的 250 毫秒截止计时用例，断言原信号不应中止，实际已中止。该文件单独复跑全部 186 项通过，未改生产代码、测试或超时，全量首次失败仍保留，不能记为全量干净通过。附加发布合约 44、参考分析 10、Codex 验证器 35 项分别通过；Node/Web 类型检查通过，lint 为 0 error、582 条既有 warning。管理端应用/测试类型、77 项单元测试、oxlint 和生产构建通过；pnpm 自动版本切换取包失败后，使用已安装的同一项目工具执行等价检查，依赖与版本声明未变。尚未执行报告页面的 Chromium 联验。

## 管理端与桌面诊断入口

管理端已增加[受限检查表单](https://github.com/Linnanli/dasWork/blob/76d9cad140be08879017038afbe0eab77799cf62/management/frontend/src/pages/admin/ai-catalog/NativeModelCheckEditor.tsx)：从所选原生价格进入，只在前置 `READY` 且无阻断时允许提交；提交前再次读取前置条件与模型版本，固定三分钟期限、版本和 CNY 上限。回执未知后查询原命令；显式重试保留相同编号、期限、预算及完整内容，不重新构造命令。当前真实前置来源仍为 `BLOCKED`，没有为页面测试放开生产判断。

操作详情用 `daswork://model-diagnostics/{operationId}` 打开原检查。[Main 待打开队列](https://github.com/Linnanli/dasWork/blob/1959ef5f572781ae250015741af66248f580b75b/desktop-app/src/main/taskExecution/NativeDiagnosticLaunchInbox.ts)严格接收规范小写 UUID，拒绝其他路径、编码、查询、片段、主机/端口和额外参数；最多保留一个待打开编号。已接冷启动 argv、macOS `open-url`、已有实例的 `second-instance` 及打包协议声明。链接只打开[桌面管理员确认面板](https://github.com/Linnanli/dasWork/blob/1959ef5f572781ae250015741af66248f580b75b/desktop-app/src/renderer/src/auth/NativeDiagnosticPanel.tsx)，不包含 Key、服务地址或模型配置，不自动运行模型。固定 preload 通道由当前 `AccountIpcScope` 保护；明确启动使用已有 Main runner，查询及轮询只读，停止只作用于原检查。账户退出移除面板并忽略迟到结果。

专项 5 个文件、28 项测试通过，覆盖严格链接解析、IPC 发送者/账户撤销、preload 脱敏、React StrictMode 冷入口、一次显式启动、回执丢失只读查询、取消及管理员入口卸载。管理端 79 项单元测试通过；Chromium 用真实隔离 Java/PG/Redis/静态前端及明确的检查/就绪/报告响应夹具，验证前置阻断、CNY 上限、原命令相同内容重试、原操作链接及八项功能报告。该浏览器用例没有执行 OS 协议唤起、Electron/Main 或真实模型；不能拼接早期原生夹具冒充同次整链通过。

Desktop 本步完整 `npm test` 退出 0：3660 项通过、3 项既有跳过，附加发布合约 44、参考分析 10、Codex 验证器 35 项均通过；历史全量失败记录不覆盖。Node/Web 类型检查通过，lint 为 0 error、582 条既有 warning。初次类型检查与 `npm test` 前置重建 client 的输出目录重叠，出现协议类型暂缺；在重建与测试完成后串行运行正式类型检查通过，没有改协议或用跳过检查掩盖错误。管理端应用/测试类型、oxlint 和生产构建通过。浏览器测试自有项目的容器、卷和网络已回收。详细范围与源码摘要见本步[独立验证记录](../../management/testing/results/litellm-native-diagnostic-ui-launch-20261021.json)。

Java、迁移、AI-free client 和 app-server 本步未修改；不重复 Maven 集成测试。仍需真实成本/采用/预算就绪来源、打包系统唤起、原检查签发到 Main 领取的时序（含冷启动时一次交付到期）、真实 Java/网关/原生模型联合验证及最终费用/资格。一次交付到期后不自动重发 Key 或创建替代检查。暂无正式许可证继续开发测试，不提前授予生产资格。

## 所选模型与人民币核对

只读取用户指定的 `.env.local` 中必要配置，未输出、复制或提交 Key。所选模型为 `deepseek-flash`，Provider 模型为 `openai/deepseek-flash`，来源为 `https://api.deepseek.com`。本轮没有启动或修改这份配置对应的既有部署。

2026-10-21 核对的[DeepSeek 官方人民币报价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)如下，单位为元/百万 token：

| 费项 | 高峰 | 空闲 |
| --- | --- | --- |
| 输入，缓存未命中 | 2 | 1 |
| 输入，缓存命中 | 0.04 | 0.02 |
| 输出 | 8 | 4 |

官方规定北京时间周一至周五的 09:00–12:00、14:00–18:00 为高峰，中国法定节假日除外。价格仍需在后续实际配置和付费验收时重新核对。

[离线原生成本探针](../../management/testing/native-source-contract/check-deepseek-cny.py)在断网临时容器中调用固定 LiteLLM 的真实费用函数，仅构造 token 用量，不调用 Provider。固定镜像实装 core `1.106.0`、enterprise `0.1.76`；[结果](../../management/testing/results/litellm-native-deepseek-cny-probe-20261021.json)中 6 项普通工作日/周末/边界夹具匹配，1 项工作日节假日夹具复现差异。退出成功表示已复现预期缺口，不表示全部费率已合格。

目前仍有四个明确缺口：

- Java 价格输入及原生映射只接了三类固定费率，尚未接入 `off_peak_pricing`。
- 固定 LiteLLM 的原生分时块支持 UTC 窗口、上海时区的星期和周末规则，没有中国法定节假日例外字段。仅靠当前静态窗口不能完整表达供应商规则；本轮没有修改原生计价公式，也没有添加 Java 计价器。
- 官方公告 Search/Fetch 将从北京时间 2026-11-01 起按成功请求次数收费；仅在实际使用这些独立能力时纳入对应适用费用，当前适用性仍待核对。
- 真实供应商费用、完整有效成本、价格版本/重载/重启/迟到费用以及全服务采用尚未验收。

因此 L02 的 `allApplicableFeesQualified` 与 `productionQualified` 均保持 `false`。本轮没有写入生产价格，不把美元数值改标签后记为人民币，也不进行汇率换算。

## 仍未完成与下一步

L12 的管理员检查命令、operation worker 调度及原 Key 清理已接线，但仍需真实前置就绪后的整链验证；L13 的 Main 完整 suite、领取协调、管理页面链接及桌面确认/查询/取消入口已实现，本地真实 app-server 夹具和管理端 Chromium 响应夹具分别通过，仍需打包系统唤起、真实 Java/网关的观察、Main 确认及一次派发整链，并取得真实供应商模型结果。L14 的原结果上报、持久接收/查回、清理衔接及功能展示已接线，原生费用、当前配置来源与最终业务资格仍待收敛。检查在线前置和激活继续保持未就绪，L12/L13/L14 均未关闭。

开发测试模式下继续上述工作及隔离拒绝/恢复用例。取得有效许可后，另行执行正式多层企业预算和同次真实员工正向验收；暂无许可不阻止独立开发，但不提前赋予生产资格。

本轮新增付费模型调用 **0 次**，新增供应商费用 **CNY 0**；没有再次核定历史累计费用，原累计 CNY 1.00 上限不重置。未升级/改写现有部署，未修改冻结 V001–V009、Codex app-server 或 LiteLLM 授权检查，未创建 Git 提交。

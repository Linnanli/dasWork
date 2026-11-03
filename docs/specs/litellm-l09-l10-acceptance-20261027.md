# L09–L10 当前验收记录（2026-10-27）

> 2026-10-31 接入范围注记：本文的 K/H、13 个 V2 入口和开发/本机结论只适用 2026-10-27–28 原方案；不证明登录即交付、默认 24 小时且同一时长分别计时的会话 Key，以及取消请求登记/签名/限额的新链已通过。当前任务与三阶段验收以[现行计划](litellm-a04-implementation-plan.md)为准；原文和证据保留。

当前结论（2026-10-28，本轮收口）：K01–K04、H01–H04 已完成约定的隔离本机开发与验收；13 个适用 V2 入口、完整 Desktop 基线、必要 Java/PG 和迁移检查通过。L09/L10 的正式许可、真实 CNY/预算及生产部署条件仍单列开放，本轮结果不代表完整产品发布验收。新 Key 路径通过变化时的原生认证及受管配置核对，解除持续容器/PID/签名采集与观察 TTL 的直接及间接门禁；Main 使用 V3 终态证据、最近 turn 有界核对和现有加密 journal 的分段读取。验收不要求授权旧持续采集器。

开发范围及待验出口以[计划 K/H](litellm-a04-implementation-plan.md#32-任务-key-门禁简化2026-10-27-采纳)和两项关联 ADR 为准。归属、恢复配置、当前执行/未决操作、撤权、Main 签名、预算/累计限额、300 秒 Key、一次准入和一次发送均保留；UNKNOWN 仍只查询原结果。以下 2026-10-27 结果明确属于历史范围，不转记为新合同通过。

## 2026-10-28 开发与本机验收（完成）

| 当前源码实际 V2 链路 | 结果与范围 |
| --- | --- |
| 工具三代 | [tools attempt2](../../management/testing/results/litellm-kh-development-20261028/entry-tools-attempt2/run.json) 通过；同一 task/thread，5 次 Main 证明/最终准入/发送、3 次 V3 闭合；命令审批、补丁审阅及撤销/重做通过 |
| 自动压缩与冷重启 | [auto-compact attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-auto-compact-attempt1/run.json) 通过；实际原生阈值触发压缩，同一 task/thread 三代共 6 次证明/发送；完整 Main 冷重启后原历史相同，查询/刷新零新执行 |
| 供应端认证失效 | [authentication-failure attempt5](../../management/testing/results/litellm-kh-development-20261028/entry-authentication-failure-attempt5/run.json) 通过；实际本地 HTTP 401，经原生 LiteLLM、Java 与 Main 处理；一次证明/准入/发送，原状态查询与重载零补发，Key 在手工兜底前已 REVOKED/CONFIRMED；未伪造成功闭合或退还未决次数 |
| 服务端注销 | [server-logout attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-server-logout-attempt1/run.json) 通过；生产注销提交 PG/Redis，正常认证刷新撤回 Main 本地权限并关闭原生进程；同一原任务/turn 意图，刷新零新任务/Key/证明/发送，无成功闭合。令牌签发与框架上下文为夹具 |
| 新建 Goal | [goal attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-goal-attempt1/run.json) 通过；Goal 第一代自动执行两个原生 turn/三次请求，按最后实际 turn 的 V3 证据闭合；同一 task/thread 再续两代，合计 5 次证明/准入/发送、3 次闭合，累计已用与未决次数均为 5 |
| 已有任务 Goal | [goal-existing attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-goal-existing-attempt1/run.json) 通过；第一代普通聊天，第二代 Goal 自动执行两个 turn，第三代再续聊；同一 task/thread 共 5 次证明/准入/发送与 3 次 V3 闭合，无全历史快照要求 |
| Skills | [skills attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-skills-attempt1/run.json) 通过；实际原生上下文收到技能目录/显式技能内容，后续代次禁用及重新启用后按新状态刷新；同一 task/thread 三代次、3 次证明/准入/发送及闭合 |
| Plugins/MCP | [plugins attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-plugins-attempt1/run.json) 通过；从现有白名单安装账号插件、配置账号 MCP，两类工具在首代实际执行并保留原结果，后两代禁用/恢复符合当前配置；同一 task/thread 共 5 次证明/准入/发送、3 次 V3 闭合 |
| 多任务隔离 | [concurrent attempt2](../../management/testing/results/litellm-kh-development-20261028/entry-concurrent-attempt2/run.json) 通过；原界面创建两个重叠运行任务，释放响应前两个请求均已到供应端；task/thread/Key/原生进程各自独立，两次证明和发送分别绑定本人原任务，两代均按 V3 闭合，重载零新执行 |
| 长工具自然到期 | [long-tool attempt4](../../management/testing/results/litellm-kh-development-20261028/entry-long-tool-attempt4/run.json) 通过；实际原生命令运行 301037ms，首两次请求使用原 Key，跨原 300 秒期限后的工具结果请求采用唯一候选；同一 task/thread 三代共 5 次证明/准入/发送、3 次 V3 闭合，第一代旧 Key 与候选均在手工兜底前自动清理确认 |
| 活跃调用中崩溃 | [active-restart attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-active-restart-attempt1/run.json) 通过；实际请求已到供应端后强杀 Main，原执行进程退出；显式重新登录后只查询本人原 task/thread/workflow/turn，原界面 Stop 清理确认，零新任务/turn/Key/证明/发送，UNKNOWN、上游与费用未知保留 |
| 排队追问 | [queued-follow-up attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-queued-follow-up-attempt1/run.json) 通过；原界面队列自动发送，无需第二次点击发送；同一 task/thread 三代各自准备、证明、准入和闭合，重载零新执行 |
| Steer | [steer attempt1](../../management/testing/results/litellm-kh-development-20261028/entry-steer-attempt1/run.json) 通过；原界面引导当前任务并取得原生回执，同一 task/thread 三代共 4 次 V2 证明/准入/发送；额外队列草稿删除后未发送，重载零新执行 |

以上通过轮次均无持续采集器，前后输入摘要无变化，自有资源已清理；逐项覆盖和当前生产源码摘要见[本轮汇总](../../management/testing/results/litellm-kh-development-20261028/manifest.json)。登录、供应商响应与 CNY 仍是明确本地夹具。它们不证明正式许可或真实付费预算；下列失败轮次仍保持失败，不因后续通过改写。

注销结果分别记录：会话已撤销、本机执行已退出，但原 Key 当时仍为 ACTIVE/NOT_REQUESTED，随后由测试兜底撤销清理；不声称本轮验证了注销即刻删除 Key。原设计由最终准入的当前会话检查阻断新请求，清理 worker 处理已提交撤权和自然到期；注销后原已发调用的上游停止与费用仍未知，未决计数不退还。原已提交清理在注销/运行时重建后继续处理的既有定向证据保持原范围。

- K：生产权限核对采用 `NATIVE_PERMISSION_CHANGE_V2`，既有同步记录绑定当前权限批次、实际认证对象与已知运行实例；已确认且未变化的记录不因采集 TTL 过期撤权。模型资格不再要求 FEES；受管配置/价格来源通过实际管理接口观察并在提交处核对。新增 V045/V046 约束，不改写 V044 及更早已应用迁移；诊断分支与普通 Key 分开。
- H：`MAIN_NATIVE_EXECUTION_TERMINAL_V3` 只签实际 thread/最后 turn/终态，Main/Java/SQL 同步升级，V1/V2 原签名字节仍可核验。恢复以元数据两次观察及降序 `limit=1, itemsView=notLoaded` 核对最近位置，并保留交接监听。旧全历史比较运行分支已移除。
- 存储：复用加密 owner/journal，活动窗口保留最近四代及所有未决事实，已确认可归档记录按代分段，原 operation ID 可直接查回；单个必要活动值采用加密物理页，取消累计数组和全 owner 4 MiB 的会话轮数门禁。未新增数据库表、周期任务或历史证明链。
- 已验证：Java V3 签名及旧版本兼容、来源约束与资格定向用例；140 代 owner 归档/重载/分页/旧 ID 零新执行测试；大于原 4 MiB 的必要活动值分段、缺页/串页/符号链接拒绝；新版 lint、类型检查及生产构建。日志在[本轮目录](../../management/testing/results/litellm-kh-development-20261028/)。
- 已验证：排队追问、steer 与活跃崩溃后原查询/停止均已按当前源码复验；首次工具开发复验仅通过首代，因脚本旧 V2 快照断言失败；修正后 tools attempt2 三代通过，首轮不转记成功。

完整 Desktop 首次运行在并行负载下出现超时，随后因加载了旧计时器清理代码的长测试停止；第二次从错误工作目录启动导致夹具相对路径失败，已停止并保留日志。第三次从 `desktop-app` 执行，限制并行数并使用测试专用等待窗口，已通过 321 个文件、3801 项测试，另 3 个文件/3 项测试显式跳过。release/reference/codex-verifiers 分别 44/10/35 项通过；完整 lint 为 0 错误、580 个既有警告，node/web 类型检查通过。生产期限未调整；三项续聊文件持久化用例独立复验也通过。日志见本轮目录的 `desktop-vitest-attempt3.log`、`desktop-lint-final.log`、`desktop-typecheck-final.log` 与 `desktop-contracts-attempt1.log`。最终三个受影响 Node 夹具语法、格式和 lint 再查通过，35 项 verifier 合同复验通过，摘要见 `verifier-final-checks.json`。

最终 Java 定向检查共 80 项，79 项通过、1 项显式跳过，无失败或错误；逐套件结果见[本轮汇总](../../management/testing/results/litellm-kh-development-20261028/manifest.json)与[原始命令/XML](../../management/testing/results/litellm-kh-development-20261028/java-final-attempt1/run.json)。覆盖 V3/旧签名、同步/清理 worker、变化时权限、受管及旧来源资格、闭合/续聊/Goal 和未决请求保护。新增已知运行时替换/quiesce 检查使用真实 PG、明确的已接受变更 journal 前提，证明旧来源阻断与无 TTL 沿用；不将该前提当成实际进程重启证据。

Java 退出瞬间记录到 29 个容器（原 28 个均保留、额外 1 个），延迟只读观察时已恢复为原 28 个集合；未执行额外清理命令。原 `run.json` 保持不变，[追加资源观察](../../management/testing/results/litellm-kh-development-20261028/java-final-attempt1/resource-restoration.json)单独记录最终恢复。

V045–V047 已使用实际 PostgreSQL 和仓库迁移脚本逐项验证：从 V044 基线升级、重复运行无变更；每份迁移在实际 DDL 后注入错误时整笔回滚，schema dump、旧 history 校验和/时间及 instance 均保持原值。资源已清理；[可复现脚本与报告](../../management/testing/results/litellm-kh-development-20261028/migrations-v045-v047/report.json)保留通过结果。该验证范围为迁移事务，不替代应用业务用例。

认证失效复验保留了失败轮次：attempt1 已实际收到供应端 HTTP 401，但旧脚本只接受 FAILED，实际保守状态为 UNKNOWN；attempt2 在原两秒最终准入期限超时，供应端零发送，未到认证故障点；attempt3 已实际单次证明/准入/发送并记录认证失败，原状态查询显示凭据已自动清理，脚本仍等待已消失的“停止后续请求”按钮而失败。attempt3 启动阶段另有机器休眠，未延长任何生产期限。attempt4 界面及清理已通过，Java 断言错误地把 V2 复用的认证失败撤权钩子当成 V1 发送。只修正脚本两处断言，保留 V1 claim/send 禁止及实际单次准入/发送约束后，attempt5 通过；旧失败不转记为完整通过。该轮自动清理已接受，未再次点击停止；显式 Stop 仍由活跃崩溃场景验证。

多任务 attempt1 首请求已完成一次 Main 证明与最终准入，并实际到达供应端 HTTP；夹具错误读取供应端已不含的私有 registration metadata，在更新响应计数前发生空指针。该轮 `upstreamCalls=0` 只表示夹具计数未更新，不能据此声称物理零发送；Main 失败结果及原发送占用保留。只修改供应端夹具：从两条原 UI 输入的独立标记选择响应，并拒绝同时出现两个任务标记；实际 task/thread/Key/请求证明仍由原生产链核对。

长工具 attempt1 未通过：首请求一次证明/准入/发送，工具无中间输出，两分钟无活动保护于原 Key 到期前中断；原执行保留 UNKNOWN，Key 自动清理确认，无续租/候选/补发或退次。attempt2 按实际耗时发送标准 MCP progress，原生请求也有 progress token，但当前固定链路未将该进度传回桌面，仍在两分钟中断；不能把已写出的通知当作已接通的桌面活动。两轮均不计到期轮换通过。后续用原生命令工具执行 301 秒进程，每 30 秒输出实际耗时，由 `exec_command` 启动并按原 session 以 `write_stdin` 等待；不调整两分钟无活动保护、300 秒 Key 或其他生产期限。静默 MCP 超过无活动保护的能力仍未成立。

长工具 attempt3 的实际命令运行 301007ms、三代五次 V2 请求和 V3 闭合通过；Java 已核对命令跨越原 Key 到期及唯一候选在第一代采用，旧 Key/该候选均在手工兜底前 REVOKED/CONFIRMED。整轮仍失败：测试错误要求后续第二、第三代普通 Key 在原 45 秒观察内也自动删除；它们按现有生命周期保持 ACTIVE/NOT_REQUESTED，随后测试兜底清理确认。断言改为严格核对实际发生轮换的第一代，后两代结果分别保留，不更改生产清理规则；attempt3 不转记整轮通过。

设计调整前的本机证据：Main 活跃调用中崩溃后的显式重新登录、原请求 GET 查询和可见停止，以及普通聊天、排队追问、steer 的真实 V2 链路已通过。工具入口第一代执行通过，第二代在旧凭据来源门禁失败，尚未完成三代次验收。全部入口与其余故障的整体验收仍开放，不把此前 V1 或本次文档修改扩大为新合同的 V2 验收。[机器报告](../../management/testing/results/litellm-l09-l10-20261027.json)保留设计调整前的失败与审批状态，不改写历史结果。

## 开发增量与协议边界

此前打开历史只能取得原生聊天记录，停止操作只查 Main 的内存 run；Main 崩溃后，旧 run 已不存在，停止操作会直接返回。现在复用现有打开对话结果与停止 IPC，由 TaskService 按当前业务账号检查本人原任务，查询原 V2 请求和既有收尾回执，提供最小状态投影。原执行身份、配置与凭据继续留在 Main，不增加数据库表、后台恢复任务或新的 preload 方法。

原生 stdio app-server 随原 Main 连接关闭，当前协议不能续跑已经丢失的在途调用。恢复页保留 UNKNOWN，暂停发送和自动排队追问，提供“核对原状态”“停止后续请求”和显式新建任务。Stop 使用持久原意图，重复点击或并发调用复用同一次停止与清理。凭据清理、原调用结果、上游是否停止及费用结算分别报告；不得据清理成功推断上游已停止或费用已结清。

## 设计调整前的验证证据

| 范围 | 当前结果 |
| --- | --- |
| 普通聊天与明确续聊 | 真实生产 Main/preload/原界面 → 固定 app-server → Java/PG/Redis → 原生 LiteLLM 的三代次通过；同一 task/thread，3 次证明、3 次发送、3 次闭合 |
| 未决计数 | 实际 consumedCalls=3、unresolvedConsumedCalls=3；传输完成没有清空未决名额。测试夹具按声明请求数冻结策略容量，生产规则及期限不变 |
| 排队追问 | 第三轮真实 V2 通过，原界面自动发送队列追问；同一 task/thread 的三代次独立准备、证明、发送及闭合。前两轮失败保留：资格源不可用，以及脚本首请求等待在凭据准备期间结束；未追认其失败根因已解决 |
| steer | 原界面从队列引导当前任务，原生 RPC 回执可见；同一任务三代次、4 次 V2 证明/上游请求通过，额外排队草稿删除后未发送 |
| 工具 | 第一代命令审批、执行、补丁审阅及撤销/重做通过，3 次 V2 证明/上游请求且原代次闭合；第二代凭据发布为 ISSUE_UNKNOWN、NATIVE_PERMISSION_NOT_EFFECTIVE，未产生第二代上游请求。完整三代次仍未通过 |
| 其余入口 | 压缩、Goal 新建/已有任务、skills、plugins/MCP 待逐项验收，尚不计入 V2 完成范围 |
| Main 崩溃后的原状态与停止 | 真实 V2 请求到达供应商后强杀 Main；旧执行进程退出，原登录页显式重新登录，同一 task/thread/workflow/turn 只查询，原可见 Stop 清理凭据确认。零新任务/turn/Key/证明/供应商请求；UNKNOWN、上游是否停止与费用未知均保留。登录传输仍为明确夹具，不代表真实服务端注销/新令牌签发 |
| 完整 Desktop 单元基线 | 本轮 3891 通过、1 个既有图表用例超时、3 个显式跳过；原五秒期限下单独复验该文件 4 项通过。保留整轮失败，不描述成单轮全绿 |
| 类型、构建与 lint | node/web 类型及最终生产构建通过；本次改动文件 lint 0 错误、0 警告。完整 lint 已执行，既有警告单列 |
| 后续合约 | release/reference/codex-verifiers 已单独执行通过；完整单元轮次中断后未执行的部分已补齐 |

真实聊天正向证据位于 [chat attempt4](../../management/testing/results/litellm-l09-l10-20261027/entry-chat-attempt4/run.json)。输入源码及构建产物的前后摘要相同，资源清理成功。前两轮在原两秒准入期限超时、上游零发送；第三轮实际前两代次通过，第三代次被测试夹具的两次未决名额拒绝。第四轮只修正夹具容量，保留原失败和生产保守计数。没有根据后续通过追认前两轮超时根因已解决。

活跃故障证据位于 [active-restart attempt3](../../management/testing/results/litellm-l09-l10-20261027/entry-active-restart-attempt3/run.json)。前后输入摘要不变，原有容器保留。第一轮最终准入 3789ms 超过原 2 秒期限，未到故障点；第二轮已强杀，但脚本错误要求崩溃后自动恢复登录；只修脚本遵循既有显式登录规则，第三轮通过。认证实现、生产期限与 UNKNOWN 规则未变。基线日志见 [日志摘要](../../management/testing/results/litellm-l09-l10-20261027/baseline/manifest.json)。

## 设计调整前的失败与未执行修正

[tools attempt2](../../management/testing/results/litellm-l09-l10-20261027/entry-tools-attempt2/run.json) 保留了第一代局部通过及第二代失败。资格来源刷新耗时 56521ms，原来源在 08:56:46.780286Z 到期，凭据发布检查发生在 08:56:48.426335Z，新认证观察直到 08:56:50.120029Z 才完成。没有延长生产期限、自动重试发布或补发请求；不把局部通过当作整个工具入口通过。本轮前后输入摘要不变、自有资源清理确认，原有 28 个容器保留。

为减少夹具每次采集重复创建、启动和删除容器的开销，测试层已改为在本轮生命周期内复用一个自有采集容器，每次仍重新采集并签名真实 Engine/procfs 事实，结束按容器 ID 删除。修改见 [采集器](../../management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeDiagnosticEnginePidCollector.java)。Java 测试编译、Python 语法和相关 Node 脚本语法/lint 通过；该生命周期修改尚未运行整链，不能据此认定资格来源失效已修复。

当时的后续运行在启动前被自动审批拒绝，未创建 tools attempt3。审批理由是该采集器使用宿主 PID 空间、`SYS_PTRACE` 和 Docker socket 挂载，可能读取宿主进程信息并影响共享 Docker 资源；现有验收目标授权未明确覆盖这些权限。只读挂载 socket 不构成只读 Docker API 权限。该历史拒绝未被绕过；新设计不再要求普通 Key 及受管入口验收持续采集这些事实，因此当前后续工作改为代码迁移和新合同复验，不继续以旧采集器授权为前置。

## 本轮完成与保留边界

K01–K04、H01–H04 的本机范围已完成：取消持续采集及全历史门禁，保留变化时同步、当前业务与恢复控制；13 个适用 V2 入口均有输入不变和资源清理证据。原签名、300 秒 Key、任务/预算限额、一次最终准入及一次发送不变，UNKNOWN 只查原结果、不补发或退次。崩溃后不能续跑已丢失调用，查询/显式 Stop 不自动创建 turn。

未受影响范围复用[PF 本机报告](../../management/testing/results/litellm-pf-performance-progress-20261026.json)、[原生暖缓存撤权](../../management/testing/results/litellm-native-permission-sync-cache-20261025.json)、[原生进程读回](../../management/testing/results/litellm-native-permission-process-read-20261025.json)、[已有/待领取 Key 清理](../../management/testing/results/litellm-native-permission-employee-cleanup-20261025.json)与[L11](../../management/testing/results/litellm-git-commit-message-20261027.json)原范围；它们不替代本轮变化后 Java/SQL 和 Main 的检查，未重开 PF/L11。

仍未验证：静默 MCP 超过两分钟无活动保护、注销即刻物理删除 Key、稳定负载容量/尾延迟与完整 UI 停止时延。长工具验收使用实际持续输出命令；注销验收分别报告会话撤销、本地进程退出与 Key 清理，未把上游停止或费用未知改成已知。

S01/S02 仅完成影响本轮的 FEES 资格解耦和来源迁移；完整展示/投影及按影响选择检查仍开放。S03/S04 不作为本轮前置，未开发或验收的部分保持原状态。

外部条件：登录、创建/目录、供应商响应和 CNY 审核仍为明确隔离夹具。正式许可、真实供应商人民币依据、完整原生金额预算、独立 OS 身份/发布门禁及多 worker/副本/LB 实际部署须另验。本轮新增付费调用为零，未修改 app-server、AI-free client 源码或共享服务；原有 28 个容器保留，自有 Compose 容器/网络/卷已清理。

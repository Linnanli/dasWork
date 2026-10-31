# 受管模型入口逐项验收（2026-10-27）

> 2026-10-30 接入范围注记：本文保留 2026-10-27 旧链受管入口盘点及证据；入口可作为新链回归清单，原 V2/任务 Key 通过状态不能迁移为新链通过。 当前任务与三阶段验收以[现行计划](litellm-a04-implementation-plan.md)为准；原文和证据保留。

本文件保留同日较早的分层入口验收，属于历史范围。当前开发状态、V2 正向结果及剩余门禁统一以 [L09–L10 当前验收记录](litellm-l09-l10-acceptance-20261027.md) 为准。

当前结论：工作台已开放入口已有本机分层验收，并修复了自动出队追问的收尾竞态；**L09 仍未整体关闭**。长工具、并发和恢复的部分证据仅覆盖原生协议层，不能与其他轮次拼成全部入口的 Java/LiteLLM V2 整链通过。本记录的入口核对阶段尚未开发 L11；后续同日已完成 Git 提交信息生成的本机开发及真实 V2 员工正向验收，见 [L11 报告](../../management/testing/results/litellm-git-commit-message-20261027.json)，不计入本记录原阶段的通过数量。

本次交付为入口清单、实际运行证据、范围内缺陷修复及对应回归。机器结果和原件索引见[验收汇总](../../management/testing/results/litellm-managed-entry-acceptance-20261027.json)。PF01–PF08 本机约定范围保持已完成，不重新打开历史性能任务。

## 入口与证据层级

“工作台通过”指生产 Electron Main/preload/Renderer、TaskService、私有凭据通道及固定 app-server 的实际执行；登录、业务权威、TLS 网关和 Provider 响应为隔离网络夹具。夹具匹配 V2 bootstrap 身份，但明确选择保留的 V1 hold 协议，**不代表 V2 最终原子准入整链**。

“原生协议通过”指固定 app-server 与 AI-free client 对本地合成认证/模型端点的真实请求，不包含 Main、Java、LiteLLM 或真实业务 Key。不同层级分别记录，不相加为更高层级验收。

| 入口 | 本次核对结果 | 证据及边界 |
| --- | --- | --- |
| 新建聊天、终态后明确续聊 | 工作台通过 | 同一 task/thread 三代次，各自领取凭据、确认请求、报告终态并闭合；3 次上游请求 |
| 排队追问自动发送 | 修复后工作台通过 | 第一轮结束后自动发送第二轮，未再点击发送；三轮均独立准备/确认/闭合；原失败与复验分轮保留 |
| 当前 turn 的 steer | 工作台通过 | 原可见队列按钮引导当前 turn，删除另一草稿；三代次共 4 次请求 |
| 工具执行后续接 | 工作台通过 | 原命令“允许一次”、真实执行、补丁、撤销和重新应用；共 5 次请求 |
| 自动上下文压缩 | 工作台通过 | 合成 usage 达到原生阈值，原 app-server 自动压缩后继续补丁；持久活动含 contextCompaction；6 次请求全部各自经过 Main 确认。未调用独立远程 compact 端点 |
| 新建 Goal、已有对话设置 Goal | 两种工作台场景通过 | 每种均在同一 generation 中观察两个原生 turn，三代次共 5 次请求；本轮没有同次长 Goal 到期轮换证据 |
| 技能、账号插件及 MCP 工具 | 工作台通过 | 通过既有白名单配置，三轮启用/禁用/恢复，工具结果后仍走同一模型入口 |
| 五分钟长工具执行后的凭据采用 | 原生协议通过；整链待验 | 实际等待 301 秒，原合成 Key 自然到期，同一 active turn 的工具结果携带新凭据；不是 Main/Java/LiteLLM 的长工具整链 |
| 并发多任务隔离 | 分层通过；整链待验 | 原生同连接双 thread 凭据隔离，以及生产 Main 双私有 home/channel、并发对话隔离的单元证据；尚无同次多任务 Main→Java→LiteLLM 正向证据 |
| 完成后的线程与历史恢复 | 工作台及原生协议分别通过 | 工作台完整冷重启后原 task/thread/历史/意图不变、零新推理；原生进程重启后实际 thread/resume 使用新凭据。未证明活跃任务崩溃续跑 |
| attach、刷新、历史读取 | 工作台及单元通过 | 只回放原 journal/本人历史，无新任务、准备、领取或上游模型请求 |
| 运行中崩溃恢复、未知结果重试 | 未完成 | 受管 driver 明确拒绝 resumeActiveTurn/startFreshTerminalRetry/retryTerminalTurn；不能把完成历史恢复写成活跃执行恢复，也不能自动新建 turn 代替未知原调用 |
| Git 提交信息生成 | 后续 L11 已完成本机验收 | 本记录原阶段未开发；同日后续已接通持久线程与受管任务，正常生成、取消、原结果查询/完整重启及真实 V2 员工正向通过，见 [L11 报告](../../management/testing/results/litellm-git-commit-message-20261027.json) |
| 子 agent、realtime、WebSocket、远程控制等入口 | 当前未开放 | 原生受控配置关闭相关能力；网关只允许既定 Responses 推理路由。静态边界核对不算这些能力正向验收 |
| 管理端原生诊断 | 引用既有证据，本轮未重跑 | 现有 NativeDiagnosticWorkbenchIT 与既有报告保持原范围，不计入本轮新增通过数量 |

## 本次修复

生产缺陷位于 TaskService 的原生终态收尾：原实现将生命周期及闭合报告放到后台，startNativeChat 可以在它们返回前结束。工作台自动出队随即创建下一代次，既有 continuation 守卫因尚无 ACCEPTED 闭合而拒绝 NATIVE_UNAVAILABLE。原失败未产生第二次模型请求。

修复复用同一个原报告 Promise：受管 chat workflow 等待其结束后才交还界面。等待位于控制队列之外，停止/注销仍可即时撤回权限；不新增接口、持久化状态、查询、重试或第二套收尾逻辑。报告失败只记录固定脱敏检查点，保留已知原生结果及未确认闭合，仍由原守卫阻止不合法续聊。

两项新增回归分别暂停生命周期和闭合回执，原实现均确定性失败；修复后通过，并同时核对等待期间原状态可读、模型只调用一次。两项原有延迟回执测试改为持有运行 Promise，在 finally 中释放夹具回执，避免测试自己等待尚未释放的操作。

验收工具同时修正：

- 本地 bootstrap 夹具按实际意图版本返回匹配 profile，V2 身份显式声明 V1 hold。原错配发生在线程创建前，不能算生产接入故障。
- 新增 --queued-follow-up 和 --auto-compact 场景；自动压缩通过合成 usage 触发原生行为，不修改生产阈值或 app-server。
- 凭据文件扫描移至原生进程退出后，消除运行时文件变动的扫描窗口，并保留固定失败检查点/文件系统分类。原首次失败缺少精确 errno，不追认其为扫描通过。
- 工作台结束时等待所属原生进程实际退出；未确认退出时保留临时目录供核对。临时目录删除做有限文件系统重试，仍失败时记录分类并保留目录，结果文件照常落盘。一次首请求前的原生启动超时独立保存，不延长生产期限制造通过。

最终构建的普通聊天、排队追问、steer、工具、自动压缩、两种 Goal、技能、插件和完成历史冷重启共十种场景分别通过，生产 TaskService 及 Main/preload 构建摘要保持一致。并非一次十项全绿：复验批次的 steer 曾在夹具等待期间点击超时，插件一轮因临时目录 ENOTEMPTY 未落下 JSON；前者在相同期限、生产字节不变时复验通过，后者补齐有限清理重试和失败记录后复验通过。原超时根因未独立确定，不将主机负载推断写成已证实原因。上述失败及一个零上游调用的原生启动超时均单独保留，不能用后续通过抹去。

入口核对阶段的完整基线（L11 实施前）：Desktop 3869 项通过、3 项显式跳过，318 份测试文件通过、3 份跳过；后续 release/reference/verifier 合约分别 44/10/35 项通过。完整 lint 为 0 错误、582 项既有警告；node/web 类型检查、构建、两项竞态回归、运行时边界及固定协议校验通过。原 TaskService 定向轮有一项延迟夹具死等失败，修正该夹具后由上述完整基线覆盖。完成时复查所属原生/Git 进程为空，并清理了插件失败轮的精确临时目录。L11 实施后的最新基线为 3884 项通过、3 项跳过，详见独立 [L11 报告](../../management/testing/results/litellm-git-commit-message-20261027.json)。

## 当前尚不能关闭的验收项

L09 仍需在适用的同一次 V2 Main→Java/PG/Redis→LiteLLM 链上覆盖长工具到期、多任务并发、自动压缩、Goal 及活跃执行恢复/注销故障。既有三条 SSE、两次自然到期采用和清理的实际证据继续有效，但本轮局部证据不能扩大它的证明范围。

正式企业许可、真实供应商人民币定价/预算以及多 worker 正向属于原计划独立条件。本轮没有付费供应商调用，没有修改共享 Compose/数据库、app-server 或依赖原生源码。

## 复现

从仓库根目录构建后，每条命令创建自己的临时用户目录和本地夹具。DASWORK_NATIVE_CHAT_REPORT 可设置单次 JSON 路径。需要操作系统允许本地监听、Electron 和私有凭据通道。

```sh
npm --prefix desktop-app run build
node desktop-app/scripts/verify-workbench-native-chat.mjs
node desktop-app/scripts/verify-workbench-native-chat.mjs --queued-follow-up
node desktop-app/scripts/verify-workbench-native-chat.mjs --steer
node desktop-app/scripts/verify-workbench-native-chat.mjs --tools
node desktop-app/scripts/verify-workbench-native-chat.mjs --auto-compact
node desktop-app/scripts/verify-workbench-native-chat.mjs --goal
node desktop-app/scripts/verify-workbench-native-chat.mjs --goal-existing
node desktop-app/scripts/verify-workbench-native-chat.mjs --skills
node desktop-app/scripts/verify-workbench-native-chat.mjs --plugins
node desktop-app/scripts/verify-workbench-native-chat.mjs --cold-restart
node desktop-app/scripts/verify-native-provider-key-refresh.mjs /tmp/native-key-refresh.json --long
```

构建、完整 lint/类型/测试基线、定向回归及边界检查的最终结果、首次失败和显式跳过以机器汇总为准。报告数量不用于估算产品完成比例。

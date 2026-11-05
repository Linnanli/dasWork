# MIG-03/12 宿主终端读取及归属修复

日期：2026-11-03。按[实施计划 AC-05](litellm-a04-implementation-plan.md)接续[原生命令审批](litellm-mig12-command-tools-development-20261103.md)。**当前结论：终端归属错配、异步创建与关闭竞态、账户按钮遮挡工作区入口三项均已修复。** 两项终端修复的工程检查及各自 HOST_TOOLS 实际联验通过；账户布局修复的完整 Electron 已有对话页鼠标回归通过。正式生产验收仍未执行。修复前的三轮失败、各批首次失败及后续通过记录均独立保留。

2026-11-04 布局后续：下表 148px 位移是前批 1680×1050 的已验证历史实现。新暴露的 Files 页签菜单场景已改为账户控件加入既有标题操作区，并让页签栏复用同一宽度测量；插件页、宽度切换及工作区含窄窗口/最大化的正常鼠标操作分别定向通过，见[最新接续及独立构建边界](litellm-mig12-runtime-validation-development-20261103.md)。不改写前批范围或重复请求旧修复确认。

## 已修复问题

| 问题 | 修复结果 | 验证依据与范围 |
| --- | --- | --- |
| 界面终端执行成功，宿主读取却返回无终端 | Main 统一解析稳定客户端编号与原生 thread，保留窗口 owner 和实际 thread 隔离，宿主能读取对应终端及输出。 | 定向 46 项及真实 HOST_TOOLS 联验通过，见[归属修复结果](../../management/testing/results/litellm-mig12-terminal-identity-fix-20261103.json)。 |
| 关闭旧 thread 后，等待工作区解析的旧请求仍创建终端 | 创建前登记取消状态，关闭时立即取消；解析阶段取消保证零 PTY，已开始创建的迟到 backend 返回后释放。 | 定向 64 项及独立 HOST_TOOLS 联验 12 检查点通过，竞态由可控 Promise 测试覆盖，见[竞态修复结果](../../management/testing/results/litellm-mig12-terminal-create-close-fix-20261103.json)。 |
| 账户按钮遮挡已有对话页的工作区入口 | 账户按钮和弹层同步向左移动 148 CSS 像素，普通鼠标可打开工作区与账户面板。 | 登录组件 14 项及完整 Electron 鼠标回归通过，见[布局修复证据和截图](../../management/testing/results/litellm-mig12-account-workspace-layout-fix-20261103-evidence/README.md)。实测窗口为 1680×1050，其他尺寸未验证。 |

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | Main 终端管理器完成身份归属修复及待创建取消、绑定收敛、迟到 backend 清理，不新增对外接口；Renderer 账户按钮及弹层完成位置调整。 |
| 本机验收 | 竞态修复定向 64 项、完整重跑 3797 项、构建及合约检查通过；独立 HOST_TOOLS 第 1 轮 1 项、12 检查点同次通过，exit 0，426.85 秒。此前归属修复第 2 轮 485.18 秒的通过记录单独保留。账户布局修复另经登录组件 14 项、构建和完整 Electron 鼠标回归 1 项验证通过，未重跑完整 HOST_TOOLS。 |
| 正式验收 | 未执行。模拟企业许可、合成上游/价格/用量；真实供应商 CNY、共享部署、多实例及完整 AC-05 仍待验。 |

## 修复及参考依据

参考项目将客户端身份绑定到原生 thread，读取前解析身份，Main 按窗口和会话读取快照，见[身份绑定](../../reference-projects/codex-electron-26.930.31730-beautified/webview/assets/app-shared-b72e16382796.js:193644)、[读取前解析](../../reference-projects/codex-electron-26.930.31730-beautified/webview/assets/execution-1e359a7a0bd1.js:5923)、[Main 快照](../../reference-projects/codex-electron-26.930.31730-beautified/.vite/build/main-lQ71Zm1D.js:146436)。对应 raw 坐标为 `505:23862`、`8:20361`、`1270:11695`；索引、原文件摘要及链路证据已核验，保留在原参考分析证据中。

本项目由 [TerminalSessionManager](../../desktop-app/src/main/terminal/TerminalSessionManager.ts) 负责这一规则：

- 仅 Main 运行时 `bindThread` 建立可信绑定；终端创建不再用 Renderer 自报 `threadId` 写入映射。既有 `localId` 继续作为稳定客户端编号。
- 分组、数量限制及活动终端采用窗口 owner 与规范会话编号。创建、附着、列表、重启、清理及宿主读取共用解析规则，异步提交前核对可能变化的归属。
- owner 和 thread 绑定任意先后均可合并分组，保留 sessionId、PTY、输出和执行状态；只发送既有状态事件，不重放输出或执行命令。用显式附着顺序选择活动终端，输出更新时间不影响选择。
- 宿主读取先限定可信 owner 和实际原生 thread。新 thread 不收编旧 thread 终端；关闭旧 thread 不清理新 thread，窗口销毁立即撤销读取归属，再释放终端。
- 无绑定、owner 不匹配或无匹配终端时，返回精确的 `{"terminalAttached":false}`；不借用其他任务的终端，不自动创建、重启、重跑或进入审批。

未改 preload、IPC/schema、工具返回结构、app-server 或 AI-free client；未增加持久化身份表、跨层接口、独立管理器或模型客户端。内存附着序号替代原活动终端映射，已关闭标记仅处理异步创建/重启与销毁竞态。

## 此前归属修复的实际联验

修复后第 2 轮使用隔离企业账号、固定 LiteLLM 镜像、真实 Java、Electron、app-server、AI-free client 和 Main 动态工具注册表；合成上游从实际公布的工具中选择 `daswork_app__read_thread_terminal`。没有替换工具 handler 或直接调用模型接口。

- 正常“打开底部工作区”按钮经键盘激活创建本机 PTY。快照归属为规范客户端编号，原生 `threadId` 和工作区匹配；两种编号列表查询均命中同一个 sessionId。
- 终端 action 输出含 ANSI 的随机标记并退出 0，执行文件全程恰好一行。实际原生动态工具读取准确终端、工作区、标记和退出码，工具结果已清理 ANSI，调用没有审批。
- Renderer 刷新和 Main 冷启动保留完成历史，工具调用及 action 均零重放。恢复后无活终端，工具精确返回 false，不重新发布原工具快照；随后明确普通续聊成功。
- 原业务会话、原生 Key 身份/秘密指纹及各自期限保持，配置时长仍为 86400 秒，没有续期或换 Key。最终六张旧执行链表零写入。原值仅在内存比较，证据保留脱敏事实。
- 两轮实际使用的 JAR、前端 dist、固定镜像及挂载原生源码/夹具与封存摘要一致。原有 28 个容器、8 个运行的身份/镜像/状态/端口保持，标签资源无残留，Desktop 和记录的 app-server 进程均退出，无付费供应商调用。

本批首轮在初始聊天成功后，因新增测试依赖刷新后已清除的侧栏 `originConversationId` 而失败，未进入终端读取。仅修正测试准备：从正常 UI 创建的终端快照取得规范编号并交叉查询两种编号。生产代码、构建和读取断言保持；首轮日志、JUnit、封存源码和清理结果独立保留，不拼接两轮结果。

## 此前归属修复的工程检查与限制

终端管理器及读取工具最终定向 46 项通过，覆盖绑定前后创建、两种编号交替、重复/乱序绑定、异步绑定/关闭、窗口及 thread 隔离、伪造组合、恢复重试、已完成 action、活动选择、截断及 ANSI 清理。Desktop 完整 `lint`、`typecheck`、`test` 和构建通过；原生运行时边界、协议和真实 app-server 合约检查通过。完整基线后仅删除误复制的重复测试、修正联验瞬态字段断言，并重跑受影响测试/lint/类型检查；生产源码与构建摘要保持。

通用 Electron 回归尝试的 12 项均在启动夹具调用已移除的 `codex:add-local-model` 时失败，尚未进入业务，不能记为通过。本批通过现有企业登录 HOST_TOOLS 场景完成实际终端界面及宿主链路回归；通用夹具迁移另行处理，未恢复旧接口。lint 的既有警告保留，没有错误。

[本批机器结果](../../management/testing/results/litellm-mig12-terminal-identity-fix-20261103.json)、[本批证据](../../management/testing/results/litellm-mig12-terminal-identity-fix-20261103-evidence/)，摘要清单为证据目录 `SHA256SUMS.json`。原暂存条目及本批以外源码保持，无提交、重置或无关清理。

## 本次补齐：异步创建与关闭竞态

独立审查复现了 P2：客户端会话同时绑定旧、新两个原生 thread；旧 thread 的终端创建尚在等待工作区解析时关闭旧 thread，新 thread 仍保留会话 owner。原实现只复核 owner，旧请求因此仍启动一个 PTY。原身份修复的通过记录不覆盖这一时序。

参考项目由 Main 在异步创建前登记取消控制器，[关闭未登记终端时撤销待创建请求](../../reference-projects/codex-electron-26.930.31730-beautified/.vite/build/main-lQ71Zm1D.js:146374)，并在[创建返回后检查取消、释放迟到 backend](../../reference-projects/codex-electron-26.930.31730-beautified/.vite/build/main-lQ71Zm1D.js:146455)。raw 坐标为 `1270:10515`、`1270:12034`、`1270:12411`；摘要、原文件链路和未修改方法的内存复现见[参考证据](../../reference-projects/codex-electron-26.930.31730-beautified/_analysis/semantic-slices/terminal-close-race-20261103/terminal-close-race-evidence.json)。证据不代表启动过完整参考应用，也不证明所有 backend 路径都能在进程构造前取消。

本次仅在现有 `TerminalSessionManager` 内登记待创建操作，第一次 await 前保留 sessionId、owner、规范会话、实际 thread 及取消控制器。可信绑定同时收敛待创建归属，已有 thread 不改归。任务、窗口和管理器关闭同步取消对应操作；解析返回后再次检查取消、生命周期、owner 与可信绑定，取消发生在解析阶段时零 PTY、零终端事件。backend 已开始创建时，迟到结果释放一次，不恢复 running；关闭后迟到错误不覆盖 exited。重复创建和附着改名均不能占用待创建 sessionId，finally 仅清理本次登记。关闭不等待不可取消的解析，不自动创建、重启或重跑。

定向先于生产修改运行：新增断言中 9 项失败；实现后管理器及读取工具 64 项通过。首次完整类型检查发现新增测试漏传列表请求的 `version`，仅修正测试后受影响检查通过。完整测试的沙箱尝试受本地凭据通道限制而停止；正常宿主权限下首轮 3794 项通过、3 项失败、3 项跳过，失败为未改动的冷恢复清理等待、Git 文件读取超时及图表渲染超时。原三份文件以单工作进程复测 35 项全部通过；源码保持，`--maxWorkers=2` 重跑同一完整集合为 326 份文件、3797 项通过，3 项既有跳过，耗时 343.66 秒，不排除测试、不调整超时。发布合约、参考分析和 Codex 验证脚本全部通过；完整 lint（0 错误、588 警告）、类型检查、构建、运行时边界、协议及真实 app-server 合约检查通过。首次失败和最终通过分别保留，不将不同轮次拼接成一次通过。

本次独立 HOST_TOOLS 第 1 轮 1 项、12 检查点同次通过，exit 0，426.85 秒。正常界面工作区按钮经键盘激活创建 PTY，两种身份命中同一 sessionId；action 文件全程一行，实际原生动态工具读到正确终端、ANSI 清理后的输出及退出码，没有审批。刷新及冷启动零重放，恢复后精确返回无终端，普通续聊成功；原业务会话、Key 身份及各自期限保持，最终六张旧执行链表零写入。运行产物与本轮封存摘要一致，客户端和记录的 app-server 均退出；原 28 个容器（8 个运行）的身份、镜像、状态和端口保持，本轮容器、网络及卷无残留。

竞态由可控 Promise 单元测试验证；实际联验覆盖正常界面及真实宿主链回归，没有在生产路径加入暂停开关。解析阶段取消保证零启动；backend 已开始创建时，采用迟到返回后释放，不能撤销已经发生的进程启动。仅 Main 管理器及相关测试、本文和本次证据变化，preload、IPC/schema、工具返回结构、AI-free client 和 app-server 保持。

[本次机器结果](../../management/testing/results/litellm-mig12-terminal-create-close-fix-20261103.json)、[竞态修复证据](../../management/testing/results/litellm-mig12-terminal-create-close-fix-20261103-evidence/)独立保存，证据目录含本次前后源码、差异、各轮日志及 `SHA256SUMS.json`。修复前 122 项及此前归属修复 156 项证据与结果摘要均保持；既有暂存差异保持，无提交、重置或无关清理。

## 历史记录：修复前的三轮失败

以下为 2026-11-03 修复前的范围，已由上方当前结论接续，原结果及全部证据不改写。

| 历史轮次 | exit | JUnit failure / error | 检查点 | 耗时（秒） |
| --- | --- | --- | --- | --- |
| 1 | 1 | 1 / 0 | 7 | 258.48 |
| 2 | 1 | 0 / 1 | 6 | 269.79 |
| 3 | 1 | 1 / 0 | 7 | 239.54 |

第一轮经现有 preload 创建终端，action 输出随机 ANSI 标记并追加一行、退出 0，实际工具却返回精确 false。第二轮鼠标点击被账户按钮遮挡，30000 ms 超时，未创建终端或调用工具。第三轮正常按钮键盘激活创建终端，原生 thread 和工作区匹配，终端会话编号为原生 thread；action 成功，实际工具仍返回无终端，排除了仅测试自行指定编号的解释。

第三轮失败检查点中 action 文件始终一行，原业务会话/原生 Key、绑定和原期限保持；当轮只验到初始聊天旧表零写入，未验到附着读取成功、刷新/冷启动、恢复无终端、普通续聊和最终旧表断言。当时无生产修改，并按要求停在归属修复提案，之后用户明确授权了本批实施。

历史根因是 UI 使用原生 thread，而 Main 活跃发送控制器仍持原始客户端会话编号，终端分组读取未统一身份。原定位源码摘要及提案见旧证据 `native-round3-business-gap.json`、`proposed-terminal-identity-fix.md`；鼠标遮挡提案 `proposed-account-workspace-layout-fix.md` 当时待实施，当前修复见下方账户入口记录。[历史机器结果](../../management/testing/results/litellm-mig12-host-tools-20261103.json)、[历史原始证据](../../management/testing/results/litellm-mig12-host-tools-20261103-evidence/)及其 122 项证据摘要保持。

## 已修复：账户按钮遮挡工作区入口（2026-11-03）

此前完整 Electron 的已完成对话经侧栏重新打开后，普通鼠标点击底部工作区按钮中心仍命中“账户”，见[修复前独立实测](../../management/testing/results/litellm-mig12-account-workspace-pointer-20261103-evidence/README.md)。本次仅将 `LoginGate` 的账户按钮及弹层从 `right-3` 同步改为 `right-40`，向左移动 148 CSS 像素，避开右侧工作区控制区域。

登录组件 14 项、文件 lint、格式检查、类型检查及构建通过。完整 Electron 首轮在初始聊天收到原生服务 HTTP 400，未进入鼠标验证，原因未确认并独立保留；同一产品源码和构建的第二轮只补充脱敏诊断，1 项回归通过（314.25 秒）。通过真实 app-server 完成对话后从侧栏重新打开，普通鼠标可打开底部工作区（终端从 0 到 1）及账户面板；右侧工作区展开和最大化时账户均未与工作区控制按钮相交，展开、最大化、恢复和关闭均正常鼠标完成。未强制点击或用键盘替代。当前验证窗口为 1680×1050，不代表其他尺寸或新一轮完整 HOST_TOOLS 验收。

[本次修改、截图和独立两轮证据](../../management/testing/results/litellm-mig12-account-workspace-layout-fix-20261103-evidence/README.md)保留。Electron、记录的 app-server 及本轮容器/网络/卷已清理，原有 28 个容器保持；两轮产品源码和构建一致。旧失败轮次及原证据摘要未改写。

## 仍开放的范围

[Goal 读取](litellm-mig12-goal-steer-development-20261103.md)已按后续授权完成解除功能清单依赖的 Main 修复，定向回归通过；完整基线与实际联验状态以该记录为准。[Git 发送前取消原查询](litellm-mig12-git-races-development-20261103.md)为历史失败；用户已授权恢复[一次性工作流](git-one-shot-workflow-development-20261103.md)，该查询路径已退出，新方案实施及验证以新记录为准，不宣称旧实现已修复。通用 Electron 旧夹具迁移、其他工具/压缩、完整 AC-05 及正式生产条件继续单独推进。

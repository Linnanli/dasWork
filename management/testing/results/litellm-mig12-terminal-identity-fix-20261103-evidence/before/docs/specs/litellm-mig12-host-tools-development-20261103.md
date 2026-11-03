# MIG-03/12 宿主终端读取联验及归属缺口

日期：2026-11-03。按[实施计划 AC-05](litellm-a04-implementation-plan.md)接续[原生命令审批](litellm-mig12-command-tools-development-20261103.md)。本批当前唯一结论：**三轮宿主工具整组均失败，发现终端归属缺口，生产修复待用户确认。** 前批命令通过结论保持。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 新增独立 `HOST_TOOLS` 实际测试及合成工具响应，复用 Main 注册表和终端 API；第三轮用正常按钮键盘激活创建终端。无生产源码修改。 |
| 本机验收 | 三轮均 exit 1。第二轮点击被账户入口遮挡；第三轮同次初始聊天和终端 action 成功，实际原生动态工具调用由 Main 成功处理，却返回无终端，附着读取断言失败。没有宿主工具整组通过结论。 |
| 正式验收 | 未执行。模拟企业许可、合成上游/价格/用量；真实供应商 CNY、共享部署、多实例及完整新链仍待验。 |

## 实际结果与证据边界

- 生产工具由 Main 既有注册表提供，新建 thread 发布 `dynamicTools`；合成上游只从实际公布的工具中选择 `daswork_app__read_thread_terminal`，经固定 LiteLLM、真实 app-server、AI-free client 和 Main handler 执行。没有替换 handler、直接调用模型接口或新增生产工具。原生 `item/tool/call` 和成功完成事件可见，工具结果回到后续模型请求。
- 第一轮由测试经现有 preload 创建终端；action 输出带 ANSI 的随机标记、向本轮工作区文件追加一行并退出 0，工具实际返回精确的 `{"terminalAttached":false}`，读取断言失败。原观察、JUnit、日志和当轮源码保留。
- 第二轮正常点击“打开底部工作区”被固定右上角账户按钮遮挡，30000 ms 超时，未创建终端或调用工具；原界面错误和单独布局提案保留，尚未修复。
- 第三轮仅更改测试准备，通过正常“打开底部工作区”按钮的键盘激活，通过现有只读列表取得 UI 创建的本机 PTY。其原生 thread、工作区均匹配，终端所归属的会话编号与原生 thread 相同；同样 action 成功，实际原生工具仍返回无终端。断言未放宽，已排除仅测试自行指定编号的解释。原工具结果、UI 固定布尔事实及失败位置在断言前保存，不保存终端正文、Key 秘密或凭据。
- 第三轮在失败检查点核对 action 文件始终一行，原业务会话/原生 Key 身份、秘密指纹、绑定和各自原期限保持；这些原值只在内存比对。初始聊天的六张旧执行链表零写入已验，后续最终零写入断言未执行，不据此推导完整流程。配置时长保持 86400 秒，没有改时钟、换 Key 或续期。
- 后续附着读取成功、ANSI 清理、Renderer 刷新、Main 冷重启、恢复后无终端、普通续聊及最终 Key/旧表断言均未验到。不得将前批结果或不同轮次拼接为本批通过。

## 已定位问题和待确认方案

界面元数据将目标切换为原生 thread（`App.tsx:756`、`ConversationChatRegistry.ts:353`），原活跃发送控制器仍持有初始会话编号（`ConversationTranscriptController.ts:110,564`）。Main 用发送编号绑定 owner 及 thread（`index.ts:629,1649`、`codexChatRuntimeService.ts:687,914`）；终端记录使用 UI 目标，而 `TerminalSessionManager.ts:343` 只读取单个会话分组，导致同任务终端漏读。位置及当时源码摘要见原始证据中的 `native-round3-business-gap.json`。

建议在 Main 现有终端管理器统一受信原始/原生标识的归属解析，严格保留原生 thread 和窗口 owner 隔离，复用既有映射和记录；无匹配仍返回无终端。不得用全局最近终端兜底、自动创建/重跑终端或放宽 Renderer 自报标识。详细提案为原始证据中的 `proposed-terminal-identity-fix.md`，**尚未实施**。用户已要求发现业务逻辑错误后停相关开发等待确认；本批按此停止生产修改。账户入口遮挡工作区按钮另需布局修复确认，提案为 `proposed-account-workspace-layout-fix.md`；键盘可激活不等于鼠标路径通过。

## 分轮及验证

| 轮次 | 终端退出码 | JUnit failure / error | 检查点 | 耗时（秒） |
| --- | --- | --- | --- | --- |
| 1 | 1 | 1 / 0 | 7 | 258.48 |
| 2 | 1 | 0 / 1 | 6 | 269.79 |
| 3 | 1 | 1 / 0 | 7 | 239.54 |

三轮失败分别封存。测试 TypeScript 和选定 lint 三轮通过，Python AST 第一轮通过，后两轮未改 Python，不重复该检查；不重复无关生产测试和构建。各轮实际运行的 JAR、前端 dist、固定镜像、原生补丁及挂载夹具摘要与各自封存一致。源码/构建最终复核、工作区保留、链接及差异检查见机器结果 closure。

[机器结果](../../management/testing/results/litellm-mig12-host-tools-20261103.json)、[原始证据](../../management/testing/results/litellm-mig12-host-tools-20261103-evidence/)，最终清单为证据目录 `SHA256SUMS.json`。原有暂存、未暂存、未跟踪成果、SQL 和历史证据保持；没有提交、重置或清理工作区，受保护 app-server 无修改。原有 28 个容器、8 个运行的身份/镜像/状态/端口保持，三轮标签资源无残留，Desktop 及已记录原生进程退出，无付费供应商调用。

## 用户仍不能完成的操作和下一步

新聊天当前终端无法由宿主读取工具正确返回，鼠标打开底部工作区受账户按钮遮挡；确认上述 Main 归属和布局修复后，补隔离回归、重建 Desktop 并运行完整基线，再独立实际联验。此前[Goal 读取](litellm-mig12-goal-steer-development-20261103.md)、[Git 发送前取消原查询](litellm-mig12-git-races-development-20261103.md)两项修复也仍待确认，不能用旧模型目录确认授权代替。压缩/辅助、其他工具和完整 AC-05 按依赖继续；正式许可、真实人民币来源、共享部署和多实例需要对应条件。

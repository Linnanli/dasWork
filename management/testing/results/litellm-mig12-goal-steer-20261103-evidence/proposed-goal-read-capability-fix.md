# Goal 读取能力误判：待确认的最小修复

2026-11-03；仅方案和证据，未修改生产代码。原始第三轮 exit 1、JUnit、源码和证明保留。机器事实见 `native-round3-business-gap.json`。

## 实际问题

第三轮同次实际 Java/LiteLLM/Hook/Electron/app-server 中，页面排队追问到达原 turn 的 `turn/steer`，同一 turn 的两笔合成请求完成；原 Key、原期限及 thread 保持。随后页面设置 Goal，已观察真实 `thread/goal/set`、`thread/goal/updated` 及自动 `turn/started`，但现有只读 `getConversationGoal` 返回 `unsupported`，整组失败。后续编辑、第二个 Goal turn、清除收尾验收、刷新、冷重启及最终断言未执行，不记整组通过。

## 代码依据及影响

- `desktop-app/src/main/taskExecution/workbenchHistory.ts:8` 返回受信 thread 归属约束的历史适配器，已有 `getThreadGoal`，没有可选 `listExperimentalFeatures`。
- `desktop-app/src/main/conversations/AppServerThreadClient.ts:138` 无条件暴露外层 `listExperimentalFeatures`；底层缺少该能力时抛出 `Experimental feature catalog is not supported by this app-server`。
- `desktop-app/src/main/conversations/ConversationApiService.ts:306` 先检查外层方法并调用，再读取 `getThreadGoal`；将该适配器错误归为 Goal `unsupported`，实际 Goal 读取 RPC 未发出。
- `desktop-app/src/main/taskExecution/TaskService.ts:820` 的 `withWorkbenchHistory` 已核对登录、thread 归属及读取后当前会话，可直接复用，不读取个人/全局历史。
- 固定只读来源 `codex/codex-rs/app-server/src/request_processors/thread_goal_processor.rs:165` 的真实 `thread/goal/get` 自行检查 Goals 开关，关闭时返回固定 `goals feature is disabled` 错误，不需要伪造启用能力。该目录禁止修改，本批仅按行查看。

因此运行中虽收到 Goal 通知，持久化目标读取/恢复仍被错误标为不支持；不能据此声称刷新及重启恢复完成。

## 建议实现范围

让外层历史客户端准确保留底层可选能力：只有底层实际提供 `listExperimentalFeatures` 时才暴露该方法。有真实目录时继续核对 disabled，目录失败仍失败；没有目录时沿现有受权 `getThreadGoal` 查询，由该原生 RPC 对 Goal 支持/启用情况作权威判断。保留真实不支持、禁用和读取失败的分类，不将任意错误解释为已启用或成功。

复用既有 Main/preload/API 和原历史租约；不新增 API、表、缓存、后台任务或模型客户端，不借用个人/全局 CODEX_HOME，不恢复推理、不发送额外 turn、不替换或延长 Key，不修改 app-server。补有/无目录、明确 disabled/不支持、实际 get 失败及正常历史读取的行为验证，按影响完成 Desktop 基线、构建及新一轮实际选定场景。第三轮及更早失败保持原件，不能由后轮通过覆盖。

## 其他未决

第二轮初始普通请求 HTTP 400 根因未定，本轮未复现，不能反推已修复。Git 发送前取消原查询 `thread not loaded` 是另一条待确认修复，不因本次确认自动授权。

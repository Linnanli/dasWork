# MIG-03/12 原 turn 引导及 Goal 读取联验

日期：2026-11-03。按[实施计划 AC-05](litellm-a04-implementation-plan.md)和[原生 Goal/steer 合同](../codex-app-server-official-notes.md)推进既有新会话链，接续[长执行及排队批次](litellm-mig12-long-queue-development-20261103.md)。本批只增加测试和脱敏观测，发现 Goal 读取业务缺口后停止相关生产修改，已提出确认请求；[Git 发送前取消查询缺口](litellm-mig12-git-races-development-20261103.md)仍单独待确认。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 独立 `GOAL_STEER` 测试入口、原生方法观测及部分流屏障已交付；生产代码未改，Goal 读取最小修复待确认。 |
| 本机验收 | 三轮整组均失败。第三轮通过初始实际聊天和原 turn 引导的 8 个累计检查点；Goal 已设置并启动一个原生 turn，但读取误判 `unsupported`，后续编辑、连续 turn、清除收尾、刷新/冷重启和最终断言未执行。不得标为 Goal/steer 整组或完整 AC-05 通过。 |
| 正式验收 | 未执行。模拟企业许可、合成上游/用量/价格，真实供应商 CNY、共享部署、多实例及完整故障矩阵未验。 |

## 实现及实际范围

复用既有 Java/LiteLLM/Hook/Electron/Main/preload/Renderer/固定真实 app-server；未新增生产 API、表、持久化状态、后台任务或模型客户端，未修改受保护 app-server。测试将原 `GIT_FAULTS` 部分流屏障合并为场景专用名字，原 Git 标记和行为保持；`GOAL_STEER` 仅在显式隔离会话测试和模拟许可开关下使用独立 UUID 标记，等待上限 110 秒。

第三轮在初始实际聊天后明确发送一笔普通请求，等待合成上游流及 Main 实际文本增量。页面将追问加入队列并点击“引导”，观察真实 outbound `turn/steer` 指向原 thread 和活跃 turn，无新增 `turn/start`、`turn/started` 或模型调用，队列消费一次。释放原响应后，固定 app-server 在同一 turn 继续请求一次合成上游并完成。两笔上游请求属于一个原生 turn；两处检查点均核对原会话/Key、原生 Key、归属、模型集合、原 thread 及各自原期限保持。

随后通过现有 `/goal` 设置目标，已收到真实 `thread/goal/set`、`thread/goal/updated` 和自动 `turn/started`。测试在 `getConversationGoal` 读取返回 `unsupported` 时失败，没有放宽断言或继续后续场景。失败清理调用现有 Goal clear 并释放自有屏障，Desktop 及所记录原生进程退出；清理成功不替代 clear-drain 业务验收。六张旧执行表零写入只在初始聊天检查点完成，最终检查未到达。

仅保留白名单方法、方向、公开 thread/turn 编号、终态枚举、固定错误码及包相对堆栈位置；不归档协议正文、提示词、凭据或原始错误消息。Key 与期限在内存比较，不落新业务数据库。

## 分轮结果

| 轮次 | 终端退出码 | JUnit failure / error | 检查点 | 耗时（秒） |
| --- | --- | --- | --- | --- |
| 1 | 1 | 1 / 0 | 6 | 266.65 |
| 2 | 1 | 1 / 0 | 5 | 316.88 |
| 3 | 1 | 0 / 1 | 8 | 271.04 |

1. 第一轮在页面乐观插入追问后立即读取异步方法计数，预期 1、实际 0，未进入 Goal。只在测试增加真实 `turn/steer` 及 Goal RPC 的有界等待，保留原精确 turn、调用数和 Key 断言；失败保留，不能记实际 steer 通过。
2. 第二轮初始普通聊天返回 HTTP 400、`errorInfo=other` 及 `NATIVE_UNAVAILABLE`，零文本增量，仅完成前 5 个准备检查点，未执行 steer/Goal。根因未定；未点击重试、未自动重发原请求，也没有以第三轮新场景通过反推该原因已修复。下一轮仅增加测试白名单错误码和包相对堆栈观测。
3. 第三轮原 turn 引导选定子场景实际通过，Goal 读取缺口导致整组失败。第三轮没有再次复现第二轮初始聊天 HTTP 400；原生日志中的凭据更新固定异常帧不被解释为第二轮根因。

各轮原输出、JUnit、源码和运行时摘要保留。测试类型和选定文件 lint 三轮均通过；Python AST 前两轮通过，第三轮未修改 Python，不重复检查。生产源码与构建未改，复用前批 JAR、67 个管理前端 dist、Desktop 构建和固定 LiteLLM 镜像；每轮独立核对实际容器 JAR、dist、原生来源和挂载测试脚本摘要。不重复未受影响的 Git、长执行、应用检查、构建和完整 Desktop 基线。

## 业务缺口及待确认方案

`workbenchHistory.ts` 提供受权 `getThreadGoal`，未提供可选 `listExperimentalFeatures`。`AppServerThreadClient.ts:138` 无条件暴露后者，底层不存在时抛“不支持”；`ConversationApiService.ts:306` 在读取实际 Goal 前调用并将该错误归为 `unsupported`。本轮已证明 Goal 能设置并启动，不能将适配器缺方法等同于原生 Goal 不支持。

建议外层只暴露底层真实提供的可选目录能力；有目录时继续核对 enabled/disabled，无目录时复用受权 `thread/goal/get`，由原生 RPC 判断支持/禁用，保留真实错误分类。继续复用 `withWorkbenchHistory` 的登录/thread 归属及会话当前性检查，不借用个人/全局历史、不补发推理、不伪造 enabled、不换 Key 或延期。

[机器缺口](../../management/testing/results/litellm-mig12-goal-steer-20261103-evidence/native-round3-business-gap.json)和[完整最小方案](../../management/testing/results/litellm-mig12-goal-steer-20261103-evidence/proposed-goal-read-capability-fix.md)已保存，用户确认前不实施。该方案不包含另一条 Git 原查询修复的授权。

## 封存及下一步

[机器结果](../../management/testing/results/litellm-mig12-goal-steer-20261103.json)、[原始证据](../../management/testing/results/litellm-mig12-goal-steer-20261103-evidence/)，目录 `SHA256SUMS.json` 封存逐轮源码、产物摘要和检查。工作区内容、链接及差异另行核对；保留原暂存、未暂存、未跟踪成果、已应用 SQL 及全部历史证据，无提交、重置或源码清理。

原有 28 个容器、8 个运行的身份、镜像、状态和端口保持，三轮标签资源全部清零，Desktop 及原生子进程退出。零付费供应商调用。

用户当前仍不能可靠完成已保存 Goal 读取/恢复；本批 Goal 编辑/连续执行/刷新/冷重启场景尚未验收。确认后实施最小修复、覆盖可选能力和真实失败行为、按影响运行 Desktop 基线/构建，再执行新一轮实际场景；第二轮初始 HTTP 400、Git 查询缺口、工具/压缩等完整 AC-05 和正式条件继续单独跟踪。整体目标仍未完成。

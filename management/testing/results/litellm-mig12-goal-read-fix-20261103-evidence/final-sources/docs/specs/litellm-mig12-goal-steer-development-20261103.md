# MIG-03/12 原 turn 引导及 Goal 读取联验

日期：2026-11-03。按[实施计划 AC-05](litellm-a04-implementation-plan.md)和[原生 Goal/steer 合同](../codex-app-server-official-notes.md)推进既有新会话链，接续[长执行及排队批次](litellm-mig12-long-queue-development-20261103.md)。**当前结论：Goal 读取已解除功能清单依赖，定向回归及相关工程检查通过；实际 Goal/steer 整组仍未验收通过。** 修复前三轮失败及旧提案作为历史证据保留；[Git 发送前取消查询缺口](litellm-mig12-git-races-development-20261103.md)仍单独待确认。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | Goal 读取直接调用受权原生接口；删除 Goal 链路多余的功能清单转发和接口声明，保留其他业务的目录用途及原认证/归属检查。 |
| 本机验收 | 定向 4 文件、122 项通过；lint、类型、构建、原生边界和协议检查通过，真实 app-server 合约单独复测通过。完整 Vitest 为 3808 通过、4 个 Git 超时、3 个既有跳过；两个失败 Git 文件独立复测各 11 项全通过，未宣称一次完整基线全绿。后续发布/参考分析/Codex 验证器合约分别 44/10/35 项通过。 实际 GOAL_STEER 第 1 轮初始聊天 HTTP 400，第 2、3 轮隔离服务启动健康检查失败；三轮均未进入 Goal 场景，未标为实际 Goal 整组通过（第 3 轮 0 个检查点）。 |
| 正式验收 | 未执行。模拟企业许可、合成上游/用量/价格，真实供应商 CNY、共享部署、多实例及完整故障矩阵未验。 |

## 本次修复（2026-11-03）

`ConversationApiService` 的独立 Goal 查询和打开会话共用直接读取方法，不再查询 `experimentalFeature/list`。原生成功返回 Goal 或 `null`；缺少 Goal 方法、明确不支持或方法不存在返回“不支持任务目标”；原生固定错误 `goals feature is disabled` 返回“未启用任务目标”；其他失败返回读取错误，普通历史仍可打开。

删除 `AppServerThreadClient` 的目录转发、两层 Goal 接口中的目录声明及相关类型导入；Primary Runtime 等其他目录使用保持。复用 `workbenchHistory`、登录/线程归属及异步提交后的会话有效性检查，不新增连接、初始化、状态、缓存或公共接口，不修改 app-server、AI-free client、preload、IPC/schema 或 Renderer。

新增实际历史适配器组合回归，覆盖目录不存在、空、禁用和抛错，非空及空 Goal 的两条读取入口、原生错误分类和普通历史恢复；新增受权 Goal 读取在跨账号、退出和在途会话失效时的边界回归。现有首次保存后 Goal 回填回归一并通过。

## 修复前三轮范围（历史，2026-11-03）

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

## 修复前缺口及旧方案（历史）

`workbenchHistory.ts` 提供受权 `getThreadGoal`，未提供可选 `listExperimentalFeatures`。`AppServerThreadClient.ts:138` 无条件暴露后者，底层不存在时抛“不支持”；`ConversationApiService.ts:306` 在读取实际 Goal 前调用并将该错误归为 `unsupported`。本轮已证明 Goal 能设置并启动，不能将适配器缺方法等同于原生 Goal 不支持。

旧提案建议仅在目录存在时继续检查 enabled/disabled。用户后来明确选择参考项目的直接读取方案，本次完全删除目录前置条件；旧提案不再代表当前实现。原 `withWorkbenchHistory` 的登录/thread 归属及会话当前性检查继续使用，不借用个人/全局历史、不补发推理、不伪造 enabled、不换 Key 或延期。

[机器缺口](../../management/testing/results/litellm-mig12-goal-steer-20261103-evidence/native-round3-business-gap.json)和[旧最小方案](../../management/testing/results/litellm-mig12-goal-steer-20261103-evidence/proposed-goal-read-capability-fix.md)原样保留。本次授权不包含另一条 Git 原查询修复。

## 历史证据及剩余范围

[历史机器结果](../../management/testing/results/litellm-mig12-goal-steer-20261103.json)、[历史原始证据](../../management/testing/results/litellm-mig12-goal-steer-20261103-evidence/)，原目录 `SHA256SUMS.json` 封存修复前三轮源码、产物摘要和检查。工作区内容、链接及差异另行核对；保留原暂存、未暂存、未跟踪成果、已应用 SQL 及全部历史证据，无提交、重置或源码清理。

原有 28 个容器、8 个运行的身份、镜像、状态和端口保持，三轮标签资源全部清零，Desktop 及原生子进程退出。零付费供应商调用。

本次[机器结果](../../management/testing/results/litellm-mig12-goal-read-fix-20261103.json)和[独立证据](../../management/testing/results/litellm-mig12-goal-read-fix-20261103-evidence/README.md)保留源码、构建摘要、全部失败与复测、实际进程和容器清理记录。修复前第二轮及修复后第一轮的初始 HTTP 400、Git 查询缺口、完整 AC-05 和正式条件继续单独跟踪。不能以 Goal 读取的局部修复代表完整 AC-05 或正式验收。

## 本次验证边界（2026-11-03）

定向 4 文件、122 项通过；lint、类型、构建、原生边界和协议检查通过，真实 app-server 合约单独复测通过。完整 Vitest 为 3808 通过、4 个 Git 超时、3 个既有跳过；两个失败 Git 文件独立复测各 11 项全通过，未宣称一次完整基线全绿。后续发布/参考分析/Codex 验证器合约分别 44/10/35 项通过。

实际 GOAL_STEER 第 1 轮初始聊天 HTTP 400，第 2、3 轮隔离服务启动健康检查失败；三轮均未进入 Goal 场景，未标为实际 Goal 整组通过（第 3 轮 0 个检查点）。

三轮产品源码和构建摘要完全一致；未放宽断言或增加超时。完整基线沙箱轮因 `listen EPERM` 停止，首个宿主轮在高负载（1 分钟约 124）下出现多文件超时后停止，随后用两个 worker 完成全量；各原始日志均保留。真实 app-server 合约首轮失败、构建结束后单独复测成功，不以复测改写原失败。

实际 Goal 编辑、连续执行、清除、刷新和冷重启未取得整组通过证据；非空 Goal 的两个读取入口由适配器组合回归覆盖。原有 28 个容器（8 个运行）的身份、镜像、状态和端口三轮保持，本轮标签资源全部清零；未改 Git 查询、HTTP 400、启动健康检查或发布门禁。模拟许可/合成上游，不计正式 CNY、多实例或完整 AC-05 验收。

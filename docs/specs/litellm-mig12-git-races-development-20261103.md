# MIG-12 当前会话 Git 取消边界：历史查询失败记录

**当前说明（2026-11-03）：** 用户后续授权恢复[Git 一次性工作流](git-one-shot-workflow-development-20261103.md)。专用持久生成、历史查询及回填路径已退出；本文件保留旧实现的失败、证据及当时提案，下方“待确认/未实施”只描述当时范围，不再是当前待办，也不表示旧查询实现已修复。新实现重新验证，不沿用旧通过结论。

日期：2026-11-03。接续[流式取消及实际进程中断批次](litellm-mig12-git-faults-development-20261103.md)，按[业务审查 L11](litellm-integration-business-logic-review-20261028.md)及[实施计划](litellm-a04-implementation-plan.md)补选定实际边界。前批结论保持，本批没有通过的实际整组结果。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 新增独立 `GIT_RACES` 和测试专用真实 stdio 暂停转发器；首轮测试启动器问题已修正。未改生产源码或 app-server。原结果查询业务修复待用户确认。 |
| 本机验收 | 第 1、2 轮各 1 项均失败。第 2 轮初始实际聊天及旧链零写入通过，在发送前取消后的原结果查询报 `thread not loaded`；仅 7 个前置检查点，不能算整组通过。 |
| 正式验收 | 未执行。模拟企业许可、合成上游和价格，真实 CNY、共享部署、多实例及完整入口仍未验。 |

## 实际缺口与影响

第二轮暂停 Main 原始 `turn/start`、尚未交给真实 app-server，确认有原生成编号且显示生成中，合成模型新增调用数为 0。通过现有弹窗取消后，Main 实际关闭连接，转发器保存公开结论 `TRANSPORT_CLOSED_WITHOUT_FORWARDING`；本地缓存 `CLEARED` 断言通过。随后同一编号的 `git:read-commit-message` 抛出 `JsonRpcError: thread not loaded`。

位置是 `desktop-app/src/main/taskExecution/TaskService.ts` 的 `readGitCommitMessage`，约 1007–1013 行：只要有 thread/layout 就读原生历史，直到读后才核对已确认的 `nativeTurnId`。因此尚无确认 turn 的取消记录虽然有本地持久状态，用户仍无法按原编号读取它。未确认 turn ID 也不足以关联可信完整主题。

待确认的最小方案：完成既有认证、归属和仓库绑定校验后，无已确认 turn ID 时直接返回已有持久状态，保持取消/未知、无正文及 `archived=null`；已有确认 ID 时继续原生历史核验。不得改成成功、自动重发、暂存/提交或吞掉其他读取错误，权限、共享 Key 及两个原期限保持。详见[具体方案](../../management/testing/results/litellm-mig12-git-races-20261103-evidence/proposed-business-query-fix.md)和[故障证据](../../management/testing/results/litellm-mig12-git-races-20261103-evidence/native-round2-business-gap.json)。

依用户“若发现业务逻辑错误……停止相关部分等待我确认”要求，已停止相关生产开发并发起确认，尚未实施方案。该待确认方案不是已生效的业务规则。

## 测试增量及范围

旧发送前取消夹具暂停的是已退出的 Main 签名确认；前批合成 SSE 暂停发生在上游收到请求后，均不能覆盖本批边界。因此复用私有 launcher 启动同一固定原生二进制，仅暂停真实 `turn/start` 或 `turn/completed` 包，其他包逐行原样转发，不合成响应或改变协议，不增加生产钩子、API、表、后台任务或模型客户端。只记录方法名、公开状态、屏障编号及测试进程号，不保存协议正文、提示词或凭据；wrapper 与真实子进程都纳入清理。

本批已写终态通知取消、实时/刷新/冷重启原查询、零补发及原 Key/期限断言，但第二轮在此前失败，后续没有执行。取消后的 Git HEAD/index、Key/期限最终断言也未到达，不宣称其实际通过。没有重跑未受影响的前批已通过测试，也不拿前批结果补齐本轮。

## 分轮与封存

| 轮次 | 实际终端退出码 | JUnit failure / error | 已完成检查点 | 耗时（秒） |
| --- | --- | --- | --- | --- |
| 1 | 1 | 1 / 0 | 5 | 326.52 |
| 2 | 1 | 0 / 1 | 7 | 297.1 |

第一轮在初始聊天失败，尚未到 Git 场景。生产 `NativeCreation` 按既有环境白名单启动，测试转发器所需两个测试标志未继承，触发其自身保护。仅在私有 `GIT_RACES` launcher 显式设置标志，以新编号重跑；未放宽生产白名单。第二轮初始聊天实际通过，随后暴露上述业务查询缺口。两轮失败原输出、JUnit、当轮源码、运行镜像/产物核对、进程清理和 Docker 记录均保留。

两轮测试类型、选定测试 lint 和 Node 语法检查均通过；它们不代表业务验收通过。生产源码及构建未改，复用已验证 JAR、67 个管理端 dist、桌面源码/产物及固定原生镜像。没有真实供应商或付费调用。

[逐轮机器结果](../../management/testing/results/litellm-mig12-git-races-20261103.json)、[原始证据](../../management/testing/results/litellm-mig12-git-races-20261103-evidence/)。最终清单为目录内 `SHA256SUMS.json`，源码/产物按轮封存；报告内 `closure` 只表示链接、差异和工作区保留核对，不表示业务通过。

原有 28 个容器、其中 8 个运行的身份、镜像、状态、端口保持；两轮标签容器、网络和卷均无残留，Desktop、wrapper 及已记录原生子进程退出。原有暂存、未暂存和未跟踪成果、历史证据和已应用 SQL 保留，无提交、重置或清理源码工作区。

## 下一步

收到本方案确认后，补无确认 turn 的取消/未知读取、归属拒绝及已确认完整历史的必要单测，再重跑本组实际协议边界与原查询/刷新/冷重启。未确认前不实施生产修复。完整 Git 故障、其他会话入口、正式许可、真实 CNY、共享部署和多实例验收仍开放。

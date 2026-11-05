# Git 一次性提交工作流恢复

2026-11-04 MIG-12 当前单元基线：[本批记录](litellm-mig12-baseline-stability-development-20261104.md)已修复图片测试固定 20ms 等待的竞态，并为既有稳定性入口补阶段/轮数参数；生产业务代码未改。第 1 轮同一输入完整 unit 项目及七个真实 Git 文件合计 3825 通过、3 项原 opt-in 跳过，2775 份运行输入保持，改动文件 lint 零错误/警告及渲染端类型检查通过。原 2026-11-03 各轮失败和日期保持；本批不是默认完整 npm test，也不替代实际 Stop、生产镜像或正式验收。整体目标未完成。 下方 2026-11-03 的结论保留其原批次范围。

日期：2026-11-03。范围：用户授权的五步恢复方案，实施时工作区为基线，不回滚旧版本。当前结论：代码及本次选定隔离联验已完成；新方案实际正向、五项故障及竞态整组通过，补充两项保护修正后的最终构建也通过实际故障组复验。完整单元集合未同轮全过，不宣称完整 Desktop 基线或正式生产验收通过。

## 当前行为与职责

- Main `TaskService.generateTextOnce` 复用当前认证、模型目录、会话配置读取和 NativeThreadHost；原生 `thread/start` 明确 `ephemeral:true`，无 resume、历史读取或持久任务闭合检查。配置意图及回执只在内存中持有，专用受保护目录仅供本次运行，关闭后移除。
- `ManagedGitCommitMessageService` 只构建既有有界提示词、调用一次生成和校验主题。`LocalCommitService` 负责 30 秒总时限、取消登记及生成到 Git 阶段的同步交接；生成完整有效后才暂存并提交，推送仍由现有调用方执行。手写文案不进入生成。
- 生成沿用原登录会话 Key、原期限及 app-server → LiteLLM/Hook 路径；不增加模型客户端、认证机制、表、后台任务或持久 Git 工作流，不修改 app-server/AI-free client。
- 失败、取消、超时、会话失效和连接中断不使用部分输出、不进入暂存/提交/推送、不自动重试。Main 将本次生成绑定原发送 frame、账号 scope 和完整 Git target；刷新/导航、Renderer 进程退出、窗口销毁及账号 scope 释放使信号失效，不依赖页面卸载消息。
- 生成界面关闭或显式取消会先失效本页操作，再发送受控取消。已进入 Git 阶段则取消返回 `accepted:false`，不承诺撤销暂存/提交/推送；Git 失败继续使用原错误及仓库状态处理，不自动重放。
- 已知 turn 取消时尝试原生中断，之后关闭本次连接/进程、清除私有凭据副本及临时配置。清理失败使生成失败并记录脱敏检查点，不影响其他对话共用 Key。

## 删除及兼容范围

Renderer、preload、shared 和 Main 均删除 `listCommitMessages`、`readCommitMessage`、历史状态、原结果查询/回填及 UNKNOWN 恢复交互；`generationRequestId` 只作在途取消和日志关联。取消返回 `{accepted:boolean}`，提交新增 `generation-cancelled`、`generation-timeout`，界面不推断 Provider 已停止或共享 Key 已撤销。普通提交、提交并推送、切换分支前提交共用原流程。

旧记录继续由现有存储 schema 解码，Git intent 仍从普通聊天列表隔离。当前 TaskService 拒绝旧 Git intent 进入普通持久任务，新 Git 路径零写入 owner、workflow、journal 和正文。专用 Git owner/list/read/finish 收尾实现已删除。

历史责任核对：原 LegacyTaskService 的通用原操作读取、stop、执行终态及凭据清理能力仍被普通历史维护使用，既有 `chatControlOperationId` 的 Git 确定性中断兼容分支继续保留；删除它会使旧在途操作失去既有中断/凭据清理入口。退出条件为既有维护确认对应历史原操作和私有任务凭据全部清理，届时与通用旧执行链一起退出。本次不读取个人加密记录、不声称所有已部署用户没有未完成责任，不新增迁移器或长期 Git 恢复入口，不改写旧结果、归属或凭据到期时间。

## 验证记录

当前实现的测试覆盖：成功/手写文案/无效主题、取消与完成交接、发送前取消、迟到结果、30 秒超时、账号切换、窗口/导航/Renderer 销毁、原 owner/仓库隔离、临时线程只读且不发布工具、已知 turn 中断及临时目录释放。新增调用方竞态验证创建分支期间取消不发送生成，以及进入 Git 阶段后拒绝取消仍完成原选定推送。

工程证据保存于 [engineering](../../management/testing/results/git-one-shot-20261103/engineering/source-manifest.json)，源码 SHA 明确本任务范围；没有修改 app-server 或 AI-free client 源码，无需该 client 的 `qa`。

| 检查 | 本次结果 |
| --- | --- |
| Desktop lint / typecheck / 构建 | 通过；lint 为 0 errors、588 个既有 warnings |
| 完整单元集合，第 1 次完成运行 | 3816 通过、3 失败、3 跳过；失败为历史消息回放及两个 Git 读取超时 |
| 完整单元集合，第 2 次完成运行 | 3816 通过、3 失败、3 跳过；失败为历史消息回放、图片保存和长 Goal 观测；本任务涉及文件通过 |
| 定向复核 | 第 2 轮失败文件及提交调用方共 4 文件、186 项全部通过，包含新增两项竞态；未放宽断言或时限，不转记完整集合同轮全过 |
| 最后两项保护修正后定向回归 | 6 个 Git/界面文件、86 项通过；含“先取消、收尾跨过 30 秒”和“旧请求迟到完成/失败时新生成仍可取消”共四项新增回归；修正后 lint、类型和构建均通过 |
| `test:release-contract` / `test:reference-analysis` / `test:codex-verifiers` | 分别 44 / 10 / 35 项通过；完整 `npm test` 默认并发运行曾中止，以上与完整单元集合分项执行 |
| `verify:codex-native-runtime-boundaries` | 通过 |
| `verify:codex-app-server-protocol-contract` | 通过，固定版 `0.158.0-alpha.2.1` 的协议树一致 |
| `verify:real-codex-app-server-contract` | 通过，实际固定二进制，模型目录 7 项 |
| 当前 TaskService 原生会话探针 | 通过：同 Key 的一次性 Git、零持久 Git workflow/历史读取、零共享 Key 撤销、其他对话继续，连接/进程退出及临时资源移除 |
| 管理端本次测试夹具 lint / 类型 | 通过 |

原生会话探针使用实际生产 Main、AI-free client 和固定 app-server，本地 TLS Provider、Java 登录和模型目录为合成夹具；不包含实际 Java/LiteLLM/Renderer。报告中的普通聊天 owner/journal 不属于 Git 的持久状态，不能把整个探针的历史方法调用总数误读为 Git 历史读取。

实际整链复用现有独占 Compose、企业账号和隔离 Git 仓库；真实 Java、固定 LiteLLM/Hook、Electron、固定 app-server，企业许可及付费上游/价格为测试夹具。当前轮次记录：

| 轮次 | 结果及边界 |
| --- | --- |
| 1 | Compose 启动操作超过 300 秒，未进入 Git 场景 |
| 2、3 | 原生服务健康检查失败，未进入 Git 场景 |
| 4 | 健康检查明确为系统 LibreSSL 生成的证书缺少 Python 3.13 严格验证要求的 Authority Key Identifier；修正测试 PATH 使用 OpenSSL 3，未削弱 TLS |
| 5 | 健康及管理端启动通过；组织初始化后仍为 `PLANNED`，未启动 Electron 或 Git。前五轮命令另有测试编号格式错误，兜底清理拒绝；各轮主清理已退出，并独立核对六轮资源零残留 |
| 6 | 管理端启动约 139 秒，超过现有 120 秒就绪窗口，未进入 Git 场景 |
| 7 | 独立运行期间发生约 34 分钟执行停顿，部署 fixture 超过 480 秒，未进入 Git 场景；已校验运行标签后清理专用容器、卷、网络，TLS 目录亦已退出，见清理证据 |
| 8 | 使用随测试退出、有 1500 秒上限的防休眠包装独立运行；隔离数据库重置与后台任务持锁发生死锁，未进入 Git 场景 |
| 9 | 复用既有“停止本轮后端再重置种子数据”的隔离夹具顺序后，实际 Git 生成提交、权限拒绝、预算拒绝、重开/刷新/Main 冷重启零恢复及同 Key 后续聊天通过；最后的会话失效注入尝试修改不可变到期时间，被数据库拒绝，整轮未通过 |
| 10 | 改为仅注入本轮会话撤销状态，保留原 Key/期限；正向整轮通过，见下表新方案证据 |

新方案实际验证（与以上失败启动轮次及旧方案报告分别记录）：

| 场景 | 本轮结果 |
| --- | --- |
| `GIT_COMMIT_MESSAGE` 第 10 轮 | 1 项通过，实际生成并提交一次；原生模型权限拒绝、预算拒绝及会话撤销状态失效均零上游/零 Git 写入；重开、刷新和 Main 冷重启零恢复/补发，原 Key/原期限及后续普通聊天保持。见 [JUnit](../../management/testing/results/git-one-shot-20261103/session-round10.xml) |
| `GIT_FAULTS` 第 1 轮 | 1 项通过，实际部分文本到达后取消、关闭弹窗、刷新、30 秒超时和 app-server 中断均不用半截主题、不暂存/提交；刷新/冷重启零恢复/补发，原 Key/原期限及随后聊天保持。见 [JUnit](../../management/testing/results/git-one-shot-20261103/faults-round1.xml) |
| `GIT_RACES` 第 1 轮 | 1 项通过，分别拦住实际 `turn/start` 发出前的包、实际 completed 通知到 Main 前的包，接受取消后原包未转发、未暂存/提交；前者零模型调用，后者一次已发生模型调用但零补发；刷新/冷重启零恢复，原 Key/原期限及随后聊天保持。见 [JUnit](../../management/testing/results/git-one-shot-20261103/races-round1.xml) |
| `GIT_FAULTS` 第 2 轮 | 取消分类修正后复跑，隔离后端重启超过现有 120 秒就绪窗口，未进入业务场景；资源已清理 |
| `GIT_FAULTS` 第 3 轮 | 最终构建独立复验 1 项通过，五项故障、重开/刷新/Main 冷重启零恢复或补发、原 Key/原期限及随后聊天均通过；Desktop 关闭及 app-server 进程退出通过。见 [JUnit](../../management/testing/results/git-one-shot-20261103/faults-round3.xml) |

四组通过报告均确认 Desktop 客户端关闭、app-server 进程全部退出，六张旧执行链表零写入。本任务 14 个独占部署的容器、网络、卷已独立核对零残留，见[资源审计](../../management/testing/results/git-one-shot-20261103/owned-resource-audit.json)。隔离许可、合成上游及价格范围保持，不升级为正式生产验收。

最后补查两项边界：取消或账号 scope 已失效、收尾跨过 30 秒时，原定时器会把已取消改报为超时；关闭后重开并开始新生成时，旧请求迟到完成或失败会清掉新的取消句柄。四项新增测试均先复现失败。现定时器保留先发生的取消分类，界面复用现有句柄确认回调归属后才清理或显示错误；86 项 Git 定向回归通过，未新增流程控制器或恢复机制。正向/竞态及第 1 轮故障使用这两项补充修正前的一次性实现，第 3 轮故障用于最终构建复验，版本 SHA 与检查边界见 [validation-revisions.json](../../management/testing/results/git-one-shot-20261103/engineering/validation-revisions.json)。

已为 Git 夹具增加脱敏初始化诊断，不打印凭据。第 5 轮的写入结果不明未重放；后续轮次均使用新的独占部署。防休眠包装随测试退出且有上限，不改变系统电源设置或业务期限。会话失效由隔离 SQL 注入撤销状态，Main/Java 仍做真实会话校验，不冒充自然到期或用户退出动作。成功、原 Key/期限、原生权限与预算拒绝、会话失效、流式取消、进程中断、协议边界、刷新/冷启动及资源清理各项必须以新方案实际结果确认。未跑到的场景不计通过；正式许可、真实供应商人民币费用、共享部署和多实例不是本批正式验收结论。

## 历史记录

原 [Git 正向](litellm-mig12-git-session-development-20261103.md)、[故障](litellm-mig12-git-faults-development-20261103.md)及[竞态查询失败](litellm-mig12-git-races-development-20261103.md)保留原日期、生产实现和范围。原“取消后查询报 thread not loaded”所在专用查询路径现已退出，不将其标为旧实现修复，也不沿用旧方案通过作为本次通过。

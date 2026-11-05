# LiteLLM 原生连接初始化及认证助手接续记录

日期：2026-11-04。本批接续前批五轮双 Native 缓存联验，不重做 MIG-01。当前结论：已修复无凭据冷读配置下 Electron 助手的执行模式缺项；局部实际验证通过，双 Native 整组及正式验收未完成。预算失败后的业务收口修复已单独提请确认，尚未实施。首聊天历史 HTTP 400 仍不能据本批追认已修复。

## 开发交付

`NativeCreation.nativeCreationLaunch` 为原生配置启动固定设置 `ELECTRON_RUN_AS_NODE=1`。原先该标志只随凭据通道环境交付，冷读宿主没有通道，仍复用带 Electron `auth.command` 的原始配置。现在助手可以按 Node 执行，在没有通道和 Key 时迅速失败关闭。没有向冷读宿主增加凭据、接收器或模型客户端；没有调整 3000 毫秒超时、重试、TLS 或原始线程配置。

沿用 Main 的既有启动环境负责此事实，不增加跨层接口、数据库状态或后台任务。冷读回归同时断言 Node 模式、无通道描述符、无通道 Key，以及仅发送 `thread/read`。原始配置内容、版本约束、完整历史边界和 app-server 协议不变。

测试观测补充 `initialize` 的请求/响应阶段；双 Native 夹具接通已有脱敏 Main 诊断及固定启动失败检查点。观测仍有条数、行长度和文件权限限制，不保存 RPC 参数、结果、编号、凭据或原生文本，不修改转发字节。原前批观测未记录 initialize，不能用旧 `CREATED` 认定握手尚未完成。

## 本机实际证据及边界

各轮独立保留，未拼接为同次整链；局部轮次使用各自的临时身份、Key 和 CA。所有模型响应均为本机合成服务；实际 app-server、原助手、严格 OpenSSL 3/TLS，付费调用为零。

| 范围 | 原始结果 | 可证明的结论 |
| --- | --- | --- |
| [Main 创建局部第 1/2 轮](../../management/testing/results/litellm-native-initialize-20261104-evidence/main-creation-round1.json) | 失败；第 2 轮补充只读元数据 | 原夹具未区分 models/responses，且错误要求失败线程已有 idle 终态凭证；失败保留 |
| [Main 创建局部第 3 轮](../../management/testing/results/litellm-native-initialize-20261104-evidence/main-creation-round3.json) | 定义范围通过 | 成功回合、原线程恢复后 422、关闭失败创建、原目录下一 Host 初始化及空凭据助手快速退出；不包含 422 后下一聊天或完整 TaskService 收口 |
| [实际双 Native 第 6 轮](../../management/testing/results/litellm-native-initialize-20261104-evidence/actual-round6-summary.json) | 整组失败，444.06 秒，9 检查点 | 双节点实际缓存预热、同 Key/thread、调额 SUCCEEDED、首节点 422；第二节点请求和额度恢复未执行 |
| [原助手执行模式对照](../../management/testing/results/litellm-native-initialize-20261104-evidence/helper-mode-round1.json) | 模式差异实际复现 | 无通道、无 Node 标志时约 3089 毫秒超时；加标志后同一助手约 479 毫秒退出 1 |
| [冷读第 1 轮](../../management/testing/results/litellm-native-initialize-20261104-evidence/cold-history-round1.json) | 前置助手探测失败，未到冷读 | 没有归为模型发现结果；原失败保留 |
| [冷读第 2/3/4 轮](../../management/testing/results/litellm-native-initialize-20261104-evidence/cold-history-round4.json) | 各自读取通过，无助手超时 | 分别覆盖元数据、末回合列表、完整历史与 Goal；不证明所有原生查询都不触发助手 |
| [修复前冷读第 5 轮](../../management/testing/results/litellm-native-initialize-20261104-evidence/cold-history-round5.json) | 读取完成，但 model/list 约 12032 毫秒、4 次助手超时 | 原生只读模型发现可实际触发该执行模式问题；不能将“读取最终返回”记为认证条件通过 |
| [修复后冷读第 6 轮](../../management/testing/results/litellm-native-initialize-20261104-evidence/cold-history-round6.json) | 读取完成，model/list 约 831 毫秒、0 次超时 | 与第 5 轮相同 runner、app-server 和助手，独立验证单一启动环境修复；未进行后续实际聊天 |

实际第 6 轮超时进程 20423 的 initialize 于约 76 毫秒成功；两次助手超时发生在约 3086/6089 毫秒、阶段 `INITIALIZED`，无随后 thread/resume/turn/start。Main 记录 `NATIVE_TURN/NATIVE_UNAVAILABLE`，启动失败检查点数组为空。因此可排除“该进程初始化握手没有完成”；本批尚未证明这两个超时是整组业务阻断的唯一原因。普通冷读与模型发现的差异已经单独验证。

修复前后冷模型发现均只有两次 `GET /v1/models`、400、无 Authorization，原 Key 均未交付，且自有进程/通道全部退出。[认证边界核对](../../management/testing/results/litellm-native-initialize-20261104-evidence/cold-model-auth-boundary-check.json)。该观测不证明历史首聊天 `POST /v1/responses` 400 的具体触发。

实际第 6 轮结束时 1834 个封存源码、565 个构建产物均未变化。自有容器/网络/卷及 app-server 均已退出；原 28 个容器、8 个运行实例的身份、镜像、状态、端口保持。[资源核对](../../management/testing/results/litellm-native-initialize-20261104-evidence/multi_native/native-round6-docker-preservation-check.json)。该轮发生在本批生产修复之前，不能代表修复后整组通过。

## 业务收口待确认

实际预算 422 后原生回合为 `failed`。局部实际 Main 读取到线程状态 `systemError`；`verifyClosedWorkbenchPosition` 要求 `idle`，未生成终态凭证。TaskService 在原连接凭证缺失时不提交 CLOSED，后续请求又要求前序 CLOSED 和终态，形成同线程继续请求的阻断。实际整组与此路径一致；尚未把现场的所有辅助宿主超时都归因于这一问题。

按用户“新发现业务逻辑错误仅停止相关部分”的要求，已暂停该收口修复并询问：是否允许仅在原连接核对同一 FAILED 末回合、且无在途活动时接纳 systemError 并记录关闭。未修改状态机、放宽取消/未知结果、伪造终态、换 Key/thread 或重发原请求。未收到确认前，不再重复必然受该边界影响的双 Native 整组。

## 工程检查与正式边界

新增观测 7 项通过；创建/恢复文件 98 项通过。冷读新增断言的首轮因沙箱本机端口限制在前置阶段失败，第二轮在原源码上按预期因 Node 标志缺失失败，原日志保留。管理端测试类型检查、定向 lint、格式检查通过；首次误用不存在的 typecheck 脚本已保留，改用既有 test:typecheck 通过。

完整 Desktop lint 通过（0 错误、564 警告），typecheck/build 通过并重建当前 Electron。完整 `npm test` 的 Vitest 为 3823 通过、2 失败、3 跳过：Git UTF-8 文件读取 5000 毫秒超时、TaskService 冷工作流取消的 cleanup 回执未在等待期内出现。两文件独立复测 31 项通过；该轮没有修改代码、等待期或测试规则，未认定唯一失败原因。被完整命令短路的发布合约 47、参考分析合约 10、验证器合约 35 项分别通过。**完整基线仍为失败，不以分轮复测追认为整次全绿。** 详见本批[机器记录](../../management/testing/results/litellm-native-initialize-20261104.json)及原始日志；上述检查不覆盖发布安全门禁。

正式验收未执行：未使用真实供应商、收费、许可或部署；共享 Redis 故障/并发、完整 EB/MF、CNY、全部入口和正式发布门禁仍开放。前批 Goal/steer、压缩、一次性 Git、终端等已通过范围保持，不重复降为待确认。managed 凭据 DELETE 白名单和企业 web_search 原确认事项仍保持各自暂停范围。

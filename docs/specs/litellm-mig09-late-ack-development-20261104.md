# MIG-09 跨 Java worker 的真实迟到成功 ACK

日期：2026-11-04。当前结论：专用夹具已交付，第二轮固定 LiteLLM、两个实际 Java 容器、PG／Redis 及管理浏览器的选定整组同次通过。覆盖真实成功响应返回后、ACK 持久化前的自然租约接管，迟到 ACK 保留及 peer 只读核对完成、旧发送线程恢复不覆盖结果、释放占用后的新调额。首轮失败保持。生产无本批改动；原生共享缓存／多实例、完整 EB/MF 和正式验收仍开放。前批[无 ACK 租约组](litellm-mig09-worker-lease-development-20261104.md)及[原生进程崩溃组](litellm-mig09-native-crash-development-20261104.md)保持各自范围，不拼为完整预算整链。

业务依据为[审查第 6.4 节](litellm-integration-business-logic-review-20261028.md#64-调额完成与缓存边界2026-11-01-已确认)：原生成功回执已确认、发送结束且当前回读匹配后完成，释放调额占用；缺 ACK 时只核对、不重发，旧核对不得覆盖后续明确调额。现有 `NativeBudgetIntentRepository.acknowledge` 按原 token／基线保存 ACK，失去旧租约后通过 `wakeLateSender` 新建 RECONCILE；本批验证既有实现，没有更改规则。

开发交付仅为测试专用 Compose、部署子夹具、受限 JDWP 驱动和实际用例。复用前批两 Java 部署及原生屏障；两 Java 的完整环境摘要、JAR、业务 PG／Redis 及严格 TLS 配置相同。调试端口只在该专用 Compose 中以随机回环端口发布原进程，peer 不发布调试端口；连接前确认本轮标签和精确容器。驱动只查询类／方法位置、设置／清除指定预算方法断点、观察暂停状态和恢复，不调用业务方法、不写变量或业务数据；退出时恢复并拆除本轮资源。普通部署及测试不加载该 Compose。

停点的必要性：生产管理传输硬超时 10 秒，生产租约 30 秒；单纯延迟 HTTP 无法覆盖真实成功响应已返回后、ACK 尚未持久化的窗口。测试先让真实原生处理器返回 200，再在 `acknowledge` 入口以 ALL 暂停旧 JVM，停止 heartbeat 并等待自然租约到期。恢复后在原发送线程进入旧 lease 检查前，仅以 EVENT_THREAD 暂停该发送线程，保持它占用单线程 dispatcher，让 peer 执行新增只读核对；其他 HTTP／DB／heartbeat 线程正常运行。生产 JAR、HTTP 超时、租约、迁移、schema、持久表和后台任务均不变；SQL 只读核对，不修改 lease_until、fence 或额度。测试新状态仅为内存断点、临时屏障和脱敏证据。

逐轮材料见[机器结果](../../management/testing/results/litellm-mig09-late-ack-20261104.json)和[证据入口](../../management/testing/results/litellm-mig09-late-ack-20261104-evidence/README.md)。每轮单 Chromium worker、零自动重试，分别保留源码、构建核对、JUnit、proof、原日志和资源记录。

| 实际轮次 | 结果及边界 |
| --- | --- |
| 第 1 轮 `a604f11e`，292.27 秒 | 整组失败。真实原生 200 后暂停、peer 自然接管、页面核对保持无 ACK／UNKNOWN；原 worker 恢复后 ACK 确实在原租约到期后落库，claim 保持。第二个停点暂停整个 JVM，之后操作完成的 API 观察在 45 秒内未返回结果，未进入旧线程恢复证明和新调额。未保存超时当刻的 operation／outbox／锁状态，不能认定唯一根因或生产缺陷 |
| 第 2 轮 `b604f22d`，285.74 秒 | 第二停点收窄为仅暂停旧发送线程，并增加失败前的只读快照。完整所选组同次通过；首轮原失败不回写为通过，未改生产 |

第二轮实际结果：

- HTTP 屏障仅持有 47 毫秒，真实处理器返回 200，成功响应完整转交后到达 Java ACK 入口，未遮断回执。首个停点为 ALL；原始 outbox 在真实租约到期后被同一 peer 接管，worker 改变，fence／attempts 从 1 到 2，eventType 仍 EXECUTE，按既有过期分支只读核对。原额度已为 30，回读 MATCHED，但 ACK 未入库时仍 UNKNOWN，新调额被占用保护拒绝，原命令重放只返回原回执。
- 实际浏览器发起 RECONCILE，操作版本 4→7、intent 版本 3→4，仍 UNKNOWN／无成功提示，不以旧 UNKNOWN 代替新观察。两个停点观察时间相差 41224 毫秒；ACK 时间为 `2026-11-03 20:29:02.855248+00`，晚于原租约截止 `20:28:50.927306+00`。原 token、发送者、senderEvent／fence、Budget ID、1mo 和 resetAt 保持。
- ACK 落库后仅旧发送线程暂停；`wakeLateSender` 新增唯一 RECONCILE 事件，由接管 peer 领取，attempts／fence 均 1，DONE。原操作到版本 10／SUCCEEDED，intent 到版本 6／ACK 存在／MATCHED，控制状态 VERIFIED；真实页面显示“额度已更新”，不再提供原结果核对按钮。没有再次发送原调额。
- 随后暂停 peer、恢复旧发送线程，另一独立主体的调额由原 worker UUID 完成并得到 ACK／MATCHED／SUCCEEDED。这证明旧 dispatcher 已退出原等待；此前原操作、intent、原 outbox 及全部旧事件逐项不变。
- 恢复 peer、暂停原进程后，同一原主体的新明确调额为 70，由 peer 完成。原命令重放仍返回原回执，原结果不变，当前指针属于新操作，原生实际额度保持 70，Budget／周期未重置。原主体两次写入分别对应明确的 30 和 70，独立证明主体一次写入 25，合计三次，无自动重发。三笔 intent 均有 ACK，Native Key／SpendLogs 和旧执行链六表均为零。

运行中的两 Java JAR 均为 `c101c277e78f2bd408ebced345fd53a518451b748bee933bd14ba00ebb4824c1`，环境摘要相同。两轮运行时核对实际 JAR、67 份前端、固定完整镜像／已安装源码／挂载夹具；原生镜像为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`，OpenSSL 3.6.2，严格 TLS。使用显式模拟企业许可，零模型及付费供应商调用，不作为正式许可或 CNY 证据。

静态检查：首次 pnpm 包装器存活但未启动 tsc、无输出，经精确 PID／命令及无子进程核对后主动终止，保留观察记录；改用项目已安装的 tsc。首次直接类型检查发现新增 socket Buffer 联合类型不匹配，修正后第二、第三次通过；定向 lint、最终格式、Python 语法、差异和文档链接检查通过。全局 diff 检查仅保留开始时旧 `goal_steer/native-round1.log` 的两处原始尾空格，不修写历史日志。仅测试和文档变化，未重跑未受影响的 Desktop 全基线及前批通过组。

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 专用真实迟到 ACK 验证入口完成，生产规则及构建未变 |
| 本机验收 | 第 2 轮所选整组同次通过；第 1 轮实际失败、类型失败及包装器取消各自保留 |
| 正式验收 | 未执行；完整 EB/MF、正式许可／CNY／部署及发布门禁未关闭 |
| 剩余阻碍 | 单 Native 下的实际 Java worker 迟到 ACK 已有本批证据；原生共享缓存／多 Native、协调 Redis 故障、完整历史／writer 和自然月仍未完成 |

凭据 managed DELETE 和企业网页搜索范围继续按前批等待确认；本批未修改受控 policy 或重建原生镜像，原初始 HTTP 400 的助手退出／超时具体触发仍缺证。

开始时 3589 份既有修改／未跟踪文件保留，仅现行范围、实施计划和测试入口三份索引预期更新；HEAD／暂存区保持。末轮 1845 份运行相关源码、565 份构建摘要不变。两轮原 28 个容器、8 个运行实例的身份、镜像、状态和端口保持，本轮两个标签均无容器、网络或卷残留。保留检查及完整材料摘要见证据入口。

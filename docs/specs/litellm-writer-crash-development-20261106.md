# LiteLLM writer 排空后崩溃核对（2026-11-06）

当前结论：第 1 轮 `49bd386b` 诊断完成，但恢复验收失败，整轮退出 1。原生 Tag 日统计增量已从 Redis 取走、数据库尚未提交时终止独占 writer 进程组；默认锁自然到期后，存活调度器执行了 3 次，旧增量在 70.061 秒观察期内仍未恢复。随后新增量可正常写入。生产修复未实施，完整统计及正式验收未闭合。

本批接续[独立进程与调度记录](litellm-writer-processes-development-20261105.md)，仅补其未覆盖的排空后崩溃窗口。前批排空前退出及确定数据库拒绝后的恢复通过保持原范围；不合并为一次故障整链通过。旧预算关闭问题已解决，不重开；Native Responses 取消预占和 managed 凭据 DELETE 的待授权状态保持。

## 开发交付

- 新增[独占运行入口](../../management/testing/results/litellm-writer-crash-20261106-evidence/runners/run-owned-writer-crash.py)、[故障探针](../../management/testing/results/litellm-writer-crash-20261106-evidence/runners/writer-crash-probe.py)及[独立复核](../../management/testing/results/litellm-writer-crash-20261106-evidence/runners/verify-crash-round.py)。只使用已安装原生队列、锁、日表写入和 APScheduler wrapper；不改生产源码、原生参考源码、数据库迁移或业务安全边界。
- 使用既有 Native 镜像 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`，三份镜像 ID 和实际容器身份均核对。两个独立 Linux 进程位于同一测试容器，父进程 PID 1；A 的 PID/PGID/SID 为 125，B 为 126，各自原生 pod ID 不同。两侧及父进程分别核对 12 份安装源码 SHA。详见[运行身份](../../management/testing/results/litellm-writer-crash-20261106-evidence/round1/owned-runtime-identities.json)。
- 独占内部网络、不发布宿主端口；临时 PostgreSQL/Redis 使用 tmpfs、随机秘密。载荷为合成日统计增量，不发送模型、HTTP 回调或付费请求，不用 SQL 插入统计或日志；表锁和只读观测均限于本轮数据库。

## 本机验收

[逐轮元数据](../../management/testing/results/litellm-writer-crash-20261106-evidence/round1/run-meta.json)记录上海时间 11 月 6 日执行，耗时 196.69 秒、退出 1；[原始结果](../../management/testing/results/litellm-writer-crash-20261106-evidence/round1/writer-crash.json)与[独立复核](../../management/testing/results/litellm-writer-crash-20261106-evidence/crash-round1-review.json)分别保留诊断完成和恢复失败，未将预期复现失败写成业务通过。

| 检查点 | 同一轮实际结果 |
| --- | --- |
| 原生缓冲 | B 经原生方法写入 1 条增量：1 次调用、10/5 token、原始金额 `.02`，日表为空；金额仅为合成载荷，不是 CNY 证据。 |
| 排空与数据库在途 | A 持原生锁，Redis 缓冲变为 0；数据库 backend 127 在真实表锁上等待，由 backend 125 阻塞。数据库 PID 与测试容器 Linux PID 属于不同命名空间。 |
| 硬退出及未提交确认 | 向本轮创建、PID/PGID/SID 核对一致的 A 进程组发送 SIGKILL，退出 -9；保持表锁时观察到原数据库 backend 消失，释放表锁后日表仍为空。 |
| 锁自然到期与另一进程 | 不删除锁、不改 TTL；原生默认 60 秒锁到期，存活 B 运行实际 APScheduler，原函数/参数/job ID、3 次重试 wrapper 和测试 4 秒间隔。自然到期后实际执行 3 次，70.061 秒时 Redis 为空、锁不存在、日表仍为空。 |
| 后续独立增量 | B 再添加 `.04` 后写入成功，日表仅 1 次调用、10/5 token、`.04`；再空 tick 无重复，原 `.02` 未混入。 |

本轮证明该窗口下原增量未由现有 Tag 路径恢复，不能据正常 tick 或锁到期认定统计完整。没有测预算计数，不能把日统计缺口写成预算计数丢失；没有证明任意时长后的所有行为。日期保留载荷的 UTC 开始日 `2026-11-05`，不是上海自然日聚合。

[测量范围说明](../../management/testing/results/litellm-writer-crash-20261106-evidence/measurement-qualification.json)单列原始检查点的命名限制：信号发送至已核对的 writer 进程组，且实际数据库 backend 已消失；未逐一采集全部 Prisma query-engine 子进程身份，不将原始 `query-engine-group` 字样当作完整进程树死亡证明。

## 问题归属及后续修复边界

固定原生 `RedisUpdateBuffer._lpop_daily_spend_transactions` 通过破坏性 LPOP 取走增量；`DBSpendUpdateWriter._drain_and_commit_daily_tag_spend_from_redis` 将事务保存在当前进程，依靠存活的异常/取消处理恢复。硬退出后这些处理无法运行；单纯等待或缩短 cron 锁 TTL 不能重建已取走的事务。源码及行号见[责任定位](../../management/testing/results/litellm-writer-crash-20261106-evidence/native-responsibility-checkpoints.json)。

按用户“新发现业务逻辑错误只暂停相关修复”的要求，本轮暂停该恢复缺口的实现，不新增 Java 统计回填、通用账本或采集链。现有来源完整性继续为未知。若要承诺此窗口不丢不重，需要先核实原生是否有可复用的持久领取、提交确认及幂等能力；若没有，再提交原生修复范围、必要状态及复杂度供确认，不能把仅重新入队作为未知提交场景的修复。

后续适用验收应区分排空前退出、排空后确定未提交、提交结果未知和已提交后确认丢失，并覆盖并发与原增量身份。当前仅第二类补出了明确失败证据，其余各批通过保持边界；未执行相关修复或正式部署切换。

## 保全与正式验收

原有 28 个容器、其中 8 个运行，身份、镜像、状态和端口保持；专属容器、网络、卷及临时秘密清空，见[保全记录](../../management/testing/results/litellm-writer-crash-20261106-evidence/round1/preservation.json)。原暂存区、源码、历史失败及测试资源按本批 29095 个常规文件的基线核对；没有 Git 暂存、提交、重置或清理。

本批仅独立 Python 诊断及文档，检查 AST、执行快照/源码、文档链接和差异，不重复未受影响的 Desktop、Java 或前端基线。最终范围见[交付记录](../../management/testing/results/litellm-writer-crash-20261106-evidence/final-acceptance.json)。

正式验收未执行，零模型/付费调用。完整 proxy 启动、不同容器/主机、未知提交、Redis 数据丢失及完整故障矩阵未验；完整人员/历史来源、上海日界、CNY、旧 Key/UNKNOWN/CSV 排空、正式许可/拓扑及发布门禁继续开放。正式 host/入口清单及负责人仍待补；不因本机停止容器或缺表认定存量排空。

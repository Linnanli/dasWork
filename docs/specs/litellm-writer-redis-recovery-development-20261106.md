# LiteLLM writer Redis 故障与恢复核对（2026-11-06）

当前结论：已有连接的超时分支在第 2 轮独立通过；新 writer 的发送前名称解析失败在第 3 轮复现原 Tag 增量未恢复，恢复验收失败。两轮不能合并成 Redis 故障整组通过。仅交付诊断及文档，生产修复未实施，完整统计和正式验收未闭合。

本批接续[独立 writer 进程记录](litellm-writer-processes-development-20261105.md)，不重复其通过项。[排空后进程崩溃缺口](litellm-writer-crash-development-20261106.md)是另一窗口，仍待授权修复。用户已解决的预算关闭问题不重开；Native Responses 取消预占和 managed 凭据 DELETE 的待授权状态保持。

## 开发交付及执行边界

- 新增[独占驱动](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/runners/run-owned-writer-redis.py)、[已有连接探针](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/runners/writer-redis-probe.py)、[新连接探针](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/runners/writer-redis-fresh-probe.py)和[同轮只读复核器](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/runners/verify-redis-round.py)。复用镜像内原生队列、RedisCache、Tag writer、锁和 Prisma；进程控制仅为测试，不新增产品接口、表、后台任务或采集链。
- Native 固定缓存镜像 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`，没有重建。14 份已安装源码 SHA 与执行快照、只读参考源码相符；包括本次直接相关的 Redis cache 和连接实现。各轮实际 PG、Redis、Native image ID、容器 ID、PID 及网络另存原始证据。
- 独占内部网络、不发布宿主端口；PG/Redis 使用 tmpfs。仅核对归属后对本轮 Redis 执行 network disconnect/connect，不重启 Redis、不清数据、不修改锁 TTL、熔断参数或 TLS。第 2/3 轮恢复前后 Redis `run_id`、进程 PID、容器 ID、image ID 保持。
- 载荷为合成 Tag 日增量，日期明确为 `2026-11-05` UTC；没有模型请求、Desktop/app-server 执行、HTTP 回调或 SQL 日表/日志插入。各 worker 是同一测试容器内的独立 OS 进程，不是生产多节点或不同主机。
- 调用原生 Tag commit 方法，数据库重试参数为 `n_retry_times=0`；未运行完整 proxy 启动、真实生产调度频率或默认数据库重试矩阵。恢复观察超过原生默认 60 秒 Redis 熔断时间，没有重置缓存/熔断器或替换故障 worker 来绕过恢复。

## 本机验收

| 独立轮次 | 实际结果与范围 |
| --- | --- |
| 第 1 轮 `a74ae5a6` | 驱动/进程退出 0，211.55 秒，但复制的旧探针在导入时运行自身入口，Redis 控制步骤为 0。原旧 writer 测试结果不接受为本批 Redis 验收；原输入、日志和结果保留。[范围复核](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/round1-scope-review.json)记录该夹具错误及停止请求，不将停止信号追认为完成原因。 |
| 第 2 轮 `344fb6bc` | 修正测试入口后，独立完整退出 0，157.05 秒，4 个实际断连/恢复步骤。[同轮复核](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/redis-round2-review.json)通过。故障前 Redis 中原增量保留，恢复后由 B 写入一次；本地新增量 RPUSH 读取超时、队列 1→0，恢复后首读仍无该增量，约 5.041 秒后计入。17 个双进程检查样本覆盖 80.4204 秒；随后新增量及空排空核对，最终 3 笔、30/15 token、合成金额 `0.07`。 |
| 第 3 轮 `d4dcf12c` | 只补新连接分支，不重复第二轮阶段。诊断完整完成，214.83 秒；原生进程退出 2、驱动退出 1，恢复验收失败。[同轮只读复核](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/redis-round3-review.json)接受失败证据，未将业务结果改为通过。 |

第二轮 PID 为 A=125、B=126；第三轮为 B=126、C=160，均为各自轮次的 Linux PID，跨轮同数字不表示同进程。各自原生 pod ID 不同，连接独立；worker 均正常退出 0。首轮入口已补导入保护、移除无关旧场景，并增加导入检查和驱动的预期控制步骤核对。每轮启动前固定执行输入，活动期间没有改写输入；后续变体不回写前轮快照。

第三轮实际链路见[原始观察](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/round3/writer-redis.json)和[C 的原始错误](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/round3/worker-C-stderr.log)：

1. 原 Redis/日表为空；断开其专属端点后才启动 C，C 此前未建立该 Redis 连接。
2. C 的原生队列收到 1 笔合成增量（10/5 token、金额 `0.02`）；实际 RPUSH 返回 `Temporary failure in name resolution`，方法返回后队列变为 0，日表仍空。
3. 恢复同一 Redis，原 `run_id`/PID 保持；两进程执行 17 个检查样本，共观察 80.391 秒，原日表、Redis 缓冲、两进程队列持续为空，未出现原增量。
4. B 随后新增金额 `0.04` 的一笔可写入，最终只有 1 笔、10/5 token、金额 `0.04`；再次空排空不重复。此正向控制说明恢复后可写，不能冒充原 `0.02` 已恢复。

第二轮未观察到本地重新入队；超时后的最终恢复不能证明该补偿机制存在，也未采集足以解释底层请求迟到机制的网络报文/Redis 命令流水。原探针 `unknownRedisWriteCommitTested=false` 仅表示没有专门构造完整提交未知矩阵；不表示读取超时足以判定未发送。不能把超时统一视为未提交后直接重入队。

## 责任定位、候选修复及待授权边界

[固定源码责任位置](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/native-responsibility-checkpoints.json)明确由原生 writer/cache/queue 负责。`store_in_memory_daily_tag_spend_updates_in_redis` 先排空队列，再调用 `_store_transactions_in_redis`；后者记录 RPUSH 异常后返回，没有将该 Tag 聚合退回原队列。与六类日表的 pipeline 异常恢复分支不同，本分支没有同等恢复路径。实际第三轮队列和日表观察与该责任位置一致。

按“新发现业务逻辑错误只暂停相关修复”的授权边界，本批只留证和整理方案，不修改原生或 Java 业务代码，不另建统计回填/账本。最小候选范围是保留原 Tag 聚合及身份，在原生负责层处理可证明发送前失败的恢复，复用已有队列；当前 helper 吞掉异常且不提供可信失败阶段，需先确认能否复用 Redis 客户端的发送/重试事实。不得依赖错误文案猜测阶段，也不能增加 PING 检查后宣称消除了提交竞态。

候选验收至少分开覆盖：新连接发送前拒绝、已有连接读取超时但最终到达、已接受后回执丢失、明确未提交、取消/进程退出、并发新增量及双方排空。原增量须最终恰好一次；若可靠区分或幂等需要跨层接口、持久状态或原生协议变更，先说明必要性及现有机制不足，再请求对应修复授权。不能把本轮最小窗口修补外推为排空后崩溃或全部未知提交已解决。

## 保全及正式验收

三轮各自原有 28 个容器（8 个运行）的身份、镜像、状态、PID、端口及 48 个卷均保持；所有专属容器、网络、卷和临时秘密目录已清理。详见各轮 `preservation.json`。没有全局 Docker 清理、Git 暂存/提交/重置、发布或共享部署切换。

仅诊断与文档增量，检查 Python AST、无副作用导入、执行快照/原生源码、同轮原始结果、文档链接及差异；不重复未受影响的 Desktop、Java 或管理端基线。源码与既有资源保全见[工作区核对](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/workspace-preservation.json)。[最终记录](../../management/testing/results/litellm-writer-redis-recovery-20261106-evidence/final-acceptance.json)在收口时最后生成，按每轮真实结果记录，不接受“Redis 故障整组通过”。

正式验收未执行，模型/付费调用为零。完整人员聚合、可信历史来源、组织上海自然日、全部 writer/未知提交/数据丢失矩阵、真实许可/CNY、正式多节点、存量排空及发布门禁仍开放；来源完整性保持未知。

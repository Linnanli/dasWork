# LiteLLM 独立 writer 进程与调度接续（2026-11-05）

当前结论：第 1 轮标签 `6edf06bc` 同次退出 0，两个独立 OS 进程的原生 Tag writer 互斥、并发排空、数据库表锁失败后的原增量恢复、实际 APScheduler 调用，以及排空前进程退出后的自然锁到期接续均通过。仅增加独立诊断和文档，生产业务代码未改；不代表完整 writer、多节点部署或 LiteLLM 全包完成。

本批接续[前批写入入口及同进程协调](litellm-writer-pipeline-development-20261105.md)，不重复其已通过场景，不合并前批轮次。旧预算关闭问题不重开；Native Responses 取消预占和 managed 凭据 DELETE 未获得新增修复授权，相关实现继续暂停。

## 开发交付

- 新增[进程探针](../../management/testing/results/litellm-writer-processes-20261105-evidence/runners/writer-processes-probe.py)、[独占运行脚本](../../management/testing/results/litellm-writer-processes-20261105-evidence/runners/run-owned-writer-processes.py)及[原始结果复核](../../management/testing/results/litellm-writer-processes-20261105-evidence/runners/verify-process-round.py)。进程之间的标准输入输出命令只控制测试步骤，不进入产品；队列、Redis 缓冲、锁和日表写入均调用已安装的原生实现，不新增产品接口、表、后台任务或采集链。
- 使用既有 Native 缓存镜像 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`，连同 PostgreSQL、Redis 的实际容器 image ID、端口和网络身份已核对，见[运行身份](../../management/testing/results/litellm-writer-processes-20261105-evidence/round1/owned-runtime-identities.json)。三个进程分别核对 12 份已安装源码 SHA，与执行时快照及当前只读参考源码一致。
- 独占内部网络、不发布宿主端口；临时 PostgreSQL/Redis 使用 tmpfs 和随机秘密。载荷为合成 Tag 统计增量，不发送 HTTP 回调或模型请求，不通过 SQL 插入日志/日表；SQL 只读取结果并在该独占数据库注入表锁。
- A/B/A2 是同一容器内的不同 Linux OS 进程，各持有独立 Prisma/Redis 连接和原生 pod ID。A2 替代已退出的 A；不是三个长期并行节点，也不作为不同主机、网络分区或正式拓扑验收。

## 本机验收

[逐轮元数据](../../management/testing/results/litellm-writer-processes-20261105-evidence/round1/run-meta.json)记录第 1 轮耗时 174.14 秒、退出 0；[独立复核](../../management/testing/results/litellm-writer-processes-20261105-evidence/process-round1-acceptance.json)对照原始 worker 输出、实际数据库结果、源码快照和资源保全再次核对通过。

| 同次阶段 | 实际结果 |
| --- | --- |
| 独立进程互斥及并发 | A/B 的 PID 为 126/127，原生 pod ID 不同。A 持有原生 cron 锁时 B 不排空共享缓冲，非持有者不能释放该锁；解锁后两个真实进程并发调用，2 笔增量只累计一次，20/10 token、合成金额 `0.03`。 |
| 在途数据库失败及另一进程接续 | 真实 ACCESS EXCLUSIVE 表锁使 A 的原生写入得到 `RawQueryError / lock timeout`。写入仍在途时 B 不重复排空或释放 A 的锁；失败后 1 笔原增量恢复到 Redis、旧日表不变。A 正常退出 0 后，B 从原缓冲接续为 3 笔、30/15 token、合成金额 `0.07`，再次排空无重复。 |
| 两个实际调度器 | A2/B 各用镜像内 APScheduler `3.11.2` 注册并实际执行原生 `litellm.proxy.utils.update_daily_tag_spend`，各完成至少两次任务，无调度错误。从各自内存队列写入后合计 5 笔、50/25 token、合成金额 `0.31`，后续空周期无重复。 |
| 排空前退出及自然锁到期 | A2（PID 195）持有原生默认 60 秒锁、共享缓冲仍有 1 笔时，只终止该测试进程，实际退出 `-9`。B 在旧锁仍有效时保留缓冲；不删除锁、不缩短 TTL，存活调度器约 64 秒后自动接续。最终 6 笔、60/30 token、合成金额 `0.63`，缓冲/锁为空，再次排空无重复。 |

表锁阶段直接调用原生 writer，并显式使用 `n_retry_times=0`，以隔离单次确定未提交的拒绝及恢复；不代表生产默认重试矩阵通过。自动调度阶段保留原生 wrapper 的 3 次重试参数、原函数/参数/job ID 和 2.3 倍间隔计算，测试基础间隔为 2 秒、Tag 为 4 秒。它验证真实定时调用，不代表完整 proxy 启动注册或生产运行频率已验收。

原生日表仍按合成载荷的 UTC 开始日期写入 `2026-11-05`，不是上海自然日。本轮没有日志插入、HTTP 回调分发或管理端人员/历史授权验收；不能用此补齐发生时归属或将完整性改为已确认。

## 保全与剩余边界

原有 28 个容器、其中 8 个运行，身份、镜像、状态和端口保持；本轮专属容器、网络、卷与临时秘密均已清理，见[保全记录](../../management/testing/results/litellm-writer-processes-20261105-evidence/round1/preservation.json)。全部已有 Git 修改、前批失败和测试资源按本批基线核对；没有暂存、提交、Git 清理、重置、发布或共享切换。

本批只新增 Python 诊断和文档，运行 AST、执行快照/源码核对、文档链接和差异检查，不重复未受影响的 Desktop、Java 或管理前端完整基线。汇总结论见[最终记录](../../management/testing/results/litellm-writer-processes-20261105-evidence/final-acceptance.json)。

正式验收未执行，模型/付费调用为零。仍未覆盖排空后进程崩溃、未知提交、Redis 数据丢失、完整 proxy 启动、不同主机或完整故障矩阵；不得据此承诺所有故障下不丢不重。完整人员聚合、历史受权来源、上海日界、CNY、存量 Key/UNKNOWN/CSV 排空、正式许可/拓扑和发布门禁继续开放。

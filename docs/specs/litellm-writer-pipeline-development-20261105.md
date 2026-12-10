# LiteLLM 日志写入与 Tag writer 协调接续（2026-11-05）

当前结论：原生写入入口的选定回调分支、真实日志插入失败恢复，以及两个 writer 对象的共享 Redis 调度方法已分轮通过。只增加独立诊断和文档，生产业务代码未改。输入均为合成回调，没有模型请求、真实 HTTP 回调分发、管理页面或完整调度拓扑验收；不能合并成一次整链通过，也不代表完整 writer 或 LiteLLM 全包完成。

本批接续[前批 writer 分支](litellm-writer-branches-development-20261105.md)和[人员来源核对](litellm-person-source-and-build-development-20261105.md)，保留其原失败、日期及范围。旧预算关闭问题不重开；Native Responses 取消预占和 managed 凭据 DELETE 没有新增修复授权，均未实施。

## 开发交付

- 新增[原生写入入口探针](../../management/testing/results/litellm-writer-pipeline-20261105-evidence/runners/writer-pipeline-probe.py)、[Tag 协调探针](../../management/testing/results/litellm-writer-pipeline-20261105-evidence/runners/writer-coordination-probe.py)及[独占运行脚本](../../management/testing/results/litellm-writer-pipeline-20261105-evidence/runners/run-owned-writer-pipeline.py)。复用镜像内 `DBSpendUpdateWriter`、Prisma、Redis buffer 和原生锁，不新增接口、表、后台任务、计价逻辑或采集链。
- 使用既有缓存镜像，Native 固定为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。第二轮核对 10 份安装源码，第三轮另核对 PodLockManager，共 11 份；每轮原始 pin、执行脚本及镜像身份独立保存。PostgreSQL、Redis 的实际镜像及架构见各轮 `images.json`。
- 数据库和 Redis 使用独占内部网络、临时秘密与 tmpfs，不发布宿主端口。探针不通过 SQL 插入 SpendLogs 或日表，只读取原生 writer 的实际结果。数据库锁和该临时数据库的 1500ms 默认锁等待配置仅用于故障注入，原生日表提交自身的锁超时机制保持。
- 没有启动 app-server/Electron、调用模型或付费上游，没有重跑已通过的 Desktop/管理端完整基线。Python AST、证据快照、文档链接与差异检查见[最终记录](../../management/testing/results/litellm-writer-pipeline-20261105-evidence/final-acceptance.json)。

## 本机验收

| 轮次 | 实际结果与范围 |
| --- | --- |
| 第 1 轮，`dc147e68` | 70.56 秒，退出 1。合成 `standard_logging_object` 漏传原生必读的 `model_map_information`，六次入口调用均在载荷生成处失败，日志和日表为空。原生入口返回 true 不证明已写入，探针最终按真实数据库结果失败；原脚本、日志与报告保留。 |
| 第 2 轮，`7af91d32` | 45.64 秒，退出 0。只修正探针字段，并增加后台任务和实际五笔日志检查；选定日志入口、六类日表及插入失败恢复在同次运行通过，见[独立核对](../../management/testing/results/litellm-writer-pipeline-20261105-evidence/pipeline-round2-acceptance.json)。 |
| 第 3 轮，`33190ba4` | 59.79 秒，退出 0。独立新环境，只验证两个 writer 对象的原生 Tag 调度方法、共享 Redis 互斥、在途数据库失败及另一 writer 恢复，见[独立核对](../../management/testing/results/litellm-writer-pipeline-20261105-evidence/coordination-round3-acceptance.json)。两个对象位于同一 Python 进程，不能计为独立进程或正式多节点通过。 |

第二轮从已安装原生 `update_database` 入口生成载荷、排入原生后台队列，再调用原生日志 flush、六类日表 flush 和 Redis Tag drain，实际覆盖：

1. 正常成功、零 usage 失败、带 `combined_usage_object` 的部分流失败、缓存命中、另一组织载荷和旧载荷迟到。日志 status 与 metadata 状态、token、合成金额、模型部署/模型组及载荷给出的 Organization/Team/Tags 一致。这里是合成身份载荷，不是实际 Java 调岗或历史授权验收；零 token/金额也不证明供应商已报告零。
2. 第一自然 UTC 日期实际累计 5 笔、3 成功/2 失败、26/13 token、缓存读写 15/2、原始金额 `0.032`；下一 UTC 日期为 1 笔、3/1 token、原始金额 `0.01`。User、Team、Organization、EndUser、Agent、Tag 六类日表及祖先 Tag 核对一致。跨上海午夜和迟到回调仍保留 UTC 开始日期，不冒充上海自然日统计。
3. 原生缓存命中分支生成独立日志 ID，保留 usage、零合成费用；只证明回调处理，不证明实际缓存查找或供应商缓存命中。空队列再次 flush 不重复日志或日表。
4. 另一真实 Prisma 连接锁住 SpendLogs 后，第七笔插入得到原生 `DataError`，原请求 ID 仍在日志队列，数据库仍只有六笔；日表可独立写入第七笔。解锁后按原队列 flush 恢复第七笔，零回调重放，再 flush 无重复。

日志与日统计不是原子提交。这是完整性边界，继续保留 `UNCONFIRMED`，不能根据一侧已有记录推断另一侧已齐全。上述失败恢复只覆盖实际表锁拒绝，不代表断网、未知提交、队列容量、poison row 或进程退出等全部分支通过。

第三轮使用两个原生 writer 对象、不同原生 pod ID 和各自 Redis/Prisma 连接，实际覆盖：

1. 一个 writer 持有原生 cron 锁时，另一 writer 的真实调度方法不排空共享缓冲；非持有者调用原生释放方法也不能删除该锁。
2. 释放后并发调用两个调度方法，两个原始增量只累计一次，数据库为 2 笔、20/10 token、原始金额 `0.03`，缓冲和锁为空。
3. 新增量已排空、数据库写入仍被真实表锁阻塞时，第二 writer 不重复提交或释放第一方锁。原生写失败后增量恢复到 Redis，第一方锁释放，旧数据库值不变。
4. 解锁后第二 writer 接续恢复，数据库为 3 笔、30/15 token、原始金额 `0.07`；再次并发空 drain 无重复。没有修改锁语义或延长测试期限。

## 保全、正式验收与剩余工作

三轮各自核对原有 28 个容器，其中 8 个运行，身份、镜像、状态和端口保持；各轮专属容器、网络、卷及临时秘密均已清理。已有暂存、未暂存、未跟踪文件和前批证据的最终保全结果由本批 `workspace-final-audit.json` 记录，没有重置、清理 Git、暂存、提交、发布或共享切换。

正式验收未执行，零付费调用。仍需真实 HTTP 回调分发、实际缓存路径、独立 writer 进程/自动调度、多节点故障及适用未知提交验证。完整人员统计和全部受权历史仍缺可信发生时归属，不能用当前成员关系或日志子集补成完整统计；上海自然日、CNY 和完整性来源仍保持未知或未接入。存量旧 Key、UNKNOWN、CSV 排空、正式拓扑、许可和发布门禁继续开放。

原始报告、失败及逐轮执行快照均在[本批证据目录](../../management/testing/results/litellm-writer-pipeline-20261105-evidence/)，第二、三轮不与前批或彼此拼成一次完整整链。

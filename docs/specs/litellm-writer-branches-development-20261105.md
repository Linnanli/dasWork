# LiteLLM 原生 writer 分支验证（2026-11-05）

当前结论：新增独立 writer 诊断，第二轮选定分支同次通过；生产业务代码未改。真实 PostgreSQL/Redis 已验证六类日表的回调载荷聚合、迟到及一次数据库锁失败后的 Tag 缓冲恢复。输入为合成回调载荷，没有模型请求，不是 Desktop、原生 HTTP、Java 或页面整链。完整人员聚合、历史受权来源、上海自然日聚合、完整 writer 和正式验收继续开放。

本批接续[上一批预算/构建记录](litellm-continuation-development-20261105.md)。预算失败关闭的最小修复仍待已发出的用户授权，凭据 DELETE 未获新增授权；两项均未实施。不重复原生执行 12 组或开关完整基线。

## 开发交付

- 新增[独占运行脚本](../../management/testing/results/litellm-writer-branches-20261105-evidence/runners/run-owned-writer.py)和[原生 writer 探针](../../management/testing/results/litellm-writer-branches-20261105-evidence/runners/writer-probe.py)。只调用镜像内原生 queue、bulk upsert 和 Redis buffer，查询其实际日表；探针不通过 SQL 插入日记录或 SpendLogs。
- 使用已有缓存镜像，不下载；独占 `--internal` 网络、无宿主端口，临时 PostgreSQL 与密码认证 Redis。未新增生产接口、表、任务、采集链或计价逻辑。
- LiteLLM 镜像固定为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。镜像内 writer、bulk upsert、queue、Redis buffer、锁超时、Prisma 包装及常量七份源码摘要与[本批固定输入](../../management/testing/results/litellm-writer-branches-20261105-evidence/native-source-pins.json)一致。
- PostgreSQL/Redis 实际镜像及架构、schema 摘要、每轮脚本与输入摘要均单独记录。两轮不拼接成一次整链通过。

## 本机验收

| 轮次 | 结果与范围 |
| --- | --- |
| 第 1 轮 | 62.48 秒，退出 1。五类日表已有预期记录，组织日表为空导致断言失败。探针漏传原生组织方法单独要求的 `org_id` 参数；不是业务修复。保留原脚本、失败报告及日志，见[首轮报告](../../management/testing/results/litellm-writer-branches-20261105-evidence/round1/writer-round1.json)。 |
| 第 2 轮 | 修正探针参数后使用新独占资源，44.96 秒，退出 0；下列选定分支同次通过，见[次轮报告](../../management/testing/results/litellm-writer-branches-20261105-evidence/round2/writer-round2.json)。没有放宽断言或更改原生 writer。 |

第 2 轮实际覆盖：

1. 用户、Team、Organization、EndUser、Agent、Tag 六类日表及第二个 Tag：成功/失败计数、输入/输出 token、缓存读取/写入 token、非模型工具字段和合成金额符合原生预期。这里的缓存输入只验证 token 提取与聚合，不证明真实缓存命中链路。
2. UTC `2026-11-05 15:59:59` 与 `16:00:01` 的两个开始时刻，在上海分别属于 11 月 5 日和 11 月 6 日，原生日表均写入 `2026-11-05`；到 UTC 次日才生成 `2026-11-06`。完成时间跨上海午夜不改变开始日期归属。
3. UTC 次日已写入后，迟到回调仍累计到原开始日期；重复空队列 flush 不重复累计。没有将本批合成金额解释为真实供应商费用。
4. 原生 Tag 增量先进入真实 Redis。另一 Prisma 连接持有 PostgreSQL 表锁，原生 5000ms 锁超时产生 `RawQueryError`，数据库没有该 Tag 日记录；排出的增量恢复到 Redis，缓冲长度仍为 1。
5. 解锁后，新建的原生 writer 实例排空同一 Redis 缓冲，数据库只有 1 次请求、10/5 token、合成金额 `0.02`；缓冲为 0，再排空不重复。不是多节点调度锁或网络分区验收。
6. `LiteLLM_SpendLogs` 始终为 0，确认本批未验证日志插入或端到端费用记录。零付费调用。

本批只增加诊断与文档。脚本语法、证据内部一致性、文档链接及差异检查另见[最终记录](../../management/testing/results/litellm-writer-branches-20261105-evidence/final-acceptance.json)；无需重跑未受影响的 Desktop/Java/前端完整基线。

## 隔离与资源保留

两轮分别核对原有 28 个容器的身份、镜像、状态及端口不变；本轮带标签容器、网络及临时秘密文件已清理。

原轮次 preservation 的卷查询仅覆盖带标签资源，遗漏了 Redis 镜像自动创建的匿名 `/data` 卷；不将该查询为空冒充完整清理。后续[匿名卷核对与清理](../../management/testing/results/litellm-writer-branches-20261105-evidence/owned-anonymous-volume-cleanup.json)单独记录两个新卷：第二轮有卷挂载及带标签容器事件；第一轮挂载事件已超出 Docker 保留范围，以独占运行期间唯一新增卷的精确时间及 Redis 启动日志归属，不能称为保留了挂载事件。删除前检查精确名称、时间、匿名标签及所有容器均无引用；其余观测到的 48 个卷保持。没有执行全局清理。

两轮已执行脚本快照不变。随后仅在当前运行脚本补 Redis `/data` tmpfs 及核对归属后的 `rm -fv`，以免后续运行遗留匿名卷；[定向清理验证](../../management/testing/results/litellm-writer-branches-20261105-evidence/harness-cleanup-targeted-validation.json)使用无网络、无端口的独占 Redis 镜像 shell 通过。该验证不重跑或扩大第二轮 writer 范围。

## 正式验收及剩余工作

正式验收未执行；本批没有运行 app-server/Electron、管理 API/页面、真实供应商或共享部署。

- 原生日标签不能转换为上海自然日聚合；现有展示继续保留原生日期参考及来源限制，不修改统计口径。
- 六类原生实体能写入日表，不证明管理端已具备完整人员聚合、发生时组织归属或历史管理授权。缺少可信来源的指标保持未知/未接入。
- 完整回调/日志插入、请求状态提取、真实缓存命中、取消及未知提交、多实例调度锁和 Redis 故障/并发等范围未由本批覆盖。
- 预算第二节点拒绝和双方恢复仍被已复现的关闭缺口阻断，相关最小修复待用户答复；生产构建仍需有效外部下载条件。真实企业许可、CNY 适用费项、正式拓扑和发布门禁保持开放。

本批原始证据目录：[litellm-writer-branches-20261105-evidence](../../management/testing/results/litellm-writer-branches-20261105-evidence/)。原失败、日期、其他测试资源与 Git 暂存状态保留，整体 Goal 未完成。

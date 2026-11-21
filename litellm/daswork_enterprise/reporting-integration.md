# 报表接线与验证

候选在 LiteLLM Proxy 的路由组装阶段调用一次
`build_reporting_router(require_master_key=..., get_reader=...)`。三个报表 GET
都使用候选的 Master Key 依赖。缺少凭据时返回 401，普通会话 Key 返回 403。组织聚合和 Tag 日报的无凭据响应复用原生错误正文。
`get_reader` 从请求状态借用 Proxy 已连接的 `writer_db`，复用 `Database.rows` 执行主查询，
使结算后的读回能立即看到已提交的行。候选只注册下面
三个 URL 各一次，排除原生同名日表路由。

| 路由 | 读取 |
| --- | --- |
| `/organization/daily/activity/aggregated` | 精确企业、可选诊断排除、UTC 日期范围 |
| `/tag/daily/activity` | 可选的逗号分隔 Tag、部署模型和 Key 桶筛选，按 UTC 日记录分页并汇总当页日期 |
| `/organization/daily/activity/export` | 精确企业、UTC 日期范围、`daily` 或 `daily_with_models` CSV |

候选费用日志保留原生 `/spend/logs/v2`，以候选 Master Key 鉴权保护。列表和执行回读都
携带原生 UTC 起止参数。执行回读可按已哈希的 `api_key`、`model_id`、`model_group`
和 `request_id` 筛选。原生 `request_id` 筛选同时匹配主键和 `litellm_call_id`。

结算写入原生 `LiteLLM_SpendLogs`。`request_id` 是费用日志主键，`litellm_call_id`
是执行回读关联号。组织、Team、用户、Key 哈希及部门 Tags 取自请求时的可信归属。模型、模型组
和供应商采用实际部署。成功的 Responses 费用行在 `request_tags` 的部门 Tags 后附加原生请求头
诊断 Tags。成功费用按服务端部门 Tags 归集预算和部门日报。保留 UTC 开始和结束时间、非负整数时长、原生状态、
三项 token 数、实际费用和失败的 `metadata.error_information.error_code`。
`metadata.usage_object` 保留原生缓存 token 字段，`metadata.status` 与顶层状态一致。
模型列记录路由部署配置中的模型名，模型组记录公开别名。例如部署 `openai/gpt-4o-mini`
可以通过另一个别名调用，CSV 和模型分组使用部署名，模型组和执行回读按公开别名查询。

三个报表读取已提交的原生 `LiteLLM_DailyOrganizationSpend` 和
`LiteLLM_DailyTagSpend`。组织聚合复用原生日报的分组 SQL 和结果折叠。组织聚合与 CSV 的别名读自原生组织表，聚合结果只查询实际显示的 Key 元数据。主查询使用参数化 SQL，
按 UTC 开始日及原始结算归属读取，团队调整、Key 撤销和原始日志到期后仍有报表数据。
Tag 日记录由 UTC 日期、Tag、API Key、实际模型、供应商、工具和规范端点确定。
工具和端点为空时仍参与分页。同一原生日记录碰到多个模型组时，保留首次存入的模型组，
并累计全部贡献的金额和用量。两个 Responses 入口的账本调用类型均为 `aresponses`，
汇总端点采用原生映射 `/responses`。总页数和当页数据共享同一语句快照，
跨请求翻页会读取各自的已提交数据。Tag 日报再通过原生日报存储库批量补齐当页 Key 元数据，
现存 Key 优先采用当前元数据，已删除 Key 使用最近归档。

候选应保持原生 CSV 头、UTF-8、CRLF 和公式保护。Java 在下载前使用实际行数和字节数判断
10,000 行与 4 MiB 上限，并再次检查授权及企业。接线验收需实际触发 Java 下载，验证
10,000 行可下载、10,001 行和超过 4 MiB 返回 413 且无附件，以及查询期间撤权或范围变化时
没有附件。报告模块的测试覆盖网关提交给 Java 的原始内容。

在已构建 Rust 扩展并安装 OSS Proxy 测试依赖的环境运行以下检查。
`DASWORK_REPORTING_TEST_DSN` 和 `DASWORK_TEST_DATABASE_URL` 指向可创建测试表的
PostgreSQL，`DASWORK_TEST_REDIS_URL` 指向结算重放测试使用的 Redis。

```sh
make check-daswork
python -m pytest --import-mode=importlib -q daswork_enterprise/tests
```

报表测试将用量写入真实 PostgreSQL 的临时日表，覆盖已有日表可读、分页和 CSV 边界。
结算回归通过真实 SQL 写入日报，验证原始日志删除和费用重放前后的报表内容一致，并注入
预算或 Tag 日表写入失败，检查整笔结算回滚。发布验证还需在构建后的 Proxy 上通过
Prisma、Master Key、费用日志和 Java 端到端验证接线。

## 结算凭据与日志保留

一次 SQL 写入同时提交 `Daswork_SettlementReceipt` 中的调用 ID、费用日志、预算变化和组织与
Tag 日报。日报输入来自本次成功插入的费用日志行。每条输入为原始组织和各个唯一 Tag
贡献一次。写入先按原生冲突键合并同批增量，SQL 依次处理结算凭据、费用日志、预算窗口、组织
日报及 Tag 日报，每类按自身冲突键排序。预算月份按原有结束时间规则计算，日报使用开始时间
的 UTC 日期。预算和两张日表均使用原生唯一键。现有后台结算配置维持关闭。

重放时，已有凭据的调用可以清理 Redis 待结算项，即使原始费用日志已被保留策略删除。
旧版留下的原始费用日志也能证明已结算。重放时如果仍能读取该日志，网关补记凭据并沿用原有费用。
准入查询通过同一 SQL 快照读取预算和这两种结算证据。旧版 Redis 待结算项缺少部署模型名时仍
可解码，首次结算时以原有公开别名填入模型列及模型组。

该表由网关的 `Ledger.commit` 写入。每个已结算调用占一行和一个主键索引项，表中只保存调用 ID。
日志保留独立运行。待结算项可能从 Redis 持久化文件或备份恢复，目前没有可证明的最晚重放点，
因此凭据长期保留。当前发布支持在隔离环境初始化空数据库，以及读取已有的原生日表。
启动检查要求日表列、计数类型和唯一键，以及凭据表及其主键。

### 旧库切换条件

切换旧库前，先停止旧写入器和原始日志清理，固定 PostgreSQL 与 Redis 的核对范围。旧候选
仅有原始日志的历史区间需要离线补齐日表。可增量补齐的范围必须有证据证明这些调用此前从未
计入原生日表。已经混用原生及候选记录的范围，只能从能够证明完整且互斥的来源重建并替换
受影响的日桶。Tag 日表的 `request_id` 仅代表一个贡献调用，无法证明桶内全部调用的身份。
如果无法证明归属，或完整的历史事件已经被清理，旧区间的回填与原地切换仍待核对并验证。
离线回填只写日报，保留既有预算和结算凭据。旧库中只靠原始日志证明已经结算的待重放费用，
在恢复写入及清理之前，必须先按可信的调用身份保全对应凭据。缺少原始日志和凭据的待结算项
需要先通过备份或外部账本确认其结算状态。上线时核对金额、用量和请求数，并在全部新写入
由新结算路径接管后恢复清理。

回滚时若旧写入器恢复接单，再次切换前需重新停写并对账，覆盖旧写入器重新开放到最后一次
写入的完整区间。隔离回放确认该区间新增费用已经进入原始日志和预算，组织日报、Tag 日报
及 CSV 仍缺少对应记录。完成历史区间与回滚区间的核对并保存恢复证据，才能恢复新写入和日志清理。

## 旧版原始日志查询计划（2026-11-14 归档）

在本机 PostgreSQL 17 的临时表中复现原生 Prisma 的报表列、主键和六个账本索引。生成
720,000 条合成记录，分布在 120 个组织、950 个部门和 180 个 UTC 日期。组织和部门均查询
31 日，取第一个 Tag 页。以下为同一数据库上的单次 `EXPLAIN (ANALYZE, BUFFERS)` 对照，
用时不含 Prisma 和 HTTP。

| 查询 | 原生索引和读取行数 | 临时索引和读取行数 | 耗时对照 |
| --- | --- | --- | --- |
| 组织日用量 | `startTime` B-tree，124,000 行，组织过滤后 1,034 行 | `(organization_id, "startTime")` B-tree，1,034 行 | 119.2 到 14.6 ms |
| 部门 Tag | `startTime` B-tree，124,000 行，Tag 过滤后 156 行 | `GIN (request_tags jsonb_path_ops)`，905 行，日期过滤后 156 行 | 193.4 到 3.9 ms |
| 组织 CSV | `startTime` B-tree，124,000 行，组织过滤后 1,034 行 | `(organization_id, "startTime")` B-tree，1,034 行 | 80.8 到 7.9 ms |

上述索引只在旧版查询的临时表对照组创建。当前报表依赖原生日表的组织或 Tag 与日期索引。

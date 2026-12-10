# LiteLLM 洁净室第二批行为规格

2026-11-13，实施交接版。范围为现有费用日志、企业和部门用量及企业 CSV。所有读取使用第一批结算留下的可信归属和实际计费数据。原有 Java 负责业务管理员授权、部门范围和下载权限复核。

## 日用量与费用日志

- `GET /organization/daily/activity/aggregated?organization_ids=<org>&start_date=<date>&end_date=<date>&api_key_limit=1` 使用一个精确企业 ID。可附加 `exclude_organization_ids=<diagnostic-org>`。成功响应包含 `metadata` 和 `results`。`metadata` 的 `page=1`、`total_pages=1`、`has_more=false`、`api_key_limit=1` 是 Java 读取合同。每日记录按原生日界标记 `date`，包含 `metrics` 和 `breakdown`，每个日期只出现一次。`breakdown.entities` 的键只能是被查询的企业。模型、模型组和供应商来自 `breakdown.models`、`model_groups`、`providers`，值含对应 `metrics`。用量及各维度汇总覆盖所有 Key，逐 Key 明细的上限为 1。
- `GET /tag/daily/activity?tags=<tag>&start_date=<date>&end_date=<date>&page=<n>&page_size=50` 查询一个稳定部门 Tag。分页边界基于用量记录，同日片段可跨页。每页 `metadata.page` 回显页号，`total_pages` 在同一轮保持一致，`has_more` 等于当前页小于总页数。每页 `results` 含按日期合并的片段和对应的唯一 `breakdown.entities` Tag。计数与页总计逐项相等，金额按有效原始数值保留。没有记录时首个响应 `total_pages=0`、`has_more=false`、空 `results` 和零总计。日期用量与当前预算周期各自独立。
- 企业和部门的 `metrics` 包含 `api_requests`、`successful_requests`、`failed_requests`、`prompt_tokens`、`completion_tokens`、`total_tokens`、`cache_read_input_tokens`、`cache_creation_input_tokens` 及 `spend`。`metadata` 对应计数与金额带 `total_` 前缀，`total_tokens` 保持原名。企业指标另提供原生 `total_response_time_ms` 与 `timed_requests`，在总计中分别为 `total_response_time_ms`、`total_timed_requests`。计数使用 JSON 整数，金额使用有限的原始 JSON 数值。缺失的分组标签保持缺失。供应商 `unknown` 保持原值。缓存输入 token 为子项。
- 费用日志继续使用 `GET /spend/logs/v2`。日志列表传 `start_date`、`end_date`、`page`、`page_size=20`、`sort_by=startTime`、`sort_order=desc`，可追加 `user_id`、`model_group`、`status_filter` 和 `request_id`。执行回读使用 `page=1&page_size=2` 及 `api_key`、`request_id`、`model_id` 和 `model_group`，`request_id` 须匹配原生请求 ID 或关联调用 ID。响应保留 `data`、`page`、`page_size`、`total`、`total_pages`、`total_is_capped`，空页无记录时 `total_pages=0`。记录保留 `request_id`、`litellm_call_id`、`api_key`、`organization_id`、`team_id`、`user`、`request_tags`、`model_group`、`model_id`、`status`、`metadata.error_information.error_code`、`startTime`、`endTime`、`request_duration_ms`、三项 token 计数和 `spend`。Java 把上海日期查询转换为 UTC 起止参数，并按记录自己的企业归属和半开时间范围再次过滤。
- 企业和部门的原生日表与两种 CSV 按请求开始时刻的 UTC 日期归集。`start_date` 和 `end_date` 都包含当天。上海午夜前后的请求若属于同一 UTC 日期则进入同一日；跨 UTC 午夜后的请求进入下一日。预算周期继续使用第一批定义的上海月界。
- 按费用发生时的主体、部门和模型归属读取。调岗后用同一 Key 产生的新费用进入新路径，原记录仍能在旧路径查询。父部门和子部门各自包含这笔调用。同一企业汇总只计一次。诊断组织和其他企业的数据不得进入受限企业的结果。管理 Master Key 查询返回 200。缺少凭据返回 401，普通会话 Key 查询所属或外部企业的用量、部门或导出均返回 403。

## 企业 CSV

`GET /organization/daily/activity/export?organization_ids=<org>&start_date=<date>&end_date=<date>&export_type=<group>&format=csv` 仅接现有 `daily` 和 `daily_with_models` 两种分组。响应 `Content-Type` 为 `text/csv; charset=utf-8`，UTF-8 无 BOM，使用 CRLF。首行固定顺序如下。

```csv
date,entity_id,entity_alias,api_key,key_alias,user_id,user_email,model,spend,flat_cost,prompt_tokens,completion_tokens,api_requests,successful_requests,failed_requests,cache_read_input_tokens,cache_creation_input_tokens
```

每行日期在请求范围内，`entity_id` 等于目标企业，Key 和用户四列为空。`daily` 的 `model` 为空，`daily_with_models` 保留原生模型名。保留原始安全文本、金额与计数，正确转义逗号、引号和换行。危险公式文本按原生 CSV 的安全处理规则输出。无数据时保留表头。Java 对原文件验证权限、组织、行数和字节后下载，最多 10,000 数据行及 4 MiB。用可到达 Java 的原生响应验证超限时返回 413 且没有附件，以及查询中撤权或组织变化时丢弃文件。

## 对照用例

| 场景 | 预期 |
| --- | --- |
| 目标企业两笔各 `0.026` 的调用和诊断企业一笔同价调用 | 目标企业日用量与两份 CSV 都只有目标企业的 2 次、40 输入、6 输出和 `0.052`，三种分组与调用一致。三层 Tag 各查到相同两笔，Tag 页总计 `0.052`。 |
| 两把会话 Key、多模型和含成功及失败记录 | `api_key_limit=1` 的总计和分组覆盖全部匹配记录，空或未知状态按各字段来源保留。实测含缓存、计时和大整数的计数。 |
| 发生旧调用后更新原 Key 的部门，原流在更新后结算 | 旧部门与新部门各查询到各自调用，共同祖先有两笔，企业 CSV 总计仍只有两笔。 |
| 上海 `11-13 23:25`、`11-14 00:25`、`11-14 08:25` 各一笔 `0.026` | 按关联号查到三个真实开始时刻。企业聚合、祖先 Tag 日表和两种 CSV 的 UTC `11-13` 都为两笔 `0.052`，UTC `11-14` 都为一笔 `0.026`。Java 上海日期查询按转换后的 UTC 时间窗过滤。 |
| 部门非空多页及空结果 | 页总计可相加，同日跨页的合计与直接查询一致。验证 Java 的日期、页码、页数和越界处理。 |
| CSV 空结果、10,000 行、10,001 行和超过 4 MiB | 核对文件头、字节和每行字段。10,000 行且不超过字节限制可下载，后两种超限在 Java 返回 413。注销或范围变化期间无文件。 |

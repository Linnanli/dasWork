# 原生日统计耗时来源核验

固定目标为 core 1.106.0 / enterprise 0.1.76，镜像 `daswork/litellm-native-policy:246c0e12-budget-patch-v1`。最初来源阶段只核对现有原生来源，没有接入新的统计字段、采集链或模型调用。脚本为 [check-usage-timing.py](check-usage-timing.py)，该阶段结果见[来源机器报告](../results/litellm-native-usage-timing-source-20261022.json)。后续应用接入独立记录于[耗时接入报告](../results/litellm-native-usage-timing-20261022.json)，不改写此前来源探针的验证范围。

`proxy/db/db_spend_update_writer.py` 的 `_timed_request_duration_ms` 只保留 `request_status=success`、非内部调用、且 `request_duration_ms` 为非负整数的样本。缺失、负值、字符串/小数、失败及内部调用均不计时；合法 0 毫秒是有效样本。日记录写 `total_response_time_ms=timed_duration_ms or 0`，`timed_requests=0 if timed_duration_ms is None else 1`。因此无样本的默认零与计时结果为零可以通过分母区分，不能直接把总耗时零显示为平均耗时零。

原生 SQL 分别汇总总毫秒及计时次数；metadata 的字段名是 `total_response_time_ms`、`total_timed_requests`，日 metrics 的字段名为 `total_response_time_ms`、`timed_requests`。后续平均值应以总毫秒除以计时次数，并显示“原生成功调用已计时样本”的适用范围和样本数，不能除以全部调用数或每天平均值再平均。计时次数为零时平均值为未知；它也不证明全部成功调用都有计时。

此来源包含原生日记录的调用类型，不能据此称为纯模型耗时、业务端到端耗时或实际 Provider 尝试耗时。`SpendMetrics` 没有 TTFT、逐请求样本或百分位字段；日总和及样本数不能推导 P50/P95，也不能用平均响应耗时代替首 token 时间。日界仍沿用未核验原生日期标签，详见[日统计来源](native-usage-source.md)。

探针在固定镜像内断网执行，从校验 SHA 的实际原文件提取纯采样 helper，仅延迟类型注解，执行 9 个样本用例；另核对写入表达式、SQL 求和、响应映射及默认值等 5 组来源检查。它没有执行完整写入 worker、启动网关或产生真实耗时。后续已接 DTO/页面/CSV，并以实际原生 API/合成日记录核验聚合；完整 writer、真实模型耗时及全部调用样本覆盖仍未验证。

| 原生文件 | SHA-256 |
| --- | --- |
| `proxy/db/db_spend_update_writer.py` | `26af6692e69467a85fc7d9fdf27bd86d5719c376241899a9134ae4ed929f9640` |
| `repositories/daily_activity_sql.py` | `d6fcf4991bb83396e64dc7eed8c0fc470c7bfbac0d1b7848680e7938ef0df5af` |
| `proxy/management_endpoints/common_daily_activity.py` | `535ec0e1a97ae191657dd76b1c35466902510fdb1e539f10903e1010ef512cb7` |
| `types/proxy/management_endpoints/common_daily_activity.py` | `e0f9521167c5655d631141a558221087c55e74014fae59bd3200cf2b33879c91` |

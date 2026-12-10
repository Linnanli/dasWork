# 原请求日志耗时来源核验

固定目标为 core 1.106.0 / enterprise 0.1.76。来源从 `daswork/litellm-native-policy:246c0e12-budget-patch-v1` 的实际安装文件断网提取，并逐字节核对本地固定源码；实际 API 用 `daswork/litellm-native-source-contract:246c0e12` 的隔离模拟许可环境。此次只读接入既有原请求日志查询，不增加正文、回调或事件采集链。验证结果见[原请求耗时报告](../results/litellm-native-request-timing-20261022.json)。

`proxy/spend_tracking/spend_management_endpoints.py` 的 `_SPEND_LOG_LIST_COLUMNS` 与 `/spend/logs/v2` 查询返回 `request_duration_ms`。SQL 使用 `COALESCE(request_duration_ms, (EXTRACT(EPOCH FROM ("endTime" - "startTime")) * 1000)::INTEGER)`：优先使用记录值，空值由原生接口按起止时间补算。因此应用只展示原生返回值，不再自行相减，也不能宣称所有值都是原生 writer 实测。原生字段和回退结果均为 PostgreSQL 有符号 32 位整数，应用只接受 0 至 2147483647 的整数数字，并以十进制字符串返回前端。合法零仍是有效值；缺失、负值、字符串、小数和越界值只令耗时未知，不抹除独立核验的原请求、状态及原始费用。

`spend_tracking_utils.py` 的 `get_logging_payload` 将缺失的 `completion_start_time` 默认置为 `end_time`，`litellm_core_utils/litellm_logging.py` 的成功处理也有相同回退。日志列表虽返回 `completionStartTime`，但没有可信的顶层 `stream` 字段，也不返回独立的 `proxy_server_request` 正文列。不能仅凭时间不同、调用类型或桌面默认流式来认定它是首 token 时间；不能把缺失、等于结束时间解释为首 token 为零或非流式不适用。因此此次 `timeToFirstToken` 固定未知，原因是 `STREAMING_MODE_NOT_VERIFIED`。不为填齐字段读取请求正文。

单请求耗时适用于匹配的原生日志，不受概览“成功、非内部、有效计时样本”的聚合分母替代。原生日志耗时不是纯模型、供应商实际尝试或业务完成耗时；实时查回也不建立持久化跨系统关联，列表继续 `UNLINKED`。原有原网关身份、不可变发送 owner、已提交发送占用、凭据与请求版本、管理员 Web 会话及原生 I/O 后权限复核继续生效。

实际 LiteLLM HTTPS/Prisma/PostgreSQL 测试只种入合成日志：记录 1234 毫秒但起止相差 2000 毫秒时保留 1234，记录零时保留零，字段空时由原生 API 返回 2000，记录负值时 Java 只隐藏耗时。此测试不运行模型或完整日志 writer，不证明真实供应商耗时、正式许可、人民币费用或完整 TTFT。

| 实际安装文件（相对 litellm 包） | SHA-256 |
| --- | --- |
| `proxy/spend_tracking/spend_management_endpoints.py` | `8bc11677910676eddf2f3383bc94d8dc7c55b1365c324cf55170ef73edf2bb8c` |
| `proxy/spend_tracking/spend_tracking_utils.py` | `02bf106f79f1832e165553ea56cfd4257cc9945e2dc53cbe9f479f969f151e67` |
| `litellm_core_utils/litellm_logging.py` | `8dd16caae95fbefdc9b2481c60ac3b7145605d14b8ab5c6faf85525a55038fdb` |
| `proxy/_types.py` | `6c2f07a4bea153b840594b0fd56a9da228befcbf1cc9a063e93d4edb4406d687` |

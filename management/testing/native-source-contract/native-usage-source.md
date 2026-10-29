# 原生日统计来源核验

本次核对固定 core 1.106.0 / enterprise 0.1.76、提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。来源从本机固定镜像离线读取，不通过供应商调用生成统计。核验脚本为 [check-usage-daily.py](check-usage-daily.py)。

| 原生文件 | SHA-256 |
| --- | --- |
| `repositories/daily_activity_sql.py` | `d6fcf4991bb83396e64dc7eed8c0fc470c7bfbac0d1b7848680e7938ef0df5af` |
| `proxy/management_endpoints/daily_activity_scopes.py` | `e9e944e797ed148e4c92a367914ecac9bb27464a0b358fec67ddefa06a9fb69b` |
| `proxy/management_endpoints/daily_activity_routes.py` | `a646684baecce7016124ef0f291bedf1929ed2e20c263e7d7414d189cdac1dde` |
| `repositories/daily_activity_repository.py` | `c5a3a7932172f1462b00344e911b68e5f3a663b26c1a91b50d23fb92bf05d41c` |
| `types/proxy/management_endpoints/common_daily_activity.py` | `e0f9521167c5655d631141a558221087c55e74014fae59bd3200cf2b33879c91` |

生产开发镜像 `daswork/litellm-native-policy:246c0e12-budget-patch-v1` 的本机 ID 为 `sha256:8d5d95ef09a7eb0f8fa51dbdb6f3f4a075c2c7a7858ef050d2b87cb80ecb311c`。单独的模拟许可 API 测试镜像 `daswork/litellm-native-source-contract:246c0e12` 为 `sha256:516d2342b735e60b327da1aca79a535305e17f3a21e325134e5e950a57c646e9`；两者上述前三个文件逐字节一致。模拟许可仅用于隔离开发验证，不代表企业许可证或生产验收。

## 可用来源与边界

`GET /organization/daily/activity/aggregated` 由通用路由注册器生成。组织 resolver 将 `organization_ids` 和 `exclude_organization_ids` 送入同一日统计表查询；服务端只能使用受管企业映射和部署固定的诊断组织，不能接受浏览器传原生 ID。本次仅企业管理员可以查询，不将此路径开放给部门管理员。

原生 SQL 的总计来自独立的 `GROUPING SETS`，覆盖该筛选下所有 Key；`api_key_limit` 仅截断 Key 明细。Java 只投影总计和每天的计数，核对日期、实体与整数总和，忽略 Key、模型和 Provider 明细，不相加祖先 Tag 或预算计数器。日统计保留记录与当前预算 `spend` 计数器分开，不能用后者表示历史用量。

这个版本的组织查询固定 `include_current_utc_day=False`。`adjust_dates_for_timezone` 因而直接返回原始日期范围；SQL 按文本 `date` 作包含两端的筛选，并按原始 `date` 分组。传 `timezone=-480` 不会得到上海零点切分的分桶。未核验原始写入日界前，页面只能将其标为原生日期标签，不能改名为上海日趋势。

`SpendMetrics`、`DailySpendMetadata` 以及数据库部分 token/费用列有默认零。原生返回数值零与空结果不能证明供应商已报告零 token、零费用或完全没有调用。原生金额也没有本次每条记录所需的 CNY 成本身份；因此单列原始金额，`nativeCnyCost=null`、token presence 为 `UNVERIFIED`，不转换或重算价格。

日统计包含原生记录的多种调用，组织接口没有本期所需的完整模型调用类型过滤。`api_requests` 单列为原生记录次数，不等于业务逻辑请求、供应商实际尝试/重试或业务完成结果。采集水位、完整性和业务指标仍缺来源。

`/spend/logs/v2` 的固定实现支持精确 UTC 时间筛选，但没有组织、全部祖先 Tag 与历史发生时部门范围的完整过滤合同。不能向部门页面暴露全局 User 计数，也不能根据员工现在所属部门重分配历史。精确上海分桶、人员/部门历史用量、费用资格与完整请求钻取继续保留未完成项，不新建费用账本或 A11 采集链填齐。

## 验证入口

无网络来源断言在固定镜像内运行 `check-usage-daily.py`。Java 边界测试为 `NativeUsageApiAdapterTest`、`NativeUsageReadControllerTest` 和 `NativeUsageReadIT`；真实原生 API 单独运行 `NativeV1EnterpriseDevelopmentIT#organizationUsageAggregateUsesActualNativeApiAndEveryKeyWithoutQualifyingCurrencyOrShanghaiDays`，需显式 `-Ddaswork.native.mock-license=true`。后者只在独立测试数据库写合成日记录，不发送推理请求；结果与范围见 [本次报告](../results/litellm-native-usage-overview-20261022.json)。

# DeepSeek Flash 人民币费率来源核对

核对日期：2026-10-25。状态：**官方来源与离线候选映射，尚未采用，不关闭 L02/L03**。模型选择来自用户指定的历史验证环境，只读取了模型名称；没有读取或保存 API Key，没有将历史环境当作当前部署。

## 供应商来源

[DeepSeek 官方价格页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)当前将 `deepseek-flash` 对应到 `DeepSeek-V4.1-Flash-1017`，以人民币/百万 token 报价：

| 费项 | 高峰 CNY/百万 token | 空闲 CNY/百万 token | 原生字段 |
| --- | --- | --- | --- |
| 输入、缓存未命中 | 2 | 1 | `input_cost_per_token` |
| 输入、缓存命中 | 0.04 | 0.02 | `cache_read_input_token_cost` |
| 输出 | 8 | 4 | `output_cost_per_token` |

官方时段为北京时间周一至周五（中国法定节假日除外）09:00–12:00、14:00–18:00 高峰，其余为空闲。候选只做“每百万 token”到“每 token”的单位换算，没有汇率转换。不能仅修改界面币种而保留原目录中的其他货币数值或继承费项。

[官方 Responses 说明](https://api-docs.deepseek.com/zh-cn/guides/responses_api/)说明 `input_tokens` 包含缓存命中数，`output_tokens` 包含 reasoning token；不可把总输入和缓存输入重复收费，也不能额外重复计算 reasoning 输出。该说明还将 Flash 的 `web_search` 标为忽略，不能直接套用 Pro 的服务端工具能力。

价格页另列独立 Search/Fetch 成功请求分别为 CNY 5/千次，并说明相应服务端工具在 2026-11-01 北京时间零点开始按次收费。这不证明当前 Flash 路由实际使用这些端点；后续应以启用的端点、工具和原生有效费项核对适用范围，不能把其他费用一律补成零。

## 候选映射和日历范围

待采用数据见[来源草稿](../../management/testing/native-source-contract/fixtures/deepseek-flash-cny-20261025.json)。它刻意不是 `DASWORK_NATIVE_CNY_PRICE_SOURCE_V1` 文件，没有虚构企业、模型版本、价格版本、配置或有效成本摘要，生产 `NativeCnyPriceSource` 不能据此授予资格。

候选使用高峰基础费率，`off_peak_pricing` 保存空闲费率。上海星期和 UTC 小时分别表达：工作日 UTC `10:00-01:00`（跨午夜）与 `04:00-06:00` 空闲；上海周六、周日全天空闲。必须使用匹配的已安装计价实现，不能只看配置回显。

[国务院 2026 年节假日通知（北京市政府转载）](https://www.beijing.gov.cn/zhengce/zhengcefagui/202511/t20251104_4258873.html)所列当年最后一个假期在 10 月结束。因此这份候选日历只覆盖上海日期 **2026-10-25 至 2026-12-31**，没有需额外列举的节假日。这个范围是资料核对范围，不是供应商承诺的价格有效期。不得倒用于更早的模型价格，也不覆盖 2027 年元旦、未来节假日或供应商调休日解释。

当前原生价格对象没有这份日历的有效期字段；离线探针限制日期范围不等于生产会自动到期。正式来源文件应沿用现有 `NativeCnyPriceSource.Document.validUntil`，且不晚于本日历资料的结束时刻；实际启用仍需验证到期后的资格和旧 Key 处理，不能让本候选无限期生效。跨峰谷的长请求以何时计价，也需同供应商实际收费核对；不能用本地计价时钟替代该证据。

## 验证范围

[禁网探针](../../management/testing/native-source-contract/check-supplier-price-review.py)读取安装后的固定 LiteLLM 模块并逐个核对日期 profile 清单摘要；核对六个单位转换、资料范围每分钟的上海/UTC 时段映射，以及缓存为零、部分命中、全部命中的原生计价结果。输入用量是明确合成值，不是供应商返回样本。

第二轮 6 项单位转换、97,920 个分钟点与 39 个计价用例通过；首轮使用不匹配的镜像 profile 被模块摘要检查拒绝。复现命令见[测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L1394)，原始结果见[两轮报告](../../management/testing/results/litellm-deepseek-price-review-20261025.json)。探针不请求上游、不读取凭据、不改许可检查、不部署共享 Compose；其通过只证明候选数值和安装后的计价函数一致。

尚需完成：当前业务模型及真实端点绑定、全部适用/继承费项、受测配置在实际接流量进程中的采用、带真实摘要的独立人民币审核文件、日历及供应商计价时点、真实调用与收费对账。正式企业许可和预算验收仍开放。

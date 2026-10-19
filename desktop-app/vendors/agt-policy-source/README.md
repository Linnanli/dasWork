# 固定 AGT 策略源码

来自 upstream.json 指定的官方提交，保留 MIT 许可。仅纳入 PolicyEngine 及其两个直接源码依赖；不是完整 SDK 安装，也不宣称其他 AGT 组件已接入。

产品入口只在 Main 的 EnterpriseGovernancePolicy 中使用程序化 loadPolicy 和严格白名单标量条件。SDK 的表达式、YAML/文件加载、协议提取扩展、外部 backend、内存 rate limit 及默认冲突合并均不作为产品能力开放。产品逐规则取得真实 SDK 命中后独立合并 DENY > CONFIRM > WARN > ALLOW；授权、OS 隔离、累计限额、审批和执行结果仍由各业务所有者落实。

源码与许可证不得手工改写。scripts/verify-enterprise-governance-policy.mjs 校验固定源文件摘要及限制 API；Desktop Main 构建直接打包这些源码。升级必须记录新的官方提交、摘要和行为证据。

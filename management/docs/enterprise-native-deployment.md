# 当前单机部署与原生接入

2026-11-07 起，管理服务和 LiteLLM 使用统一的 [deployments/daswork](../../deployments/daswork/README.md)。原 `compose.enterprise.yml` + `compose.enterprise-native.yml` 外接装配入口已退役；不再复制 `.env.enterprise-native` 或手动叠加旧 Compose。历史阶段说明和证据按原日期解释。

当前默认启动单个 LiteLLM，Java 启用 `management,enterprise,enterprise-native`。Java 管理通道和 Hook 物理 mTLS 共用生成的部署 CA，各容器只挂载自身所需证书。Desktop 推理仍通过 Codex app server，网关地址须能由 Desktop 访问。

## 隔离启动验证

存活检查运行 `./deployments/daswork/daswork smoke`。登录、真实会话 Key、Hook 和合成上游响应的隔离验证使用 [部署说明中的定向 Playwright 命令](../../deployments/daswork/README.md#验证)。测试复用产品定义和本次构建镜像，许可模拟仅存在于 testing 覆盖；不能用于正式许可或 CNY 结算验收。

旧 `testing/native-deployment-smoke.py` 已由这两个入口取代。历史结果仍在 `testing/results/`，不重写为当前验证结果。

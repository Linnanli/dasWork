# DasWork 文档入口

## 开发与部署

| 要做的事 | 从这里开始 |
| --- | --- |
| 开发桌面功能、排查模型和聊天 | [开发链路与验证参考](agent-development-guide.md) · [桌面架构](DasWork-architecture.md) |
| 修改右侧/底部面板或终端 | [工作区说明](codex-right-workspace.md) · [标签容器](workspace-content-container.md) · [终端生命周期](terminal-workspace-architecture.md#会话与生命周期) |
| 查管理端接口或运行回归 | [企业接口契约](../management/enterprise-contract.md#http-接口) · [管理端测试指南](../management/testing/README.md) |
| 查网关的职责和验收范围 | [LiteLLM 现行范围](specs/litellm-native-current-scope.md) · [社区版执行与验收](specs/litellm-enterprise-license-free-execution-plan-20261127.md) |
| 部署或核对运行中的服务 | [单机部署手册](../deployments/daswork/README.md) |

## 查历史

- [v1.0 产品原稿及验证材料](https://github.com/Linnanli/dasWork/tree/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/docs/product/v1.0)保留早期需求、图表、输入和当时的验证结果。
- LiteLLM 的旧命令、设计快照和结论按开发批次归档。[LiteLLM 历史索引](specs/litellm-history-index.md)
- 查阅 GitManager 的早期目标和指定版本的会话能力。[GitManager 原计划](plan.md) · [会话能力对照](codex-electron-conversation-gap-checklist.md)
- 架构决策记录当时的选择和替代说明。验证记录包含具体构建、环境和结果。[架构决策](adr/) · [验证记录](verification/)

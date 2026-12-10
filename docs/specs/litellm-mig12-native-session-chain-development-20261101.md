# MIG-07 Provider 启用与 MIG-12 原生会话整链增量

日期：2026-11-01。本批补齐实际正向整链发现的 Provider 启用和 Chat 转换配置缺口，独占本机 Java/LiteLLM/会话 Hook/Electron/固定 Codex app-server 的第八轮同次正向场景通过。MIG-01 默认 24 小时及分别计时规则保持，完整故障矩阵和正式验收未完成；本批供应商调用和实际支出均为零，累计 CNY1.00 上限不重置。[分轮结果及原始证据](../../management/testing/results/litellm-mig12-native-session-chain-20261101.json)是本批唯一结果入口，不拼接不同轮次作为同次通过。

## 开发交付

[Provider 启用服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeProviderActivationService.java) 复用当前配置资格、原生配置/价格查询、当前基础检查和独立人民币价格依据。管理员明确选择一个当前业务模型作为核对对象；仅在本次 Provider 启用准备阶段允许该对象处于 DRAFT/DISABLED。一般模型资格仍要求 Provider 已启用，不放宽模型启用条件。

提交复用原命令去重、版本核对、当前管理员及来源会话核对、短事务锁、审计和目录变更。原生网络读取在事务外；提交处复核变化来源。只更新所选 Provider 业务状态，不修改模型激活、默认模型、Key 或凭据。Provider 原停用代次保留，旧模型激活结果不会因恢复 Provider 重新取得资格。相同命令重放返回原回执，不重新激活或发送原生写入。

[管理页面](../../management/frontend/src/pages/admin/ai-catalog/NativeProviderEnableEditor.tsx) 提供分页模型选择和明确提交，复用既有命令未知结果查询/原编号重试及会话边界。当前 Provider 页面此前只有停用接口，启用按钮被禁用；本批新增一个必要业务启用接口，没有新增表、迁移、后台任务、替换 Key 或桌面模型客户端。

新启用控制器按固定原生合同头选择路由，避免与既有“能力尚未接入”占位路由歧义。真实 HTTP 失败与异常栈已分轮保留，新增同时加载两个控制器的 HTTP 回归检查；不带原生合同头仍返回旧能力未接入结果。

[当前原生模型适配](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelApiAdapter.java) 显式提交并读回 `use_chat_completions_api=true`：当前协议为 OpenAI Chat，而固定 app-server 使用 Responses。固定原生版本默认会为 `openai/...` 选择 Responses 直传；第七轮实际收到原生 `/v1/responses` 400，合成上游只有基础检查的一次 Chat 调用。使用 LiteLLM 原生转换不新增桌面兼容层，也不给测试上游额外开放 Responses 来放行。未带该配置的既有当前原生模型需明确重新保存；读回缺失或变更不能按当前配置通过资格。

## 本机验证范围

[整链用例](../../management/frontend/tests/e2e/desktop-native-session.spec.ts) 复用既有独占 Compose、真实 Java/PG/Redis、原生镜像及安装源码摘要核对。新 [Compose 覆盖](../../management/testing/compose.native-session.yml) 只用于明确开启的本机测试：企业许可检查显式模拟；上游为本地 TLS 合成模型，人民币依据为明确标注的合成价格。原生认证、授权、预算、Java 会话 Hook、实际 Main/preload/Renderer 和固定 app-server 均不模拟。

测试专用 POSIX 启动器只为实际固定 app-server 配置独占 CA，并记录退出 PID；不改变生产环境白名单或 app-server 代码。所有资源按本轮项目标识创建、清理；不访问共享部署或用户 Codex 配置。该环境不能证明正式许可、真实供应商人民币结算、多副本或实际等待 24 小时到期。

第八轮真实管理页面完成 Provider 启用，并确认模型没有被顺带激活；随后当前配置资格、显式模型启用及员工授权通过。实际员工 Desktop 登录后凭据为 READY，Java 记录一个会话 Key、配置时长 86400 秒，原生回读剩余 86397.544289 秒。Renderer 经固定 `codex-cli 0.158.0-alpha.2.1` 收到 `session-chain-ok`；推理后 Key 数量未增加，合成上游恰有两次调用（基础检查与实际推理），六张旧执行/任务/代次/绑定/租约/凭据表均为零。实际 app-server 进程退出已确认。

原生镜像固定 ID 为 `sha256:67af6d8d03019bf7ee4d289535ce2c0950c0f08c05bd3c50ef2f2afa608cf37e`，固定 app-server 文件 SHA256 为 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。夹具核对已安装策略源码和依赖版本；原生 Chat 转换源码及当前提交源码摘要单独归档。

最终后端同一轮 36 项单元/HTTP 检查、57 项 PostgreSQL 配置集成检查通过；前端既有 134 项和新增 3 项单元检查分开通过，应用 lint/类型/构建及最终测试类型/lint 通过。无 Desktop 生产改动，本批没有重新宣称 Desktop 全量基线全绿。前批的一项冷工作流清理回执等待失败仍保留其未确认根因结论。

前七轮失败保留：第一轮未找到 Docker，第二/三轮资格阻塞后补齐夹具映射及 Provider 启用，第四至六轮实际页面暴露启用路由歧义，第七轮实际原生 Responses 返回 400。后端前两轮分别有外部 Provider 配置外键夹具错误、夹具准备引入的额外观察断言失败；首次 Chat 适配检查因系统 LibreSSL 不支持既有 `-days 0` 到期证书夹具而失败，改用本机 OpenSSL 3 后原断言通过。前端初次回调检查、跨运行域 Promise 断言及两次检查命令调用错误均留原件，不改写为首次通过。完整最终配置集成复验通过，复验不重复累计用例。

本轮清理后仍为原有 28 个容器、8 个运行中，原 ID/镜像/状态/端口未变；既有证据、V001–V062 迁移、HEAD 和暂存差异保持。没有修改受保护 app-server、增加模型客户端、Key 替换流程、绝对到期补丁、逐请求签名或 A09 能力。

## 三阶段状态

| 阶段 | 本批结论 |
| --- | --- |
| 开发交付 | 本批 Provider 启用接口/页面、当前原生 Chat 转换及独占整链用例已实现；适用检查完成 |
| 本机验收 | 第八轮实际同次正向场景通过；最终后端配置回归通过，前端检查分轮通过；完整到期/撤销/故障和全部桌面入口未验 |
| 正式验收 | 未执行；本机模拟许可、合成模型和价格不替代正式验收 |

此前的[会话入口证据](litellm-mig12-desktop-session-entry-development-20261101.md) 保留其原范围；此前 Desktop 全量单测的一项失败仍不改记全绿。完整实施包与待验矩阵以[实施计划](litellm-a04-implementation-plan.md)为准。

后续仍需验证实际会话到期但原生 Key 有效时的拒绝及零上游、Key 先到期、退出/禁用及失败清理、L07 同 Key 原地授权更新、跨模型/多对话和其他桌面入口，以及完整原生预算/费用日志、正式许可和实际部署门禁。本批没有发现需更改已确认业务规则的阻碍，不将这些技术验证重新列为业务待定；MIG-01–12 整体目标继续开放。

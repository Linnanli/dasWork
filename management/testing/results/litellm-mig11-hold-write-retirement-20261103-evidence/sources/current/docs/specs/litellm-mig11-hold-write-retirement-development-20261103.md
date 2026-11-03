# MIG-11 V1 旧请求写生产者退出（2026-11-03）

当前结论：**本批 V1 hold 观察、Main 确认及发送领取写生产者已退出生产；选定本机检查同轮通过，1 项可选旧发送演示跳过，正式验收未执行，MIG-11 整包仍未完成。** 接续[V2 旧请求写退出](litellm-mig11-request-write-retirement-development-20261103.md)。[机器报告](../../management/testing/results/litellm-mig11-hold-write-retirement-20261103.json)、[原始证据](../../management/testing/results/litellm-mig11-hold-write-retirement-20261103-evidence/)保存本批范围，整包状态统一见[实施计划](litellm-a04-implementation-plan.md)。此前各批失败及证据保持原样。

## 开发交付

公开旧写入口此前已由现行认证过滤器关闭，但内部 Store 和 Controller 仍留有实际写入。本批从 GatewayRequestHoldStore 移除 observe、observeAuthenticated、confirm、claim、desktopConfirmCommit 和只用于这些写入的辅助逻辑、随机数及签名验证依赖；DesktopRequestHoldService 移除 confirm。生产源码已没有旧 hold 插入路径。

三个现有 POST（gateway 观察、gateway claim、Desktop confirm）在原物理服务身份或 Desktop 会话检查后明确返回既有 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，不解析旧写信封，也不签发发送许可。没有新增 API、持久化状态、表、SQL 迁移、后台任务或模型客户端。

28 个保留方法与本批基线逐字一致，涵盖当前身份和原归属查询、Desktop 发现、原执行期限、取消、发送完成、hold 认证失败及凭据认证失败收尾。取消原 SEND_CLAIMED 变 UNKNOWN，发送未结束保持 UNKNOWN，确认结束转 UPSTREAM_FINISHED；不会延长原期限或重新取得发送机会。当前会话 Key、Hook 检查、原生认证/授权/预算、安全撤销和必要清理保持。

四份 Historical*Hold*Fixture 只在测试目录显式构造历史事实；两个历史 HTTP Controller 带 TestComponent，默认 Boot 测试扫描排除，只有显式历史配置加载。17 个旧写方法及辅助方法体与原实现一致；历史读取、发现及安全收尾委托实际生产服务。历史签名/调用计数断言继续解释旧合同，不代表恢复已取消的逐请求准入。诊断测试工作台已改为显式历史引用，其完整交互本批未重跑；所有测试源码已编译。

## 本机验收

| 同一轮次/检查 | 实际结果及边界 |
| --- | --- |
| 第一轮单元 | 37 项通过：现行 Controller 停写、身份校验、原读取、严格安全控制信封、企业门禁及四份历史 HTTP 夹具扫描隔离。 |
| 第一轮 PG | 59 项通过，另 1 项跳过。包含 GatewayRequestHoldIT 的旧记录生命周期、选定 NativeTurnActivationIT 归属/发现/签名/原期限及原生日志读取；旧写和旧 HTTP 场景使用历史夹具。可选 businessActualNativeHoldConfirmAndSendOverMtls 因未启用 daswork.native.normal-calls 跳过，不能计为实际原生发送通过。 |
| 第一轮当前 mTLS | 包含于上述 PG 计数的两个当前 V1/V2 用例通过。当前 Controller、物理 mTLS、企业门禁及生产 Store 同次运行；历史夹具只预置原记录。V1 观察/claim 和 V2 登记/admit 对非法 JSON 认证后返回 410，原表未变；原 GET、取消 UNKNOWN、发送未结束 UNKNOWN、结束 UPSTREAM_FINISHED 保持。V1 两种认证失败均返回原归属拒绝，未创建新 hold、未恢复 maySend，原 nonce 和期限保持。没有模型发送。 |
| 第一轮公共 HTTP | 1 项通过：完整 Spring 测试应用、PG/Redis 与固定 LiteLLM HTTPS；实际容器镜像 ID 已核对。证明公开认证/关闭入口和受权原结果恢复，许可只验证未授权拒绝，没有有效正式许可或推理成功结论。 |
| 源码与构建 | 28 个保留方法、17 个历史写方法及辅助方法体核对一致，四个相关生产类与 JAR 字节一致；被删除生产方法及相关签名/随机数依赖不在原生产 Store，历史夹具不进 JAR。第一轮 Java 源码与最终一致；完整 Spring 从编译类启动，没有单独启动封装 JAR。 |
| 工作区及资源 | 按独立基线核对暂存区、HEAD、既有文件及历史证据；SQL、Desktop、管理前端、Hook 和 app-server 不变。原有 28 个容器、8 个运行实例的身份/镜像/状态/配置端口保持，本批无新容器残留。最终链接、差异和摘要核对见证据。 |

同一 Maven 命令耗时 532.87 秒，37 项单元、59 项 PG、1 项公共 HTTP 通过，另 1 项可选用例跳过，没有测试失败。编辑期脚本的片段边界问题和修正记录独立保留在 pre-test-review-notes.json，不伪称为应用测试轮次。没有模型或付费调用，未改前端和 Desktop，不重复其无关基线。这些结果不是 Desktop/Java/LiteLLM 同次完整推理验收。

## 正式验收、用户操作与下一步

正式未执行。旧客户端不能再通过 V1 observe/confirm/claim 创建或领取发送，仍可在当前权限下查询原记录并取消、完成和必要安全收尾；新客户端继续使用当前会话 Key。本批没有新增用户表单或操作。

尚未核实实际部署的旧任务、Key、待清理存量及其他旧组件的退出条件，不删除旧表、历史 UNKNOWN 查询或安全清理能力。GatewayRequestHoldStore.Authority、历史协议和数据结构仍为期限读取/原事实解释保留，不据此恢复新写。

完整 Desktop 同次推理、有效企业许可、真实人民币 writer/日界、多实例和剩余正式表单闭环仍待验。继续审计其他旧生产者、部署配置及实际存量；本批未发现需改变已确认业务规则的冲突。外部条件缺口继续按具体场景保留，不用本机夹具替代正式证据。

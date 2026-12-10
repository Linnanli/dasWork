# MIG-11 凭据旧写编排退出（2026-11-02）

当前结论：**本批生产凭据旧写编排已裁除，选定 47 项单元、54 项 PostgreSQL 检查及 JAR 核对在本批第 1 轮通过；正式验收未执行，MIG-11 整包仍未完成。** 接续 [MIG-05 直接保存](litellm-mig05-development-20261031.md)及[旧消费者退出](litellm-mig11-legacy-consumers-development-20261101.md)。[机器报告](../../management/testing/results/litellm-mig11-credential-write-retirement-20261102.json)与[原始证据](../../management/testing/results/litellm-mig11-credential-write-retirement-20261102-evidence/)记录本批边界，整包结论统一见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

实际调用核对确认，公开凭据入口只使用 `save/current`；`replace/resubmit` 早已在原认证之后返回 410，生产中没有其他调用方。本批从 `NativeProviderCredentialService` 删除不可达的预登记、HMAC、影响预览、发送 claim 和同值重输编排，以及仅服务这些路径的辅助方法。构造依赖由 9 项收至 4 项，直接保存、查询、Provider 校验代码与本批基线逐字相同，继续使用既有权限、会话提交复核、短事务、Provider 并发锁、原生 API 和审计。

专用 `NativeSecretContentHmac` 不再作为 Spring 组件注册或注入配置。历史 Intent/Stamp/Input 类型、原生观察协议和测试所需 proof 工具仍保留；不能把这次去除配置依赖写成整类或所有历史证明已经删除。原命令和未知结果查询、已发送事实、必要原目标清理及当前手动删除保持。未新增接口、表、迁移、持久化状态、后台任务或模型客户端，未改 Desktop、原生策略、app-server 或已应用 SQL。

## 历史测试隔离

将旧新写/同值恢复构造移到明确命名的 `HistoricalNativeProviderCredentialServiceFixture`，仅位于 `src/test`，没有 Spring 注册，不进入应用 JAR。8 处历史 SQL/协议夹具调用改用它，4 处当前直接保存测试只调整构造依赖；移除单元中对已不再注入的空 mock 的无交互断言。历史测试继续核对原回执、权限、版本、秘密清理、并发和数据库约束，不表示当前生产还能发起秘密恢复。`currentWorkerTerminatesUnsentOriginalIntentWithoutSecretWaitOrNativeIo` 仍明确调用实际生产退出工作者。

## 本机验收

| 检查 | 本批事实 |
| --- | --- |
| 第 1 轮 Maven | 退出 0；编译 328 个生产、212 个测试源码，完成选定测试和生产打包。精确命令、耗时、原日志及本轮 XML 归档，未重复此前无关链路。 |
| 单元 47 项 | 直接保存 8、Controller 3、能力 3、历史 HMAC 工具 6、原生适配器 18、实际旧工作者退出 9；全部通过。适配器使用明确 HTTP/故障夹具。 |
| PostgreSQL 54 项 | 当前直接保存 6、当前手动删除/并发 16、历史凭据 SQL/协议 32；全部通过。后 32 项中包含上述 1 项实际退出工作者检查，不能把整组算作新链验收。 |
| 生产 JAR | 当前服务字节与编译类一致；没有 replace/resubmit 或 createApiKey/HMAC 编排依赖；历史测试夹具不在 JAR，查询/原意图仓库/退出工作者/手动删除类仍存在。HMAC 类无 Spring 组件和配置注入注解。 |
| 保全 | 源码、构建、暂存区、全部基线文件、历史证据及文档链接/差异核对随最终证据封存。原有 28 个容器、其中 8 个运行实例身份、镜像、状态及端口保持，本批无新增容器残留。 |

本批没有失败测试轮次，没有推理或付费调用；旧批次的失败和通过范围不改写。没有修改桌面或前端应用，因此未重复对应基线。新 JAR 未重新执行实际 LiteLLM/Java/Desktop 同次场景，不把此前 JAR 的通过结果借给本批。

## 正式验收、阻碍与下一步

正式未执行。当前直接保存、明确覆盖及现状查询继续可用，旧登记/同值恢复继续关闭；本批没有新增用户操作。实际部署切换、旧任务/Key/清理存量、其他旧内部消费者和 SQL 依赖退出仍待核对。正式许可、真实 CNY、多实例和完整新链仍未验证。后续按依赖推进这些剩余项；没有发现需要改变已确认业务规则的阻碍。

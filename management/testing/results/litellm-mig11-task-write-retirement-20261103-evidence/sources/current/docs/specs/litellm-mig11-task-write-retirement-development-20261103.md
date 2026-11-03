# MIG-11 旧任务/代际写生产者与额外限额初始化退出（2026-11-03）

当前结论：**本批旧 Desktop task/generation challenge/create、generation preparation 和额外任务限额配置解析/初始化已从生产源码移除；第四轮新增 PG 夹具断言失败，其余选定检查通过；修正后第五轮仅重跑该用例通过，全部失败保留，正式验收未执行，MIG-11 整包仍未完成。** 接续[V1 旧请求写退出](litellm-mig11-hold-write-retirement-development-20261103.md)。[机器报告](../../management/testing/results/litellm-mig11-task-write-retirement-20261103.json)与[原始证据](../../management/testing/results/litellm-mig11-task-write-retirement-20261103-evidence/)记录本批范围，整包状态见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

现行认证过滤器此前已关闭四个旧 POST，但内部服务仍可创建旧任务、代际、签名挑战和额外任务限额。本批移除 DesktopTaskService 的 challenge/create，DesktopGenerationService 的 challenge/create/assess，删除只用于旧创建的 DesktopGenerationPreparationService；TaskExecutionLimitService 移除 freezeConfigured 和配置解析/注入。四个当前 Controller 写入口在 Desktop 会话及空查询参数校验后明确返回既有 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，不解析旧写信封或签发许可。

35 个保留方法与独立基线逐字一致，包含两种 requirePreparationCommit 重载，以及 task/thread 原归属、原操作回执、原期限读取和旧事实 guard。TaskExecutionLimitService 的历史读取、累计来源解释及必要安全保护本批保留，未把取消额外限制解释为可以改写旧任务事实。当前会话 Key、原生认证/授权/预算、Hook 会话检查、撤销/清理继续由既有实现负责。已应用 SQL 未修改，也没有新增 API、表、持久化状态、后台任务或模型客户端。

六份新增 Historical*Fixture 仅在测试中预置和解释旧事实，原历史读取委托当前生产服务；其中两个 HTTP Controller 带 TestComponent，默认 Boot 测试扫描排除。9 个历史写方法/解析方法体与本批原实现一致。旧签名、代际继续和任务限额断言仅验证历史合同，不是现行新会话准入验收。诊断测试工作台已显式改用历史夹具，完整交互本批未重跑；所有测试源码已编译。删除服务的原源码及唯一旧 target class 先归档，再精确移除已失效的构建类；未清理其他工作区成果。

## 本机验收

| 轮次/检查 | 实际结果及边界 |
| --- | --- |
| 第一轮 | 生产编译失败，读取方法缺少原 missing 辅助方法；修复抽取范围，无应用测试执行。 |
| 第二轮 | 生产编译通过，测试编译失败：历史夹具辅助方法及两处静态解析引用未完整迁移；无应用测试执行。 |
| 第三轮 | 17 项单元中 16 项通过、1 项失败；新增 Spring 上下文夹具缺少 Store 的依赖，不是业务断言失败；集成未执行。 |
| 第四轮单元 | 17 项通过：当前四入口身份/410、查询收缩、原读取及错误传播、无效已取消配置不阻塞历史服务启动、历史解析断言和六个历史 HTTP 夹具默认扫描隔离。 |
| 第四轮 PG | 81 项通过、1 项失败、无跳过：旧任务累计来源/原期限/历史准备与继续、当前原任务和期限只读、原生会话 Key/授权，以及当前 V1/V2 实际 mTLS 原记录恢复/安全收尾。旧创建/继续由显式历史夹具预置；新增当前原任务用例在未加载过滤器时失败于 no-store 响应头断言，其后续读取断言未执行；并非实际 Desktop。 |
| 第五轮定向 PG | 1 项通过：仅给新增用例加载实际 EnterpriseGateFilter 并设置 servletPath，认证后的四入口均 410/no-store、原任务与两次期限读取保持、十张表不变。身份由测试会话提供，原归属核对读取 PG；该用例通过实际过滤器/服务与 MockMvc 运行，不是实际网络或 Desktop。 |
| 第四轮公共 HTTP | 1 项通过：完整 Spring 测试应用、PG/Redis 与固定 LiteLLM HTTPS，实际容器镜像 ID 已核对。证明公开认证、关闭旧入口及受权原结果恢复；没有有效企业许可/模型推理成功结论。 |
| 源码与产物 | 35 个保留方法和 9 个历史方法体核对一致；五个相关生产类与 JAR 字节一致。删除服务不在源码/target/JAR，所有历史夹具不进 JAR。第五轮源码与最终一致，第四轮后仅改新增 PG 用例的方法体；生产源码自第二轮编译通过后未再改变。完整 Spring 从编译类启动，没有另启封装 JAR。 |
| 工作区及资源 | 独立基线核对暂存区、HEAD、既有修改和历史证据；仅精确删除已归档旧生产服务。SQL、Desktop、管理前端、Hook 与 app-server 保持。原有 28 个容器、8 个运行实例身份/镜像/状态/配置端口保持，本批无资源残留。最终链接、增量差异、封存摘要见证据。 |

第四轮同一 Maven 命令耗时 522.18 秒，17 单元、81 PG、1 公共 HTTP 通过，另 1 项 PG 失败，无跳过。第五轮 70.85 秒，仅重跑修复后的 1 项 PG 并通过；定向范围逐方法核对，其他 Java 和生产源码均未改变。各轮原始失败日志、源码快照及报告分别保留，没有一轮全部检查均通过的结论，不拼接为同次整链。原基线脚本显示的上一增量名称来自旧标签，已在 previous-goal-progress-check.json 单独澄清并验证真正上一批 V1 封存；没有改写执行过的原脚本。没有模型或付费调用，未改 Desktop/前端，不重复其无关基线。这些结果不是完整新链正式验收。

## 正式验收、用户操作与下一步

正式未执行。旧客户端不能通过旧 challenge/create 创建任务或代际；有权限的用户仍可查询原 task、原 operation 和期限，查询不会续期或恢复 maySend。新客户端继续使用当前会话 Key。本批没有新增用户表单。

旧 task/thread 原归属、未知结果查询、累计历史来源与必要安全清理仍在；没有实际部署存量已清空的证据，不删除旧表或 SQL guard。其他旧组件和部署配置继续按退出条件审计。完整 Desktop 同次推理、有效正式许可、真实人民币 writer/日界、多实例和其余正式表单闭环仍待验；本批不以历史夹具、未授权许可检查或文档代替这些证据。未发现需改变已确认业务规则的冲突。

# MIG-11 旧 turn 激活与候选凭据接纳写生产者退出（2026-11-03）

当前结论：**本批旧 turn/goal-turn 激活及候选凭据 adoption 写生产者已从生产源码移除；第二轮选定本机检查同次通过，首轮测试编译失败保留；正式验收未执行，MIG-11 整包仍未完成。** 接续[旧任务/代际写退出](litellm-mig11-task-write-retirement-development-20261103.md)。[机器报告](../../management/testing/results/litellm-mig11-activation-write-retirement-20261103.json)、[原始证据](../../management/testing/results/litellm-mig11-activation-write-retirement-20261103-evidence/)记录本批范围，整包状态见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

确认 NativeTurnActivationService 只由旧 V1/V2 确认生产者调用，当前会话 Key 链路不依赖它。本批删除该生产服务及其 Spring 注册，移除 NativeBusinessRequestAuthority 的 confirmRegisteredTurnCommit 和 adoptCommit；原 Authority 协议保留的 confirmTurnCommit/requireDispatchCommit 直接返回既有 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，不访问来源、写入激活或候选接纳，也不注册发送检查。没有改变原公开认证和四类旧入口的关闭规则。

生产授权实例和工厂各收缩为 7 个参数，不再注入旧激活服务及仅为 adoption 所需的权限依赖。13 个保留的当前来源/原期限方法（含三种 currentSource 重载）与基线逐字一致，保持原会话归属、授权、已发送请求期限和原结果解释；没有续期或恢复发送机会。旧 replacement preparation 的只读来源校验仍为历史与必要清理保留，其余生产者及 SQL 依赖后续逐一退出。

新增两个显式历史夹具：HistoricalNativeTurnActivationFixture 保留原完整实现，仅改类身份并移除 Spring 注解；HistoricalNativeBusinessRequestAuthorityFixture 保留 5 个确认/接纳/错误方法体，其当前来源和期限读取委托实际生产授权实例。它们只供旧合同及历史事实测试，不注册为生产组件或进入 JAR。诊断测试工作台已改为显式历史引用，本批未重跑其完整交互，全部测试源码已编译。删除服务的原源码与三个旧构建类均先归档，再精确移除失效 class，没有清理其他工作区成果。

本批退出的是旧执行凭据候选接纳。L07 原地更新现有会话 Key 的规则、当前会话 Key/原生认证授权预算、Hook 检查、安全撤销及清理保持。没有新增 API、表、SQL 迁移、持久化状态、后台任务或模型客户端，已应用 SQL 不改写。

## 本机验收

| 轮次/检查 | 实际结果及边界 |
| --- | --- |
| 第一轮 | 生产编译通过，测试编译失败：一处旧 replacement 夹具把历史授权对象传给生产构造器；无应用测试执行。原日志和源码保留。 |
| 第二轮单元 | 1 项通过：通过实际生产工厂构造授权对象，两个旧回调对空值/伪造来源均 410，七个依赖无任何交互。 |
| 第二轮 PG | 33 项通过、无跳过，来自 26 个选定方法。历史夹具验证原激活/候选接纳、权限及晚期失败回滚、并发与 UNKNOWN；当前生产服务验证实际 mTLS 的 V1/V2 原结果恢复/安全收尾、原任务只读和已发送期限。新增当前回调用例在原发送事实上直接调用生产授权，确认两种旧写均拒绝、期限不变且十二张表不变。 |
| 第二轮公共 HTTP | 1 项通过：完整 Spring 测试应用、PG/Redis 与固定 LiteLLM HTTPS；实际原生容器镜像 ID 核对一致。证明移除 Bean 后公开认证、关闭旧写和受权原结果恢复仍工作；只验证未授权许可拒绝，没有有效正式许可或模型发送结论。 |
| 源码与产物 | 13 个保留方法、5 个历史方法体及旧激活夹具完整实现核对一致；4 个相关生产 class 与 JAR 字节一致。旧激活类及内层类不在源码/target/JAR，所有历史夹具不进 JAR；生产授权没有 adoption 写入/旧撤销服务依赖。第二轮源码与最终一致，生产源码自首轮编译通过后未改变。完整 Spring 从编译类启动，没有单独启动封装 JAR。 |
| 工作区及资源 | 独立基线核对暂存区、HEAD、其他既有修改和历史证据，原删除源码逐字归档；SQL、Desktop、管理前端、Hook、app-server 保持。原有 28 个容器、8 个运行实例的身份/镜像/状态/配置端口保持，本批无资源残留；最终链接、差异及摘要见证据。 |

第二轮同一 Maven 命令耗时 346.0 秒，1 单元、33 PG、1 公共 HTTP 通过，无失败或跳过。只修复一处测试参数后开始第二轮，首轮结果独立保留。历史激活/候选接纳断言不代表恢复已取消的逐请求准入或允许替换会话 Key；没有模型/付费调用，也不是完整新链正式验收。Desktop、前端、Hook 与会话 Key 实现未变，未重复其无关基线。

## 正式验收、用户操作与下一步

正式未执行。旧确认与 dispatch 回调不能再新增激活、接纳候选或撤销旧 Key；用户仍可在当前权限下查询原任务、原操作及期限，并执行既有必要安全收尾。本批没有新增用户表单，新客户端继续使用当前会话 Key。

实际部署的旧任务、Key、UNKNOWN 和待清理存量未核实，不删除旧表或 SQL guard。下一步核对旧 replacement preparation、其他内部生产者及部署配置的实际调用/退出条件，保留历史证据与清理。有效企业许可、完整 Desktop 同次推理、真实人民币 writer/日界、多实例及剩余正式表单闭环仍待验；本批未发现需改变已确认业务规则的冲突。

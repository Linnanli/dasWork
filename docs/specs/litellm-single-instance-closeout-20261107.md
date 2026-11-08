# LiteLLM 单实例删除与部署影响收口（2026-11-07）

当前结论：单实例产品入口和常驻七服务已交付；本轮删除依赖核对及必要部署修复已完成。**新补的原生 coordination Redis 接线尚未应用到常驻进程，真实业务和正式验收仍未完成。** 原正常登录、Key、Hook、模型响应及退出清理的隔离链通过结论保持其模拟许可、合成上游范围，不扩认为正式通过。

基于 HEAD `2dd2859cad339febbeae29d575f7078948efcc4d`，定向核对删除提交 `7d975e51d`、单实例来源调整及产品部署迁移后的差异。新证据目录为 [single-closeout-20261107-e5a85121](../../management/testing/results/single-closeout-20261107-e5a85121/)，原历史证据未修改。本轮不重跑 MIG-01、原 12 组验收、完整基线或双 Native 专项，不改变原断言、期限、重试和跳过规则。

## 改动、影响与最小验证

| 改动 | 实际受影响行为 | 本轮处理和验证 |
| --- | --- | --- |
| 删除双 Native、fleet、PID、逐 worker 采集和页面 | 单实例配置来源、模型资格／权限、源码和测试入口引用 | 活跃源码及入口无已删除组件引用；复用现存删除后定向报告，仅补管理来源替换／quiesce 失效保护用例，通过 |
| 产品 Compose 迁移及服务改名 | 测试覆盖能否正确叠加、存储／服务依赖 | 复用原部署验证；补解析 profile、budget-crash、budget-lease、calendar、deletion 五种受影响叠加，均通过；lease 覆盖的 peer 是 Java worker，仍只有一个 LiteLLM |
| 发现产品配置遗漏 `general_settings.coordination_redis`，且原生容器未接到 Redis | 原生预算协调缓存接线 | 复用现有持久 Redis，独立逻辑库 2；增加原生环境引用和健康依赖。定向 Compose 断言、固定原生镜像的实际配置加载／认证／并发计数读写／删除通过；未重启现有服务 |
| 前端仍将单实例管理来源不可核对显示为完整 fleet 未核验 | 模型检查失败提示 | 修正提示，保留既有原因码以读取原结果；该文件 Oxlint 通过 |
| 现行文档仍声称保留双实例设施／没有常驻环境 | 当前入口和交付状态 | 更新现行入口、阶段结论及部署记录；带日期历史失败和封存证据保持 |

Redis 继续由 LiteLLM 的配置加载和原生计数缓存负责，Java 不新增预算执行、计费或协调层。现有 `redis` 服务不足之处是原生服务未配置连接；通过接入既有服务解决，没有新增服务、表、卷、后台任务或采集平台。管理端继续使用库 0，原生协调使用库 2；这是数据命名空间分离，未引入新的认证边界。`fail_closed_budget_enforcement`、启用预占及原生预算重置设置保持。

## 删除影响与证据复用

- [删除符号检查](../../management/testing/results/single-closeout-20261107-e5a85121/removed-component-scan.json)未发现活跃依赖，命中仅为带日期的 testing README 历史。没有用兼容空壳或测试兜底恢复已删除能力。
- [现有定向报告](../../management/testing/results/single-closeout-20261107-e5a85121/existing-test-reports.json)记录原报告时间、摘要及当前测试源码哈希。复用模型检查、诊断前置、CNY 价格来源、enterprise-native profile、权限同步、资格成本来源和执行凭据的原通过范围；不重复整套验证。资格成本来源已使用新的单实例 ConfigurationSource，不依赖已删除 fleet。
- `NativeModelManagedConfigurationSourceIT#knownRuntimeReplacementAndQuiesceInvalidateRetainedConfigurationWithoutATtl` 是来源调整后的缺口，单独补验通过，见 [Maven 结果](../../management/testing/results/single-closeout-20261107-e5a85121/managed-source-r1-3eb2cf98/result.json)及[用例摘要](../../management/testing/results/single-closeout-20261107-e5a85121/managed-source-r1-3eb2cf98/junit-summary.xml)。使用本轮隔离 PostgreSQL；未执行整个集成套件。原激活测试仅删除专用用例和采集辅助，共用准备未变，原未改用例报告按原范围复用。
- [共用实现逐文件字节核对](../../management/testing/results/single-closeout-20261107-e5a85121/unchanged-business-owners.json)确认：完整祖先 Tag 绑定、身份／组织、会话 Key、授权准入、预算查询／调额、会话清理、原生日志／统计／CSV、旧凭据清理及原生 policy 相对删除前均未变。

因此，本轮没有因删除额外重跑完整祖先约束、兄弟叶子隔离、多员工并发、授权变更、调额或原 Key/thread 恢复。已有结果仅复用原范围；历史祖先竞争、叶子隔离及双方恢复的失败／未验不转为单实例通过。新 Redis 检查仅证明新增接线及原生协调缓存可用，**没有重新验收推理中的祖先预算拒绝、调额或恢复语义**。

## 本轮本机验证

| 检查 | 结果与限制 |
| --- | --- |
| 定向部署单测 | `DASWORK_COMPOSE_TEST=1 python3 -m unittest deployments.daswork.tests.test_deployment.ComposeTest.test_default_is_seven_services_with_private_stores -v` 通过；校验原生 Redis 密码引用及依赖，未启动服务 |
| 测试 Compose 叠加 | [修复后五种配置解析](../../management/testing/results/single-closeout-20261107-e5a85121/compose-checks-r2-3a2109fd.json)通过；未运行其中完整业务场景 |
| 固定版本原生 Redis 接线 | [redis-config-r1-55e142cd](../../management/testing/results/single-closeout-20261107-e5a85121/redis-config-r1-55e142cd/result.json)通过：实际 `ProxyConfig._init_coordination_redis` 绑定 spend counter，库 2 双并发增量得到 1／2，读取、删除及错误密码拒绝通过，库 0 哨兵保持；不是模型预算整链验收 |
| 管理来源失效保护 | 上述唯一缺口用例通过；未放宽期限、重试或原断言 |
| 前端提示 | `oxlint src/pages/admin/ai-catalog/labels.ts` 通过；没有重建常驻前端镜像 |
| 资源和工作区 | [最终核对](../../management/testing/results/single-closeout-20261107-e5a85121/final-preservation.json)：原 23 个容器身份、状态、启动时间及重启计数不变，无额外容器，本轮 Redis 网络／容器已清空，暂存区字节哈希保持；没有清理旧卷或数据 |

原生探针使用当前实际镜像 `sha256:986f3a10f031c4d75fea2cb626b34ad982de20aedb088d875f32f8ac65efcc99` 和独立 Redis，内部网络不接 Provider，无模型／付费调用。Desktop 未启动，因此本轮未另验 app-server manifest／二进制，也不产生新的 Desktop 验收结论。

首次只读观察器因部分旧容器没有 Health 字段而失败，见 [configuration-r1-failure.txt](../../management/testing/results/single-closeout-20261107-e5a85121/configuration-r1-failure.txt)；保留失败与原脚本，新 run `configuration-r2-2d5ca907` 改为读取可选字段后通过。此项是观察器修正，不是应用失败。初次索引取证 `git write-tree` 因索引锁被沙箱拒绝，未重试写索引，改用只读字节哈希。

## 实际业务配置（只读）

2026-11-07 15:29（Asia/Shanghai）的[配置摘要](../../management/testing/results/single-closeout-20261107-e5a85121/configuration-r2-2d5ca907/read-only-summary.json)：

| 项目 | 状态 |
| --- | --- |
| 常驻环境 | 单个 LiteLLM、管理前后端及四个存储服务均健康；入口为 `http://127.0.0.1:8002/admin/setup`，LiteLLM 为 `https://127.0.0.1:4000` |
| 初始化／企业组织 | `NOT_INITIALIZED`；首位管理员、根部门及初始化时间均不存在；不创建演示身份或代用户初始化 |
| 员工／部门／模型 | 用户、部门、模型、Provider、原生模型配置、凭据操作／当前绑定、费率修订及会话 Key 均为 0；未配置 |
| 许可 | 前次部署审计标记真实许可未配置；本轮未重读已保存秘密，也未验证当前许可有效性 |
| Provider 与 CNY | Provider 主机允许列表为空；币种参数为 CNY，但没有真实 Provider 配置或人民币费率依据，计价和结算未验证 |
| 原生新库 | Organization、Team、User、Key、模型、凭据、SpendLogs 均为 0；仅反映当前新项目数据库 |

只读查询在容器内使用既有本地认证、只读事务及固定计数列；不读取／输出保存的秘密。健康和空库不证明企业业务已配置，也不证明旧环境清空。

## 统计来源与旧系统退出

本次删除没有改变以下共用来源，因此不重复已通过功能验收：

- 日志仍来自 LiteLLM `/spend/logs/v2` 及原生 SpendLogs，适配层保留有界读取、当前权限和企业范围核对；不再依赖 fleet／PID 采集。
- 统计仍来自 `/organization/daily/activity/aggregated`，CSV 来自 `/organization/daily/activity/export`；原 CSV 安全与范围核验后返回原字节。企业日聚合不提供可靠历史部门归属、完整性水位、人民币结算或全部业务用量，继续显示未知／未接入。
- Tag writer 的崩溃／排空缺口仍仅保留证据和方案 C 提案，本轮不实施、不补建采集平台，不据原生表的零值认定无使用或统计完整。
- 旧 Key、UNKNOWN 原操作查询、到期及必要清理的代码保留；本轮新库旧凭据／操作为 0，不能推断保留的旧数据库、未决请求、凭据或历史记录已清空。未启动／查询旧库，未删库、删卷、撤销旧凭据或改写迁移。用户已解决的 failed/systemError 预算关闭问题不重开。

## 阻碍、未授权修复与下一步

- **本轮运行状态边界**：Redis 源码接线和隔离检查已完成，现有容器未重启／重建，新增环境引用尚未应用；前端提示也未重新打包到运行镜像。后续在允许维护常驻服务的窗口应用配置／受影响镜像，核对实际原生 Redis 连接；若再运行 Desktop，先核对届时 manifest 和实际 app-server 二进制。
- **实际配置／正式条件**：由管理员完成初始化和企业、部门、员工、模型配置，提供有效企业许可、实际 Provider 凭据及允许主机、可核实的 CNY 费率依据。目标机 HTTPS／域名／证书信任及适用发布门禁仍需按实际环境确认；本轮不发起付费模型调用。
- **未授权修复**：取消后预占释放可能影响单实例可用预算；managed 凭据 DELETE 缺口影响原生凭据实际删除和退出排空。两项保持记录、不实施，也不再次询问。不能因此宣称完整取消／凭据销毁已交付，其余工作不受其阻断。
- **已延期**：多实例部署、peer 发送失败、跨实例祖先竞争／缓存传播／恢复留在 [Issue #8](https://github.com/Linnanli/dasWork/issues/8)；搜索、多代理、Apps 仍留既有 Issues。后续验收只针对新应用的接线或实际配置变化，不自动重跑 MIG-01、原 12 组或未受影响基线。

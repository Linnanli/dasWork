# LiteLLM 历史文档索引

这里收录已结束的开发批次、设计快照和被替代的方案，记录各轮的环境、结果和未通过项。现存记录沿用原路径，退役的脚本和旧命令链接到固定 Git 提交。文中的“当前”对应记录当时的版本。

查现行规则请用[范围与文档入口](litellm-native-current-scope.md)，查已验与未验范围用[社区版执行计划](litellm-enterprise-license-free-execution-plan-20261127.md)，部署只用[单机部署手册](../../deployments/daswork/README.md)。

## 被替代的方案

- [A04 实施与验收矩阵](litellm-a04-implementation-plan.md)及[1.106.0 Runtime 裁剪 ADR](../adr/2026-11-08-litellm-runtime-simplification-proposal.md)：用于查旧任务号、日期补丁和逐请求 Hook 的决策与退出。
- [固定服务器部署布局](litellm-compose-deployment-layout.md)及[fleet 盘点合同](litellm-compose-fleet-inventory-contract.md)：旧拓扑和采集器的设计；多实例的恢复条件另见[延期计划](litellm-multi-instance-deferred-plan-20261107.md)。
- [洁净室实施计划](litellm-enterprise-clean-room-implementation-plan.md)、[行为一致性审查](litellm-enterprise-behavior-parity-execution-plan.md)及[配对实测记录](litellm-enterprise-behavior-parity-execution-20261114.md)：旧候选和镜像。找对应源码可从[迁移前的审查快照](https://github.com/Linnanli/dasWork/blob/751b04f2e2af8d3f0ebe9b14187a9acc4571a43b/docs/specs/litellm-enterprise-behavior-parity-execution-plan.md)进入；核对单轮结果仍以该轮记录的提交或镜像为准。

## 退役测试与取证

- [旧管理端测试指南](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md)记录各批次的镜像、命令和报告。当前执行入口见[管理端测试指南](../../management/testing/README.md)。
- [会话 Key 到期探针](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/probes/litellm-session-key-expiry.py)和[权限更新探针](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/probes/litellm-session-key-access-update.py)对应旧版 LiteLLM 1.106.0。项目现行合同见[社区版原生 API 合同](../../management/testing/native-source-contract/README.md#现行社区版合同)。
- [旧请求暂扣记录与源码入口](../../management/testing/history-hold-v2-20261110.md#真实原生首请求签名确认协议夹具)保留桌面侧旧协议的夹具与运行记录。[诊断启动](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/frontend/tests/e2e/ai-native-diagnostic-launch.spec.ts)和[按报告激活或回退](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/frontend/tests/e2e/ai-native-activation.spec.ts)保留在同一 Git 快照。

## 2026-10-30 设计快照

- [A04 页面与接口详细设计](litellm-a04-detailed-design-history-20261030.md)
- [LiteLLM A04 功能与接口映射](litellm-a04-feature-api-mapping-history-20261030.md)
- [LiteLLM 原生接入执行计划](litellm-a04-implementation-plan-history-20261030.md)
- [A04 实施合同清单](litellm-a04-t01-contract-checklist-history-20261030.md)
- [LiteLLM 企业及祖先部门额度设计](litellm-enterprise-budget-design-history-20261030.md)
- [Desktop 执行实例持有证明与当前业务准入 V1](litellm-execution-proof-v1-history-20261030.md)
- [LiteLLM 接入架构设计](litellm-integration-architecture-history-20261030.md)
- [LiteLLM 管理前端覆盖与字段合同](litellm-management-frontend-design-history-20261030.md)
- [LiteLLM 第二版当前分支范围](litellm-native-current-scope-history-20261030.md)
- [LiteLLM 原生接入性能优化设计](litellm-native-performance-design-history-20261030.md)

## 开发批次

下列 140 份开发记录按文件标注日期排列；保留失败轮次和各自证据，不把不同环境的局部结果合并为一次通过。

### 2026-10-21

- [LiteLLM 原生接入开发记录](litellm-a04-development-20261021.md)

### 2026-10-22

- [LiteLLM 原生接入开发记录](litellm-a04-development-20261022.md)

### 2026-10-23

- [LiteLLM 原生接入开发记录](litellm-a04-development-20261023.md)

### 2026-10-25

- [A04 开发记录](litellm-a04-development-20261025.md)

### 2026-10-26

- [LiteLLM A04 开发记录](litellm-a04-development-20261026.md)

### 2026-10-31

- [MIG-01 会话合同开发记录](litellm-mig01-development-20261031.md)
- [MIG-02 新会话 Hook 开发记录](litellm-mig02-development-20261031.md)
- [MIG-03 Main 与全部入口迁移记录](litellm-mig03-development-20261031.md)
- [MIG-04 授权同步与安全撤销开发记录](litellm-mig04-development-20261031.md)
- [MIG-05 凭据直接保存与当前模型关联开发记录](litellm-mig05-development-20261031.md)
- [MIG-06 当前模型配置与价格开发记录](litellm-mig06-development-20261031.md)
- [MIG-06 当前有效费用查询与展示](litellm-mig06-effective-cost-development-20261031.md)
- [MIG-06 非 token 费项与连续执行验证](litellm-mig06-fee-branches-development-20261031.md)
- [MIG-06 原生费用与日期能力补充记录](litellm-mig06-native-cost-development-20261031.md)
- [MIG-07 管理员基础检查命令开发记录](litellm-mig07-check-command-development-20261031.md)
- [MIG-07 当前配置资格查询开发记录](litellm-mig07-current-qualification-development-20261031.md)
- [MIG-07 原生基础检查适配开发记录](litellm-mig07-health-foundation-development-20261031.md)

### 2026-11-01

- [MIG-04 调岗预算归属与恢复阻碍记录](litellm-mig04-budget-attribution-development-20261101.md)
- [MIG-04 目标 Team 模型不相交调岗开发记录](litellm-mig04-disjoint-team-development-20261101.md)
- [MIG-04 双客户端调岗、部分失败与人工重试验收记录](litellm-mig04-multiclient-reconciliation-development-20261101.md)
- [MIG-04 同会话 Key 授权更新实测与调岗冲突](litellm-mig04-native-session-update-development-20261101.md)
- [MIG-04 普通调岗与新 Team 成员准备开发记录](litellm-mig04-transfer-membership-development-20261101.md)
- [MIG-04 未知回执与最新授权排序验收记录](litellm-mig04-unknown-result-development-20261101.md)
- [MIG-07 当前配置启用后端与资格生产端](litellm-mig07-current-enable-development-20261101.md)
- [MIG-07 当前配置启用页面](litellm-mig07-current-enable-ui-development-20261101.md)
- [MIG-07 当前配置权限路由开发记录](litellm-mig07-current-routes-development-20261101.md)
- [MIG-07 员工当前模型目录、选择及启动](litellm-mig07-desktop-catalog-development-20261101.md)
- [MIG-08 凭据手动删除后端](litellm-mig08-credential-delete-development-20261101.md)
- [MIG-08 手动删除管理页面及本机闭环](litellm-mig08-deletion-ui-development-20261101.md)
- [MIG-08 模型手动删除后端](litellm-mig08-model-delete-development-20261101.md)
- [MIG-09 基础指标与趋势页面增量](litellm-mig09-basic-trends-development-20261101.md)
- [MIG-09 调额完成与实际恢复增量](litellm-mig09-budget-completion-development-20261101.md)
- [MIG-09 企业、员工及三级部门预算实测增量](litellm-mig09-budget-matrix-development-20261101.md)
- [MIG-09 部门日期统计增量](litellm-mig09-department-usage-development-20261101.md)
- [MIG-09 当前日志筛选下的部署分组](litellm-mig09-log-deployments-development-20261101.md)
- [MIG-09 企业缓存 token 与原生分组增量](litellm-mig09-statistics-groups-development-20261101.md)
- [MIG-10 原生 CSV 开发增量](litellm-mig10-native-csv-development-20261101.md)
- [MIG-10 独立原生日志开发增量](litellm-mig10-native-logs-development-20261101.md)
- [MIG-11 桌面旧编排退出开发记录](litellm-mig11-desktop-legacy-retirement-development-20261101.md)
- [MIG-11 延期诊断入口与旧工作者收口增量](litellm-mig11-diagnostic-retirement-development-20261101.md)
- [MIG-11 旧执行写入口退出增量](litellm-mig11-execution-entry-retirement-development-20261101.md)
- [MIG-11 旧模型命令及工作者退出增量](litellm-mig11-legacy-consumers-development-20261101.md)
- [MIG-12 真实企业会话入口与自动旧诊断退出](litellm-mig12-desktop-session-entry-development-20261101.md)
- [MIG-07 Provider 启用与 MIG-12 原生会话整链增量](litellm-mig12-native-session-chain-development-20261101.md)
- [MIG-12 会话失效与失败清理验收增量](litellm-mig12-session-faults-development-20261101.md)

### 2026-11-02

- [MIG-04 授权表与会话同步刷新闭环](litellm-mig04-grant-refresh-development-20261102.md)
- [MIG-04 Desktop 模型目录显式刷新](litellm-mig04-model-catalog-refresh-development-20261102.md)
- [MIG-04 原 Key 收窄后最终迁移失败与恢复](litellm-mig04-restricted-transfer-development-20261102.md)
- [MIG-04 安全撤销与重置密码页面闭环](litellm-mig04-security-revocation-development-20261102.md)
- [MIG-09 原生金额兼容与统一展示开发记录](litellm-mig09-amount-compatibility-development-20261102.md)
- [MIG-09 原生重置任务及迟到费用受控月界联验](litellm-mig09-budget-cycle-development-20261102.md)
- [MIG-09 调额对象合同修复及原生故障、重启、并发联验](litellm-mig09-budget-recovery-development-20261102.md)
- [MIG-09 整体服务日历受控跨月及预算表单联验](litellm-mig09-calendar-development-20261102.md)
- [MIG-09 实际每日 writer、私有统计入口与金额兼容问题](litellm-mig09-day-boundary-development-20261102.md)
- [MIG-09 独立历史日志入口增量](litellm-mig09-history-entry-development-20261102.md)
- [MIG-09 实际 Desktop 推理的原生日志 writer 联验](litellm-mig09-log-writer-development-20261102.md)
- [MIG-09 人员详情的原生日志入口](litellm-mig09-person-logs-development-20261102.md)
- [MIG-09 受权直属部门历史日志开发记录](litellm-mig09-scoped-history-development-20261102.md)
- [MIG-10 实际 writer 与原生 CSV 下载增量](litellm-mig10-writer-csv-development-20261102.md)
- [MIG-11 凭据旧写编排退出](litellm-mig11-credential-write-retirement-development-20261102.md)
- [MIG-11 模型旧写生产者退出](litellm-mig11-model-write-retirement-development-20261102.md)

### 2026-11-03

- [MIG-11 旧 turn 激活与候选凭据接纳写生产者退出](litellm-mig11-activation-write-retirement-development-20261103.md)
- [MIG-11 旧准入准备退出](litellm-mig11-admission-preparation-retirement-development-20261103.md)
- [MIG-11 旧逐请求来源回调退出](litellm-mig11-admission-scope-retirement-development-20261103.md)
- [MIG-11 原任务 Key 与租约写生产者退出](litellm-mig11-execution-key-write-retirement-development-20261103.md)
- [MIG-11 V1 旧请求写生产者退出](litellm-mig11-hold-write-retirement-development-20261103.md)
- [MIG-11 原生部署实际启动增量](litellm-mig11-native-deployment-start-development-20261103.md)
- [MIG-11 企业后端原生部署接线增量](litellm-mig11-native-deployment-wiring-development-20261103.md)
- [MIG-11 旧凭据续期准备与候选 Key 写生产者退出](litellm-mig11-replacement-write-retirement-development-20261103.md)
- [MIG-11 V2 旧请求写生产者退出](litellm-mig11-request-write-retirement-development-20261103.md)
- [MIG-11 旧任务/代际写生产者与额外限额初始化退出](litellm-mig11-task-write-retirement-development-20261103.md)
- [MIG-03/12 原生命令审批、拒绝及恢复联验](litellm-mig12-command-tools-development-20261103.md)
- [MIG-12 当前会话 Git 流式取消与进程中断增量](litellm-mig12-git-faults-development-20261103.md)
- [MIG-12 当前会话 Git 取消边界：历史查询失败记录](litellm-mig12-git-races-development-20261103.md)
- [MIG-12 当前原生会话链的 Git 生成与原结果恢复](litellm-mig12-git-session-development-20261103.md)
- [MIG-03/12 原 turn 引导及 Goal 读取联验](litellm-mig12-goal-steer-development-20261103.md)
- [MIG-03/12 宿主终端读取及归属修复](litellm-mig12-host-tools-development-20261103.md)
- [MIG-03/12 超过 300 秒的实际执行及排队续聊](litellm-mig12-long-queue-development-20261103.md)
- [MIG-03/12 严格 TLS、Goal/steer、压缩及通用 Electron 夹具接续](litellm-mig12-runtime-validation-development-20261103.md)

### 2026-11-04

- [L15 默认与当前模型启用并发实际联验](litellm-l15-default-concurrency-development-20261104.md)
- [L16 凭据更新、停用与所选恢复](litellm-l16-provider-recovery-development-20261104.md)
- [MIG-08 实际删除竞态与未知回执增量](litellm-mig08-deletion-concurrency-development-20261104.md)
- [MIG-09 跨 Java worker 的真实迟到成功 ACK](litellm-mig09-late-ack-development-20261104.md)
- [MIG-09 原生预算进程崩溃联验增量](litellm-mig09-native-crash-development-20261104.md)
- [MIG-09 跨 Java worker 在途租约联验](litellm-mig09-worker-lease-development-20261104.md)
- [MIG-11 生产 Dockerfile 构建验证](litellm-mig11-production-build-development-20261104.md)
- [LiteLLM 生产 profile 正常会话联验](litellm-mig11-profile-session-development-20261104.md)
- [LiteLLM 生产 profile 网关身份接线](litellm-mig11-profile-wiring-development-20261104.md)
- [MIG-12 当前单元基线与图片读取测试](litellm-mig12-baseline-stability-development-20261104.md)
- [LiteLLM 当前企业会话手动 MCP 联验](litellm-mig12-mcp-tools-development-20261104.md)
- [原生认证与请求阶段关联增量](litellm-native-auth-correlation-development-20261104.md)
- [原生认证助手 HTTP 400 诊断增量](litellm-native-auth-diagnostics-development-20261104.md)
- [LiteLLM 冷重启历史读取与续聊联验](litellm-native-cold-desktop-development-20261104.md)
- [LiteLLM 原生连接初始化及认证助手接续记录](litellm-native-initialize-development-20261104.md)
- [双 Native 与共享 Redis 缓存联验增量](litellm-native-multi-cache-development-20261104.md)
- [LiteLLM 双对话 Stop 隔离接续](litellm-native-stop-isolation-development-20261104.md)

### 2026-11-05

- [当前原生预算恢复接续](litellm-budget-resume-current-development-20261105.md)
- [LiteLLM 接续核对与预算收口诊断](litellm-continuation-development-20261105.md)
- [LiteLLM 本机旧存量与保留责任核对](litellm-legacy-stock-current-development-20261105.md)
- [LiteLLM 人员来源与生产构建接续](litellm-person-source-and-build-development-20261105.md)
- [LiteLLM 生产镜像 enterprise-native 业务联验](litellm-production-native-images-development-20261105.md)
- [LiteLLM 共享额度并发与预占释放接续](litellm-shared-quota-concurrency-development-20261105.md)
- [LiteLLM 原生 writer 分支验证](litellm-writer-branches-development-20261105.md)
- [LiteLLM 日志写入与 Tag writer 协调接续](litellm-writer-pipeline-development-20261105.md)
- [LiteLLM 独立 writer 进程与调度接续](litellm-writer-processes-development-20261105.md)

### 2026-11-06

- [HiMarket 停用后的最小启动与登录隔离](litellm-after-himarket-stop-development-20261106.md)
- [准备阶段隔离及原祖先预算续验](litellm-ancestor-after-prepare-isolation-development-20261106.md)
- [原 thread 续发最小隔离诊断](litellm-ancestor-turn-start-isolation-development-20261106.md)
- [Docker 4GiB 后的启动、登录和祖先预算续验](litellm-docker4g-startup-login-development-20261106.md)
- [Java 启动排障：Docker 父级 CPU 配额核对](litellm-guest-ancestor-quota-development-20261106.md)
- [助手根因诊断与 Java 调度等待](litellm-helper-root-cause-scheduling-development-20261106.md)
- [Java 启动阻塞的宿主资源分层诊断](litellm-host-resource-attribution-development-20261106.md)
- [LiteLLM Java 类加载与调度诊断](litellm-java-classload-scheduler-development-20261106.md)
- [Java 启动 CPU 热点与解包对照](litellm-java-cpu-hotspot-development-20261106.md)
- [Java 解包启动修复及原祖先场景续验](litellm-java-extracted-startup-ancestor-development-20261106.md)
- [LiteLLM Java 隔离诊断及祖先预算续验](litellm-java-startup-isolation-and-ancestor-development-20261106.md)
- [LiteLLM 同步启动诊断与祖先场景续验](litellm-java-startup-profile-and-ancestor-development-20261106.md)
- [LiteLLM Java 启动调度延迟定位](litellm-java-startup-scheduling-delay-development-20261106.md)
- [独立日志上海午夜、迟到及分页验证](litellm-log-shanghai-boundary-development-20261106.md)
- [LiteLLM 兄弟部门祖先预算恢复环境后联验](litellm-multi-ancestor-race-acceptance-development-20261106.md)
- [LiteLLM 兄弟部门共享祖先预算竞争接线](litellm-multi-ancestor-race-development-20261106.md)
- [LiteLLM 祖先预算联验与完整产物核对](litellm-multi-ancestor-race-qualified-development-20261106.md)
- [双 Native 模型撤权与恢复](litellm-multi-permission-development-20261106.md)
- [LiteLLM 双节点预算预留竞争验收](litellm-multi-reservation-race-development-20261106.md)
- [双 Native、双客户端 Key 普通编辑及导入调岗](litellm-multi-transfer-development-20261106.md)
- [双 Native、双客户端调岗部分失败及人工恢复](litellm-multi-transfer-partial-development-20261106.md)
- [双 Native 双客户端 UNKNOWN 原结果核对及明确恢复](litellm-multi-transfer-unknown-development-20261106.md)
- [双 Native 双有效客户端纯撤权、零授权及恢复](litellm-multi-two-key-permissions-development-20261106.md)
- [LiteLLM 双员工共享部门预算验收](litellm-multi-two-user-budget-development-20261106.md)
- [LiteLLM 双员工上游失败与预算恢复验收](litellm-multi-two-user-failure-development-20261106.md)
- [双 Native 零授权与恢复](litellm-multi-zero-grants-development-20261106.md)
- [LiteLLM 组织初始化最小隔离诊断](litellm-organization-provision-isolation-development-20261106.md)
- [LiteLLM 第二员工登录隔离诊断](litellm-peer-login-isolation-development-20261106.md)
- [LiteLLM 生产镜像预算拒绝与原会话恢复](litellm-production-budget-recovery-development-20261106.md)
- [生产镜像注销清理故障与恢复](litellm-production-logout-recovery-development-20261106.md)
- [生产镜像注销后的实际会话拒绝](litellm-production-logout-rejection-development-20261106.md)
- [LiteLLM 生产镜像会话检查故障与原会话恢复](litellm-production-session-recovery-development-20261106.md)
- [LiteLLM writer 排空后崩溃核对](litellm-writer-crash-development-20261106.md)
- [LiteLLM writer Redis 故障与恢复核对](litellm-writer-redis-recovery-development-20261106.md)
- [LiteLLM 真实 writer 部门树历史验收](litellm-writer-tree-history-development-20261106.md)

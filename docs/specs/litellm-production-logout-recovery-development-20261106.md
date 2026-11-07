# 生产镜像注销清理故障与恢复（2026-11-06）

当前结论：本批仅补隔离测试及文档。第 3 轮 `a6d4720e` 同次完整退出 0，同轮只读复核通过：实际生产前后端镜像、单 Native 下，删除入口真实返回 503 后，Desktop 已签出、Java 原会话撤销、原 Key 保留为 PENDING；恢复入口后由既有 worker 清理同一 Key 至 CONFIRMED。前两轮失败及全部原始证据保留。正式验收、完整故障矩阵及 LiteLLM 全包仍未完成。

## 开发交付与职责

新增显式 `LOGOUT_RECOVERY` 测试分支，必须使用封存生产镜像。复用正常 Desktop 登录、app-server 推理、账户注销和既有清理 worker；测试只在注销后增加观察窗口，并为独占 Native 的 `/key/delete` 复用现有 503 故障边界。未新增生产接口、重试服务、持久化状态或模型客户端，未改变业务规则。

Main 负责本机账户退出；Java 负责原会话撤销与清理关联，原有 worker 在原到期范围内重试；Native 负责原 Key 删除。只读 SQL 保存原会话、Key 脱敏指纹、各自原期限和必要关联状态，不保存 Key 明文。故障入口仅对本轮 TLS 目录及显式场景开放。

此次会话 Key 清理与尚未获授权的 managed 凭据 DELETE 白名单问题是两条独立路径；本批通过不能代替后者验收。用户已解决的 failed/systemError 关闭问题不重开、不修改。

## 源码、构建与环境

| 项目 | 本轮条件 |
| --- | --- |
| 生产后端 | `sha256:04eef48257d443c17a452ecbdae880f375e67302da8e7af43406caa2a0cddc6c` |
| 生产前端 | `sha256:809ca757b0eafe22efc8aac180fb1801e7c68b5f420fc73ba1cb94d4551cd4fc` |
| 镜像内 jar | `cd08794cee96c88535ec6febf702394a89b3514239389b2e1dba46de2988848c` |
| Native 镜像 | `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53` |
| app-server | 实际二进制与 manifest 核对：`codex-cli 0.158.0-alpha.2.1`，SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e` |
| 运行环境 | 实际生产 Compose/profile，OpenSSL 3.6.2 严格 TLS，模拟企业许可、本地合成上游与价格；零付费调用 |

复用[前批原 Dockerfile 完整构建](litellm-shared-quota-concurrency-development-20261105.md)的固定镜像，禁止本轮重建或拉取。第 3 轮初次及既有价格步骤重启后，镜像内 jar、68 个前端文件与实际挂载/安装条件均核对通过。1912 份源码、569 份宿主构建/缓存产物运行期间哈希不变。第 2、3 轮输入及产物完全相同，未因失败调整业务时限或断言。

测试类型检查、所改 TypeScript 的 oxlint、Python AST 及差异检查通过。第二轮静态检查曾错误使用不存在的 `tsconfig.tests.json`，原 TS5058 日志保留，按项目 `tests/tsconfig.json` 修正命令后通过；这不是源码错误，也未重跑已通过的 Desktop 完整基线。

## 本机验收

| 独立轮次 | 结果与限制 |
| --- | --- |
| 第 1 轮 `7c41b9e2` | 246.22 秒退出 1。新场景漏入测试故障边界启用名单，未建立预期删除 503，失败码观察超时；不认定业务故障或恢复通过。205 份证据独立封存后仅修测试开关。 |
| 第 2 轮 `4e98a2cd` | 349.54 秒退出 1。准备阶段组织主体仍为 PLANNED，未达 VERIFIED；未进入 Desktop 推理/注销故障场景。两个客户端关联收口断言也失败。同期一分钟平均负载峰值 279.825，但具体因果未证实；只读 CPU/容器观测保留，未停止其他进程。203 份证据独立封存。 |
| 第 3 轮 `a6d4720e` | 负载回落后同输入独立重试，335.51 秒退出 0。原始 JUnit 一项通过并保留相同字节备份；同轮只读复核通过，不与前两轮或前批通过拼接。 |

第 3 轮同次结果：

| 操作 | 实际结果 |
| --- | --- |
| 正常登录与推理 | 实际 Desktop、锁定 app-server、Native 合成上游完成一回合；原 thread `01a1adc6-9b9e-74d2-af7a-a0a781e6ad73`，turn `01a1adc6-a33e-72e1-ab93-5032218ec660` completed。 |
| 删除入口故障下注销 | 实际 `/key/delete` 503 标记 1 次；Main 状态 signed-out，用户及期限清空。Java 原会话 revoked_at 非空，原关联 PENDING，分类 `NATIVE_RESULT_UNKNOWN`，尝试次数 1，存在后续重试时间；Native 原 Key 仍在、原期限未延长。 |
| 恢复原删除入口 | 不触发新模型请求或重新登录，不替换 Key；既有 worker 约 29.820 秒后完成同一关联 CONFIRMED，原 Key 消失，失败码及重试时间清空，尝试次数 0→1→2。 |
| 期限及归属 | Java ref/认证版本/issued_at/原 24 小时 expires_at、Native 指纹/原期限保持；PENDING 时 Native 原记录全部所选字段与故障前相同，包括归属、Tags、模型权限。Java 与 Native 不要求精确同刻到期。 |
| 推理与进程 | 故障前、PENDING、CONFIRMED 三阶段模型调用计数相同；三服务身份、镜像和 PID 保持。未执行注销后的模型拒绝探针，不把签出及会话撤销冒充已实际验证 Hook 拒绝。 |
| 清理与保护 | 本轮容器、网络、卷无遗留，两份观察到的专属命名卷消失；原 28 个容器、其中 8 个运行容器的身份、镜像、状态、PID、端口保持。测试客户端和 app-server 已退出。 |

第 3 轮 332.51 秒出现一次辅助 `OWNED_MOUNT_INVENTORY` 观察退出 1，原日志保留；不宣称所有辅助探针均成功。两次产物核对、业务 proof/JUnit、最终独立资源清理核对均通过，以上通过只限这些可核实结果。

前批真实 writer 部门树历史清单 SHA256 `45c97858d373ffaf44bd6c8ece08a53fcd907a4495ed9987870b3fbd5e4e0196` 及 446 份文件核对一致。本批没有修改任何前批失败或测试资源。

## 生产双节点入口与正式阻碍

本批只读确认当前 `NativeDirectIngress` 的 `DOCKER_PUBLISHED_SINGLE_WORKER_V1` 合同明确要求一个 host、一个 service、expectedReplicas 为 1。未启动生产双 worker 测试，也未把双节点测试网关伪登记成单 worker。已有双 Native/共享 Redis 的测试 jar 轮次及生产单 Native 轮次各自有效，不能拼成生产多节点整链通过。

生产多节点仍需先确认真实拓扑、route 到 worker 的可信归属及相应入口合同，相关合同变更另需明确授权；本批只记录具体边界，不修改部署安全规则。正式 host/PID/入口、旧 Key、UNKNOWN、CSV 及清理责任未全量证明，未证明存量排空前继续保留旧读取和必要清理。

完整人员聚合及可信历史维度仍缺来源；取消预占、writer after-drain 崩溃恢复、managed 凭据 DELETE 的未授权修复保持暂停。原现场助手 HTTP 400 具体触发、真实企业许可、国内供应商 CNY/适用费项及发布门禁未完成。未提交、共享切换、发布安装或重启用户应用。

## 证据入口

- [本批 README](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/README.md)
- [第一轮失败封存](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/round1-review.json)与[第二轮失败封存](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/round2-review.json)
- [第三轮原始日志](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/native_profile/native-round3.log)、[原始 JUnit](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/native_profile/native-round3/junit.xml)及[同轮只读复核](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/round3-readonly-verification.json)
- [生产单 worker 源码边界](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/production-multi-ingress-boundary.json)
- [最终验收](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/final-acceptance.json)及[完整证据清单](../../management/testing/results/litellm-production-logout-recovery-20261106-evidence/evidence-manifest.json)

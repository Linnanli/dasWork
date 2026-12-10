# LiteLLM 本机旧存量与保留责任核对（2026-11-05）

执行日期：2026-11-05；文档核对收口：2026-11-06（上海）。原始轮次日期和证据路径保持。

当前结论：已补当前本机 host/入口、原 12 个候选容器，以及三个已停止 PostgreSQL 数据卷的隔离只读观测。第 1 轮 `88d16d12` 耗时 40.40 秒、退出 0，原卷 4556 个常规文件内容哈希保持，副本已删除。仅一个旧网关验证库的原生 Key 表实测为 0 行；其他目标关系缺失，不能据此认定旧 Key、UNKNOWN 或 CSV 存量为零。退出门禁继续关闭，旧读取、原期限和必要清理保留。

本批接续[退出方案](litellm-legacy-exit-plan-20261030.md)和[前批本机清单](litellm-continuation-development-20261105.md)，不重做 MIG-01、不启动旧服务、不访问其他主机、不执行共享切换。前批所有失败、日期和证据保持。旧预算关闭已解决，不重开；其他待授权修复没有实施。

## 开发交付与方法

- 新增[一次性观测脚本](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/runners/observe-offline-stock.py)及[独立结果复核](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/runners/verify-offline-stock.py)，只服务本批证据，不增加产品接口、表、后台任务或采集链。
- 每个来源均按实际容器 ID、仓库工作目录、镜像 ID 和挂载关系确认；开始前核对原服务停止，且该卷没有运行中的使用者。原卷只读挂载，常规文件逐一 SHA 后复制到本轮标签临时卷，副本启动前再次逐文件核对一致；来源含符号链接时拒绝复制。
- 副本使用原 PostgreSQL 镜像，`network=none`、无端口、原 HBA 保持、默认只读，SQL 另显式使用 `BEGIN READ ONLY`。只选表结构、数量、状态分组和期限数量，不选 Key、密码、token、CSV 内容或人员明细，不使用原数据库密码、个人登录或应用认证配置。
- PostgreSQL 启动恢复仅发生在临时副本。原卷后续再次 SHA 核对，原服务没有启动；本轮副本、辅助容器及临时卷均按标签核对后删除。没有调用 claim/reconcile/revoke、修改业务记录、清理旧数据或生成新的迁移。

## 本机验收与范围

[原始轮次](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/round1/run-meta.json)和[独立复核](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/round1-acceptance.json)分别保留执行与结论。三个数据卷共约 180.6 MiB，六个可连接非模板数据库均查询 public 下的 `enterprise_ai_*` 和 `LiteLLM_VerificationToken` 目标关系。

| 实际来源容器 | 本次实际观测 | 允许得出的结论 |
| --- | --- | --- |
| `dascowork-ai-gateway-validation-postgres-1` | `gateway_validation.public.LiteLLM_VerificationToken` 存在，0 行；该库的目标 Java 企业关系及 postgres 库目标关系未发现 | 仅该冻结副本、该 Key 表数量为 0；不是全部旧 Key 排空证明 |
| `dascowork-enterprise-postgres-1` | `dascowork_enterprise` 及 postgres 的 public 下未发现目标关系 | 无法观察原关联 Key、UNKNOWN 和 CSV，不能记零，也未证明这是现行部署的实际业务库 |
| `dascowork-management-postgres-1` | `dascowork` 及 postgres 的 public 下未发现目标关系 | 同上；不能按容器名称或当前源码推断该旧库已应用现行迁移 |

来源原卷分别为 `dascowork-ai-gateway-validation_gateway-validation-pg`、`dascowork-enterprise_enterprise-postgres-data`、`dascowork-management_postgres-data`。实际身份、镜像、版本、文件数、原卷前后 SHA、临时副本 PID 和执行 SQL 均见逐轮文件；没有把副本 PID 写成旧生产进程。

[当前容器核对](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/legacy-candidates-current.json)确认前批 12 个旧候选仍为 exited、Engine PID 0、镜像未变。它们的实际入口程序及参数摘要保存在本轮 `docker-before.json`；不暴露完整可能带敏感参数的命令。Docker Engine 的 Linux VM PID 与 macOS PID 分开标注，不声称已完成 OS 独立进程证明或全部辅助入口盘点。

macOS 首次 `ps` 被工具沙箱拒绝，保留[失败分类](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/macos-process-attempt1-failure.json)；经现有权限流程只读补查退出 0，未发现所选程序名与仓库路径同时关联的进程，见[观测结果](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/macos-process-observation.json)。筛选结果为空不等于本机所有应用、后台入口或正式部署都不存在。

## 必须保留的责任

以下按当前源码核对职责，未实际触发这些可能写状态或删除原生对象的方法。方法行号和完整文件 SHA 见[责任来源](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/retained-responsibility-sources.json)。

| 对象 | 现有权威负责层 | 解除保留前仍需证明 |
| --- | --- | --- |
| 旧任务 Key、交付及未知签发 | `NativeCredentialCleanupWorker` → `NativeCredentialCleanupStore` → `GatewayCredentialService`；按原关联观察、保留未知及必要精确清理 | 实际业务库关联、原生 Key、待清理状态及负责 Runtime 均已核对；不能用一个空原生表替代关联核对 |
| 当前会话 Key 安全撤销 | `NativeSessionKeyCleanupService` / Repository；分别核对会话与原生期限、原授权 writer 和清理 claim | 它仍是当前功能，不能随旧任务链退出；原 Key/期限及恢复检查继续保留 |
| 诊断 Key 的未知删除 | `NativeModelCheckKeyCleanupWorker` / Journal；原 ACK、fingerprint、期限和原 claim 共同约束 | 未知不重发；不能按别的对象查询成功或当前列表为空宣告原删除确认 |
| UNKNOWN operation、原写入回执 | `AiOperationService` 受权 get/list、原生写入协调器及各对象原结果处理器 | 完整实际库/Runtime 范围及原发送事实已核对；保持原记录，不伪造成功、不重放秘密 |
| V1 CSV | `NativeUsageExportController` 保留原 GET/下载，`NativeUsageExportService` 检查原 owner/session/scope/期限/SHA 并按既有规则清理过期数据 | 实际 `enterprise_ai_usage_export` 行数、存储和清理责任归零；缺表不是零。V1 新建已返回 410；V2 原生 CSV 继续独立交付 |

正式 host/环境/入口清单和核对负责人尚未确认，已向用户询问现有清单位置。仓库已有 fleet/census 工具要求可信 manifest/host binding 等输入，本批没有伪造输入、修改旧标签或将普通 Docker inspect 包装为正式 fleet 完整性证明。

## 保全、正式验收与下一步

原 28 个容器（8 个运行）的身份、镜像、状态、PID 和端口保持；本轮所有临时副本已清理，原卷文件内容不变，见[资源保全](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/round1/preservation.json)。已有 Git 文件、索引及旧测试资源的保全、AST/链接/差异检查见[最终结论](../../management/testing/results/litellm-legacy-stock-current-20261105-evidence/final-acceptance.json)。没有提交、发布或重跑未受影响的应用完整基线。

生产前后端原 Dockerfile 的完整构建、两份实际镜像的 enterprise-native 正常聊天/注销已有[独立通过记录](litellm-production-native-images-development-20261105.md)；退出方案中更早的外部下载失败仅保留原批次，不能继续作为当前构建结论。该通过与本批离线库观测也不能合并为正式存量排空。

正式验收未执行，零模型/付费调用。后续需要真实部署范围、实际业务库及原生 Runtime 的可信对应关系，补齐各范围旧关联、UNKNOWN、CSV 和必要清理责任，再决定是否退出专用读取/处理器；在此之前全部保留。完整统计来源、上海日界、CNY、许可、正式拓扑、完整故障矩阵及发布门禁继续开放。

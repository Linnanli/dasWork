# MIG-09 调额完成与实际恢复增量

日期：2026-11-01。依据[已确认调额边界](litellm-integration-business-logic-review-20261028.md#64-调额完成与缓存边界2026-11-01-已确认)。本轮已修复确认写入后持续占用的问题；选定本机实际预算整组通过。完整 MIG-09、MIG-04、集成目标及正式验收仍未完成。当前任务以[实施计划](litellm-a04-implementation-plan.md)为准。

| 阶段 | 本轮结论 |
| --- | --- |
| 开发交付 | 原生写入回执已知、原发送结束、当前回读匹配原意图及原 Budget/周期/消费保持约束后，复用 `SUCCEEDED` 结束占用；保留未知原结果核对和并发保护。页面移除调额缓存字段及说明，成功仅“额度已更新”。 |
| 本机验收 | 分层检查通过；另一次真实 Java/LiteLLM/Hook/两个 Electron/固定 app-server 同次通过选定预算整组，三次调额均 `SUCCEEDED`，下调拒绝零上游、明确上调后桌面新请求恢复。详见下面的范围及材料。 |
| 正式验收 | 未执行。企业许可、上游及价格为明确测试夹具，单原生进程；正式许可、真实人民币费用、适用多实例/Redis 和完整预算矩阵未通过。 |

原[三轮预算失败报告](litellm-mig04-budget-attribution-development-20261101.md)、[机器结果及原材料](../../management/testing/results/litellm-mig04-budget-attribution-20261101.json)保持原结论。本轮是后续修复与新测试，不能改写前批失败或拼接成此前整组通过。

## 实现及复杂度

- `NativeBudgetAdjustmentHandler` 在原回执已知且原约束回读匹配时返回既有 `SUCCEEDED`。原回执只在原生发送调用成功返回后保存；缺失回执、读取失败或不匹配仍为 `UNKNOWN`。不以读到相同额度代替原发送完成证据。
- 复用 `NativeBudgetIntentRepository` 和 `AiOperationService` 两处既有占用判断；终态自然释放，不删除未知占用规则。权限、版本、命令去重、租约和短事务保护保持，原生 I/O 继续在 PG 事务外。
- 已完成操作遇到迟到的排队核对，直接保留成功结果，不再读取后来额度；完成提交仍受既有版本/租约约束。旧操作不写后来控制指针。此前仅因缓存未知而待恢复的已确认写入，可通过原编号核对收口；未批量改写历史状态。
- 预算预览移除 `CACHE_ACK_UNAVAILABLE` 警告；预算卡、编辑及进度移除缓存展示和解释。本期不建设缓存弹窗、帮助、详情、同步进度或倒计时。原接口兼容字段仍可为 `UNKNOWN`；缓存 token 统计未变。

生产差异只有两个 Java 类和四个预算页面文件；另修改三个测试文件。没有新增接口、表、后台任务、账本或模型客户端；没有修改 SQL、Desktop 运行时代码、原生策略或受保护 app-server。缓存清除和广播仍由原生实体更新端点负责，不清预算 counters 或全缓存。

## 分层验证

| 检查 | 实际结果与边界 |
| --- | --- |
| 第一轮后端 | 24 单元和 21 查询 IT 通过；33 调额 IT 中一项新增断言失败：`BigDecimal` 的 `200` 与 `200.000000000000000000` 数值相同、小数位不同。首轮退出 1，原 XML 和日志保留。 |
| 第二轮后端 | 将金额断言改为 `compareTo`，仅重跑受影响的 33 调额 IT，全通过，构建退出 0。没有把未重跑的旧 target 报告计入本轮。 |
| 调额 IT 覆盖 | 实际 PG/命令/outbox，明确模拟原生 API；覆盖企业/部门/员工连续明确调额、回执丢失即使金额匹配也不完成、发送未结束继续占用、读取恢复、原编号不重发、旧缓存原因恢复收口、旧回执重放和迟到核对不影响新操作。该层不代表真实原生网络故障已验。 |
| 前端 | 测试类型、lint、生产构建通过；25 预算单元通过。最终两个修改的测试文件 lint、类型及原生会话测试格式检查通过。一次 `pnpm` 启动无输出被终止，改用已安装的本地检查工具后通过，过程保留。 |
| 浏览器 | 13 项通过：7 个调额响应夹具、2 个真实业务后端查询/权限场景、4 个读取响应夹具。覆盖成功仅“额度已更新”、缓存未知不展示且能再次明确调额、版本冲突重新确认、未知仅查原编号、权限丢失和迟到响应。调额交互夹具不冒充实际原生调额整链。 |

后端第一轮运行 `./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify`，指定 `NativeBudgetManagementContractsTest,AiOperationWorkerTest` 以及 `NativeBudgetAdjustmentIT,NativeBudgetQueryIT`；第二轮只指定 `NativeBudgetAdjustmentIT`。完整参数、环境和退出码保存在[本轮材料](../../management/testing/results/litellm-mig09-budget-completion-20261101-evidence/backend-round-2-command.json)。本轮无 Desktop 生产代码改动，使用已有产物，未重建或重复其全量基线；Desktop 产物摘要在实际运行后归档，各文件修改时间均早于该轮，不将其记为本轮启动前摘要。Java JAR 与管理前端的 63 个产物文件前后复核一致。

## 同次实际预算场景

固定镜像 `daswork/litellm-native-policy:mig04-disjoint-team-20261101-cqv54187`，完整镜像 ID `sha256:73cabae0c6144b2fef98302977d56464721ab8568e4a8225cc6c203ef9c8328b`；core 1.106.0、enterprise 0.1.76、源码提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。夹具每轮核对镜像身份、安装包及策略源码摘要。使用 `codex-cli 0.158.0-alpha.2.1`，二进制 SHA-256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。

实际命令运行 `tests/e2e/desktop-native-session.spec.ts`，显式开启 SESSION、ACCESS、BUDGET，关闭 FAULTS。默认时长 86400 秒；没有续期、绝对到期补丁或替换 Key。[完整命令](../../management/testing/results/litellm-mig09-budget-completion-20261101-evidence/actual-round-1-command.json)和[原始证明](../../management/testing/results/litellm-mig09-budget-completion-20261101-evidence/actual-round-1-proof.json)单独归档。此模式提前结束于预算场景，不声称同轮完成全部授权故障组。

1. 真实员工登录交付原生 Key，Renderer 经 Main、固定 app-server、LiteLLM 原生认证和 Hook 收到回答；旧执行链无新写入。
2. 暂缓一个已发送上游请求的响应，在其返回前调岗。两个有效客户端的原会话、Key、原期限保持，完整新 Team/Tags 生效；延后费用仍写原 Team/祖先 Tags，新请求记新路径。没有通过改 SQL 消费计数制造结果。
3. 下调旧部门至 `0.000000001`，完成为 `SUCCEEDED`；新部门请求仍成功。
4. 下调新部门至同一上限，完成为 `SUCCEEDED`；桌面请求被原生预算拒绝，HTTP 422，上游调用数不增加。会话检查、原生认证及模型授权不是该次拒绝原因。
5. 用新版本、新命令明确恢复新部门上限为 `1`，第三次操作 `SUCCEEDED`，控制版本从 `2` 到 `3`；随后桌面新请求成功。三次兼容 `cacheState` 均为 `UNKNOWN`，错误为空、可恢复动作为空。
6. 三次调额保持原 Budget、`1mo` 和原重置时间，不清消费；最后五笔原生费用记录的归属与各主体合计一致，既有历史行保持。合成原始金额总和 `0.000101`，不能贴人民币实际费用标签。

该轮退出 0，1 项选定整组通过；测试总耗时 319.00 秒。两个 Electron 客户端关闭，所属 app-server 进程退出，独占容器/网络/卷清理；28 个原有容器身份、端口、状态与开始时一致。见[资源核对](../../management/testing/results/litellm-mig09-budget-completion-20261101-evidence/resource-audit.json)。没有付费供应商调用，本轮 CNY0.00，累计 CNY1.00 上限保持。

## 剩余与证据

本轮解除的是已确认写入仍阻断下一次调额的问题。结果未知的原写入仍只能核对，不承诺缺失回执必然可收口。完整 EB04/EB05、各部门深度及企业/员工独立拒绝、实际 LIMIT 0/REMOVE、跨月迟到费用、历史查询权限、实际未知写入/并发/重启、多实例/Redis 故障仍需继续验证；前批首回复超时原因、真实 24 小时等待、正式许可及人民币费用依据仍未解决。没有将单进程结果外推为全部实例缓存已刷新。

下一步按 MIG-09 和适用 MIG-04/12 依赖补上述剩余项，尤其实际零值/REMOVE、周期边界及故障拓扑；不重复已通过的无关检查。开发交付与本轮选定本机验收已收口，正式验收和总体目标保持开放。

文档检查覆盖十份本轮文档的 618 个本地链接；27 个新增或变化目标通过。另发现 12 个本轮开始前已存在的历史锚点失效，清单保存在证据中的 `document-validation.json`，本轮未扩展修订这些历史入口。

[机器结果](../../management/testing/results/litellm-mig09-budget-completion-20261101.json)包含各轮结论和限制；[摘要清单](../../management/testing/results/litellm-mig09-budget-completion-20261101-evidence/SHA256SUMS.json)索引源码快照、增量差异、命令、失败/通过报告及证明；[工作区保护核对](../../management/testing/results/litellm-mig09-budget-completion-20261101-evidence/preservation-audit.json)核对本轮之外的原修改、Git 索引/HEAD、SQL、旧证据和受保护目录。没有暂存、提交或部署。

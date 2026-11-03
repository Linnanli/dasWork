# MIG-04 调岗预算归属与恢复阻碍记录

日期：2026-11-01。本批新增实际预算归属验收，第三轮走到恢复额度时失败；MIG-04、新链整体及正式验收均未完成。发现预算操作持续占用的业务流程错误，按用户要求停止相关开发、等待确认，未修改生产预算状态逻辑。当前状态统一见[实施计划](litellm-a04-implementation-plan.md)，三轮命令、源码快照、JUnit、费用及失败材料见[机器结果](../../management/testing/results/litellm-mig04-budget-attribution-20261101.json)。[前批双客户端调岗记录](litellm-mig04-disjoint-team-development-20261101.md)保留其原验收范围。

## 本批交付与实际环境

复用原 Java 管理 API、会话 Key 服务、LiteLLM 费用写入器及双 Electron/app-server 测试，新增显式 `MANAGEMENT_NATIVE_SESSION_BUDGET=true` 模式，要求同时启用原生会话及授权场景，不能与到期故障场景混跑。只修改测试、测试 Compose 和本批文档，没有新增生产 API、表、后台任务、预算执行器或模型客户端，没有修改 Java/Desktop 生产代码、固定 LiteLLM 源码、Codex app-server 或 SQL。

[本地合成上游](../../management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-upstream.py)在确认请求到达后暂缓响应和 usage；测试实际调岗、确认两把原 Key 已更新后才释放。该等待点区别于现有认证前等待点，能核对已经通过原生认证/Hook 且发送上游的请求。它受显式隔离开关约束、只消费一个 UUID 标记、有界等待且最终释放，不保存正文、凭据或 headers。费用由真实原生回调计算和周期写入，不直接写 spend、伪造费用日志或手工触发 flush。直接数据库访问只读取本轮原生状态；两次调额走实际 Java 公共 API、预览、命令及原生写入。

镜像为 `daswork/litellm-native-policy:mig04-disjoint-team-20261101-cqv54187`，完整 ID `sha256:73cabae0c6144b2fef98302977d56464721ab8568e4a8225cc6c203ef9c8328b`。固定来源提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`、core 1.106.0 / enterprise 0.1.76。每轮夹具核对实际镜像、安装清单和全部策略源码摘要；第二轮另保存独立运行时核对原始结果。app-server 为 `codex-cli 0.158.0-alpha.2.1`，SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。每轮开始前保存六份源码摘要，执行期间未修改它们；构建产物另存摘要。

许可明确模拟、上游及价格明确为本地合成。默认时长保持 86400 秒，两端分别计时且不续期；本批未等待真实 24 小时。单个原生进程，未证明多实例、协调 Redis 或正式部署行为。

## 三轮实际结果

| 轮次 | 实际结果与处理 |
| --- | --- |
| 第一轮 | 1 项失败，用例 116.213 秒，含启动清理 234.652 秒。原请求发送后调岗、两把原 Key/会话/期限保持及旧部门费用已实际观察；断言错误地要求日志所有 Tags 等于 Key 部门路径，原生自动附加 Credential/User-Agent 标签导致失败。修正为精确比较完整部门路径，保留全部原生日志 Tags |
| 第二轮 | 1 项错误，用例 125.533 秒，含启动清理 224.221 秒。原请求旧归属和调岗后新请求新归属通过；测试把调额路径误写成 `/control:preview`，未发出预算修改。按真实控制器修正为 `/{subjectType}/{subjectId}:preview` 和 `:adjust`，`/control` 只用于 GET |
| 第三轮 | 1 项失败、0 跳过，用例 164.694 秒，含启动清理 271.941 秒。实际完成原/新路径记账、两次部门调额、新预算原生拒绝且零上游；恢复额度的预览被 `BUDGET_OPERATION_IN_PROGRESS` 阻断。恢复请求未发送，整组未通过，保留失败测试 |

第三轮同次证明的边界：

- 请求在原 Team/部门路径发送，调岗后才返回 usage；实际费用日志、旧 Team/部门及共享祖先计数保留原归属，新部门仍为零。
- 两个有效客户端的原会话、Key 哈希/身份、原生各自原期限及登录保持；Key 实际更新为新 Team 和完整祖先 Tags，没有替换或旧成员删除。
- 第二客户端实际新请求记入新 Team、新部门和共享祖先；旧部门历史消费不迁移、不清零。Organization、员工、Team、Key 和各 Tag 的原生计数与同批实际日志金额相符。
- 将旧部门上限下调至已消费以下后，新部门仍可调用。将新部门上限下调后，原生返回 422，预算拒绝分类为真，认证/会话/模型拒绝分类为假，上游调用数不增加；两客户端登录和 Key 保持。
- 两次调额沿用原 Budget ID、`1mo` 及原重置时间，不清 spend。最终观察含四笔正费用日志、原始合成金额合计 `0.0000808`，原请求日志仍与早前记录逐字段一致；该数值不是实际供应商人民币收费。

这只是 EB04/EB05 的选定场景。恢复后的新请求未执行；三级部门各层独立拒绝、完整权限查询、LIMIT 0/REMOVE、跨月迟到、并发、Redis 故障及多实例仍待验。首次正向推理已检查六类旧表为零；没有把未执行的预算场景末尾检查计为通过。前批一次首回复超时仍未定位，本批后续成功不能关闭其原因。

## 已确认阻碍及影响

第三轮新部门调额操作 `c0545cf3-f0b5-4cb3-8e89-2dc6895976a3` 的公共控制查询返回 `writeState=VERIFIED`、`cacheState=UNKNOWN`。原生 Budget 的上限已是 `0.000000001`，spend 为 `0.0000404`，原周期和 Budget ID 保持。随后预览恢复到原上限 `1`，返回 `blockedReasons=[BUDGET_OPERATION_IN_PROGRESS]`，没有机会提交恢复命令。

[调额工作者](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBudgetAdjustmentHandler.java:38)在写入 ACK 且回读匹配后，无条件返回 `RECOVERY_REQUIRED / NATIVE_BUDGET_CACHE_ACK_UNAVAILABLE`；已经发送的操作只允许 `RECONCILE`，再次核对仍走同一返回分支。[预算占用查询](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBudgetIntentRepository.java:49)和[通用操作受理](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/integration/AiOperationService.java:74)均把该状态视为占用。实际恢复预览与这些固定返回分支共同证明：当前没有把“原生额度写入完成”和“缓存全范围生效未知”分开处理，后续上调、下调及恢复会被持续阻塞。本批未在实际服务中重复点击核对或绕过占用；核对不能收敛的结论来自当前工作者无条件分支，不能冒充已运行该操作。

保留缓存未知是必要的；问题在于其持续占用整个调额流程。该问题出在 Java 管理编排，尚无原地更新 Key 不能满足归属的证据，不触发替换 Key 设计。

建议待用户确认后实施：只有原操作写入 ACK 已知且当前原生回读匹配，才结束其写入占用，允许管理员带当前版本提交新的明确调额；缓存状态继续独立返回 `UNKNOWN`，页面明确“原生上限写入已确认，缓存生效未知”，不称全实例已生效。写入结果未知、未匹配或发送者未结束继续保留原编号核对和占用，绝不补发原写入；旧操作查询/核对也不得覆盖后来的新额度。复用现有操作、控制版本、短事务和页面，不增加表、接口、账本或后台任务。补 ACK/丢回执/不匹配、连续调额、旧核对晚到、消费/周期保持及实际下调拒绝后上调恢复的检查。生产状态逻辑尚未按此建议修改。

## 三阶段与检查

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 本批预算归属场景及等待/观察夹具已交付，实际暴露的生产预算流程错误尚未修复，等待用户确认 |
| 本机验收 | 三轮均未整组通过；第三轮上述选定前缀有实际证据，恢复场景失败，MIG-04 全矩阵未通过 |
| 正式验收 | 未执行；有效企业许可、真实 CNY 费项、真实预算及部署/缓存/发布条件继续开放 |

最终源码测试类型、两份 TypeScript lint/格式、Python AST、测试等待点的并发单次消费/释放和隔离开关检查通过；局部差异及本地文档链接另核对。没有改 Java/Desktop 生产代码，未重复其全量测试，也不重计前批 206 项策略结果。

三轮客户端均关闭、记录的 app-server 进程退出；最终原有 28 个容器（8 个运行中）的身份、镜像、名称、端口和状态保持，隔离项目命名下网络/卷无残留。前两轮分别记录七个容器；第三轮未保存峰值容器 ID，Docker 创建事件已不可用，按最终完整容器基线和隔离命名检查，不虚构其 ID 清单。原有文档/结果、78 个 SQL（62 个已应用迁移）、HEAD、暂存及受保护源码的保持检查见机器材料。没有提交或部署；付费供应商调用 0，实际支出 CNY0.00，原累计 CNY1.00 上限不重置。

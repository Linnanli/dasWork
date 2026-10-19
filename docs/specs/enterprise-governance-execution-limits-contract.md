# D06 实测执行范围与发布校验

2026-10-17。为 A08 任务执行限额及后续依赖模板提供服务端部署参数入口。产品要求仍以 [PRD D06](../product/v1.0/prd.md)、[A08 模板字段](../product/v1.0/interaction-spec.md)和[实施门槛](../product/v1.0/implementation-readiness.md)为准。

## 部署输入

默认建议位置为 `/etc/daswork/governance/d06.json`，原始测量材料建议保存在同目录的只读文件，与 D04 分开维护。应用属性为 `enterprise.ai.governance.d06-limits-path`、`enterprise.ai.governance.d06-limits-sha256`、`enterprise.ai.governance.d06-evidence-path` 和 `enterprise.ai.governance.d06-evidence-sha256`，四项必须一起配置；没有默认文件、数值或生产测量结果。四项均为空时明确返回 NOT_CONFIGURED；缺失任一项、文件损坏或摘要错误时启动失败，异常只包含固定原因，不带文件路径、正文或解析器细节。

仅启动时读取绝对路径的普通文件，拒绝末级符号链接；配置文件最多 65,536 字节、严格 UTF-8，原始测量材料最多 16 MiB。两份文件分别核对精确原始字节 SHA-256，且材料摘要必须等于配置 `measurement.evidenceSha256`。文件及摘要由部署所有者管理，不能由浏览器提交。内存快照及集合不可变，业务根锁内不读文件或访问远程系统；替换配置后需重新启动应用。文件哈希随全部内容变化，不能仅改测量引用而保留旧验证资格。

严格 JSON 拒绝未知字段、重复键、尾随值和数字类型强制转换。字段如下：

| 字段 | 合同 |
| --- | --- |
| schemaVersion | 数字 1 |
| enterpriseId | 对应实际企业的 UUID，读取时必须与 PG 当前企业身份一致 |
| revision | 正十进制文本，最大 Long.MAX_VALUE，不经过 JavaScript number |
| issuedAt / validUntil | 规范 UTC Instant，签发早于到期，起点包含、终点不包含 |
| measurement | 必填 evidenceRef、evidenceSha256、measuredAt、environmentRef、workloadRef；引用是 1–128 位稳定业务标识，不含路径或自由表达式；证据摘要为小写 64 位 SHA-256；测量时间不晚于签发 |
| actions | 实际测量覆盖的动作集合，非空、不重复，仅现有支持词汇；完整覆盖所选策略 scope.actions，否则拒绝发布 |
| ranges | 必须恰好包含下表六项，每项为 min/max；有限正安全整数、min 不大于 max；必须存在满足并发不大于总数且探测并发不大于并发的可选组合 |

| ranges 键 | 含义 |
| --- | --- |
| totalToolCalls | 每任务工具总量 |
| concurrentToolCalls | 工具并发 |
| activeSeconds | 活动时长秒数 |
| consecutiveTechnicalFailures | 连续技术失败阈值 |
| cooldownSeconds | 当前 V1 全局冷却秒数 |
| probeConcurrency | 当前 V1 全局探测并发 |

部署所有者仍须对实际目标负载和能力完成测量，并保管 evidenceRef 所指的原始材料。本实现现在核对该材料的存在、字节上限和固定摘要；**不解释材料内容，也不能单靠摘要证明测量确已执行或运行时限额已强制执行**。部署所有者必须核验材料的测量方法、目标环境和覆盖范围，合成测试材料不能成为生产资格证据。

## 当前读取与服务端校验

`GET /enterprise/ai/governance/execution-limits` 仅当前有效 Web AI 管理员可读，无查询参数；未知或重复查询字段拒绝。POST/PUT/PATCH/DELETE 明确返回 405。读取复用业务根锁、PG 当前企业身份、数据库时间和当前账号/授权校验；没有配置写入口、文件路径回传、Desktop 参数授权接口或数据库迁移。

可用时返回 state=AVAILABLE、原 revision、精确文件 digest、validUntil、measurement、actions 和 ranges。未配置、企业不符、尚未生效、已到期分别返回 NOT_CONFIGURED / ENTERPRISE_MISMATCH / NOT_YET_VALID / EXPIRED；清除版本、摘要、期限、测量、动作与范围，只保留固定 blockedReasons。

`EXECUTION_LIMITS` 生产来源已实现并接入既有八类发布门槛，使用当前服务端投影逐项检查草稿限额是否落在实测闭区间，动作是否全部覆盖，以及并发/总量/探测关系。未配置或无效来源不能通过。验证、影响预览、发布、Desktop 当前策略文档读取均重新检查，文件内容/测量引用变化使原 source digest 不同、旧验证失效。到期或收紧后，下次当前目标读取不再返回可执行文档；原不可变发布仍可供管理员审计读取。此行为不等于实时撤权推送，原 Main 轮询和实际操作时授权要求保持。

管理编辑器显示来源版本、摘要、期限、测量引用/摘要、时间、环境/负载及覆盖动作；只有当前完整范围且覆盖全部所选动作时才约束输入并显示合法区间。刷新失败、到期或范围不完整时移除旧范围、保留现有草稿值，不回填测试值。没有范围时允许保存待验证草稿，服务端仍阻断发布。浏览器不能提交 qualified、配置文件、测量或来源资格来解除门槛。

## 验证和剩余工作

单元覆盖配置固定摘要/只读快照、严格 JSON/UTF-8、范围及关系、动作覆盖、有效期与跨企业隐藏；真实 PG/HTTP 覆盖身份/当前权限、变更令旧验证失效、超范围拒绝发布、到期/收紧后当前文档撤回和历史不变。浏览器显示范围的正向检查使用显式渲染夹具，实际后端保持无 D06 配置；渲染成功不表示正式测量或生产资格已通过。记录见 [本轮报告](../../management/testing/results/litellm-governance-execution-limits-20261017.json)。

本轮未提供真实测量文件/原始证据，实际生产资格仍为 0/8。D04 两类和 D06 一类已有来源实现，其余五类生产来源仍缺；这些数量不代表部署资格。没有完成五类模板、模板筛选、按具体依赖的窗口/阈值/安全探测及恢复策略、真实跨代次累计计数/技术失败分类/熔断、工具附件、一次操作确认、即时撤权/活动及 AT-PIPE/AT-BUNDLE。也未完成 Restricted Key 同次成功与权威费用、原生诊断/激活/退役/正式完整 fleet，以及有效企业授权下固定版本 CNY 预算/缓存/撤权/清理。完整目标继续保留。

TRUSTED_MAIN_V1、独立证明与 A11 延期、认证异常中断、不修改 Codex core/app-server/rollout-trace 和企业授权检查的边界保持。本轮不部署、不运行生产迁移、不暂存/提交 Git、不调用付费模型；累计付费 0 次/CNY 0.00，原 CNY 1.00 上限不变。

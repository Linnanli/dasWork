# D04 部署目录输入合同

本增量接入客户冻结的分类映射和获准出口清单，服务端据此核对受限规则中的精确引用。它是五类完整模板的前置输入，不代表完整模板、可信运行事实生产者、资源当前授权或所有入口强制控制已经完成。

## 部署输入与有效期

配置 `enterprise.ai.governance.d04-catalog-path` 和 `enterprise.ai.governance.d04-catalog-sha256`；企业 profile 对应环境变量为 `ENTERPRISE_AI_GOVERNANCE_D04_CATALOG_PATH`、`ENTERPRISE_AI_GOVERNANCE_D04_CATALOG_SHA256`。两者均为空时明确返回未配置；部分配置、无效文件或摘要不匹配使该配置启动失败，错误不包含文件内容或本机路径。

输入仅来自服务端部署配置，Web、Renderer、模型和 Main 均不能提交目录、摘要或资格布尔值。文件须为绝对路径的普通文件，拒绝最终路径符号链接；按实际读取字节限制为 1 MiB，严格 UTF-8/JSON，拒绝重复字段、未知字段、数值与字符串类型强转及尾随 JSON。SHA-256 绑定原文件字节，包括空白；部署负责人须独立分发正确摘要。摘要用于固定部署输入，并不证明客户映射本身已正确或完成运行端资格验证。

文件在启动时读入不可变内存快照，业务根锁内不执行文件或网络 I/O。替换文件本身不会热加载；变更、撤回映射时须更换冻结修订和摘要并滚动重启全部管理后端实例。文件必须含明确 `issuedAt`、`validUntil`，每次读取和发布校验按 PostgreSQL 当前时钟核对 `[issuedAt, validUntil)`；缺配置、未生效、过期或企业不匹配均不能选用或发布。尚未提供自动分发、全实例一致性核验或即时撤回消费者，不能把本增量称为生产撤权闭环。

可选 [Compose overlay](../../management/compose.governance-catalog.yml) 只读挂载真实客户文件，不自动创建缺失宿主文件，也不启用任何合成目录。管理服务宿主建议采用 `/etc/daswork/governance/d04.json`；不要把该文件放入模型提示、正文、仓库演示 fixture 或前端静态资源。该路径与 LiteLLM 自身配置不同，固定服务器目录约定见 [LiteLLM 部署位置](litellm-compose-deployment-layout.md)。

## 封闭文件字段

| 字段 | 合同 |
| --- | --- |
| schemaVersion | 整数 `1` |
| enterpriseId | 当前 `enterprise_ai_desktop_identity.public_id` 的规范 UUID；文件企业不匹配时不回传目录条目 |
| revision | 1..Long.MAX_VALUE 十进制正整数字符串；不经浏览器 Number 转换 |
| issuedAt / validUntil | 规范 UTC Instant 字符串；开始严格早于结束；不设置未经客户确认的默认期限 |
| sourceCategories | 1..64 项，`sourceCategory` 稳定引用、`label` 1..100 字；引用唯一 |
| resources | 1..4096 项，`resourceRef`、`label`、已登记 `sourceCategory`、`classification`、`state`；资源引用唯一 |
| destinations | 1..1024 项，`destinationRef`、`label`、`kind`、1..12 个去重 `actions`、`state`；出口引用唯一 |

引用匹配 `[A-Za-z0-9][A-Za-z0-9._:-]{0,127}`，不接受自由通配。名称仅用于展示，不充当授权。分类固定为 PUBLIC/INTERNAL/RESTRICTED/UNKNOWN/SECRET；状态仅 ACTIVE/REVOKED；出口类型仅 LOCAL/MODEL/TOOL/USER。动作使用当前受限适配器已支持的枚举；MODEL_SEND 必须登记 MODEL 类型。文件只保存治理元数据，不能含 API Key、license、文件内容、凭据或任意额外字段。目录登记动作不保证实际执行器已支持或当前员工有权使用该出口。

## 查询与页面

`GET /enterprise/ai/governance/data-catalog` 不接受查询字段，限当前 NORMAL/ACTIVE 的企业管理员 Web 会话。返回 state、revision、digest、validUntil、sourceCategories、resources、destinations、blockedReasons。缺配置、企业不匹配、未生效或过期时，修订、摘要、期限为空，三类条目均为空，只返回安全原因码。POST/PUT/PATCH/DELETE 明确返回 HTTP 405，不提供上传、修改目录或 Desktop 资格入口。

管理编辑器从该 API 读取目录，显示修订、摘要、期限及实际条目数。规则资源和目的地只能选择当前 ACTIVE 的登记引用；撤回项不可选择；历史未登记引用保留显示并可核对，不静默改写或删除。目录读取失败后，即使有旧响应缓存，也移除新选择能力并保留原字段；本地期限到达亦停止选用。样例中的引用仍是显式合成测试事实，不能给正式规则签发资格。

## 发布门禁

本增量接入 CLASSIFICATIONS、DESTINATIONS 两个生产实现，部署数据尚未提供时分别返回 `CLASSIFICATIONS_CATALOG_NOT_CONFIGURED`、`DESTINATIONS_CATALOG_NOT_CONFIGURED`。这表示实现已连接，不表示 2/8 已具备生产资格。其余六类 EXECUTION_LIMITS、ARTIFACT_SOURCES、DEPENDENCY_BREAKERS、ENTRY_COVERAGE、SDK_BUNDLE、CLIENT_INVENTORY 继续缺失，实际生产发布保持阻断。

两类校验将文件实际 SHA-256 纳入既有 source digest；新文件、新映射或状态变化后，原校验/预览不能直接复用。未生效或过期亦改变资格快照并阻止发布。

- 任一显式资源引用必须登记且 ACTIVE。ALLOW/WARN/CONFIRM 还必须指定精确资源和分类，并与冻结映射一致；SECRET 一律拒绝，UNKNOWN 的非 LOCAL 目的地不能由这些裁决放行。不涉及数据出入的 TASK_ADMIT/TASK_CLOSE 不强制增加资源/出口选择；没有限定资源的 DENY 仍可作为全局拒绝，显式失效引用仍报错。
- 任一显式目的地引用必须登记且 ACTIVE。ALLOW/WARN/CONFIRM 还必须指定精确引用和类型，不能以不限出口扩大允许范围。显式类型须匹配目录，规则所有可能动作必须在该出口登记动作内；不能只核对第一个动作。
- 决策合并、最低硬拒绝、样例校验、当前组织与模型权限、不可变发布和审计仍由原合同负责。D04 校验不忽略另外六类必需来源，不授予执行权限。

当前资源引用可固定其来源类别，但受限 V1 语言仍没有完整模板的来源类别选择、多类别表达、运行时可信事实构造、实际出口和当次权限绑定。后续必须完成对应模板/运行端扩展、经测量 D06、制品/依赖资格及全入口支持；不能用这个目录绕过缺口。

## 验证边界

`GovernanceDataCatalogTest` 覆盖严格输入、原字节摘要、符号链接、大小和 UTF-8、有效期/企业隔离、不可变快照、分类/出口/所有动作及另外六类继续阻断。`GovernancePolicyIT` 使用真实 PG/企业身份/数据库时钟/事务核对实际 D04 评估及发布源变化；允许发布的用例仅另六类为明确资格夹具，客户文件仍为合成测试输入。`EnterpriseContractIT` 核对真实 HTTP 权限、只读和缺配置行为。专项浏览器区分真实后端行为与目录渲染夹具；夹具目录不能消除真实后端的缺配置阻断。

最终命令、结果、源码摘要、资源回收与未完成项见 [本阶段验证报告](../../management/testing/results/litellm-governance-d04-catalog-20261017.json)。未启动生产部署、迁移或模型调用。

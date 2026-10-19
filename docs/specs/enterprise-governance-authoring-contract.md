# 企业治理策略编写、发布与当前目标合同 V1

2026-10-17，W04-1 / A08 后端阶段。完整产品要求仍以 PRD、interaction-spec 和 implementation-readiness 为准。本合同只覆盖受限规则语言的 V1 后端；正式模板族、页面、客户端实际加载反馈和执行入口尚未完成。

## 编写接口

管理端前缀 `/enterprise/ai/governance/policies`，沿用现有 Web AI 管理员、当前账号授权和业务根锁。Desktop token 不可编辑，Web token 不可读取 Desktop 当前目标。

| 方法与路径 | 行为 |
| --- | --- |
| GET /、GET /{id} | 分页草稿与单条草稿；复用 Page 的 items/total/page/pageSize/asOf |
| POST /、PUT /{id} | 创建、按 expectedVersion 更新草稿 |
| POST /{id}/validations、GET /{id}/validations/{validationId} | 持久不可变字段检查、样例实际结果及发布阻断原因 |
| POST /{id}/preview | 根据当前验证生成最多 300 秒有效的原管理员预览 |
| POST /{id}/publications、GET /{id}/publications | 发布与分页不可变版本历史 |
| POST /{id}/copy-version | 历史快照复制为新草稿版本；重新检查、预览、发布 |

写命令使用 UUID commandId、reason，保存/验证/发布/复制携带原草稿 expectedVersion；同一原命令重试返回原收据，载荷冲突拒绝。预览携带 expectedVersion/validationId，发布再绑定 previewId。未知请求字段、查询字段、类型强转、重复 JSON 字段和尾随输入拒绝；分页为现有 page/pageSize，pageSize 仅 20/50/100。

草稿包含 name、description、scope、content；scope 为 ENTERPRISE(1)、DEPARTMENT(实际业务部门) 或 USER(当前实际员工) 加动作集合。部门包含后代部门。content 使用 [固定 AGT 适配合同](enterprise-governance-policy-contract.md) 的 schemaVersion、adapter、combination、六项显式 limits、rules 和 samples；企业/策略 ID、不可变 revision 和摘要由服务端生成。草稿允许保留字段检查失败内容以便编辑，但业务范围、输入体积和存储字符必须合法。规则不能超出 scope.actions。规则/样例错误检查分别最多遍历 256/512 条，非法 NUL/孤立 UTF-16 代理项在存储前拒绝。

服务端使用产品自有的受限规则校验器和样例求值器，并未声称使用 Java AGT SDK。Main 使用真实固定 AGT 源码；真实 Node 一致性检查覆盖 12 份文档 × 9 组 facts，比较全部 108 次结果、样例、规范 JSON 摘要、稳定理由和最短确认期限。样例通过不能替代真实出口、权限或执行能力检查。

## 不可变发布与资格

V063 增加草稿、不可变验证、不可变预览、不可变发布快照，保留已发布原始范围和内容。发布在同一事务检查当前草稿版本与摘要、原验证、资格来源指纹、control/organization 版本、当前管理员 authVersion、相同管理员的未过期预览；之后写新版本、移动当前指针、递增 policyEpoch、写 outbox 与元数据审计。编辑草稿不修改已发布范围，晚期失败全部回滚。数据库触发器也约束不可变快照、原验证/预览、当前权限和指针推进；升级迁移不修改旧迁移。

八类可信本地投影必须分别接入：CLASSIFICATIONS、DESTINATIONS、EXECUTION_LIMITS、ARTIFACT_SOURCES、DEPENDENCY_BREAKERS、ENTRY_COVERAGE、SDK_BUNDLE、CLIENT_INVENTORY。当前只有接口与缺失阻断行为，没有生产来源实现；每类缺失、歧义、异常或不合法都明确阻断发布。测试中的合成正向资格不是生产证据。来源应在业务根锁下读取可信本地投影，不能进行远程 I/O，也不能把 Renderer、模型字段或占位测试开关视作证据。必需检查能力缺口不能被当前 flat 语言未表达而省略。

affectedUsers 根据实际当前员工和原适用范围计算；affectedClients 只来自实际客户端盘点投影，缺失为 null，不能用员工数替代客户端数。这里的盘点并不引入延期的设备/进程独立证明服务；首期仍是 TRUSTED_MAIN_V1。

## Desktop 当前目标

`GET /desktop/ai/governance/current` 无选择器，仅为当前已认证 Desktop 会话返回原始 enterpriseId、subjectId、sessionRef、authorizationVersion、policyEpoch、controlVersion、organizationVersion、expiresAt 以及完整适用 targets。先核验活跃 Desktop 来源，再在业务根锁事务内核验 PostgreSQL 来源；不能用 Web 会话或其他用户选择器替代。每个目标含 policyId、revision、digest、冻结 scope 和文档。最多 512 个已发布当前策略及 2 MiB 目标正文；超过受支持范围明确拒绝。有效期最多 30 秒且不超会话期限。

空集合返回 NO_PUBLISHED_POLICY；资格撤回或缺失的目标保留固定阻断原因、文档置 null。响应不包含 loaded=true，不构造工具/模型执行许可。Main 仍需接入所有适用目标合并、计算前后权威校验、刷新撤回、实际版本反馈；这些后续工作完成前，不能把当前读取接口上线等同于客户端策略生效。

## 验证与开放工作

最终结果见 [本轮验证报告](../../management/testing/results/litellm-governance-authoring-20261017.json)。真实 PostgreSQL/Redis/HTTP 验证覆盖并发命令重放、发布不可变、原验证预览/权限/版本变化拒绝、晚期失败事务回滚、当前来源与会话隔离、迁移中断恢复及真实 Main/AGT 一致性。正向发布的八类资格来源明确使用测试夹具；HTTP 生产配置缺来源时返回真实 409。

正式 A08 模板族/页面、可信资格投影、Main 加载反馈、八阶段与实际 Registry/文件/命令/附件执行、参数绑定单次确认、累计限制、撤权、OS 隔离、活动核对及 AT-PIPE/AT-BUNDLE 仍开放。没有修改 Codex core/app-server/rollout-trace，没有部署或生产迁移，没有绕过 LiteLLM 授权；付费调用累计 0 次/CNY0.00，原 CNY1.00 上限保持。


## 2026-10-17 Main 读取与集合加载接线

生产 Main 已接固定当前接口，完成所有目标的加载、动作范围合并、刷新失效和会话生命周期绑定，细节见 [Main 合同增量](enterprise-governance-policy-contract.md#2026-10-17-main-完整当前目标加载增量)。这替代上文尚未完成 Main 集合加载的历史状态；服务端实际加载反馈、正式 A08 页面、八类可信资格和实际执行入口仍开放。读取缓存不授予操作权限，也不证明实时撤权。


## 2026-10-17 Main 加载反馈持久化增量

实际 Main 加载状态已接入原登记实例的专用 Ed25519 签名，上报固定 Desktop 接口；服务端复核当前来源/账号/实例/版本/完整目标和资格，按实例保存最新状态，用递增序列拒绝旧报告覆盖。当前 Web AI 管理员可查询原报告、原收据、当前目标和失效原因；完整客户端盘点覆盖标为 UNKNOWN，不把登记数称为在线/安装总量。该增量替代上文“尚无实际加载反馈持久化”的历史状态，但正式页面、完整盘点和执行控制闭环仍待完成。

合同见 [加载反馈合同](enterprise-governance-load-feedback-contract.md)，验证及未完成项见 [本轮报告](../../management/testing/results/litellm-governance-load-feedback-20261017.json)。反馈不授予执行权限，不证明原生进程或完整发布包；首期 TRUSTED_MAIN_V1、独立证明延期、生产资格来源 0/8 和相关发布阻断保持不变。


## 2026-10-17 管理页面接入

`/admin/governance` 已按本合同接入草稿结构化编辑、实际校验、发布预览/命令、历史只读复制和原命令恢复。加载回报按原实例及当前 alignment 分开展示，完整清单未知时不计算覆盖率。界面只表达当前已实现的受限规则语言；五类正式模板及可信目录/参数、全局搜索/筛选仍未完成。生产资格 0/8，正式发布继续真实阻断。详见[页面合同](enterprise-governance-management-ui-contract.md)与[验证报告](../../management/testing/results/litellm-governance-management-ui-20261017.json)。


## 2026-10-17 D04 冻结目录输入增量

CLASSIFICATIONS、DESTINATIONS 已接入服务端部署文件的实际摘要/企业/有效期与精确引用评估，替代此前两类“没有生产实现”的历史状态；客户正式文件仍未提供，生产两类均为 NOT_CONFIGURED，其余六类继续未连接，不能宣称 2/8 已有生产资格。目录只固定部署输入，不证明当前权限、可信运行事实或全入口覆盖。具体格式、缺配置/过期/撤回行为和 Compose 只读挂载见 [D04 目录合同](enterprise-governance-data-catalog-contract.md)。五类完整模板及运行端强制执行继续开放；验证见 [本阶段报告](../../management/testing/results/litellm-governance-d04-catalog-20261017.json)。

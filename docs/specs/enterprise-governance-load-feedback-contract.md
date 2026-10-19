# Main 策略加载反馈合同 V1

本增量连接实际 Main 加载器、原实例签名、Java 当前业务来源和 PostgreSQL 最新状态。它提供加载事实，不授予工具/模型执行权限，也不是独立进程证明。首期仍为 TRUSTED_MAIN_V1，runtimeQualified=false；独立客户端系统服务延期。

## 固定上报入口

`POST /desktop/ai/governance/load-reports` 仅接受当前 NORMAL Desktop 会话。来源企业、员工和 sessionRef 从真实会话读取；不接收调用者指定的 actor。先在 PG 锁外核验实际 Redis/SaToken 来源，再在 READ COMMITTED 短事务内锁业务根、复核当前账号/授权版本、PG 撤销、原登记实例和有效期。Web token、其他来源实例和改签内容不能上报。

请求严格包含 schemaVersion=1、executionInstanceId、正 bigint 字符串 sequence、status 和 Ed25519 signature。status 严格包含 state、authority（可为 null）、targets、blockedReasons。authority 包含当前读取时的 enterpriseId、subjectId、sessionRef、authorizationVersion、policyEpoch、controlVersion、organizationVersion、expiresAt。targets 仅含原 policyId/revision/digest、state 和机器原因码/null，按 policyId 严格排序且唯一，最多 512 条；阻断码最多 128 个，排序且唯一。请求 UTF-8 最多 256 KiB。不允许文档、正文、文件、路径、token、任意嵌套扩展或人工理由文本。

UNLOADED/LOADING 为无权威、无目标、无阻断的集合状态；FAILED 必须有阻断，已有目标均失败并附原因；LOADED 必须有权威、非空完整目标且全部加载成功，没有阻断。存在目标时必须保留原读取权威。形状合法并不证明当前生效。

## 规范摘要和签名

摘要排除 signature，保留其余四个顶层字段。对象键按 ASCII/Unicode 编码顺序排序，数组顺序保留；所有签名字符串限定为 UUID、数值字符串、机器码或 ISO 时间等有界 ASCII，null 必须显式存在。规范 JSON 的 UTF-8 SHA-256 用于 reportHash。Main 与 Java 的真实实现有跨语言摘要、payload 字节和 Ed25519 签名互验。

签名内容按以下顺序用换行连接，并以换行结束：`GOVERNANCE_LOAD_FEEDBACK_V1`、`POST`、固定路径、reportHash、实际 enterpriseId、实际 sessionRef、实际 subjectId、原 executionInstanceId、原 keyFingerprint、sequence。不得复用登记、任务或凭据用途的签名。Main 私钥保持私有，无通用 signer 或 Renderer IPC。

sequence 由 Main 为原登记实例递增分配；新加载快照取消旧发送。服务端同实例同序列同摘要返回原收据；同序列不同内容或较低序列返回 POLICY_LOAD_REPORT_CONFLICT/409。较高序列在根锁下原子替换最新一行。服务端始终先核验当前来源和签名，不因存在历史收据跳过撤销检查。Main 重启后重新登记实例，不冒充持久硬件身份。认证异常不重发本次报告，更不重试模型调用。

## 收据与当前判断

收据包含 schemaVersion、executionInstanceId、sequence、reportHash、receivedAt、source=TRUSTED_MAIN_V1、currentLoadedAtReceipt。时间来自 PG；最后一个字段仅描述收据提交时的核验结果。同序列重放返回原结果，不随后续撤销改写历史收据。

只有完整非空 LOADED 报告、目标数/原标识/版本/摘要匹配当前全部适用已发布集合、当前八类必要资格无阻断、企业/员工/会话与全部授权/控制/组织/策略版本一致、原读取权威及实例未到期时，该字段才为 true。旧版本、缺目标、改摘要、到期或失去资格的加载事实可保留，但不能标成当前加载成功。未接入的生产资格来源仍为 0/8，生产发布真实阻断。

Main 的加载状态回调直接连接原实例专用签名操作。正常会话采用、开始加载、实际成功/失败和权威失效驱动上报；传递克隆元数据，回调故障不改策略裁决。会话切换/注销取消旧身份的发送，迟到收据不能被新身份采用。不制造“进程已停止”或“全员生效”事实。生产走 HTTPS，仅开发允许 loopback。

## 管理员只读查询

`GET /enterprise/ai/governance/load-reports?page=1&pageSize=20` 仅当前 Web AI 管理员可读；分页允许 20/50/100。响应 `inventoryCoverage=UNKNOWN`，`observedInstances` 为已登记实例的既有 Page 合同。其 total 仅为观察到的登记实例数，不是已安装客户端或在线客户端分母。

每项分列原报告与收据、当前全部适用目标/阻断和 alignment。alignment 为 CURRENT_LOADED、STALE、NEVER_REPORTED、SOURCE_UNAVAILABLE 或 REPORTED_UNLOADED/LOADING/FAILED；当前判断在查询时重新核验 PG 业务来源、资格及版本。未上报实例保留 null 报告/收据。已撤销、过期、账号变化的来源保留历史报告，但显示 SOURCE_UNAVAILABLE。`PG_BUSINESS_RECORD_CURRENT` 只表示 PG 业务记录当前可核验，不能宣称 Redis 在线或进程存活。

没有完整安装盘点、连接存活/失联来源或经过测量的 D06 阈值，因此不制造客户端总数、在线率或固定失联时间。正式 A08 管理页面、完整实例盘点、执行入口检查、单操作确认、累计限额、实时撤权和 AT-PIPE/AT-BUNDLE 门禁继续开放。A11 正文及新通用跨系统采集仍延期。

## 持久化及验证

仅新增 V064，保留旧迁移字节。数据库约束原实例/来源/员工/授权版本不可改绑、序列只能前进、当前来源和实例必须有效、收据身份/摘要/序列/时间与原行一致；应用完成真实 Ed25519 核验。只保存每个实例最新有界元数据与收据，不新增每 15 秒全量正文历史。此文件不代表已部署或已执行生产迁移。

验证覆盖真实 Main 到 Java HTTP、真实 PG 乱序并发/重放/回滚、V063→V064 重复迁移和晚期 DDL 失败回滚、全部状态跨语言签名互验，以及 Web/Desktop/其他会话/撤销/未知字段隔离。具体成功与失败尝试见 [本轮报告](../../management/testing/results/litellm-governance-load-feedback-20261017.json)。

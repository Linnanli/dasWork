# V2 请求控制接口、原结果读取与取消

> 2026-10-30 当前适用范围：本文涉及的请求登记、逐请求 Main 签名、任务计次/累计期限或周期候选链已被新目标替代，按退出方案迁移；原记录、未知不补发及必要收尾仍保留。 详见[统一 ADR](2026-10-30-litellm-confirmed-business-alignment.md)及[现行计划](../specs/litellm-a04-implementation-plan.md)。以下原状态/结果保留其日期和环境，不代表新目标完成。

状态：Accepted（接口及定向验证完成；Main/hook 尚未切换）。日期：2026-10-25。

## 背景

[登记/证明](2026-10-25-litellm-request-registration-v2.md)与[最终原子准入](2026-10-25-litellm-request-atomic-admission-v2.md)的内部组件已具备独立证据。接线必须保留两阶段的不同含义：Main 证明实际请求，网关在最后一次业务事务中占用计次与发送状态。既有发送表只是收尾存储，不能因此向 V2 客户端返回 V1 确认或要求再领取一次发送许可。

## 决定

所有新增信封使用 `schemaVersion: 2`，整数版本、字符串计数/版本、ISO 时间及明确的 `profile`。JSON 拒绝重复字段、未知字段、类型转换、尾随内容和畸形 UTF-8，正文上限 2,048 字节；查询参数也按白名单校验。V1 信封不能提交到 V2 写入口。

| 调用方 | 路径与方法 | 责任与结果 |
| --- | --- | --- |
| 物理网关 mTLS | `POST /enterprise/internal/ai/native-request-registrations` | `NATIVE_REQUEST_REGISTRATION_V2` 信封只接实际认证 Key 指纹、logicalRequestId、nativeThreadId、nativeTurnId、route、requestDigest；返回不可变登记 |
| 物理网关 mTLS | `GET /enterprise/internal/ai/native-request-registrations/{id}` | 返回原登记与发送事实的同一提交快照；没有 maySend |
| 物理网关 mTLS | `POST /enterprise/internal/ai/native-request-registrations/{id}:admit` | `NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 控制信封；只有首次成功提交的原调用可以返回 maySend=true |
| 物理网关 mTLS | `POST /enterprise/internal/ai/native-request-registrations/{id}:cancel` | 同一控制 profile，统一取消待证明、已证明或已准入的原请求；maySend 恒 false |
| 物理网关 mTLS | `POST /enterprise/internal/ai/native-request-registrations/{id}:finish` | 同一控制 profile 加显式布尔 transportFinished；复用原发送生命周期，maySend 恒 false |
| 当前普通 Desktop 会话 | `GET /desktop/ai/native-request-registrations` | 只发现精确归属且尚未过期的 REGISTERED；不选择多个候选中的任意一个 |
| 当前普通 Desktop 会话 | `GET /desktop/ai/native-request-registrations/{id}` | 所属员工在当前合法登录中读取原历史快照；不重新证明、计次或发送 |
| 当前普通 Desktop 会话 | `POST /desktop/ai/native-request-registrations/{id}:prove` | `NATIVE_REQUEST_REGISTRATION_V2`、schemaVersion 和 signature；沿用已冻结 V2 签名字节，不开放 admit/claim/cancel/finish |

发现严格要求 taskId、generation、credentialId、bindingId、leaseId、executionInstanceId、nativeThreadId、nativeTurnId 八个参数各一次，不接受逻辑请求 ID、员工、企业、游标或调用方指定结果。复用 V1 的精确准备/Key/候选/Main 关联 SQL；不调用完整目录或 D01。发现和证明核验当前会话与实例证明，历史读取仍检查当前合法员工、企业与原任务归属。

## 响应与恢复

- 登记响应为 `NATIVE_REQUEST_REGISTRATION_V2`：id、serviceId、gatewayId、owner、nativeTurnId、route、requestDigest、ownerHash、nonce、issuedAt、expiresAt、state、version、confirmationHash，加 schemaVersion/profile；不含 maySend。
- 发现响应为 `NATIVE_REQUEST_REGISTRATION_DISCOVERY_V2`：registrations 数组加 schemaVersion/profile。
- 原结果为 `NATIVE_REQUEST_SNAPSHOT_V2`：registration 与可空 execution，加 schemaVersion/profile。使用一条 LEFT JOIN SQL 读取，避免在证明/准入提交之间拼出矛盾状态；快照 SQL 本身不取得登记行锁或全局控制锁。Desktop 当前认证仍保留既有根/会话锁，缩锁属于 PF07，不能把网关元数据读取的行为推广到整个 Desktop 链路。
- execution 为 `NATIVE_REQUEST_EXECUTION_V2`：registrationId、serviceId、gatewayId、ownerHash、nativeTurnId、requestDigest、confirmationHash、state、version、sendClaimedAt，加 schemaVersion/profile；不含 maySend。它没有 V1 HELD/CONFIRMED 的独立提交语义。
- 最终准入/取消/完成响应为 `NATIVE_REQUEST_ATOMIC_ADMISSION_V2`：registrationId、可空 execution、maySend，加 schemaVersion/profile。待准入取消的 execution 为 null，须查询原快照读取 CANCELLED。重试准入、读取、重建、UNKNOWN 和完成不恢复发送机会或退还次数。

取消和准入遵循同一根/控制/登记锁顺序。取消先提交时，原登记进入 CANCELLED，最终准入拒绝，计数为零；准入先提交时，原 PROVED 不改写，由既有发送事实进入 UNKNOWN，保留计次。取消不先读取再选择另一个独立事务，避免证明刚被准入时触发历史守卫错误。发送后的转换复用原 hold lifecycle，没有第二份取消或计数账本。

## 接线与后续

服务在原 enterprise/gateway 配置下注册两个 store bean 和新控制器；新地址与旧地址各自保留固定语义，没有 404 自动回退或协议猜测。Main 和 Python hook 当前仍使用旧地址，后续显式版本切换后才改变实际普通请求链。当轮未开放执行期限；后续独立[轻量期限接口](2026-10-25-litellm-sent-request-deadline-v2.md)已接线及定向验证，不必接回旧的完整目录/授权检查。

- [x] 完成严格信封、Desktop audience/方法白名单及旧接口回归。
- [x] 完成实际 gateway mTLS/HTTP、Main MockMvc HTTP 映射、PG/签名与原结果验证；登录/原生 API/资格为明确夹具。
- [x] 验证待准入取消、取消/准入并发、只读发现歧义与未提交证明期间的快照读取。
- [x] 后续接入独立轻量执行期限接口并完成组件验证，见[期限 ADR](2026-10-25-litellm-sent-request-deadline-v2.md)。
- [ ] 接 Main/hook、持久恢复和显式协议选择；再取实际网关 JSON/SSE、桌面 SSE 与逐请求性能证据。

本轮不修改 V001–V040，不执行共享 Compose 迁移或镜像重建；完整 PF01–PF08、L01–L23 继续开放。

首轮 133 项中 132 项通过，唯一失败是旧 `:claim` POST 的测试预期为 404，Spring 实际拒绝为 405。保存原失败后只修这条断言，定向 8 单元及 1 实际 HTTP 集成全部通过；两轮去重 133 项最终通过，不声明一次全量构建通过。两轮生产 class 相同，745 份企业 class 与各自 Boot JAR 匹配，2,745 份输入各轮运行内不变，40 份迁移未改；8 个所属容器已清理，原有 28 个完整。没有供应商调用或费用增量。原命令、XML、身份与清理见[报告](../../management/testing/results/litellm-native-request-http-20261025.json)。该证据不包含实际 Electron、Python hook、轻量执行期限或逐请求性能结论。

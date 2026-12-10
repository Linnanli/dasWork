# V2 已准入请求的轻量执行期限读取

> 2026-10-30 当前适用范围：本文涉及的请求登记、逐请求 Main 签名、任务计次/累计期限或周期候选链已被新目标替代，按退出方案迁移；原记录、未知不补发及必要收尾仍保留。 详见[统一 ADR](2026-10-30-litellm-confirmed-business-alignment.md)及[现行计划](../specs/litellm-a04-implementation-plan.md)。以下原状态/结果保留其日期和环境，不代表新目标完成。

状态：Accepted（接口及定向验证完成；Main/hook 尚未切换）。日期：2026-10-25。

## 背景与决定

[V2 最终准入](2026-10-25-litellm-request-atomic-admission-v2.md)已将计次、激活、采用及发送占用合并，但旧执行期限读取仍进入完整目录、D01、任务调用计数及企业公共锁。把新请求重新接到旧接口会保留执行中重复开销。采用独立 V2 读取，保留原任务计时、精确来源及停止规则，不增加第二套计数或金额账本。

物理网关通过 `GET /enterprise/internal/ai/native-request-registrations/{id}/execution-deadline` 读取。该地址只接受原 mTLS 身份和原 V2 登记 ID，拒绝查询扩展；没有续租或 POST 入口。Desktop 不因此获得新的控制地址。

响应为 schemaVersion=2、`NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V2`：registrationId、ownerHash、confirmationHash、字符串 leaseSequence、ISO observedAt/expiresAt/authorityExpiresAt、恒为 false 的 maySend。SEND_CLAIMED 是已提交的发送占用，不证明供应商已收到请求；读取永远不能恢复发送机会。

## 当前来源与期限

1. 登记、V040 准入、原发送事实及原生认证事实必须匹配，原证明为 PROVED、发送状态为 SEND_CLAIMED；待证明、未准入、UNKNOWN 或已完成均拒绝。
2. 定向读取原 task/generation/binding/lease/Key/交付/准备/激活/会话/实例。核对当前任务仍运行、原 thread/turn、策略与目录版本、精确 Key 撤销状态、租约、当前账号/角色/认证版本与普通 Desktop 会话、实例证明，以及停止与认证失败事实。不调用 D01、完整目录或包含组织绑定重算的 current-key SQL helper。
3. 正常提交的账号、会话检查仍使用既有根/会话锁。新增 `readDesktopOriginCommit` 只供继续执行的观察读取，复用相同账号、用途、角色和时间验证，不取得业务根/会话行锁；不能用于新的激活、签发、采用或其他增加可用性的提交。
4. 任务活动上限仍来自原冻结策略与原 generation clocks。读取当前 OPEN 时钟、历史 CLOSED 时长、原 generation 数量及当前 pointer/thread，拒绝 UNKNOWN/未闭合历史；不读取请求调用计数。按原微秒计算函数，从当前打开时间加剩余活动时长，并取会话/实例/准备来源的较早期限为 authorityExpiresAt，再与当前租约期限取较早值为 expiresAt。读取不改变任何时钟。
5. leaseSequence 增加仍必须有匹配原准备、会话、实例、代次、当前 sequence 及当前到期时间的已接受签名续租回执；与 V1 共用原证据核对。普通原生 Key 到期不结束已准入的原请求；原 Key 因真实候选采用而撤销后，原在途请求可依原租约继续。其他撤销拒绝，不能利用该分支发起新请求。

该短事务只保留当前物理网关身份的共享锁，用于核对该身份撤销，不取得企业根、公共控制、任务、请求或会话行锁。当前读取是已提交状态的观察，取消可以在观察后发生；它不承诺到期前所有状态都不变，也不续租。后续 hook 必须继续执行本地截止计时、停止通知与轻量轮询，读取失败即停止原执行且不重发。通知、轮询及 Main/hook 切换仍待接线。

## 取舍与验证

| 选项 | 判断 |
| --- | --- |
| V2 继续调用旧执行期限接口 | 不采用，保留完整授权、目录与计数读取及公共锁 |
| 只读取本地缓存的原到期时间 | 不采用，不能观察取消、当前会话、撤销或签名续租 |
| 精确当前来源与原时钟的只读观察 | 采用；需要明确无发送/续租语义，并保留停止及失效处理 |

- [x] 完成严格 V2 HTTP、当前来源失效、UNKNOWN、Goal 与旧期限回归；实际活动到期与跨代累计时长单独补验。
- [x] 验证公共业务锁下的读取及提交撤销后的拒绝，核对原签名续租、原 Key 到期与候选采用。
- [x] 采集同一原请求的 V1/V2 JDBC 次数与耗时，分别记录真实 PG/Redis/mTLS 和明确夹具边界。
- [ ] 接 Main/hook、持久恢复、通知与轮询；完成实际新 JSON/SSE、桌面 SSE 和全阶段性能验收。

首轮因实际 HTTP 测试辅助函数参数顺序错误停在测试编译，零测试执行，原日志保留。只修测试后，第二轮 31 单元与 66 集成共 97 项一次全部通过；第三轮补实际活动到期和跨代累计时间两项边界，4 单元与 3 集成共 7 项全部通过。两轮去重 99 个不同用例最终通过，不记为一次 99 项构建。两轮 746 份企业生产 class 及 Boot JAR 相同且匹配，各轮 2,745 份输入运行内不变；6 个所属容器已清理，原有 28 个完整。

两轮各对同一原请求进行五组 V1/V2 配对读取，真实 Hikari/PostgreSQL JDBC 执行数每次均为 40→8。第二轮事务耗时中位数 45→16 毫秒，第三轮 54→18 毫秒；分别记录，不混合样本。该结果只覆盖执行期限组件，不能推广为整个准入、模型请求或原 122 条 SQL 的改善，也不提供并发或 p95/p99 结论。PG/Redis、签名及 gateway mTLS/HTTP 真实，原生 API、模型资格和登录传输为明确夹具；原命令、XML、配对原样本与身份见[报告](../../management/testing/results/litellm-native-request-deadline-20261025.json)。

本轮不改 V001–V040，不执行共享 Compose 迁移或镜像重建，不调用真实供应商。PF03/PF04/PF06/PF07 和完整 L01–L23 保持开放。

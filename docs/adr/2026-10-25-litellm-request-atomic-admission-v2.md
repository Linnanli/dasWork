# V2 最终原子业务准入与既有发送事实

> 2026-10-30 当前适用范围：本文涉及的请求登记、逐请求 Main 签名、任务计次/累计期限或周期候选链已被新目标替代，按退出方案迁移；原记录、未知不补发及必要收尾仍保留。 详见[统一 ADR](2026-10-30-litellm-confirmed-business-alignment.md)及[现行计划](../specs/litellm-a04-implementation-plan.md)。以下原状态/结果保留其日期和环境，不代表新目标完成。

状态：Accepted（内部组件；运行入口尚未切换）。日期：2026-10-25。

## 背景

用户已采纳“一次最终业务准入、取消独立发送许可”的性能方案。[V2 登记/证明](2026-10-25-litellm-request-registration-v2.md)不计次、不激活或采用候选。旧发送事实已经承担任务计数、原生认证、真实 turn、候选采用、代次闭合、清理及 UNKNOWN 历史；重新建立并行计数或直接调用旧 confirm/claim 均不符合目标。

## 决定

1. `NativeRequestAdmissionStore.admit` 独立持有一次短事务。只接受当前物理网关和原 V2 登记 ID；核对原 PROVED、期限、网关、当前来源与任务限额后，创建不可变 `enterprise_ai_native_request_admission`，将登记与同 ID 的既有发送事实一一关联。
2. 在同一事务内，既有发送表依次经过 HELD、CONFIRMED、SEND_CLAIMED，仅用于复用原计数和收尾约束。中间状态不会独立提交，不产生新的确认或领取 RPC。调用次数、首 turn 激活或 Goal 后续 turn、候选采用/旧 Key 业务撤权、审计及发送占用要么全部成立，要么全部回滚。
3. V040 为该精确桥接增加守卫：必须是仍有效的原证明，所有 owner、摘要、nonce、时间、实际 Key/路由及 thread/turn 关联一致。延迟约束要求同一提交已存在原生认证事实、激活来源和 SEND_CLAIMED；只插桥接、只写 HELD/CONFIRMED 不能提交。已准入证明不得改状态或删除。
4. `NativeTurnActivationService.activateRegisteredCommit` 保留既有 SQL 来源、当前会话/实例、信任模式及限额检查，使用单模型资格和能力摘要核对，不调用 D01、组织/授权树或完整目录。`ModelGrantPolicy.selectedCatalog` 复用同一资格判断逻辑，但只查询原模型；模型启停、退役、Provider/价格/资格和能力变化仍可拒绝。
5. V1 与 V2 显式分支；原 V1 继续使用完整目录，不能将 V2 原证明交给 V1 激活。候选采用复用原采用/撤旧事务和当前原生生效门禁；Key ISSUE/CLAIM 私有交付、原清理、CNY 原生预算边界不变。
6. 只有首次最终事务成功提交的原调用返回 `NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 的 `maySend=true`。状态查询、重复准入、服务重建和已提交但回执丢失均只返回原状态且为 false。取消已准入请求沿既有生命周期变为 UNKNOWN，完成也不退还业务调用次数；不承诺跨实际 HTTP 请求恰好一次或可靠送达。
7. 未准入 REGISTERED/PROVED 仍阻止租约 sequence 改变；已准入后屏障由原发送事实接管。V040 调整该屏障、精确桥接及首次激活提交约束三个既有函数：V1 仍须提交 CONFIRMED，只有关联原 V2 PROVED/准入事实的请求可在首次激活同一提交中进入 SEND_CLAIMED。不改 V001–V039，其他原激活、Key 来源、计数、候选及历史函数保持原值。
8. 内部组件阶段不注册新 Spring bean、HTTP 或 Main/hook 开关。后续[版本化 HTTP](2026-10-25-litellm-request-http-v2.md)及[轻量执行期限](2026-10-25-litellm-sent-request-deadline-v2.md)已接线并完成定向验证，统一取消待准入/已准入请求并读取原快照；Main/hook 及实际链路仍须完成。新旧协议不能静默混用，PF03/PF04 尚未验收。

## 选项与代价

| 选项 | 判断 |
| --- | --- |
| 重建 V2 计数、激活和清理账本 | 不采用，会产生两套任务消耗与生命周期来源 |
| 在多个事务顺序调用旧确认和领取 | 不采用，保留重复完整授权和中间提交，无法原子失败回滚 |
| 同事务关联原证明并复用既有发送事实 | 采用，保留原历史/收尾；需增加精确桥接和提交守卫、验证候选及旧路径 |

本轮仍保留根/控制锁和原计数快照等重复读；PF05/PF07 继续优化，不能把去除逐请求 D01 等同于所有查询/锁已完成优化。单模型动态资格仍可能到期，提交前保留重核。没有新增模型 client、金额账本、产品限额或自动重发策略。

## 验证与后续

- [x] 实际 PG/Redis 验证同请求并发、最后一次额度、证明/身份失效、提交前资格到期及完整回滚。
- [x] 验证候选采用/撤旧同提交、失败保留旧 Key、Goal 多 turn、UNKNOWN/重建无重发退次，以及 V1 回归。
- [x] 验证 V039→V040 原子升级、失败回滚、重试/重复安装及原函数保持。
- [x] 完成版本化 HTTP/发现、统一取消及原快照的定向验证，见[HTTP ADR](2026-10-25-litellm-request-http-v2.md)。
- [x] 后续完成 V2 轻量执行期限组件及同原请求的 JDBC/耗时对照，见[期限 ADR](2026-10-25-litellm-sent-request-deadline-v2.md)。
- [ ] 完成 Main/hook 新协议，再做实际 JSON/SSE、桌面 SSE、每阶段 SQL 与耗时对照；不关闭 PF03/PF04 或完整计划。

最终第三轮 144 项一次全部通过，零失败、错误或跳过。首轮测试编译包名错误未执行测试；第二轮 144 项含六项首次激活旧提交约束错误和一项条件跳过，修正 V040 精确分支、补 V1 无证明合并提交反向用例并选择正常 Goal 场景后复测。737 份生产 class/JAR 一致，V001–V039 不变；真实 PG/Redis/Ed25519 与明确原生 API、资格及登录夹具的边界、原日志及清理见[报告](../../management/testing/results/litellm-native-request-admission-20261025.json)。

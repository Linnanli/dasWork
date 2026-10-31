# Main 的 V2 请求证明、原结果观察与恢复

> 2026-10-30 当前适用范围：本文涉及的请求登记、逐请求 Main 签名、任务计次/累计期限或周期候选链已被新目标替代，按退出方案迁移；原记录、未知不补发及必要收尾仍保留。 详见[统一 ADR](2026-10-30-litellm-confirmed-business-alignment.md)及[现行计划](../specs/litellm-a04-implementation-plan.md)。以下原状态/结果保留其日期和环境，不代表新目标完成。

状态：Accepted（Main 组件与桌面基线通过，网关切换尚未完成）。日期：2026-10-25，验证归档：2026-10-26。

## 背景与决定

V1 确认会提交激活或候选采用，V2 的 PROVED 只证明实际请求归属。Main 不能沿用“已签名便已激活/采用”的推断，也不能为获取发送机会调用网关的最终准入接口。桌面仍经 AI-free client 使用原 Codex app server，不新增模型客户端。

Main 新建 bootstrap 使用 schemaVersion=2、`NATIVE_THREAD_BOOTSTRAP_INTENT_V2`。Java 返回同版本 `NATIVE_THREAD_BOOTSTRAP_CONFIG_V2`，必须包含明确的 `requestAdmissionProfile`：`NATIVE_REQUEST_HOLD_STORE_V1` 或 `NATIVE_REQUEST_ATOMIC_ADMISSION_V2`。选择来自受认证 Java 配置，不能由 Renderer、404 回退或响应形状猜测。旧 bootstrap 和 V1 turn 历史继续按原协议读取。

Java 的 `enterprise.ai.native-credential.request-admission-profile` 默认仍为 V1；显式配置 V2 时拒绝 schemaVersion=1 的 bootstrap 请求。Java 与网关须在排空、核对未决请求后协调切换，仅部署新版 Main 不会启用新网关链。

## Main 请求与日志

- V2 turn 使用 `MAIN_NATIVE_TURN_V2` 及独立 `registrations` 日志，`confirmations` 必须为空；V1 日志不允许混入 V2 登记。
- 按真实 task/generation/credential/binding/lease/instance/thread/turn 精确发现 REGISTERED，再 GET 原快照。核对已私有领取并消费的 Key、路由、请求摘要及 Main 实例；不在证明阶段重复查询完整当前任务/Key 业务状态。
- 先持久化不可变原登记，再签名并持久化 signature hash，最后最多 POST 一次 `:prove`。签名字节沿用 Java V2 规范，包含 route、原始时间字符串和末尾 LF；不保存签名、正文或 Key。
- `:prove` 回执不是执行快照。提交后读取原登记与可空 execution 的真实快照；回执丢失也只 GET 原 ID，不能重签、重新登记或调用 admit/claim。
- 同版本观察不得改变内容，版本和状态不得回退；既有 execution 不能消失或恢复发送机会。会话变化、期限、Stop 与实际终态及时撤回继续签名的权利。
- 重启恢复只读取日志内的原 ID；V1/V2 各走原地址，不创建 turn、不重新证明、不退还次数、不授予新的发送机会。

## 激活与轮换

PROVED 且 execution=null 不能作为激活或 Key 采用证据。Main 需只读观察最终准入的实际 execution；首次激活和候选采用仍由 Java 最终事务提交。轮换准备与后续候选来源须区分 V1 的已确认语义和 V2 的实际已准入语义，不能只改签名客户端而保留 V1 的判断条件。

待准入观察只读取原请求快照，已观察到发送事实后不把它当作执行中期限轮询。流式请求的本地截止、轻量期限读取与停止仍由对应生命周期负责。任何未知结果不能触发另一份证明或发送。

## 验证与后续

- [x] V2 bootstrap 显式选择、严格 schema、签名字节、签名前落盘、并发一次及丢回执只读组件回归。
- [x] Java bootstrap、原登记证明和历史读取的定向 PG/Redis 合同回归。
- [x] 接通 V2 实际执行观察与轮换门禁，补充真实日志重开和候选来源回归；9 文件 527 项组件通过，终态/未知/取消/过期的 4 项补充检查通过，完整基线另行记录。
- [x] 第五轮完整桌面基线 318 文件/3,859 项通过，3 项显式 opt-in 跳过；类型、lint、44 项发布合同、10 项参考分析、35 项验证器及真实 app-server 合同通过。原失败、运行输入及夹具边界见[报告](../../management/testing/results/litellm-native-main-request-registration-20261026.json)。
- [ ] 接 Python hook、显式配置和 V2 轻量期限；验证固定版本真实原生认证/预算及取消的调用顺序。
- [ ] 同次网关 JSON/SSE、桌面 SSE、多次轮换、撤权/崩溃/UNKNOWN 与全阶段性能验收。

阶段合同见 [T01](../specs/litellm-a04-t01-contract-checklist.md)。本决定不关闭 PF03/PF04、PF06/PF07 或 L01–L23，正式许可、预算和实际人民币收费仍保留各自验收范围。

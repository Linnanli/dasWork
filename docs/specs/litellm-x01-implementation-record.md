# X01 网关准入与账本正文实施记录

> 2026-10-14 方案更新：本文保留原 Java 计价/预算账本、正文、原生 Key 和桌面身份等实现证据。新 X01 改用 LiteLLM OSS 的标准 usage/response_cost、spend 与原生预算，Java 保留业务准入/一次 dispatch、正文/容量及来源关联，停止扩大 Provider 用量解析和金额结算。原账本/报告不删除，不视为新费用链已通过；本文历史“当前”与“下一步”仅代表原记录日期。新目标见 [ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)和 [实施计划](litellm-a04-implementation-plan.md)。

更新：2026-10-13。状态：实施中；账本与正文事务基础、独立网关服务认证、受限正文/恢复 HTTP、累计验收费用约束及 PRICE_V1 计算已写入。V026 原价格/终态用量证据、超界模型暂停及网关锁顺序修复已通过相关分批回归。V027 的 300 秒租约和固定 LiteLLM 原生 Key 适配器已有隔离证据。V028 已接入内部持久签发意图、加密一次性交付与撤销核对。V029 已接入独立后台 Desktop 登录及可撤销会话来源。锁定 app-server 的公开 command-auth 路径已有同一活动 turn、长工具、并发、手动本地压缩及重启恢复的协议证据；真实任务拥有者、Main 采用、完整网关准入、dispatch、可靠正文交付及真实 Provider 验收尚未完成。

依据 [总体架构](litellm-integration-architecture.md)第 4.2/4.4、5.3、6、7.1、8.4 节和 [T01 合同](litellm-a04-t01-contract-checklist.md) XAPI01–06。复用一条 task → generation → binding → request → attempt → scope/reservation/ledger/body 关系，诊断和员工调用不另建收费链。2026-10-12 后台批次不修改 Desktop、AI-free client 或 app-server；2026-10-13 先新增 Desktop 原生协议验证脚本，随后补后台 Desktop 会话来源，未修改 Desktop 生产接线。未升级既有部署，未读取用户 `.env.local` 内的真实 Key，未进行付费模型调用。

## 当前落点

| 文件 | 本批职责 |
| --- | --- |
| [V023](../../management/database/enterprise/migrations/V023__ai_gateway_accounting.sql) | 共同业务关系和严格 FK；每个实际 exchange 的请求事实、每个 attempt 的冻结周期/价格/币种/范围；预算、预留、只追加账本与事件；二进制正文、序号/偏移/摘要、容量；不可改写关联与提交时汇总核对 |
| [GatewayAccountingService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayAccountingService.java) | 受控内部账本原语；企业必配、服务有限预算、可选部门/用户预算的整月回填；同事务保存请求/范围、预留全部适用预算/正文容量并保存请求字节；UNKNOWN 保留、可信核定费用结算、防重复及冲突留痕；可靠正文确认 |
| [GatewayAccountingIT](../../management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/GatewayAccountingIT.java) | 真实 PG 并发、1 元月预算不超预留、可选层回填、迟到结算、冻结归属、重复/冲突、UNKNOWN、上界失效、跨月缺配置、UTF-8 跨字节片段、超限和重启；其他 SQL writer 不能伪造汇总或改写身份 |
| [GatewayAccountingMigrationIT](../../management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/GatewayAccountingMigrationIT.java) | 真实 V022→V023 升级、重复校验、晚期 DDL 冲突导致整份回滚后恢复；保留旧用户/checksum，不自动登记预算、绑定、服务或调用许可 |

`GatewayAccountingService` 是供准入/用量拥有者复用的内部事务原语，当前未绑定 HTTP，也不返回 Provider dispatch permit。`recordReservation` 的调用者仍必须先建立独立网关服务身份、原生 Key/binding、当前业务或诊断授权、运行资格、冻结价格/保守上界及物理空间/WAL 可用性；`settleVerified` 只接受拥有者已核定的金额及证据引用，不能直接接客户端金额字段。测试使用显式可信元数据及核定费用夹具，实际 PG 事务有效，不表示真实身份、计价或 dispatch 验收。

请求记录与预算/容量在同一事务提交。响应按二进制片段保留 UTF-8 边界，序号、偏移、真实 SHA-256 和 terminal 都需一致；同片段同内容重传保持原确认，不能扩展期限或重复占用。只有事务返回后才取得确认。terminal 释放剩余响应容量，已保存字节继续占用；正文到期仍以原 request.receivedAt 起算。最外层 ASGI 的先保存后交付、保存失败后的停止/取消、有界断流回收，以及到期清理/备份恢复尚未接入，不将底层确认等同于完整交付证据。

所有金额写入先锁 `enterprise_instance`，再锁同一 `enterprise_ai_control_state`，相关 attempt 按 ID，预算按企业、部门稳定 ID、用户/服务获取锁；首次可选账户即使原来没有行也受共同锁保护，并按发生时 scope/周期/币种回填 SETTLED 和含 UNKNOWN 的有效预留。UNKNOWN 是 reserved 的子集，不能再次累加。确认费用超过原上界时保留占用并记 REVIEW_REQUIRED，后续需价格/模型暂停及管理员核对拥有者处理；当前没有自动释放、偷偷补扣或把未知当零的入口。

用户授权的新增真实在线验收累计上限为 **CNY 1.00**，范围 `NEW_A04_T08_T13_X01_X03_ACCEPTANCE`；付费调用 **0**，费用 **CNY 0.00**。V025 已在同一 attempt 事务中接入持久累计费用约束；测试中的月预算与累计约束分别验证。正式冻结价格选择、可信 usage 来源/关联及实际出口计数尚未接通，`budgetEnforcementReady=false`，模型 POST 继续返回 `GATEWAY_ADMISSION_UNAVAILABLE`。

## 独立网关服务入口

新增 [V024](../../management/database/enterprise/migrations/V024__ai_gateway_service_identity.sql)、`GatewayServiceIdentity`、`GatewayTlsTransport`、`GatewayServiceFilter`、`GatewayExchangeService/Controller/Configuration`。底层 [ServiceTlsTransport](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/transport/ServiceTlsTransport.java) 复用实际 Jetty TLS 校验；部署和网关分别持有自己的 connector，只有实际连接生成的私有 owner/证书可以通过对应入口。普通端口、伪造证书头、Web token、仅登记部署身份的证书均不能取得网关身份。网关 connector 同样拒绝普通 Web 与部署路由；两条内部认证链不互相回退。

证书 leaf SHA-256 与不可变 gatewayId 在独立 PG 表登记。启用需受控宿主配置，不开放 Web 身份登记接口，不自动登记或授予模型权限。身份撤销不可恢复、历史不可改写；每次正文/恢复事务重新核验当前身份和证书期限，并持有共享身份锁至事务结束。request 的 gatewayId 固定关联所有者；新请求必须引用已登记身份。V023 历史记录和 checksum 原值保留，不自动为历史 gatewayId 建身份；迁移的 `NOT VALID` 外键只容纳旧记录，新增写入仍受约束。既有记录要按真实宿主归属显式配置，不能由外部请求认领。当前尚无证书轮换或跨实例恢复授权接口。

XAPI03 已绑定真实 HTTP：`PUT /enterprise/internal/ai/attempts/{id}/body/{REQUEST|RESPONSE}/{sequence}`。JSON 为 `{schemaVersion:1,byteOffset,bytes,hash,terminal}`，`bytes` 使用规范 Base64，摘要核对实际二进制字节。拒绝多余字段、缺失 offset/terminal、重复字段、类型转换及 query 参数；JSON 信封最多 6 MiB，正文片段仍最多 4 MiB，已知长度和 chunked 输入均有界。只有所有者核验及字节/摘要/容量同一事务提交后才返回确认；失败不确认，重传不会再保存或改变原期限。认证头不属于保存输入。

XAPI06 已绑定真实 HTTP：`GET /enterprise/internal/ai/attempts/{id}/recovery`，返回该网关自己 attempt 的状态、版本与两方向水位/期限，不含 Key、原正文、模型配置或重发许可。其他有效网关即使知道 attemptId 也得到 404。binding 撤销或 UNKNOWN 后仍可按原服务身份补齐证据，费用占用不因补正文消失；服务身份已撤销则正文和查询都拒绝。该行为不开放新 admission/dispatch，也不代表最外层 ASGI 已实现保存后交付。

`enterprise.ai.gateway.enabled` 默认 false；启用还须独立 TLS key/trust store、服务证书 pin 配置、币种与计费时区。`GatewayAccountingService` 现可作为受控服务 bean 复用，配置不创建预算或正文容量，XAPI01/02/04/05 仍待各自完整拥有者，固定代理模型 POST 保持关闭。

## 累计验收费用与计价计算

新增 [V025](../../management/database/enterprise/migrations/V025__ai_acceptance_envelope_and_money_precision.sql)、[GatewayAcceptanceEnvelope](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayAcceptanceEnvelope.java) 和 [GatewayPricing](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayPricing.java)。累计额度是原 attempt 的只读费用投影及固定归属引用，费用结算仍沿原 reservation/ledger/accounting event；没有第二套业务收费账本或按月重置入口。宿主将同一隔离验收环境全部 gatewayId 登记到一个固定授权；首次登记回填其全部保留 attempt，已有归属、币种、范围和金额不可更换。启动重放、新月及 Java 对象重建不重置占用；新的副本必须加入原授权。UNKNOWN/REVIEW_REQUIRED 继续占用原上界，只有原 attempt 可靠结算或确实未派发的释放才改变占用。

`recordReservation` 在共同控制锁下先检查累计剩余额度，再与月预算、原请求、attempt、固定范围和正文容量一起提交。迟到/重复/冲突结算复用原事件幂等规则，在同一事务重新投影；数据库延迟约束拒绝遗漏已登记网关 attempt、伪造汇总、错误所有者或币种。只有宿主可配置授权，没有员工/Web/网关请求自报额度或选择“跳过累计限制”的字段。`ENTERPRISE_AI_ACCEPTANCE_REQUIRED=true` 时，未配置授权拒绝新预留；Spring 启动按受控身份清单登记全部网关，缺配置或与既有授权冲突则启动失败。

V023 原账本用了 18 位小数，与既有设计的 PRICE_V1 金额 12 位不同。V025 升级先拒绝存在第 13 位及以下非零金额的历史，保持原数据和整份迁移未提交，需另行按证据处理，不能在迁移中舍入。金额改用 `enterprise_ai_money_v1`：与 `numeric(38,12)` 相同的非负范围，但基于无 typmod 的 numeric 域严格拒绝超 12 位和 ≥10²⁶ 的输入；直接使用 numeric(38,12) 会在约束执行前静默舍入，不能实现严格拒绝。原有效金额只改变表示精度，值保持；单价仍为 numeric(38,18)。Java 同样先拒绝超精度输入。

计算仅支持固定 `TOKEN_LIMIT_V1`、`INPUT_EXCLUDES_CACHE_READ_V1` 与 `PRICE_V1`。完整输入上界按输入/缓存最贵适用费率计入，总输出上界包含推理；精确十进制求和后，预留向上取 12 位，结算 HALF_UP 取 12 位。未来价格、缺来源/费项、错误单位/币种或未知 profile 均拒绝。用量解码包含固定 `DEEPSEEK_CHAT_USAGE_V1`、`DEEPSEEK_RESPONSES_USAGE_V1`，核对输入缓存分区、总数及别名一致；缓存是输入子集、推理是输出子集，均不重复相加。缺必需计费量为 unknown，明确零值可核定，未提供的推理明细仍保留 null；不从客户端金额或 LiteLLM spend 得出人民币费用。

官方 [模型价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)于 2026-10-12 核对：deepseek-flash 高峰输入/输出/缓存读取为每百万 token CNY 2/8/0.04；[Chat usage 合同](https://api-docs.deepseek.com/api/create-chat-completion/)及 [Responses usage 合同](https://api-docs.deepseek.com/api/create-response/)定义上述分区。[Responses 指南](https://api-docs.deepseek.com/guides/responses_api/)也说明总输出包含推理。这些文档支持计算合同，不能证明固定 LiteLLM、原生链、完整输入上界、取消计费或最终扣款已验收。当前计算使用显式冻结价格/用量夹具，尚未完成服务端正式选择价格、保存可信来源/证据并核对实际 attempt 的入口；不得将计算器返回值单独当作 dispatch 许可。

## 原价格、终态用量与超界暂停

新增 [V026](../../management/database/enterprise/migrations/V026__ai_attempt_pricing_evidence.sql)、[GatewayPricedAccountingService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayPricedAccountingService.java) 和 [GatewayProviderUsage](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayProviderUsage.java)。内部预留入口从 binding 所属模型和所引用的不可变价格读取原 snapshot，核对价格明细、来源引用及固定映射，按完整声明的输入/输出边界计算预留；不接受金额或更小的 prompt 估计。原 attempt 固定价格 snapshot SHA-256、configDigest、wire/usage/quantity/rounding profile 和原模型边界，新价不追改旧费用。该入口仍需准入拥有者提供实际运行资格、完整边界证据、正式适用时段价格和可信主体范围，不授 dispatch。

XAPI04 终态取证部分已绑定独立网关 mTLS：`POST /enterprise/internal/ai/attempts/{id}/usage-events`。严格信封仅有 `schemaVersion:1,eventId,providerRequestId,source:{responseHash,terminalSequence,capturedThrough}`，最多 8 KiB，包括 chunked 输入；金额、独立 usage 和自报 gatewayId 不能进入。事务重验当前服务身份及所属 attempt，读取已提交且未到期的完整 RESPONSE，按原序号拼接字节并核对整体摘要和水位。数据库也核对原会计事件、terminal/COMPLETE 水位及实际字节摘要；价格/用量证据只追加且不可改写。

解析固定 DeepSeek 的 Chat/Responses JSON 和 SSE，核对原 Provider response id、模型及终态；Chat 只接受最后一个含完整 usage 的结束片段随后 `[DONE]`，Responses 要求 created、单调递增序号、唯一且类型/状态匹配的 completed/incomplete/failed 终态，不要求 `[DONE]`。重复/冲突字段、非法 UTF-8、混入其他 response、缺终态或缺完整计费量不能变成零。解析器合同依据 [Chat API](https://api-docs.deepseek.com/api/create-chat-completion/)、[Responses API](https://api-docs.deepseek.com/api/create-response/)和 [Responses 指南](https://api-docs.deepseek.com/guides/responses_api/)于 2026-10-12 核对；它读取可靠保存的字节，尚不自行证明实际 Provider 连接来源。

费用使用原 receivedAt/原冻结价格，结算、累计投影和证据同一事务提交后才确认；同 event 同内容重放得到原确认，冲突拒绝。缺用量或响应身份/终态不匹配记录 UNKNOWN 并保留原预留。实际观察费用超过原上界，保存独立异常金额/证据，原占用保持，模型永久暂停，新 attempt 在 Java 和 SQL 层均拒绝，policyEpoch/catalogVersion 与 PENDING 控制 outbox 同事务推进；目录和授权都展示费用暂停。对象重建不会解除暂停，旧请求仍可补证；管理员按证据核对/解除拥有者待后续实现，不能靠换价格或启动重放自动解除。

V025→V026 对旧 REVIEW_REQUIRED 只登记所属模型暂停及控制事件，原金额和历史保持，不捏造历史 price context/usage/cost。`providerBillingEvidence=UNVERIFIED` 明确保留：合成响应验收不代表 Provider 最终扣款、取消收费或真实出口已核定。真实 Key 未读取，调用 0 次、CNY 0.00，上限仍 CNY 1.00，`budgetEnforcementReady=false`，模型 POST 保持拒绝。

## 验证记录

首轮 `/private/tmp/dascowork-x01-accounting-first-20261012.log`：3 项 AiJson 单元通过，12 项集成均在夹具初始化失败，未执行新账本验收。Provider 与其配置被夹具分成两次提交，违反既有延迟外键；已改为同一事务。

定位轮 `/private/tmp/dascowork-x01-accounting-recovery-20261012.log`：3 项单元、14 项真实 PG 集成全部通过，无失败、错误或跳过。随后追加 SQL 自验正文摘要/连续字节及容量明细约束，以及真实升级/回滚用例。

最终冻结回归 `/private/tmp/dascowork-x01-accounting-final-20261012.log` 于 2026-10-12 18:05:49 +08:00 完成：**3 项单元、65 项集成全部通过，无失败、错误或跳过，构建成功**。包括新账本/正文 14 项、V022→V023 升级/回滚 2 项，以及资源权威 17 项、原 T08 逐项迁移 16 项、目录 8 项、操作 8 项。账本测试中的“重启”实际为 Java 对象重建后复用同一 PG 记录，尚非 JVM/主机崩溃恢复。历史证据见 [X01 账本正文基础报告](../../management/testing/results/x01-accounting-foundation-20261012.json)，保存冻结代码、脱敏 JUnit 和成功/失败轮次，不声明实际网关身份或 Provider 调用验收。

本轮测试容器已回收，既有部署 JAR SHA-256 仍为 `4fb891895831245c6e14bbfa223a05578048c7a9c0cf49c661ec17df6a8fb25a`；既有数据库/后端未升级。普通 Desktop/client 未修改，本批不运行其检查。历史 T08 报告保留当时源码/文档哈希，本批文档变化不改写其历史证据。

服务入口首轮 `/private/tmp/dascowork-x01-gateway-service-first-20261012.log`：3 项单元通过，14 项账本集成通过，11 项 HTTP 中 10 项通过、1 项拒绝码断言失败。网关 connector 上请求部署路径被前置部署 filter 以 `SERVICE_CHANNEL_REQUIRED` 拒绝，原断言预期 `SERVICE_ROUTE_DENIED`；拒绝事实正确，修正测试预期，未放宽服务路径或权限。重跑 `/private/tmp/dascowork-x01-gateway-service-recovery-20261012.log`：3 项单元、11 项真实 HTTP 和 2 项 V023→V024 迁移/回滚全部通过，无跳过；随后冻结 44 个代码/迁移/配置及测试源文件，补充原部署和 Web 权限回归。

扩展回归 `/private/tmp/dascowork-x01-gateway-service-final-20261012.log`：6 项单元通过；46 项集成中 43 项通过、3 项失败，整轮构建失败，未记作全部通过。新网关 HTTP/账本/两组迁移和原部署协调 10 项均通过，实际部署执行 5 项中 4 项通过；其中一项原用例的节点在 45 秒等待内未 READY，已清理的该实例未保留启动日志，原因尚未确定。两项 Web 用例在初始化即失败，原因是测试仍断言迁移停在 V020；已将其基线补到 V024，生产服务实现不变。保存原整轮九份 JUnit 和第一次冻结哈希，再只重验这三项；不改写首次失败或将未执行的 Web 权限断言称为通过。

定向复验 `/private/tmp/dascowork-x01-gateway-service-final-repair-20261012.log`：3 项集成全部通过、构建成功，无失败/错误/跳过；包含原物理节点/工作者恢复用例，以及已补迁移基线的两项 Web audience/内部拒绝测试。未更改节点等待时限、生产服务或部署实现。去重后覆盖 **6 项单元、46 项不同集成用例均通过**，是整轮失败后定向复验所得，不宣称一轮整体全绿。初次节点未 READY 的根因未确认，不能凭重跑成功将其写成已定位/修复。当时的 [独立网关服务与正文恢复报告](../../management/testing/results/x01-gateway-service-20261012.json) 保留全部成功/失败轮次、两次冻结快照、原整轮 9 份及复验 2 份 JUnit 的脱敏元数据。第二次冻结只更改 Web 测试基线，其余 43 个代码/配置/迁移/测试源保持原哈希；最新报告另核对 95 个相关源码/文档。历史基础报告继续保留原证据并标记历史快照。

累计费用首轮 `/private/tmp/dascowork-x01-pricing-envelope-first-20261012.log`：8 项计价单元通过，3 项迁移通过；22 项账本中 20 项通过，1 项断言失败、1 项夹具错误，整轮构建失败。并发测试的第二身份登记遗漏既有服务要求的短事务，尚未进入并发额度断言；另一个 SQL 绕过测试实际在 COMMIT 被延迟约束拒绝，Spring 返回 TransactionSystemException，原断言错误地要求 DataAccessException。修正这两项测试，业务实现与限制不变，并保存首轮三份原 JUnit 及 42 个源码快照。定位轮 `/private/tmp/dascowork-x01-pricing-envelope-recovery-20261012.log`：8 项单元、25 项真实 PG 集成全部通过，无失败/错误/跳过。

补充真实 Spring 宿主累计策略启用/重放及缺配置拒绝测试后，冻结 48 个源码/配置/迁移/测试文件。最终 `/private/tmp/dascowork-x01-pricing-envelope-final-20261012.log`：**17 项单元、59 项集成全部通过，无失败、错误或跳过，整轮构建成功**。集成包括账本/累计费用 22、V024→V025 迁移 3、真实网关 HTTP 12、原 V022→V023 与 V023→V024 迁移各 2、目录 8、操作 8、Web 权限 2。测试后 48 个冻结哈希匹配，既有部署 JAR 仍为原 SHA；验证报告见 [X01 计价与累计费用报告](../../management/testing/results/x01-pricing-envelope-20261012.json)。旧网关报告保留原 95 个哈希与全部失败/通过证据，标为历史，不改写为当前源码通过。没有实际网关 JVM/主机崩溃、正式计价来源、native Key 采用、派发或付费调用验收。

此前一个执行轮次因模型服务返回 `Selected model is at capacity. Please try a different model.` 中断，Goal 曾被标 blocked，随后已恢复 active。该次中断不是人民币上限触发，也不是等待真实 Key 配置；当时已可继续实施，不要求用户补交凭据。后续再次出现的容量中断见 V028 终态记录。

用量证据首轮 `/private/tmp/dascowork-x01-usage-evidence-first-20261012.log`：15 项单元通过，48 项集成中 47 项通过、1 项断言失败。预留原语返回 `0.0028`，测试误将其与 `0.002800000000` 作字符串比较；改为精确十进制金额比较，业务金额/舍入/约束不变。首轮六份原 JUnit、25 个冻结源码哈希保留，整轮失败不记为通过。

扩展轮 `/private/tmp/dascowork-x01-usage-evidence-final-20261012.log`：24 项单元通过，81 项集成中 80 项通过、1 项初始化错误，整轮失败。真实 PG 报死锁：网关容量创建持有 AI 控制锁，外键等待 enterprise_instance，与企业命令/工作者的实例→控制顺序相反。另一进程的原 SQL 未保留，不宣称已取得该 PID 的完整调用栈。修复网关账本、累计约束、价格与证据、HTTP、启动配置，统一先锁企业实例再锁 AI 控制与身份/请求；新增真实 PG 并发用例固定持有实例锁、确认网关等锁期间控制行仍可被实例拥有者取得，然后两者提交。原 16 份 JUnit 和 102 个冻结哈希保留。第一次修复轮日志已记录 24 项单元、操作/目录各 8 项通过，随后主动停止，以把发现的启动身份登记顺序一并修正；整轮未完成，日志与该次冻结哈希保留，不复用后来覆盖的 JUnit 冒充本轮完整通过。

第二修复轮 `/private/tmp/dascowork-x01-usage-evidence-repair-2-20261012.log`：24 项单元通过，82 项集成中 81 项通过、1 项新观测断言失败，无错误/跳过，完整构建仍失败。网关 HTTP 19 项全部通过，未再出现容量/实例死锁。新并发测试在同一事务反复读取 pg_stat_activity 的首次快照，未刷新当前等锁状态；按 [PostgreSQL 17 统计快照说明](https://www.postgresql.org/docs/17/monitoring-stats.html)在每次观察前调用 pg_stat_clear_snapshot，仅修改测试。该轮 16 份原 JUnit 和 102 个冻结哈希保留，后续只复验受影响六项集成及相关单元；业务代码哈希保持，不反复扩大检查范围。

定向复验 `/private/tmp/dascowork-x01-usage-evidence-observation-20261012.log`：**24 项单元、6 项原价格/用量/锁顺序集成全部通过，构建成功，无失败、错误或跳过**。较前一轮只改变观测测试，其他 101 个冻结文件保持原哈希；复验后 102 个哈希均匹配。去重后 24 项单元、82 项不同集成全部覆盖通过，来自完整轮失败后的定向修复，不宣称一轮整体全绿。报告见 [X01 用量证据与暂停验证](../../management/testing/results/x01-usage-evidence-20261012.json)，保存全部轮次、冻结哈希和原 JUnit；V025 报告标为历史并保留原数据。

前端仅添加费用暂停的中文原因文案。pnpm test:typecheck 因 fetch failed 未运行，pnpm lint 在同一下载停滞后中止；改用仓库现有 node_modules 工具，测试 TypeScript、页面源码 TypeScript 和 oxlint 均通过，不宣称 pnpm 完整脚本、生产构建或浏览器回归已执行。既有部署 JAR 保持原 SHA，既有数据库/服务未升级；Desktop/client/app-server 未改，未进行真实 Provider 付费调用或最终账单验收。

## 300 秒租约与固定原生 Key 协议

新增 [V027](../../management/database/enterprise/migrations/V027__ai_binding_leases.sql) 和 [GatewayBindingLeaseService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayBindingLeaseService.java)。原 binding 只允许一个固定 lease，task/generation/session/execution 归属、首次签发时间不可改写；issued/renewed/expires 使用 PG 时钟，每次有效期严格为 300 秒。重放不改期限，续租按 sequence 做 CAS，并重新核验任务/代次/binding 的活动状态及模型费用暂停。过期或撤销后不能借原 binding 新建租约。转换事件只追加且提交时须完整；外部 SQL writer 也不能延长期限、倒填时钟、换主体或省略事件。V027 同时把共同 SQL 控制锁统一为实例→AI 控制，覆盖此前只在 Java 修正的顺序。

该服务是内部时间约束原语，没有 Web 入口。它没有建立真实员工/诊断会话、操作系统执行实例或当前有效权限，也没有给模型运行资格和 dispatch 许可。正式任务拥有者和 XAPI01/02/05 仍须接入；租约撤销提交后，原生 Key 删除及核对要由持久凭据协调链执行，不能把租约转换当成远端删除成功。

新增 [LiteLlmAdminAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/LiteLlmAdminAdapter.java)，仅实现私有 LiteLLM 管理协议，不执行推理。生成固定 `duration=300s`、一个非空内部模型路由、对应 Responses/Chat 端点和不可混用的 credential/binding metadata，禁止轮换、邀请和空模型。使用精确 alias/full-object 查询核验原生哈希、模型、端点、归属及期限；删除仅使用此前已核验的原生哈希，再查询确认缺失。一次 TLS 连接仅发送一次管理请求，校验证书链、主机名及 leaf pin，不自动重试、重定向或发送到其他源。请求在 PG 事务外；错误统一保留为结果待核对，不把查无对象当作重发原 create 的许可。

实际协议依据固定镜像内 `key_management_endpoints.py`（SHA-256 `122a186679c4b840672e230d9b5fcca48165aaa38ef8c8c8bf8d72121d3c7daf`）及 [官方 Virtual Keys 说明](https://docs.litellm.ai/docs/proxy/virtual_keys)。V027 交付时仍仅有临时回调，持久意图、加密一次性交付及超时清理由下述 V028 接续；所属 Main 的实际采用确认仍未实现，不宣称凭据生命周期已经完成。

原生 Key 集成首轮测试编译失败，修正显式 imports 后遇到测试专用 internal Docker 网络无宿主端口映射；改用专用 bridge 且所有发布端口仅绑定 127.0.0.1。随后固定镜像拒绝 `--ssl-keyfile`，服务未启动且 Key 用例未执行；改为实际 CLI 的 `--ssl_keyfile_path` / `--ssl_certfile_path` 后 HTTPS 服务已启动。失败日志、当轮源哈希和原始 JUnit 保留，不把启动错误记作 Key 协议通过。首次修复轮租约 7 项、迁移 2 项已通过，但构建因原生测试容器启动失败而失败；不记为整轮成功。

原生终态轮 `/private/tmp/dascowork-x01-native-key-lease-cli-20261012.log`：24 项单元、`LiteLlmNativeKeyIT` 6 项集成全部通过，构建成功，无失败/错误/跳过。实际固定镜像生成、精确查询和删除均执行；有限 Key 调用管理路由得到 403，真实五分钟后同 Key 得到 401。五分钟用例耗时 301.165 秒，没有倒填测试时钟；同一 PG 租约已过期且不能续期或重建。真实 native create 已提交后丢失响应，精确 alias 查询找回原 Key，管理发送计数仍为一次。

新增直接 SQL writer 并发回归后，`/private/tmp/dascowork-x01-native-key-lease-regression-20261012.log`：24 项单元、92 项 PG/HTTP/迁移/目录/授权/操作/Web 集成全部通过，构建成功，无失败/错误/跳过；其中租约 8、租约迁移 2、账本 22、网关 HTTP 19。相较原生成功轮仅增加租约测试，生产代码及原生 Key 测试哈希保持，最新 110 个冻结源哈希全部匹配。两轮去重为 **24 项单元、98 项不同集成全部通过**，不宣称由一条命令覆盖；38 份原始 JUnit 和五轮冻结记录保存。验证报告见 [X01 原生 Key 与租约](../../management/testing/results/x01-native-key-lease-20261012.json)，V026 报告标为历史并保留原记录。41 个日志中确认归属本批的容器已查无残留；既有部署 JAR 不变，未升级生产数据库或服务，真实 Provider 费用 CNY 0.00。

## 持久签发与一次性交付

新增 [V028](../../management/database/enterprise/migrations/V028__ai_native_credential_intents.sql)、[GatewayCredentialService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayCredentialService.java) 和 [GatewayCredentialDeliveryStore](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayCredentialDeliveryStore.java)。固定原 credential/delivery、task/generation/binding/lease、session/execution、协议、路由及 alias；PG 只保留原生摘要和交付密文摘要，没有 Key 明文或密文材料。只追加事件及提交时完整历史核对约束其他 SQL writer，不能改归属、延长期限、复活或编造转换。V028 允许 PENDING binding 先准备原租约；正式当前租约核验仍要求 ACTIVE。

签发者先提交 ISSUING→ISSUE_UNKNOWN 和原 sendStartedAt，再在 PG 事务外调用一次原生 create；并发或重建 Java 对象都不能重新取得发送机会。未知结果经过原 PG 时钟的 30 秒等待，只查原 alias；查无对象仍保留未知，不代表请求从未执行。查询找回 Key 时只能保留原哈希、撤销并核对删除，不能找回明文或重新激活。正常签发核实有限原生期限、原上下文及实际临时密文发布后，才在同一事务登记交付、将 PENDING binding 转 ACTIVE 并保存凭据状态；PG 提交失败不开放 binding，并删除临时副本。

独立临时 Redis 使用 AES-256-GCM；原 credential/delivery/session/execution/指纹和期限全部参与 AAD 认证。交付窗口最长 30 秒且不超过原 Key/租约；SET NX 保证重放不能覆盖或重新计时。领取者先提交 CLAIMING，再在事务外原子 GETDEL，最后重新核验原上下文并提交 CLAIMED，才进入临时回调。Redis 丢失、密文替换、提交失败或领取响应丢失均不还原明文或消费权；错误领取者在消费前拒绝。临时字节/字符数组在失败或回调结束后清除，不声称 JVM String 内存已擦除。

撤销先提交企业状态和交付失效，再执行 Redis/原生清理。原生 delete 回执丢失保留 PENDING，后续精确原查询确认缺失；只有已知原哈希且删除事实核实后才记 CONFIRMED。仅未发送的原意图可直接确认不需远端清理。交付或 Key 实际到期可由内部核对入口永久失效，并核对原 Key；当前没有自动调度器、HTTP、桌面入口或真实拥有者接线。UUID 匹配是内部关联约束，不能替代人/会话/OS 实例认证、当前权限或 Main 采用证明。

首轮 `/private/tmp/dascowork-x01-native-credential-first-20261012.log` 已构建成功：24 项单元、30 项集成全部通过，无失败/错误/跳过。包含初版凭据链 11、V028 迁移 2、租约 9、V027 迁移 2及固定原生 Key 6；原生五分钟到期实际执行。115 个冻结源哈希及 10 份原始 JUnit 已在源改动前归档。随后只改两个凭据服务和两个原生测试文件，补 PG 时钟等待、失败数组清除、交付窗口/提交/并发/未知缺失及管理响应绝对期限；该首轮不单独代表修订后源码完整通过，最终结果按后续报告登记。

最终 `/private/tmp/dascowork-x01-native-credential-final-20261012.log` 构建成功：**24 项单元、100 项集成全部通过，无失败/错误/跳过**。其中完整凭据链 15、V028 迁移 2、网关 HTTP 19、账本 22、原价格 6，另含目录/授权/操作/Web 和历史迁移回归。新的慢响应测试逐字节延迟真实 HTTPS 响应，验证一次管理请求的 10 秒绝对期限，不因每次收到字节重新计时，发送计数始终为一次；用例含故障代理退出共 13.061 秒。首轮原生到期用例实际耗时 301.435 秒。

两轮去重为 **24 项单元、117 项不同集成用例通过**，不是一条命令覆盖全部。修订后的两个凭据服务已由最终完整 15 项重验；租约、V027/V028 迁移和原生管理生产适配器哈希与首轮相同。去掉新增慢响应方法后，原生测试源完整复原首轮 SHA-256，原六项验收行为未改。29 份原始 JUnit、两次 115 文件冻结及全部终态日志元数据已保存；当前 [X01 凭据交付验证报告](../../management/testing/results/x01-native-credential-delivery-20261012.json) 接续 V027 历史报告。47 个日志中确认归属本批的测试容器均查无残留；既有部署 JAR 原 SHA 保持，未升级既有服务/数据库，未读取真实 Provider Key，付费调用 0，费用 CNY 0.00、上限 CNY 1.00。

截至 2026-10-12 22:14:19 +08:00，不依赖用户补交凭据或提高预算，也没有正在卡住的测试进程。原任务最近连续三轮均因 `Selected model is at capacity. Please try a different model.` 失败，Goal 当时为 blocked；这次自动推进中断来自模型服务容量，与已独立跑完的本地验收、人民币上限和 Provider 凭据无关。原中断记录保留在 V028 报告；2026-10-13 已核对 Goal 恢复 active 并继续实施。此前锁顺序死锁和容器启动问题的历史证据仍保留，实际期限等待不等同于执行停滞。仍需持续清理调度、当前 lease/task 撤销联动、真正主体及实例证明、Main 采用与完整准入；这些范围未验收，X01/T08 和整体目标尚未完成。

## 2026-10-13 原生 command-auth 协议验证

新增 [原生凭据刷新验证脚本](../../desktop-app/scripts/verify-native-provider-key-refresh.mjs)，使用当前协议锁定的 `codex-cli 0.158.0-alpha.2.1`、真实 stdio AI-free client 和原生动态工具请求。采用公开 `model_providers.<id>.auth` 配置，通过固定命令获取 bearer token；刷新间隔为 1000 ms。没有修改 app-server、Main 推理代码或生成协议，也没有创建 Desktop LLM client。

隔离内存凭据服务与计数 Responses 夹具只监听本机，每份合成 Key 的原始有效期为 300 秒。两个任务在同一个原生连接中分别使用自己的 provider、binding 和 Key。工具请求实际保持后，发布替换 Key，再返回原工具结果；两次模型请求保留原 thread/turn，实际认证头从旧 Key 变为新 Key，每个任务恰好两次 POST，无 401 恢复或重复请求。长等待轮实际保持 **303.599 秒**，旧合成 Key 的期限没有延长。

随后执行真实 `thread/compact/start`，收到 contextCompaction item 和成功终态，下一次模型请求使用新 Key。关闭原生进程、重新连接并恢复原持久 thread 后，新 turn 同样使用最新 Key 和新的 binding。每个扩展轮合计 6 次模型 POST、6 次 auth-command 读取，全部认证通过。长等待轮实际扫描原生隔离目录的 105 个文件、8960327 字节，未发现任何本轮合成 Key 明文；该结论只覆盖被扫描的文件。

长等待轮后发现原 transport 的 disconnect 最长等待 250 ms，单凭方法返回不足以证明进程已退出。脚本追加独立 close 事件核验，并在最终快速轮中确认两次原生进程退出后才删除隔离目录。原长等待轮源码已单独归档；各轮结果和源码哈希分别保存，不能把后续源码当作长等待轮实际执行版本。

这些结果只证明锁定 binary 的公开配置路径可用于上述原生流程。真实 LiteLLM Key、企业会话/实例、Main 交付和实际采用确认尚未接入；自动或远端压缩、持续目标自动新 turn、辅助推理、子任务及其他模型入口仍待验证，G01/G02/G03 均保持未合格。付费调用 0，费用 CNY 0.00，上限 CNY 1.00。当前 [原生 command-auth 验证报告](../../management/testing/results/x03-native-command-auth-20261013.json) 记录分轮证据与 Desktop 基础检查状态；V028 报告保留 2026-10-12 的历史源码和中断记录。

Desktop lint、类型检查及最终脚本 lint 均通过。首次 `npm test` 出现多项超时和 Pipe 相关失败，测试尚未完整结束时只中断经本轮日志及父进程核实的 Vitest，保留原日志和 exit 130；不记为通过。随后允许测试本机 IPC，并将 Vitest 并发限制为两个 worker，原断言、时限及测试源码均未修改：265 个文件、2668 项测试通过，另有 3 个文件/3 项测试跳过；耗时 515.15 秒。这是两项环境条件一起变化后的复验，不据此宣称每个初始失败的根因已分别定位。随后完成 `npm test` 其余三组脚本检查，分阶段结果记录于报告；不是一条原始 `npm test` 命令整体通过。本轮没有进行真实 Electron、员工调用或付费 Provider 验收。

## 2026-10-13 Desktop 后台会话来源

新增 [DesktopAuthController](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/DesktopAuthController.java) 的六个固定 `/desktop/auth/*` 入口和 [V029](../../management/database/enterprise/migrations/V029__ai_desktop_session_authority.sql)。普通/重置码登录继续复用现有密码、RESET 校验和限流，由服务端固定 DESKTOP audience 与实际 Sa-Token device；客户端不能选择 audience、主体或会话引用。即使管理员通过 Desktop 登录也不能调用 Web 配置及模板接口。普通会话保留原 8 小时绝对期限，无空闲续期；受限会话保留原临时凭据批次/期限，只允许 me、改密、退出。

持久企业公开标识与每次会话引用分开保存，PG 只存 token 指纹、原主体、认证版本、期限及永久撤销历史；明文留在 Sa-Token/私有 Redis。Desktop 签发在 PG 事务外操作 Redis，再在短 PG 事务内核对原版本并登记来源。后台原语先查实际活会话，再在提交事务内核对 PG 原来源与当前账号，不能以客户端 UUID 代替身份。来源登记失败不返回 token，并清理已创建会话；退出先提交撤销再清理 Redis。

INITIAL/RESET/RECOVERY 改密以及正常自主改密继续换发 DESKTOP/NORMAL。临时凭据消费、认证版本递增及旧 Web/Desktop 来源撤销在同一业务事务内提交。本轮修正提交后换发竞态：命令回执冻结本次提交的 authVersion，账号后来再次变化或新会话重放历史改密命令时不能获得新 token；旧回执缺该元数据也拒绝换发。回应丢失通过新密码重新登录，不恢复历史 token。已删除账号的 Desktop 会话统一按未认证处理，停用后重新启用不能恢复旧来源。

首轮 18 项定向单元、38 项真实集成全部通过，无跳过。补账号停用/重启用、角色变化和删除检查后，最终后端全单元 **160 项通过，另有 1 项原有跳过**；相关集成 **75 项通过，无失败或跳过**：37 项真实 Spring HTTP/PG/Redis 合同（其中 12 项新增 Desktop/换发边界）、2 项 V028→V029 迁移、8 项命令、8 项操作、20 项凭据。迁移保留原 Web 来源/checksum，重复运行不换企业标识，晚期 DDL 冲突整体回滚后可重试。换发竞态使用指定 PG 边界故障注入，操作/凭据回归保留既有活会话传输夹具；不将这些局部夹具宣称为完整原生联调。8 小时原期限检查不代表真实等待了 8 小时。

两轮源码、原始日志及 JUnit 在覆盖前分别归档；最终 48 个冻结源码哈希全部保持匹配。18 个明确归属的测试容器已由独立只读清点确认不存在。既有部署 JAR 保持原 SHA，未应用迁移或升级既有服务，未读取用户真实 Provider Key，付费调用 0、费用 CNY 0.00、上限 CNY 1.00。结果见 [Desktop 会话验收报告](../../management/testing/results/x03-desktop-session-authority-20261013.json)。本轮只改后台及合同，没有新增 Desktop 生产接线；已有原生协议和 V028 报告保留原执行源码哈希，以历史快照继续引用。

本轮属于 **progress**。会话来源尚未接入 task/generation/binding/租约/Key，Main 私有存储、preload/shared 白名单、实例挑战与 OS 密钥证明、真实采用确认和完整 dispatch 仍未完成。G01/G02/G03、预算运行资格及模型入口继续保持未合格/关闭；X01/X03 与 T08–T13 整体未完成，Goal 保持 active。

## 2026-10-13 Main 私有企业会话与实际桌面入口

新增 Main `enterprise/`、shared 严格合同和 preload 白名单，接通 V029 六个真实身份入口及同窗口 requestId 取消。Main 生成改密命令 UUID、即时读取自主改密版本；系统加密文件只含密文，活动凭据与待确认退出分开保存。恢复先查原来源 me，拒绝地址移植、期限/用途/主体/来源不符；退出未确认时阻止新登录。取消已知迟到回应或采用后回应会清除并撤销该 token。安全存储不可用、Linux basic_text、损坏密文及文件权限异常均失败关闭，不使用明文兜底。

企业模式由 Main 的固定启动地址选择；非空无效配置不回到个人模式。企业模式不构造个人推理运行时、不注册个人模型/历史/跟进 IPC，也不执行个人数据迁移。Renderer 在 Main 明确返回个人模式后才加载个人 App；企业账户页面支持密码/重置码登录、受限改密、自主改密、刷新、取消和退出，秘密不进入 localStorage，token/来源引用/完整配置不回传 Renderer。受管模型链尚未就绪，企业界面不开放模型调用。

首批 35 项定向单元通过；新增 IPC/界面后 48 项中一项发现账户刷新关闭改密表单，修正后 48 项全绿。完整桌面 Vitest 限两个 worker、允许本机 IPC：270 个文件、2716 项通过，原有 3 个文件/3 项跳过；523.98 秒。另三组基线分别为发布合同 44、参考分析 10、原生 verifier 23 项通过；记录分阶段命令，不记作一条 npm test 整轮通过。真实企业 Electron 用例最终通过系统 safeStorage/真实 Java/PG/Redis 的登录、首次和自主改密、原来源 token 指纹核对、重启恢复、撤销、取消和退出，并验证个人目录入口关闭。四次先行失败分别为缺隔离运行标签、Docker 不在非登录 shell PATH、Playwright 求值不支持动态 import、求值无 require；原失败与成功证据分开保留，未改变断言或时限。

个人模式追加复验保留两次启动失败：全局 CLI `0.162.0-alpha.17.2` 被现有版本校验拒绝；把锁定的完整 CLI 传给仅供独立 server 替身使用的 `CODEX_APP_SERVER_BIN`，导致缺少 `app-server` 子命令。随后仅在隔离测试进程 PATH 中选择锁定的 `0.158.0-alpha.2.1`，按正常 CLI 启动路径完成现有个人聊天用例，1 项通过、7.1 秒。本机合成 Responses 上游收到请求并返回预期文本，未放宽版本校验、断言或超时，不代表真实付费调用。最终 lint 为 0 错误、584 项既有格式警告，typecheck、build 和原生边界检查通过。

结果见 [Main 私有会话报告](../../management/testing/results/x03-main-private-session-20261013.json)。最终 73 个冻结源和 4 个构建产物均保持哈希匹配，12 个明确归属的实际测试容器独立核对无残留。测试入口脚本最后仅作 lint 所需的顶层循环整理，其当前哈希单独列出，语法与 lint 检查通过；成功整轮执行记录对应整理前的入口版本。实际系统加密只在本机 macOS 验证；八小时期限未真实等待，同时磁盘/远端故障后的崩溃恢复尚未补验。会话来源仍未接 task/generation/binding、OS 实例挑战、V028 网关 Key 领取/实际采用、完整 dispatch 或员工模型链；G01/G02/G03 与付费资格保持未合格，费用 CNY 0.00，上限 CNY 1.00。Goal 保持 active，本轮属于 progress。

## 2026-10-13 Main 会话崩溃恢复与竞争进程退出

Main 使用或恢复 bearer 前，先在原加密文件中提交 OPEN；正常关闭等待在途请求排空，且存储无未解决故障时才提交 CLEAN。旧格式或未正常关闭的活动会话不自动恢复，先登记原地址待退出意图。服务器尚未确认退出时，新登录和 me 均不能越过该意图；存储故障也不能把旧磁盘状态标为 CLEAN。企业模式同时对原配置目录取得单进程锁，它只解决本机并发写入，不作为实例或调用资格证明。

58 项 Main/preload/Renderer/关闭定向单元通过，包含新增的 OPEN 提交失败、旧格式和中断会话、同时磁盘/远端失败、关闭故障及正常 CLEAN 恢复边界。真实 Electron 首轮停在竞争进程退出断言：观察到第二个进程拿锁失败，却没有 ready，因此放在 whenReady 中的退出逻辑无法执行。修正为拿锁失败立即退出，保留原 10 秒断言；后续真实 Java/PG/Redis/Electron 用例通过，1 项、1.1 分钟。它包含实际目录 chmod 拒写、退出传输 503、远端 token 仍活动、SIGKILL 确认、重启只重试原退出且阻止新登录、恢复传输后 PG 撤销，再由用户重新登录。

钥匙串疑虑已用实际启动分支和运行参数核对排除：本用例显式指定 executablePath，Playwright 不加载其默认 Electron loader；实际断言 use-mock-keychain 不存在、password-store 不是 basic。没有添加模拟加密、改动生产系统存储配置或删除系统钥匙串。普通重启、改密、撤销、取消和个人入口关闭继续由同一真实用例验证。两轮共 8 个归属明确的测试容器已独立核对无残留，既有部署 JAR 原哈希保持不变。

首轮完整桌面单元保留三处失败：图片保存使用固定 20 ms 等待尚未完成的 FileReader；Git 拒绝推送用例的裸仓库 HEAD 默认分支不匹配 master，使准备阶段先失败；一项源码读取测试在并行构建期间超时。前两处仅修正测试准备和完成事件等待，保留实际 FileReader、MIME 断言和真实 Git 非快进拒绝；三文件 26 项定向复验通过，不放宽超时或跳过断言。最终全量回归单独运行，270 文件、2724 项通过，原有 3 文件/3 项跳过，363.82 秒。结果和原失败见 [崩溃恢复报告](../../management/testing/results/x03-main-session-crash-20261013.json)。原 Main 报告保留当时源码哈希与尚未补验项，后续结果另列，不改写历史成功来源。

本轮仍为 progress，未读取真实 Provider 凭据、未付费调用，新增费用 CNY 0.00、用户累计上限 CNY 1.00。Main 会话崩溃边界不关闭 OS 实例/签名挑战、真实任务/代次/binding、网关 Key 采用和一次性 dispatch，也不关闭 T08/X01/X03/T13。Goal 保持 active。

## 2026-10-13 实例挑战、签名与原 Desktop 来源

V030 增加不可变挑战和实例证明历史，后台 `execution/` 仅接受当前 NORMAL Desktop 来源。服务端选择 UUID、nonce 和 PG 60 秒原期限，Main 进程内 Ed25519 密钥签名覆盖固定方法、路径、正文摘要、原来源与实例；挑战消费与登记同事务提交。重复挑战保留原信息，换公钥冲突；登记丢回执只查询原实例，不重发签名。受限用途、撤销、过期、外来来源、错误签名及提交故障不产生有效登记。结果固定 `runtimeQualified=false`；相关任务/模型入口继续关闭。协议详见 [持有证明 V1](litellm-execution-proof-v1.md)。

67 项 Main 定向单元、2 项 Java 签名单元通过；43 项真实集成包括 41 项 HTTP 合同和 2 项 V029→V030 迁移，无跳过。新增 HTTP 覆盖原来源、重复请求、并发消费单赢家、8 个待消费挑战上限、提交失败回滚、撤销拒绝及真实等待 60 秒到期。迁移保留原 Web/Desktop/企业标识和 checksum，不制造实例授权；重复升级及晚期 DDL 整体回滚通过。

最新全量桌面 Vitest 为 271 文件、2748 项通过，原有 3 文件/3 项跳过，449.06 秒；全量 lint 0 错误、584 项既有警告，类型/生产构建与原生边界通过。首轮真实用例因夹具仍检查 29 条迁移而停在启动，实际为 V030 的 30 条；保留原失败/trace，只更新期望数。第二轮沿用同一生产构建，实际 Electron→Java/PG/Redis 用例 1 项通过、报告时长 1.7 分钟。它验证 Main Node 签名被 Java 接受、绑定原来源、正常重启新密钥，以及原有改密、撤销、取消、实际磁盘拒写/退出故障/SIGKILL 恢复和个人目录关闭。实际 macOS safeStorage 无 mock-keychain/basic 参数。

两次实机验收均写出独立 acceptance JSON；98 个最终源码及四个构建产物哈希保持匹配。六个明确归属的 Java 测试容器和两个实机 Compose 项目由独立只读核对确认无残留。旧部署 JAR 原哈希保持，未升级既有部署，未读取真实 Provider 配置，付费调用 0、费用 CNY 0.00、上限 CNY 1.00。原报告保留原执行来源，最新结果见 [实例持有证明报告](../../management/testing/results/x03-execution-instance-proof-20261013.json)。本轮为 progress；OS/软件资格、真实任务归属、V028 Main 采用和完整 dispatch 仍待实现，Goal 保持 active。

## 2026-10-13 任务登记 WIP 与新会话接续

V031 和 `DesktopTaskProof/Service/Controller` 已写入工作区：原 NORMAL Desktop 会话与实例证明签名创建 task 元数据，永久 owner、企业内 thread 唯一登记、挑战消费、原操作回执和审计同事务提交。Main `EnterpriseExecutionIdentity.createTask` 使用进程密钥和独立任务挑战；丢回执查询原 operation，账号切换丢弃迟到结果。尚无真正的 app-server thread/lifecycle 调用者及本地 owner 索引，登记结果固定不授运行资格，generation/binding/lease/Key/模型入口继续关闭。

本批 90 项 Main 定向单元和 4 项 Java 签名单元通过。51 项真实集成中 47 项通过、4 项失败，无跳过；两组迁移各 2 项通过。失败均为 `EnterpriseContractIT` 的任务表总行数断言；并发 HTTP 已实际返回 200/409。当前怀疑夹具 `reset()` 通过用户级 CASCADE 清掉新 owner，却没有显式清理无 user FK 的 V023 task 父记录，造成跨用例遗留；尚未修复复跑，不能认定本批已验收。下一会话先定位该隔离问题，再保留原断言修复并复验。

新 `enterprise-task.e2e.ts` 尚未运行，它是生产 Main 类在 Node 中与真实 Java 的控制请求互操作测试，不能当作真实 Electron 原生 thread 资格；新代码的类型检查、lint、生产构建、全量 Desktop 和 V031 Electron 回归也尚未完成。完整交接与失败 XML/日志位置见 [任务交接报告](../../management/testing/results/x03-desktop-task-handoff-20261013.json)。本批 8 个明确归属的测试容器已独立确认全部不存在，旧部署 JAR 未变，未读取 Provider 配置或进行付费调用，累计费用 CNY 0.00，上限 CNY 1.00。T08/X01/X03/T13 和总体 Goal 仍未完成。

## 2026-10-13 任务失败修复与真实 native 本地归属

已确认四个任务总行数失败来自测试隔离：V023 task 的 subject_id 没有 sys_user 外键，原 reset 的 CASCADE 只清掉 V031 owner 而留下 task 父记录。仅在 reset 中显式清理 enterprise_ai_task，保留原四项断言及生产迁移/约束；最终 4 项 Java 签名单元、51 项真实集成全部通过。生产 Main 类在 Node 中与真实后台互操作用例也已通过，原失败 XML、日志与前版测试 JAR 全部保留，详见 [任务修复报告](../../management/testing/results/x03-desktop-task-repair-20261013.json)。

Main 增加系统加密的永久本地 owner 索引及独立企业 native 目录，按 enterprise/subject/原 operation/clientTask/nativeThread/receipt 固定关联。真实线程由锁定 app-server 创建；丢回执只查原 operation。历史读取先核对当前真实会话与本地 owner，交付前再次检查账号切换；索引损坏、缺失或指向符号链接均拒绝，不认领或删除历史。Main/preload/shared 仅开放三项任务元数据能力。

真实 Electron、系统 safeStorage、锁定 binary、Java/PG/Redis 用例通过实际 native 创建及后台登记、同操作不重建、不重复 HTTP 创建、外来主体隔离、退出后的迟到回执拒绝和新会话查回原登记。此前真实失败保留：锁定 native 在零 turn 时没有生成持久 rollout，关闭进程后读取原 thread 返回 -32600；显式 paginated 模式也不能改变此行为。修正后的 Main 明确返回 nativeHistory=UNAVAILABLE，仍可核对原任务登记，不新建 thread、不伪造历史。该结果不证明原生上下文重启恢复合格。

本阶段 123 项定向单元通过；类型、严格 E2E 类型、构建和 scoped lint 通过。最新全量 Vitest 单独运行：275 文件、2799 项通过，另有 3 文件/3 项原跳过，270.75 秒；全量 lint 为 0 错误、584 项既有警告。此前并行 lint 的整轮保留一项历史回放 5000ms 超时；整个 App 文件单独复验 125/125 通过，随后不并行重型检查的完整复验通过，未改断言或超时，不据此宣称所有历史超时的根因均已证明。发布合同 44、参考分析 10、原生 verifier 23 项通过；发布合同初轮有一项沙箱本机监听 EPERM，允许隔离 HTTPS 监听后原用例通过，原日志保留。各组分阶段执行。当前构建真实 Electron 身份/磁盘故障/SIGKILL 恢复回归另有 1 项通过。源码与构建 251 项在开始下一阶段前保持哈希匹配，现有部署 JAR 未变。结果见 [真实本地归属报告](../../management/testing/results/x03-native-thread-owner-20261013.json)。

用户已恢复真实 Provider 配置，开发验收读取配置模型但不输出凭据。已查 DeepSeek 官方高峰价格与 Responses 输出上限含推理 token 的合同；完整输入的可强制费用上界仍未合格。官方最大上下文 1048576 token 的输入费用单独为 CNY 2.097152，超过累计 CNY 1.00 上限；公开离线 tokenizer 配置的 16384 不能当作服务端强制限制。详见 [输入上界调查](../../management/testing/results/x03-provider-input-bound-investigation-20261013.json)。累计付费调用 0、费用 CNY 0.00，上限不重置。

用户确认仓库外暂无独立执行端资格签发或可信证据。V030 仍只证明进程私钥持有，runtimeQualified=false；不签发 generation/binding/lease/Key 或 dispatch。其他不依赖放行的实现继续推进。T08–T13、X01–X03、原生恢复及总体 Goal 仍未完成，本阶段属于 progress。

## 2026-10-13 当前主体目录、显式选择与迟到响应

新增固定 `GET /desktop/ai/models`，从 NORMAL Desktop 会话取得当前主体，复用 ModelGrantPolicy，并在提交时重新核对 PG 原来源。返回模型标识、版本、价格版本、能力摘要及脱敏原因；不接收调用方 user/role/department，不返回 Provider 配置或凭据。未连接资格的模型继续不可选。Main 每次先核对真实 me，只通过白名单 preload 交付目录；默认模型和首模型不会被自动选中。显式选择必须匹配当前 policyEpoch/catalogVersion/能力摘要；模型缺失或能力改变要求重选，退出和来源切换丢弃迟到响应。企业页面已经接入目录与刷新/选择，运行入口继续关闭。

最终 4 项 Java 签名单元、49 项真实 EnterpriseContractIT、151 项桌面定向单元通过。新增两个真实目录用例首轮因不可变列表 contains(null) 返回 500；修复无组织默认模型的 null 分支，保留原断言及失败 XML。类型、严格 E2E 类型、生产构建、原生边界和 scoped lint 通过；全量桌面 Vitest 279 文件、2819 项通过，另有 3 文件/3 项原跳过，786.71 秒。全量 lint 0 错误、584 项既有警告；发布合同 44、参考分析 10、原生 verifier 23 项通过，按组执行。

当前构建的真实 Electron/系统 safeStorage/Java/PG/Redis 目录用例通过：实际员工目录、草稿不可选、目录版本更新、过期选择重选、真实后台响应被延迟后退出丢弃，以及未创建任何任务/运行授权。当前构建另通过真实 native 本地归属与完整身份/磁盘故障/SIGKILL 回归，各 1 项。265 项源码与构建在本段记录更新前保持哈希匹配，测试 JAR 单独保留；8 个 Java 容器和三个 Electron 隔离项目均独立确认清理。详情见 [当前目录验收报告](../../management/testing/results/x03-desktop-model-catalog-20261013.json)。

此阶段只验收当前主体目录的拒绝边界和选择保护；可信资格下活动模型的正向投影、原生配置采用和受管推理尚未验收。零 turn 原生恢复限制仍存在。独立执行资格和完整费用上界仍缺，累计付费调用 0、费用 CNY 0.00，上限 CNY 1.00 不重置；现有部署未升级，整体 Goal 未完成。

## 2026-10-13 已知映射资源与账本/租约事务衔接

新增 V032 和 GatewayResourceDependencyService，复用 T08 的精确 `(environmentId,resourceId,incarnation)` 引用登记。已知映射关联的 route/process/artifact 在代次、请求和 attempt 的同一短事务中受保护；构包新增物理实例继承当前及 UNKNOWN owner。新代次能接管 RESERVED 清理，EXECUTING 删除拒绝新引用。租约撤销或到期不证明代次已结束，代次引用只按所属状态收敛；请求/attempt 另行保留自己的引用。裸 SQL 不能省略归属、提前释放或把 UNKNOWN 降为 LIVE；升级发现既有映射缺 owner 时停止，不伪造补齐。

费用与执行分开判断：SETTLED 但仍 DISPATCHED/UNKNOWN 的请求保留引用，终态执行但费用未核清也保留；UNKNOWN/REVIEW_REQUIRED 保持资源占用。首轮真实 PG 发现原费用 UNKNOWN 会覆盖已知 CANCELLED 执行状态，保留原断言修复为不覆盖 SUCCEEDED/FAILED/CANCELLED，并补明确终态断言。首次编译的两处 AiJson 夹具接线错误也已修复，失败日志/XML 均保留。

最终后台全量单元 164 项通过、1 项原有跳过；分批去重的 169 项真实集成全部通过，覆盖资源/构包 39、账本/价格 28、租约 9、V031→V032 升级/重复/缺归属拒绝/回滚 3、企业 HTTP 49、mTLS 网关 19、凭据协调 15、固定 LiteLLM Key 7。后者实际等待原生 300 秒期限，不改测试时钟。当前 V032/JAR 的真实 Electron 目录和 native 本地归属各 1 项通过。native 首次启动命令漏传固定 binary 参数，在前置检查处失败；补参单独复跑，原断言及失败日志保留。268 项源码与构建哈希一致；38 个 Java 容器和两个 Electron 隔离项目独立确认清理，部署 JAR 未变。详见 [资源依赖阶段报告](../../management/testing/results/x01-resource-dependency-20261013.json)。

此阶段是已知映射资源的真实 PG/管理协议验收，执行身份、代次和用量的测试夹具仍不能替代真实 Provider/受管原生全链资格。原接收代理的精确依赖/退役、ResourceDependencySnapshot、原生权威停止/关闭、XAPI01/02/05 仍待接续；不关闭 T08 或 X01。桌面生产源码/构建沿用已验证目录阶段基线，未因只改 E2E 迁移计数而重复 2819 项全量单元；严格 E2E 类型通过。运行资格与完整费用上界继续缺失，累计付费调用 0、费用 CNY 0.00，CNY 1.00 上限不重置；整体 Goal 未完成。

## 2026-10-13 C/R 内部依赖及账本查询端口

`GatewayDependencySnapshotService` 按原环境/resource/incarnation，在控制、环境和资源锁内核对 PG 来源，返回原 generation/binding/lease/attempt、非 RELEASED 引用、PG asOf 和目录/引用版本。已关闭代次、已撤销 lease 或已结算费用不能隐藏仍 UNKNOWN 的执行依赖。来源缺失、归属无法解析或超查询边界返回 503，不能返回零依赖；快照不授予删除许可。

`GatewayCheckAccountingSnapshotService` 仅沿已登记的 SERVICE/DIAGNOSTIC binding 查询原 check。返回 request/attempt 关联、各币种费用与占用、原预留及账本分录、正文水位/完整性、独立执行/计费未决计数、PG asOf 和内容版本。费用按 attempt 汇总一次，原冻结预算维度逐项交叉核对；正文在 PG 核对摘要、序号、偏移和终态，不回传字节、会话材料或秘密。Provider 最终账单仍 UNVERIFIED。未知 check、缺服务绑定、来源故障或水位不足均不可核对；此端口不创建检查、不计算 QUALIFIED，尚须由 C/R 的真实持久检查流程采用。

资源查询首轮 28 项有 1 项新并发夹具缺派发前置事实，补齐后原约束下复跑通过。扩大回归 124 项有 2 项错误：原 PG 约束已拒绝错误水位提交；另一次物理服务入口请求超时，并伴随线程停顿/时钟跳变警告，未确认因果。原日志/XML/源码均保留。最终源码 15 项相关单元和 77 项真实 PG/HTTP 检查全部通过，无跳过；270 项源码/构建哈希一致，22 个明确归属的容器独立确认无残留，部署 JAR 未变。详见 [内部快照端口报告](../../management/testing/results/x01-dependency-snapshot-ports-20261013.json)。未重复本阶段无改动的 Desktop 全量检查或 Electron/native 验收，既有证据不替代本批完整全链资格。

两项内部端口没有新增公开 HTTP 权限。原接收代理精确依赖、原生权威停止/关闭、Main 真实凭据采用、XAPI01/02/05、X02/T09 及后续发布/退役/页面仍未完成。可信运行资格与完整费用上界缺失，付费调用 0、费用 CNY 0.00，CNY 1.00 上限不重置；整体 Goal 保持 active。

## 2026-10-13 已签名代次控制与持久拒绝

V033 增加固定 `DESKTOP_GENERATION_CREATE_V1` 挑战和不可变原拒绝回执。后台先核对真实 NORMAL Desktop 来源、实例持有证明、永久 task owner 和已登记 native thread，再核对原正文摘要/路径/Ed25519 签名、PG 原期限及 task 版本/状态。挑战消费、拒绝回执和审计在同一短事务提交；审计故障整体回滚，延迟约束禁止只消费而缺回执。管理员 AI operation、任务创建和代次控制共用数据库并发保护的 operation 命名空间；错误签名、篡改、外来来源及到期不消费，原挑战不能刷新期限。旧拒绝可由当前同 owner 的新会话查询，但保留原 session/instance/expectedVersion/bodyHash；历史不能被改成许可。

独立 `ExecutionRuntimeQualification` 端口在 PG 原作用域内核对可信证据。无生产签发来源时拒绝，歧义/故障/错来源证据不可用；没有客户端 build 自报放行或默认合格实现。当前代次服务只有 REJECTED 分支，即使后续资格来源存在，缺模型选择、恢复证据或准备拥有者仍拒绝。不建立 PREPARED generation/binding/lease/Key，不以 V023 READY 行充当授权。固定协议与测试向量见 [实例及控制协议](litellm-execution-proof-v1.md)。

Main 使用实际 native 读取及系统加密永久 owner，刷新当前目录并查询当前 task 版本，先保存原私有意图再申请挑战/签名。Renderer prepare 只传 requestId/clientTaskId，不能注入版本、模型、实例或资格；返回固定脱敏拒绝原因。丢回执只 GET 原 operation，未核对意图阻止新操作，退出丢弃迟到结果；重启可找回原拒绝，但零 turn 原生历史缺失仍拒绝新 prepare，不重建 thread。原签名操作保存曾错误地比较 JSON 字段顺序，单元发现后改用固定规范摘要比较逻辑意图，原失败日志保留。

最终 9 项相关 Java 单元与 139 项真实集成全通过，无跳过：EnterpriseContract 57、代次迁移 2、DeploymentPackage 28、GatewayAccounting 30、GatewayServiceHttp 19、ResourceMigration 3。新增迁移验证实际 V032→V033、历史数据保持、重复执行及 DDL 失败整体回滚；HTTP 验证实际签名篡改、一次性消费、并发、审计回滚、跨会话旧回执、版本冲突与真实 60 秒期限。原 task 总行数断言继续保留；只更新已显式开放的代次签名路径合同，bind-turn/credential 路径仍拒绝。

真实 Electron 初轮身份/目录两项通过，native 一项因 Main 内部刷新目录漏必填 requestId 失败；保留原 trace、源码、构建和断言，补 Main UUID 后原 native 用例通过。使用实际锁定 binary、系统 safeStorage 和真实 Java/PG/Redis，没有 mock keychain。最终 147 项定向单元、桌面完整 2834 项通过，3 项原有跳过；发布合同 44、参考分析 10、原生 verifier 23 项通过，类型、严格 E2E 类型、生产构建及边界通过，lint 0 错误/584 项既有警告。曾误用 npm test 参数启动全量并行检查，出现图表与 Pipe 失败后停止，原日志保留；最终完整回归单独执行通过，不将未完成首轮标记通过。281 项最终源码与构建哈希一致；19 个 Java 容器及四个 Electron 项目独立确认无残留，部署 JAR 未变。详见 [本轮报告](../../management/testing/results/x03-signed-generation-control-20261013.json)。

本轮只验收已签名控制拒绝，不替代正向运行资格、PREPARED/turn 绑定、真实凭据采用或派发。累计付费调用 0、费用 CNY 0.00，原 CNY 1.00 上限不重置；T08–T13、X01–X03 和整体 Goal 继续 active。

## 旧方案依赖与下一步（历史计划，已被替代）

T08 已证明已停止节点的精确条件删除，仍须实际业务引用、旧代理退役和持续服务。当前部署 lease 绑定发布 operation，终态操作无法继续刷新；仅循环原工作者既不能维护终态后的服务，也会占住后续构包槽位。持续刷新必须与 T10 appliedRelease/当前服务生命周期衔接，不能放宽终态操作的部署许可或按旧 READY 自动续期。

1. 继续沿 V029/Main 私有会话、V030 持有证明、V031 永久 task owner 和 V033 已签名控制，在 V034/V035 原限额与提交来源、V036 首次 PREPARED、V037 准备凭据及 V038 公开签名凭据拥有者/当前权限重验上，接入独立 OS/软件资格来源和模型资格来源，沿已接入的 Main 原 ISSUE/私有恢复，沿已实现的 Main 原 CLAIM 私有接收、持久记录和只读恢复，补创建 thread 前的可信网关/凭据命令配置、实际 app-server 采用、明确撤销/清理确认与授权/发送间的崩溃恢复，再接可信 turn/binding、一次性派发、权威区间关闭及下一代次恢复；原版本/来源逐步核对，未合格不签许可。冻结 DIAGNOSTIC/checkId、部门/服务范围、次数和累计上限；内部记录与运行配置不授资格。
2. 在已实现的原价格/终态用量证据和超界暂停上，接入真实运行的完整上界、适用时段/额外费项/取消计费依据、实际 Provider 来源及最终账单核对；补管理员按证据核对和解除拥有者。
3. 完成剩余 XAPI01/02/05、XAPI04 实际派发来源、一次性 dispatch 消费及真实出口不重试；现有 XAPI03/04/06 的 HTTP 权威继续复用，可靠事件/正文交付与未知回收同链执行。
4. 在 V032 同事务引用与已验证的内部 ResourceDependencySnapshot/CheckAccountingSnapshot 上，接入 C/R 的真实检查来源，补原接收代理的精确依赖及权威执行结果。快照不可代替删除许可，原生取消或费用结算不能充当执行结束证明。再推进 X02/T09、T10/T11、X03/T13。
5. 补齐主机/WAL 容量、正文失败/到期清理/恢复与实际流式链验收；未接入项继续保持关闭，不标记 X01 或 T08 完成。

## 2026-10-13 任务冻结限额、当前指针与原调用占用

V034 新增任务级不可变限额、当前代次/thread 指针、PG 计时来源及每个原 attempt 的 HELD/CONSUMED/RELEASED 占用。三个部署正整数同新任务 owner/thread/回执/审计事务冻结，规范摘要由 PG 独立核对；缺全部配置只登记元数据，部分缺失或非法值拒绝。新会话、重建服务和改变部署配置都保留原限额；已有代次或请求而缺计数来源的任务不能补零。原 exchange 重读不占第二个名额；首次派发按 PG 原时间和单调任务序号消费一次，仅确认未派发且已释放账务的拒绝能释放 HELD。失败、取消、UNKNOWN 和结算不减少已消费次数，较晚成功也不能抹掉较早未知调用的失败额度。

次数、失败额度及 PG 活动时长上界在新预留和原 HELD 派发时重算，按控制和 task 锁提交；关闭 task 后，即使 generation 仍 READY，也不能派发。真实正文写入故障回滚原 request/attempt、调用名额、预算与正文。数据库约束禁止重置/重新派发、历史删除、指针改绑和半写来源。当前活动时长是包含准备、等待与 UNKNOWN 的保守上界，尚不是实际 native 活动区间；负时间/溢出不可核对。CLOSED 元数据只保留 UNKNOWN，不能关闭区间或授权下一代次，权威未启动/停止来源及顺序恢复仍待接入。详见 [限额合同](litellm-execution-proof-v1.md#task_limits_v1任务冻结限额与原调用记录)。

首轮 4 项单元、10 项真实 PG 检查通过；扩大回归为 11 项单元和 149 项真实集成。随后复核补齐负时间拒绝、未知调用不因后续成功消失、关闭 task 拦截原派发及完整消费字段约束；最终受影响范围 11 项单元、43 项真实集成全部通过，无跳过。分批去重共 152 项真实集成，包含最终 TaskExecutionLimit 11、限额迁移 2、GatewayAccounting 30，及本批未受末轮修改影响的 EnterpriseContract 57、代次迁移 2、DeploymentPackage 28、GatewayServiceHttp 19、资源迁移 3。未把扩大回归声称为末轮完整源码全套重跑，原任务总行数断言和生产约束未降低。

当前 JAR/V034 的真实 Electron/native/safeStorage/Java/PG/Redis 用例及生产 Main 类在 Node 中与真实后台互操作各 1 项通过。真实任务创建冻结 3 次/120 秒/2 失败的隔离策略，资格拒绝不创建 generation/计时/调用占用；退出和真实 Main 重启仍保留原限额。Node 用例不替代 native 验收。严格 E2E 类型、最终 fixture scoped lint 通过，全量 lint 为 0 错误/584 项既有警告；桌面生产源码和构建未改，因此未重复此前桌面完整单元/构建。287 项源码与构建哈希一致；29 个明确 Java 容器及两个端到端项目的容器/卷/网络独立确认清理，现有部署 JAR 未变。清理收集器首次因本机 Python 无 datetime.UTC 失败，未生成清理结果，改用 timezone.utc 后逐个重查；原暂存设计文档的 EOF 空行检查提示保留，未擅改 index。详情见 [任务限额阶段报告](../../management/testing/results/x01-task-execution-limits-20261013.json)。

## 2026-10-13 提交时 owner 与限额来源

真实旧 V034 数据库已复现“先有非 Desktop generation、后登记缺限额 Desktop owner”可以提交的问题。V035 保留原迁移，统一原实例→控制行→task 的短事务锁顺序，并为 owner/request 增加提交时来源约束；直接写限额、pointer、clock、call 也先取得原实例锁。只有元数据的缺配置 owner 可继续登记；已有执行历史却缺冻结限额不能被后登记 owner 收养，配置完整时仍需核对原 task/thread 和计数来源。执行来源写入只接受 READ COMMITTED，避免锁等待后继续沿用看不到 owner 的旧快照。迁移发现既存不一致历史会要求核对并整体回滚，不制造零限额、计数或资格。

最终 11 项相关 Java 单元、两批共 167 项不同的真实 PG/HTTP/迁移/部署协调检查全通过，无跳过。新增 10 项组件用例用真实 PostgreSQL 锁等待和两种提交顺序验证并发，不以睡眠或模拟结果代替提交事实；3 项迁移用例验证升级、重复执行、晚期 DDL 完整回滚和旧不一致历史保留。首轮 9 项夹具初始化错误、第二轮原网关身份缺失的一错一失败均保留，修复夹具同事务和身份来源后复跑，原生产外键与断言未降低。

最新测试 JAR/独立 V035 的真实 Electron/native/系统 safeStorage 用例及生产 Main/真实后台 Node 用例各 1 项通过；原任务限额、持久拒绝、账号切换与实际 Main 重启均核对，缺零 turn 历史仍明确不可用。Java 生产代码和桌面生产代码未改，JAR 为相同可复现 SHA，当前真实数据库单独加载 V035；未重复未改动的 Desktop 全量单元/构建。严格 E2E 类型、修改 fixture lint 通过，290 项源码/构建匹配，33 个 Java 容器与两个隔离项目无残留，部署 JAR 未改。见 [本轮提交来源报告](../../management/testing/results/x01-task-execution-commit-sources-20261013.json) 与 [固定合同](litellm-execution-proof-v1.md#v035提交时-owner-与累计来源)。

本轮不构成正向 PREPARED、运行资格、原生 turn 绑定、Key 采用或一次性 dispatch 验收。独立可信资格来源仍暂无，完整原生费用上界仍未合格；累计调用 0、费用 CNY 0.00，原 CNY 1.00 上限不重置。继续正向拥有者事务、权威关闭/恢复、检查、激活、退役、页面和全链，T08–T13、X01–X03 与 Goal 未完成。

本阶段验收的是限额组件与真实元数据保留，内部 PG fixture 不授予执行资格，不替代真实正向 PREPARED/native turn/binding、凭据采用或一次性出口。首次内部代次后的指针恢复和原生活动区间关闭尚未开放。公开及诊断准入拥有者仍须核对完整限额与可信资格；历史内部非 Desktop 记账行保留原行为，不被制造为合格任务。独立运行资格与完整费用上界继续缺失，累计付费调用 0、费用 CNY 0.00，CNY 1.00 上限不重置；T08–T13、X01–X03 和整体 Goal 继续 active。

## 2026-10-14 首次 PREPARED 拥有者与不可变原回执

V036 保留旧迁移和原拒绝，生产签名服务在原 NORMAL/session/instance/task/thread 与版本核对后，依次要求独立资格、当前显式模型选择/策略/价格/能力和 V034/V035 原限额。首次 REUSE 准备同事务 CAS task 版本、追加 PREPARED generation、PENDING binding、原 PG 300 秒 lease、ISSUING 凭据意图/事件、原资格和选择来源、指针/计时/资源引用及不可变 PREPARED 回执/审计。新 GatewayCredentialIntentService 只持有 PG 依赖，沿用原凭据申请语义，不调用 adapter 或 Redis。独立资格无生产来源时仍提交原持久拒绝，不以 Main 自报、持有证明或准备记录签发资格。

提交来源由 PG 立即与延迟约束核对，晚期回执/审计失败连挑战和版本一起回滚；第二个首次准备不能占用活动代次槽位。原资格期限、当前会话/实例和策略失效后不可继续准备查询。PREPARED 尚不能 requireCurrent、续租、预留 attempt、写 turn、激活或关闭；原租约 revocation/expiry 保留，查询原回执固定返回原 issuedAt 加 300 秒，不按当前 lease 状态刷新。实际凭据单次副作用继续由 V028 拥有者执行，后续必须连接真实采用与权威 native 事实。

Main 严格校验有界准备回执、原显式首次 REUSE 意图及完整来源，持久保存原 operation；Renderer 只收到 PREPARED/无执行权限，不能取得租约、凭据 ID、Key 或配置。原 operation 查询不重新 POST、不创建 thread、不改变历史拒绝，详细合同见 [固定协议](litellm-execution-proof-v1.md#v036首次-prepared-事务与原准备回执)。

本批当前源码 13 项不同 Java 单元、176 项不同真实集成通过，无跳过；含 12 项新增实际 PG 组件和 2 项迁移，原合同、记账、HTTP、部署、限额及提交来源回归保留。组件明确标记 `pg-component-fixture:no-runtime-attestation`，未接测试资格 bean；只验证生产准备事务及约束。前三轮的 PG regex、跨表触发器字段及并发夹具错误码提取失败均保留原 SQL/源码/XML/JAR/日志，分别修复并复跑，未放宽原约束或断言。

当前 Desktop 完整 2836 项通过、3 项原有跳过，发布合同 44/参考分析 10/原生 verifier 23 项通过；类型、严格 E2E 类型、构建通过，lint 0 错误/584 项既有警告。初轮完整单元因 sandbox Pipe 权限及与构建并行的负载失败，停止明确归属进程并保留 exit 143/日志；最终独立完整运行通过，未延长超时或修改断言绕过。当前 V036/JAR 的真实 Electron/native/系统 safeStorage 和生产 Main/真实后台 Node 用例各 1 项通过，验证默认资格拒绝、原限额/owner、退出及实际 Main 重启；Node 用例不替代原生验收。295 项源码/构建一致，33 个 Java 容器和两个实际项目无残留，既有部署 JAR 未变，详见 [首次准备阶段报告](../../management/testing/results/x03-generation-preparation-20261014.json)。

本批未验收合格来源下的公开签名准备、真实凭据发行/交付/采用、可信 turn/binding、一次性 Provider dispatch、未启动/停止证据、区间关闭或下一代次恢复。检查、激活、退役、页面和全链继续按依赖实施；PREPARED 不授运行权限。独立可信资格来源仍暂无，可靠完整费用上界仍未合格；累计付费调用 0、费用 CNY 0.00，原 CNY 1.00 上限不重置，T08–T13、X01–X03 与 Goal 未完成。

### 2026-10-14 准备阶段原有限 Key 与一次性领取

V037 将原 V028 内部协调器连接到 V036 的 PREPARED 来源：单次真实 Key create 与加密 Redis 一次性交付保持，原凭据可在 turn/start 前领取，但原 binding 保持 PENDING，代次保持 PREPARED。领取重验当前账号/会话/实例、原资格期限、策略/目录/映射、原冻结限额/计时/指针和原租约；原期限不刷新。新 PG 写入/提交来源约束拒绝来源变化、错误原接收者及直接 SQL 激活；来源失效后的明确撤销/清理仍可进行。来源谓词不签发独立资格，未来公开拥有者仍须签名认证、可信运行/模型资格与当前权限核对，Key 删除不作为停止事实。

真实 PG/Redis/固定 HTTPS LiteLLM 组件覆盖准备领取、回调清零、错接收者、并发只交付一次、退出、原资格/活动上界到期、账号与目录变化，以及晚期来源丢失。最后一项实际改变账号版本，让延迟约束回滚整个发行意图事务，实际创建 Key 请求为 0。首次最终回执过早要求和旧 NORMAL 夹具账号默认 PENDING 的失败已保留，修复阶段来源检查及夹具显式 ACTIVE 后复跑，不降低原 V036 完整提交约束或断言。原 15 项凭据用例继续通过；准备凭据 10 项及迁移 2 项新增。

本批 13 项不同 Java 单元、分批去重 216 项真实集成通过，无跳过。24 项凭据用例和 177 项扩大回归完成后，仅追加并单独运行晚期来源用例；生产代码及原用例未变，未宣称一次最终 25 项全量执行。严格 E2E 类型及修改 fixture lint 通过，当前 V037/JAR 的真实 Electron/native/系统 safeStorage 与生产 Main/真实后台 Node 用例各 1 项通过，仅验收当前默认资格拒绝、原归属/限额、退出和重启；后者不替代 native。Desktop 生产代码/构建哈希未变，完整单元/构建引用上一批覆盖，不计为本批执行。298 项源码/构建一致，49 个明确测试容器和两个隔离项目无残留，详见 [准备凭据报告](../../management/testing/results/x01-prepared-credential-delivery-20261014.json)。

公开签名凭据拥有者、真实 Main 原生采用、权威 turn/binding、一次性 Provider dispatch、未启动/停止及区间关闭/恢复尚未验收；检查、激活、退役、页面和全链继续按原依赖推进。独立可信资格来源仍暂无、可靠完整费用上界仍未合格；付费调用 0、费用 CNY 0.00、原 CNY 1.00 上限不重置，既有部署未升级、不自动提交暂存，T08–T13、X01–X03/Goal 未完成。

### 2026-10-14 原准备凭据公开签名拥有者

V038 新增 DesktopCredentialProof/Service/Controller 及原挑战/回执数据库约束。ISSUE/CLAIM 固定原来源和意图，只消费一次；签名有效但无独立资格时持久保存 REJECTED，不生成 Key 或执行许可。原普通 GET 只给本人元数据，新本人会话可查历史但不继承领取权。ACCEPTED 仅表示原授权检查结果，Key 当前状态单列；该回执、CLAIMED、Key ACTIVE 均不表示 native turn、binding 激活或执行许可。原权限/目录/资格在实际协调器发行与领取各个提交阶段重新检查，原租约不刷新。

NativeCredentialConfiguration 默认关闭。显式启用后，实际 PKCS12 TLS 信任、精确管理源/leaf pin 和独立带密码 Redis/AES-256-GCM 临时存储由专用运行对象持有，不替换会话 Redis；关闭擦除管理材料并关闭其 Redis。实际工厂建立有限 Key 与一次性交付的组件用例通过，原 PREPARED/PENDING 保持且请求数为 0。空独立资格 gate 在真实发行前拒绝，create 计数 0；发行后领取前拒绝保持 AVAILABLE 密文未消费，可明确撤销并核对删除。没有添加可信资格 bean，公开正向放行和实际 Main 采用未验收。

本批 17 项不同 Java 单元、227 项不同真实集成通过，无跳过；严格 E2E 类型和修改夹具 lint 通过。当前 V038/JAR 的真实 Electron/native/系统 safeStorage 与生产 Main/真实后台 Node 各 1 项通过，仅验收默认资格拒绝、原 owner/限额及退出和重启，Node 不替代 native。307 项源码/构建哈希一致，53 个明确 Java 测试容器及两个实际项目独立确认无残留。 首轮白名单遗漏在编译阶段停止，真实失败的原日志/源码/XML/JAR 和修复记录保留；V037→V038 实际升级/重复与晚期函数冲突的完整回滚通过。详情见 [本批报告](../../management/testing/results/x03-signed-native-credential-control-20261014.json)。

独立可信资格来源仍暂无，生产保持默认拒绝；原生 Main 凭据采用、可信 turn/binding、一次性 dispatch、权威关闭/恢复，以及诊断、激活、退役、页面和全链仍按完成条件开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整费用上界未合格；现有部署不升级、不自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。 原签名授权提交与外部发送之间的崩溃恢复、失效后撤销拥有者及未启动/停止证据仍待接续，不通过重发原签名或历史 Key 补发解决。

### 2026-10-14 Main 原准备凭据 ISSUE 接续

EnterpriseExecutionIdentity 增加原 ISSUE 签名和原 metadata GET，EnterpriseTaskService 从本人私有原 PREPARED 选择唯一准备来源并核对原 session/instance、native history、当前 task READY/version。意图先经系统 safeStorage 原拥有者索引同步落盘，后发送挑战和一次原签名；回执丢失或退出后未知操作保持原意图，后续只 GET 原 operation。首次回执保存后不改写；ACCEPTED 仅返回脱敏授权记录，未知或已授权的原 ISSUE 不被新请求取代。旧 owner schemaVersion=1 记录仍可读取，新增操作必须归属原 PREPARED，跨控制命名空间被拒绝。

本轮定向单元 69 项通过；桌面全量 2849 项通过、3 项既有跳过，release/reference/native verifier 原检查均通过。Main/Renderer 类型、严格 E2E 类型、lint 和桌面构建通过；当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 各 1 项通过，两个实际 Compose 项目独立确认无残留。309 项源码/构建哈希一致。 Node 真实后台签名与默认拒绝、实际提交的拒绝响应丢失/退出、本人新会话只读结果，以及 Electron/native/真实 safeStorage 的缺来源和注入拒绝通过；内部 PREPARED/ACCEPTED 单元夹具不替代有资格正向链。证据见 [阶段报告](../../management/testing/results/x03-main-credential-issue-control-20261014.json)。独立可信资格来源仍暂无，生产保持默认拒绝；本轮未发送 CLAIM、未领取或采用 Key、未创建 turn 或授 dispatch。原生采用、可信 turn/binding、一次性派发、原授权与发送间崩溃恢复、权威关闭及下一代次恢复，诊断、激活、退役、页面和完整正向验收仍开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 CLAIM 私有接收与零 turn 采用边界

Main 新增原 CLAIM 的私有签名发送和一次性 byte 接收层。原意图先交给保存回调，调用者仍须接入原持久拥有者，挑战沿 V038 固定 profile/action/path/source/hash/期限核对；一次签名 POST 之后，拒绝、丢响应、解析或本地消费失败只 GET 原 metadata，不重发签名或材料回调。当前尚未把 CLAIM 接入 owner 持久记录或 Renderer 入口，回调消费只说明本地 byte 消费，不证明 app-server 采用、资格、turn 或 dispatch；后续仍须连接原持久恢复及明确撤销/清理拥有者。

材料最多使用 4 KiB 缓冲；只有通过字段白名单和字节语法的非秘密 prefix 才进入 JSON.parse。原 operation、固定 no-store/no-cache/nosniff、严格 schema、UUID、19–259 字节 ASCII sk-、SHA-256 指纹和原生 300 秒期限逐项检查，未知/重复/转义字段拒绝。原准备/session/proof 权限期限单独控制接收和回调，Key 自身较晚的到期时间不能延长原权限。每个 stream chunk、完整材料缓冲及回调视图随后清零；退出、阻塞 stream、材料或权限过期、回调失败不能返回成功，不能把临时材料加入普通结果、日志或 Renderer。

当前生产 Main `EnterpriseNativeThreadHost` 与锁定 binary 的真实零 turn 探测确认：原 thread 在同一物理 host generation 中可 read，但普通 resume、更换 Provider 的 resume、unsubscribe 后的 resume 均返回 -32600/no rollout found；settings/update 返回成功响应，其生成协议仅支持模型等设置，不含 Provider/config 切换。不能通过假历史、额外 turn、重建原 thread 或改 app-server 掩盖这一边界。后续受控网关与凭据命令必须在创建 thread 前配置；现有目录/host 尚无可信配置和可认证的凭据通道，暂不消费真实 Key。该探测只观察锁定版本协议，不证明任何 Provider HTTP 或正向采用。

定向单元 97 项、Main/Renderer 类型、严格 E2E 与探测类型、完整 lint（0 error、584 项既有 warning）、桌面构建通过。当前构建的真实 Electron/native/系统 safeStorage 与 Main/真实 Java/PG/Redis 两项 E2E 通过；新增实际 CLAIM 签名默认资格拒绝、持久原结果、丢回应 GET-only、退出丢弃和本人新会话只读 metadata，材料回调为 0。两个实际 Compose 项目和临时探测 profile 已独立确认无残留。材料正向 byte 测试仅为单元中的合成材料，不替代可信资格、公开正向领取或 native 验收。原失败、冻结源码及完整回归结果见 [本轮 CLAIM 接收与协议边界报告](../../management/testing/results/x03-main-credential-claim-receiver-20261014.json)。

本轮完整桌面回归随后通过 2882 项测试，保留 3 项既有跳过；原 release/reference/native verifier 分别通过 44/10/23 项。官方生成协议一致性、生产 runtime 边界扫描与锁定 app-server 的无凭据真实合同检查通过。311 项源码/构建哈希及 18 项源码快照一致，其中本轮保存 6 项变动快照；Java V038 测试 JAR、已部署 JAR 和锁定 native 均未改。此前 227 项真实 Java 集成仅为历史覆盖，不计作本轮新运行。

独立可信资格来源仍暂无，生产默认拒绝；Main 原领取的持久恢复、可信 bootstrap/原生采用、turn/binding、一次性派发、原授权与发送间恢复、权威关闭/下一代次、诊断/激活/退役/页面及全链仍开放。累计付费调用 0、费用 CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 CLAIM 持久记录与只读状态恢复

Main 原 CLAIM 现已接入加密 thread owner：发送前保存 UNCONFIRMED 原意图，材料交付前保存原 ACCEPTED 回执和 CONSUMING，回调完成后保存 CONSUMED；消费状态单向推进，原意图/回执不可替换，Key 不持久化。CONSUMED 只表示 Main 私有接收回调完成，不授运行资格、采用或 dispatch。落盘失败、失去回应、退出、原租约到期和崩溃遗留均保留 CLEANUP_REQUIRED，尚未实现真实网关撤销确认。私有 recipient 必须先确认受控 native 通道就绪，当前 Main 尚无生产 adapter，因此不会消费真实 Key。

新增受控 credentialStatus 只接受原 requestId/clientTaskId；本人当前正常会话只 GET 原 ISSUE/CLAIM 元数据，未知/外人操作拒绝，原 native history 缺失也不能重建 thread 或重复材料。领取保持 Main 私有，preload/IPC 无 CLAIM 入口。新会话可查询原结果，不能迁移原 session/instance 领取权。回执比较规范化字段顺序；新 CLAIM 必须先保存无回执的原意图，状态不可回退。

本轮针对性单元 122 项、桌面全量 2902 项通过，保留 3 项既有跳过。Main/Renderer 类型、严格 E2E 类型、lint（0 error、584 项既有 warning）、构建、协议与 runtime 边界检查通过。当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 两项 E2E 通过；两个项目独立确认无资源残留。新 journal 正向消费与故障恢复测试使用明确的组件夹具，不替代独立资格、真实 gateway/native 正向验收。原失败、修复、冻结源码和验收边界见 [本轮 CLAIM 持久恢复报告](../../management/testing/results/x03-main-credential-claim-journal-20261014.json)。

独立可信资格来源仍暂无，生产默认拒绝；原 native 创建前的可信网关/凭据命令、实际采用与撤销/清理确认、turn/binding、一次性 dispatch、关闭及下一代恢复、诊断/激活/退役/页面及全链仍待完成。Java 源码和 V038/已部署 JAR 未改，此前 227 项 Java 集成仅为历史结果。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级部署、未自动暂存/提交，T08–T13、X01–X03 和 Goal 未完成。

## 2026-10-14：原凭据签名清理控制（V039，当前范围已验证）

新增独立 `DESKTOP_CREDENTIAL_CLEANUP_V1` 合约。清理签名只绑定本人 task 与原 ISSUE/CLAIM operation，后台从不可变原接受回执解析目标；PG 撤销、交付失效、签名消费、清理回执及元数据审计同事务提交。旧资格/租约或原会话失效后，当前合法拥有者仍可撤销，清理不授领取、采用、运行或 dispatch 权限。尚未发送的原意图可确认无需外部 Key 清理；已发送/结果未知的 Key 保持 PENDING，只有原 Key 摘要核对及实际删除才能确认。

Main 持久保存原清理意图，响应丢失与原请求重试仅查询原结果，新合法会话可读取历史元数据。首个回执不可变，后续网关清理观察只能向确认推进；preload 仅接受本地原 credential request ID，拒绝裸 credential/delivery ID、Key、执行实例或权限注入。网关 CONFIRMED 不证明本地原生材料销毁，也不关闭 binding/账务时钟，本地 CLAIM 继续保留 CLEANUP_REQUIRED。修复接受路径普通审计误含通用 credential 对象的问题，使用固定元数据投影，保留原审计禁止凭据对象的约束。

本批当前源码验证通过：Java 21 项单元及 114 项真实集成；Main 107 项定向单元；Desktop 全量 2,916 项通过、3 项原有跳过；类型、lint（0 错误、584 项既有警告）、生产构建及协议检查通过；发布/参考/原生边界脚本分别 44/10/23 项通过；当前真实 Electron/native 与 Node 中生产 Main 类对真实后台的两项端到端测试通过。原全量并发运行的历史 App 用例 5 秒超时日志保留，App 文件单独 125 项及全量双 worker 复跑均通过，未改断言或超时。14 个 Java 测试容器及两个 E2E 项目的容器/网络/卷均已逐项确认删除。结果及失败修复记录见 [Main 原凭据清理阶段报告](../../management/testing/results/x03-main-credential-cleanup-control-20261014.json)。真实 HTTP 的正向清理使用明确标注的内部 PG 准备来源夹具；固定 LiteLLM 的实际原 Key 清理采用隔离离线配置，这些不能替代可信资格或 Electron/native 推理采用验收。可信资格来源仍暂无，生产默认拒绝；原 native 创建前的可信 bootstrap/原生采用、一次性 dispatch、关闭/恢复、资源引用、诊断/激活/退役/页面及全链仍待完成。累计付费调用 0、CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级部署、未自动暂存/提交，T08–T13、X01–X03 和 Goal 未完成。

## 2026-10-14：T08 实际宿主执行端崩溃恢复（当前范围已验证）

新增仅测试用的子 JVM，运行生产 DockerPackageLoader、真实 PG 权威及 Docker。实际 create/start 已成功但 CLI 回执被扣留时终止宿主 JVM；较高 fence 从原容器收敛，原 start 时间保持，实际动作各只有一次。另一场景在 CLI 尚未转发 create 时终止宿主，等待真实 PG 时钟使租约过期；原未决意图拒绝缺失证明和另一副本新增动作，保留资源及引用，迟到的原 CLI 实际创建后按原 ID 收敛。该场景不证明 daemon 内部已受理但未决的写入。

当前冻结代码定向验证 4 项单元、3 项真实集成通过；随后完整相关回归 10 项单元、17 项真实集成全部通过，无失败、错误或跳过，保留原九项物理加载断言。14 个当批测试容器及两类测试网络均已确认无遗留。仅两份 Java 测试源码新增/修改，生产源码、当前构建 JAR 和旧部署 JAR 哈希未变，测试子 JVM 类不进入生产 JAR。报告见 [T08 宿主执行端崩溃恢复](../../management/testing/results/a04-t08-host-executor-crash-20261014.json)。

完整 T08 仍未验收：观察器崩溃、daemon 内部未决写入、工作者续租/长期过期、旧代理业务退役、实际在途排空及最终引用释放仍待补齐。内部测试证书不代替独立可信运行资格；该来源仍暂无，原 native 创建前的可信 bootstrap、采用与一次性 dispatch 及 T09–T13/X01–X03 全链仍未完成。累计付费调用 0、费用 CNY 0.00、原上限 CNY 1.00 不重置；完整在线费用上界尚未合格，本轮未读取 Provider 配置。未升级部署、未暂存或提交，Goal 保持 active。

## 2026-10-14：T08 历史旧代理条件删除（当前范围已验证）

D10 现支持有不可变历史登记及执行器归属的非当前、无模型秘密绑定代理。授权和副作用前重验当前租约、原资源与非当前身份；全部 LIVE/UNKNOWN 引用须由所属权威另行结清，删除入口不自动释放候选引用。当前代理继续受 V022 PG 约束保护。主机沿用同环境互斥与 create/start 未决核对，核对精确原 containerId、固定脚本/image/env/mount/network 后仅删除已停止的容器，不 stop/kill/force。原删除意图和缺失事实持久化后才清理该代理控制材料并确认资源；回执未知时保留材料和原步骤，较高 fence 只核对原 ID。节点删除行为保留。

首轮 4 项单元、2 项真实集成中 1 项失败，修复新增用例对 Spring 延迟提交异常的错误预期；第二轮 4 项单元、1 项集成失败，修复新增用例对现有执行器冲突错误码的错误预期，补充原容器仍已停止的断言。第三轮完整相关回归的 HTTP 套件发现跨用例 PG reset 与宿主目录不一致：前一用例已将宿主 fence 提高，后一用例重置 PG 却复用该目录，生产按较低 fence 正确拒绝。修复只同步重置测试所属目录，并先确认无所属容器残留，用例内 fence 及生产规则不改。三轮失败日志/XML/冻结源码保留；随后第四轮全部 7 项 HTTP 用例通过。最终当前代码相关验证为 10 项单元、55 项真实集成无失败、错误或跳过：单元、物理加载、资源权威及接收集合取本轮第三轮的通过结果，HTTP 取第四轮完整复跑；对应未修改代码哈希重新核对，不以第三轮失败构建冒充通过。实际旧代理 rm、回执丢失/原步骤高 fence 恢复、当前代理保护、UNKNOWN 引用阻断、错误执行器、未登记历史和脚本篡改拒绝、运行中替代代理保留均已核对。证据见 [T08 历史旧代理条件删除报告](../../management/testing/results/a04-t08-retired-proxy-delete-20261014.json)。

候选引用由明确标注的内部夹具结清，停止旧代理也是本轮物理删除前置条件；这不证明 T11 真实请求/代次/UNKNOWN 业务排空或旧代理完整退役。测试资源逐项确认已回收，旧部署 JAR 未改，未升级部署、未暂存或提交；Desktop/client 无代码改动，本轮未重复其检查。独立可信资格仍暂无，原 native bootstrap/采用、一次性 dispatch、诊断/激活/恢复/页面及 T08–T13/X01–X03 全链仍未完成。新增付费调用 0，累计 0、CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格，Goal 保持 active。

## 原生方案后续实施

复用 LiteLlmAdminAdapter、业务 task/binding/lease、一次性交付和正文原语；增加受信 User/Team 预算主体映射、原生 usage/费用事件及只读来源投影。停止新增 GatewayPricing、GatewayProviderUsage 与金额 reservation/SETTLE 分支。先实测预算适用层、并发/未知/故障与产品差异，再接当前真实 Electron/app-server 正向采用及一次 dispatch。原签名与回执必须兼容，未知旧费用不得伪造原生 spend；详见 [T01](litellm-a04-t01-contract-checklist.md)和 [实施计划](litellm-a04-implementation-plan.md)。

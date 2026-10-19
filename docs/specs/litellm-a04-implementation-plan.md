# A04 实施任务与顺序

日期：2026-10-15。状态：企业及祖先部门额度采用 LiteLLM 企业版原生能力。设计已更新，实现迁移与真实验收未完成。依据为原生能力 [ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)、当前[架构](litellm-integration-architecture.md)、[企业预算设计](litellm-enterprise-budget-design.md)、[详细设计](litellm-a04-detailed-design.md)和 [T01 合同](litellm-a04-t01-contract-checklist.md)。

M1（T02–T07）旧目标已完成隔离验收：[原交付证据](../../management/releases/enterprise-ai-m1-20261012.json)记录 126 项通过单元/1 项原有跳过、122 项真实集成、前端 24 项单元与 65 项分批去重 API/浏览器检查。该证据保留，不改成新原生模型/秘密/预算链已通过。现有部署未升级。

五项当前规则已确认：首期单币种人民币；迟到消费、失败/取消/TTL 释放、请求前估算采用原生行为；User/Tag/Organization 创建时建立月度周期、以后只改额度，目标版本原生广播逐层核验，必要时 Java 补失效通知。它们不再等待是否接受原生语义的决定，完整规则见[架构 12.3](litellm-integration-architecture.md#123-原生能力与产品规则差异)。2026-10-15 企业及任意祖先额度已改为企业版 Organization + 全祖先 Tags + User 原生联合执行，接入和 EB01–EB06 仍待完成；成本冻结及未覆盖运行验收继续独立跟踪。

本次改变后续实现顺序：先验证/接入原生模型、凭据、费用和预算，随后接真实 Main/app-server 正向链，再完成诊断、激活、退役与页面。停止扩大 Java 通用计费/预算和按模型配置包/容器发布实现。已暂存/未暂存代码、历史 SQL、失败报告和原操作均保留，迁移后再做受控退役。

2026-10-15 本期范围：A11 可靠正文链与模型调用跨系统可信事件采集保留设计，延后开发；正文可靠保存/容量接纳/归档/TTL/下载及完整重试、业务百分位、采集水位证明不计本期门禁。本期使用已核验原生查询和现有受信业务记录，缺项明确未接入；不新建采集链填满页面。预算/Key 受信绑定、业务授权/撤权、一次 dispatch、UNKNOWN 原结果查回及原有 AGT 安全治理职责保留。历史预算快照和人工费用核对工单继续删除；历史实施记录不改写。分期与后续完整合同见[管理前端设计](litellm-management-frontend-design.md)。

后续工作包保留但不排入本期 T08–T13/X01–X03：模型调用可信事件采集、关联/重试/样本/水位取证 → A11 可靠正文接纳/暂存/归档/容量/保留/下载 → 完整业务指标与追踪、A11 页面及延期 MF/V 验收。无计划日期，后续单独安排。

2026-10-16 当前决定：认证异常时中断当前调用，暂不修改 Codex core，不增加原生跨 401 稳定逻辑请求 ID。此前该 core 扩展选择由本决定替代。执行规则见[架构 5.2.1](litellm-integration-architecture.md#521-认证异常终止调用)，历史 401 恢复夹具结果继续保留。 新原生凭据的不可变网关归属及签发/领取/暂扣检查已完成开发验证；首次已知 Key 失败且无 hold 的凭据级终止控制入口也已完成开发验证；独立运行端来源转后续，下一步仍须完成员工 Main/Codex 至 Java/LiteLLM 的同次调用链与真实受限 Key 签发/领取联验，不能据此关闭 X01/X03。

2026-10-17 当前进度：认证终止、原 generation 持久阻断、Main 失败收敛、bootstrap 与首请求确认已有开发验证。实际固定 LiteLLM/Java/mTLS/PG 的正常 hold/一次发送使用独立测试 Key 和预置身份；实际员工 Electron/Main/Codex 至 Java/PG 的签名准备/ISSUE 则已走到真实受限 Key 的 Tags 授权拒绝。两者尚非同一次正向链，不能关闭 X01/X03。下一步在有效企业授权的固定目标环境核验受限 Key 签发/查询绑定/领取/实际采用，再串同一次真实 turn 暂扣确认、一次发送与原生 CNY 预算；无授权期间继续独立的任务终态/停止、工作区/审批与恢复实现。首期独立设备/进程证明及系统服务不再是这些工作的前置，runtimeQualified 继续 false；不能删 Tags、换无限制 Key 或改授权检查来宣称正向通过。

## 1 交付阶段

| 阶段 | 目标 | 完成条件与当前状态 |
| --- | --- | --- |
| M1 配置管理 | 复用既有三页签、草稿、D01、命令/审计；将秘密/价格/同步投影改为原生来源 | 旧目标已有证据；新原生来源和字段变化仍须对应实测 |
| M2 原生能力及受限检查 | 固定目标企业版 API、原生费用/预算、候选资源与受限诊断、真实 native 执行器 | 真实 LiteLLM/PG/Redis 及当前正向链；正式企业能力用有效授权验收，D02/EB 及运行条件逐项核对 |
| M3 激活与恢复 | 原生候选采用核对、业务 CAS、回退/停用、原生模型/凭据退役、页面恢复 | 实际原生 API/进程/故障证据，旧清理不误删回退资源；不再以旧包加载代替 |
| M4 受管调用全链 | 真实员工 Electron/native task/turn、原生 budget/spend、必要业务关联/撤销/恢复；正文与完整观测采集延后 | T13 与适用资格/产品条件全部通过才完成；当前未完成 |

## 2 实施任务清单

任务编号保留，完成条件按本次决定调整。原记录中“本批通过”仅代表当时范围，新方案不继承未经核对的验收状态。

| 编号 | 本次目标与前置 | 完成证据 |
| --- | --- | --- |
| T01 合同 | 固定原生所有权、企业 Organization/祖先 Tags 映射、薄适配 API/DTO/来源/后端标识与差异；后续代码按严格合同调整 | 文档一致性；新 DTO、原生 schema 与旧协议切换尚需实现验证 |
| T02 命令/迁移底座 | 复用既有 keyId/canonicalVersion、幂等/审计与历史升级规则 | 原证据保留；新增迁移不得改历史 checksum，适用变更回归 |
| T03 operation/预览 | 复用业务受理/CAS/outbox，区分 LEGACY_PACKAGE 与 LITELLM_DB_API；新凭据意图/发送占用/WAITING_FOR_SECRET 与 O08 | 原操作不改义；同值重输仅 NOT_STARTED，SEND_CLAIMED 崩溃不重发，原生网络写在 PG 事务外 |
| T04 草稿 | 保留稳定业务模型/Provider/版本；价格记录完整有效原生成本及目录身份，不实现计费器 | 原草稿/校验可复用，新增 native refs/币种/成本字段/effectiveCostDigest 实测 |
| T05 授权/default | 保留 D01、policyEpoch、企业默认与当前业务撤销 | 当前权限、空集、组织变动与原生 Key 范围/真实 dispatch 一致 |
| T06 凭据迁移 | 原独立加密卷转旧来源兼容；新秘密只由 LiteLLM 加密持久化，Java 仅隔离用途内容 HMAC/原意图 | 受控迁移/引用/脱敏/DB+salt 恢复及 O08 同值重输/密钥轮换/发送占用故障；不新增秘密双写 |
| T07 页面复用 | 保留现有页面，接新原生来源与差异显示；价格固定 CNY，移除新来源的 Java 上界/舍入字段 | 原页面结果保留；改变的提交/状态针对真实后端重验，原生部署/有效价格/同步/健康按 MF01–MF03 |
| T08 原生管理 API 与资源关联 | 依赖 T03/T04/T06；扩 LiteLlmAdminAdapter，原生 credential/model CRUD/block/delete、发送占用、固定成本目录/完整有效摘要、采用及引用删除保护 | 固定 core 1.106.0 + enterprise 0.1.76/真实 DB API，企业能力正式有效授权；凭据内存/回执丢失、两价并存/目录刷新/重启/迟到成本身份、部分采用；旧包协调器不作前置 |
| T09 受限诊断与报告 | 依赖 T05/T08/X01/X02；诊断 Key/原生预算、次数/期限、真实子项及清理/费用来源 | 首模型候选可检查，员工/其他 check 拒绝；功能 PASSED 不等于 QUALIFIED；不以 Java 计费或普通连接检查代替 |
| T10 原生候选激活与恢复 | 依赖 T05/T08/T09；核对原生部署采用，再业务 CAS；停用/降权/凭据恢复 guard | 首次/切换/明确回退与并发、回执丢失，未确认不切，已生效可查 |
| T11 原生旧版本退役 | 依赖 T08/T10；核清业务与原生资源引用，原 operation 清理恢复、回退接管、模型/credential delete | 不删共享 Gateway，不以 block 当停止；旧 cleanup 不误删新增引用，UNKNOWN 依赖来源不可核对则阻断 |
| T12 页面联调 | 复用 T07，诊断依赖 T09，发布恢复依赖 T10/T11；新 O08 受控同值重输表单；按分期合同接 A03/A05/A01/A09 的可得来源及 Key 诊断；A11 与新可信采集延后；预算限当前周期，待核对只查看/刷新，部门隐藏员工整体消费 | 当前真实 API/浏览器的 202/未知/查回/失败/失权/来源、等待/发送占用允许动作、秘密清除及旧新版本展示；MF01–MF13 按本期范围取证，MF09 及新采集依赖部分不计门禁 |
| T13 全链与交付 | 依赖 T12/X03、适用 G01–G07 与 D02 差异决定 | 当前源码及有效授权企业版 Gateway、真实 Electron/native、本期预算/可得费用/撤销/恢复、迁移与资源清理证据完整；不以延期的正文/完整采集作门禁 |

## 3 X01–X03 跨模块工作

| 编号 | 调整后的职责 | 完成条件 |
| --- | --- | --- |
| X01 业务准入与原生费用/预算接入 | Java 本期保留身份/binding、业务结果及一次 dispatch；正文与新可信采集延后；LiteLLM 负责预算/费用；预算特殊值按详细设计 2.4.1，费用关联有效成本身份 | 实际 hooks 时序、人民币价格采用、原生估算/迟到/释放语义、Organization/Tag 显式周期初始化、LIMIT/REMOVE 消费保留、原生广播/故障、全层联合预算及 EB01–EB06；认证异常终止原调用、原 turn 后续零发送，不以旧账本测试替代 |
| X02 原生诊断执行器 | Main → client → app-server → LiteLLM；真实中文/工具/多轮/流式及次数/期限/停止证据 | 当前真实 native 链和 LiteLLM 来源，不能用 Node 中 Main 类/HTTP 连接/合成成功取代 |
| X03 真实 Desktop 受管链 | 创建前可信非秘密 bootstrap/auth.command 私有通道；真实 thread/owner 后建立 task/当前业务准入/binding、领取 Key；启动真实 turn 后网关暂扣首个已认证请求，Main 签名绑定真实 turn 并确认权限后才允许原 attempt 上游发送；复用原签名操作 | 真实 Electron/native；command 上下文/Main 业务来源/并发任务隔离、缓存/正常轮换、认证异常终止且无重发、所有模型入口/恢复及非金额任务限额；当前业务来源或必要授权缺失保持拒绝；独立 OS 证明后补 |

当前 LiteLlmAdminAdapter 的原有限 Key 合同要迁移：User、Team/Organization 及完整祖先 Tags 来自 Java 受信组织映射，生成后查询核对，客户端不可指定或覆盖。T08 接入 Organization/Tag/Budget API，T05/X03 同步组织版本和旧 Key 撤权，T12 展示写入与缓存同步状态；不得用无主体/漏祖先 Key 声称共享预算已执行。详见[企业预算设计](litellm-enterprise-budget-design.md)。

X01 停止扩展 GatewayPricing、GatewayProviderUsage、GatewayPricedAccountingService 及 GatewayAccountingService 的通用金额/预算分支。task/attempt 幂等、已有来源与业务 UNKNOWN 按职责保留；body/capacity 和模型调用完整可信采集延后。原生查询/现有来源只作投影，不触发 Java 第二次结算。

## 4 推荐执行顺序与代码落点

1. **冻结新边界**：完成本次文档/许可核对，列出原生预算与 D02 差异；清点旧实现和未决 operation，不删代码或数据。
2. **最小原生互操作**：T08 与 X01，在隔离固定镜像/PG/Redis 中验证 credentials/model/keys、原生成本/预算及故障；不得继续扩大自研发布体系。
3. **真实正向链**：X03，创建前固定可信网关/Provider 非秘密配置和受认证取密通道 → 真实 thread/owner → task/当前业务准入/generation/binding/lease → 受限 Key 领取并证明实际采用 → turn/真实绑定 → 一次上游发送 → 原生费用来源。bootstrap 不依赖尚不存在的 thread ID，也不授运行；不先建占位 Provider 后切换。必要预算规则、当前业务授权及受限付费验收累计费用控制未齐备时只实现拒绝与独立部分，不用内部测试来源冒充；产品侧原生估算不要求 Java 另建保守上界算法。
4. **诊断/业务激活**：X02/T09，再 T10；应用新原生契约，不搭简化账本。
5. **退役与页面**：T11/T12；按原生资源 ID 和最新引用清理，最后才退役旧卷/包运行资源。
6. **全链封存**：T13；记录当前源码/镜像/数据库/前端产物、原命令、失败修复和实际清理。未通过项不关闭。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](litellm-integration-architecture.md#522-首期业务控制与独立证明延期)。

代码继续落在现有 enterprise model/integration/execution/gateway、管理端 ai-catalog/API、Main/shared/preload 和 AI-free client。不修改 app-server，不新增 Java LLM client，不直写 LiteLLM DB；Provider/路由/成本参数与秘钥持久化由原生 API 执行。业务命令、组织/权限仍由项目负责；正文/新采集是保留的后续设计，本期不建设。

## 5 验收归属

| 详细设计编号 | 任务 | 本方案真实证据 |
| --- | --- | --- |
| A04-01/02/04/06/07/10/15 | T02–T07/T08/T10/T12/X03 | 可复用不变的业务/页面行为；新增原生来源、资源关联与真实权限链重新验证 |
| A04-03/16/18 | T06/T08 | 原生 credentials、DB+salt 恢复、无秘密双写、原命令核对；旧卷测试只作迁移兼容 |
| A04-05/08/09 | X01/X02/T09 | 人民币原生费用/预算及已确认五项语义、Organization/Tag 原生缓存核验与必要补发、受限检查与真实 native 链；独立付费验收控制及其余 D02 差异逐项记录 |
| A04-11/12/14/17 | T08–T10/T12 | 原生 API/实际采用/业务 CAS/停用/事故恢复，不采用旧包阶段证明 |
| A04-13/19 | T08/T11/T12 | native deployment/credential 退役、在途与未知依赖、回退重用及清理竞态 |

另须覆盖 Organization + User + 全部祖先 Tags 的联合执行、Team/Key 归属、未知成本/非正估计、`apply_user_budget_to_team_keys`、共享 coordination Redis 故障、TTL/释放、多 Key 并发、跨月/调岗/后设预算与费用来源冲突。按[EB01–EB06](litellm-enterprise-budget-design.md#8-证据与完成条件)验收，开发 mock、多 Tag 并发单一负载或旧 OSS 报告不能算全部产品条件通过；不恢复旧 Java/PG 全层金额事务要求。

本次范围调整：删除历史预算快照及人工费用核对工单的设计、数据模型/API 和开发任务，不保留延期任务。T01 冻结当前预算与历史用量分区、原请求/操作的只读来源查询/刷新和员工整体消费字段权限；T08/X01 核对原生来源及历史范围可表达性；T12 按 MF04/MF11/MF13 验证历史期间参数拒绝、切换日期不改当前预算、同月调岗及迟到费用不泄漏、重复刷新不重发请求。本管理端部门管理员的 User.spend 固定隐藏，授权范围用量单独查询。A11 可靠正文链和模型调用可信事件采集保留设计、延后开发，不计本期门禁；既有来源/操作历史及 A07/A10 治理处置保持原范围；历史验证资产不改写为当前验收结果。

审查新增的必要证据：新凭据意图发送占用前丢内存、同值/异值及并发 O08、旧验证密钥缺失、占用后发送前崩溃和发送后丢回执均不重发；两价并存/目录刷新/重启后旧完整有效成本保持且迟到事件归原身份；各预算层零/null/正值/REMOVE/刚好耗尽的真实 API/缓存/共享消费行为；创建前 bootstrap、auth.command 多任务隔离/缓存轮换、认证异常终止及原 turn 后续拒绝的上游计数。用例归属见 T01 F03–F05/F09，当前均待实现验收。

验证命令沿 [管理端测试说明](../../management/testing/README.md)和 [开发验证参考](../agent-development-guide.md)。按行为先验，再补相关 type/lint/build；纯本次文档变更只检查内容、链接、差异。当前线上、原部署及累计费用均不动。

## 6 当前状态、差异和完成规则

- 本次企业预算方案已选定，设计目标为 core 1.106.0 + enterprise 0.1.76；开发行为测试部分通过，API 薄适配、秘密迁移、正式授权企业预算及真实正向链尚未按新目标验收，未升级部署。
- [静态复用审计](../../management/testing/results/a04-litellm-reuse-audit-20261014.json)记录了审计时 WIP：34 项定向集成中 33 项通过、1 项物理加载 readiness 失败。它属于旧发布链当前失败，不会因文档改变被记作通过，也不自动成为新模型 API 前置。
- 已有 M1、持有证明及分段 Electron/Key 管理结果保留；没有证明 Main/app-server 已完成真实企业模型推理采用，完整检查/激活/退役/页面仍未完成。
- G01/G02/G04–G07 和 [D02 差异清单](litellm-integration-architecture.md#123-原生能力与产品规则差异)各自跟踪。G03 独立证明转后续，首期以服务端核验的 Main 会话、签名与当前业务授权准入；不能将其标成独立 OS 证明。
- 受限付费验收仍需核对官方人民币价格、输入/输出/额外费项以控制原累计 CNY 1.00 上限；产品侧采用原生估算不解除这个测试约束，也不要求 Java 为全部业务请求补保守估算。原累计调用 0、费用 CNY 0.00 不重置。
- 不执行现有部署升级、不自动暂存/提交、不修改历史迁移或报告。仅当全部调整后的任务与适用产品完成条件满足，才可标产品实施 Goal 完成；本次文档目标可按文档交付验收，两者不互相替代。

### 6.1 设计审查整改

[原审查报告](../../management/testing/results/a04-litellm-oss-design-review-20261014.json)保留原结论，本次修正目标合同，未将代码或验收标为完成。

| 审查项 | 修订合同及实施归属 |
| --- | --- |
| OSS-DESIGN-01 | 架构 5.2/5.4、T01 4.4：可信配置先于 thread；Key 采用随后，auth.command 来源/上下文/缓存和 401 单次上游由 X03/X01 验证 |
| OSS-DESIGN-02 | 详细设计 3.2.1、T01 O08/TX03：隔离内容 HMAC、WAITING_FOR_SECRET、同值重输及唯一发送占用；T03/T06/T08/T12 实现 |
| OSS-DESIGN-03 | 详细设计 2.3、T01 PriceView/E06：完整有效成本/目录身份及刷新重启验证；T04/T08/X01，不能保持则 D02-GAP-03 |
| OSS-DESIGN-04 | 详细设计 2.4.1、架构 D02-GAP-01：预算特殊值严格映射；X01 实测，数值零产品语义继续待决定，不自动透传 |
| OSS-DESIGN-05 | T01 4.4：纠正 TASK_LIMITS_V1，保留三个非金额限额/签名/累计语义；与旧 Gateway 金额合同分开迁移 |

### 6.2 五项已确认规则的实施接续

本轮只更新设计，不增加 Java 金额算法或执行生产变更。旧 User/Team 周期证据保留，新企业版预算已有开发测试；Java 薄适配及正式验收未完成。

| 工作 | 归属及后续验收 |
| --- | --- |
| 人民币价格与展示 | T04/T07/T08/X01：国内人民币结算模型的全部适用成本字段实际采用、预算/消费/统计统一 CNY；内置美元缺项不得混入，真实 Provider 定价仍需核对 |
| 原生周期/释放/估算 | X01：按原生迟到费用、失败/取消/TTL 和估算偏差记录事实；不实现旧周期修正、永久金额占用或 Java 上界算法。业务 UNKNOWN/资源依赖及付费诊断门禁独立保留 |
| 创建月度主体与改额度 | X01/T08：User 创建时 null+1mo，Organization/Tag 先显式 Budget 周期再绑定；企业正额度、部门可 null，核对未来重置时间后签 Key。以后实体更新只改 max_budget，LIMIT/REMOVE、首次设限及次月重置按 EB04 复验 |
| 企业/部门缓存核验 | X01/T08/T12：优先使用 Organization/Tag/User 管理端点的原生广播；跨实例多 worker 及故障实测后按必要范围补原生通知，不能照搬旧 Team 缓存键；更新/同步分列，未确认实例隔离 |
| 企业与全部祖先预算 | T08/X01/T05/X03/T12：Organization/Budget、每部门独立 Tag/Budget、受信全路径 Key、组织变更失权、共享 coordination Redis 和 EB01–EB06；不创建第二套 Java 余额/金额事务 |

证据：[月度周期实测](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-monthly-cycle-validation-20261014/REPORT.md)、[缓存刷新与前端检查](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-auth-cache-refresh-validation-20261014/REPORT.md)。原默认 Team 跨实例缓存超额的失败证据保留，补测通过只证明所测通知路径可行，不能标记 Java 已实现或全部原生缺口关闭。

企业版新证据及版本/许可前提见[企业预算设计第 2/8 节](litellm-enterprise-budget-design.md#8-证据与完成条件)。旧 1.104.2 Team 通知结果只证明当时范围；1.106.0 新 Tag 原生广播、Organization/User 联合约束及正式授权必须分别验收。

### 6.3 管理前端覆盖接续

固定 core 1.106.0 + enterprise 0.1.76 前端/API 与当前代码的[覆盖清单和六列映射](litellm-management-frontend-design.md)是待实现合同。当前 A04 仅业务配置数据链有局部实现证据，A03 为 NOT_INTEGRATED、A01 首页未落地，A05/A09/A11 完整真实链尚缺；不得以页面入口或源代码存在关闭任务。首期不照搬全部原生 Dashboard，不开放自由长期 Key/任意组织 Tag 编辑、Playground、自动路由/fallback/cache 管理；可配置 retry/fallback/响应缓存继续关闭。

开发顺序与第 4 节一致，页面工作拆为可验收的小步：

1. T01/T04 先冻结新 DTO/逐路径权限与人民币有效价格；T08 核对 POST `/tag/info`、POST `/budget/info` 真响应，优先确认 Tag 当前周期 spend 来源、全部在途查询缺口和统计时间/覆盖。无可靠源则留 null/原因，不补 Java 账本。
2. T08/X01 完成原生模型/凭据/价格、企业/全路径部门/员工周期与缓存，以及受信 Key 绑定迁移；按 EB01–EB06 及 MF01–MF06 的本期可得来源/缺口验证，不建设新可信事件链。正式企业验收依赖有效授权，mock 单列。
3. X03 验证真实 Electron/app-server 的受信 Key/必要执行归属、一次上游、可得原生费用/usage 和撤销；新全量跨系统观测关联延后，缺失明确 UNLINKED；X02/T09/T10 随后完成受限诊断与激活，补齐 A04 真实状态和失败原因。
4. T12 先接 A05/人员详情统一预算与用量，再接 A01 概览钻取、A09 及只读 Key 诊断；A11 本期不开放，可靠正文/期限链及可信事件采集留后续；导出/核对仅查来源，不人工结算。
5. T11/T13 完成引用退役和当前真实 API/浏览器/桌面全链，按 MF/V 分期记录本期通过、缺口或未测；MF09 和完整采集依赖部分标“延后”，不用历史报告填充。

MF/V 是本轮新增的管理观测验收，均未因静态对照记作运行通过。预算执行与可观测字段缺失分开跟踪；无可靠在途源不阻止如实展示已知额度，但不得提供“准确可用余额”。

## 历史实施接续（保留原文，不作为新方案通过依据）

以下记录保留当时实现、失败、修复和报告的含义；其中旧配置包/秘密卷/Java 金额账本的后续计划已被上方原生方案替代。历史“下一步”及 Goal 状态仅代表记录日期，不能推导当前已通过或重新启动旧计划。

### 原 T02–T08 与 M1 记录

2026-10-12 T08 已开始实施，连续记录见 [T08 实施与验收记录](litellm-a04-t08-implementation-record.md)。新增 V016–V020 与 `deployment/` 服务：环境串行槽位、单调 fence/续租序号、精确资源 incarnation、八类引用、删除占用/执行/UNKNOWN、排队复用接管、固定秘密引用；完整包从最新目录和保留引用构建，Ed25519 制品不可覆盖并由 PG 登记。V021 追加最新实际代理完整目标的 Java/PG 双重推进约束；服务集合固定完整副本清单、递增 epoch，逐实例/代理证据有期限并绑定独立公钥；集合变化要求重新取证，旧进程排空保留引用。D01–D10 已连接专用 mTLS 入口，PG 固定服务证书/环境范围及当前部署意图，普通 Web 连接不能进入；旧制品重试不覆盖新意图。单主机 Docker 加载器及固定秘密消费许可已接入，实际 1.104.2 镜像完整节点读回、双副本失效阻止集合推进及 create/start 回执丢失核对已通过；主机实际节点签名观察和节点阶段的持久 mTLS 工作者已接入，签名落盘/D04 前实际终止 JVM 后原事件恢复重传已通过；实际固定接收代理与独立 PROXY 观察已接入，支持双副本完整核对及新 epoch 重取证；持久工作者已扩展接收阶段。V022 固定具体资源的执行器归属及当前代理资源保护；D10 已接入已停止具体节点的条件删除，删除回执丢失先核对原 ID，确认缺失后释放秘密与容量。执行端崩溃/daemon 未决动作、旧代理退役及推理/在途链的完整验收仍在推进，不等同于 T08 完成，不开放诊断或激活。本次新增在线验收费用上限已按用户最新要求改为 CNY 1.00。

T02 的具体落点、历史升级与轮换、验收矩阵及最终结果见 [T02 实施拆解](litellm-a04-t02-implementation-plan.md)。隔离环境的备份恢复、进程中断、数据库中断和真实宿主启动已补齐；生产旧密钥来源、多 writer 交接及个人 sudo 按部署环境另验。

T04 实际落点为 `model/` 下的严格 DTO、ProviderConfigurationService、ModelCatalogService、ProviderImpactSource 和控制器，P01/I01 汇总位于 `integration/IntegrationStatusController`。当前实现 P01–P04/P06–P07/P12、M01–M07/M09–M11、I01；启用、检查、激活和退役明确返回未接入。V010 提前建立目录/控制版本供预览使用，T05 继续实现同一记录上的 policyEpoch，避免第二套控制版本。协议/计价 profile 为 DRAFT_ONLY，出口白名单及结算币种由部署方显式提供，初始为空。

2026-10-11 T04 验证包括 8 项真实 PG 领域测试、严格输入/价格测试及 20 项 HTTP 合同。新增 2 项迁移测试固定 V009→V010，验证旧用户、命令、摘要及原 checksum 原值保留、重复运行和失败文件整体回滚后恢复。完整回归之后修正 I01 合同字段及 O04/O05 不存在对象的 404，再运行全部 20 项 HTTP 和 2 项升级测试通过。前端夹具类型/格式、启动器语法和 diff 检查通过；T07 页面、凭据持久化、真实 Provider 联网、最终交付身份及 M1 联调尚未验收。

2026-10-11 T05 已实现 G01–G05、P11、M17，落点为 `ModelGrantService`/`ModelGrantPolicy`/`ModelGrantEvaluator`、`ModelControlService`、`ModelControlImpactSource`、`AiControlService` 与 V011。组织仍使用现有部门/人员；事务钩子覆盖组织、认证、导入及恢复的现有版本更新路径。授权保存、默认清除、停用与控制 outbox/审计一起提交；同命令重传返回原结果，新停用命令仍递增停用代次并撤销诊断/待生效意图。停用取消请求使旧工作租约失效，但不伪造取消完成或外部清理。

T05 定向验证 5 项单元及 40 项真实 PG/HTTP/迁移检查通过，包括 8 项授权控制、22 项 HTTP 合同和 2 项 V010→V011 升级恢复，另回归 8 项 T04 领域测试。正向交集、失权/恢复人数和默认清除使用隔离的本地活动绑定夹具与测试资格端口，不能充当真实网关资格证据；生产未接入 T10 时仍拒绝新增无资格允许项及默认设置。随后完成整个后端回归：108 项单元（1 项原有演示跳过）及 66 项真实集成检查通过，覆盖现有组织移动、逐行导入、控制锁顺序和初始化审计故障回滚。前端夹具类型/格式、61 个文档本地链接及 diff 检查通过。T06 持久秘密、T07 页面、最终部署/恢复包及 M1 联调尚待完成。

2026-10-11 T06 已开始实现独立加密持久卷，落点为 `credential/SecretVersionStore`、`EncryptedVolumeSecretStore`、`SecretFingerprint`、`CredentialMetadataRepository` 及 V012。文件采用独立 AES-256-GCM 密钥环、随机 nonce、固定引用/卷身份 AAD、0700/0600 权限、进程锁与原子持久写入；内层 HMAC 保留原 keyId/算法/规范化版本，KEEP 不裁剪原值。加密备份恢复保留本地和 PG 销毁标记。PG 仅存秘密引用、字段名和指纹元数据，新增映射/运行引用与销毁占用互斥；仅有公共 claim 的暂存仍受保护。目录摘要只读 PG，凭据卷故障不成为停用事务中的外部 I/O。

T06 第一轮定向验证为 11 项真实文件系统测试和 48 项 PG/HTTP 集成检查通过，其中新增 8 项秘密元数据与 2 项固定 V011→V012 迁移。随后完整后端回归通过 124 项单元（1 项原有演示跳过）和 76 项真实集成检查，包含 14 项加密卷、2 项独立规范化向量及历史规则拒绝检查。覆盖强制终止 JVM 后取回同一快照、多 JVM 并发、内层/加密密钥独立轮换、仅占用恢复、缺历史密钥无新暂存、篡改拒绝、备份防复活、暂存后 PG 回滚、运行 UNKNOWN 引用阻止销毁、另一 PG writer 新增引用被销毁占用阻断及销毁回执丢失后的核对。未受理的公共 claim 同时保护暂存版本和基准版本。它们不代表 P08/P09 的受理和领域工作者已验收；两层 HMAC 的完整 HTTP 重传、取消/恢复、孤儿审计器、运维备份/恢复入口、T07 页面与完整 M1 联调仍需继续完成。

2026-10-11 T06 后续已接入 P05/P08/P09、凭据影响预览和 `ProviderCredentialHandler`。全 KEEP（含空 apiKey）返回 200 changed=false，真实变更返回 202 原操作回执；普通命令 input 仅持有非秘密动作、固定引用与内层指纹。并发受理在 PG 短事务中采用原占用的版本和两层元数据，卷 I/O 不持数据库锁。已受理重传先验原两层 HMAC，卷离线及预览过期仍找回原 operation。字段删除生成新快照并独立清理旧快照；整版销毁先提交 DESTROYING，再执行幂等删除并核对。取消只清理未生效的暂存；已开始的不可逆销毁在原会话失效后继续收敛。新的同 Provider 凭据命令在暂存前返回 OPERATION_IN_PROGRESS；全 KEEP 仍可安全返回未变更。

凭据入口这一轮完整回归通过 124 项单元（1 项原有演示跳过）和 92 项真实集成检查。其中 `ProviderCredentialIT` 的 14 项使用真实 PG/加密文件验证并发、仅暂存/仅占用、两层独立和同时轮换、缺历史密钥、受理回滚、取消、字段删除及销毁丢回执；仅活会话传输为夹具，PG 来源授权真实。24 项 `EnterpriseContractIT` 中新增 2 项真实 HTTP/PG/Redis/worker 凭据验证，证明写入到完成、严格字段/权限、全 KEEP、列表脱敏及实际应用日志/命令/审计无材料。其余回归覆盖 W02、原模板和 T02–T05；62 个本地文档链接及 diff 检查通过。`credentialReady` 已按实际卷/当前密钥可用性返回，检查与激活继续不可用。尚须交付孤儿核对器、运维停写/恢复与空卷身份处理、完整 HTTP 两层轮换重启证据；不将这些底座/接口测试等同于 T06 或 M1 整体验收。

2026-10-11 已补齐 O06 显式恢复授权：V013 将恢复命令、当时的管理员身份/授权版本和不透明会话引用单独持久化，并冻结原受理身份及意图。原管理员会话失效后，当前正常 Web 管理员可通过原 operationId 和设计约定的 `mode` 恢复；工作者领取时固定恢复授权，提交前分别核对实时会话和 PG 撤销事实。恢复授权、版本/outbox、审计和回执同事务，重复命令不续期、不换授权；取消和不可逆销毁仍按各自阶段规则收敛。首轮 49 项定向集成通过（17 项凭据领域、8 项操作、24 项 HTTP）；补齐真实 Web 登出/重新登录恢复、UUID 路径规范化重传和 V012→V013 迁移后，最新完整回归通过 124 项单元（1 项原有演示跳过）及 98 项真实集成检查。其中凭据领域 17 项、HTTP 合同 25 项、恢复授权迁移 2 项、操作底座 8 项；原 W02、模板及其余 T02–T05 回归继续通过。62 个本地文档链接及差异/新增文件空白检查通过。T06 的孤儿核对器、运维停写/恢复、空卷身份处理和完整 HTTP 两层轮换重启证据仍待交付，T07 页面及 M1 联调尚未完成。

2026-10-11 已接入 V014 的 PG 卷身份、持久停写和维护历史，及 `SecretVolumeAuthority`/`EnterpriseSecretCli`。正常操作不自动替换已登记的丢失卷；维护先排空物理锁，再阻断所有普通秘密写入和新增引用。恢复按当前 PG 销毁清单合并本地标记，恢复写入前逐项认证所有 AVAILABLE 与已受理 STAGED 固定版本；旧备份缺版本时保持停写。停写/恢复与各自审计同事务，恢复回执重传不重新停写；备份/恢复的文件效果与后续审计分步完成，审计失败保留维护状态，密封 backupId 可认证查回。CLI 沿用 root/sudo 身份与受控终端，不启动 Web 或后台工作者，成功事件记录实际 OS 身份，未新增 Web 回读或下载入口。

这一轮完整回归为 127 项单元（1 项原有演示跳过）及 109 项真实集成检查通过。其中新增 9 项 PG/加密文件维护测试、2 项 V013→V014 升级与整体回滚测试、3 项 CLI 参数隔离单元；修复了故障注入发现的备份审计异常边界。新增 1 项 Playwright 用真实 HTTP 写入凭据，再由另一 root + PTY 进程停写、备份、认证查回 backupId，模拟丢卷/后端重启后恢复原身份、固定凭据与原命令回执；OS 审计、无监听端口和无材料输出均通过。此联调验证容器身份，不能代替生产宿主 sudo 或最终交付构建验收。前端夹具类型/lint/格式、71 个文档本地链接及差异/新增文件空白检查通过。T06 仍需孤儿核对器及完整两层 HMAC HTTP 轮换证据；T07 页面及 M1 联调、T02 最终补证/发布身份仍未关闭。

2026-10-11 已实现 `SecretOrphanReconciler`、V015 和本机 `secrets-reconcile` 入口。扫描只取得认证元数据，逐条短事务核对公共 claim/回执、受理及 UNKNOWN 操作、当前指针、映射和未释放运行引用；永久占用与预留审计先提交，再在事务外幂等销毁并提交完成审计。材料孤儿使用独立表保留原身份/指纹，不改绑 Provider 版本槽；两张公共命令表、暂存、版本和 operation 与占用共用 PG 命令锁。公共占用不按 TTL 自动放弃。丢销毁回执或完成审计失败后，重试沿用原销毁编号；旧备份恢复同时保留孤儿占用和 PG 原编号，阻止材料复活。

这一轮完整回归为 127 项单元（1 项原有演示跳过）和 119 项集成通过，新增 8 项真实 PG/加密文件孤儿测试及 2 项 V014→V015 升级/整体回滚测试。扩展原 Playwright 维护用例，实际 root/PTY 核对已受理凭据，证明保留材料及原 HTTP 回执，继续验证无监听和无材料输出。随后将清理后重新登记原暂存补为明确 409，再通过 67 项定向 PG/HTTP 检查及 3 项 CLI 参数检查，生成最新 JAR；它们覆盖最后修改的凭据/恢复/接口范围，不重复计入 119 项完整回归。前端夹具类型/lint/格式、Python 语法、94 个本地文档链接及差异/新增源文件空白检查通过。T06 尚缺完整两层 HMAC HTTP 轮换证据；T07 页面及 M1 联调、T02 最终补证/发布身份仍未关闭。

2026-10-12 T06 完整 HTTP/CLI 矩阵 9 项通过，覆盖普通命令轮换、已受理凭据，以及仅占用和暂存后回滚各自的外层/内层/两层轮换、缺失历史密钥、并发原编号重传，另覆盖真实 root + PTY 丢卷恢复与孤儿保护。联调发现并修复 PG 微秒四舍五入与加密文件纳秒时间的身份比较差异；保持原密封字节不变。14 项加密文件单元及 45 项定向 PG 检查通过，新增三种边界时间验证。它们与先前 119 项完整回归分别记录，不相加宣称整轮结果。

T07 已实现三页签、Provider/映射/精确价格/授权编辑、历史版本只读、影响预览、202 进度、命令查回、单层放弃确认及会话清除。实际页面目录为 `management/frontend/src/pages/admin/ai-catalog/`，公开路由仍为 `/admin/models`；避开 Umi 将 `models/` 下页面扫描为全局 model 的保留规则。生产构建、类型/lint、24 项单元及首批 10 项浏览器检查通过；补充页面和共享 W02 回归仍在执行。配置/可用性/授权分开展示；未接入的在线可用性按合同返回 UNKNOWN。该合同修正另有 127 项单元（1 项原有跳过）和 33 项定向 PG/HTTP 检查通过。

T02 真实 pg_dump/pg_restore 检查已通过：命令、claim、Provider、审计和迁移记录原值恢复，重启后原编号仅返回原结果。随后完成浏览器 Java 强制终止、真实 PG 中断恢复和 Java 21 宿主启动器检查；查询失败保持待确认，恢复后先查原编号，404 后仅由用户显式重传原内容。

2026-10-12 M1 最终收尾：完整后端 verify 为 127 项单元总数（126 通过、1 项原有跳过）及 122 项集成全部通过。前端 24 项单元、完整源码及测试类型/lint、生产构建通过。最终 18 个 Playwright 文件共 65 项用例，按独立批次覆盖 40 项 API 和 25 项浏览器，去重后全部通过；包含 14 项 A04 页面、2 项进程/PG 恢复和 9 项 W02 页面。各批与修复记录保存在交付证据，不将前期失败的整轮报告改写成全部通过。

最终联调修复了账号轮询遇到临时故障时卸载待确认表单的问题；首次核验仍失败关闭，已核验页面保留原命令，明确失权后须再次成功核验才能开放。空凭据保持提交同样携带合同要求的预览编号。导航、关闭、受理及失权清除秘密输入与重传闭包；字段删除核对新固定版本和不可变历史，不把版本 ID 当连续序号。中断 worker 的测试清理已补齐 Compose 必填配置，遗留资源按本次标签清理并验证通过。

可信恢复身份为 `enterprise-ai-m1-20261012`，JAR SHA-256 为 `75a45bfe07298b50256b8c2e82cd2cad72b89f0266aa290fc8d39b0f659d56ac`。镜像封装使用实际 verify JAR，复制后字节一致，6 项导出匹配/拒绝检查通过；Docker 内重新编译源码因镜像仓库认证超时未完成，不将封装报告称为容器源码重建。前端 45 文件摘要、15 个迁移文件及工作区源码摘要一并记录。旧 root 身份已归档，现有部署和恢复 JAR 没有被自动替换，远程 CI 与生产容量/HTTPS/sudo 未执行。

### 原 X01 记录

2026-10-12 X01 已开始实施，见 [X01 实施记录](litellm-x01-implementation-record.md)。V023 与 `gateway/GatewayAccountingService` 建立共用 task/generation/binding/request/attempt 关系、原子月预算和容量预留、冻结计费范围、整月可选预算回填、UNKNOWN/结算及可靠字节保存。首批 3 项单元、65 项相关 PG/迁移集成通过，包括新增 14 项账本/正文、2 项升级/回滚。随后 V024 接入独立网关证书身份、实际 TLS connector 隔离和 XAPI03 正文/XAPI06 恢复 HTTP；11 项真实 HTTP 和 2 项升级/回滚通过。相关回归首次 6 项单元通过、46 项集成中 3 项失败；补 Web 测试迁移基线后定向复验这 3 项全部通过，去重后 6 项单元、46 项不同集成用例通过，完整成功/失败及冻结证据见实施记录。首次节点启动未 READY 的根因仍未确认，不以重跑成功改写历史失败。V025 又接入同一 attempt 的累计验收费用投影、严格 12 位金额与 PRICE_V1 计算；最终冻结回归 17 项单元、59 项真实 PG/HTTP/迁移及目录/操作/Web 权限集成全部通过，无失败或跳过；其中累计账本 22、网关 HTTP 12、V025 迁移 3，证据见实施记录。300 秒 Key/lease、正式价格与可信 usage 的拥有者、一次性 dispatch 和真实 ASGI 交付仍未接通；实际累计 Provider 费用 CNY 0.00，上限 CNY 1.00，模型入口继续关闭，不等同于 X01 完成。

V026 已接入原 attempt 的价格 snapshot/profile/模型边界冻结，以及 XAPI04 所属终态正文引用与 JSON/SSE 用量计价；缺完整用量记 UNKNOWN，超上界保留占用并暂停模型、推进控制 outbox。修复网关与企业命令的相反锁顺序。相关验证覆盖 24 项单元、82 项不同 PG/HTTP/迁移/目录/授权/操作/Web 集成，分批修复后均通过；完整轮失败和定向复验分别保留，不能记作一轮全绿。该轮实际 Provider 来源、运行边界资格、管理员费用核对、300 秒 Key/lease、XAPI01/02/05 与一次性派发尚未完成；Provider 最终账单为 UNVERIFIED，付费入口继续关闭，见 [该轮验证报告](../../management/testing/results/x01-usage-evidence-20261012.json)。

V027 已加入原 binding 的 PG 时钟 300 秒租约、固定任务/代次/session/execution 归属、CAS 续期、永久过期/撤销及只追加事件。固定 LiteLLM 1.104.2 原生 Key 管理适配器已通过 6 项实际 HTTPS/PG 用例，包括有限模型/端点、无管理权限、精确哈希删除、证书 pin、真实创建后回执丢失不重试及真实五分钟过期。新增 SQL 锁顺序与相关回归 92 项集成全部通过；两轮去重为 24 项单元、98 项不同集成，无失败/错误/跳过，历史编译/启动失败另行保留，见 [V027 验证报告](../../management/testing/results/x01-native-key-lease-20261012.json)。该报告保留原源快照，后续凭据实现的当前结果由 V028 报告接续。

V028 已加入内部持久原签发意图、隔离 Redis 加密一次性交付、PG 先消费再领取，以及企业撤销/原生删除分别核对。签发未知不重建 Key，交付窗口固定最长 30 秒，PENDING binding 只在原上下文和原生 Key/密文副本核实后转 ACTIVE。首轮 24 项单元、30 项集成通过；补期限和故障边界后最终 24 项单元、100 项集成全绿。两轮去重覆盖 117 项不同集成，原始证据及哈希变化保留，见 [当前凭据交付报告](../../management/testing/results/x01-native-credential-delivery-20261012.json)和 [X01 实施记录](litellm-x01-implementation-record.md)。内部协调链没有 Web/桌面入口；真正任务/实例/当前权限拥有者、Main 采用、持续清理及完整准入仍待接入，不授运行资格或 dispatch，不等同于 X01 完成。

### 原 X03 会话与持有证明记录

2026-10-13 X03 已补锁定原生 command-auth 协议证据，以及 V029 独立后台 Desktop 登录/重置码/改密/退出和可撤销来源。后台批全单元 160 项通过（另有 1 项原有跳过）、75 项相关真实集成通过，见 [Desktop 会话报告](../../management/testing/results/x03-desktop-session-authority-20261013.json)。随后 Main 私有系统加密存储、shared/preload 白名单及企业账户入口已接入：48 项定向单元、2716 项完整桌面单元通过（另有 3 项原有跳过），真实 Electron 与 Java/PG/Redis 会话验收通过，见 [Main 会话报告](../../management/testing/results/x03-main-private-session-20261013.json)与 [X01/X03 连续记录](litellm-x01-implementation-record.md)。后续已补 OPEN/CLEAN 关闭确认、同目录 Main 独占，以及实际磁盘拒写和远端退出故障后 SIGKILL/重启禁止旧会话复用，真实桌面用例通过，见 [崩溃恢复报告](../../management/testing/results/x03-main-session-crash-20261013.json)。实例挑战、真实任务归属及网关 Key 采用、完整 dispatch/员工链仍未接入；此批进展不关闭运行资格或 T13。

2026-10-13 后续 V030 与 Main 已接通 [实例持有证明 V1](litellm-execution-proof-v1.md)。67 项 Main 定向单元、2 项 Java 签名单元、43 项真实 HTTP/迁移检查通过；桌面全量 2748 项通过，另有 3 项原有跳过。真实 Electron→Java/PG/Redis 验证签名接受、原来源绑定与重启新密钥，同时保留原崩溃恢复检查，见 [持有证明报告](../../management/testing/results/x03-execution-instance-proof-20261013.json)。持有证明不授予 OS/软件或运行资格；真实 task/代次/binding、受控凭据采用和完整 dispatch 仍未接通，G01/G02/G03 与 T13 不关闭。

## 2026-10-13 接续进度：本地任务归属

原任务交接的四项真实集成失败已定位为 reset 遗留 V023 task 父记录，保留断言修复后 51/51 通过。真实 Electron/native/Main 与后台任务登记和永久本地 owner 接线已经验收；零 turn 的锁定 native 不持久化 thread，重启只能查回原任务元数据并明确 UNAVAILABLE，不能据此关闭原生恢复门槛。当前桌面全量 2799 项通过、3 项原跳过，详情和历史失败见 [本地归属阶段报告](../../management/testing/results/x03-native-thread-owner-20261013.json)。用户确认独立执行端资格暂无，运行权限继续默认拒绝；受管目录等独立范围继续实施。Provider 配置已恢复，官方价格已查，但完整费用上界未合格，累计付费调用和费用均为零，CNY 1.00 上限不重置。T08–T13、X01–X03 均按原完成条件继续，整体目标未完成。

## 2026-10-13 接续进度：当前主体目录

真实 Desktop 当前主体目录已连接 Main/preload/企业页面，固定只读路由复用当前授权与资格判定；显式选择匹配当前目录/策略/能力，失权重选且不自动回退，退出丢弃迟到结果。49 项真实 Java 合同、4 项签名单元及真实 Electron 目录/本地归属/身份回归通过；当前桌面全量 2819 项通过、3 项原跳过，lint 0 错误，类型/构建与相应基线通过，详见 [目录阶段报告](../../management/testing/results/x03-desktop-model-catalog-20261013.json)。首次两个真实 500 的 null 默认模型分支已保留断言修复，原失败证据保留。合格活动模型正向目录、原生采用、generation/binding/Key/dispatch 与全链尚未完成；独立资格和完整费用上界仍缺，付费调用和费用继续为零，不关闭 T08–T13、X01–X03 或整体 Goal。

## 2026-10-13 接续进度：映射资源的运行引用

V032 将已知映射资源的 generation/request/attempt 保护接入原 T08 引用事务；新资源继承当前/UNKNOWN owner，清理与新增引用互斥。已知执行终态不再被费用 UNKNOWN 覆盖，费用已结算但执行未结束时仍保留引用。164 项后台单元、169 项不同真实集成及最新 V032/JAR 的真实 Electron 目录/native 归属通过；升级缺归属拒绝、整体回滚、原生 300 秒 Key 期限和本批容器清理均有证据，见 [资源依赖阶段报告](../../management/testing/results/x01-resource-dependency-20261013.json)。原代理依赖/退役、权威停止/关闭及剩余网关入口仍未完成，整体目标和 T08/X01 继续开放；累计 Provider 调用/费用仍为 0，未升级现有部署。

## 2026-10-13 接续进度：内部依赖及诊断账本快照

X01 的内部 ResourceDependencySnapshot 和 CheckAccountingSnapshot 已接入真实 PG 来源核对，返回原关联、PG 时间和版本，独立呈现执行/费用/正文未决；来源失败或水位不足返回不可核对，快照不授删除或检查资格。最终源码 15 项相关单元、77 项真实 PG/HTTP 验证通过，无跳过；首轮夹具错误、原 PG 拒绝和 HTTP 超时均保留，22 个测试容器确认清理。当前 C/R 检查生命周期尚未采用这些端口，未知 check 或缺服务绑定仍不能作为零调用检查；详见 [本轮报告](../../management/testing/results/x01-dependency-snapshot-ports-20261013.json)。继续接原检查来源、代理依赖、权威停止与其余任务，运行资格和完整费用上界不变，付费调用/费用均为 0，Goal 未完成。

## 2026-10-13 接续进度：已签名代次控制与原拒绝回执

V033 将 Main 的真实 native thread/永久 owner、当前任务版本与原逻辑意图接入独立代次签名。有效签名只消费一次，拒绝回执和审计同事务提交，丢回执只查原 operation；原来源、版本和摘要不可改写，新会话不能复活旧许可。独立运行资格没有生产放行来源，当前只有 REJECTED 分支，不创建 PREPARED generation、binding、lease、Key 或 dispatch。详细协议见 [持有与控制协议](litellm-execution-proof-v1.md)。

本轮最终 9 项相关 Java 单元、139 项真实 PG/HTTP/迁移检查和 147 项桌面定向单元通过。真实 Electron/native/safeStorage/Java/PG/Redis 验证原签名拒绝、迟到响应隔离、原 operation 查回及重启后的历史缺失拒绝；初轮 native 用例因内部目录刷新漏 requestId 失败，保留原断言修复复跑。桌面完整 2834 项通过、3 项原跳过；发布合同 44、参考分析 10、原生 verifier 23 项通过，类型、严格 E2E 类型、lint、构建与原生边界通过。19 个 Java 容器和四个 Electron 项目独立确认清理，部署 JAR 未变。详情和其他中途失败见 [本轮控制请求报告](../../management/testing/results/x03-signed-generation-control-20261013.json)。

当前完成的是控制请求的真实拒绝与恢复核对，正向代次准备、累计限额/当前指针、真实 turn 绑定、受控凭据采用、一次性 dispatch、检查/激活/退役/页面与全链仍待接续。独立资格与完整费用上界继续缺失；累计 Provider 调用 0、费用 CNY 0.00，CNY 1.00 上限不重置，T08–T13、X01–X03 与整体 Goal 未完成。

## 2026-10-13 接续进度：冻结任务限额与原调用计数

V034 在真实任务登记事务冻结部署限额和空代次指针，原 attempt 的预留/消费/释放与 request、预算、正文同事务保留。已派发次数不因 UNKNOWN、取消或结算重置；较晚成功不抹掉较早未知调用的失败占用。PG 当前来源和锁限制并发最后一个名额，关闭 task 或时长耗尽后不能派发原 HELD。活动时间目前仅为保守上界，CLOSED 元数据不能授权关闭区间或下一代次；权威未启动/原生停止与恢复仍待接续。

最终 11 项相关单元、分批去重 152 项真实集成及当前 JAR/V034 的真实 Electron/native 与 Main/后台两项端到端通过；末轮变更的 43 项集成已单独复跑，其他 109 项覆盖本批未改变的行为。严格 E2E 类型及 lint 通过；287 项源码/构建哈希一致，29 个 Java 容器和两个隔离项目独立确认清理，现有部署未升级。详细范围、末轮复核和未验收项见 [任务限额阶段报告](../../management/testing/results/x01-task-execution-limits-20261013.json)。不将内部组件夹具计为正向执行资格、代次恢复或真实 Provider 派发。累计调用/费用仍为 0，原 CNY 1.00 上限不重置，整体目标未完成。

## 2026-10-13 接续进度：提交时 owner 与限额来源

V035 关闭 V034 插入前检查看不到未提交 owner 的缺口，并拒绝较晚登记 owner 收养缺限额执行历史。原迁移保留；写入统一实例/控制/task 锁顺序及 READ COMMITTED，owner/request 提交时重核原限额/thread/计数来源。已有不一致 Desktop 历史要求核对，不补零；纯元数据缺配置仍可登记。

最终 11 项相关单元、两批 167 项不同的真实集成及当前 V035 的真实 Electron/native、生产 Main/真实后台两项端到端通过，无跳过。旧数据库漏洞复现、真实双向并发提交、晚期 DDL 完整回滚、未改断言的原合同/记账/部署回归及独立清理均有证据，见 [提交来源报告](../../management/testing/results/x01-task-execution-commit-sources-20261013.json)。严格 E2E 类型及修改 fixture lint 通过，290 项源码/构建一致，33 个 Java 容器与两个隔离项目无残留。未改 Java/桌面生产代码和既有部署；实际数据库加载新增迁移，不把相同 JAR 的历史运行计为本轮验收。独立资格和完整费用上界仍未合格，累计付费调用/费用仍为 0，原上限不重置；正向 PREPARED、turn/binding、Key 采用、dispatch 和其余任务继续开放，Goal 未完成。

## 2026-10-14 接续进度：首次准备事务

V036 将独立资格、当前显式模型选择及原冻结限额核对后的首次 PREPARED 接入生产签名控制事务。原挑战、task 版本、generation、PENDING binding、PG 原租约、ISSUING 凭据申请、计时/指针/资源引用、不可变原回执和审计一同提交或回滚。Main 严格核对并保存原私有准备回执，Renderer 只收到 PREPARED 和 `executionAuthorized=false`。原准备结果不能刷新期限、改写旧拒绝或作为运行许可，见 [固定合同](litellm-execution-proof-v1.md#v036首次-prepared-事务与原准备回执)。

本轮当前源码 13 项不同 Java 单元、176 项不同真实集成、完整 Desktop 2836 项及发布合同 44/参考分析 10/原生 verifier 23 项通过；Desktop 仅保留原有 3 项跳过。类型、严格 E2E 类型、构建通过，lint 0 错误/584 项既有警告。当前 V036/JAR 的真实 Electron/native/系统 safeStorage 和生产 Main/真实后台 Node 用例各 1 项通过；这些端到端验证生产默认资格拒绝及原元数据恢复，PG 组件正向 PREPARED 不代表可信资格或原生采用。295 项源码/构建哈希一致，33 个 Java 容器和两个项目独立确认无残留。首三轮 PG/夹具失败及受 sandbox/并行负载影响而停止的初轮 Desktop 运行均保留，最终修复复跑，原断言和生产约束未降低。详见 [首次准备阶段报告](../../management/testing/results/x03-generation-preparation-20261014.json)。

独立可信资格来源仍暂无，生产继续默认拒绝。实际凭据发行/交付/采用、可信 turn/binding、一次性 dispatch、权威关闭/恢复及检查、激活、退役、页面和全链继续开放；PREPARED 尚不能激活或关闭。累计付费调用 0、费用 CNY 0.00，原 CNY 1.00 上限不重置，完整费用上界未合格；未升级现有部署，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 准备阶段凭据发行与领取接续

V037 修正原生启动前的凭据顺序：原 PREPARED/PENDING 来源下发行、领取原有限 Key，Key ACTIVE 不激活 binding。当前账号/会话/实例、原资格期限、策略/目录/模型映射、原限额/计时/指针及原 lease 在写入和提交时核对；原领取仍为 PG CLAIMING → Redis GETDEL → PG CLAIMED 和短期内存回调，错误接收者不能消费，并发只交付一次。V036 首次完整准备事务的延迟来源约束保持，直接 SQL 激活仍拒绝。

本批 13 项不同 Java 单元、三批去重 216 项真实集成通过，无跳过；原凭据回归 15 项保留，新增准备凭据 10 项、迁移 2 项通过。24 项凭据用例通过后只追加并单独运行晚期来源测试，不计成一次最终 25 项全量运行。账号版本在发行意图写入后改变时，整个事务回滚，实际 LiteLLM 创建 Key 请求计数为 0。严格 E2E 类型及修改 fixture lint 通过，当前 V037/JAR 的真实 Electron/native/系统 safeStorage 和生产 Main/后台 Node 用例各 1 项通过，仅取证默认资格拒绝与归属恢复。298 项源码/构建一致，49 个明确 Java 测试容器和两个项目的容器/卷/网络无残留；首轮失败保留。详见 [准备凭据报告](../../management/testing/results/x01-prepared-credential-delivery-20261014.json)。

内部 PG fixture 不签发可信资格，未新增公开凭据入口；真实 Main 原生采用、可信 turn/binding、一次性 Provider 派发和后续检查/激活/恢复/退役/页面及全链仍待完成。Desktop 生产代码与上一批构建未变，不重复无改动的全量单元/构建；既有部署不升级，不自动提交或暂存。独立资格来源仍暂无，完整费用上界未合格；累计付费调用 0、费用 CNY 0.00、原上限 CNY 1.00 不重置，T08–T13、X01–X03/Goal 保持开放。

### 2026-10-14 公开签名凭据控制接续

V038 增加原 PREPARED 的 ISSUE/CLAIM 签名挑战、不可变原结果与固定 Desktop 路由。当前 NORMAL 来源、原 task/instance、独立运行资格、原资格作用域及期限、当前目录/策略/权限和原准备凭据在授权及协调器每个短事务重验。后台原生 Key 管理运行配置仅在显式启用并具备实际 TLS 信任/pin、管理源与独立加密 Redis 时创建；配置存在不授资格。一次性材料只在领取成功的有界输出回调返回，普通原操作查询不包含或重放 Key。

本批 17 项不同 Java 单元、227 项不同真实集成通过，无跳过；严格 E2E 类型和修改夹具 lint 通过。当前 V038/JAR 的真实 Electron/native/系统 safeStorage 与生产 Main/真实后台 Node 各 1 项通过，仅验收默认资格拒绝、原 owner/限额及退出和重启，Node 不替代 native。307 项源码/构建哈希一致，53 个明确 Java 测试容器及两个实际项目独立确认无残留。 首轮因白名单遗漏在编译阶段停止，后续真实失败及最终源码/XML/JAR/日志保留，修复不降低原断言或生产约束。详见 [签名凭据阶段报告](../../management/testing/results/x03-signed-native-credential-control-20261014.json)。

独立可信资格来源仍暂无，生产保持默认拒绝；原生 Main 凭据采用、可信 turn/binding、一次性 dispatch、权威关闭/恢复，以及诊断、激活、退役、页面和全链仍按完成条件开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整费用上界未合格；现有部署不升级、不自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原凭据 ISSUE 与私有恢复

沿 V038 接入生产 Main 的原 ISSUE 签名和当前拥有者控制。Main 在挑战前保存规范原意图；HTTP 拒绝或响应丢失后只 GET 原 credential operation，不重放签名、重建原凭据或领取材料。受控入口只接收 requestId/clientTaskId，原 preparation/version/session/instance 来自加密 owner 记录；仅原会话和实例、原 native history 与当前 READY/version 可发新 ISSUE。未知原操作或已 ACCEPTED 原授权阻止替代发送；本人新合法会话可恢复历史原结果，不能迁移原发行权。Renderer 只收到有限结果和 executionAuthorized=false。

本轮定向单元 69 项通过；桌面全量 2849 项通过、3 项既有跳过，release/reference/native verifier 原检查均通过。Main/Renderer 类型、严格 E2E 类型、lint 和桌面构建通过；当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 各 1 项通过，两个实际 Compose 项目独立确认无残留。309 项源码/构建哈希一致。 原失败、修复和边界见 [Main 凭据 ISSUE 阶段报告](../../management/testing/results/x03-main-credential-issue-control-20261014.json)。独立可信资格来源仍暂无，生产保持默认拒绝；本轮未发送 CLAIM、未领取或采用 Key、未创建 turn 或授 dispatch。原生采用、可信 turn/binding、一次性派发、原授权与发送间崩溃恢复、权威关闭及下一代次恢复，诊断、激活、退役、页面和完整正向验收仍开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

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


## 2026-10-15：固定原生 API 与模拟授权开发验证（部分完成）

V041 原生映射/写入占用底座之后，增加隔离固定源码 HTTP/PG 夹具、原生 credential 薄适配和独立用途内容 HMAC。凭据查询只保留字段名/关联，不将掩码或对象存在当秘密正确证明；原直接写 ACK 不能由查询补造。测试启动器默认保留授权拒绝，显式模拟授权仅用于隔离测试数据库，不修改固定参考源码、不进入生产 JAR，也不计正式企业验收。

当前源码 23 项单元/TLS 故障夹具和 16 项集成共 39 项通过，无失败、错误或跳过；其中 9 项为真实业务 PG（原生适配使用测试替身）、4 项为无模拟授权的固定源码 HTTPS/PG、3 项为明确模拟授权的企业开发用例。实际企业预算 80→100 保留原周期及测试注入的 spend=60；独立祖先 Tag、直接部门 Team/User 和执行 Key 创建/核对/临时清除/删除通过，没有 Provider 推理。两次企业正向失败分别暴露 Organization 嵌套 Budget 过滤 reset、Key 列表将 organization_id 投影为 org_id；已修正适配及当前设计，保留原严格周期、消费、主体和 Tags 断言，完整复跑通过。Tag 创建前增加 Router 只读核验，未就绪不消耗实体创建发送占用。

夹具使用旧依赖基础镜像加载固定 core 1.106.0 / enterprise 0.1.76 / extras 0.4.108 源码并重新生成 Prisma；不是完整目标依赖/Rust 发布镜像。凭据加密、模型两价格并存及本地回读均不能证明全 worker 采用、完整有效费用冻结或实际预算执行。原生秘密持久意图/O08、模型操作与价格冻结、生产 API/handler 接线、真实 Main/app-server 采用/dispatch、诊断/激活/退役/页面和授权正式验收仍待完成。V001–V040 与原暂存内容保持，参考源码干净，测试容器按确切 ID 独立确认回收，未升级既有部署或自动暂存/提交。累计付费调用 0、CNY 0.00，原 CNY 1.00 上限不重置；T01/T03/T04/T06/T08–T13/X01–X03 和 Goal 保持开放。详情见 [原生 API/凭据开发阶段报告](../../management/testing/results/litellm-native-v1-source-and-credentials-20261015.json)。


### 2026-10-15：原生 Provider 凭据持久意图与 O08（部分完成）

新增 V042 与 NativeProviderCredentialService/Controller/Handler、NativeCredentialIntentRepository；P08/O08 以显式 `LITELLM_NATIVE_V1` 版本头和 DTO 接入，原 operation 按 executionBackend 分流，旧卷与包工作者不处理原生意图。内容 HMAC 独立用途，绑定原 actor/命令/operation/版本/preview/完整字段动作和精确秘密字节；新秘密只驻留专用请求及原生发送内存。当前 profile 仅完整非空 apiKey REPLACE，KEEP/部分替换明确 REQUIREMENT_GAP。

业务 PG 短事务原子提交意图、原回执、operation/outbox/审计；网络 POST 前独立持久取得唯一 SEND_CLAIMED，秘密不进入 outbox。NOT_STARTED 丢内存进入 RUNNING/WAITING_FOR_SECRET，不反复入队；O08 同值重输使用当前管理员的独立命令和授权，保留原受理人。占用后崩溃、回执丢失、查到掩码对象/404、PG 无法持久化直接 ACK 均不重发，也不由 GET 补造原写回执。发送前失权保留已提交回执且不发送；等待取消可终结，发送占用后的取消保留未知及清理义务。

定向覆盖最终 92 项通过：27 单元、65 集成，来自广覆盖与修正后的定向重跑最新报告，不表示一条命令全量通过。包含 14 项新凭据 PG 故障/并发、5 项真实 HTTP、10 项 V040/V041/V042 迁移与主体验证、固定源码真实 HTTPS/双数据库链及旧凭据/operation 兼容。广覆盖中的 HTTP 初始断言把项目既有的 HTTP200/code404 未映射路径误写成 HTTP404；核实没有落入旧删除接口后只修正测试断言，5 项 HTTP 套件已重跑通过。另保留早期 V040 固定版本断言及测试辅助函数编译错误记录，未改生产全局错误处理。

固定源码双数据库用例验证：真实 Java 受理与发送 → LiteLLM 原生加密落库 → 本地掩码回读；业务库无可恢复秘密、旧卷无新秘密。其上游保留原授权校验；另一套企业测试仍仅隔离模拟授权。镜像仍是旧依赖层装载固定源码并重生成 Prisma，不代表目标发布依赖、Rust 或正式企业预算验收。全部直接 ACK/本地对象匹配也只停在 RECOVERY_REQUIRED/VERIFYING_NATIVE、NATIVE_ADOPTION_UNVERIFIED，本轮未切换生效凭据指针。

可选 NativeManagementConfiguration 提供独立固定证书私有 HTTPS 管理通道，不依赖执行 Key 分发 Redis；默认关闭。OperationView 已显示 executionBackend；Accepted 暂保留原字段。原生 P05/P09、采用证明、原生版本业务引用/生效指针、退役清理及页面仍待完成，显式原生请求禁止回落旧 P05/P09。接下来先补这些凭据生命周期及采用事实，再推进原生模型/完整有效成本冻结、检查/激活与 Main/app-server 链路，保留正式授权验收门禁。

V001–V040 与暂存内容逐字节一致，暂存区仍为 A364/M53，参考提交干净；未暂存、提交或升级既有部署。独立核对本轮日志中 42 个确切测试容器 ID 均不存在；网络由夹具显式关闭，未声称按确切网络 ID 独立审计。生产 JAR 不含模拟授权夹具。累计付费推理 0、CNY0.00，原 CNY1.00 上限未重置。整体 Goal 与 T01/T03/T04/T06/T08–T13/X01–X03 仍开放。证据见 [原生 Provider 凭据意图开发报告](../../management/testing/results/litellm-native-v1-provider-intents-20261015.json)。


### 2026-10-15：原生 Provider 凭据 P05 与只读页面（部分完成）

已补齐显式 LITELLM_NATIVE_V1 头的 P05 只读查询及 Provider 的“LiteLLM 凭据”页。查询只选择业务 PG 的公开事实列，独立于内容 HMAC 密钥和在线原生管理通道，不产生原生 HTTP、命令、审计或 outbox；当前身份/权限、ID、分页和 query 白名单继续核对。原写入 ACK、本地存在性/时间/作用范围、未核验采用分别展示；PRESENT 不补造丢失 ACK，也不变为 AVAILABLE。仅已接入业务 operation 引用有数值，原生模型/运行引用仍返回 null、complete=false；页面保留失败前数据与 asOf，提供刷新及原 operation 跳转，无原生删除动作。无版本头的历史查询保持原合同，原生错误不回落旧卷接口。

本轮新增 5 项真实 PG 查询用例及 1 项 HTTP 用例，并扩展已有独立业务/原生数据库的固定源码用例核对 P05。分轮最新验证共 90 项最终通过：Java 4 单元 + 56 集成（原生凭据 19、旧凭据 20、异步操作 8、HTTP 4、固定源码 5），前端单元 24、浏览器 6。浏览器 1 项使用真实 P05/HTTP，1 项明确标注状态展示响应夹具，另 4 项回归旧凭据交互；不宣称浏览器已正向写入、删除或证明原生采用。前端 lint、应用/测试类型和生产构建通过。不是单一命令全套一次通过：初轮另一个 Provider 测试夹具漏配置、NodeNext 导入漏 .js，以及既有浏览器 reset 的失效 enterprise_task 表名均已修正；浏览器旧迁移断言同步到 V042，未修改生产规则。失败/中断日志保留在阶段报告，修复后的对应套件均通过。

固定参考源码及 V001–V040 历史迁移保持原样，索引仍为 364 A / 53 M，未自动暂存或提交。19 个 Testcontainers 容器及已记录的浏览器 5 个容器/1 个网络/2 个卷均逐项确认不存在；本轮浏览器运行标签下无残留。固定源码测试保留正常企业授权检查；开发夹具依赖层仍非正式目标发布镜像，不能代替正式企业能力验收。阶段证据见 [原生 Provider P05 报告](../../management/testing/results/litellm-native-v1-provider-query-20261015.json)。本轮及累计付费调用 0、CNY 0.00，原累计上限 CNY 1.00 不重置；未升级部署。

后续先接原生版本的业务引用/退役保护、来源明确的当前 Provider/模型版本指针、P09/O06 清理及未知删除核对，再完善当前服务进程集合的实际采用证明与 P08/O08 写入/同值恢复页面。原生模型、完整 CNY 有效成本冻结、检查/激活、Main/app-server 执行和正式企业预算及全产品验收仍继续；T08–T13、X01–X03 与 Goal 未完成。


### 2026-10-15：原生 Provider 凭据 P08/O08 输入页面（部分完成）

P08 原生完整 apiKey 输入、非秘密影响预览和 O08 同值重输页面已接入；原生入口使用显式合同头，历史凭据流程保持原合同。能力响应只报告本地管理通道与 HMAC 配置，不表示有效企业授权、原生在线或已采用。操作详情返回 backend/originCommandId，O08 提交前重新读取原操作，变更时清除输入并重新确认。发送后清空秘密和临时字段引用；仅持有公开命令元数据，超时/5xx 与 404 后都不提供原输入重发。关闭/放弃、卸载、会话变化和失权清除输入。

本轮定向验证按最新结果去重共 93 项：Java 45（单元 13、真实 PostgreSQL/Redis/HTTP 集成 32）、前端单元 38、浏览器 10；不是一次全仓套件或完整原生写入端到端验收。浏览器 4 项输入/响应夹具、1 项真实 P05、1 项查询展示夹具、4 项历史凭据回归。前端 lint、应用及测试类型、测试 lint、生产构建通过。首轮 React/NodeNext 问题已修正；浏览器首轮 2 失败、1 中断、3 未运行、4 通过，修正加载名称定位和管理员初始化后第二轮 9 通过、1 收尾转发错误；移除转发并清理路由后最终 4 项输入全通过，分轮最新 10 项浏览器均通过。失败记录保留，测试鉴权诊断已脱敏。未重新计入历史固定源码测试。

隔离测试资源已按观测到的 ID 和完整运行标签库存核查回收；V001–V040 和已有暂存区保持原样，未提交/部署，付费模型调用 0、累计 CNY 0.00，不重置 CNY 1.00 上限。固定参考提交和授权校验保持原样；无有效企业授权仍不计正式验收。

剩余先完成原生引用核查、退役占用、一次删除与 P09/O06 清理及实际服务进程采用证明，再继续剩余原生模型/预算接入。当前原生凭据仍不能声明 AVAILABLE/业务生效或可安全删除。阶段证据见 `management/testing/results/litellm-native-v1-provider-input-20261015.json`。

### 2026-10-15 原生模型凭据引用保护增量（仍未完成 T08/T11）

V043 已增加显式 native deployment→原生凭据原 operation 关联，和取消原凭据操作后的不可逆引用封锁。新关联要求原写 ACK 与 Provider/config 匹配，不能以同号旧卷凭据或掩码存在推断来源；新 deployment 缺少关联时在事务提交被拒绝。关联登记只保护所有权，不授予原生模型发送、活动指针或实际采用。既存未关联原生记录保留为未知退役依赖，不为升级删除记录或猜测来源；新旧原生记录都不能通过旧退役流程绕过真实原生清理。

本轮最终 66 项定向检查通过：Java 单元 13、真实 PG/Redis/HTTP 集成 51、浏览器 2（真实只读 1、展示夹具 1），另有前端 lint/应用与测试类型、定向测试 lint、生产构建和差异检查。首轮提交异常类型断言与 V043 测试基线已修正；迁移复核的保留未知关联路径由最终测试覆盖。资源逐项核查回收，原 417 项暂存、历史 V001–V040 及固定参考源保持，V041–V042 本轮未编辑，未提交或部署，累计付费调用 0/CNY 0.00。证据见[原生引用保护记录](../../management/testing/results/litellm-native-v1-reference-foundation-20261015.json)。

接下来仍须接原生模型命令及实际采用、完整引用/发送者静止证明、一次删除意图与物理退役；P09/deleteReady 继续关闭。精确目标环境及有效企业授权、EB01–EB06、真实 Main/app-server 正向链、诊断/激活/页面和全链验收仍开放，T08–T13/X01–X03/Goal 未完成。


### 2026-10-15 原生模型 API 边界增量（T08 仍未完成）

新增 NativeModelApiAdapter 并复用原管理 transport/可选 Bean。固定业务 model/revision/price、deployment/路由、Provider config、原 credential 命令/operation 和成本来源；只发送命名凭据，不携带 Provider API Key，不 PATCH 已用模型。直接 ACK 严格核对原数据库身份/自有元数据；支持固定源码 canonical object 和 Prisma JSON-string model_info。精确 GET 分别核对关联、endpoint/upstream 及 input/output/cache-read 成本字段，只输出 PROCESS_LOCAL，丢失或不匹配保持 UNKNOWN，不自动重发。CNY 字段摘要冻结规范，未知费项、非 CNY 或不能保持当前原生数值语义的输入拒绝；合成价格不代表真实人民币计价/收费。

26 项最终定向检查通过：新增 TLS 故障单元 12、凭据适配 5、版本合同 4、固定源码实际 HTTP/双数据库 5。首次源码验证因误认为 model_info 只能为 JSON 字符串而失败；按固定源码对象模型修正后全套通过，未通过删去原身份校验或重发写入绕过失败。无授权 Organization 403 保持，未启用模拟授权。真实源码环境仍基于旧依赖层加载目标源码/Prisma，非完整目标发布/Rust/有效授权验收；本轮无 Provider 推理。

本轮仅完成模型 API 薄适配；生产业务没有模型调用接线。下一步先接原生模型的持久意图/发送占用、原 operation worker 和 UNKNOWN 原结果恢复，再补 M07/M11 原生来源 DTO 与完整 CNY 成本依据；之后继续当前服务集合实际采用、P09 安全删除/退役、真实 Main/client/app-server bootstrap/turn/dispatch、诊断/激活/页面及 EB01–EB06/T13。不能用单次 transport 请求代替跨崩溃的一次发送保证，也不能用本进程查询作为全服务采用或安全删除证明。

V001–V040/原暂存区和固定参考源码保持；未修改授权检查、未新增迁移、未暂存/提交/升级部署。两次源码运行的 6 个确切容器、2 个网络及 2 个匿名卷独立确认不存在。累计付费推理 0、CNY 0.00，原 CNY 1.00 上限不重置；T08–T13/X01–X03 与 Goal 保持 active。证据见 [模型 API 边界阶段报告](../../management/testing/results/litellm-native-v1-model-api-20261015.json)。


### 2026-10-16 原生模型持久意图增量（T08 仍未完成）

V044 已接内部 NativeModelRegistrationService、MODEL_REGISTER 原 operation/worker 和不可重置的持久发送占用。冻结候选/成本三元组、规格摘要、原凭据 operation、命令回执、审计与 outbox 在同一短事务受理；当前管理员/会话、恢复授权、model 版本、凭据原 ACK/引用封锁和 worker 事件/租约在占用时重新核验。仅占用者在事务外发送一次，丢回包、占用后崩溃、查无结果和接管均只核对原部署，不提供 RETRY 或新建另一原操作。

未发送取消不可逆且不 POST；已占用取消或创建期间原凭据取消，保留原关联、晚到 ACK 与 UNKNOWN 清理。直接 ACK 与 PROCESS_LOCAL 观察分别保存，晚到 ACK 唤醒原 operation 而不改业务结果；两者匹配仍停在 RECOVERY_REQUIRED/VERIFYING_NATIVE/NATIVE_MODEL_ADOPTION_UNVERIFIED。固定源码的真实 HTTPS 双数据库用例已经过业务服务/outbox/worker 创建并核对原部署，同号回放不增加对象；不会写活动指针或声明服务集合已采用。

本轮最终去重 100 项检查通过：单元 21；真实 PG 的模型注册 19、凭据 28、通用操作恢复 8、原生迁移 11、退役迁移 6；固定源码真实 API 5；Spring/PG/Redis/HTTP 合同 2。管理端 lint/应用与测试类型、生产构建和差异检查通过。首轮 V044 误留补丁符号导致初始化失败，修正后已完整重跑，失败记录保留。默认授权检查保持，Organization 无授权 403 继续验证，生产包不含测试/模拟授权；模型和价格均为合成夹具，无 Provider 推理。原 417 项暂存、V001–V043 与固定参考源保持，未提交、未升级现有部署，累计付费调用 0/CNY 0.00。证据见[持久模型注册记录](../../management/testing/results/litellm-native-v1-model-intents-20261015.json)。

下一步接 M07/M11 显式原生来源 DTO/公共命令和完整 CNY 有效成本依据，再核验实际服务集合采用/生命周期依赖，推进受信 bootstrap 先于 thread 创建的 Main/client/真实 app-server 正向链。原生诊断/独立资格、激活、完整引用与发送者静止证明、一次删除/退役、剩余页面和 T13 均继续开放。精确目标运行环境与有效授权 EB01–EB06 仍待正式验收；T08–T13、X01–X03 和 Goal 未完成。A11 延后，已删除的历史预算快照、人工费用工单和 Java 通用金额账本不恢复。


### 2026-10-16：M07/M11 原生模型目录公共合同（部分完成）

新增 V045 与独立 NativeModelCatalogContracts/Service/Controller。M05/M06/M07/M09/M10/M11 以显式原生头及 body 合同区分新旧；旧目录不读取原生版本。M07 记录原凭据操作/ACK 来源，未定价草稿即保护引用；M11 在原命令事务保存带依据的 CNY 声明、独立候选部署、绑定、MODEL_REGISTER 意图/原收据/outbox/审计，失败全部回滚，回放不增版本或重发。数据库限制来源不可变及价格缺少原意图，P05 避免草稿与后续部署重复计数。前端 API/types 提供六个原生方法，模型/价格产品页尚待接入。

最终选定 128 项 Java 检查通过，来自主集成命令及单独四项 Spring HTTP。包含 25 项单元、31 项原生模型 PG 用例（12 项新增公共合同场景）、原生凭据/旧目录/迁移/operation 回归和固定源码双数据库真实 HTTPS。后者现经过 M07/M11 服务，不再直接插入候选；公开 HTTP 用例核对读取/权限/严格字段和来源拒绝，尚不等于完整公开 HTTP 正向写入验收。前端 lint/应用类型、测试类型、生产构建通过。初轮两项 PG 测试断言以及一项 HTTP 断言错误已修正：实际生成 ID、延迟约束异常包装、既有 errorCode 字段均按真实合同断言；失败日志保留，最终对应 31 项及四项 HTTP 重跑通过。

当前仅三类平坦 token 成本，调用者声明目录为 DECLARED_UNVERIFIED、依据为 PROVIDED_UNVERIFIED；未知费项拒绝，缺少缓存成本不补零，零值说明也不证明实际免费。完整实际原生成本目录/CNY 来源/有效费用冻结、全服务采用、检查/激活/退役、剩余页面及 Main/client/真实 app-server 全链继续开放。固定源码和授权校验未改，无模拟授权、无 Provider 推理；有效授权及精确目标运行环境 EB01–EB06 仍未验收。累计付费推理 0、CNY0.00，原 CNY1.00 上限未重置。

V001–V040 与暂存字节一致，V041–V044 与前轮证据一致，暂存 A364/M53 共417个文件保持；未暂存/提交或升级部署。按本轮确切容器与捕获的卷/网络 ID 核验清理，不进行全局清理。Goal 与 T01/T03/T04/T06/T08–T13/X01–X03 保持未完成。证据见 [本轮原生模型目录报告](../../management/testing/results/litellm-native-v1-model-catalog-20261016.json)。

### 2026-10-16：原生实际成本采样接入（部分完成）

新增固定 C 本地目录的 146 个价格字段及内容身份清单、严格只读成本适配器、V046 不可变样本和 M10 安全观察字段。worker 通过前后目录身份及原 deployment 取样，把实际费率/声明目录不符、继承费项未解决与人民币来源未核验分开返回；失败重查不能沿用旧结果，取消竞态和一次发送语义保留。三个 GET 无进程身份，只能标注 MANAGEMENT_CHANNEL_SAMPLE，currencyEvidence/freezeState 始终 UNVERIFIED；未知费项不补零、不增加 Java 计价公式。不改固定 reference 或授权检查；有效授权企业验收、完整 CNY 来源/全服务成本冻结/采用及后续 T08–T13/X01–X03 仍待完成。


开发运行时的刷新探测暴露了额外缺口：重载成本目录后，原 deployment 的实际成本入口可能不可读。测试按真实响应记录 `MATCHED_MANAGEMENT_SAMPLE` 或 `UNAVAILABLE_QUALIFICATION_REFUSED`；可读时必须与原完整价格摘要一致，不可读时必须拒绝资格。隔离进程重启后再次进行相同探测。此类探测通过只表示实际结果被如实保留且缺失时拒绝，不能计为成本冻结验收通过；当前依赖层非精确目标发行环境，也不能据此认定目标正式运行时已通过或已修复。原币种、全服务采用和冻结门禁继续保留。


本轮最终选定 147 项相关 Java 检查通过（37 项单元、110 项真实 TLS/PG/HTTP 合同及开发探测），前端 lint/应用类型、测试类型和生产构建通过；此前失败及夹具修正记录保留。合同检查通过不等于冻结资格通过：最终探测确认 Docker 重启重新分配了宿主动态端口，刷新地址并重建 TLS 后管理通道正常，两个原价格版本摘要相同；目录重载前后两次均出现原 deployment 成本入口不可读，适配器正确拒绝新资格。旧端口造成的“重启未恢复”结果不作为运行时失败证据。`costFreezeAcceptance=NOT_PASSED`，CNY 来源/全服务采用未核验，模型保持未启用。固定参考和授权校验未改，付费推理仍为 0、CNY0.00；完整目标继续开放。证据见 [本轮成本观察报告](../../management/testing/results/litellm-native-v1-cost-observation-20261016.json)。


### 2026-10-16：空 Router 的成本回放诊断与独立补丁（仍部分完成）

固定 C 的 ProxyConfig 在空列表时省略 Router 的 model_list 参数；Router 只在参数非 null 时登记活跃集合。离线三种构造对照和真实 HTTP 证明：默认空启动后 DB 增加的模型仍在服务列表，但目录重载会丢失其成本项。新增 [cost-replay-v1 集成补丁](../../management/litellm-runtime/cost-replay-v1/README.md)，只把原 WeakSet 登记移到列表分支之后；源/补丁/结果 SHA256 锁定，拒绝修改 Git 工作树、源漂移和补丁漂移。固定 reference 与原镜像保持；显式构建另一标签，不升级既有部署、不改变授权校验或价格算法。

补丁版真实 HTTPS/PostgreSQL 验证中，两个独立价格在重载、重启、再次重载后均与原完整价格摘要相同，原生删除后重载不恢复旧成本；无授权 Organization 403 继续成立。24 项成本/模型单元检查、补丁版 5 项及未修改原版对照 5 项源码 HTTP 合同均通过（29 个不同 Java 用例、34 次模式执行）；原版对照仍如实记录重载后拒绝资格，不代表冻结通过。离线另覆盖三种初始化的删除/discard 回放边界，以及五项补丁应用保护。

这是带显式本地变更的开发依赖环境证据。完整目标依赖/Rust、有效授权 EB01–EB06、人民币完整费用来源、各服务实例身份/集合/采用/切换及迟到费用仍未核验；currencyEvidence/freezeState 保持 UNVERIFIED，模型未激活，不能宣称 T08/X01 或成本冻结验收通过。其后继续 Org/全部祖先 Tag/Budget/User/直接部门 Team/Key、可信 Main/client/真实 app-server 链、诊断/激活/安全退役/页面及 T13。证据见 [成本回放阶段报告](../../management/testing/results/litellm-native-v1-cost-replay-20261016.json)。


### 2026-10-16：精确目标运行时构建入口（构建中，未验收）

新增 [原生目标运行时构建](../../management/litellm-runtime/README.md)，从干净固定提交导出源码，安装 core 1.106.0 / enterprise 0.1.76 / extras 0.4.108 的实际 wheel，冻结 Python/Cargo 锁并要求 Rust 1.98.0。独立 profile 和镜像标签记录 cost-replay-v1 补丁；校验实际包版本、导入位置、已编译桥、目录/schema/Prisma 引擎及镜像内清单。真实接口测试新增显式目标模式、Rust 函数调用和重启断言，默认源码夹具不静默替代目标镜像。

构建/校验脚本语法、10 项固定源哈希与增强后的 Java 测试编译通过；原源码夹具的 5 项 HTTPS/PG 合同回归通过，原无授权 Organization 403 及价格重载/重启/删除断言保持。本次补充时完整目标镜像仍在下载系统包，尚无镜像摘要、Rust 编译或目标 HTTP 通过证据；不得将源码回归算作目标运行时验收。首次外部 Dockerfile frontend 网络失败已记录，改用内置 BuildKit frontend，依赖和版本锁不放宽。后续状态以 [目标运行时阶段报告](../../management/testing/results/litellm-native-v1-target-runtime-20261016.json) 更新为准。

本轮测试的 3 个容器、1 个卷和 1 个网络已逐项核对清理；构建任务继续运行。参考源和授权校验保持，原 417 项暂存字节不变，未部署、暂存或提交；累计付费调用 0 / CNY0.00，原 CNY1.00 上限不重置。正式有效授权、完整 CNY 费用与服务集合采用、T08–T13/X01–X03 和 Goal 均未完成。


### 2026-10-16：原生模型与价格只读页面（部分完成）

模型详情新增“LiteLLM 映射”和“LiteLLM 价格”，以显式 LITELLM_NATIVE_V1 头接入 M05/M06/M09/M10。页面展示原生凭据来源、固定映射、CNY 声明与依据、管理通道成本样本，保留费率字符串和嵌套原生值；声明匹配、实际币种、费用冻结和全部服务采用分开显示，未知费项不补零。503 保留原记录及错误，切换版本移除旧样本；原生错误不回落旧合同。M07/M11 输入页面仍待完成。

3 项浏览器检查通过：1 项真实后端/PG 原生空查询、1 项明确标注的目录响应展示夹具、1 项历史模型/价格正向回归。展示夹具验证精确字符串、嵌套价格值、未核验状态及失败保留；不等于原生公共 HTTP 正向写入或全链验收。前端 lint/应用类型、测试类型、测试 lint 和生产构建通过。5 个容器、2 个卷、1 个网络的捕获标识及本次运行/Compose 标签库存均核对为空；容器/网络只捕获短 ID，不宣称完整 ID 生命周期审计。参考源、授权检查、417 项暂存内容保持，付费推理 0 / CNY0.00，原累计 CNY1.00 上限不变。

实际目标镜像、有效授权预算、完整 CNY 成本及服务集合采用、原生输入/激活/引用退役、可信 Main/client/真实 app-server 和 T13 继续开放。证据见 [原生模型只读页面阶段报告](../../management/testing/results/litellm-native-v1-model-read-ui-20261016.json)。


### 2026-10-16：目标运行时工具链固定修正（仍未验收）

构建实测确认 Wolfi 的通用 rust 包选择 1.99.0，与固定源码要求的 1.98.0 不符，已仅取消该次构建。改为 Rust 官方 1.98.0 发布清单中按架构固定的 rustc/cargo/rust-std 压缩包及 SHA256，在安装 Python 依赖前核对实际编译器；不放宽源码、Python 或 Cargo 锁。清除构建专用 uv 缓存中的 litellm 项目 wheel，避免只改 Python Router 补丁时误用其他补丁状态的缓存。7 项离线清单/内容校验保护通过；新的镜像构建继续执行，未产生的镜像、编译与目标 HTTP 不计通过。后续以 [目标运行时阶段报告](../../management/testing/results/litellm-native-v1-target-runtime-20261016.json) 的时间点状态为准。


### 2026-10-16：原生 M07 映射输入与 P05 配置来源（部分完成）

P05 公共记录增加原凭据固定的 Provider 配置版本，读取持久化来源，不随当前配置变化，也不回传秘密或内容证明。模型详情增加 M07 原生映射草稿输入，使用显式原生合同；按同一配置筛选有原写入回执的凭据。切换 Provider/配置清除依赖选择；历史配置决定协议字段；原生凭据查询不回落历史卷。409 重读后保留非秘密输入并重新确认，未知结果查询原命令并仅以原编号/原内容显式重试。保存不注册、不启用模型，ACK 不代表全部服务采用。

前端 lint/应用类型、测试类型、测试 lint、生产构建及 7 项浏览器检查通过。浏览器包含 3 项真实原生空查询、3 项明确的状态/展示/命令响应夹具和 1 项历史模型价格正向回归；不宣称真实原生正向浏览器写入。PG/单元跨两次执行共 39 次、33 个去重场景的最终结果通过：首轮新增夹具错误使用不存在的列，保留失败记录，修正后两项配置来源/脱敏检查和 4 项单元重跑通过。两轮 PG 的各 2 个完整容器 ID 及各 1 个卷均已核对回收；浏览器 5 个完整容器 ID、2 个卷、1 个完整网络 ID 和本轮标签库存均核对为空。

M11 原生价格输入、真实正向公共 HTTP/浏览器写入、精确目标运行时、有效授权 EB01–EB06、完整 CNY 费用/全部服务采用、受信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放。固定参考源码、原授权校验及 417 项暂存内容保持；付费推理累计 0 / CNY0.00，原 CNY1.00 上限不变。证据见 [原生映射输入阶段报告](../../management/testing/results/litellm-native-v1-model-input-20261016.json)。


### 2026-10-16：原生 M11 三项价格候选输入（部分完成）

模型价格页增加显式 LITELLM_NATIVE_V1 / LITELLM_DB_API 候选输入，读取原生映射来源，仅允许资料齐全、有原凭据 ACK 来源且未退役的映射；ACK 不作为全部服务采用证明。输入、输出及缓存读取三项 CNY/token 单价按十进制字符串原文提交，缺项不补零，显式零价须提供依据。页面保存共同价格依据原文、采集时间、目录身份声明及最早可激活时间；目录身份仍为调用方声明，不能算实际目录或人民币计价证明。其他费项、分层和多模态价格尚不能在此登记，三项声明不能替代完整成本核验。

409 显式重读模型后保留输入并重新确认；未知结果冻结原内容，查询原命令并仅显式重试原编号/原内容。受理后进入原注册操作页面，仅显示 ACCEPTED，模型不会自动启用。前端 lint/应用类型、测试类型、测试 lint 和生产构建通过。浏览器跨两轮 8 次执行，7 个去重场景的最终结果通过：首轮 6 项通过，价格响应夹具在冲突重读后再次保存时等待超时，失败记录保留；补充按钮可用状态与请求数断言后，单独重跑该场景通过。浏览器包括 3 项真实原生空查询/输入门控、3 项明确的响应夹具和 1 项历史正向回归；其中新增价格夹具覆盖必填、零价依据、十进制原文、409 重读、未知结果恢复和仅受理状态，不等于真实原生公共 HTTP 或浏览器正向写入。两轮各 5 个完整容器 ID、各 2 个卷、各 1 个完整网络 ID 及本轮标签库存均核对回收。

真实原生正向公共 HTTP/浏览器写入、精确目标运行时、有效授权 EB01–EB06、完整 CNY 成本/冻结/全部服务采用、原生主体/Key、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放。固定参考源码、原授权校验及 417 项暂存字节保持；本轮无推理调用，累计付费推理 0 / CNY0.00，原 CNY1.00 上限不变。证据见 [原生价格输入阶段报告](../../management/testing/results/litellm-native-v1-price-input-20261016.json)。


### 2026-10-16：精确目标安装运行时与真实原生合同（部分完成）

Linux/amd64 目标镜像已构建，并按不可变镜像 ID 在禁网容器重复核对已安装 core 1.106.0、enterprise 0.1.76、extras 0.4.108、Rust 1.98.0 编译桥、200 项冻结依赖、Router 补丁身份、固定成本目录及离线 Prisma 引擎。镜像使用显式 daswork-router-cost-replay-v1 本地补丁，参考源仍为干净固定提交；不是未修改的上游镜像。此前最终清单校验失败已定位为 Python 元组写入 JSON 后变为数组：现生成 JSON 稳定的清单项，并在保存前检查往返类型；6 项离线检查确认版本、桥内容和依赖漂移仍拒绝，未放宽完整清单比较。原失败和诊断记录保留。

成品镜像的 5 项真实 LiteLLM HTTPS/PG 合同全部通过，包含实际 Rust gil_stats 调用、无授权 Organization 403、原生凭据脱敏/加密、Budget/User/Tag 周期与额度变更，以及业务/原生双库的凭据及 M07/M11 持久意图。两项候选成本在目录重载、进程重启及再次重载后保持匹配，删除后不复活。双库业务路径从领域服务进入，尚不能算 Spring 公共 HTTP/浏览器正向写入。禁网校验容器以及本次 Maven 捕获的完整容器、卷和网络标识均核对回收，不作全局清理。

这完成了所选安装运行时合同范围；实际人民币费用来源、完整费用冻结、全部服务采用及有效授权 EB01–EB06 仍未核验，currencyEvidence/freezeState 维持 UNVERIFIED，模型不授激活。其后继续原生公共写入、主体/Key 生产装配、可信 Main/client/真实 app-server、诊断/激活/退役及 T13。417 项暂存内容、固定参考和原授权校验保持；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变。证据见 [目标运行时阶段报告](../../management/testing/results/litellm-native-v1-target-runtime-20261016.json)及 [安装清单](../../management/testing/results/litellm-native-v1-installed-runtime-manifest-20261016.json)。


### 2026-10-16：管理端公共 HTTP 原生正向写入（部分完成）

新增 opt-in `NativeManagementPublicHttpIT`：真实 Spring 随机端口、setup/login 与 Redis 会话，经公共控制器的 P05 凭据、M07 映射和 M11 价格候选，连接已核验精确安装镜像的证书固定 HTTPS 管理通道；业务与原生数据库相互独立。测试显式要求并核对不可变镜像 ID，容器内严格安装清单通过。单项完整正向链通过，包含无登录拒绝、缺少原生版本头/未知字段拒绝、原命令回放保持原 202 回执、新旧版本读取分流、原生库凭据加密、业务库/响应/日志不含原凭据，以及旧 secret 记录/价格项均未新建。

首轮价格提交 409 暴露真实全局 Jackson 将 BigDecimal 写成字符串，而原生成本解析只接受数字的问题；用项目实际序列化模块的单项 PG 回归复现到同一解析拒绝点。修复只在原生请求、不可变成本快照及观察快照使用独立精确数字编解码，公共金额字符串合同保持；PG 注册夹具改用真实全局模块，并检查原生 TLS 传输为数字、18 位小数及 38 位数值往返精度、公共严格类型拒绝。原失败记录保留，修复后针对性单元与全部原生模型注册 PG 回归通过。

原生凭据 ACK 后仍为 ADOPTION_UNVERIFIED；M07 只关联该受理来源；M11 三项合成 CNY 价格完成真实注册及成本回读，操作保留 RECOVERY_REQUIRED / NATIVE_MODEL_CNY_SOURCE_UNVERIFIED，currencyEvidence/freezeState 仍 UNVERIFIED，模型未启用且激活入口拒绝。本次保留原授权检查，Organization 无授权仍 403，未使用 license mock、未调用 Provider。它补齐管理端公共 HTTP 正向合同证据，尚不等于真实浏览器正向链、完整费用冻结、服务采用或有效授权 EB01–EB06 验收。

三次调用捕获的 14 个完整容器 ID、8 个卷及 2 个隔离网络均核对清理。417 项暂存内容与固定参考保持，付费推理仍 0 / CNY0.00、原 CNY1.00 上限不变。运行方式见 [测试说明](../../management/testing/README.md#原生管理公共-http-正向合同)，证据见 [本轮报告](../../management/testing/results/litellm-native-v1-public-http-20261016.json)。下一步继续真实浏览器正向入口、主体/Key 生产装配及可信 Main/client/真实 app-server，再补诊断/激活/退役和 T13。


### 2026-10-16：真实浏览器原生正向链（部分完成）

新增 opt-in Playwright 正向用例，使用真实 Chromium、打包前端/Java、业务 PG、独立原生 PG、两个 Redis 和已核验的固定目标 LiteLLM 镜像；原生管理通道走临时 CA/固定服务证书 HTTPS，不替换页面响应、不注入授权 mock、不调用 Provider。Provider/模型空草稿通过真实管理 API 准备；P05 凭据、M07 完整映射和 M11 三项合成 CNY 价格均从真实页面输入并提交。三个写请求分别只出现一次，均携带原生合同头；随后核对原操作、原生加密凭据/模型记录及业务不可变成本样本，未新增旧 secret 记录或价格项。

凭据写入回执不提升为采用证据；价格候选回读与声明匹配，但币种依据、冻结及实际采用仍待核验，注册操作保持 RECOVERY_REQUIRED / NATIVE_MODEL_CNY_SOURCE_UNVERIFIED，业务模型仍未启用。两次执行同一完整浏览器场景均通过；首轮保存证据时发现默认 HTML 报告记录合成凭据输入，已仅删除该轮生成 HTML、保留 JUnit/终端日志/无秘密运行时证明，并将原生 opt-in 报告限制为 list/JUnit、运行时证明独立落盘后复跑通过。trace/截图/video 保持关闭。测试类型和定向 lint 通过；本轮无产品代码变更，因此沿用上一轮已构建的前后端产物。

两次执行合计 14 个完整容器 ID、4 个卷、2 个隔离网络及对应标签库存均核对回收；复跑捕获的临时 TLS 目录也已删除。固定参考及原授权检查保持，417 项暂存字节保持；累计付费推理 0 / CNY0.00，原 CNY1.00 上限不变。此证据只补齐管理端真实浏览器原生写入，不等于有效授权 EB01–EB06、实际人民币扣费、完整费用冻结或全部服务采用。主体/Key 生产装配、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放。运行方式见 [测试说明](../../management/testing/README.md#真实浏览器原生管理正向链)，证据见 [本轮报告](../../management/testing/results/litellm-native-v1-positive-browser-20261016.json)。


### 2026-10-16：原生主体生产装配与无授权查询恢复（部分完成）

`NativeManagementConfiguration` 在原有可选管理通道中装配 `NativeV1AdminAdapter`、`NativeSubjectService` 和 `NativeKeyBindingResolver`，主体装配显式要求 CNY；构造不发送原生写入、不签发执行 Key，也不要求交付 Redis。未启用管理通道时无需 TLS/主体配置。原生预算及 Key 元数据改用独立 `NativeProtocolJson` 保留数字和小数精度，成本证据复用同一编码器，公共金额字符串与安全整数展示合同保持。以真实项目 Jackson 模块复现预算小数和超过 JavaScript 安全整数范围的组织版本被编码为字符串，原失败证据保留；修复后数字类型、18 位小数、完整受信主体/祖先标签、原有严格解析和成本注册回归通过。错误 Key 回执的重复字段、尾随内容和非法 UTF-8 保持 UNKNOWN，不交付材料。

接入同时发现首次 setup 直接递增实例组织版本而未同步 AI 控制版本；真实并发初始化回归复现不一致，修复为复用 `store.bumpOrgVersion()`，在原事务中更新实例版本、控制版本/epoch 及组织变更 outbox，审计失败整体回滚。原生数据库 UTC 无时区时间的测试读取显式指定 UTC，未为断言修改生产周期。

扩展真实 `NativeManagementPublicHttpIT`，在现有公共 P05→M07→M11 链后，通过实际 Spring 主体服务连接同一精确安装运行时：首次创建独立 Budget，核对 100.01 原生数值、1mo 和冻结的未来重置时间；Organization 仍被原授权检查拒绝，CREATE_BUDGET 为 OBSERVED、CREATE_ENTITY 为 UNKNOWN，映射保持 PLANNED。再次处理只查询原 Organization，原生访问日志确认创建仅发送一次，原预算/原主体/原命令结果及原发送版本保持，改初始额度冲突被拒绝。Desktop 身份不能计划或初始化主体，未核验组织不能生成受信 Key 绑定，原生执行 Key 行仍为零。本项主体验证走内部生产服务，尚未新增主体公共 API，未完成执行 Key 签发/撤销路径迁移。

本轮保留 core 1.106.0 / enterprise 0.1.76 固定源码与授权检查，没有 license mock 或绕过，运行时使用已披露的成本重放补丁。有效授权 EB01–EB06、实际 CNY 费用冻结和预算执行仍未验收。下一步迁移 `GatewayCredentialIntentService`/`GatewayCredentialService` 及 `NativeCredentialConfiguration` 的实际执行 Key 路径：冻结原生模型/价格与受信完整组织快照，明确历史记录合同，在签发/领取/派发前复核并处理撤销；之后接可信 Main/client/真实 app-server，再完成诊断、激活、退役与 T13。实际独立回归数及资源回收记录见 [本轮报告](../../management/testing/results/litellm-native-v1-subject-assembly-20261016.json)，运行方式见 [测试说明](../../management/testing/README.md#原生主体装配与无授权恢复)。累计付费推理仍 0 / CNY0.00，原 CNY1.00 上限与 417 项暂存字节保持。


### 2026-10-16：执行 Key 原生合同与领取协调器（部分完成）

V047 为每条执行 Key 冻结合同：历史记录保留 LEGACY_PACKAGE_V1 与原路由；新原生记录固定 LITELLM_NATIVE_V1、原生模型/价格版本、受信任务员工和完整 Organization/User/直接部门 Team/全部祖先 Tag、组织版本及 policy epoch。未核验主体、缺失原生价格路由或失效的原始 Provider 凭据来源拒绝签发，不回落旧合同；未激活的原生候选不改变仍选中历史价格的合同。原生产意图、生成准备与可选 Key 运行时已接入该解析器，未新增签发公共入口。

签发仍先提交唯一 ISSUE_UNKNOWN 发送机会，再在 PG 事务外调用对应原生适配器；领取继续使用加密 Redis、单次 GETDEL 和临时字符数组清零。签发、激活、领取及其提交检查当前归属/价格/原凭据来源，组织移动、epoch/版本变化或凭据取消时拒绝继续使用。撤销和 UNKNOWN 清理按原合同与原快照查询/删除，即使当前解析器不可用也不重绑定或重发。历史未知结果不会因升级获得新发送机会。迁移不生成 Key、交付或资格记录；重复迁移及后段 DDL 故障回滚均已验证。

本轮 135 项不同场景通过，含新增 26 项真实 PG/加密 Redis + 明确原生 API mock、相关迁移/准备和 7 项真实公共 HTTP 回归；既有 LiteLLM 1.104.2/enterprise 0.1.71 仅用于历史合同回归，不算固定目标证据。开发过程中的编译、DDL 语法和夹具错误及修正保留记录。固定 core 1.106.0 / enterprise 0.1.76 参考源码及授权校验保持，没有 license mock 或绕过；本轮未运行目标环境正向执行 Key 推理，也未完成 Main/client/真实 app-server 采用、派发前复核及并发/轮换/重启隔离。主体公共工作流、实际 CNY 全费用/全部服务采用、有效授权 EB01–EB06、诊断、激活、退役及 T13 继续开放；A11 仍延期。累计付费推理 0 / CNY0.00，原 CNY1.00 上限及 417 项暂存字节保持。证据见 [本轮报告](../../management/testing/results/litellm-native-v1-execution-key-contract-20261016.json)；复现方式见 [测试说明](../../management/testing/README.md#执行-key-原生合同回归)。


### 2026-10-16：真实 native 取密/缓存/401 的本机合同（部分完成）

真实锁定 app-server 经 AI-free client 的新增十项本机探测与原轮换脚本五项短周期回归通过。确认 session 初始化即调用 auth.command、取密失败不阻止 thread 创建、无初始材料仍可产生一次无 Authorization HTTP，以及关闭普通重试后 401 仍刷新并重发。同一 turn 的实际两次本机 POST 要求后续网关独立拒绝重复上游发送。默认与显式 0 的缓存、短周期轮换、并发 Provider 上下文、工具续接、手工本地压缩及重启恢复已有合成证据。

这不是企业 broker、真实 Key 采用、全部入口或正式预算验收；未重新运行五分钟等待，缺少创建后 turn 前的可信采用确认和 OS 进程来源认证。Main/client/真实 app-server 正向链、一次派发、有效授权 EB01–EB06 与完整 CNY 成本仍开放。下一步先确定受认证 broker 与采用确认位置，再连接原 Main 领取及实际网关；不能用命令失败或 byte 回调代替发送闸门。授权检查、固定参考、app-server 和原暂存字节保持，付费推理仍为 0。证据与验证结果见[本轮报告](../../management/testing/results/litellm-native-auth-cache-401-20261016.json)。


### 2026-10-16：原生主体公共管理与查询恢复（部分完成）

原生主体初始化已接入当前企业管理员 Web 公共入口，固定版本头/后端及严格业务主体 DTO。POST 计划只保存原映射、步骤和审计；PROVISION 先提交原命令受理，再按每步不可逆发送占用调用原生管理 API；RECONCILE 只观察原未知写入，不能启动尚未发送的原步骤或后续步骤。GET 列表/详情只读业务 PG，管理通道关闭仍可查看保留事实。相同动作命令只回原受理，不再发请求或查询；当前原命令结果和主体步骤分别查询，原 202 不改写成成功。

金额要求字符串和明确 LIMIT/REMOVE，原生 ID、Tags、消费和周期不能由浏览器提供。企业要求正额度，User 首次建立 null 月度周期；零值仍 REQUIREMENT_GAP。观察提交及每个新发送占用重验当前管理员/业务主体，失权、业务账号停用和审计回滚不能继续写原生资源。此入口不授运行资格，不把初始化参数充当当前预算，不新建 Java 金额账本；预算调整、当前预算视图、缓存同步、浏览器页面及有效授权 EB01–EB06 继续开放。

本轮 81 项不同场景全部通过：28 项单元、18 项主体/迁移 PG、26 项执行 Key、8 项真实公共 HTTP 权限及 1 条固定目标运行时 HTTP 链，含 13 项新增用例。两轮测试创建的 16 个容器、10 个卷和 1 个网络均逐一核对回收。验证、固定目标镜像及资源清理见 [本轮报告](../../management/testing/results/litellm-native-v1-subject-public-workflow-20261016.json)。Main/client/真实 app-server 正向链仍需确定受认证 broker 与实际采用确认位置，再连接 turn/binding 和一次派发；架构顺序调整已提出，未收到确认前不改现行启动合同。固定参考及原授权检查保留，累计付费推理 0 / CNY0.00，原 CNY1.00 上限及原暂存内容保持；Goal 未完成。


### 2026-10-16：当前预算只读 API 与范围过滤（部分完成）

新增固定原生版本头的 GET `/enterprise/ai/budgets/effective`，按业务主体查询当前周期的企业、根节点及全部祖先部门、直接部门和员工独立层。Team 只核对归属。当前读取不使用初始化额度，缺来源/币种/周期/水位、部门消费、在途占用及准确余额均明确保留未知；未核验币种的原生数值只在无币种原始组返回，不能标 CNY 或汇总。无权祖先不查询原生、不返回身份或金额，部门管理员不能查看全局 User 消费。接口前后复核当前账号、授权和路径，期间失权/调岗/移动不返回旧结果；其余 A04 管理权限保持。

本轮 51 项不同测试通过，包含真实 PG、真实 Spring HTTP 和精确目标 LiteLLM HTTPS 链；PG 预算正向观察使用明确标注的原生 API mock，正式运行时仍执行原授权检查，未授权 Organization 保持未核验，不显示为可执行预算。没有修改参考源码、授权校验、app-server、暂存字节或发送付费推理。本轮尚未实现预算浏览器页面/调额公共工作流，也未补齐 CNY 费用资格、Main/client/真实 app-server 采用和有效授权 EB01–EB06，Goal 继续开放。源文件、测试边界及实际资源回收见 [本轮报告](../../management/testing/results/litellm-native-v1-budget-read-20261016.json)。


### 2026-10-16：当前预算管理页面（部分完成）

新增管理端 `/admin/budgets` 与“当前预算”菜单。企业管理员可选择企业、可见部门或员工；部门管理员仅使用服务器过滤的可见部门/员工列表，按姓名或账号搜索并分页。页面仅发送固定原生版本头和两个业务主体参数，不提供历史月份、原生 ID 或调额提交入口。按服务端顺序展示每层独立限制，受限祖先只保留通用占位；缺少来源、周期、水位、同步、阻断、在途及准确余额明确未知。未核验数值保留原始十进制字符串，单列“原生数值，币种未核验”，不标 CNY、相加或计算余额。

前台每 60 秒只读，隐藏暂停。瞬时故障保留原来源/原读取时间并提示可能过期；401/403、对象 404 和范围 409 先清除旧数据。404 停止该对象自动观察并清空选择，409 重新获取对象列表并重查；切换对象、身份、角色或会话后迟到响应不能恢复旧预算。部门管理员预算读权限独立实现，没有扩大模型/Provider 编辑权限。

真实浏览器对独立 PG/Redis/Java/Nginx 环境验证未知预算、完整祖先层、范围过滤和部门管理员消费隐藏；已知精确数值、故障与迟到响应使用明确页面夹具，不能当作原生企业执行证据。验证结果及资源回收见 [本轮报告](../../management/testing/results/litellm-native-v1-budget-ui-20261016.json)。原授权校验和固定参考保留，付费推理仍为 0 / CNY0.00；主体初始化页面、预算调整/同步工作流、CNY 全费用资格、真实 Main/app-server 正向链和有效授权 EB01–EB06 继续开放，Goal 未完成。


### 2026-10-16：原生主体初始化管理页面（部分完成）

新增企业管理员专用 `/admin/native-subjects` 和菜单，使用现有业务部门/员工选择器及固定 `LITELLM_NATIVE_V1` 版本头。创建计划只保存原始意图；企业要求正额度，部门明确 LIMIT/REMOVE，员工首次 REMOVE/null；金额保持字符串，零值不转成不限额。原生主体/Organization/Budget/直接部门 Team、原重置时间和各步骤只读，原初始化额度不冒充当前预算。`VERIFIED` 仅表示初始化关联已核对，不代表 CNY 费用、授权、缓存或执行 Key 可用。

明确区分“初始化或推进未发送步骤”和“只核对原结果”。提交前重读完整主体及步骤；版本或步骤变化时不 POST，显式重读后清除原因并重新确认。双击只生成一个命令，未知提交只保留原命令身份，控制器不保存重发回调；400/422/5xx/超时均先查原命令，查询 404 不证明未提交，不重发。409 需明确读取后才能确认新动作；错误合同/主体/动作/expectedVersion/命令信封不能接受，旧身份及关闭后的迟到结果不回填。顶部查询操作可导航到已验证原生回执对应的当前主体步骤，导航不执行写入。

详情 404 清除旧主体，401/403 清除页面和表单；瞬时读取失败保留原初始化事实并提示可能过期，动作禁用到成功重读。列表/详情前台 60 秒读取，隐藏暂停。无原生管理通道时仍可查询保留的业务 PG 元数据。真实固定运行时浏览器链保留原授权检查：原生 Budget 建立并核对，Organization 创建仍 403，步骤为 OBSERVED/UNKNOWN、映射 PLANNED；显式核对及原命令查询不重发创建，不生成执行 Key。合成页面响应另行标注，不能作为企业预算执行证据。

测试数量、镜像/安装清单、失败修复及逐项资源回收见 [主体页面报告](../../management/testing/results/litellm-native-v1-subject-ui-20261016.json)。未修改 Java、迁移、Desktop、app-server、固定参考或授权检查；原 417 项暂存字节保持，未暂存/提交/部署，付费推理仍 0 / CNY0.00，原 CNY1.00 上限保持。下一步接预算调整与同步工作流；有效授权 EB01–EB06、完整 CNY 费用/服务集合采用、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放，Goal 未完成。


### 2026-10-16：原生预算调整后端与首请求确认决策

V048 与专用版本化预算入口接入原 command/preview/operation/outbox。企业/部门/员工只接受业务 ID、expectedVersion、明确 LIMIT/REMOVE 与精确金额字符串；企业不可 REMOVE，零值保持 REQUIREMENT_GAP。预览仅查本地受信映射/版本，受理同事务保存不可变意图、控制版本、审计和 202 回执，浏览器不能传原生 ID/Tags/消费/周期。原命令回放只返回原回执。

原 EXECUTE 在短事务内重验当前主体/完整路径/组织版本、原会话、租约及原生未来自然月基线后，永久占用一次发送；事务外仅调用实体更新的 ID+max_budget。丢 ACK、404、超时或占用后崩溃仅查原结果，不重发。尚未开始的过期执行也不由 RECONCILE 代发，可明确取消后新命令。原写 ACK、本地匹配观察、全服务缓存采用分列；只有前两者已核对仍停在 RECOVERY_REQUIRED/VERIFYING_NATIVE，CACHE_ACK_UNAVAILABLE，不能显示全实例已生效。没有新增金额账本、历史预算快照或人工核费工单。

当前预算调整仅有后端开发证据，管理页仍只读；真实固定运行时的原生企业额度修改、有效授权 EB01–EB06、完整 CNY 费用与全服务采用未通过，不能据此签 Key 或授执行。本轮共 195 项不同用例通过：45 项单元、143 项 PG 集成及 7 项真实 HTTP，含 53 项新增；重复单元运行不重复计数。首轮 SQL 失败、测试预期修正和 HTTP 旧迁移断言均保留原记录。测试、首轮迁移失败修复及资源回收见 [本轮报告](../../management/testing/results/litellm-native-v1-budget-adjustment-20261016.json)。未修改企业授权校验、Desktop 或 app-server；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变。

2026-10-16 用户已接受“网关首请求确认”。启动真实 turn 本身不授予上游发送许可；网关对到达的已认证请求设置有界等待，Main 取得真实 turn ID 后通过受认证签名操作确认原 task/generation/binding/lease 与当前业务权限，确认和请求须指向同一受限 Key、原生实例及原 attempt。超时、退出、撤销、来源/关联不符均不得向上游发送。网关收到 Key 的认证请求才提供采用观察，本地 byte 消费、领取回执和 Main 自报均不能代替；该设计已确认，真实 Electron/native 正向链及 OS 进程来源仍待实现与验收。原生 `x-client-request-id` 为 thread ID，不能当成 turn、唯一请求或一次发送凭证。工具续接和多次模型调用各自按原逻辑请求/attempt 处理；认证异常按[当前终止策略](litellm-integration-architecture.md#521-认证异常终止调用)中断调用，不继续 401 自动恢复。


### 2026-10-16：当前预算调额页面与原命令查回（开发验证）

`/admin/budgets` 已接企业管理员专用 control → 预览 → 明确确认 → 调额受理 → 原操作进度。部门管理员维持范围过滤的只读视图；无 VERIFIED 映射显示未就绪，不出现提交入口。金额保持十进制字符串，拒绝零、指数、符号及格式超限；企业不能移除上限，部门/员工明确 REMOVE/null。仅提交业务对象与版本化原意图，不传原生 ID、消费、重置时间或币种，不建立金额账本。

预览失效、输入变化或版本变化必须重新预览确认；双击同步锁只允许一次提交。提交超时、5xx、错误回执及查询 404 只保留原命令编号查回，不保存重发回调。受理回执校验原命令、BUDGET_ADJUST、完整业务对象及 operationId；顶部查询操作可返回对应预算对象/原进度。RECONCILE/CANCEL 仅依据重新读取的原操作当前允许动作，预算恢复页面没有 RETRY。来源瞬时故障保留原编号与待查弹窗，暂停新调额；失权或对象/身份/会话切换清除旧视图并隔离迟到结果。

写入回执、本地原结果观察与全部执行缓存采用分别展示，VERIFIED 不显示全部生效；币种、在途和精确余额缺口保持。当前币种未核验的原生数值不贴人民币标签。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。前端合同及验证边界详见 [调额页面阶段报告](../../management/testing/results/litellm-native-v1-budget-adjustment-ui-20261016.json)。浏览器正向调额使用明确页面响应夹具；真实隔离后端验证权限、未就绪与查询回归，不能替代有效授权的企业额度修改验收。上一阶段 195 项后端证据单独保留，不计为本轮重跑。

用户已接受网关首请求确认顺序；接下来实现受信 Main/真实 turn/网关有界等待的签名绑定，并补齐实际运行端来源、完整 CNY 成本/服务集合采用、诊断/激活/退役及全链验收。企业授权检查、固定参考和 app-server 保留；付费调用仍 0、费用 CNY0.00、原累计上限 CNY1.00 不变，不暂存、提交或部署，整体 Goal 继续开放。


### 2026-10-16：首请求签名确认的本机协议验证（非生产接通）

真实锁定 app-server 经项目 AI-free client 驱动 9 个真实 turn，通过显式签名暂扣夹具产生 11 次网关 HTTP POST、8 次计数的本机上游请求。确认前零上游；确认超时/撤权均零上游；错误密钥、篡改真实 turn 和重放确认拒绝；工具续接在同 turn 中建立独立 attempt 并再次等待确认；两个并发 thread 各自隔离。上游 401 后，原生刷新到不同合成 Key 并发起第二次 POST，仍只保留原 attempt、上游次数为一；发送后断连保留 UNKNOWN，不能重开发送机会。

原 auth/cache 探测新增全字段解析后摘要断言：两组真实 401 恢复前后原始 body 字节摘要不同，但完整 JSON 内容一致，源于对象字段顺序。保留全部字段、标量和数组顺序的规范化摘要只作为本机重试关联候选，不能作为授权、可信原生来源或唯一原请求证明；生产需冻结跨语言数字/重复键/编码合同并覆盖合法重复内容、重试与多 worker。不能使用原始 body 字节哈希、thread ID 或任意客户端关联标签单独识别一次发送。

本轮 33 项验证器单元（含 10 项新增夹具断言）、11 项新原生流程检查及 10 项既有 auth/cache 检查通过，共 54 项不同检查；前两次较早通过运行不重复计数。签名逐项绑定企业/会话、task/版本/generation、授权版本/policyEpoch、binding/lease/序列、执行实例/原生进程代次、真实 thread/turn、Key 指纹、请求摘要、原 attempt、nonce 和期限；夹具在实际发送占用前再核对当前范围。脚本 lint 通过，实际进程退出、本机连接关闭、隔离 CODEX_HOME 无合成明文 Key 及临时目录清理均已核对。

只有 app-server 和 AI-free client 为真实执行组件。网关、业务权限、签名密钥、凭据和上游均为本机内存夹具，初始合成 Key 已可由夹具命令取得；没有验证生产创建前可信 bootstrap/OS 来源、Electron Main、LiteLLM hook、公开签名接口、持久 PG 占用或多 worker。该夹具不进入生产 Main，也不关闭 G01–G03、X03/E11/F09、企业授权/CNY/预算门禁。下一步实现这些生产控制点和原结果查询，再用真实独立授权来源复验。未修改 app-server、固定参考、授权检查、Java、迁移或部署；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变，未暂存/提交，Goal 继续 active。

完整证据与源文件摘要见 [本机首请求验证报告](../../management/testing/results/litellm-native-request-hold-20261016.json)。


### 2026-10-16：PG 原请求暂扣存储已实现，生产授权接线继续开放

新增 V049 和内部 `GatewayRequestHoldStore`，把原 owner、签名确认、最多 10 秒有界等待、不可重开的发送占用与 UNKNOWN 原结果迁入真实 PG。绑定范围包括独立受信逻辑请求 ID；摘要不能单独分配原调用身份。并发只能消费一次签名、一次占用；丢回应/重启只能查原结果，不重发；晚期事务失败在返回许可前完整回滚。

当前未注册 Spring bean/HTTP/生产 Authority，没有接 Main 或 LiteLLM hook，也没有真实 turn 激活实现。正向 Authority/逻辑请求分配均为明确测试夹具，V036 激活保护保持。下一步先实现受信请求关联和版本化真实 turn 激活/当前权限 Authority、公开 Main 签名与原结果 API，再接生产网关暂停/恢复、原生 turn 入口及端到端验证。不得把存储占用等同实际上游 HTTP 至多一次、独立运行端资格或正式企业预算验收；完整 Goal 保持 active。精确测试与失败修复、清理记录见 [阶段报告](../../management/testing/results/litellm-native-request-hold-store-20261016.json)。


### 2026-10-16：原生暂扣纳入任务累计限额（开发验证）

V050 将原生暂扣与旧调用合并计入同一份任务冻结策略，Java 快照和 PG 写入使用统一计数来源。HELD/CONFIRMED 在原截止时间内占名额；未发送超时、取消或拒绝释放名额，原 ID 仍不可重开。SEND_CLAIMED/UNKNOWN/UPSTREAM_FINISHED 始终计入累计调用及未决失败空间；传输完成和后来旧调用成功均不能抹去原生未决结果。没有权威原生结果来源时保持保守计数，不将其标为业务成功。

原生发送要求原 generation 已 RUNNING，且原任务、指针、时钟、冻结限额和期限仍有效；提交前再次检查，晚期任务关闭、时间超限或暂扣到期会整笔回滚。PREPARED 只能暂扣，V036 真实 turn 激活保护保留。新原生暂扣缺少原冻结限额即拒绝，历史记录不补造零计数；本轮不新增金额账本、正文链或资格发行源。

当前源码通过 8 项单元、61 项真实 PG 集成，共 69 项不同测试，其中 15 项新增；覆盖最后名额并发、单 SQL 多行、原生/旧调用交叉、UNKNOWN、期限及晚期回滚、V049→V050 升级重复与 DDL 回滚。生产 Authority、真实 turn 激活、Main 签名 API、可信逻辑请求/OS 来源和 LiteLLM hook 尚未接通，正式企业授权/CNY/预算验收及完整 Goal 继续开放。付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置；未新增暂存/提交/部署。证据见 [原生累计限额报告](../../management/testing/results/litellm-native-request-hold-limits-20261016.json)。


### 2026-10-16：签名确认与真实 turn 激活事务（开发验证）

V051 新增不可变激活回执，保留原 PREPARED 回执、Key 领取、租约和任务计时原事实。暂扣服务验签后，在同一短事务中写入 CONFIRMED、绑定原生 turn，并将原 generation / binding / task 转为 RUNNING / ACTIVE / RUNNING，任务版本仅递增一次；提交前来源失效则全部回滚。后续工具续接只复用同一 turn 的激活关系，每个逻辑请求仍独立签名、受累计限额约束并只能领取一次发送许可；不同 turn、终止后重开和改写激活记录均拒绝。

NativeTurnActivationService 是内部激活 owner，未注册请求 Authority 或 HTTP 入口。它每次确认/发送及提交前核对当前会话、证明公钥、独立运行端资格、原生 Key、完整组织归属、模型授权和原价格版本；ModelGrantPolicy 增加原生价格快照及原生凭据原始关联的读取，旧资格门禁保留。独立资格发行源、受信 process generation / logical request ID、Main 签名 API / 真实 turn 入口与 LiteLLM hook 仍未接通，生产默认拒绝；不将正文 metadata、线程 ID 或签名持有本身视为完整授权。

本轮 135 项不同测试通过，含 16 项新增真实 PG 测试；覆盖首次激活、并发、错签、撤权、提交前撤回、续接、不可变性和 V050→V051 重复迁移及晚期 DDL 回滚。激活正向运行端资格、价格和 Native API 是明确内部夹具；另有原生 Key / Redis 兼容回归使用仓库既有镜像（实测 core 1.104.2 / enterprise 0.1.71），未执行推理，两者均不代表目标 1.106.0 / 0.1.76 的正式企业授权、CNY 或预算验收。企业授权校验保持原样，付费推理 0 / CNY0.00，原累计上限 CNY1.00 未重置。完整 Goal 继续开放，未暂存、提交或部署。证据见 [真实 turn 激活报告](../../management/testing/results/litellm-native-turn-activation-20261016.json)。


### 2026-10-16 Main 原暂扣请求签名控制落地

已接入原 hold 的 Desktop GET/签名 confirm：Main 私钥核对冻结完整归属和真实 turn；回包丢失后只查原结果，当前合法登录可查本人历史元数据，不能继承旧会话确认权。提交复核当前 Desktop 会话/实例及永久任务归属；确认不携带发送权，实际网关仍须通过 mTLS 与一次发送 CAS。未向 Renderer/preload 暴露控制接口，原 10 秒期限及 UNKNOWN 语义保留。

最终后端 69 项、桌面全量 2,925 项通过，3 项既有跳过；新增 19 个测试方法，typecheck/lint 和发布/原生合约检查通过。早期隔离环境缺失、socket 限制、并发渲染超时及提交来源失效均另行保留，不计通过证据。

生产 Authority、独立运行端/逻辑请求来源、可信真实 turn 调用方、bootstrap/采用链和 LiteLLM 认证 hook 仍待接通；默认缺源拒绝放行。本轮不代表固定企业版本/CNY 正式验收或 T08–T13 全部完成；授权校验、app-server 和暂存区保留，付费推理 0 次，A11 继续延后。详见 [本轮验证记录](../../management/testing/results/litellm-native-request-hold-control-20261016.json)。


### 2026-10-16：网关暂扣控制与认证异常终止组件（开发验证）

新增仅经实际 mTLS 网关访问的暂扣 observe/GET/claim/cancel/finish/authentication-failed 控制接口。observe 以认证后的 Key 摘要定位原生凭据，仍须独立 Authority；原摘要、turn 和内容不可替换。GET 不返回发送许可，重复 claim 或丢回应不能恢复已领取许可，Main 签名确认继续走独立 Desktop 入口。

V052 保留原 task/generation 的不可变认证失败记录，在同一短事务中将待发送暂扣拒绝、已领取暂扣转为 UNKNOWN，并阻断原 generation 的新暂扣、确认及发送许可。Key 轮换、换逻辑编号、重连和迟到传输完成均不能重开；失败记录写入回滚则全部状态一起回滚。失败前已经领取的许可保留为已占用/在途，不能据此声称已撤回真实上游请求，也不伪造 generation 关闭或业务成功。

最终候选通过 65 项后端测试（20 单元、44 PG、1 真实 HTTP/mTLS 激活用例）、35 项验证器单元、12 项真实原生协议检查及 4 项迁移检查。真实固定 app-server 在本机夹具中接收 HTTP 400 / NATIVE_AUTHENTICATION_TERMINATED 后结束失败；网关认证异常零上游，上游认证异常保留一次已发送，均未刷新续发；两种场景启用 request/stream retry=2。V051→V052 升级、重复执行及末尾 DDL 失败回滚通过。初轮两条新断言失败及修复另存证据，不计通过结果；此前 24 项激活和 21 项网关 HTTP 回归在触发器修正前通过，不重复计入最终候选 65 项。

生产 LiteLLM post-auth/逐 deployment 发送/认证异常 hook、首次无效 Key 的可靠归属、Electron Main 调用与失败显示、bootstrap 和独立运行端/请求来源仍未接通。正向运行资格、Key、价格、上游和本机网关均为明确夹具；当前不构成固定企业版授权/CNY/预算或员工全链验收。Codex core、app-server、参考源码和授权校验未改，暂存区保持；付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置，未暂存、提交或部署，完整 Goal 继续 active。证据见 [认证终止组件报告](../../management/testing/results/litellm-native-authentication-termination-20261016.json)。


### 2026-10-16：Main 认证失败显示与恢复分支（开发验证）

Main 在流错误和原生 failed turn 中识别明确认证终止标记，显示“认证失败，本次调用已中断。请修复认证后重新发起。”，不向界面转发上游敏感详情。认证终止覆盖此前连接错误提示，不能进入现有 transport recovery；`attach` 只回放原失败，不再次调用 driver。新增 7 项场景覆盖真实原生错误形状、结构化 code、错误顺序、失败终态、重连和相似标记；全量检查及真实固定原生验证结果见[本轮报告](../../management/testing/results/litellm-native-authentication-main-20261016.json)。

固定 LiteLLM 源码核对确认：逐 deployment 的发送前 hook 可阻断发送，逐 deployment 失败 hook 的回调异常会被吞掉，不能只依靠该失败 hook 抛错阻止 Router 后续尝试。首次无效 Key 可能尚无 hold；现有凭据记录也没有独立网关归属，不能把失败回调自报摘要当成认证成功或跨网关终止依据。下一步先落实不可变的凭据网关归属及独立运行资格来源，再接真实 post-auth、每次发送前核验和认证失败映射。

本轮只修改桌面 Main 与验证器，没有修改 Codex core、app-server、LiteLLM 参考源码、授权校验或数据库迁移；没有接通生产链、部署或付费推理。持续 Goal/辅助入口、首次无效 Key、完整企业预算/CNY 及真实员工全链仍须独立验收。原暂存区保持，付费累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。


### 2026-10-16：原生凭据冻结网关归属（开发验证）

V053 为新原生凭据保存不可变的服务/网关、管理地址及证书指纹；来源是受控主机配置和已登记的独立 mTLS 网关身份，不接收 Main 或请求正文指定。归属必须在凭据意图创建的同一 PG 事务中冻结，早于首次 Key 创建发送；已有凭据不回填、不迁移归属。缺少配置、已撤销身份、原归属缺失或配置变化时拒绝签发、领取与新暂扣/确认/发送。数据库同时限制首次签发和跨网关暂扣，服务端检查不是唯一保护。

证书撤销会关闭新调用；原控制端仍可依据同一冻结管理地址、证书和原始 Key 快照核对并清理旧 Key，不能借清理授权重新签发或交付。回滚、不可变性、历史无归属意图、跨网关冒用及现有原生 Key/Redis 路径的验证结果见[本轮报告](../../management/testing/results/litellm-native-credential-gateway-owner-20261016.json)。迁移另验证 V052→V053、重复执行及晚期 DDL 失败完整回滚。

该归属只证明管理端预先指定的网关，不证明模型请求来自合格原生进程。独立运行端资格发行源、请求关联、首次无效 Key 尚无 hold 时的终止入口、生产 LiteLLM hooks 和 Main 全链接线仍未完成，缺源默认拒绝；固定企业版本授权、CNY/预算和持续 Goal/辅助入口仍待验收。本轮没有修改 Codex core、app-server、LiteLLM 参考或授权检查，没有部署、暂存或提交；付费推理累计仍为 0 / CNY0.00，原 CNY1.00 上限不重置。


### 2026-10-16：首次已知 Key 认证失败的凭据级拒绝（开发验证）

新增独立 mTLS 控制路由，在首次请求尚无 hold 时，按实际呈交 Key 的 SHA-256 找回保留的原凭据。只有该凭据预先冻结且当前 LIVE 的原网关可记录拒绝；task/generation 取自原记录，不接受调用者自报，不补造 hold/turn、认证成功或运行资格。未知指纹或无法核验归属时保持拒绝，不能据此获得发送权限。

V054 追加不可变拒绝事实，与既有 V052 hold 拒绝共同阻断该 generation 的新签发、领取和发送。原待发送 hold 原子转 REJECTED，已占用发送转 UNKNOWN；重复调用保留原回执，晚期失败完整回滚。原撤权、元数据查回和冻结快照清理仍可继续。真实 PG、Redis、物理 mTLS、并发及迁移证据见[阶段报告](../../management/testing/results/litellm-native-credential-authentication-failure-20261016.json)。

该阶段仅完成拒绝控制组件，生产 LiteLLM 认证错误 hook/Main 全链接线、独立运行端来源及正式企业授权/CNY/预算验收仍开放。没有修改 Codex core、app-server、固定 LiteLLM 参考或授权校验，没有部署、暂存或提交；付费推理累计仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。A11 及金额账本范围不扩展。


### 2026-10-16：固定 LiteLLM 原生认证异常 hook（开发组件）

新增项目自有 ASGI 包与可选派生镜像入口：保留原生启动/认证/预算/企业授权检查，在原生配置加载后注册首位回调。只从实际单个 Bearer Authorization 值计算摘要；正文、metadata 或原生归一化 `api_key` 不能替代实际 Key。实际请求内的认证异常先关闭后续发送，再通过物理 mTLS、CA/主机名及原服务证书固定提交凭据级拒绝；只发送 schemaVersion 和摘要，原 task/generation 由 Java 保留映射决定。同一请求并发失败回调共用原控制请求；HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 终止原生 401 刷新重放，SSE 终止事件后不转发后续数据。

固定目标 core 1.106.0 / enterprise 0.1.76 中的原生启动、HTTP 认证、回调及 Router 本地合成 401 已验证；配置重试和 fallback 后仅发送一次本地 Provider 请求。mTLS 回执和正向 admission 仍为明确测试夹具，不能视为真实 Java/PG 或生产运行资格。控制端不可用时中断本次调用，但不伪造持久拒绝；跨 worker/generation 的不确定结果仍须与生产 admission 联验。

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](../../management/litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](../../management/testing/results/litellm-native-authentication-hook-20261016.json)。


### 2026-10-16 原生认证终止至 Java/PG 联合验证

固定 core 1.106.0 / enterprise 0.1.76 镜像中的实际原生 Key，已覆盖删除、过期、封禁后的 Responses 认证失败，并通过项目 Python 回调、物理 mTLS、Java 入口和实际 PostgreSQL 取得原任务/generation 的不可变拒绝回执。数据库拒绝写入回滚时，调用仍中断且没有持久回执；移除注入故障后的显式新请求才写入成功。调用者直接提交已知 Key 摘要无法选中原任务。实际镜像清单及五个策略模块摘要逐例核验。

业务、运行端、价格准备和 Java 侧 Key 映射仍为明确内部夹具；原生 Key 由实际原生管理 API 创建。该结果不代表 Java 真实 Key 签发/交付、独立运行端资格、正常首请求确认/发送、Main/native 完整链或正式企业 CNY 预算验收。生产正常推理继续默认拒绝。Codex core/app-server、参考源码与企业授权检查未改；付费推理累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。命令、回归结果、失败记录与清理结果见[联合验证报告](../../management/testing/results/litellm-native-authentication-mtls-20261016.json)。

## 2026-10-16 首期正常请求的网关控制桥

按已接受的业务准入边界，LiteLLM ASGI 入口新增实际 HTTP 请求的网关 UUID 和分块正文摘要，接通 post-auth observe、有界 GET 等待原 Main 确认及逐 deployment 一次 claim。原生 thread/turn 兼容头只作待核对提示，不充当独立证明；认证异常终止，不修改 Codex core，不承诺跨 401 稳定编号。领取回执不确定时禁止重试，取消/中断保留原占用。请求结束只报告 transport 状态，不结算费用或伪造 native turn 完成。

52 项不同 Python 检查在固定打包镜像中通过；物理 mTLS 和真实 Router 使用明确业务/Main/上游夹具。Java 生产请求 Authority、Main 自动确认、实际 Key 采用/完整 Electron/native 及全入口约束继续开放，故当前正常调用仍默认拒绝，不能据此关闭 X03 或企业授权/CNY/预算门禁。验证与失败修复见[本轮报告](../../management/testing/results/litellm-native-normal-admission-20261016.json)。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置；独立客户端系统服务及设备/进程证明后补。

本轮另有 6 项 Java 策略单元及 4 项真实 Virtual Key → Java 物理 mTLS/PostgreSQL 联验通过；原生有效 Key 实际发出业务观察，缺少生产 Authority 时拒绝，删除/过期/封禁及事务回滚的认证终止保持。Java 主体/Key 映射与价格准备仍为内部夹具，不代表 Main 正常正向链或正式企业预算验收。

## 2026-10-16 首期生产业务归属 Authority

已按 `TRUSTED_MAIN_V1` 装配 `NativeBusinessRequestAuthority`，从当前 PG 来源核对原准备/凭据/租约、会话/身份、Main 持有证明、完整组织与模型/价格授权、任务累计限额；确认和发送继续经过真实 turn 激活及最终约束。独立进程来源未接入，`processGeneration` 三端合同保留显式 `null` 并纳入原签名；没有伪造独立资格。激活递增任务版本后，首个暂扣仍保留原签名版本和期限，后续新 HTTP 请求使用当前版本，查回原请求不重复占用。

9 项真实 PG 准入集成、6 项策略单元、54 项打包 Python 检查及 Desktop 基线通过：2,934 项单元/集成通过、3 项既有真实 Runtime 检查跳过，另 89 项组合约通过。本次修改文件定向 lint 零警告；全量 lint 零错误，保留仓库既有警告。重复的提交前核验导致期限失败，以及把过期未发送 hold 当作永久占位的测试错误预期，均已修正并保留记录。结果见[业务归属验证报告](../../management/testing/results/litellm-native-business-authority-20261016.json)。

Main 自动发现/确认、真实 Key 采用和 Electron/native 全链、其他模型入口限制、企业授权与 CNY/预算验收继续开放，不能据此关闭 X03。独立客户端系统服务及设备/进程证明后补。没有部署、暂存或提交；Codex core/app-server、LiteLLM 参考和授权检查未改。付费推理累计 0 / CNY0.00，原累计上限 CNY1.00 不重置。


## 2026-10-16 Main 精确范围暂扣请求发现

已补 Main 私有发现合同、Java Desktop 查询入口及 PG 原任务/会话/实例/准备/凭据归属核对。八项固定查询范围只返回一条未过期 HELD；零条等待原请求，多条拒绝选择，拒绝额外/重复参数。Main 同时核对当前签名身份及原 thread/turn；发现不会签名、激活或授发送权限，也不延长原 10 秒期限，没有新增 Renderer/preload 入口。

Main 自动确认编排、原生 Key 真实采用及 Electron/native 全链仍待接通。首期采用现有业务控制，独立客户端系统服务/设备与进程证明后补；不能把 Main 公钥持有证明写成独立运行端证明。认证异常继续中断，不修改 Codex core；正式企业授权、完整 CNY/预算及 T08–T13/X01–X03 继续开放。验证、失败修复与资源清理见[本轮记录](../../management/testing/results/litellm-native-hold-discovery-20261016.json)。


## 2026-10-16 Main 原领取摘要持久保留

原一次性 CLAIM 的 Key 摘要与到期时间，现于材料交付前随 `CONSUMING` 写入 Main 既有加密 owner 日志，并核对实际字节、原 operationId 和接受回执。原记录不可替换/移除，Key 更早到期会及时中止 recipient；旧记录缺摘要时只允许读取/清理，不能补写成新证据。没有保存或向 Renderer 返回 Key 或该私有摘要；材料消费不代表原生采用或发送许可。

首期业务控制、独立证明后补的决定保持。生产 bootstrap、真实取密通道、原生 turn 来源及完整确认意图的持久保留/一次签名编排仍待接通，不能关闭完整员工调用链或 X03。认证异常即中断，不改 Codex core/app-server；正式企业授权与 CNY/预算尚未验收。验证和范围限制见[本轮记录](../../management/testing/results/litellm-native-claim-evidence-20261016.json)。

## 2026-10-16 原生创建前配置来源与 Main 原意图

首期按 `TRUSTED_MAIN_V1` 业务控制、独立设备/进程证明后补。新增 Main 私有的 `GET /desktop/ai/native-bootstrap-config`，只接收固定 `schemaVersion=1`、`creationOperationId`、`clientTaskId`、`executionInstanceId`；额外/重复字段与其他方法拒绝。Java 从当前 NORMAL 桌面会话、账号认证版本、已登记 Main 公钥持有证明及当前 LIVE 网关归属生成非秘密配置，不接受调用方指定地址、模型、命令、Key 或身份。

运维须独立配置 `enterprise.ai.native-credential.inference-base-url` 为规范 HTTPS `/v1` 地址；空值或异常值拒绝，不从管理地址推导。返回固定 `daswork_enterprise` / Responses、禁用 OpenAI 自有认证和 WebSocket、请求/流重试均为 0；真实 turn 启动时必须显式传入当前受权原生模型路由。本次配置查询不选模型、不登记 thread、不领取 Key、不激活 binding 或授予发送权，`runtimeQualified=false`、`executionAuthorized=false`。观察回执最长 60 秒，并受原会话/实例证明有效期限制；不延长任何原期限。

Main 在读取前必须先完成原创建意图的持久保存；响应逐项匹配原企业/员工/会话/实例/公钥/创建操作范围，并复核当前登录和期限。原意图和配置回执可进入 Main 加密 owner journal，写入后不能替换、删去或延长；配置回执须单独持久保存后才可关联新 thread，不向已有 thread 补造 bootstrap。读取失败只保留原意图，不自动重复请求。

本阶段仅完成可信配置来源和私有持久化合同；当前 `EnterpriseNativeThreadHost` 仍为 metadata-only，尚未调用此来源，也未应用这些 Provider 参数。真实受认证 `auth.command` 通道、创建前配置应用、实际 Key 采用、真实 turn 来源和原 hold 确认意图的一次签名编排继续开发；不能据此宣称完整 bootstrap、员工推理或 X03 验收通过。后续须以实际 Electron/native/网关路径验证，独立证明延期不等于把随机端点或 Main 自报当作独立进程证据。认证异常即中断，不修改 Codex core/app-server，企业授权校验和 CNY/预算正式验收保持；付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。验证与限制见[本轮记录](../../management/testing/results/litellm-native-bootstrap-source-20261016.json)。


## 2026-10-16 Main 私有原生取密通道（组件验证）

新增按原创建操作隔离的 Main recipient 与固定 `auth.command` helper。通道使用独立 Main 启动秘密、每连接随机挑战、请求 HMAC 与 AES-GCM 回复；随机端口/通道编号不构成认证。真实 thread ID 只能关联一次，领取范围固定到原企业、员工、会话、实例、任务、generation、binding、credential、delivery、lease 和原操作。交付时核对实际 Key 字节的 SHA-256、原 operationId 与原有效期；只接收一次材料，后续原生取密只能读取同一 RAM 副本。交付 HTTP 的超时信号只控制本次接收，不能延长或替代业务会话、撤销和原 Key 到期控制。失效时先关闭通道并清除私有字节，再调用 owner 停止原生缓存。

helper 内容摘要固定校验，资源通过 `extraResources/enterprise-native/credential-helper.mjs` 打包；签名安装包来源仍须独立验证。通道启动秘密仅进入 Main 所启动的原生进程环境，不进入 Provider 配置、owner 日志或 Renderer。原生 shell 环境策略排除 `DASWORK_NATIVE_CREDENTIAL_*` 且不加载用户 profile。真实固定 app-server/AI-free client、生产通道/helper 与本地合成上游已验证两个独立进程分别采用各自原 Key/模型、shell 工具及续调不继承通道秘密、撤销后原生缓存停止，以及临时原生日志/配置不含秘密。该 shell 检查不覆盖 MCP、插件、辅助/子代理、实时或任意宿主进程检查。

首期保持 `TRUSTED_MAIN_V1` 业务控制；helper 握手仅证明持有 Main 启动材料，不能作为独立进程证明、真实采用回执或发送许可，`runtimeQualified` 不据此提升。此阶段生产 `EnterpriseNativeThreadHost`/TaskService 尚未调用该组件，验证中的业务权威、领取范围、Key 和上游是明确夹具，不能关闭完整员工调用链、bootstrap 或 X03。下一步在原创建意图/配置回执持久保存后，接入每次创建独立的原生 host、固定 helper/provider 配置及原 CLAIM recipient，再接实际 turn 与原 hold 确认意图的一次签名编排。认证异常即中断，Codex core/app-server 和企业授权检查不改；正式企业授权与 CNY/预算验收仍开放，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。验证与限制见[本轮记录](../../management/testing/results/litellm-native-credential-channel-20261016.json)。


## 2026-10-17 Main 原生创建与私有领取接线

生产 TaskService 现已接入原生创建前配置来源：先保存原创建 owner，再保存 bootstrap 原意图，完成一次只读配置查询后单独保存回执，复核当前会话/实例证明，随后启动原生进程。实际 `thread/start` 返回的真实 thread ID 先持久保存，再发起原任务登记；注销与已知响应竞态仍保留原 thread ID，磁盘保存失败则关闭新缓存。配置读取或原生结果不确定时，重复原操作只读取/核对原记录，不重复启动或补签新登记；登记 POST 回执丢失仍只 GET 原操作。

每次创建使用独立 app-server、`CODEX_HOME`、HOME、workspace 和私有 RAM 取密通道。Main 在启动前应用原回执的固定 HTTPS Provider、Responses、零请求/流重试和固定摘要 helper，并禁止模型回退、WebSocket、插件/应用/子代理等旁路，排除外部 Provider 凭据、代理及个人配置。初始模型仍为 `enterprise-unqualified`，本阶段没有 turn 入口；真实 turn 必须另行明确传入当前受权原生模型路由。初次应用须在 60 秒配置观察期内，后续缓存期限由原会话/证明、原领取范围及 Key 到期控制，不能用重新读取配置延长。

原创建连接保留至撤销/到期/关闭；意外断线即关闭原缓存，不重连带入旧材料。Main 私有 `claimCredential` 默认仅选择该原创建、真实 thread ID 对应的活跃 recipient，不增加 Renderer CLAIM 入口。历史 owner、冷启动或已停止缓存只支持原元数据读取/清理，不补造配置或新的 recipient，不重新领取原 Key。既有“生产 host/TaskService 尚未接入”说明属于此前组件阶段记录，本节更新该接线状态。

本地验证直接运行生产 TaskService、ExecutionIdentity、owner store、原生 host/helper 和固定 app-server，验证两个真实独立进程、真实 Main 签名、原意图/配置/thread 的保存顺序、丢失登记回执的原 GET 恢复、丢失配置读取不重复启动，以及注销后两个子进程均退出。管理权威、会话核验、存储加密适配器、领取 scope/Key 为明确夹具；真实 ISSUE/CLAIM 服务协议、Electron/安装包/OS safeStorage、实际 turn/首请求 hold 的完整一次签名确认和正式企业 CNY 预算验收仍未完成，不能关闭完整员工推理或 X03。

首期继续按 `TRUSTED_MAIN_V1` 业务控制调用，独立设备/进程证明后补，`runtimeQualified=false`、`executionAuthorized=false` 不因创建或材料消费变更。认证异常即中断，Codex core/app-server/rollout-trace、固定 LiteLLM 参考及企业授权校验保持。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。测试、失败记录和具体限制见[本轮验证记录](../../management/testing/results/litellm-native-bootstrap-wiring-20261017.json)。


## 2026-10-17 Main 实际 turn 与原 hold 一次确认编排

首期继续采用 `TRUSTED_MAIN_V1`：允许依当前会话、任务、组织/模型权限、凭据和租约控制调用，独立设备/进程证明延期。本节更新前节“尚无 turn 入口”的实现状态；不提升 `runtimeQualified`，不修改 Codex core/app-server/rollout-trace，不绕过企业授权。

Main 私有 `startNativeTurn` 已接上原活跃领取记录：复核当前会话、原配置/实例证明、唯一 PREPARED 准备与 CONSUMED 领取、原 recipient、当前模型选择及原任务/凭据状态。启动前持久保存 `MAIN_NATIVE_TURN_V1` 原意图；原创建连接仅调用一次类型化 `turn/start`，明确传入固定合同路由 `dw-model-{modelId}-r{revision}-p{priceRevision}`。实际 turn ID 只取同一原连接的原生通知/响应，先保存再开始发现对应 hold；并发 turn、隐式 steer、冷恢复创建或未知结果下的替代 turn 均拒绝。当前 V1 仍只支持该首份准备绑定一个实际 turn，不在此阶段扩展跨代续聊。

Main 只查询原任务/代次/凭据/binding/lease/实例/thread/真实 turn 的待确认请求，再核对配置所属 service/gateway、当前认证/策略版本、原 Key 指纹、租约序列、到期上限及显式 `processGeneration=null`。签名前再次读取原任务与领取状态；首个 hold 使用准备时任务版本，激活后同一 turn 的后续 hold 使用递增一次的当前 RUNNING 版本。完整原 HELD 记录先落盘，签名哈希再单独落盘，之后才允许一次确认 POST；不保存 Key、原始签名或请求/响应正文。保存失败、上下文变化、认证恢复事件、撤销或结果不确定即关闭原连接、撤回本地领取使用权并保留原记录；不签第二次，不创建替代 turn，不领取新的上游发送许可。

owner 日志增加可选的原 turn/hold 记录，保留旧日志兼容；独立原子更新读取最新 owner，原意图/真实 ID/原 hold 不可改写，确认/发送结果只能单向观察。陈旧控制快照不能覆盖 turn 日志。Main 私有 `readNativeTurn` 仅查询原 hold 并更新元数据；即使后来查到 CONFIRMED，UNKNOWN turn 仍不恢复执行。首期每个 turn 最多保留 128 个原 hold，并继续受既有 4 MiB owner 索引上限约束；容量不足时拒绝继续，不删除原操作以重试。

定向验证覆盖启动前保存、真实 ID 先保存、激活后版本变化、一次签名两次保存顺序、存储失败、注销、授权/凭据/模型变化、原意图篡改、并发、未知结果与原 GET 恢复。真实固定版本 app-server 探针获得一个实际 turn ID 后主动取消，验证原连接不再接受 turn 且两个自建子进程退出；不可达 HTTPS 夹具没有成功模型响应，也没有真实网关放行。此前等待该不可达地址自然返回终态的探针超时已保留记录，不能计作通过。

本阶段未新增 Renderer/IPC turn 入口或消息流适配，未完成真实 Java/PG ISSUE/CLAIM→原生请求→hold→Main 确认→单向发送的正向全链路；Electron/安装包/OS safeStorage、企业授权环境及正式 CNY 预算验收、T08–T13/X01–X03 仍开放。独立预算运行端证明延期不取消另行适用的 AT-PIPE/AT-BUNDLE 发布门禁。付费推理累计仍为 0 / CNY0.00，原 CNY1.00 上限不重置。验证、初次失败及具体范围见[本轮验证记录](../../management/testing/results/litellm-native-turn-orchestration-20261017.json)。


## 2026-10-17 原生消息流的 Main 接线

首期继续按 `TRUSTED_MAIN_V1` 业务控制调用，独立设备/进程证明延期，`runtimeQualified=false`；认证异常中断、不改 Codex core。模型选择面板已去掉把独立运行资格当作当前阻塞的提示，改为说明调用时核验当前账户、模型权限和预算。

Main 私有 `startNativeTurn` 增加可选的既有 `UIMessageChunk` 接收端。原创建连接复用 AI-free client 的 `CodexRunEventNormalizer`，在真实 turn ID 持久保存之后，按原 thread/turn 转交中性事件；其他 thread/turn 或无 turn 归属的消息不转交。尚无实际 ID 的消息、排队容量超限、接收失败、注销或认证恢复关闭原调用，不重连、不重试、不创建替代 turn。终态立即关闭 hold 新确认准入，同时允许在原当前业务归属内交付该实际终态的消息。

Main 复用既有 `CodexUiMessageAdapter` 输出文本、思考和实际工具结果；只附带 threadId/turnId/messagePhase 展示元数据，Provider 原错误改用固定提示，不向接收端回传原生配置或敏感 headers。单次待处理原生消息上限 512 条/4 MiB，UI 流上限 65,536 块/16 MiB UTF-8 字节；超限关闭而不丢弃后继续执行。接收端抛错时先同步撤回 Main 新确认权，再等待原生退出；不能在等待退出期间继续确认新请求。消息流为当前进程内的即时交付，不增加可靠正文存档、历史正文恢复、金额账本或 A11 采集。原 turn/hold 日志仍不保存消息正文。

本次仅补 Main 内部消息接线，未新增 Renderer/IPC turn 启动入口或完成员工聊天界面接入；现有业务控制/领取白名单保持。真实 Java/PG→ISSUE/CLAIM→原生模型请求→hold/确认→单向发送，以及正式企业授权/CNY 预算验收仍待完成。定向及回归结果、局限见[消息流验证记录](../../management/testing/results/litellm-native-message-stream-20261017.json)。

### 首期员工调用的一次性 Main 业务编排（2026-10-17）

继续按 `TRUSTED_MAIN_V1` 业务控制调用，独立设备/进程证明后补，`runtimeQualified=false`；认证异常中断，Codex core/app-server/rollout-trace 与企业授权校验保持。

Main 私有 `startNativeChat` 已串联原任务创建、准备、ISSUE、私有 CLAIM 及 `startNativeTurn`，沿用当前账户、模型选择、任务/凭据/租约和原 hold 确认控制。首次请求先在加密 owner 索引中原子保存不可变工作流：原请求、原会话、正文摘要和四个不同步骤编号，随后才允许 bootstrap/native 或远端效果；不保存提示词、回复、Key 或签名正文。原编号跨 owner 保留，不能借其他创建/准备操作占用，也不能在原任务产生效果后附加或改写工作流。

同一原请求及相同正文再次提交，只返回原元数据；任一步响应丢失、Main 重启或同一业务用户重新登录，都不继续未完步骤、不重新 CLAIM、不补建 turn。同编号更换正文拒绝。Main 私有 `readNativeChat` 只读取本地原记录；远端原操作查回仍沿用已有控制接口，不能因查回成功自动执行下一步。无当前进程内原工作流且无真实原生终态时显示 UNKNOWN；已保存的原生 COMPLETED/FAILED/INTERRUPTED 仅是原生结果，不表示 Java 任务已闭合、上游停止已确认或费用已最终结算。普通 Renderer 准备/发放接口不能推进此工作流。

此阶段尚未新增 Renderer/IPC 启动、停止或消息重连入口，未完成员工聊天界面、Java 任务终态同步或真实企业正向全链。单次即时消息仍复用现有 Main adapter；没有增加可靠正文归档或 A11。正式企业授权与 CNY/预算验收继续开放，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。测试及限制见[本次验证记录](../../management/testing/results/litellm-native-chat-workflow-20261017.json)。

### 首期员工调用的 Main 停止请求（2026-10-17）

继续采用 `TRUSTED_MAIN_V1` 业务控制，独立设备/进程证明延期，`runtimeQualified=false`；认证异常中断，Codex core/app-server/rollout-trace 和企业授权校验保持。

Main 私有 `stopNativeChat` 只接收业务停止编号与原工作流编号。复核当前会话和永久企业/员工归属后，在原加密 owner 上原子保存不可变停止意图：原停止编号、原工作流、请求会话/时间和 Main 生成的清理编号。相同停止仅返回原元数据，并发重复只允许一条后台清理；不同停止编号不能覆盖原请求。原编号跨 owner 保留，普通快照不能改写停止意图，在途控制回执保存时也不能将其删除。停止请求与本地状态读取不排在耗时的启动控制队列之后。

保存后立即中止原工作流信号并撤回原领取的新确认权，关闭原创建的本地通道/缓存；停止回执不等待原生退出。保存失败也撤回原本地权限，但返回保存失败，不确认停止已持久保存、不从未保存意图签发清理。原在途步骤结束后不再推进下一步；待原步骤/本地关闭写入结束，沿用既有接口，按原 ISSUE 来源和预留的唯一清理编号尝试撤销凭据。清理响应丢失只允许显式查询原操作，不补签、不重发；重复停止、Main 重启或后续合法登录均不自动恢复调用或清理步骤。尚无 ISSUE 时无法建立凭据清理，继续保留未确认状态。

状态仅投影 `STOP_REQUESTED`、原凭据清理的 UNCONFIRMED/PENDING/CONFIRMED 和上游停止 UNKNOWN；已保存的真实原生终态仍保留原结果。关闭子进程、凭据撤销或清理完成均不代表上游请求已停止、Java 任务已终结或费用已最终结算。此阶段未新增 Renderer/preload/shared 停止入口、员工界面、消息订阅/重连或 Java 任务停止回执，未完成真实企业正向全链与授权/CNY 预算验收。独立预算证明延期不取消 AT-PIPE/AT-BUNDLE 发布门禁；付费推理累计仍为 0 / CNY0.00，原 CNY1.00 上限不重置。验证及限制见[停止流程验证记录](../../management/testing/results/litellm-native-chat-stop-20261017.json)。

### 首期员工调用的业务接口与原消息回放（2026-10-17）

继续采用 `TRUSTED_MAIN_V1`：首期依当前会话、任务归属、组织/模型授权、凭据/租约及预算控制调用；独立设备/进程证明和客户端系统服务后补，`runtimeQualified=false`。认证异常中断，不改 Codex core/app-server/rollout-trace，不绕过企业授权校验。

新增 `window.desktopApp.enterpriseChat` 的 `list/start/read/stop/attach` 五个受限业务接口，共享严格 schema、preload 白名单和 Main handler 均已接线。只接受业务请求编号、正文、原工作流编号或回放游标，不接受 Key、Provider 配置、原生 RPC 或调用方自报的资格。Main 校验桌面主窗口、当前主 frame 和来源；读取、列表和订阅另核对当前会话和永久企业/员工归属。`start` 只确认原工作流已持久预留，不表示推理成功。原编号重复仅观察，丢失启动回执时可用 `list` 找回原元数据，不重新签名、领取或启动。

原生消息继续复用既有 Main adapter 和 `CodexChatStreamEnvelope`，经实际 Electron MessagePort 发送。Main 仅保留当前进程内有界正文回放：每个原工作流最多 65,536 条/16 MiB、4 个订阅；最多 16 个 journal，正文合计不超过 64 MiB。新调用需要空间时只淘汰已结束的 journal；当前调用正文超限即关闭原调用的新确认准入并报告流不可用，不静默丢弃后继续执行。窗口重载按原请求和已接收序号补发，退订或关闭窗口只断开订阅；`attach` 不创建任务、申请凭据、恢复执行或补建 turn。Main 重启、会话切换或正文被淘汰后只保留原业务元数据，明确报告正文不可回放，不伪造历史消息。正文和 Key 不写入 owner 日志，也没有新增可靠归档或 A11。

停止仍需显式业务 `stop`，沿用原不可变停止意图和至多一次后台凭据清理；`STOP_REQUESTED`、凭据清理与上游停止 UNKNOWN 分开。消息 finish/aborted/error 及本地进程退出不能替代 Java 任务终态、上游停止回执或最终费用。原准备/凭据拒绝的细分业务原因目前尚未投影到新快照，界面接入时仍需补齐；不能把 UNKNOWN 显示为成功或已确认取消。

本节更新此前“尚无 Renderer/preload 业务入口或消息重连”的阶段状态；员工会话界面尚未接入这些接口。已验证严格输入、当前 owner、原消息顺序及回放、会话切换/重启拒绝恢复和实际 Electron 跨进程接线；Electron 接线检查的 TaskService/会话是明确夹具，原生生命周期回归也不代表企业正向推理。真实 Java/PG→ISSUE/CLAIM→原生请求→TLS 网关 hold/确认/发送/停止、Java 任务生命周期、正式授权及 CNY/预算验收继续开放。AT-PIPE/AT-BUNDLE 发布门禁保持；付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。测试和具体范围见[业务接口与回放验证记录](../../management/testing/results/litellm-native-chat-stream-20261017.json).

### 员工界面的原提问读取与明确拒绝投影（2026-10-17）

在既有企业聊天业务白名单上新增只读 `enterpriseChat.recover({requestId})`，与 `list/read` 一样核验当前会话和永久企业/员工归属，Main handler 再核验原桌面主窗口、当前主 frame 和来源。只返回原快照及 `replay=AVAILABLE + originalText` 或 `UNAVAILABLE`；不接受调用方正文、地址、Key、原生参数或额外字段，preload/Main 均拒绝其他请求编号或额外秘密字段的回执。查询不启动任务、不查回凭据、不读原生历史、不签名，也不恢复执行。窗口可先取原提问再从原序号订阅回复，不能将读取到的正文自动重新提交。

原提问仅加入 Main 当前进程的既有 journal，与回复信封共同计入每个 16 MiB 和合计 64 MiB 的序列化 UTF-8 字节预算，原消息条数、订阅和 journal 数量上限保持。正常终态在 journal 保留期间仍可读取原提问；会话切换、淘汰或容量失效清空对应 journal 的提问及回复。Main 重启后不从 owner 摘要补造正文，返回原业务元数据和明确的 UNAVAILABLE；本次不新增正文持久化或可靠归档，既有原生运行时历史不因本接口被读取或改写。

原工作流没有原生 turn 记录时，仅从其不可变步骤编号对应、已验证并保存的准备/ISSUE/CLAIM 拒绝回执投影 `phase=REJECTED` 和固定枚举 `rejection.stage/reasonCode`。缺失回执、其他操作的拒绝、响应丢失或已有未知 turn 均不能据此标记“未执行”；继续保留 UNKNOWN 或实际原生结果。停止请求优先保留停止状态，不能由拒绝或本地退出推导 Java 任务结束、上游停止或最终费用。拒绝仅表示原模型调用未获准，不代表 bootstrap/thread 从未创建，也不提供自动重试。

本节完成员工界面接线前缺少的原提问基线和明确业务原因；界面本身、跨代次续聊与完整企业正向调用仍未交付。首期继续依 `TRUSTED_MAIN_V1` 业务控制，独立设备/进程证明及系统服务后补，`runtimeQualified=false`；认证异常中断，不改 Codex core/app-server/rollout-trace，不绕过企业授权。真实 Java/PG、原生请求、TLS 网关 hold/确认/发送/停止和正式授权/CNY 预算验收保持开放，AT-PIPE/AT-BUNDLE 发布门禁保持；付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。验证与具体限制见[原提问与拒绝投影验证记录](../../management/testing/results/litellm-native-chat-recovery-20261017.json).


### 员工聊天的原调用界面适配层（2026-10-17）

新增 Renderer 业务适配 `EnterpriseChatConversation`，以既有 `ConversationTranscriptController` 解析原消息，不另建模型 client 或第二套流解析器。每个实例固定一个原业务 requestId：`new` 模式至多提交一次 `enterpriseChat.start`，开始回执只表示原意图已登记；`existing` 模式没有再次开始入口。回执丢失或仍在等待时可以只读核对原编号，不能自动重发。显式重连先读取原提问，再用新呈现实例从原序号 0 重建一份消息，不把恢复出的正文重新提交，不复用旧呈现实例重复追加。Main/preload 的 start/read/stop 回执也必须匹配原工作流编号，停止操作的 UUID 与原工作流 UUID 分开核验。

原生回复继续保留文本、推理和工具输入/输出；AI SDK `finish` chunk 不代表业务成功，只有 Main 原 journal 的终态信封才结束对应呈现。适配层随后只读核对原业务快照，保留明确拒绝、UNKNOWN、实际原生终态、停止意图及上游停止 UNKNOWN 的区别，不由凭据清理推出任务结束或费用结算。停止只在员工显式操作时提交一个不可变意图；回执不确定后只核对，不重复发送。窗口断开/卸载仅关闭订阅；当前会话/归属失效立即清空本适配实例的提问、回复和业务元数据，忽略旧连接迟到事件。

本阶段交付的是可复用的 Renderer 业务适配层，**尚未挂载员工 React 聊天界面**，也未完成个人消息呈现的能力隔离、工作区接线、跨代次续聊及真实 Java 任务生命周期。Electron 探针在真实隔离 Renderer 中运行此适配层、既有消息解析和生产 preload/Main/journal，但 TaskService/会话/原生结果均为明确夹具；不能作为真实企业正向调用或正式授权预算验收。首期继续 `TRUSTED_MAIN_V1`，独立设备/进程证明及系统服务后补，`runtimeQualified=false`；认证异常中断，不改 Codex core/app-server/rollout-trace 或企业授权校验。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。具体检查和未完成项见[原调用界面适配验证记录](../../management/testing/results/litellm-native-chat-conversation-20261017.json).


### 员工原调用聊天界面（2026-10-17）

企业账户入口现已挂载员工普通聊天界面：明确选择企业模型后，经既有受限业务接口登记原调用；复用现有 Lexical 输入、原消息解析、Markdown、推理及工具记录呈现。准备失败或开始回执不确定时保留输入，只允许核对原编号；窗口刷新发现并回放原消息，不重新提交。停止前须已观察到原调用登记，显式停止至多发送一次，回执不确定后只读核对。开始登记、原生本轮结果、Java 任务结束、上游停止及最终费用保持分别显示，UNKNOWN 不投影为成功或零费用。

账户只读复核期间保留当前聊天；当前会话/归属失效立即清除消息，旧账户查询迟到回执不能重新打开已撤回的界面。共享消息组件使用受限呈现上下文：保留资源、差异和工具记录，禁止借用个人模式的文件探测、图片解析、补丁、审批或子会话导航。未接入的授权工作区、附件、图片预览、操作确认、续聊和新任务入口明确标示；本次仅完成普通单次原调用界面，不代表 E01/E02 或跨代次任务生命周期全部完成。

继续执行用户确认的 `TRUSTED_MAIN_V1`：会话、任务归属、组织/模型权限、凭据/租约及预算控制仍生效；独立设备/进程证明和客户端系统服务延期，`runtimeQualified=false`，不得将业务核验描述为独立进程证明。认证异常中断，不改 Codex core/app-server/rollout-trace，不绕过企业授权。真实生产 TaskService→原生→TLS 网关及 Java/PG 正向联调、跨代次续聊和正式授权/CNY 预算验收仍未完成；Electron 窗口检查采用生产 UI/preload/Main/journal，账户、TaskService 和原生结果为明确夹具。A11 延期、AT-PIPE/AT-BUNDLE 门禁保持；付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。详见[员工聊天界面验证记录](../../management/testing/results/litellm-native-chat-ui-20261017.json)。


### 员工界面至真实原生进程的 TLS 夹具联调（2026-10-17）

新增可复现验证器，真实运行生产员工 React/Lexical、preload/Main IPC、CatalogService、TaskService、ExecutionIdentity、加密 owner 与内存 journal、NativeThreadHost、固定取密 helper 和锁定 Codex app server。账户核验及服务端模型/价格、准备、凭据/租约和 hold 权威明确使用夹具；没有替换或 spy 这些 Main 组件。真实原生请求采用领取的 Key，经校验证书的 HTTPS 夹具暂扣；Main 保留真实 turn 和原 hold、持久保存签名摘要后确认，网关取得一次发送占用后才向独立本地模拟 Provider 发送原请求。正常及确认回执丢失均只发送一次，窗口重载仅回放；turn 不匹配或终止型认证错误均不确认、不发送、不自动重试。原生附带的只读 `/v1/models` 探测明确返回 404，不成为员工目录或默认模型来源。

本节将“生产 TaskService/真实原生完整桌面接线未验证”推进为本地 TLS 夹具联调通过；真实 Java/PG 权威、LiteLLM 生产网关、正式企业授权/CNY 预算、任务终态及跨代次续聊仍待联合验收。首期继续 `TRUSTED_MAIN_V1`，独立设备/进程证明及系统服务延期，`runtimeQualified=false`、`processGeneration=null`；认证异常中断，不改 Codex core/app-server/rollout-trace 或企业授权检查。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。复现、失败修复和资源回收见[桌面真实原生联调记录](../../management/testing/results/litellm-native-chat-integration-20261017.json)。


### 真实 LiteLLM 正常准入与 Java/mTLS/PG 联验（2026-10-17）

固定 core 1.106.0 / enterprise 0.1.76 镜像中的真实原生 Key、认证、策略入口和 Router，现与实际 Java 业务 Authority、物理 mTLS、PG hold/激活事务和独立本地模拟 Provider 联验。普通及流式成功在原 hold 取得 Main 证明私钥签名后仅发送一次；确认前撤销授权不产生成功激活或上游发送；发送占用已提交但回执丢失时保持 UNKNOWN、零上游，不补领发送许可；Provider 401 仅发送一次，写入原 generation 的持久拒绝并阻断 Router 重试/fallback。UPSTREAM_FINISHED 只表示传输结束，不表示业务完成或费用结算。

状态 GET 改为核验当前网关身份并读取已提交的原 hold 快照，不再等待 Main 确认事务的全局/行排他锁。确认尚未提交时只返回原 HELD；GET 始终不授发送权限，CONFIRM/SEND 的原锁、当前业务重验、两秒控制期限和十秒 hold 期限保持。暂扣事务内使用事务级 `join_collapse_limit=1`，使按唯一编号核对的多表查询按 SQL 连接顺序规划；不改变任何权限条件，提交或回滚后恢复连接原设置，不修改全局数据库配置。并发确认、跨网关读取及撤销网关回归共同验证此边界。 集成夹具改用与应用一致的 Hikari 连接池，逐例关闭；避免每次数据库读取都创建冷 PG 后端而反复规划权限函数。

本轮请求通过实际原生 ASGI 路由发起，控制与 Provider 使用真实网络；准备身份、主体/价格及已领取凭据元数据仍为显式内部夹具，Key 由真实原生管理 API 创建，但它是独立测试 Key；实际受限 Key 的业务签发/领取与原生属性绑定仍待同次联验。签名由测试进程按预置 turn 给出，没有连接真实 Main/Codex，不代表实际 Key 签发/交付或员工桌面至 Java/LiteLLM 的同次完整链。独立设备/进程证明与系统服务继续延期，首期 TRUSTED_MAIN_V1、runtimeQualified=false、processGeneration=null；Codex core/app-server/rollout-trace、固定参考源码及企业授权校验未改。正式企业授权/CNY 预算、任务终态与跨代次续聊仍待验收；付费调用累计 0 / CNY0.00，原 CNY1.00 上限保持。结果、早期夹具失败与清理证据见[真实网关与 Java 联验记录](../../management/testing/results/litellm-native-positive-mtls-20261017.json)。


### 实际员工桌面、Java 签名服务与原生 Key 拒绝联验（2026-10-17）

真实员工 React/Lexical、preload/Main、ExecutionIdentity、TaskService、加密 owner、NativeThreadHost 和锁定 Codex 进程现与生产 Java HTTP 控制器及实际 PostgreSQL 串联。Main 用真实私钥登记实例、创建任务、绑定真实原生 thread、签名准备并发起一次 ISSUE；Java 使用生产签发协调器，经证书校验的 TLS 请求固定 core 1.106.0 / enterprise 0.1.76 的真实 `/key/generate`。账户登录传输、主体/组织和模型/CNY 价格观测仍是明确夹具；没有用夹具替代 Main 控制组件、Java 签名/事务/凭据服务或原生管理 API。

受限执行 Key 的真实请求保留员工、直属 Team、Organization、完整祖先 Tags、模型、路由和原绑定 metadata。当前无企业授权，原生在 Tags 授权检查处拒绝。Java 保留原 `ISSUE_UNKNOWN / cleanup=PENDING` 和原签发占用，Main 不进行 CLAIM 或创建 turn，网关不产生 hold/激活，模型推理请求数为零。员工显式核对原调用及窗口刷新后仍保留同一任务、thread、准备和凭据操作；Java 签发 POST 与原生 Key 生成请求均只有一次。未知结果不自动重发、不释放旧执行占用，也不把拒绝显示为成功或零费用。

这是无授权时的真实签发拒绝链，**尚未完成受限业务 Key 的成功签发/交付、实际 Main 至 Java/LiteLLM 的正常推理全链或企业预算验收**。原生 User/Team 只经真实 API 建立基础测试记录，没有伪造 Organization、Tag、预算或企业资格，也没有为该调用另发无限制测试 Key。前一阶段的独立 Key/预置身份正向联验仍按其原夹具范围解读，不能与本次拒绝链拼接为同一次正向验收。

首期继续采用用户确认的 `TRUSTED_MAIN_V1`，按现有会话、任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用；独立设备/进程证明及客户端系统服务后补，`runtimeQualified=false`、`processGeneration=null`。签名核验只证明当前 Main 业务实例持有登记私钥，不证明独立进程来源。认证异常中断，不修改 Codex core/app-server/rollout-trace、参考源码或企业授权检查。任务终态/停止、工作区/审批、跨代次续聊及正式授权/CNY 预算仍开放；A11 延期，AT-PIPE/AT-BUNDLE 发布门禁保持，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。结果与具体夹具边界见[本次联验记录](../../management/testing/results/litellm-native-desktop-java-20261017.json)。


### 签名代次封禁与 Main 原生结果回执（2026-10-17，后端阶段）

首期仍按用户确认的 `TRUSTED_MAIN_V1` 执行业务控制，独立设备/进程证明与客户端系统服务延期；`runtimeQualified=false`、`processGeneration=null`，Main 签名只证明当前登记业务实例持有私钥。会话、永久任务归属、组织/模型权限、凭据/租约、非金额限额及原生预算检查继续保留。

新增 Java 签名生命周期合同 `DESKTOP_GENERATION_LIFECYCLE_V1`：`STOP` 记录原任务/代次的单向封禁，`NATIVE_TERMINAL` 保存 Main 报告的原 native thread/turn 与 COMPLETED/FAILED/INTERRUPTED。操作绑定原准备编号、完整原意图、当前会话及登记实例，挑战限时 60 秒且每会话最多 8 个待签名请求；签名只消费一次，重复或丢失响应后 GET 原操作，不更换意图或另建执行。停止允许当前永久所有者在模型授权撤回后收紧旧权限；原生结果必须来自原准备会话/实例。尚未激活的失败 turn 可记录为 MAIN_REPORT，不能补造网关激活或独立证明。

V056 将封禁回执与原签名消费、未发送 hold 的 CANCELLED、已领取发送权的 UNKNOWN 及审计写在同一事务中。网关新观察/确认/发送领取和原生凭据 ISSUE/交付写入均拒绝该代次；凭据撤销与原元数据查询继续可用。停止与领取并发时，以原领取事务的先后为准：先领取的请求保留一次发送占用及 UNKNOWN，不能从停止回执推导上游未发送。UPSTREAM_FINISHED 仍不能清除累计/未决占用。

回执 `fenceRecorded` 仅表示该原操作的封禁已记录；原生结果来源明确为 MAIN_REPORT，任务闭合 UNCONFIRMED、上游停止 UNKNOWN、费用结算 UNKNOWN。此阶段保留 task/generation 原状态与累计时间/次数，不自动 CLOSED、不释放未决调用、不开放新代次。**当前 Main/员工停止流程尚未自动调用本合同，后续须接线与同次联合验证；不能据此宣称桌面停止全链或任务终态已完成。** 没有新增 A11、正文归档或金额账本，没有修改 Codex core/app-server/rollout-trace、固定参考或企业授权校验；有效企业授权、受限业务 Key 正向全链、正式 CNY/预算与发布门禁继续开放。

验证命令、夹具边界、早期失败及回收记录见[后端生命周期报告](../../management/testing/results/litellm-native-generation-lifecycle-20261017.json)。付费推理累计 0 / CNY0.00，原累计上限 CNY1.00 不重置；没有部署、暂存或提交。


### Main 停止与真实原生终态签名上报（2026-10-17）

本节更新前节“Main 尚未自动调用生命周期合同”的实现状态。生产 TaskService 现在将员工停止与实际原生终态接入 `DESKTOP_GENERATION_LIFECYCLE_V1`；Main 私有 owner 文件先原子保存完整意图、原准备/任务/代次/thread/turn、会话及实例，再获取挑战与签名。同一代次同一动作只能保留一个原操作，所有控制编号共享本地唯一命名空间。原回执不可替换；较早的准备/清理快照不能擦除并发保存的生命周期记录。

员工停止在原停止意图保存后立即撤销本地确认和凭据使用能力，不等待远程上报或原生进程退出。已知准备且当前登记业务实例可用时立即尝试 STOP；签名、网络或来源不可用时保留未确认，不能宣称服务器封禁成功。停止时仍在返回的原准备回执也会保留，原工作流结束后对它封禁，不能继续 ISSUE/CLAIM 或启动新 turn。上报失败不阻止原清理操作；重复停止、窗口刷新或登录恢复均不重新签名，也不换号补执行。

只有生产原生执行路径已经保存实际 `COMPLETED/FAILED/INTERRUPTED` 及实际 turn ID，原会话/实例仍有效时才创建 `NATIVE_TERMINAL`；本地中断、进程丢失或缺少结果仍为 UNKNOWN，不补造终态。当前合法永久所有者可以 GET 已保存的原操作，核对未收到的回执；丢失签名 POST 响应后也只 GET 原操作，没有自动重签或正文重发。所有生命周期 API 与持久元数据均属于 Main，不新增 Renderer 原始控制/签名入口或私钥出口。

首期继续按用户确认的 `TRUSTED_MAIN_V1` 和现有账号、会话、永久任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用。独立设备/进程证明与客户端系统服务延期，`runtimeQualified=false`、`processGeneration=null`；Main 签名不能视为独立进程证明。回执的代次封禁和 MAIN_REPORT 结果不能证明任务闭合、Provider 停止或费用结算；相关状态仍为 UNCONFIRMED/UNKNOWN，不释放未决占用或开放新代次。

本轮桌面原生验证使用明确的本地业务权威和 TLS 网关/Provider 夹具，不能等同于生产 Java/PG、LiteLLM 企业授权或受限业务 Key 同次正向全链验收。Java 后端逻辑与 V056 未在本轮改动，先前真实 PG 结果保留各自范围；任务权威闭合、跨代次续聊、工作区/审批、正式企业 CNY/预算及 AT-PIPE/AT-BUNDLE 发布验收仍开放。A11 继续延期；认证异常中断，不修改 Codex core/app-server/rollout-trace、固定 LiteLLM 参考或企业授权校验。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置，无部署、暂存或提交。

命令、具体验证结果、失败修复与证据边界见[Main 生命周期接线报告](../../management/testing/results/litellm-native-main-lifecycle-20261017.json)。


### 真实 Main/Java 停止及丢失回执联验（2026-10-17）

生产员工界面在真实受限 Key 签发被固定 LiteLLM 企业 Tags 授权检查拒绝后，请求停止同一原调用。Main 使用真实登记私钥与加密 owner 中的原准备/任务/代次/thread，经过生产 Java 生命周期控制器、签名核验与实际 PostgreSQL 事务保存 STOP 封禁。测试在获取停止挑战前撤回模型授权，确认当前合法永久所有者仍可收紧旧执行权限，并继续原凭据撤销。

本轮测试传输层故意隐藏一次已提交的成功回执；Main 只 GET 同一生命周期操作。员工核对及窗口重载后，原任务、thread、准备、停止、生命周期和清理编号/意图不替换；签名 POST、Key 签发和凭据撤销各一次，没有 CLAIM、新 turn、hold 激活或模型推理。原 ISSUE_UNKNOWN 证据保留，凭据业务撤销为 REVOKED，原生清理仍为 PENDING；原 generation 保持 PREPARED，封禁不能视作任务 CLOSED、Provider 已停或费用结算完成。

首期继续采用 TRUSTED_MAIN_V1，独立设备/进程证明及客户端系统服务延期，runtimeQualified=false、processGeneration=null。账户登录传输、主体/模型价格观测及故障注入为明确夹具；Main、Java 控制器/签名/事务、PG/Redis 和固定 LiteLLM 管理 API/企业授权拒绝为真实组件。本轮不证明成功受限 Key 的交付/采用、真实 Main 成功 turn 终态至 Java 的同次链路、正常推理与企业 CNY 预算验收。任务权威闭合、跨代次续聊、工作区/审批及 AT-PIPE/AT-BUNDLE 发布门禁继续开放；A11 延期，不改 Codex core/app-server/rollout-trace、参考源码或授权检查。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。

具体命令、结果、源码及清理证据见[真实停止联验报告](../../management/testing/results/litellm-native-desktop-java-stop-20261017.json)。


### 2026-10-17：真实 Main 原生终态至 Java/PG 联验

本节更新“Main 实际 turn 终态尚未接到 Java/PG”的验证状态。新增显式启用的集成用例：真实员工 UI/preload/Main、OS safeStorage 与固定 Codex 原生进程，使用当前 PG 桌面会话，经真实 Java HTTP 控制器完成公钥注册、任务创建、模型授权查询和代次准备；原生实际终态由 Main 持久保存意图后签名，Java 核验并事务写入挑战消费、原回执、代次封禁与审计。

完成和确认响应丢失场景各产生一次本地 Provider 响应，认证终止场景产生真实 FAILED、无上游发送；错误 turn 场景保持 UNKNOWN，不生成生命周期签名或回执。代理故意丢弃 Java 已提交的生命周期成功响应，Main 仅 GET 原 operation 查回；员工核对与窗口重载不重复挑战、签名或原生请求。

**这仍是限定范围的终态上报联验。** 登录身份/传输、主体与价格观测、bootstrap、凭据签发/交付、TLS 网关 hold/确认/发送及本地 Provider 是明确夹具。真实 Java 原准备凭据保持 ISSUING，无原生指纹、交付记录或物理签发时间；PG 无 hold/activation/attempt，未补造 native turn 激活绑定。已接受结果只记 MAIN_REPORT：代次封禁已记录，task 仍 READY、generation 仍 PREPARED，任务闭合 UNCONFIRMED、Provider 停止与费用结算 UNKNOWN。不能用此结果替代成功受限业务 Key、Main/Java/LiteLLM 同次正常调用或正式企业 CNY 预算验收。

首期继续 TRUSTED_MAIN_V1：依当前账号、会话、永久任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用；独立设备/进程证明和客户端系统服务延期，runtimeQualified=false、processGeneration=null。认证异常中断，不改 Codex core/app-server/rollout-trace、固定 LiteLLM 参考或企业授权校验；A11 延期、AT-PIPE/AT-BUNDLE 门禁保持。任务权威闭合、后续代次、工作区/审批及具备有效企业授权的受限 Key/CNY 预算验收继续开放。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。

本轮不修改生产实现或迁移；具体测试、命令、资源回收和来源限制见[真实终态联验报告](../../management/testing/results/litellm-native-main-java-terminal-20261017.json)。


### 2026-10-17：Main 原连接的纯文本活动核对

首期继续采用 TRUSTED_MAIN_V1，独立设备/进程证明与客户端系统服务延期；Main 签名仅证明已注册业务私钥持有，runtimeQualified=false、processGeneration=null。认证异常中断，Codex core/app-server/rollout-trace 与 LiteLLM 企业授权校验保持。

Main 在原生已知终态返回前，使用原活动连接只读核对原 thread 元数据、完整 turn 分页、后台终端及再次元数据。原生 turn/start 的设置通知仅在模型、Provider、隔离目录、审批 never 与只读/无网络沙箱逐项匹配 Main 本次指定值时接纳，其他设置变化保持未知。当前只接纳原隔离 thread 的唯一 turn、完整纯文本 item、idle 且无选中环境/父线程/分叉的记录；订阅中观察到的 item 必须全部出现在同一完整记录里。工具/命令/MCP/协作者、压缩/回退、额外 turn、缺页、重复/缺失 item、后台终端、失去当前业务资格或核对期间活动变化，均保留活动证据缺失，不生成“空列表即闭合”的结论。

通过核对后，Main 将 `MAIN_NATIVE_TEXT_ACTIVITY_V1` 的原 thread/turn、已知终态、item 计数及仅含 ID/类型的 SHA-256 摘要，与原终态一起原子写入加密 owner journal；不保存原生正文、工具参数/输出或 API Key，也不增加 Renderer 原始 RPC 或模型请求采集链。已存证据不可改写或移除，错误 turn/UNKNOWN 不可晋升；读取失败不重开 turn、不重试推理，原终态仍按实际结果记录。

**此记录仅是后续业务闭合的前置材料。** 目前未提交新的服务端闭合签名/回执，未关闭 PG 代次/计时，未释放未知发送、失败或金额占用，也未开放后续代次。还需将原生命周期回执、实际激活/凭据交付、未决调用与工具冲突一起在服务端核对，再实现明确用户输入触发的下一代次和跨代次累计限额。后台列表为空本身不能证明远端/脱离进程的副作用已停止，Provider 停止及费用结算继续 UNKNOWN。成功受限业务 Key、Main/Java/LiteLLM 同次正常调用、有效企业授权下 CNY 预算，以及工作区/附件/审批和发布门禁仍未验收；A11 延期、AT-PIPE/AT-BUNDLE 门禁保持。

本轮测试、真实原生验证的夹具范围、清理及累计 0 次付费调用 / CNY0.00（原 CNY1.00 上限未重置）见[Main 活动核对报告](../../management/testing/results/litellm-native-main-activity-20261017.json)。


### 2026-10-17：服务端纯文本代次闭合

已实现 V057、业务闭合 challenge/POST/GET 和原子不可变回执，按原 preparation、已接受原生终态、交付领取、真实激活及发送来源核验后，才能冻结原 OPEN 计时并关闭 task/generation、增加版本。失败、未知和费用占用继续累计；UNKNOWN 计时保持保守。当前验证使用实际 Java/PG 与明确的 Main 活动元数据夹具，不能当作 Main 或 LiteLLM 同次调用验收。

下一步先让 Main 从加密 owner journal 的原终态及活动证据产生唯一闭合意图、签名并只读恢复原回执；不得在超时后重签、重开 turn 或自动新建闭合操作。随后做显式用户输入的新代次和跨代次累计限制。工作区/附件/工具审批、发布门禁、真实受限 Key 正向链路及有效企业授权下 CNY 验收仍待完成。独立证明延期，首期 TRUSTED_MAIN_V1 和认证异常即中断的决策不变。

范围和验证见 [服务端闭合报告](../../management/testing/results/litellm-native-generation-closure-20261017.json)。


### 2026-10-17：Main 闭合与只读恢复接入

Main 已把原已知终态、完整纯文本活动、接受的生命周期回执和当前原任务版本绑定为唯一闭合意图，签名前写入加密 journal。提交不明/拒绝只查原操作，刷新、重启、新正常会话和生命周期 GET 恢复均不创建新的闭合或模型调用；不可变拒绝和旧数据更新保护已覆盖。界面分别显示原生结果、任务闭合和费用未知。

真实 Electron/原生进程使用显式闭合权威夹具；真实 Main/Java/PG 场景中，缺实际发送/激活的夹具 Key 仍必须拒绝闭合并保持计时，不计真实业务 Key 全链成功。下一步完成该真实成功链路、显式后续代次及累计限制；工作区/附件/工具审批、AT-PIPE/AT-BUNDLE 和有效授权下 CNY 验收仍待完成。详见 [接入与验证报告](../../management/testing/results/litellm-native-main-closure-20261017.json)。

### 2026-10-17 增量：后续代次原子准备与累计限制

原 generation challenge/POST/operation GET 已扩展到同一任务的第 N+1 代：必须由新的显式业务意图绑定当前版本、上一代及原 thread，重新核验当前会话/业务实例和模型价格目录；上一代及所有先前代次须有 ACCEPTED 闭合、固定计时和已核清的冲突发送。V058 保存前代闭合 operation，原子推进指针和任务版本，并新建绑定、租约与凭据意图。首代协议保持兼容，PREPARED 仍不等于执行许可。

原冻结调用次数、连续失败/未核清调用和累计活动时长跨代保留；新登录或新部署配置不能清零或替换。UNKNOWN 调用仍占用保守限额；历史 CLOSED 计时不继续增长，也不能改写。新代次不得复用原 native turn，重复签名不得二次准备，读取原回执没有执行副作用。当前仅支持 REUSE 未污染纯文本 thread，CLEAN/工具恢复另行完成。

本轮验证覆盖真实 PG 的连续准备/激活/闭合、并发唯一胜出、权限撤销、原拒绝回执、事务回滚、签名重放、旧凭据/turn 拒绝和 V058 迁移回滚；原生 Key/模型价格/活动来源仍为明确夹具。Main 已支持后续准备回执的严格代次与前代闭合字段校验；**尚未接入员工后续输入、Main 多代 owner/凭据通道及同次原生续聊流程**，不得将本阶段记为跨代聊天验收完成。真实业务 Key 成功全链、工作区/附件/审批、发布门禁及有效授权下 CNY 预算仍待完成；独立证明延期、不修改 Codex core/授权检查、A11 延期和原累计 CNY1.00 上限不变。详细结果见 [验证报告](../../management/testing/results/litellm-native-generation-continuation-20261017.json)。

### 2026-10-17 增量：Main 后续输入的原子记录与本轮认证范围

已增加同一永久任务下的 append-only 追问记录和专用原子追加、bootstrap 意图/配置保存入口。追加须逐轮引用原 ACCEPTED 闭合及其版本，不允许跳代、未决闭合、任务停止后的新输入或工作流编号交叉复用。原始工作流、task/thread 和创建配置保持；旧快照合并时保留较新的追问和配置。后续准备及 ISSUE/CLAIM/turn 严格关联本轮，独立 binding/credential/delivery/lease；turn 按对应准备选择本轮认证配置。

当前只完成 Main owner/store 合同，尚未开放后续轮次生产编排或员工追问。接下来使用新配置建立独立凭据通道与原生进程缓存、恢复原 thread 并核对全部已闭合纯文本历史，再接 TaskService 和员工界面；禁止用 401 强制刷新、重新创建任务或依赖读取回执自动推进。随后仍须完成真实受限业务 Key 同次成功链、诊断/激活/退役/页面、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE 及有效企业授权下 CNY 预算验收。独立证明与 A11 延期不计本期剩余；本轮零付费调用，不改 Codex core、企业授权或原累计费用上限。见 [验证记录](../../management/testing/results/litellm-native-chat-continuation-owner-20261017.json)。

### 2026-10-17 增量：续聊前完整历史的持久化基线

已补上原 V1 digest 无法仅凭 itemCount/observedItemCount 复核的问题：实时终态保留生成摘要的编号/类型和实际观察列表，随活动回执原子持久化，schema 精确复算摘要，禁止后续修改或旧终态补造。新增最多 64 轮的完整原历史核对；实时后续活动可在 63 轮原快照上追加当前轮，仍只接受已观察的本轮终态，不接受额外轮次、工具、分页、历史身份变化、失效上下文或读失败重试。此元数据不含正文，不扩大现有正文归档范围。

下一步从 owner 的原 ACCEPTED 闭合链选取这些快照，关闭旧进程/缓存，以新 bootstrap/凭据通道在原不可变布局上恢复同一 thread；随后接 TaskService 的逐轮操作和员工追问入口。旧记录缺快照时不得靠后读推断原观察列表。当前没有新增 thread/resume 或第二轮自动执行，真实第二轮仍待验证。真实业务受限 Key 同次成功、管理诊断/激活/退役/页面、工作区/附件/工具审批、发布门禁及有效企业授权下 CNY 预算仍开放；独立证明和 A11 延期不计本期剩余。本轮零付费调用，原 CNY1.00 累计上限保持。见 [验证报告](../../management/testing/results/litellm-native-text-history-20261017.json)。

### 2026-10-17 增量：同一原 thread 的真实三轮恢复

原生执行层已补齐后续显式恢复：原私有目录/配置复用，新 bootstrap、凭据通道及原生进程/cache 逐轮新建；旧实时和冷读连接先退出，同目录恢复串行，读入口绝不触发 resume/turn。新恢复只发一次 RPC，精确核对原 ID/settings、固定原目录 local 环境和全部原闭合历史；拒绝失效授权、额外活动、缺失/篡改历史及未知回执。每缓存一次 turn 尝试，不能通过 401 或重复方法调用继续使用旧缓存。

独立原生集成验证已实际完成同 thread 三轮（含 registry 重启及冷读），不再只依赖多轮单元夹具；原问题的本地 TLS CA/服务器证书链和恢复后 local 环境差异已定位并修正，TLS 校验保持。最终验收不包含临时只观察元数据的诊断包装。

下一步接 TaskService：追加新 workflow 前预检完整 journal 容量，从每个原 ACCEPTED 闭合选择原快照；按本轮 bootstrap/准备/ISSUE/CLAIM/turn 执行，持久化真实轮次，停止时关闭全部轮次资源；随后补显式追问 IPC/schema/preload/UI 和多轮消息呈现。**员工续聊入口仍未开放，业务多轮尚未验收。** 真实业务受限 Key 同次成功、诊断/激活/退役/页面、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE 和有效企业授权下 CNY 预算仍开放。独立证明和 A11 延期不计首期剩余，累计付费仍为 0 次/CNY0.00、原 CNY1.00 上限不重置。见 [验证报告](../../management/testing/results/litellm-native-thread-resume-20261017.json)。

### 2026-10-17 增量：TaskService 多轮业务编排

Main 已按每个 workflow 选择本轮 bootstrap、准备、签发、领取及实际 turn，并从永久 journal 的完整 ACCEPTED 链选择原活动快照恢复同一原 thread。只有显式新输入才能追加，旧请求重放或只读查看不能创建新调用；不确定结果保留原操作，禁止自动重试或换新 ID。当前服务端任务必须仍 CLOSED 且版本精确等于原前驱闭合回执，才能发后续准备。并发同前驱唯一胜出，STOP 关闭全部轮次资源且禁止再追加。

本阶段补充 count 上限预检（全部操作数组与 64 轮原历史）；原 4MiB 索引上限在每次原子保存时继续拒绝超限，不宣称已为未来所有元数据预留字节。实际 Main/固定原生三轮联验通过：单任务/thread、三枚不同夹具 Key、三次准备/领取/暂扣确认/闭合、历史保留、旧进程退出和重复请求零新副作用。原生、Main 类和签名为真实实现；业务权威/Provider/codec 是明确夹具，不能拼接为真实 Java/LiteLLM 业务 Key 全链成功。

下一步接显式追问 shared schema、preload、Main IPC 白名单与员工多轮消息呈现；**员工续聊入口仍未开放**。随后仍有真实受限业务 Key 同次成功、诊断/激活/退役/页面、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE 及有效企业授权下 CNY 预算验收。首期 TRUSTED_MAIN_V1，独立证明与 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、参考源码或授权检查。累计付费 0 次/CNY0.00、原 CNY1.00 上限不重置。见 [阶段报告](../../management/testing/results/litellm-native-chat-taskservice-20261017.json)。

### 2026-10-17 增量：员工多轮入口接线

员工 shared/preload/Main IPC 现已接入显式追问与按永久任务查询原轮次历史；Renderer 逐轮使用原消息解析器，只有 CLOSED 且无停止/未知提交时才允许主动追加。未确认回复冻结原输入与编号，只核对/恢复原请求，不发第二次；后台仍按每轮原配置、准备、Key 和 turn 编排。原任务与原生会话不会因 UI 刷新重建。64 轮及 Main journal 数组/字节边界继续执行；不承诺跨 Main 重启的 RAM 正文可回放。

本阶段以真实 Electron preload/IPC、OS safeStorage、生产 Main/native host/helper 和固定原生进程验证员工三轮及丢 admission 回执恢复；账号、业务权威、HTTPS 网关/Provider 为明确夹具。员工多轮入口已接通，工作区/附件/审批仍未接入。

下一步优先真实受限业务 Key 同次 Main/Java/native/LiteLLM 正向及权威闭合，随后诊断/激活/退役/管理页面、工作区与工具审批、AT-PIPE/AT-BUNDLE、有效企业授权下 EB01–EB06/T13。首期 TRUSTED_MAIN_V1，独立证明与 A11 延期；认证异常中断，不修改受保护 Codex core/app-server/rollout-trace 或授权检查，付费累计 0 次/CNY0.00、原 CNY1.00 上限不重置。见 [验证报告](../../management/testing/results/litellm-native-chat-followup-20261017.json)。

### 2026-10-17 原生模型精确删除接口合同

`NativeModelApiAdapter` 补齐原 deployment 的删除边界：发送前核对原服务端不可变映射、命令/操作、凭据、端点与成本参数，单次 `POST /model/delete` 仅带原 deployment UUID；只有包含该原 ID 的固定源码成功回执才记删除 ACK。回执丢失后只允许定向只读核验，传输层不自动重发。

删除 ACK 与 `PROCESS_LOCAL` 可见性分别记录。固定版本定向 GET 的规范 400 同时可能表示原部署不存在或被原生回调隐藏，因此只记 `NOT_VISIBLE`，不证明数据库删除、全部服务静止、Provider 完成或退役成功。401/403、任意 400/404、空列表、错误 ID/配置漂移均保留 UNKNOWN。

本轮 86 项检查通过，含模型适配器 19 项（新增 7 项真实 TLS 故障/身份用例）、固定目标运行时实际 HTTP/PG 同路由双部署精确删除及另一部署实际有效成本保留，以及凭据/成本/模型注册/退役迁移回归。运行时为 core 1.106.0 / enterprise 0.1.76、固定提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`，带已披露 `daswork-router-cost-replay-v1`；安装清单/Rust 探针与无企业授权 Organization 403 继续通过。合成凭据/价格，不调用 Provider；本轮测试容器、卷和网络均核对回收。

本轮只完成底层适配器与真实接口合同，尚未接入生产删除工作流。持久一次删除占用、全部现行/候选/在途引用排空、发送者静止、原生退役 worker/页面及 T11 继续开放，不放宽现有退役阻断。随后仍有真实受限业务 Key 同次成功与权威闭合、诊断/激活/管理页面、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE、有效授权 EB01–EB06/T13。独立证明与 A11 延期；认证异常中断，受保护 Codex 和原授权检查保持；累计付费仍为 0 次/CNY0.00，原 CNY1.00 上限不重置。见 [验证报告](../../management/testing/results/litellm-native-model-delete-20261017.json)。

### 2026-10-17 原生模型退役引用与准入并发保护

V059 保留原有全部退役依赖及 `NATIVE_MODEL_*UNVERIFIED/UNRECONCILED` 阻断，补入原模型创建意图、原生请求 hold、发送后结果未知占用、未清理的一次 Key 交付和未闭合的原生代次计时。创建已占用发送后，租约过期、操作取消或本进程查询均不证明发送者静止；原始 ACK 可以保留，但不证明删除或业务采用。HTTP 结束及业务代次闭合仍保留 `NATIVE_CALL_RESULT_UNRECONCILED` 与累计调用占用。准备/激活历史不改写。

新增 Key 意图/首次签发、Key 领取与交付、hold 创建/确认/发送及准备/激活，和退役操作在现有企业/控制根锁串行；提交时再核对仍存续的权限，阻止同一事务先取得新权限再登记退役。原调用转 UNKNOWN/完成、交付失效及迟到原始 ACK 仍可记录。新准入显式要求 READ COMMITTED，与既有任务调用限额源合同一致，拒绝无法刷新竞争退役快照的隔离级别。影响预览按任务/凭据类型呈现新增引用。

本轮当前源码 70 项真实 PostgreSQL 检查通过，含直接 SQL 退役与等待请求互斥、同事务回滚、迟到 ACK、真实发送期限到期后未知保留、关闭 turn 后费用/结果仍未知、历史旧模型正常排空退役、V058→V059 重复升级及 DDL 失败完整回滚。首轮两处断言范围/异常包装问题已修正并复验，详见 [验证报告](../../management/testing/results/litellm-native-retirement-references-20261017.json)。本轮无 LiteLLM/Provider 调用，无生产部署或迁移。

本阶段没有放行原生物理删除：活动退役操作仅为临时准入阻断，取消/终态不能替代未来 DELETE 开始后的持久一次发送占用。下一步继续不可变删除意图、创建发送者静止及全部原生服务集合的引用排空，再接退役 worker/页面与 T11。真实受限 Key 同次成功/权威闭合、诊断/激活/管理页面、工作区/附件/审批、AT-PIPE/AT-BUNDLE、有效企业授权下 CNY 预算验收均保持开放。首期 TRUSTED_MAIN_V1，独立证明与 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、参考源码或授权检查。累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。

### 2026-10-17 原生退役原始目标与持久删除占用

V060 增加原生退役原操作的不可变删除占用及逐部署目标，保留原 CREATE operation/command、deployment UUID、完整服务端规格摘要与成本摘要。必须覆盖同映射的全部原生价格部署；缺原创建来源、未取消的未发送意图或已占用但无原始 ACK 的创建均拒绝，取消/工作者租约过期不补造发送者静止。原始 ACK 和 CANCELLED_NOT_SENT 分开记录；现有业务执行/费用引用均须已排空。

占用及全部目标与原命令回执同事务提交，遗漏目标或任一失败整体回滚。占用一旦提交，新引用永久关闭；取消和操作终态不能恢复旧映射或创建替代删除占用。后续恢复只能沿用原操作和原目标。当前内部 repository 没有公开调用方；通用 operation 服务仍不接受没有已实现 handler 的原生退役。本轮不新增 DELETE 发送阶段、发送占用、worker、页面或退役成功事实。

当前 93 项真实 PostgreSQL 检查通过，覆盖多部署原身份、创建未知/迟到 ACK、未发送取消、遗漏目标、事务回滚、真实根锁等待、旧快照 SQLSTATE 40001、控制版本回滚、不可变来源、取消后永久封锁、READ COMMITTED 及 V059→V060 重复升级/末尾 DDL 故障完整回滚，详见 [验证报告](../../management/testing/results/litellm-native-retirement-intent-20261017.json)。原生 API/ACK 为明确 mock，退役 operation 为显式 SQL 夹具；不算真实业务 Key、实际 LiteLLM 删除或企业预算验收。本轮无 LiteLLM/Provider 调用，测试资源均核对回收。

下一步继续逐目标一次 DELETE 发送占用、原回执/只读恢复与可信现行原生服务集合、创建发送者及全部在途排空证据，再接生产退役 worker/页面及 T11。当前删除占用不是物理删除许可；原有 NATIVE_MODEL_*UNVERIFIED/UNRECONCILED 阻断保持。真实受限 Key 同次成功/权威闭合、诊断/激活/管理页面、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE 和有效企业授权下 CNY 验收继续开放。TRUSTED_MAIN_V1、独立证明/A11 延期、认证异常中断及受保护 Codex/参考源码/授权检查保持，累计付费仍 0 次/CNY0.00，原 CNY1.00 上限不变。

### 2026-10-17 原生逐目标一次删除记录与只读恢复

V061 与内部 NativeModelDeletionRepository 为每个原退役目标保留唯一、不可重置的发送记录，绑定原 CREATE 规格与部署身份。发送记录禁止嵌入未提交业务事务，独立提交成功后才返回 token，提交失败整体回滚。首次记录核对当前业务会话、模型版本、原创建 ACK、原操作/工作者/租约/fence/version 及原始或显式恢复授权；取消、进程重启、租约回收和查询缺失均不能再次取得机会。取消前尚未发送创建的目标不产生 DELETE 记录或伪造缺失事实。

原删除发送者的匹配 ACK 在取消、撤权及租约失效后仍可幂等保留。NativeModelDeletionRecovery 在业务事务外仅调用原目标 GET，取消/撤权后仍可保留查询事实；通道缺失、身份漂移及读取失败记 UNKNOWN。PROCESS_LOCAL 的 PRESENT/NOT_VISIBLE/UNKNOWN 观察独立追加，不能生成 ACK、覆盖历史、恢复发送机会或授退役成功。没有公开调用方、原生发送阶段或退役 worker；业务门禁与 NATIVE_MODEL_*UNVERIFIED 阻断不变。生产发送者仍必须先取得可信现行服务集合、创建发送者静止和全部执行/费用排空证据，再取得一次记录并调用 DELETE。记录自身不是物理删除许可。

本轮 99 项真实 PostgreSQL 回归通过，覆盖原始目标、多部署隔离、真实并发唯一占用、崩溃前占用/租约回收、伪造恢复授权拒绝、事务回滚、迟到 ACK、不可变历史、本机不可见不能算删除，以及 V060→V061 重复升级/末尾 DDL 故障整体回滚；详见 [验证报告](../../management/testing/results/litellm-native-delete-claim-20261017.json)。原生创建 API、删除 ACK/观察为明确合成夹具，退役 operation 为显式 SQL 夹具，未运行实际 DELETE 或 Provider。测试容器核对回收，无生产部署/迁移。

下一步接可信当前原生服务集合与排空来源，再接原生退役公开命令/worker/管理页面与 T11。真实受限业务 Key 同次成功/权威闭合、诊断/激活/页面、工作区/附件/审批、AT-PIPE/AT-BUNDLE、有效企业授权下 CNY 验收继续开放。首期 TRUSTED_MAIN_V1，独立证明和 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、固定参考或企业授权检查。累计付费仍 0 次/CNY0.00、原 CNY1.00 上限保持。

### 2026-10-17 原生进程停流与本进程处理器来源

可选 ASGI 入口新增 ProcessIngress/ProcessControl。推理只保留已接业务控制的 POST `/responses`、`/v1/responses`；其余推理/后台查询/文件/批处理/WS 入口在原生路由前关闭，管理接口只放行固定适配合同与已有撤权/到期合同，仍由原生执行认证、预算与企业授权。Responses `background` 在业务观察前及 deployment 发送前拒绝，避免 HTTP 返回被当成后台模型任务完成。

原生配置和回调启动完成后，进程以实际 master Key 的私有摘要控制自有 observe/quiesce 接口，不增加普通 Main/Renderer 调用入口。观察绑定新 requestId，停流绑定原 processId/quiesceId；每个实际进程的身份独立，fork 继承拒绝，重启后旧回执失效。停流单向关闭新推理和创建，读取/撤销/删除维护仍可使用原生接口；原生处理器从进入直至 ASGI 返回计数，流结束后的被等待清理也计入。取消、异常及未完整返回保留不确定项，后续成功或查询不能抹除。控制信封限 1024 字节、32 分块和 2 秒正文期限。

NativeProcessApiAdapter 复用现有固定证书 HTTPS 管理通道，严格校验 challenge、原进程、原停流意图、scope 和计数；不重发丢回执写入，没有恢复接流操作。调用方仍须先持久保存原停流意图；本轮没有退役 worker 使用它。本机 handlerDrained 不证明完整服务集合、Provider 已结束、后台缓存/计费任务完成、账务结清或模型已删除；旧 NATIVE_MODEL_*UNVERIFIED 阻断不变。

最终镜像 sha256:aa95a5b2b5836e4f2dad6b90ee55bd9d0198803f0b7e978d7c410a647f11e1b0 内 68 项 Python 检查、60 项 Java 适配器回归和 10 项真实 native 联验通过；联验包括新 HTTPS 停流/重启，以及原有 Key 删除/到期/封禁/事务回滚、首请求确认/流式/丢回执/撤权/Provider 401。实际固定 runtime 清单和全部七个策略模块摘要均核验。新进程 HTTPS 用例无 DB/Provider；原有联验的业务主体、价格、Key 交付与 Main 准备仍含明确夹具，本地上游为合成响应，不算真实受限业务 Key 同次成功或企业预算验收。失败修复、资源回收与来源边界见 [验证报告](../../management/testing/results/litellm-native-process-quiescence-20261017.json)。

下一步接可信运维实例清单、逐实例原停流意图及替换实例处理，再合并原创建发送者、执行和费用来源；随后接生产退役命令/worker/页面。四组剩余目标不缩减，独立客户端证明服务与 A11 仍延期；未部署、未执行生产迁移或模型 DELETE、未暂存/提交；累计付费仍为 0 次/CNY0.00，原 CNY1.00 上限保持。

### 2026-10-17 原进程停流的持久记录与重启恢复

V062 与 NativeProcessQuiescenceRepository 在独立事务提交后才返回一次发送机会，永久绑定原进程、原 HTTPS/pin 通道和原停流意图；同进程不能通过换地址/证书另建意图。ACK、后续观察和 UNKNOWN 分别追加且不可改写，直接 SQL 同样核验原进程/原意图、非负计数及本进程排空算式。业务外层事务、提交失败都不能取得发送机会。

内部 NativeProcessQuiescenceService 先核对预期原进程，再保存意图，只发送一次。回执丢失、后端重启或“已提交但尚未发送”恢复后均只读原进程；即使仍为 ACCEPTING 也不重发。原证书通道改变仅保留 UNKNOWN，同地址重启的新进程也不能被旧意图重新定位或停流。现有可选管理配置只装配内部 bean，构造时不查库或发网络请求；没有公开停流命令、定时调用或退役 worker。

本轮 65 项 Java 单元/TLS/装配检查、16 项真实 PostgreSQL 日志与并发/提交/恢复检查、3 项 V061→V062 重复升级及末尾 DDL 失败回滚、1 项真实固定 LiteLLM HTTPS/PG 停流重启联验通过，共 85 项。实际运行时在同一证书地址启停两次，并核验固定版本、运行清单和七个策略模块；只增加控制端 PG，原生仍为空模型配置、无原生 DB/Provider/业务 Key。丢回执等数据库场景使用明确原生响应 mock；不能据此关闭真实受限 Key 同次正向调用或企业预算验收。初次新测试变量重名的编译失败已保留并修正，最终结果和资源回收见 [验证报告](../../management/testing/results/litellm-native-process-journal-20261017.json)。

该服务在服务端管理网关使用，与已延期的客户端独立证明服务不同。来源仍只覆盖 PROCESS_LOCAL_HANDLERS，不证明完整实例清单、替换实例处置、原创建发送者静止、Provider 结束或费用结清；既有 NATIVE_MODEL_*UNVERIFIED/UNRECONCILED 退役门禁不变。下一步接可信运维实例来源和原创建/执行/费用排空，再接生产退役命令、worker 和管理页面；四组剩余目标继续开放。首期 TRUSTED_MAIN_V1、独立证明/A11 延期及认证异常中断保持，不改 Codex core/app-server/rollout-trace 或企业授权校验；无部署、生产迁移、模型 DELETE、暂存或提交，累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：Main 工作区选择与永久任务绑定

员工首轮可选择本机目录及只读/可写模式，或显式取消。Renderer 只提交 Main 返回的原选择 ID，不能提交目录或在后续轮次换工作区。Main 在选择前后核验当前会话，绑定真实规范目录、device/inode、企业/主体/会话及期限；选择一次消费，取消、重选和会话变更使原编号失效。本地取消不依赖远端可用性。原同 ID 重放必须匹配原选择，先保存加密永久 owner 再产生原生/控制副作用，工作区之后不可追加、删除或改绑。历史/列表只向原归属界面展示目录和模式。

这是工作区接线的首个实现阶段：**当前仍仅支持文本聊天，未开放文件、命令、附件、MCP 或工具审批。** 原生保留私有 cwd、空 environments/dynamicTools 与既有沙箱；目录选择不是执行许可。后续受控工具仍须核验当前业务授权、原目录身份、执行前后治理、单次操作确认及 OS 沙箱，不能直接将目录选择当成全部治理通过。

桌面 lint、类型检查与构建通过。完整单测首轮 3,609 项通过、3 项既有跳过，唯一失败为未改动 Git 文件读取用例超过原 5 秒期限；保留失败日志，随后整个原文件 3 项隔离复验通过，未提高期限。npm test 因首段非零退出未继续的发布合同、参考分析、Codex verifier 三组已分别补跑通过；不将原 npm test 退出码改写为成功。实际联验还发现并修复了企业长页面垂直居中导致顶部按钮进入窗口拖动区的问题；仅已登录工作区改为顶端对齐，最终布局另经 Entry/ChatPanel 测试、lint/types/build 和真实点击验证。完整单测记录对应布局修正前的同一业务源码，未以窄复验改写该首轮失败。真实 Electron/OS safeStorage/固定原生进程分别验证只读、可写绑定下三轮显式文本对话及 reload/只读恢复；OS 目录选择结果、账号和业务权威/HTTPS 网关/Provider/闭合回执是明确夹具，不是实际 Java/LiteLLM 企业正向验收。目录替换、会话切换、取消/一次消费及永久 owner 不可改绑另有当前源码回归。详见 [阶段验证报告](../../management/testing/results/litellm-native-workspace-binding-20261017.json)。

四组剩余目标保持：真实受限 Key 同次成功与权威结果/费用、诊断/激活/退役/管理页面、工作区文件与附件/工具审批/活动核对及 AT-PIPE/AT-BUNDLE、有效企业授权下 CNY 预算/缓存/撤权/清理。独立客户端证明服务与 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、固定参考或授权校验。本轮无部署/生产迁移、暂存或提交；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：固定 AGT 策略适配与当前权威绑定加载基础

W04-1 新增 Main 策略合同、真实固定 AGT 源码逐规则适配、样例校验和加载器。官方提交 5233029078c6d90ed2d9e4bc6875e87e504291dd 的三个源码模块与 MIT 许可原样锁定；选定源码子集并非完整 SDK 安装。严格标量条件和阶段/动作白名单，不开放 YAML、任意表达式、SDK 默认优先级或内存限流准入。产品明确合并 DENY > CONFIRM > WARN > ALLOW，全部命中保留，同级理由稳定排序，确认 TTL 取最短；秘密、未知外发和撤回/未知制品先拒绝。限额只验证形状，部署阈值、累计执行与熔断仍待接入，不使用样例数值当生产配置。

加载器依赖可信业务所有者另行给出的当前身份/会话、授权版本、策略原 ID/版本/摘要/期限；文档自己报摘要不能建立权威。刷新先撤下旧策略，源故障、样例不符、摘要/身份漂移、超时/取消、迟到及同已加载版本改写均失败关闭。计算前后分别核对当前授权，过期不能返回可消费的允许；没有旧策略兜底。内存版本防改写不代表服务端持久不可变发布或跨重启防回滚。

桌面 lint、类型检查、46 项治理检查、完整 npm test、构建及单独打包的真实 Node/Electron 合成策略运行检查通过，初次失败/中断与资源清理均保留在[验证报告](../../management/testing/results/litellm-governance-policy-adapter-20261017.json)。这次 Electron 运行只加载单独打包的实际适配源码，策略/当前权威/部署限额是明确夹具，不是生产主入口、A08 或实际工具联验；完整单测结果按报告列出的真实摘要解释。当前尚未连接 A08 不可变发布/读取/加载反馈、正式页面或 Registry/八阶段执行点；没有开放文件、命令、附件、MCP 或单操作确认票据。详见 [策略合同](enterprise-governance-policy-contract.md)。下一步接真实 A08 当前版本权威和发布校验，再连受控工具及参数绑定确认，必需入口缺口仍阻断生产发布。

四组剩余目标继续保留：受限 Key 同次成功/权威结果和费用、原生诊断/激活/退役及管理页、治理/工作区工具/附件/确认与活动核对和发布门禁、有效企业授权下 CNY 预算/缓存/撤权/清理。TRUSTED_MAIN_V1，独立客户端证明和 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、固定参考或授权校验。本轮无部署、生产迁移、暂存或提交；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：治理草稿、不可变发布与 Desktop 当前目标

W04-1 / A08 后端新增当前 Web 管理员草稿编辑、规则字段校验/实际样例、不可变验证/预览/发布历史和历史复制；复用业务根锁、原命令收据、当前授权、版本、审计及 policyEpoch/outbox 事务。草稿编辑不改动已发布文档和范围，旧版本复制后须重新验证发布。Desktop 当前读取只返回当前会话适用的原策略目标；空集合和资格撤回明确阻断，读取不是执行许可。

完整后端单元测试与选定真实 PostgreSQL/Redis/HTTP 集成检查通过；另运行真实固定 Main/AGT 源码与 Java 产品求值器的 12 文档/108 次结果和摘要一致性检查。详情和夹具边界见 [验证报告](../../management/testing/results/litellm-governance-authoring-20261017.json) 与 [后端合同](enterprise-governance-authoring-contract.md)。分类、目的地、限额、制品、熔断、入口、SDK/打包、客户端盘点八类生产资格投影尚未连接，公开 API 因此真实阻断发布；正向测试使用显式测试投影，没有生产默认通过或浏览器证明字段。员工数与客户端数分开返回，缺真实客户端盘点时后者为 null。

该增量未完成正式 A08 模板族/页面、Main 所有目标加载与生效反馈、实际文件/命令/附件/Registry 八阶段、操作/参数/授权绑定一次确认、累计限制、OS 隔离及 AT-PIPE/AT-BUNDLE。下一步连接真实 D04/D06 等投影和 Main 当前目标加载/反馈，再完成管理页面和受控工具执行。原四组目标保留：受限 Key 同次成功/权威费用，诊断/激活/退役管理闭环，治理与工具/确认/活动及发布门禁，有效企业授权下固定版本 CNY 预算/缓存/撤权/清理。独立客户端服务与独立证明继续延期，首期 TRUSTED_MAIN_V1；认证异常中断、不改 Codex core。无部署、生产迁移、暂存或提交，无授权绕过；累计付费 0 次/CNY0.00，原 CNY1.00 上限不变。


### 2026-10-17：Main 完整当前策略集合加载

Main 主入口已接已认证的固定当前目标接口、真实会话生命周期和退出清理；全部适用目标须经固定 AGT 加载器成功后整体可用，按原策略身份稳定合并裁决。刷新先撤下旧集合，失败/取消/过期/会话切换/迟到均关闭可用状态。15 秒轮询与最多 30 秒权威只支持读取，操作时的当前业务授权仍需执行所有者核验。

桌面 lint/typecheck、构建、隔离实际 Node/Electron 和本地真实 HTTP 验证通过。默认 npm test 出现两个未改动用例失败后主动中断、退出 143；随后按仓库现有 worker 方案将全部单元项目、本地 Git 集成文件及原 test 后续检查分进程补验通过，未修改测试期限、断言、重试或跳过。完整记录见 [验证报告](../../management/testing/results/litellm-governance-current-loading-20261017.json) 和 [合同增量](enterprise-governance-policy-contract.md)，首轮非零不改写为成功。运行检查的账号/策略/限额/资格与服务端权威为明确夹具；未启动完整生产 UI/Java。八类资格生产来源仍为 0/8，发布保持真实阻断。

下一步完成服务端实际加载反馈，再接真实资格投影、A08 页面与实际工具/附件、操作确认、累计限制、OS 隔离和活动核对。原四组目标及 AT-PIPE/AT-BUNDLE 保留；受限 Key 同次权威成功/费用、原生管理闭环和有效授权下固定版本 CNY 预算验收均未完成。TRUSTED_MAIN_V1，独立客户端证明及 A11 延期，认证异常中断且不改 Codex core/app-server/rollout-trace。无部署、生产迁移、暂存、提交或授权绕过；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


## 2026-10-17 Main 加载反馈持久化增量

实际 Main 加载状态已接入原登记实例的专用 Ed25519 签名，上报固定 Desktop 接口；服务端复核当前来源/账号/实例/版本/完整目标和资格，按实例保存最新状态，用递增序列拒绝旧报告覆盖。当前 Web AI 管理员可查询原报告、原收据、当前目标和失效原因；完整客户端盘点覆盖标为 UNKNOWN，不把登记数称为在线/安装总量。该增量替代上文“尚无实际加载反馈持久化”的历史状态，但正式页面、完整盘点和执行控制闭环仍待完成。

合同见 [加载反馈合同](enterprise-governance-load-feedback-contract.md)，验证及未完成项见 [本轮报告](../../management/testing/results/litellm-governance-load-feedback-20261017.json)。反馈不授予执行权限，不证明原生进程或完整发布包；首期 TRUSTED_MAIN_V1、独立证明延期、生产资格来源 0/8 和相关发布阻断保持不变。


## 2026-10-17：固定服务器 Compose 容器盘点增量

已交付独立只读运维采集器：严格 fleet 原字节摘要/有效期/版本声明校验、context 与 Engine ID 核对、包含停止容器的双范围发现、采集前后竞态核对及两次原快照比较。旧新容器完整 ID 保留，无法观察不改称已删除，新实例不继承旧 ACK；所有输出仍为 CONTAINER_METADATA_ONLY / UNVERIFIED。合同见 [实例盘点采集合同](litellm-compose-fleet-inventory-contract.md)，14 项单元检查和真实本机 Docker 联验见 [报告](../../management/testing/results/litellm-native-compose-fleet-20261017.json)。

这推进原生管理闭环的部署依赖，未完成正式实例源接入。下一步需要真实部署清单和受信采集来源、容器内完整 worker 与连续事件/缺口对账，再与原进程原通道停流、创建发送者、执行及费用未决项相连。实际主机和企业授权尚未提供，不执行生产部署或把测试清单导入生产。完整四组目标、TRUSTED_MAIN_V1、独立证明/A11 延期、认证异常中断与不改 Codex core 的边界保持；没有 Git 暂存/提交或模型调用。


## 2026-10-17：A08 全局策略目录查询

已接完整集合分页前的名称字面/版本精确查询、原适用范围及草稿/当前发布/已替代状态筛选，发布行按原名称/范围返回，直接读取选定历史版本；关闭编辑或历史后保留条件。目录状态不等于实际加载或执行资格。模板筛选仍待完整模板字段接入，不把受限规则条件推测为模板。接口及行为见 [查询合同](enterprise-governance-catalog-query-contract.md)，实际验证及夹具范围见 [报告](../../management/testing/results/litellm-governance-catalog-query-20261017.json)。

完整四组目标继续推进，生产资格仍为 0/8；五类模板、真实资格/运行事实、所有入口工具附件与单操作确认、累计限制、撤权/活动和发布门禁仍需完成。无正式部署、迁移、付费调用或 Git 暂存/提交，TRUSTED_MAIN_V1、独立证明/A11 延期、认证异常中断及不改 Codex core 的边界保持。


## 2026-10-17：D06 实测执行范围来源

新增固定摘要、企业/期限绑定的服务端 D06 文件入口、只读当前范围 API，以及实际动作覆盖/六项范围/并发关系的发布校验。验证、预览、发布和当前文档读取重查来源，配置变化使旧验证失效，到期/收紧不再返回可用文档，历史保持原样。管理端显示测量元数据和适用范围，读取失败/到期保留草稿值并移除旧范围。详见 [D06 合同](enterprise-governance-execution-limits-contract.md) 和 [验证记录](../../management/testing/results/litellm-governance-execution-limits-20261017.json)。

测量引用与摘要的形状合法不证明测量实际执行；未提供生产 D06 文件及原始证据，生产资格仍 0/8。D04 两类、D06 一类已具备来源实现，其余五类缺失；五类完整模板/模板筛选及真实工具、跨代次累计、依赖熔断、一次确认、即时撤权/活动和发布门禁仍未完成。完整四组目标保持，不将本次配置校验当成运行时执行验收。没有部署、生产迁移、付费调用或 Git 暂存/提交，TRUSTED_MAIN_V1、独立证明/A11 延期及认证异常中断、不改 Codex core 的边界不变。


## 2026-10-17：原生在途请求受任务累计时长限制

原生业务 Authority 从原任务冻结限额、当前 OPEN 计时和全部已闭合代次的 PG 原时长计算稳定截止，写入既有 hold owner；与原权限期限取较早值。网关在实际 ASGI 生命周期绑定该截止，领取发送许可后不能延长；到期取消 Router/Provider HTTP 并终止后续输出。原暂扣确认期限和最终发送业务重验保持，未知发送不重试、不释放调用占用、不自动闭合代次。实现与验证范围见 [本轮记录](../../management/testing/results/litellm-native-active-deadline-20261017.json)。

该增量约束已有 text-only 原生请求；不等于完整 A08 运行控制、真实工具/附件执行、无 HTTP 期间主动任务终止、Provider 计算停止或费用结清。四组剩余目标和生产资格 0/8 保持，仍缺正式实例/worker 来源和有效授权下受限 Key/CNY 预算验收。TRUSTED_MAIN_V1、独立客户端证明与 A11 延期、认证异常中断及不改 Codex core 的边界不变；无生产部署、迁移、Git 暂存/提交或付费调用，累计 0 次/CNY0.00，原 CNY1.00 上限保持。


## 2026-10-18：Compose 节点绑定与只读采集

已接固定位置的 `host.json` 严格加载，节点身份与企业/环境/清单修订及字节摘要绑定；`validate-host` 不访问 Docker，`observe-host` 仅采集选定节点并核对实际 Engine ID。单节点快照保留完整清单和独立 kind/scope，与完整清单快照或其他主机混比时拒绝；重启/替换保留原身份，不继承原 ACK。另修复 Python 3.9 的 Docker 纳秒时间戳解析，原证据字符串保留。字段、运行命令见 [合同](litellm-compose-fleet-inventory-contract.md#节点配置与单节点采集)，实际检查及夹具边界见 [本轮记录](../../management/testing/results/litellm-native-compose-host-20261018.json)。

完整四组目标和生产资格 0/8 继续保留。正式主机清单、可信采集/后端来源、全部原生 worker、连续事件及原进程/原通道停流，原模型创建、执行、Provider 与费用未决项仍未闭环；五类 A08 完整模板、真实工具/附件/单操作确认/累计限制/撤权活动及 AT-PIPE/AT-BUNDLE、有效授权下受限 Key/CNY 验收继续推进。首期 TRUSTED_MAIN_V1、独立客户端证明和 A11 延期、认证异常中断且不改 Codex core 的边界不变。本轮无正式部署、生产迁移、Git 暂存/提交或付费调用，累计 0 次/CNY0.00，原 CNY1.00 上限不变。


## 2026-10-18：Main 在无 HTTP 请求时执行任务截止

Main 在每次实际 `turn/start` 前，通过只读 `GET /desktop/ai/tasks/{id}/execution-deadline` 核对当前原代次截止。Java 使用原 PG 冻结限额、当前 OPEN 计时及全部 CLOSED 代次时长，继续与原会话、持有证明及原准备业务期限取较早值；新会话不能接管旧代次，UNKNOWN、已结束、缺失或已耗尽的来源不返回新期限。查询不改变任务/代次/Key，不取得发送资格。

观察采用 `DESKTOP_TASK_EXECUTION_DEADLINE_V1`：`schemaVersion`、`taskId`、`taskVersion`、`generation`、`preparationOperationId`、`nativeThreadId`、`enterpriseId`、`sessionRef`、`executionInstanceId`、`observedAt`、`expiresAt`、`executionAuthorized=false`、`runtimeQualified=false`。UUID、十进制 int64 字符串、时间及未知字段均按严格 schema 检查。Main 保留服务端原时间，在本机以“请求开始时间 + 服务端剩余时长”和服务端绝对截止取较早值，计入整段请求往返；再与原本地权限期限取最早值，持久化原 turn intent。观察只会缩短既有权限。

Main 为原 turn 持有独立计时器，同时约束单调计时及墙钟；即使尚无原生 turn ID、尚无 HTTP 请求或正在等待暂扣查询，到期也先同步撤销本次调用资格，再经既有原生关闭路径停止原连接。计时器在退出时清理，超过 Node 定时器单次范围时分段等待。异步查询返回后仍须当前身份/期限重验，不能迟到补签或重新发送。

本轮不是权威停止/费用结清来源。无法取得原生终态时保留 `UNKNOWN`，不猜造 `INTERRUPTED`，不退还已消费调用、不自动闭合任务时钟、不恢复原 turn 或另起调用。独立客户端服务/设备证明仍延期，不修改 Codex core/app-server；现有企业文本链的 `dynamicTools=[]`、只读工作区和原发布门禁继续保留。实现、验证及未通过的全量检查见 [阶段记录](../../management/testing/results/litellm-native-main-deadline-20261018.json)。


## 2026-10-18：原 turn 截止同时取消控制请求及真实进程验证

Main 将原 turn 的取消信号继续传递到 hold discovery、当前任务读取、凭据元数据复核与原 hold 确认 GET/POST。请求同时受当前登录身份和本轮信号约束；本轮到期不替换或注销整个登录。原已签名 POST 若在回包前取消，仍保留原尝试及确认摘要，不自动重发或使用新操作；后续只能明确读取原 metadata 核对未知结果。

`NativeTurnActivationIT#businessActualMainReportsNativeTerminalToJava` 的同次 Main/Java/PG/固定原生进程联验增加三项隔离故障：TCP 接受后不完成 TLS（HTTP 尚未产生）、已认证 HTTP 不返回也不建立 hold、hold discovery 挂起。测试用独立应用配置在创建新任务时冻结 6 秒限额，读取原 PG clock/服务端 deadline 后按真实时间等待，不改写计时表或注入 Main 时钟。必须在 fixture shutdown 前证实原 PID 与原连接已退出；挂起 discovery 也须在原期限后 4 秒内关闭。该容差只用于观察本机进程关闭，不延长业务权限。

到期仅记录 `UNKNOWN`；不伪造原生终态/活动、生命周期或闭合回执，不补签暂扣、不调用 Provider、不恢复原 turn 或自动继续。真实 Java 必须保持原 `READY/PREPARED` 与 `OPEN` 计时，原冻结期限已消耗，新 deadline 查询拒绝；计时停止、Provider 停算和费用结清仍需要各自权威来源。TLS/HTTP 故障和凭据/网关/Provider 是明确本地夹具，不作为正式 LiteLLM、受限 Key 或企业 CNY 预算验收。验证记录见 [本轮报告](../../management/testing/results/litellm-native-deadline-cancel-20261018.json)。

## 2026-10-18：Compose 观察来源签名与后端接纳

为原运维采集器增加 Ed25519 detached signature，管理后端从两份部署端精确摘要文件加载完整 fleet 与各采集器主机权限。新增原观察 POST、原回执 GET 和当前声明范围 GET；V065 保存原字节/签名/配置身份，禁止更新删除及原时间倒退。一次原编号回放不刷新 300 秒观察期限，当前覆盖保留每个缺失/过期主机；配置轮换须显式同步/重启全部相关后端，历史不改绑。

这只补齐来源接纳和历史保存，不新增退役许可或模型发送。可信配置/签名不证明 Docker 实际机器、原生全部 worker 或费用；当前结论始终 UNVERIFIED，退役依赖视图和 NATIVE_MODEL_* 阻断不变。正式主机/公钥/清单未提供。合同和验证见 [实例盘点采集合同](litellm-compose-fleet-inventory-contract.md)及管理测试 README；真实 Restricted Key 同次结果/费用、诊断/激活/退役管理闭环、完整 A08/工具/附件/确认/限额/撤权/活动与 AT 门禁、有效授权下固定版本 CNY 验收四组目标继续开放。

## 2026-10-18：原实例盘点内部读取投影

在已接纳的签名 Compose 原观察之上，增加服务端内部 `declaredMetadata()`：同一根锁和当前配置下重新核验各采集器的原字节/签名/回执身份，只有全部预期主机都在有效期且观察完整时返回容器元数据及原 captureId。旧配置、过期、缺主机或不可用观察失败关闭。管理端另有只读“实例盘点”页展示脱敏当前状态；内部原元数据不经该页面或公共 API 输出。13 项真实 PostgreSQL/HTTP 定向集成通过。

这一步尚未取得全部原生 worker、连续 Docker 事件、进程通道绑定、原创建发送者静止、Provider 停止或费用结清事实，`retirementConclusion=UNVERIFIED`；既有退役依赖视图和模型 DELETE 门禁不变。继续实现上述来源与原生退役 worker/管理闭环，同时保留真实受限 Key 同次正向、诊断/激活、A08/工具/附件/审批与 AT 门禁，以及有效企业授权下固定版本 CNY 验收。未部署、迁移、暂存或提交，未作付费调用。

### 2026-10-18 原生进程 PID namespace 身份增量

原生 `/daswork/native-process` 回执现在带进程自身 PID namespace 的 `namespacePid`；Java `inspect` 严格解析正整数并将其与原进程 UUID、一次 challenge 一起交给内部调用方。原停流 `observe`/`quiesce` 合同和一次发送占用不变。该字段不是 Docker `State.Pid` 的宿主机 PID，不提供宿主机映射、完整 worker 分母或事件连续性；没有把它写入原停流日志，也不作为退役许可。后续须从受信主机进程来源完成 namespace/容器对应并逐成员隔离直连。模型 DELETE 门禁继续拒绝。

### 2026-10-18 容器进程 namespace 对应与主机盘点

本轮补入私有原生进程回执的 `pidNamespaceInode`，Java `inspect` 严格校验并返回。独立运维 `census-host` 在原清单/节点/快照原字节摘要和当前 Docker Engine 下，双次采样原容器所有进程的宿主 PID、父 PID 与 namespace inode；实际本机 Docker 的 `PIDNS` 与容器内 `/proc/self/ns/pid` 一致，能关联一个进程 namespace。采样差异或来源变更保持问题，不放行。该工具尚未将 namespace 内 PID 映射到宿主 PID，也不能证明所有 ASGI worker 或采样间事件；V059 的原生物理删除阻断保持。

### 2026-10-18 主机进程盘点签名接纳

进程盘点现在使用区别于容器快照的 Ed25519 消息域签名。V066 在后端固定信任、原单节点 V065 签名快照及当前数据库企业身份下保存原始字节与脱敏回执，重复提交不续期；HTTP 只开放 Web AI 管理员提交和回执读取。实际 PostgreSQL/Jetty 定向集成 19 项、采集器单测 29 项通过，含 V065→V066 升级重复运行。源容器与进程双采样关系可复核，但没有独立主机身份、原生 worker 完整分母、namespace PID 到宿主 PID 的同进程映射、连续事件及原进程逐成员通道。原生停流、Provider/费用与退役工作流尚未接入此来源；`retirementConclusion=UNVERIFIED` 和原阻断保持。见 [实例盘点合同](litellm-compose-fleet-inventory-contract.md)。

### 2026-10-18 当前签名进程样本内部投影

`NativeProcessCensusService.currentSamples()` 现可逐主机重验 V066 原签名与 V065 最新单节点来源，在根锁下返回所有当前、稳定的宿主进程样本；缺主机、采样变化、来源被更新、旧配置或过期均拒绝。真实 PostgreSQL/HTTP 定向集成 18 项通过，其中包括这三种失败路径。该数据尚未获得宿主机独立身份、namespace 内 PID 与宿主 PID 的同进程映射、每个 worker 的直连通道及连续事件，不能成为服务集合完整性或停流许可；退役门禁与费用阻断保持。下一步应从受信主机进程来源完成同进程映射，并绑定原生回执、原通道及进程重启代次，再核对创建发送者、Provider 与费用未决项。

### 2026-10-18：声明的逐容器原生管理通道只读观察

可选部署文件 `worker-channels.json` 现在按绝对路径与原字节 SHA-256 固定，列出当前 fleet 的每个容器、HTTPS origin 和证书摘要。内部服务对当前 V067→V066→V065 签名链中的全部声明容器要求单进程、namespace PID 1 拓扑，并要求通道一一覆盖。每个通道两次新 challenge 绑定同一进程，再核对 namespace PID、inode、启动 ticks 和原容器；读后重查整个来源。缺通道、重复、进程变化、额外进程、来源更新均失败关闭。此增量是只读诊断，返回 `UNVERIFIED`，不接入原停流日志、激活或退役。

验证：文件与覆盖单测 5 项、两真实固定证书 HTTPS 端点 1 项、现有原生管理装配 3 项，以及固定不可变 LiteLLM 镜像的真实 HTTP/PostgreSQL 回归 1 项通过。正式服务器未配置逐 worker 通道，当前 TLS origin 仍不能独立证明物理直连，采样间事件、原创建发送者、Provider 与费用排空及有效授权 CNY 验收继续开放。详见 [实例盘点合同](litellm-compose-fleet-inventory-contract.md)。

### 2026-10-18：原生诊断前置只读核对

原生价格详情由管理员显式点击后调用 `GET /enterprise/ai/models/{id}/prices/{priceRevision}/diagnostic-preflight`（`X-Daswork-AI-Contract: LITELLM_NATIVE_V1`）；页面不自动轮询逐容器通道，同步读取的进程挑战限 8 秒预算（单次已发 HTTPS 请求仍受自身 10 秒超时约束），超时则整组失败关闭。AI 管理员读取固定映射、价格和原生成本采样，并在业务事务外挑战部署端声明的全部逐容器进程通道；之后重读原映射和价格，变化即列为阻断。返回配置/成本摘要、声明容器进程数及逐项阻断，固定 `BLOCKED`。该通道观察不证明具体模型已被全部服务采用，也不证明完整服务器集合；签名来源、费用币种和冻结、独立诊断预算、真实 Main/client/app-server 套件与执行器仍须单独验收。现有 POST 检查/激活继续返回未接入，不创建 Key、部署或付费请求。此增量是 T09 的静态前置事实，不是检查报告或资格。

### 2026-10-18：声明进程中的模型 Router 采用核对

诊断前置核对读取 `(modelId, modelRevision, priceRevision)` 对应的原生 deployment ID，并在每条固定证书的逐容器通道上携带新挑战和预期进程 ID 调用 `POST /daswork/native-process:model-adoption`。进程入口仅允许 master 认证，读取固定 core 的实际进程内 Router；要求 DB 模型、未暂停、精确 deployment ID，且该路由的候选列表只有同一条目。响应只返回模型、价格版本及有效成本摘要，不回传 Provider 参数或凭据。Java 把该响应与签名 host PID 来源、同一进程的两次挑战和目录声明逐项关联，读后再次核对来源；任何进程缺失、重启、映射不符或超时都整组失败。

成功时只显示 `CURRENT_DECLARED_MODEL_ADOPTED`，表示当前声明的进程集合已采用此 Router 映射。`NATIVE_FLEET_COMPLETENESS_UNVERIFIED` 和 `NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED` 仍阻断全部服务采用结论；费用币种/冻结、凭据采用、独立诊断预算、套件及执行器继续单独阻断。该只读核对不产生诊断调用、激活或正式资格。

### 2026-10-18：诊断 Key 一次删除占用与只读恢复

V076 为已登记原指纹的诊断 Key 增加不可变删除占用。管理员显式调用 `POST /enterprise/ai/native-model-checks/{operationId}/key:cleanup` 时，先查回精确原别名/元数据与指纹；只有操作已关闭调用权限、取消或原期限届满，才独立提交唯一删除占用并向原生 `/key/delete` 发送一次。响应丢失、同别名不同指纹、原签发 ACK 缺失或重复点击都不再发送删除；后续只用原生 `/key/list` 查回。页面展示删除占用、最近 Key 可见性及清理状态，所有 Key 身份仍由后台核对。

定向 Java 单测 6 项、真实 PostgreSQL 迁移/约束集成 1 项、前端类型与 lint 已通过。Key 缺失只确认最近一次原生查回中原 Key 已不存在，不证明已发请求停止、最终费用结清或诊断合格。生产诊断 Key 签发、七项真实调用、报告、费用结算和 QUALIFIED 状态仍未接通；企业授权尚未配置，本轮未作付费调用。

### 2026-10-18：原诊断调用费用日志显式只读查回

固定 LiteLLM 镜像源码确认 `/spend/logs/v2` 的 `request_id` 条件匹配原生 `request_id` 或 `litellm_call_id`。受管 `/responses` 包装层已经覆盖客户端调用号并生成与 Java 暂扣请求相同的 UUID；管理员现在可对已独立占用的原诊断调用显式查回日志。后端核对原操作、诊断 Key ACK 指纹、调用占用及同一管理员会话，然后要求返回行的原生调用号、Key、部署、路由和时间相符。页面显示 `PRESENT`、`MISSING` 或 `UNKNOWN`、原生请求号及币种未核验的原始金额；不写入检查报告或结算。6 项 Java 定向测试、前端类型与 lint 通过。

当前生产调用占用仍缺 Main/Gateway 的独立确认权，因此不会凭管理页面或该读数创建调用占用、执行七项套件或授予 QUALIFIED。正式 Key 授权、真实费用币种与最终账单、T09/X02 全链仍开放。

固定源码镜像与隔离 PostgreSQL 的管理 API 联验现覆盖合成原生费用行：`request_id` 与包装层调用 UUID 不同时仍能按后者查回；不存在的 UUID 返回缺失，同一 UUID 对应两行时适配器拒绝含糊结果。首轮测试夹具把无时区原生时间写成本机上海时间，导致 UTC 窗口内缺行；改成 UTC 墙上时间后，真实接口用例 1 项通过且容器已清理。这只验证读接口与筛选合同，没有发送模型请求、产生原生计费或证明币种。

### 2026-10-18：诊断请求的独立网关观察边界

V077 和 `POST /enterprise/internal/ai/native-diagnostic-holds` 增加诊断专用的原请求观察。仅受独立网关 mTLS 入口保护的服务可提交 LiteLLM 认证后 Key 指纹、网关生成的逻辑请求 UUID、原生 thread/turn 和请求摘要。数据库再次要求唯一诊断 Key ACK、最近的原生 Key/费用观察、未耗尽预算、当前 `CHECKING` 操作、Responses 固定七调用套件及未变化模型候选；与业务 Key 指纹冲突、取消、过期或来源缺失均拒绝。原记录不可修改或删除，重放必须与首笔身份逐字段一致。网关 GET 只返回原元数据，响应没有 `maySend`，观察不会插入调用占用。

隔离 PostgreSQL 真实迁移/约束集成 1 项通过，覆盖错误指纹、重放摘要冲突、不可变约束及 Key 后续不可见时的拒绝。原生策略尚未接此观察端点，Main 也未提供诊断 case/原 turn 的独立确认与一次性发送占用；因此该增量不发送模型请求、不生成七项报告，也不改变生产默认拒绝。有效企业授权和正式费用/预算验收仍开放。

### 2026-10-18：诊断调用占用绑定原网关观察

V078 在原调用占用插入事务中要求存在未过期、原网关身份仍有效的 V077 观察；操作、Key 指纹、网关生成的逻辑请求 UUID、原生 thread/turn 与请求摘要必须逐项一致。缺观察、错误 Key/摘要和过期观察均不能占用调用次数；历史记录只读保留。该约束与 V070 的操作、候选、Key 可见性、预算和次数检查同时成立，不能单凭观察取得派发权限。真实 PostgreSQL 迁移集成回归 1 项通过，含缺观察和身份不符拒绝。Main 的实际诊断 case/turn 确认与网关一次性派发仍待实现；生产继续拒绝诊断模型调用。

### 2026-10-18：固定原生认证结果到诊断观察的路由

固定 LiteLLM `UserAPIKeyAuth` 的服务端 `via_virtual_key`、`key_alias` 与 `metadata` 现由原生策略用于选择独立诊断观察端点。只有别名、原检查 UUID、合同、套件版本与七次上限精确匹配时才提交；网关继续使用实际 Bearer 指纹、网关生成 UUID、原 thread/turn 与正文摘要。回执需完全匹配这些事实且在十秒内，任何字段或来源异常都拒绝。物理 mTLS 客户端白名单只增加这一个诊断 POST；业务 Key 的原 hold/claim 路由保持。观察成功后策略仍明确拒绝 Provider 发送，诊断回执不含 `maySend`，Java 控制器也只暴露原元数据读取。

固定开发镜像的 88 项原生策略测试通过，含本地物理 mTLS 观察；Java 控制器信封/只读定向测试 4 项通过，均无跳过。尚无 Main 诊断 case/原 turn 独立确认、网关一次性派发及有效企业授权，故未进行七次真实调用、CNY 预算或正式模型资格验收。

### 2026-10-18：Main 精确发现原诊断观察

管理员桌面会话现可用 `GET /desktop/ai/native-diagnostic-holds` 按原检查操作、原生 thread 和 turn 查询 V077 网关观察。Java 在查询前及事务内核对当前桌面来源和管理员身份，要求操作仍在 `RUNNING/CHECKING`、原 Key ACK、固定 Responses 七调用套件、未过期且未被占用的观察及有效网关身份。多条匹配结果失败关闭；接口仅返回原元数据，没有发送资格。桌面过滤器只开放这个精确 GET 路由。

Main 使用严格 schema 校验原回执、时间窗口、当前会话及原操作/thread/turn，返回只读原观察供后续独立 case 确认使用。本阶段没有建立 case 确认或派发通道，也没有模型调用。隔离副本的 Main 定向测试 30 项、Node 类型检查、Java 单元测试 5 项及真实 PostgreSQL 迁移集成 1 项通过；数据库集成覆盖原观察精确发现、错误 turn 空结果和查询不创建调用占用。下一步仍需 Main 对真实诊断 case/turn 作独立确认、网关一次性派发、完整七项套件与有效企业授权下费用/预算验收；生产诊断发送继续拒绝。

### 2026-10-18：Main 签名诊断 case 确认记录

V079 增加不可变的诊断 case 确认记录：一条记录绑定原 V077 网关观察、固定七调用套件中的一个 case、当前桌面管理员会话与执行实例。桌面 Main 对原操作、thread、turn 重新发现网关观察，要求调用方先持久化原 case/turn 与签名前状态，再用已注册的 Ed25519 执行实例密钥签名；POST 前还要求持久化签名摘要。管理后端在独立事务中核对桌面来源、原操作状态、原 Key、网关身份和原执行实例公钥，验签后才保存确认。POST 回执丢失时 Main 只按原 hold ID 读取，绝不重签或换编号。数据库的调用占用触发器现在要求该确认与原网关观察中的操作、case、逻辑请求、Key、thread、turn 和请求摘要逐项相符。

隔离副本的 Main 定向测试 33 项、Node 类型检查、Java 单元测试 3 项和真实 PostgreSQL V079 迁移/约束测试 1 项通过；数据库测试覆盖无确认调用拒绝、错误管理员拒绝、真实签名确认、原编号读回和不可变性。当前只有 Main 的签名接口及持久化回调合同，尚无生产诊断 case runner 与原 turn 的持久化执行日志；因此不能将确认记录视作七项真实套件结果。网关一次性派发仍关闭，未调用模型，也未取得有效企业授权。后续须接入实际 Main/client/app-server case runner、原 turn 事务日志和唯一派发占用，再完成费用/CNY 预算、报告与资格验收。

### 2026-10-18：Main 诊断原 case/turn 持久化链

Main 新增单独的加密诊断 case 日志：固定原检查操作、七个付费 case 中的一个、桌面会话与执行实例、诊断 Key 指纹、网关服务身份、原生 thread 和期限。未来执行器必须在 app-server `turn/start` 之前预约 case，并从原连接的 turn 回调绑定实际 turn ID；同一 case 不能再预约或换 turn，不同 case 不能复用同一原 turn。日志随后仅接受身份一致的 V077 观察，先落盘观察，再落盘签名摘要，最后保存 V079 回执。未知回执通过原 hold ID 的 GET 只读恢复，不重新签名或发送。文件在 Main 私有目录加密保存，原子替换并同步文件与目录；缺失、损坏、标记不符或容量耗尽均拒绝继续。

桥接类把这条日志接到上一轮 Main 签名入口，但目前仍没有生产诊断 case runner 调用它，也没有从真实 app-server 回调获取诊断 turn、提供诊断 Key 的安全执行配置或开放一次性网关派发。因此日志记录本身不证明七项真实运行，也不产生模型请求或资格。隔离 Main 定向测试 7 项、Node 类型检查和目标文件 lint 通过，覆盖进程重启后拒绝换 turn、Key/网关身份绑定、原签名摘要持久化、未知 POST 只读恢复、日志缺失失败关闭，以及同一 Main 进程不同日志实例并发预约不丢失 case。有效企业授权下的真实调用、费用/CNY 预算和报告验收仍待后续完成。

### 2026-10-18：诊断原请求的网关一次性派发占用

固定策略在诊断 Key 已认证且 V077 原网关观察被接纳后，只读等待同一 hold 的 V079 Main 签名 case 确认；缺确认、回执错配或十秒期限届满都拒绝。每个实际 ASGI 请求在 Provider 发送前仅尝试一次 claim，先置本地不可重试标志。Java 的独立事务重新核对物理 mTLS 网关身份、原观察与确认记录，并通过 V070/V078/V079 约束提交唯一调用占用。只有这次已提交的精确回执带 `maySend=true`；网络或回执不确定不补领。业务 hold 路径维持既有合同。

隔离固定镜像策略全套 91 项（其中诊断与 mTLS 定向 35 项）、Java 控制器 5 项、真实 PostgreSQL 正向占用及重复拒绝集成 1 项通过。这里接通的是有独立 Main 确认时的派发边界，尚无生产 case runner、真实 app-server 诊断 turn 回调与诊断 Key 安全执行配置，因此不能报告七个真实 case 已运行。企业授权尚未配置，本轮没有模型或付费 Provider 请求；费用币种、预算结算、检查报告及 QUALIFIED 状态仍待验收。

### 2026-10-18：Main 单项诊断 turn 的执行顺序约束

新增 Main 单项执行器，先将原 case 预约持久化，再允许调用方启动原生 `turn/start`；仅从原连接的 turn 回调绑定实际 thread/turn，并在原 turn 存续期间轮询原 V077 观察、落盘观察与签名摘要、获取 V079 确认。回调线程错误、原 turn 未完成、缺少终态通知、终态后才出现观察或才返回确认回执，均失败关闭并保留不可重新预约的 UNKNOWN 记录。轮询受当前会话、原期限及取消信号约束。隔离 Main 的执行器与原日志定向测试共 13 项、Node 类型检查及目标文件 lint 通过。

此执行器目前是内部顺序合同，尚未接入生产诊断命令；仍需从真实 app-server 连接供应原 turn 回调、完成诊断 Key 的安全执行配置，并串联固定七项 case、费用/报告及资格流程。没有企业授权，本轮没有模型或付费 Provider 请求，也不能将隔离测试视作七项真实验收。

### 2026-10-18：诊断专用的非秘密原生连接来源

桌面后台新增只读 `/desktop/ai/native-diagnostic-bootstrap`：限定当前企业管理员桌面会话和已登记执行实例，在同一短事务内核对原检查仍处于 `RUNNING/CHECKING`、固定 Responses 七调用套件、当前候选配置与费用摘要、原诊断 Key ACK 及十秒内的原生可见性/消费读数、未开始 Key 清理，并取得当前受信网关目标。返回原操作、route、网关身份、原生 Key 指纹和最长 60 秒的配置期限；没有 Key 明文、管理地址或发送许可。Main 用严格 schema 和当前会话/实例证明再次核对回执，只接受固定 GET 路径，不能由调用方选择网关、路由或 Key。隔离后端定向与既有 bootstrap 测试 8 项、Main 相关测试 41 项、Node 类型检查及目标文件 lint 通过。

这一接口只提供后续诊断原生连接的可核对配置来源。诊断 Key 的一次性交付、真实 app-server 诊断 thread/turn、七项输入与结果、最终费用/CNY 预算以及资格报告仍未接通；接口自身不创建线程、不签发 Key、不发送模型请求。企业授权尚未配置，本阶段未进行付费调用。

### 2026-10-18：诊断 Key 临时交付密文组件

原生 `/key/generate` 的 Key 明文只在生成回调期间可得；`/key/list` 查回只有指纹，不能用于事后补领。后端新增独立的诊断 Key 临时密文组件：生成回调可以按原 operation/check、原 Key 指纹与最长 30 秒的固定期限发布一次 AES-GCM 密文；密文位于独立 Redis 命名空间，绑定上述字段作为认证附加数据。读取使用原 key 的原子 GETDEL，即使身份、摘要或解密检查失败也不恢复密文。组件拒绝在 PG 事务内做 Redis I/O，Key 明文只以可清零的字符数组在内部流转，发布前后均核对指纹。隔离后端定向测试 3 项通过，覆盖原上下文成功读取、重复发布与重复领取拒绝、错 check 消耗密文、指纹不符及事务内调用拒绝。

此组件尚未接到生产诊断 Key 生成 worker、PG 一次性领取状态或桌面 Main 的领取/原生取密通道。因此它目前不签发或交付任何诊断 Key，也不产生模型请求；下一步必须把原 worker 回调与数据库不可重领状态及当前桌面管理员/实例证明绑定，再接真实原生诊断 turn。有效企业授权和最终 CNY 验收仍待完成。


### 2026-10-18：诊断 Key 一次性领取数据库约束

V080 在原诊断 Key ACK 之上增加 `AVAILABLE → CLAIMING → CLAIMED` 状态。发布记录只包含原检查、Key 指纹、短时密文摘要与最长 30 秒期限，不含 Key 明文；同一操作只允许一条。领取时数据库重新核对原操作仍在 `RUNNING/CHECKING`、固定 Responses 七项套件与当前模型候选、原 Key 的最新十秒可见性和预算读数、未开始清理，以及原桌面管理员会话和执行实例。其他管理员、不同实例、取消或过期来源均不能取得领取状态。状态先提交为 `CLAIMING`，之后才允许独立 Redis GETDEL；外部读取失败也不可回退或重领。`CLAIMED` 只确认原领取者完成一次消费，记录不可改写或删除。

隔离 PostgreSQL 17 容器从 V001 迁移到 V080 成功；状态约束测试覆盖错误 check、其他管理员、密文摘要篡改、重复领取、换领取者、消费后复活与删除拒绝，并完成一次原领取者的正向 `AVAILABLE → CLAIMING → CLAIMED`。当前 V080 仅为数据库边界，尚未连接原生 Key 生成 worker、Redis 交付组件和 Main 原生连接；没有生产领取 API、模型调用或七项诊断结果。有效企业授权和 CNY 预算验收仍待后续完成。

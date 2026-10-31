# A04 页面与接口详细设计

> 历史快照范围（2026-10-30）：保存本次统一前的方案、阶段状态和证据，正文中的“当前/本轮/下一步”仅适用于其记录日期；不作为新业务目标或新链通过结论。现行内容见[litellm-a04-detailed-design](litellm-a04-detailed-design.md)；替代关系见[统一 ADR](../adr/2026-10-30-litellm-confirmed-business-alignment.md)。本快照只增加范围说明并将同批文档链接指向历史版本，原正文与证据结论保留。

> 2026-10-30 S04 最新决定（已确认）：使用 LiteLLM 原生统计导出，不额外添加字段。Java 仅做当前权限、可信组织映射和下载接线，不继续维护自定义 CSV 渲染，不补 asOf、币种、耗时或来源列；L21 页面范围保持原决定。旧持久文件按原权限和有效期排空后退出。原生导出仍待开发、待验收，详见[业务审查第 10 节](litellm-integration-business-logic-review-20261028.md#10-s04-原生-csv-导出与旧文件退出2026-10-30)。本条替代旧文中要求自定义 CSV 字段的目标，历史实现和报告保持原范围。

> 2026-10-27 四项简化：费用核清与模型资格分开，兼容检查按变更影响选择，未发送凭据意图取消后重新提交，CSV 改为受权即时导出。以[本轮 ADR](../adr/2026-10-27-litellm-diagnostics-recovery-export-simplification.md)及计划 S01–S05 为准；设计已采纳，代码迁移与新验收待完成。

> 2026-10-27 最新设计：按[任务 Key 解耦 ADR](../adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)取消持续容器/PID/采集签名和短时认证观察的直接/间接 Key 门禁；变更同步、原生认证、Main 请求签名及任务控制保留。设计已采纳，代码和新验收待完成，见[计划 3.2](litellm-a04-implementation-plan-history-20261030.md#32-任务-key-门禁简化2026-10-27-采纳)。

> 2026-10-27：PF01–PF08 已完成约定的本机单 worker、Docker Compose/mock 开发与验收，见[当前源码验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。Java 在变化时计算并同步 D01，LiteLLM 执行请求时模型权限；业务控制采用一次最终原子准入，无独立发送许可。目标合同见[性能设计](litellm-native-performance-design-history-20261030.md)，产品剩余任务与正式验收条件见[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。以下按日期保留的旧记录仅表示当时状态。

> 2026-10-21 当前范围以[第二版分支范围](litellm-native-current-scope-history-20261030.md)为准：保留完整企业桌面及必要授权控制；AGT、治理产品、可靠正文/完整采集与独立进程证明不属本期。本文后部按日期追加的旧方案、迁移编号和验证记录只作历史证据。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](litellm-integration-architecture-history-20261030.md#522-首期业务控制与独立证明延期)。

状态：2026-10-15 企业及祖先部门预算改为 LiteLLM 企业版原生能力；代码迁移和本方案验收待完成。依据：[ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)、[接入架构](litellm-integration-architecture-history-20261030.md)、[功能映射](litellm-a04-feature-api-mapping-history-20261030.md)。已有 M1 和文末历史记录保留，不代表本次原生接口已验收。

目标：管理员通过现有 A04 管理业务模型、凭据、原生成本配置和授权；日常模型/秘密变更调用 LiteLLM 原生 API，预算与费用使用原生能力。Java 不再实现 Provider 用量解析、计费、预算预留或按模型变更构建部署包。原产品差异按架构第 12.3 节处理；用户已确认的五项调整为当前实施规则，替代旧 D02 对应要求，D01 和其余未决项保持；企业及祖先额度按[企业预算设计](litellm-enterprise-budget-design-history-20261030.md)采用 Organization/Tag 原生联合约束。

2026-10-15 本期范围：A11 可靠正文链与模型调用跨系统可信事件采集保留设计，延后开发；正文可靠保存/容量接纳/归档/TTL/下载及完整重试、业务百分位、采集水位证明不计本期门禁。本期使用已核验原生查询和现有受信业务记录，缺项明确未接入；不新建采集链填满页面。预算/Key 受信绑定、业务授权/撤权、一次 dispatch、UNKNOWN 原结果查回保留。AGT 引擎及治理产品移出本期，必要授权与执行安全控制继续保留。历史预算快照和人工费用核对工单继续删除；历史实施记录不改写。分期与后续完整合同见[管理前端设计](litellm-management-frontend-design-history-20261030.md)。

## 1 范围、所有权和发布方式

| 范围 | 目标职责 |
| --- | --- |
| 页面 | `/admin/models` 保留模型目录、Provider、授权三页签与现有模态/命令恢复；仅正常 Web 企业管理员读写 |
| Java | 稳定业务 ID/版本、D01 计算同步/default、操作/影响预览/审计、检查报告、原生资源关联和脱敏 DTO |
| LiteLLM | DB 模型 CRUD/block/unblock、Provider 凭据加密存储、Virtual Key 与原生模型访问校验、原生预算/限流、用量/费用/spend |
| 发布 | 通过原生 API 创建独立候选 deployment，实际核对后 CAS 业务活动指针；不为每个 revision 创建容器、构建全量模型包或使用 D01–D10 部署执行器 |
| 运行 | Main → AI-free client → Codex app-server → LiteLLM；真实绑定、资格、五分钟 Key 采用及一次业务 dispatch 继续验收 |
| 正文（延后） | 保留 A11 可靠交付/保存设计，本期不开发/验收；不从正文重新计 token 或费用 |

目标固定 LiteLLM core 1.106.0 + enterprise 0.1.76、PostgreSQL、`STORE_MODEL_IN_DB=True`；本次不升级部署，旧 1.104.2 证据须按目标版本回归；受管模型不在 config.yaml 定义。新价/新秘密产生新的原生配置版本，旧版本不原地修改。原生 UI 仅运维诊断，普通业务不获得管理 token。

### 1.1 聊天历史验证的职责边界（2026-10-27）

已采纳[恢复位置核对 ADR](../adr/2026-10-27-litellm-resume-without-full-history-validation.md)：账号/task/thread 归属、原生恢复后的模型/工作区/审批/sandbox、当前执行终态及影响闭合的未决业务操作必须保留；这些是独立控制，不能随历史比对删除。Main 恢复时只核对最近已接受闭合对应的最后实际 turn 和当前末尾状态，拒绝异常追加/回退/缺失；Java 校验签名、业务状态及闭合回执，不重读全部聊天历史，LiteLLM 的 Key/模型/预算校验独立执行。

取消全部已闭合历史和条目的反复比较及“完整旧快照齐全”的准备/恢复/交付/闭合前置；连续 Goal 保留本次实际 turn 关联和终态，不要求收齐历史快照。通过现有加密 journal、原回执查回和原生分页读取解除 64 turn、其他追加数组与索引容量对整个会话轮数的绑定；保留任务累计限额、发送占用和未决事实。详细行为与兼容见 [T01 4.5.30](litellm-a04-t01-contract-checklist-history-20261030.md#4530-聊天历史验证简化与恢复位置核对)。当前仅更新设计/计划，代码迁移及新验收按[H01–H04](litellm-a04-implementation-plan-history-20261030.md#33-聊天历史验证简化2026-10-27-采纳)推进，旧签名及回执不改写。

## 2 页面、表单和反馈

### 2.1 布局与状态

复用现有表格、筛选、分页 20/50/100、只读详情及单层模态；搜索最多 128 字，名称 1–80 字，原因 1–500 字，说明最多 500 字。URL 不放秘密、endpoint 配置或正文。配置业务状态、原生同步、健康与当前主体授权分别展示；候选失败不覆盖活动版本。

详情增加 `backend=LITELLM_ENTERPRISE`、固定版本与企业预算能力就绪状态、原生资源同步状态及 `requirementGaps`。未满足预算/运行资格显示具体阻塞，不能以接口存活替代就绪。费用显示原值、币种、来源、水位与未知；不能把旧 Java 金额标成原生 spend。

当前工作树已有配置管理页面与业务 PG 数据，但检查/激活/设默认仍受阻，原生同步返回 NOT_DEPLOYED、健康 UNKNOWN；不能把已有入口记为可运行。固定 LiteLLM 前端/API 的覆盖清单和逐字段六列合同见[管理前端设计第 2/4 节](litellm-management-frontend-design-history-20261030.md#4-a04-字段映射)，MF01–MF03/MF12/MF13 为本页新增验收。

### 2.2 Provider 与凭据

| 表单 | 保留输入/规则 | 原生适配 |
| --- | --- | --- |
| 新建/编辑 Provider | name、受支持 protocolProfileId、合法 endpoint 必填；无秘密可存草稿；版本/原因/影响预览沿用 | Java 只存非秘密业务草稿，后续映射为原生 deployment 参数 |
| 替换凭据 | 默认空输入；KEEP/REPLACE 白名单；秘密不 trim，空值保持，掩码不可回写 | 服务端创建新的确定性 `credential_name`，通过 POST `/credentials` 加密持久化；旧模型仍引用旧名称 |
| 删除字段 | 与普通替换分开、原版本/预览/原因；引用中拒绝销毁 | 旧 1.104.2 证据不覆盖目标版本字段删除；1.106.0 新 schema 先验再用，需保留字段时在 LiteLLM 侧复用/验证可用原生能力，或要求完整重输新凭据，不能由 Java 保存一份可解密副本补齐 KEEP |
| 删除整版凭据 | 核对全部模型/候选/诊断/在途/未知依赖，删除占用后执行 | DELETE `/credentials/{name}`；原结果未知先查原名称，不删除被后续版本重新引用的资源 |
| 启停/归档 | Provider 停用先撤业务许可；启用重验当前依赖和凭据版本；归档保留历史 | 原生 block/Key 删除只是防护和清理，不决定业务撤权时刻 |

endpoint 最大 2048 字，拒绝 userinfo、秘密 query/fragment、控制字符和未准出站目标；使用时再次验 DNS/实际目的地/重定向。字段必须来自已验证 profile，不能提供任意 JSON 代理。

Provider 保存后只返回 configured、版本、字段名和不可反推值的描述；不回传 Key 片段、敏感 headers、credential name/原始响应或盐。秘密值只存在受控提交和原生写入所需内存，不能放普通命令 JSON、outbox、审计或日志。保留发送占用；丢失秘密时仅在原子取消已确认从未取得发送机会的原意图后，按当前版本重新提交，见 [3.2.1](#321-原生凭据意图与取消后重提)。退出专用同值重输，不存新 Provider 密文库；已可能发送的意图只核对/清理，不能覆盖 UNKNOWN。

旧 T06 加密卷及专属恢复实现已删除，不提供旧卷迁移。原生模式的 KEEP/部分替换是否可完全实现必须实际验证；未支持时明确拒绝，不恢复卷读写或秘密双写。

### 2.3 模型、成本配置与默认

alias 1–64 位小写字母/数字/连字符、以字母开头，永久唯一；upstream model 最大 256 字且无控制字符。上下文/输出为已验证 profile 支持的正整数且输出不超过上下文。未知可存业务草稿，不能在线检查。

价格页改为“原生成本配置”：来源、人民币单位、固定 CNY、适用费项、有效时间和成本配置版本。首期仅人民币结算的国内模型；全部适用原生成本字段需配置并核对人民币价格，不能只把 USD 标签改成元。产品费用估算使用 LiteLLM 原生逻辑，不提供独立汇率或保守费用上界编辑器；受限付费诊断仍保留单独的费用控制依据。采用 LiteLLM 原生模型成本元数据（如 input/output/cache 的已支持字段）；字段不支持则说明缺口，不能让用户配置 Java 公式、PRICE_V1 计费或账本舍入引擎。

业务 `(modelId, revision, priceRevision)` 对应唯一原生 deployment/路由和配置摘要，例如 `dw-model-42-r3-p2`。即使仅改价格也创建新原生配置版本，不能覆盖旧部署定价后假称历史被冻结。还须固定完整有效成本快照：所有适用的 input/output/cache、分层及 off-peak 等原生费项、单位/币种、成本目录来源/版本/摘要和原生覆盖字段，形成 `effectiveCostDigest`。deployment ID 或 DB 参数摘要单独不能证明冻结；固定 Router 会从全局成本目录补齐缺项，并在目录重载后重新登记 deployment 成本。

采用固定镜像携带的本地成本目录，设置 `LITELLM_LOCAL_MODEL_COST_MAP=True`，禁止未受控的目录刷新/替换；该开关使初始加载及 refetch 使用本地目录，并非禁止所有重载。镜像/目录字节须固定，每个服务进程重载和重启后再次核对有效快照。所有适用覆盖字段均须由固定版本支持并实际采用，未知字段不能省略后当成零；零值只有可证明免费时才允许。并存两个价格版本、目录刷新及重启不得改变旧路由的有效成本，迟到费用事件也须关联原成本身份。原生机制无法维持这些条件则保留 D02-GAP-03，阻断依赖冻结价格的激活/在线检查，不增加 Java 计价公式。源码依据见[目标 C 成本源码](litellm-a04-feature-api-mapping-history-20261030.md#82-目标-c-的实际成本观察)。

Java 保留人民币价格来源/版本及非秘密成本身份，不根据 usage 再结算，不做汇率换算或冻结汇率。金额计算精度随原生能力，输入十进制字符串不代表原生存储具金融十进制精度。历史成本版本/目录冻结仍须按原范围验收；迟到费用预算归属采用原生周期语义，不由 Java 回写旧周期。

企业默认只允许合格且启用模型或明确 null；默认不授权，失权不选第一项。业务停用触发原生限制同步及必要业务阻断，网关实际拒绝才标记撤权生效；旧请求状态、费用与清理独立展示。

### 2.4 授权与预算关联

D01 沿用 ENTERPRISE/DEPARTMENT/USER、INHERIT/EXPLICIT、显式空集、拒绝优先、全部祖先交集、越界新增拒绝及 policyEpoch，不变为子部门覆盖父限制。Java 在组织/授权/模型状态变化时计算版本化有效权限并同步原生 Team/员工限制及所有已有/候选 Key；LiteLLM 执行模型请求权限，不每次回 Java 重算。预算 Tags 不授权；任务 Key 仍限所选单模型/路由。原生 Team/成员/Key 限制组合须按固定版本验证，不允许人工维护第二套规则。空集不签 Key，并阻断旧 Key，不能发送空 `models` 造成无限制。

预算映射为企业 Organization、部门独立 Tag/Budget、员工 User；Team 表示直接部门并归属企业，不重复设置相同部门金额上限。每个执行 Key 绑定 User、Team/Organization 及当前主部门和全部祖先 Tags；Java 计算完整路径、版本和稳定 ID，不接受客户端指定可信 native ID/Tag 或初始 spend。详细映射、示例、调岗/部门移动及历史归属见[企业预算设计](litellm-enterprise-budget-design-history-20261030.md)。

### 2.4.1 预算特殊值与原生映射

下表是预算管理严格 DTO 的目标，不表示已有预算写接口。金额统一人民币；额度、原生消费、周期/来源及缓存同步分列展示，祖先与子部门消费不相加为企业总消费。

| 业务输入/动作 | 原生映射与边界 |
| --- | --- |
| 新建员工/部门暂未设额度 | 员工 User 配置 null+1mo；部门通过 `/budget/new` 配置 null+1mo 和未来 `budget_reset_at`，再 `/tag/new` 绑定 budget_id；核对周期后启用访问，目标版本不限额持续记账待验 |
| 企业 `LIMIT` + 正金额 | Organization 独立预算与月度周期，企业全部 Team/Key 受其约束；不能用实例全局预算替代 |
| 部门/用户 `LIMIT` + 正金额 | `/tag/update` 或 `/user/update` 仅更新受信 ID 和 max_budget；保留 spend/周期/重置时间，Java 不回填历史 |
| 企业缺项、null、REMOVE | 拒绝；企业额度必填，不借原生零值/空值语义关闭企业约束 |
| 可选部门/用户 `REMOVE` | 仅将自身 max_budget 恢复 null，保留 Tag/Budget/User、spend、周期与历史，其他适用层继续执行；目标版本实际 null 持久及缓存行为按 EB04 验收 |
| 原始写入 null/省略动作 | 拒绝歧义，必须选择 LIMIT 或允许的 REMOVE；有来源的查询 null 表示自身不限额，不表示消费为零 |
| 数值 0 | 产品含义尚未决定，返回 REQUIREMENT_GAP；停止执行使用业务停用/撤销命令 |
| 短期 Key 无自身金额上限 | 必须核实 User、Team/Organization 及完整祖先 Tags；不按每个 Key 复制共享预算，也不签缺少适用主体的 Key |

各层正值/null/REMOVE/刚好耗尽及并发、缓存、周期由目标版本实测；Java 不计算权威余额或替代预算执行。D02-GAP-01 已选择企业版方案，剩余工作是接入及产品验收；旧同事务金额预留不再作为实现目标，原生估算不承诺实际费用零超额。

读取合同不等于预算执行合同已提供全部观测数据：POST `/tag/info` 仅投影 Tag 的嵌套 Budget，未返回 Tag.spend；POST `/budget/info` 的 Budget 无 spend。部门消费来源缺口与全部在途预占不可查均显式返回 null/原因，不用日趋势或简单减法制造准确可用余额。企业/员工消费、各层周期/重置、限制来源及同步的具体来源见[管理前端设计第 5 节](litellm-management-frontend-design-history-20261030.md#5-a05-多层预算字段映射)。

### 2.4.2 创建周期与更新额度合同

所有金额主体首次消费前建立 Asia/Shanghai 自然月周期。Organization/Tag 先调用 `/budget/new` 初始化 `budget_duration="1mo"`、下一上海月初 00:00 对应的 UTC `budget_reset_at` 和额度，再绑定实体；User 创建时配置 null+1mo。不能仅以 `/tag/new` 成功证明首次周期已就绪，查询到未来重置时间后才签执行 Key。

以后只通过实体端点修改 max_budget，不重新发送周期、不清 spend、不改重置时间、不重建主体。已用 60 后首次设 100 保留已用 60 是目标规则，不由 Java 汇总回填。旧 User/Team 1.104.2 周期结果与新正额度 Tag 显式周期结果分别保留；不限额 Tag/Organization 首次设限、REMOVE 和次月重置仍待目标版本验收，已有无周期对象另迁移。

跨周期迟到费用、估算偏差、失败/取消/TTL 释放继续采用原生语义，不增加永久 UNKNOWN 金额占用。业务执行/来源 UNKNOWN 保留并核对，不据此重发或删除。配置、证据及边界见[架构 5.3.1](litellm-integration-architecture-history-20261030.md#531-月度主体与以后只改额度)和[企业预算设计第 4 节](litellm-enterprise-budget-design-history-20261030.md#4-主体创建周期与额度更新)。

### 2.4.3 部门额度缓存适配

目标版本 Tag 管理端点已有原生 `evict_and_broadcast`，部门额度通过 `/tag/update` 修改，避免裸 Budget 更新后实体缓存未同步。Organization/User/Tag 的实际广播及双实例多 worker 故障路径逐层验收；有缺口时 Java 才按验证过的原生内部协议补通知，不写 counters/spend，不用响应缓存接口代替。

旧 1.104.2 Team 通道及 `team_id:<ID>` 只保留为版本限定证据，不能直接套用新 Tag/Organization。额度写入与异步同步状态分开，写入未知先核对，通知失败只恢复通知；没有全 worker ACK，不承诺保存即全部生效，未确认实例由入口隔离。详见[架构 5.3.2](litellm-integration-architecture-history-20261030.md#532-java-补发部门额度缓存失效通知)及[企业预算设计 4.3](litellm-enterprise-budget-design-history-20261030.md#43-缓存与生效状态)。

### 2.4.4 授权同步与生效状态

2026-10-27 口径：本节的“失鲜”指业务/配置版本已变化、未同步或已知生效失败，不指容器/PID/签名采集或短时认证观察过期。页面分别显示权限同步与可选部署诊断，不将诊断到期映射为模型不可执行；原生缓存和旧 Key 撤权必须实际验证，不能将管理 ACK 当生效。复用既有字段与记录，具体缺口随 K01–K02 迁移核对，不新增另一套资格状态。

PF01/PF02 目标将业务期望版本、已确认生效版本/摘要、影响范围、同步阶段、错误及观察时间分别表达；这些是待实现的版本化 DTO，不是当前字段已接通。保存授权仅代表业务受理，撤权完成须确认实际网关旧 Key 被原生拒绝，覆盖全部后代、员工及已有/待领取/轮换 Key、缓存和服务范围。失败/乱序可恢复，不等待 TTL；不能确认阻断时按经验证的网关拒绝/入口隔离处理。目录、预览、同步和签发使用同源版本，失鲜或未同步不能显示可执行。详见[性能设计](litellm-native-performance-design-history-20261030.md#3-权限计算投影与生效)。

### 2.5 操作反馈

复用现有 commandId 查回、200/202 区分、expectedVersion、PREVIEW_STALE、同号异内容冲突和秘密清除。原生写成功/重载失败显示“已写入、采用待核对”；未知先查原操作。页面展示旧生效版本和候选状态；不自动重复新建或重新执行诊断。

会话失权停止敏感查询、清输入；网络故障保留已受理非秘密表单/原编号。检查/operation 按 retryAfterSeconds 退避，轮询不续会话。关闭只停止查看，取消必须提交显式命令。

凭据秘密丢失内存时展示“取消未发送意图”；服务端以与发送占用共用的锁/CAS 确认 NOT_STARTED 并提交终态取消后，页面才打开新的 P08 提交。重新读取权限、预览和版本，使用新命令/operation/候选版本，可输入不同秘密。取消回执未知先查原操作；SEND_CLAIMED/UNKNOWN 仅核对和适用清理。移除 O08/RESUBMIT_SECRET；受理、关闭、导航、失权均清除秘密和提交闭包。

## 3 Java API 公共合同

### 3.1 保留合同与迁移版本

路径仍相对 `/enterprise/ai`，浏览器经 `/api/enterprise/ai`。现有 A04 路径沿用正常 Web 企业管理员权限、用途/版本/理由/预览、UUID 操作编号、ID 字符串、UTC 时间、脱敏错误信封；部门管理员、员工和 Desktop token 拒绝。新增 A01/A03/A05 的获准范围统计读取单独逐路径授权，见[管理前端公共合同](litellm-management-frontend-design-history-20261030.md#3-公共-api权限与状态)，不放宽 A04 通配权限。

现有 M1 DTO/旧操作不能被静默重解释。当前分支只安装原生专用基线，operation 后端仅 `LITELLM_DB_API`、费用来源仅 `LITELLM_NATIVE`；旧 AI 数据不升级，`LEGACY_PACKAGE`/`LEGACY_JAVA` 仅是历史说明。原生合同版本与 native refs 由严格 schema 固定，无版本头或旧 payload 不能落入原生写入。

### 3.2 命令、秘密与外部动作

业务 PG 事务只包含授权/版本/预览、原命令回执、operation/outbox/审计，外部管理请求在事务外。企业库和 LiteLLM 库不承诺同一事务。管理写使用确定的资源 ID/名称及原操作关联；结果未知先查同一资源，不能因查询一次 404 就盲目重做。

既有通用命令 HMAC keyId/算法/canonicalVersion 与历史核对继续复用；缺历史验证密钥仍返回 COMMAND_VERIFICATION_UNAVAILABLE。新秘密提交采用显式新合同：commandId 首次占用后不再接收同号秘密 POST，原结果只用 GET 查询，因此不要求保存秘密内容 HMAC 来比较重复输入。专用同值恢复摘要/密钥环在历史核验和其他用途无依赖后退出；不能误删通用命令或实际配置采用仍依赖的摘要。

<a id="321-原生凭据意图与同值重输"></a>

### 3.2.1 原生凭据意图与取消后重提

目标合同按[本轮 ADR](../adr/2026-10-27-litellm-diagnostics-recovery-export-simplification.md)实施。原 P08/O08、V042 专用 HMAC 和同值恢复已有实现，本轮不将其记为新合同通过。保留原 actor/企业/Provider、命令/operation、目标/基础版本、预览/字段动作、发送占用和原生直接回执；不再要求继续同一秘密操作。

| 持久状态/阶段 | 目标动作与恢复 |
| --- | --- |
| NOT_STARTED，秘密仍在首次提交内存 | 唯一持有者经发送 CAS 后最多一次 POST；普通 outbox 无秘密和 create 权限 |
| NOT_STARTED，秘密内存已丢失 | 当前管理员经 O07 取消；与发送共用锁/CAS，重核 operation 版本、权限/引用并确认从未有发送占用后，提交终态取消及原引用封锁；不自动恢复写入 |
| 已确认 CANCELLED_NOT_SENT | 原 worker 永久不能取得发送权；重新读取当前权限/版本/预览后，经 P08 新 commandId、operation 和候选版本提交，不沿用原目标占用，不要求秘密同值 |
| SEND_CLAIMED 或原回执未知 | 即使可能未真正发出也不得取消成未发送，不以新号/新意图绕过；查询原名称、稳定关联和直接回执，必要时清理，证据不足保持 UNKNOWN |
| 原写入确认 | 只有可靠原始 ACK 或确已验证的原内容关联可推进配置/采用核验；掩码、资源存在或一次 404 不能补造 ACK、原秘密或未发送证明 |

P08 新凭据 POST 使用唯一 `X-Daswork-AI-Contract: LITELLM_NATIVE_CREDENTIAL_V2` 和匹配的 body contractVersion/executionBackend，P05 历史查询保留原只读合同；保留非空 apiKey 完整 REPLACE、原字节与空格语义；KEEP/部分替换仍不获支持。任意已占用 commandId 的再次秘密 POST 都拒绝接收，客户端通过 GET 查原回执；不依据秘密内容判断同号同值，不保存此恢复用途的 secretContentHmac、keyId、canonicalVersion 或专用密钥环。与通用非秘密命令的可重放语义明确分开，不能静默重解释原 LITELLM_NATIVE_V1 回执。

取消与发送只能一个成功，取消响应丢失先查原操作。取消不证明 SEND_CLAIMED 的迟到发送者已停止，也不清除已有合法引用。O06 RECONCILE/RETRY/CLEANUP 不接秘密；O08 `credentials:resubmit` 和 allowedActions=RESUBMIT_SECRET 退出新路径，旧 WAITING_FOR_SECRET 保留历史解释且可按上述边界安全取消。历史 HMAC/签名仅按真实依赖读取，移除专用依赖用新迁移，不改旧 checksum。

既有 V042 只存元数据、不可逆证明、发送占用、ACK/观察，没有可恢复秘密；V043 模型引用、业务取消封锁、P05 元数据查询和原生 P09 保护继续保留。下列既有引用/查询行为不因取消同值恢复而放宽。

P05 使用相同原生版本头访问 GET `/providers/{id}/credential-versions?page=1&pageSize=20`，只读取业务 PG 的持久化元数据，当前管理员/会话仍由正常权限链核对。查询不依赖 HMAC 验证密钥或在线原生管理通道，不触发 create、删除、重发或 outbox。返回明确的 contractVersion/executionBackend、字段名、原 operationId/状态/阶段、发送状态、原始 ACK 是否已落盘及时间、本地查询存在性/时间/作用范围、未核验采用和引用摘要；不读出/返回 HMAC/keyId、credential_name、会话引用、掩码值、秘密引用或原生完整响应。分页和 asOf 在企业短事务中固定。

P05 的状态为 NOT_SENT、CANCELLED_NOT_SENT、WRITE_UNCONFIRMED、VERIFICATION_PENDING、ADOPTION_UNVERIFIED、CLEANUP_REQUIRED。PRESENT 不能补造原 ACK，也不能变为 AVAILABLE；原 ACK 与 ABSENT 可以同时存在。引用摘要统计已接入的原生业务 operation，以及 V043 显式登记的原生模型关联；nativeModelMappings 只表示业务 PG 的登记数量，不表示原生全量模型。运行引用仍返回 null，complete=false 和 NATIVE_REFERENCE_CENSUS_UNAVAILABLE 保留，登记数量为零也不能批准销毁。列表页把回执、查询和采用分列，保留查询失败前数据及原 asOf，提供手动刷新/原操作跳转，不开放删除。

V043 的 `enterprise_ai_native_model_credential` 把每个固定 native model/price deployment 显式关联到原生 Provider 凭据的 providerId/version/原 operation；不得用同号旧卷凭据推断来源，不建立可恢复秘密或虚构旧卷记录。原生 deployment 与关联必须同事务提交，原 Provider/config 必须匹配，业务 model revision 的旧 credential_version 留空，原生凭据必须已有直接写 ACK；掩码 PRESENT、NOT_STARTED 和未知写回执不能取得模型引用。该关联是销毁保护的所有权登记，登记/回放本身不授予新网络发送、采用、活动指针或删除权限，原生模型公共入口已由 V045 接入，实际采用校验仍待完成；见 3.2.3。

原原生凭据操作取消时，同事务保留不可逆 `enterprise_ai_native_credential_reference_fence`，与新关联登记共用企业根锁；后续新引用和未开始的发送占用被拒绝。既有引用继续保留，晚到的原 ACK 仍可记录，不能据此重新开放引用或视为清理完成。已占用发送的进程仍可能迟到执行 POST，因此该封锁不是“发送者已静止”证明，也不会触发物理 DELETE。已登记的原生 deployment 作为 unknown=true/NATIVE_MODEL_RETIREMENT_UNVERIFIED 纳入业务退役依赖，在真实原生退役/全服务集合证据未接入前，旧退役流程和直接 SQL 都不能将其标为已退役。V043 保留既存但未显式关联的原生 deployment，作为 unknown=true/NATIVE_MODEL_SOURCE_UNRECONCILED 退役依赖；新增的原生 deployment 则须在提交前具备显式关联。既存来源未核对不变成零引用或已删除，不猜测凭据、不改写历史 checksum。P09/deleteReady 仍关闭。

固定源码的 GET `/credentials/by_name/{name}` 从进程内 `litellm.credential_list` 返回掩码对象；`source=db` 不表示本次向数据库做了权威读取。DELETE `/credentials/{name}` 删除 DB 行并清接收进程的列表/连接缓存，没有自动模型引用核查或全副本清除证明。因此原生 P09 仍须业务引用/退役占用、不可重发删除意图和当前服务集合的事实核验；不能用本地 404 证明全局无引用或未知创建从未发送。固定源码位置为 `credential_endpoints/endpoints.py` 的 `get_credential_by_name`、`delete_credential`。

P08 的原生输入仍位于 Provider“LiteLLM 凭据”页，能力响应仅说明当前写入合同、通道配置、支持协议/字段和缺项；移除 resubmitConfigured 及专用恢复 HMAC 就绪依赖。写入配置就绪不等于企业授权、网关在线、实际采用或删除资格，adoptionReady/deleteReady 仍须真实来源。合同不符、读取失败或失权不提交；旧凭据元数据仍可只读查询。

旧 O08 表单及恢复命令控制器在 S03 中移除；新页面仅提供原操作查询、安全取消和取消已确认后的新建入口，不保存旧 payload/重发闭包。新建前读取当前目标版本/预览，迟到响应不可回填新表单或其他账号。

原生输入仅支持完整 apiKey REPLACE，空值拒绝，空格原样保留。P08 先取得不包含秘密的影响预览。POST 在输入边界序列化一次，发起后立即清空表单及临时字段引用；命令控制器只持有非秘密编号和查询状态，不持有 payload 或重发闭包。超时/5xx 后仅 GET 原命令，404 仍只允许继续查回；没有原输入重发按钮。409 要重新读版本并重新输入。关闭须确认放弃，卸载、失权和会话代次变化清空输入，迟到响应不能回填别的页面/会话。旧合同的重试行为保持历史范围；原生请求不回落旧卷。

### 3.2.3 原生模型 API 边界（部分接入）

`NativeModelApiAdapter` 复用固定证书的管理 transport。服务端固定 business model/revision/price、deployment UUID、路由、Provider config 与原生 credential 的原命令/operation，POST `/model/new` 只引用命名凭据，不重新携带原始 API Key；价格变更建立另一 deployment，不 PATCH 已使用对象。当前仅核对 OPENAI_CHAT_COMPLETIONS_V1 的 input/output/cache-read token 成本字段，币种固定 CNY，未知成本字段返回 REQUIREMENT_GAP。成本目录 ID/版本/摘要随请求绑定；字段摘要规范为 `LITELLM_NATIVE_COST_FIELDS_V1`、CNY、按字段名排序的 `key=十进制定点值`，各段以 LF 结束再计算 SHA-256。拒绝超出当前精度或转成原生浮点后改变十进制值的输入，不做 Java 汇率、估算或费用结算。

POST 的直接 ACK 只在原调用验证 model_id、路由和全部自有元数据后生成；固定源码的 canonical object / Prisma JSON-string 两种 model_info 形式使用相同核对规则，不保留加密 params。GET `/model/info?litellm_model_id=...` 只核对单个原部署的身份、原凭据关联及可见配置/成本，输出 PROCESS_LOCAL 观察，不补造直接 ACK；缺失、重复、配置漂移或原结果不明均不能触发自动重发。该 GET 读取本进程 Router，不能证明所有 worker 采用、权威 DB 全量、完整原生成本目录、费用冻结或安全删除。

V044 已接入内部 `NativeModelRegistrationService`、`MODEL_REGISTER` 原 operation 和 worker。入口只接受已冻结候选的业务 model/revision/price、commandId/reason/expectedVersion；原生 deployment/路由、配置和凭据来源由服务端不可变元数据解析。受理在同一短事务保存 operation、意图、命令原回执、审计和 outbox，缺少对应意图的原生 operation 不能提交。候选唯一关联到原 operation，同号同内容回放原回执，另一命令不能重用同一部署。规范化规格摘要用于核对固定来源，不代替完整成本或 CNY 价格依据。

意图保存不可重置的 NOT_STARTED→SEND_CLAIMED 占用、原事件/worker/fence/operationVersion 和实际授权的 command/actor/authVersion/session。占用前核验当前企业根状态、model 版本、显式凭据关联与原 ACK、凭据取消封锁、当前管理员/有效会话及活租约；RECONCILE 未发送意图也必须取得当前恢复授权。占用提交后仅原持有者在 PG 事务外 POST 一次；占用后崩溃，即使尚未 POST 或本地 GET 缺失，也不恢复发送机会。普通 worker 与 RECONCILE 只查询原部署，MODEL_REGISTER 不提供 RETRY。

原发送者的直接 ACK 可在取消、租约丢失或撤权后保留，并唤醒原 operation 核对；回执和独立本地观察各自保存，GET 不能生成 ACK。未发送取消不可逆且不产生 POST；已占用取消，或创建期间原凭据被取消封锁，保留原关联及晚到事实，返回 UNKNOWN/cleanup UNKNOWN，不能据此物理删除。ACK 与本地匹配都具备时仍为 RECOVERY_REQUIRED/VERIFYING_NATIVE/NATIVE_MODEL_ADOPTION_UNVERIFIED，不写业务活动指针、采用证明或可用状态。

V045 增加不可变 `enterprise_ai_native_model_mapping`，M07 在 Web 管理会话与 PG 提交时核验原始原生凭据 ACK/取消封锁/Provider 状态，保存原命令关联；不写旧卷 credential_version，也不生成无价格部署。未定价草稿即计入 P05 原生引用，后续生成部署不重复计算同一关联；运行引用仍未知。已取消/封锁、失败或已归档的来源显示 CLOSED，历史缺少显式关联的候选显示 UNRECONCILED，不自动补齐。

M05/M06/M07/M09/M10/M11 使用显式 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`；写入 body 也必须匹配 contractVersion/executionBackend。原生 DTO 不接受 native name、原始凭据或旧 PRICE_V1 费项。M11 在原命令短事务保存 CNY 每 token 成本、每字段 sourceRefs 依据、deployment/价格版本、原凭据关联、MODEL_REGISTER 意图/收据/outbox/审计；任一环节失败全部回滚。数据库延迟约束禁止显式原生映射的价格缺少原注册意图，部署不能替换 M07 原始来源。网络仍交给已有唯一发送 worker，改价创建另一部署，同号同内容只返回原收据。

当前公共候选要求明确输入、输出、缓存读取三项 CNY_PER_TOKEN，未知字段返回 REQUIREMENT_GAP，遗漏缓存成本不按零处理；零值要求记录依据说明，但声明不证明免费。costCatalog 的 ID/版本/摘要仍是调用者声明，返回 DECLARED_UNVERIFIED；来源文字及 URL 为 PROVIDED_UNVERIFIED，missingFields 明确保留 NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED 与 NATIVE_CNY_SOURCE_UNVERIFIED。这些字段的规范化摘要只固定提交内容，不证明完整费项目录、实际定价或采用。旧无版本头的目录不读取/解释原生版本，直接读取原生 ID 返回 NATIVE_CONTRACT_REQUIRED。

完整原生目录/实际有效人民币成本冻结、实际服务集合采用/诊断/激活及产品页仍未完成。固定源码测试以两个独立数据库经过 M07/M11 服务、原 worker 与真实 HTTPS API，仅使用合成价格和假凭据；真实 Spring HTTP 用例另检查版本、权限、严格字段和来源不可用。双数据库服务用例不冒充公开 HTTP 的正向写入验收，也不调用 Provider、不证明实际人民币扣费或正式有效授权。

### 3.3 DTO

| DTO | 目标字段/语义 |
| --- | --- |
| ProviderView | 保留业务展示/配置版本/state/version、configured/字段名/时间；增加原生同步状态，无原始 credential 值 |
| ModelView/RevisionView | 保留稳定业务模型及活动/候选 revision、能力、配置/健康/授权；服务端关联 native deployment 和 sanitized config digest |
| PriceView | 保留来源、版本、适用项/人民币单位/有效期；新来源币种固定 CNY，保留完整有效成本快照、目录来源/版本/摘要和 effectiveCostDigest；旧 roundingProfile/汇率字段仅历史来源，产品估算不新增 Java 上界或结算 |
| GrantView/ImpactPreview | 沿用 D01、版本、范围、发生时快照和影响计数；目标增加期望/生效版本、同步范围/阶段/错误/观察时间，区分保存与网关可执行；counts 有水位，秘密预览仅动作与字段名 |
| Accepted/OperationView | 沿用原命令/operation、phase/state/version/cleanup/allowedActions；新路径不返回 RESUBMIT_SECRET，旧 WAITING_FOR_SECRET 只读解释；取消确认后的新提交有独立编号，不返回秘密摘要 |
| CheckView | check/revision/native config/effectiveCostDigest/目录版本、suite/runtime、诊断授权、调用/期限、逐项结果、原生费用来源/水位与独立清理/qualification |
| NativeUsageView | 原生事件/请求及原有效成本身份、原金额/币种、usage、source、evidenceStatus、asOf/watermark；unknown=null，不是余额或扣账授权 |
| IntegrationStatus | 目标/实际 edition 与版本、企业预算能力和授权就绪布尔值、DB/coordination Redis/管理能力/hook readiness、G01–G07、D02/EB 验收状态；不返回 license 内容或管理秘密 |

以上 DTO 的字段来源、空值、截至时间和验收扩展见[管理前端设计第 3–8 节](litellm-management-frontend-design-history-20261030.md#3-公共-api权限与状态)。当前 aiTypes/Java DTO 未实现这些完整字段；新合同显式版本为 LITELLM_NATIVE_V1，不把目录存在、默认零值或静态能力当作已采用/已采集。

## 4 接口清单与适配

### 4.1 能力、Provider 与秘密

保留 `/capabilities`、GET/POST `/providers`、GET/PUT `/providers/{id}`、GET `/config-revisions`、GET `/credential-versions`、POST `/credentials:replace`、POST `/credentials:delete`、POST `/enable`/`/disable`、DELETE `/providers/{id}`、`/impacts:preview` 与 `/impact-previews/{id}/items` 的业务入口。

P05/P08/P09 在新模式查询/编排 LiteLLM 原生凭据资源；整版创建/删除是原生操作，Java 只保存非秘密版本关联和审计。不能返回原生掩码串作为可提交值，不能把上游出错对象透传。Provider enable 保持旧依赖 guard；不会恢复已撤销 task/Key 或 disabled 模型。

### 4.2 模型、成本、检查与激活

保留 GET/POST `/models`、GET/PUT `/models/{id}`、GET/POST `/revisions`、GET `/revisions/{revision}`、POST `/revisions/{revision}/retire`、GET/POST `/prices`、GET `/prices/{priceRevision}`、GET/POST `/checks`、GET `/model-checks/{checkId}`、POST `/model-checks/{checkId}/cancel`、POST `/activate` 和 `/disable`。

草稿只写业务元数据；需要原生资源时由适配器 POST `/model/new` 并定向 GET `/model/info` 核对。已使用 deployment 不 PATCH，成本或秘密变化新建候选。block/unblock 仅用于 DB 模型防护，不等于业务授权或上游取消；退役核清引用后 POST `/model/delete`。每个 operation 都区分“DB 已写”“服务进程已采用”“业务已激活”。

### 4.3 操作、默认、授权与状态

保留命令 GET `/enterprise/commands/{commandId}`、GET `/operations/{id}`、GET `/models/{id}/operations`、GET `/providers/{id}/operations`、POST `/operations/{id}/recover`/`cancel`、GET/PUT `/default-model`、GET/PUT `/grants/{subjectType}/{subjectId}`、POST `/grants:preview` 及 GET `/integration-status`。

恢复 RECONCILE/RETRY/CLEANUP 必须与原 operation 后端、阶段及证据匹配。原生写未知只核对；有证据未执行的非秘密步骤才允许重试，已可能发出的诊断不重发。秘密丢失按 3.2.1 原子取消未发送意图后重新提交，退出 O08。同号秘密 POST 不重放；旧包操作仍归旧后端，不以新 DB 查询把旧动作标为成功。

授权 PUT/预览保留当前业务入口与权限。PF01/PF02 的响应/查询扩展必须显式版本化，分别返回业务接受与原生生效，不能把 Accepted 或 Java 事务提交显示为网关撤权已完成；当前控制器未实现的字段保持待接。管理命令/Provider 秘密写入的一次发送合同不受 PF03 删除模型请求独立领取步骤影响。

### 4.4 管理观测接口

A01/A03/A05 本期原生统计和多层预算、A09 现有来源及 Key 只读诊断，以及后续 A11/完整可信追踪的接口见[管理前端设计第 3 节](litellm-management-frontend-design-history-20261030.md#3-公共-api权限与状态)。这批接口不计入既有 A04 已完成接口数，先由 T01 固定本期 schema、权限与来源，再由 X01/T08/T12 实现；A11 内容接口与新可信事件采集明确延后，不计本期交付。只读核对不修改 spend，不触发推理；原生 UI 不成为业务组织/Tag 的任意编辑入口。

## 5 受控检查与资格报告

1. 固定当前业务 revision/price、deployment/config/effectiveCostDigest/目录、功能输入、suite/runtime、变更分类、执行 case 与引用原报告/理由，以及独立诊断主体、实际调用上限/期限/费用上限；静态验证先完成。影响不明或首次接入运行完整套件。
2. 通过原生 API 建/核候选，诊断 Key 只允许本次固定路由；原生许可/授权、当前价格与预算前置仍检查。仅改价格也建立新 deployment，核对新成本/路由并完成真实 Main/client/app-server 最小调用；未受影响的中文、工具、多轮、流式和输入限制可引用原功能结果。
3. 当前报告绑定本次候选与冻结计划，逐 case 区分本次执行/引用通过/未覆盖/失败，保留原签名和功能等价性依据，不重绑旧价格、不伪造跳过项。模型、凭据、协议、参数或运行时变化重新检查受影响项，不确定则完整运行；原生健康不能代替功能检查。
4. 原生费用按本次实际调用查询，复用 case 不新增调用/费用。费用晚到/缺失独立显示待核清/UNVERIFIED，不要求固定七份成功日志，不新增 Java 计价、费用账本或采集链。身份错误隔离，若揭示报告/执行错绑则按对应证据错误拒绝。
5. 终结撤诊断授权、确认 Key 实际失效及必要引用清理；影响安全收口的未决执行/未知写仍受阻。有效功能覆盖、当前配置/成本、许可/授权/预算和采用满足可 QUALIFIED；费用未核清不单独阻断操作收敛、资格、激活、沿用或任务 Key。取消不证明未收费，付费验收独立资格和累计上限仍保留。

检查状态沿 DRAFT/CHECK_DEPLOYING/CHECK_READY/CHECKING/PASSED/FAILED/UNKNOWN/CANCELLED/EXPIRED；部署 phase 现在表示原生资源准备，不是旧包执行器。不能把 PASSED 自动转启用。

## 6 原生 API 发布与失败恢复

### 6.1 操作阶段

| phase | 实际动作与成功依据 |
| --- | --- |
| VALIDATING | 固定原业务版本、权限、check/config/完整有效成本及目录身份、预览、native backend 与目标资源标识 |
| WAITING_FOR_SECRET | 旧凭据记录只读解释；新路径不等待同值恢复，NOT_STARTED 丢内存后仅可安全取消并重新提交；SEND_CLAIMED 不允许假取消 |
| APPLYING_NATIVE | 在 PG 事务外调用固定原生 API；凭据 POST 之前先持久 SEND_CLAIMED CAS，只占用持有者可发送，未知不重发；不创建容器或全量包 |
| VERIFYING_NATIVE | 查询目标资源及实际服务进程采用；核对字段白名单摘要/credential 关联/完整有效成本及目录身份，查询存在不证明未知秘密值正确 |
| COMMITTING | 短事务重验当前操作者/Provider/model/check/取消及同步事实，CAS 活动 `(revision,priceRevision)`、enabled/epoch、operation、审计/outbox |
| DRAINING | 停止旧版本的新业务请求，核对在途/UNKNOWN 和最新业务/原生引用；block 不作为上游结束证明 |
| DELETING_NATIVE | 删除占用及固定资源身份有效时调用原生 model/credential delete，不删除共享 Gateway |
| VERIFYING_CLEANUP | 查询原资源缺失与依赖事实，确认清理；未知保持原操作，业务结果与清理分列 |

同模型操作占用与原生资源删除占用继续保护并发，外部等待不持 PG 锁。实例部署由普通运维脚本管理；新模型操作不依赖旧 environment/fence/manifest/incarnation 协议。

### 6.2 生效与多副本

候选路由不可授普通 Key；所有实际接收该路由的服务进程必须经原生加载/查询与请求路径核对，才能提交业务活动指针。先验单服务进程，再补多副本重载/入口摘除/恢复；DB 持久成功或单次 health=200 不表示全部同步。不能用恢复旧 Docker 协调器或 Java 重写路由重载满足本条。

### 6.3 故障恢复

| 故障 | 处理 |
| --- | --- |
| PG 受理后回执丢失 | 同 commandId 找原 operation，202 不等于生效 |
| 凭据意图受理后、发送占用前丢失秘密内存 | 通过共用锁/CAS 原子确认 NOT_STARTED 并取消后，以新命令/候选重新提交；未确认先查原操作，普通 worker 不重发 |
| 凭据发送占用后崩溃，或 POST 回执丢失 | 保留 SEND_CLAIMED/UNKNOWN，即使怀疑未发出也不清占用；原生掩码/一次 404 不能授重发 |
| 原生创建成功但回执丢失/重载异常 | 按原 ID/名称查询与核对，UNKNOWN 不重建；候选未确认不切指针 |
| 原生资源核对通过，COMMITTING 前崩溃 | 先查业务 applied 事实；未提交重验版本/撤销再 CAS，已提交只收敛查询 |
| 管理员停用/降权/配置变更 | 未提交的启用被阻断；撤权立即影响新 dispatch，不凭旧预览恢复 |
| 多副本部分采用 | 候选保持不启用，旧确认版本按资格服务；隔离失败副本并核对原生重载 |
| delete 成功回执丢失 | 查原资源和引用，不能删除同名新版本；历史业务记录不删除 |
| 费用来源/预算状态不可核对 | 展示未知与 D02 差异，不创建 Java 金额分录、不再次推理补证 |

### 6.4 退役与再次引用

模型启用时的活动版本不可退役。退役核对活动/候选/排队 operation、检查、generation/binding/lease、在途/UNKNOWN 与费用来源依赖；新引用与删除占用互斥，核对失败拒绝。已停用且无依赖可清最后指针，保留历史。

旧 cleanup 恢复读取最新引用；后续回退重新引用则记 SKIPPED_REFERENCED/接管，不能按旧计划删除。删除对象是稳定原生 deployment ID/credential name 和所属版本，不按路由名误删新资源，也不删除共享 Gateway 进程。普通 block/delete 不证明在途 Provider 结束。

## 7 数据、模块与迁移

Java 复用 model/grant/control、operation/preview/outbox/audit、execution、task/binding/lease；新增必要 native refs/非秘密配置摘要、查询来源及迁移标识。正文模块和新可靠事件采集的扩展延后，历史数据保留。LiteLLM DB 自管模型、凭据、Key、预算与费用。

GatewayPricing/GatewayProviderUsage/GatewayPricedAccountingService、旧 GatewayAccountingService、Provider 加密卷和按模型的包/容器发布生产实现已删除；业务归属、原生 hold/时钟、一次发送及引用保护继续保留，正文模块扩展留后续。旧代码和旧 AI 迁移仅从 Git 历史追溯，不作为待恢复的开发任务。

当前冻结 V001–V009 的 SQL/checksum 不变，仅提供原生专用新安装，不提供旧 AI 库/秘密卷升级。迁移前拒绝不兼容历史，重建由人工明确执行，不自动清库；不把 LEGACY_JAVA 金额补写为原生 spend。本次清理不执行真实系统的数据或部署变更。

## 8 错误与验收

### 8.1 错误合同

保留会话/用途/版本/命令/预览/引用/配置/资格/未知依赖的原错误语义。增加 `422 REQUIREMENT_GAP`、原生同步不可核对和费用来源冲突；原生预算拒绝按实际 HTTP/error envelope 映射业务提示，不能把所有原生拒绝硬写成相同状态码。

### 8.2 A04 验收编号（目标已调整，均需当前证据）

| 编号 | 目标证据 |
| --- | --- |
| A04-01/02 | 保留三页签/模态/权限/草稿/状态，增加原生后端和差异提示 |
| A04-03 | 真原生 credentials 创建/查询/删除、脱敏与引用保护；取消/发送竞态、取消回执丢失、新意图提交和 UNKNOWN 不绕过，无 Java 秘密双写 |
| A04-04 | native deployment 与业务版本唯一关联；两价并存、目录刷新/重启不改变旧有效成本，迟到事件关联原身份 |
| A04-05 | 人民币原生成本实际采用、价格版本、原生估算偏差/失败与周期语义、创建月度周期后改额度/消费保留及缓存广播；Organization/User/全祖先 Tags 联合约束、可信 Key 绑定、组织变更及 EB01–EB06 逐项验收，付费验收独立资格/累计费用控制保留，诊断费用状态不授予或撤销模型资格 |
| A04-06/07 | D01/default/组织变动由 Java 在变化时计算并同步原生 Team/Key 限制，LiteLLM 执行模型权限；核对旧 Key 实际拒绝，不在每次模型请求重算完整部门关系 |
| A04-08/09 | 受限首模型诊断与真实 native 中文/工具/多轮/流式、原生预算/费用来源关联；A11 保存与新事件采集延后 |
| A04-10/15 | 真业务命令恢复/并发/严格权限，原生管理 token 不下发 |
| A04-11/12/14 | 原生 API 写后重载/回执丢失/多副本采用、提交/停用竞态、明确回退 |
| A04-13/19 | 原生模型/凭据退役、在途/UNKNOWN 依赖、回退复用与旧清理计划失效 |
| A04-16 | LiteLLM DB+salt 重启/备份恢复、创建/删除未知核对，不再新增 Java 卷故障引擎 |
| A04-17 | Provider 泄露处置/停用/新原生凭据/单次诊断/逐模型恢复，旧业务路由不能借用 |
| A04-18 | 复用业务命令历史 HMAC，原生秘密写无重复副作用；旧卷两层轮换只作历史证据，不恢复兼容实现 |

测试使用固定企业版目标、真实 PG/Redis/API、实际故障和当前源码；正式企业能力验收使用有效授权与原版授权检查，开发 mock 结果单列；桌面正向验收必须是真实 Electron/native thread。历史用例编号保留但本方案条件改变，不能转记已通过。

## 9 实施与交付核对

性能目标按[执行计划 PF01–PF08](litellm-a04-implementation-plan-history-20261030.md#31-性能优化任务2026-10-25-采纳)及[性能验收矩阵](litellm-native-performance-design-history-20261030.md#7-验收与证据)实施，约定本机范围已完成，直接引用[当前验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。产品剩余功能按执行计划分别关闭开发交付、本机验收和正式验收；正式许可、真实 CNY/预算及新增部署拓扑不因本机通过而合格。管理写入/诊断/预算原有边界保留，Main 签名与最终准入职责见执行证明/T01。

依次推进 [实施计划](litellm-a04-implementation-plan-history-20261030.md)的原生能力验证/薄适配、真实 native 正向链、诊断/激活/退役/页面与全链。工程交接见 [T01](litellm-a04-t01-contract-checklist-history-20261030.md)。本次只更新设计，未改源码/SQL/部署、未运行模型或应用测试；累计 CNY 1.00 上限及零付费历史保留，Goal 未完成。

## 历史实施接续（保留原文，不作为新方案通过依据）

以下记录对应变更前的实现和当时验收范围。涉及 Java 计价/金额账本、秘密卷、配置包及容器协调的内容仅供兼容与迁移追溯；后续目标以本文上方原生方案为准。原签名、业务身份、正文和已授权历史操作仍按各自原合同核对。

## 2026-10-14：原凭据签名清理控制（V039，当前范围已验证）

新增独立 `DESKTOP_CREDENTIAL_CLEANUP_V1` 合约。清理签名只绑定本人 task 与原 ISSUE/CLAIM operation，后台从不可变原接受回执解析目标；PG 撤销、交付失效、签名消费、清理回执及元数据审计同事务提交。旧资格/租约或原会话失效后，当前合法拥有者仍可撤销，清理不授领取、采用、运行或 dispatch 权限。尚未发送的原意图可确认无需外部 Key 清理；已发送/结果未知的 Key 保持 PENDING，只有原 Key 摘要核对及实际删除才能确认。

Main 持久保存原清理意图，响应丢失与原请求重试仅查询原结果，新合法会话可读取历史元数据。首个回执不可变，后续网关清理观察只能向确认推进；preload 仅接受本地原 credential request ID，拒绝裸 credential/delivery ID、Key、执行实例或权限注入。网关 CONFIRMED 不证明本地原生材料销毁，也不关闭 binding/账务时钟，本地 CLAIM 继续保留 CLEANUP_REQUIRED。修复接受路径普通审计误含通用 credential 对象的问题，使用固定元数据投影，保留原审计禁止凭据对象的约束。

本批当前源码验证通过：Java 21 项单元及 114 项真实集成；Main 107 项定向单元；Desktop 全量 2,916 项通过、3 项原有跳过；类型、lint（0 错误、584 项既有警告）、生产构建及协议检查通过；发布/参考/原生边界脚本分别 44/10/23 项通过；当前真实 Electron/native 与 Node 中生产 Main 类对真实后台的两项端到端测试通过。原全量并发运行的历史 App 用例 5 秒超时日志保留，App 文件单独 125 项及全量双 worker 复跑均通过，未改断言或超时。14 个 Java 测试容器及两个 E2E 项目的容器/网络/卷均已逐项确认删除。结果及失败修复记录见 [Main 原凭据清理阶段报告](../../management/testing/results/x03-main-credential-cleanup-control-20261014.json)。真实 HTTP 的正向清理使用明确标注的内部 PG 准备来源夹具；固定 LiteLLM 的实际原 Key 清理采用隔离离线配置，这些不能替代可信资格或 Electron/native 推理采用验收。可信资格来源仍暂无，生产默认拒绝；原 native 创建前的可信 bootstrap/原生采用、一次性 dispatch、关闭/恢复、资源引用、诊断/激活/退役/页面及全链仍待完成。累计付费调用 0、CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级部署、未自动暂存/提交，T08–T13、X01–X03 和 Goal 未完成。

## 2026-10-14：T08 实际宿主执行端崩溃恢复（当前范围已验证）

新增仅测试用的子 JVM，运行生产 DockerPackageLoader、真实 PG 权威及 Docker。实际 create/start 已成功但 CLI 回执被扣留时终止宿主 JVM；较高 fence 从原容器收敛，原 start 时间保持，实际动作各只有一次。另一场景在 CLI 尚未转发 create 时终止宿主，等待真实 PG 时钟使租约过期；原未决意图拒绝缺失证明和另一副本新增动作，保留资源及引用，迟到的原 CLI 实际创建后按原 ID 收敛。该场景不证明 daemon 内部已受理但未决的写入。

当前冻结代码定向验证 4 项单元、3 项真实集成通过；随后完整相关回归 10 项单元、17 项真实集成全部通过，无失败、错误或跳过，保留原九项物理加载断言。14 个当批测试容器及两类测试网络均已确认无遗留。仅两份 Java 测试源码新增/修改，生产源码、当前构建 JAR 和旧部署 JAR 哈希未变，测试子 JVM 类不进入生产 JAR。报告见 旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。

完整 T08 仍未验收：观察器崩溃、daemon 内部未决写入、工作者续租/长期过期、旧代理业务退役、实际在途排空及最终引用释放仍待补齐。内部测试证书不代替独立可信运行资格；该来源仍暂无，原 native 创建前的可信 bootstrap、采用与一次性 dispatch 及 T09–T13/X01–X03 全链仍未完成。累计付费调用 0、费用 CNY 0.00、原上限 CNY 1.00 不重置；完整在线费用上界尚未合格，本轮未读取 Provider 配置。未升级部署、未暂存或提交，Goal 保持 active。

## 2026-10-14：T08 历史旧代理条件删除（当前范围已验证）

D10 现支持有不可变历史登记及执行器归属的非当前、无模型秘密绑定代理。授权和副作用前重验当前租约、原资源与非当前身份；全部 LIVE/UNKNOWN 引用须由所属权威另行结清，删除入口不自动释放候选引用。当前代理继续受 V022 PG 约束保护。主机沿用同环境互斥与 create/start 未决核对，核对精确原 containerId、固定脚本/image/env/mount/network 后仅删除已停止的容器，不 stop/kill/force。原删除意图和缺失事实持久化后才清理该代理控制材料并确认资源；回执未知时保留材料和原步骤，较高 fence 只核对原 ID。节点删除行为保留。

首轮 4 项单元、2 项真实集成中 1 项失败，修复新增用例对 Spring 延迟提交异常的错误预期；第二轮 4 项单元、1 项集成失败，修复新增用例对现有执行器冲突错误码的错误预期，补充原容器仍已停止的断言。第三轮完整相关回归的 HTTP 套件发现跨用例 PG reset 与宿主目录不一致：前一用例已将宿主 fence 提高，后一用例重置 PG 却复用该目录，生产按较低 fence 正确拒绝。修复只同步重置测试所属目录，并先确认无所属容器残留，用例内 fence 及生产规则不改。三轮失败日志/XML/冻结源码保留；随后第四轮全部 7 项 HTTP 用例通过。最终当前代码相关验证为 10 项单元、55 项真实集成无失败、错误或跳过：单元、物理加载、资源权威及接收集合取本轮第三轮的通过结果，HTTP 取第四轮完整复跑；对应未修改代码哈希重新核对，不以第三轮失败构建冒充通过。实际旧代理 rm、回执丢失/原步骤高 fence 恢复、当前代理保护、UNKNOWN 引用阻断、错误执行器、未登记历史和脚本篡改拒绝、运行中替代代理保留均已核对。证据见 旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。

候选引用由明确标注的内部夹具结清，停止旧代理也是本轮物理删除前置条件；这不证明 T11 真实请求/代次/UNKNOWN 业务排空或旧代理完整退役。测试资源逐项确认已回收，旧部署 JAR 未改，未升级部署、未暂存或提交；Desktop/client 无代码改动，本轮未重复其检查。独立可信资格仍暂无，原 native bootstrap/采用、一次性 dispatch、诊断/激活/恢复/页面及 T08–T13/X01–X03 全链仍未完成。新增付费调用 0，累计 0、CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格，Goal 保持 active。

### 2026-10-16：原生实际成本观察合同（开发证据，资格仍未完成）

V046 独立保留原 MODEL_REGISTER 意图的不可变成本样本。worker 在直接写 ACK 与原身份查回后，以 `GET /model/cost_map/source` → `GET /utils/model_info?model=<原 deployment UUID>` → 再读 source 取样，校验本地强制目录、固定 Git blob/原 dw 元数据和前后加载时刻一致。固定源码 register_model 会把数字字符串元数据转为数值；仅六个业务 ID/版本字段允许与原字符串所代表的整数精确相等，其余原身份保持严格匹配。三个 GET 可能落到不同进程；该证据仅为 `MANAGEMENT_CHANNEL_SAMPLE`，不具备进程身份、完整服务集合采用或冻结资格。错误、未识别费项/结构、来源漂移均拒绝，失败的新采样不能复用旧样本放行；取消和凭据封锁即使与失败采样并发仍保留 UNKNOWN 清理语义。

成本字段清单从目标 C 的类型及完整本地目录可重现导出，共 146 项（类型 130 项、目录补充 16 项），保留实际分层、off-peak、service tier、缓存、音视频、工具及区域费率结构；数值规范化和摘要仅用于身份比较，不计算费用。目录身份 `litellm-local-cost-map` / Git blob `bf7f1db7a318fcb4199629d56af05e35f913af3d` / SHA256 `9142d8a7a80cfd3f32aa797286157ca9ac81addabbca40ff043051052a2d4482`。缺项不补零。M11 仍只接收三类平坦 CNY token 声明，观察支持更多字段不代表这些字段已可编辑或验证了人民币依据。

M10 `nativeCostObservation` 返回最近保留样本，数字叶子以字符串返回，含来源加载时间、实际价格摘要、声明费率/目录匹配和未声明字段；不暴露 secret/native credential name/发送占用。相同目录加载时刻与价格摘要重复观察不更新原时间。`currencyEvidence` 与 `freezeState` 始终为 `UNVERIFIED`，原 price 的 `DECLARED_UNVERIFIED`/`PROVIDED_UNVERIFIED` 和缺口继续保留。费率不符、目录声明不符、继承费项未解决分别明确拒绝；即使全部匹配仍停在 `NATIVE_MODEL_CNY_SOURCE_UNVERIFIED`，不启用模型、不产生采用/全量冻结证明。完整 CNY 来源、全部服务进程重启/刷新/切换和迟到费用关联仍待验收。


开发运行时的刷新探测暴露了额外缺口：重载成本目录后，原 deployment 的实际成本入口可能不可读。测试按真实响应记录 `MATCHED_MANAGEMENT_SAMPLE` 或 `UNAVAILABLE_QUALIFICATION_REFUSED`；可读时必须与原完整价格摘要一致，不可读时必须拒绝资格。隔离进程重启后再次进行相同探测。此类探测通过只表示实际结果被如实保留且缺失时拒绝，不能计为成本冻结验收通过；当前依赖层非精确目标发行环境，也不能据此认定目标正式运行时已通过或已修复。原币种、全服务采用和冻结门禁继续保留。


### 2026-10-16：空 Router 的成本回放诊断与独立补丁（仍部分完成）

固定 C 的 ProxyConfig 在空列表时省略 Router 的 model_list 参数；Router 只在参数非 null 时登记活跃集合。离线三种构造对照和真实 HTTP 证明：默认空启动后 DB 增加的模型仍在服务列表，但目录重载会丢失其成本项。新增 [cost-replay-v1 集成补丁](../../management/litellm-runtime/cost-replay-v1/README.md)，只把原 WeakSet 登记移到列表分支之后；源/补丁/结果 SHA256 锁定，拒绝修改 Git 工作树、源漂移和补丁漂移。固定 reference 与原镜像保持；显式构建另一标签，不升级既有部署、不改变授权校验或价格算法。

补丁版真实 HTTPS/PostgreSQL 验证中，两个独立价格在重载、重启、再次重载后均与原完整价格摘要相同，原生删除后重载不恢复旧成本；无授权 Organization 403 继续成立。24 项成本/模型单元检查、补丁版 5 项及未修改原版对照 5 项源码 HTTP 合同均通过（29 个不同 Java 用例、34 次模式执行）；原版对照仍如实记录重载后拒绝资格，不代表冻结通过。离线另覆盖三种初始化的删除/discard 回放边界，以及五项补丁应用保护。

这是带显式本地变更的开发依赖环境证据。完整目标依赖/Rust、有效授权 EB01–EB06、人民币完整费用来源、各服务实例身份/集合/采用/切换及迟到费用仍未核验；currencyEvidence/freezeState 保持 UNVERIFIED，模型未激活，不能宣称 T08/X01 或成本冻结验收通过。其后继续 Org/全部祖先 Tag/Budget/User/直接部门 Team/Key、可信 Main/client/真实 app-server 链、诊断/激活/安全退役/页面及 T13。证据见 [成本回放阶段报告](../../management/testing/results/litellm-native-v1-cost-replay-20261016.json)。


### 2026-10-16：预算调整后端的持久一次发送

V048 与专用版本化预算入口接入原 command/preview/operation/outbox。企业/部门/员工只接受业务 ID、expectedVersion、明确 LIMIT/REMOVE 与精确金额字符串；企业不可 REMOVE，零值保持 REQUIREMENT_GAP。预览仅查本地受信映射/版本，受理同事务保存不可变意图、控制版本、审计和 202 回执，浏览器不能传原生 ID/Tags/消费/周期。原命令回放只返回原回执。

原 EXECUTE 在短事务内重验当前主体/完整路径/组织版本、原会话、租约及原生未来自然月基线后，永久占用一次发送；事务外仅调用实体更新的 ID+max_budget。丢 ACK、404、超时或占用后崩溃仅查原结果，不重发。尚未开始的过期执行也不由 RECONCILE 代发，可明确取消后新命令。原写 ACK、本地匹配观察、全服务缓存采用分列；只有前两者已核对仍停在 RECOVERY_REQUIRED/VERIFYING_NATIVE，CACHE_ACK_UNAVAILABLE，不能显示全实例已生效。没有新增金额账本、历史预算快照或人工核费工单。

当前预算调整仅有后端开发证据，管理页仍只读；真实固定运行时的原生企业额度修改、有效授权 EB01–EB06、完整 CNY 费用与全服务采用未通过，不能据此签 Key 或授执行。本轮共 195 项不同用例通过：45 项单元、143 项 PG 集成及 7 项真实 HTTP，含 53 项新增；重复单元运行不重复计数。首轮 SQL 失败、测试预期修正和 HTTP 旧迁移断言均保留原记录。测试、首轮迁移失败修复及资源回收见 [本轮报告](../../management/testing/results/litellm-native-v1-budget-adjustment-20261016.json)。未修改企业授权校验、Desktop 或 app-server；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变。

公开合同见 [T01 2.7](litellm-a04-t01-contract-checklist-history-20261030.md#27-当前原生预算调整合同)；当前桌面启动采用 [架构 5.2](litellm-integration-architecture-history-20261030.md#52-桌面登录与任务) 已接受的网关首请求确认顺序，缺原生 turn 前确认不再作为待决架构问题，真实实现和采用验收仍开放。


### 2026-10-16：当前预算调额页面与原命令查回（开发验证）

`/admin/budgets` 已接企业管理员专用 control → 预览 → 明确确认 → 调额受理 → 原操作进度。部门管理员维持范围过滤的只读视图；无 VERIFIED 映射显示未就绪，不出现提交入口。金额保持十进制字符串，拒绝零、指数、符号及格式超限；企业不能移除上限，部门/员工明确 REMOVE/null。仅提交业务对象与版本化原意图，不传原生 ID、消费、重置时间或币种，不建立金额账本。

预览失效、输入变化或版本变化必须重新预览确认；双击同步锁只允许一次提交。提交超时、5xx、错误回执及查询 404 只保留原命令编号查回，不保存重发回调。受理回执校验原命令、BUDGET_ADJUST、完整业务对象及 operationId；顶部查询操作可返回对应预算对象/原进度。RECONCILE/CANCEL 仅依据重新读取的原操作当前允许动作，预算恢复页面没有 RETRY。来源瞬时故障保留原编号与待查弹窗，暂停新调额；失权或对象/身份/会话切换清除旧视图并隔离迟到结果。

写入回执、本地原结果观察与全部执行缓存采用分别展示，VERIFIED 不显示全部生效；币种、在途和精确余额缺口保持。当前币种未核验的原生数值不贴人民币标签。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。前端合同及验证边界详见 [调额页面阶段报告](../../management/testing/results/litellm-native-v1-budget-adjustment-ui-20261016.json)。浏览器正向调额使用明确页面响应夹具；真实隔离后端验证权限、未就绪与查询回归，不能替代有效授权的企业额度修改验收。上一阶段 195 项后端证据单独保留，不计为本轮重跑。

用户已接受网关首请求确认顺序；接下来实现受信 Main/真实 turn/网关有界等待的签名绑定，并补齐实际运行端来源、完整 CNY 成本/服务集合采用、诊断/激活/退役及全链验收。企业授权检查、固定参考和 app-server 保留；付费调用仍 0、费用 CNY0.00、原累计上限 CNY1.00 不变，不暂存、提交或部署，整体 Goal 继续开放。

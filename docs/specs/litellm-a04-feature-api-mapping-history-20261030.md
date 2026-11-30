# LiteLLM A04 功能与接口映射

> 历史快照范围（2026-10-30）：保存本次统一前的方案、阶段状态和证据，正文中的“当前/本轮/下一步”仅适用于其记录日期；不作为新业务目标或新链通过结论。现行内容见[litellm-a04-feature-api-mapping](litellm-a04-feature-api-mapping.md)；替代关系见[统一 ADR](../adr/2026-10-30-litellm-confirmed-business-alignment.md)。本快照只增加范围说明并将同批文档链接指向历史版本，原正文与证据结论保留。

> 2026-10-30 S04 最新决定（已确认）：使用 LiteLLM 原生统计导出，不额外添加字段。Java 仅做当前权限、可信组织映射和下载接线，不继续维护自定义 CSV 渲染，不补 asOf、币种、耗时或来源列；L21 页面范围保持原决定。旧持久文件按原权限和有效期排空后退出。原生导出仍待开发、待验收，详见[业务审查第 10 节](litellm-integration-business-logic-review-20261028.md#10-s04-原生-csv-导出与旧文件退出2026-10-30)。本条替代旧文中要求自定义 CSV 字段的目标，历史实现和报告保持原范围。

> 2026-10-27 四项简化：费用核清与模型资格分开，兼容检查按变更影响选择，未发送凭据意图取消后重新提交，CSV 改为受权即时导出。以[本轮 ADR](../adr/2026-10-27-litellm-diagnostics-recovery-export-simplification.md)及计划 S01–S05 为准；设计已采纳，代码迁移与新验收待完成。

> 2026-10-27 最新职责：按[任务 Key 解耦 ADR](../adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)，持续容器/PID/采集签名和短时认证观察不再作为 Key 或模型资格/D01 的直接/间接门禁；变化时配置核验、权限同步与撤权仍由既有层负责。旧实现代码待迁移，新验收见[计划 3.2](litellm-a04-implementation-plan-history-20261030.md#32-任务-key-门禁简化2026-10-27-采纳)。

> 2026-10-27：PF01–PF08 已完成约定的本机单 worker、Docker Compose/mock 开发与验收，见[当前源码验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。Java 在变化时计算并同步 D01，LiteLLM 执行请求时模型权限；业务控制采用一次最终原子准入，无独立发送许可。目标合同见[性能设计](litellm-native-performance-design-history-20261030.md)，产品剩余任务与正式验收条件见[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。以下按日期保留的旧记录仅表示当时状态。

> 2026-10-21 当前范围以[第二版分支范围](litellm-native-current-scope-history-20261030.md)为准：保留完整企业桌面及必要授权控制；AGT、治理产品、可靠正文/完整采集与独立进程证明不属本期。本文后部按日期追加的旧方案、迁移编号和验证记录只作历史证据。

2026-10-20 清理范围：当前分支收敛为 LiteLLM 原生服务端接入与完整企业桌面链路，保留统一工作台、Goal、steer、技能、插件、审批及账号隔离。删除旧 Java 计价、秘密卷、配置包发布及其生产依赖和重复企业聊天入口；数据库只提供原生专用新安装基线，不升级旧 AI 数据。通用 V001–V008 保持不变，旧 V009–V082 由新 V009 收录最终原生结构；下文旧迁移编号只用于追溯当时实现，不再是当前安装顺序。具体清理边界及验证见[分支拆分记录](litellm-native-branch-extraction.md)，初始化要求见[数据库说明](../../management/database/enterprise/README.md)。本轮不补模型检查、激活或资格来源；缺少能力继续拒绝，协议标识保持 `LITELLM_NATIVE_V1`。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](litellm-integration-architecture-history-20261030.md#522-首期业务控制与独立证明延期)。

日期：2026-10-15。状态：企业及祖先部门预算采用企业版原生能力，接口实现与真实验收待完成。依据：[ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)、[接入架构](litellm-integration-architecture-history-20261030.md)和 [详细设计](litellm-a04-detailed-design-history-20261030.md)。本次不升级部署，旧选型及报告保留其版本范围；企业预算以[专项设计](litellm-enterprise-budget-design-history-20261030.md)为准。

2026-10-15 本期范围：A11 可靠正文链与模型调用跨系统可信事件采集保留设计，延后开发；正文可靠保存/容量接纳/归档/TTL/下载及完整重试、业务百分位、采集水位证明不计本期门禁。本期使用已核验原生查询和现有受信业务记录，缺项明确未接入；不新建采集链填满页面。预算/Key 受信绑定、业务授权/撤权、一次 dispatch、UNKNOWN 原结果查回保留。AGT 引擎及治理产品移出本期，必要授权与执行安全控制继续保留。历史预算快照和人工费用核对工单继续删除；历史实施记录不改写。分期与后续完整合同见[管理前端设计](litellm-management-frontend-design-history-20261030.md)。

## 1 固定版本与证据等级

基线 B 为 `1.104.2`，源码提交 `fc3920bf403124ad075bc04990f999f7e0612e12`。参考克隆 C 为 `246c0e126b6ef09654af058a9f0cb966ad78c18d`，包 `1.106.0`；本次以 C + enterprise `0.1.76` 为新目标验证组合，正式镜像摘要待固定，不表示已升级部署。读取使用 `git show <commit>:<path>`，不切换/拉取参考仓库。

源码静态存在、无许可门禁、实际 API 可用与产品资格是四种不同证据。B 的开源证据保留；C 的 Organization/Tag 企业预算开发测试已完成部分范围，正式集成使用有效授权并重新验收 API/hooks/费用/缓存。开发 mock 不能替代许可激活。历史原生 Key 管理成功不能替代新模型/凭据/费用/预算及 Electron/native 推理验收。

## 2 能力和职责映射

| 能力 | 采用的原生能力 | Java 所需业务适配 | 停止自研范围 |
| --- | --- | --- | --- |
| 用量/费用 | Provider usage 归一化、成本计算、response_cost、spend 及官方 callbacks | 原生来源认证、task/组织/模型关联、费用原值/币种只读投影 | Provider JSON/SSE 用量解析、按 token 再计价、第二套费用结算 |
| 预算/限流 | 企业 Organization、全祖先部门 Tags、员工 User 的原生预算/共享预占；Team 保留归属 | 稳定主体/Budget 映射、周期初始化、完整路径 Key 绑定、协调 Redis 配置及缓存生效核验、拒绝/水位展示 | Java budget_account/reservation/扣费/余额、首次回填与全层金额事务引擎 |
| 模型 | DB 管理 API、deployment metadata、block/unblock | 稳定企业 ID、业务版本/D01/default、候选及实际采用核对 | 按模型变更构建完整配置包、替代容器/逐节点宿主发布 |
| Provider 凭据 | 原生 credentials API 和 DB 加密 | 受控只写输入、版本关联、依赖/审计/脱敏 | 新 Provider 秘密加密卷、原生之外可恢复凭据副本 |
| Virtual Key | 创建/查询/删除、有效期、允许模型/路由 | 有限 Key 的业务申请/撤销、未知核对、Main 一次性交付与采用 | 不重写 Key 认证；现有适配可继续复用 |
| 认证异常终止 | 原生 Key 认证及 Provider 认证错误；生产错误 hook 待接入 | mTLS 原网关按保留 Key 指纹提交 generation 拒绝，阻断签发/领取/发送并保留原结果与清理；无 hold 控制组件已验证 | 不改 Codex core、不刷新后自动续发、不复制认证引擎或金额账本 |
| 模型权限/业务准入 | 原生模型限制、认证及 hooks | Java 变化时计算 D01 并同步；Main 自动确认，Java 最终原子准入处理必要任务/会话/期限、计次、激活/采用及一次发送占用；无独立发送领取 | 不逐请求重算部门授权，不在 hook 复制路由/Provider/成本/预算引擎 |

普通 metadata 与稳定资源 ID 用于业务关联；Key 受信预算 Tags、Tag 预算及 Organization 纳入企业版方案。Java 可将 D01 有效部门模型投影到 Team，并通过经验证的成员/Key 限制保留员工例外；不开放独立人工原生授权来源。auto_rotate 和外部秘密管理器仍不纳入范围。模型访问由 LiteLLM 原生执行，D01 仍由 Java 计算并同步。Java 业务审计与 LiteLLM Audit Logs 分开。

## 3 原生管理接口

PF01/PF02 待补：固定版本 Team/成员/Key 模型限制更新、撤销及缓存传播的准确 API/语义、单模型路由映射、空集阻断、所有旧/候选 Key 与实际实例范围核对。现有主体创建/Key 签发和预算调额接口通过不证明此链完成；先核对源码与真实接口再冻结适配，见[性能设计](litellm-native-performance-design-history-20261030.md#3-权限计算投影与生效)。

全部为服务端私网能力，浏览器/员工不能直接调用；目标 C 的字段/许可/错误合同重新验证；下表 B 已有能力只作为回归起点，不把 C 新字段静默发送给 B。

| 能力/方法 | 采用方式与限制 |
| --- | --- |
| POST `/model/new`；GET `/model/info`（含相应版本别名） | `NativeModelApiAdapter` 与 MODEL_REGISTER 命令已接入单次创建、持久发送占用及严格原身份查回，ACK 与 PROCESS_LOCAL 观察分离；完整实际成本、采用和资格仍未核验 |
| GET `/v2/model/info` | 分页/搜索可作原生资源查询，企业目录仍是授权业务投影 |
| PATCH `/model/{model_id}/update` 或 POST `/model/update` | 原生存在；只用于经验证的未使用资源修正，不原地改变已使用业务版本，两个入口不混用合同 |
| POST `/model/block`、`/model/unblock` | 普通管理员 DB 模型控制；文件模型不适用，不证明业务撤权或上游取消 |
| POST `/model/delete` | 原生资源无有效依赖/删除占用有效后退役；不删历史业务记录 |
| POST `/credentials` | 新确定 credential_name 的原生加密写；BETA schema 固定，不假定原生创建天然幂等 |
| GET `/credentials`、`/credentials/by_name/{name}`、`/credentials/by_model/{id}` | 服务端核对；掩码只作展示，不证明未知值或可回写，完整响应不下发 |
| PATCH `/credentials/{name}` | 原生存在；版本变化需验证。已被旧 revision 使用的资源不原地改密，新建候选版本 |
| DELETE `/credentials/{name}` | 引用核清后销毁，结果未知先查原名称与实际配置 |
| POST `/key/generate`；GET `/key/list`/`/key/info`；POST `/key/delete` | 复用现有适配，扩可信 User、Team/Organization 和完整祖先 Tags 关联以接原生共享预算；固定期限/非空模型集/受控路由，无管理权限；创建用 organization_id，key/list 完整回读用 org_id |
| POST `/user/new`、`/team/new`；GET `/user/info`、`/team/info` | 员工 User 配 null+1mo；Team 绑定企业 Organization、不重复部门金额限制；不授原生委派管理权 |
| POST `/organization/new`；PATCH `/organization/update`；GET `/organization/info` | 企业独立原生 Organization/Budget，必填正额度；不能用实例全局预算代替 |
| POST `/tag/new`、`/tag/update`、`/tag/info` | info body 为 `{"names":[...]}`，按名称返回对象；每部门独立稳定 Tag/Budget，全部后代 Key 共同绑定；额度修改优先实体端点以使用原生广播 |
| POST `/budget/new`、`/budget/info` | info body 为 `{"budgets":[...]}`，返回数组；Organization/Tag 创建前显式配置月度周期和未来 budget_reset_at，再绑定 budget_id；后续额度不重发周期 |
| POST `/user/update`、`/team/update` | 员工额度只改 max_budget，Team 用于归属管理；目标版本字段/成员变更及缓存行为回归；部门额度通过 Tag 更新 |
| coordination Redis 配置与 Pub/Sub | 显式配置共享 `general_settings.coordination_redis` 用于原生预算协调；原生实体缓存广播逐层核验，有缺口时 Java 才补受信通知。旧 B 的 team_id 补发不是 C 的 Tag/Organization 协议证明 |
| POST `/cache/delete`、`/cache/flushall` | 模型响应缓存接口，不采用它们刷新部门预算鉴权缓存 |
| 全局预算/原生成本配置、spend 查询、CustomLogger hooks | 采用已验证官方配置/查询/回调合同；不是 Java 余额接口。实例全局预算不替代企业 Organization；本方案采用原生预占保证范围 |
| `/health/test_connection`、`/health` 等 | 连接/健康子证据，有些会实际调用 Provider；不能绕过累计费用门禁或替代真实 native suite |

### 3.1 管理观测来源与缺口

固定 C 的前端与后端逐项证据、页面覆盖状态及六列字段映射见[管理前端设计](litellm-management-frontend-design-history-20261030.md)。新增观测路径是待实现 Java 合同，不表示现有 `/enterprise/ai/*` 已接通。

| 原生来源 | 可用设计与限制 |
| --- | --- |
| GET `/organization/info?organization_id=`、GET `/user/info?user_id=` | Organization 根 spend/关联 Budget 与 User user_info 的 spend/额度/周期；Organization 嵌套 Budget 不含 reset，按其 budget_id 查 /budget/info 完整周期并核对关联；主体和字段存在性逐项实测 |
| POST `/tag/info`、POST `/budget/info` | Tag info 的嵌套 Budget 可供额度/周期读取，但不返回 Tag 自身 spend；Budget 本身无 spend。部门当前周期消费来源尚缺，不能用日统计代替权威当前周期计数 |
| GET `/{user\|team\|tag\|organization}/daily/activity/aggregated` | 日统计的费用、请求、成功失败、输入输出/缓存 token、总耗时/有效次数；上海日界、筛选/分页、零值 presence 及采集完整性待验；无业务取消/UNKNOWN、Provider 重试总数或 P95 |
| GET `/spend/logs/ui`、`/spend/logs/ui/{request_id}` | 原生请求、调用、部署、耗时/TTFT 与费用关联；包含正文的响应必须服务端裁剪。litellm_call_id 可由客户端设置，不能作为可信唯一关联 |
| GET `/key/info`；GET `/health`、`/health/history`；POST `/health/test_connection` | 只读 Key 诊断与定向健康证据；不回传 Key/hash/完整 metadata，不把连接检查等同完整 suite；可能产生上游费用 |

所有金额都需核对人民币有效成本身份；原生 spend 不等于供应商实际扣款。未找到可靠的全部在途预占管理查询，准确可用金额留 null，Java 不读取/修改内部 counters 来补账。本期核对 Tag spend 缺口及可得原生统计/日志；采集完整性水位、完整 Provider 尝试覆盖和正文完整性属于后续合同。MF09 整项以及其他 MF/V 中依赖新可信采集的部分延后，本期只验现有来源和未接入状态，不以原生接口存在宣称完整观测。

## 4 模型发布和成本来源

确定 DB API 为受管模型唯一写入口，`config.yaml` 只含基础设施配置。Java 业务版本三元组对应稳定原生 deployment/路由，候选通过实际采用核对和受限检查后 CAS 业务活动指针。旧包和新 API 不写同一模型；不把在线接口视为跨副本原子激活。

V044 已实现内部 MODEL_REGISTER 命令、不可重置发送占用与原 operation worker：只注册已冻结业务候选，PG 事务外至多发送一次，丢回包/接管只查原部署；取消与凭据封锁保留未知清理。直接 ACK 和 PROCESS_LOCAL 观察分开保存，都具备仍停在采用未核验，不写活动指针。V045 已接入显式版本头的 M05/M06/M07、M09/M10/M11 原生合同。M07 固定原生凭据来源，未定价草稿即计入引用保护；M11 原子保存 CNY 成本声明/依据、独立部署候选和原 MODEL_REGISTER 操作，回放只返回原收据。当前三类平坦 token 成本只是候选，目录/来源标为 DECLARED_UNVERIFIED/PROVIDED_UNVERIFIED；完整实际有效成本、服务集合采用及激活仍待完成。旧合同不会读取这些原生版本。

新价/新凭据创建独立候选配置，旧 deployment 不覆写。价格元数据映射原生成本字段，LiteLLM 自行计算和更新 spend；Java 只保存来源/配置版本及原费用关联。首期统一人民币模型价格/预算/消费/展示，核对自定义价格实际采用；不做汇率换算。自然月从 User/Tag/Organization 创建时建立，迟到费用、UNKNOWN 金额释放和估算偏差按已确认的原生语义；Java 核验缓存，必要时补原生通知，不回填或计价。企业及任意祖先额度的 Organization + Tags 映射见[专项设计](litellm-enterprise-budget-design-history-20261030.md)；历史成本冻结仍按 D02-GAP-03 验收。

原生 Router 会补齐全局目录中的 cache/分层/off-peak 等费项，目录刷新后重新登记 deployment 成本，因此必须核对完整有效成本快照和目录身份，而非仅保持资源 ID。原 B 的 `LITELLM_LOCAL_MODEL_COST_MAP=True` 可使初次加载和 refetch 使用镜像内本地目录；此行为在目标 C 重新验证，同时控制目录字节及重载，实测两价并存/刷新/重启/迟到事件保持原成本身份。详见[详细设计 2.3](litellm-a04-detailed-design-history-20261030.md#23-模型成本配置与默认)；原生不能保持则 D02-GAP-03，不用 Java 公式补齐。

预算特殊值按[详细设计 2.4.1](litellm-a04-detailed-design-history-20261030.md#241-预算特殊值与原生映射)：企业必填正值，部门/用户可选 REMOVE 恢复 null 并保留主体/spend/周期；数值 0 产品含义未决返回 REQUIREMENT_GAP。旧 B 的 User/Team 结果不代替 C 的 Organization/Tag；新 Tag 正额度显式周期路径已有证据，不限额首次设限、REMOVE、缓存及次月重置按 EB04 验收。

P05 已按显式原生版本头读取业务 PG 的脱敏意图/观测事实，保留未知引用和未核验采用；页面可刷新并查看原操作。固定源码凭据按名称查询读进程内列表，DELETE 没有完整引用保护，V043 已接入业务 PG 的显式原生模型关联、取消后的引用封锁和未知退役依赖；登记数量只表示已登记的业务引用，P09 仍待原生删除意图、完整引用及全服务集合核对。

新秘密的原意图与一次发送 CAS 属于 Java 业务边界，不是原生 create 幂等能力。目标按 S03 退出 O08 同值恢复、专用内容 HMAC/规范化/密钥环；只有共用发送锁/CAS 确认 NOT_STARTED 并终态取消后，才按当前权限/版本/预览，以新命令/候选重新输入。取消回执未知先查原号；SEND_CLAIMED/UNKNOWN 仅核对及适用清理，不以新意图绕过。保留通用命令历史核验、ACK/引用保护；本地配置就绪不等于授权或采用，P09 不因此开放，见[详细设计 3.2.1](litellm-a04-detailed-design-history-20261030.md#321-原生凭据意图与取消后重提)。

## 5 B/C 差异与许可边界

| 范围 | B 与 C 的已知差异 | 本方案处理 |
| --- | --- | --- |
| credential 更新 | B 名称必填且存在改名逻辑；C 允许省略名称但拒绝改名，增加 display_name | 新目标仍用固定名称/新版本，C schema 重新验证；旧 B 兼容不发送新字段 |
| 字段删除 | B 不具 C 的 credential_values_to_delete 合同 | C 新能力先验后用，不拿 null/空值冒充删除；未通过仍要求完整重输或说明缺口 |
| 来源字段 | C 增加 db/config 来源提示 | Java 仍保存资源关联并核对 C 原生来源，受管模型只走 DB |
| 健康/模式解析 | 两版有解析和凭据继承差异 | C 作为目标版本重新测试，旧 B 的通过不自动继承 |
| Team 模型权限 | 两版普通源码均有 premium_user 检查 | 不设置付费 team-scoped 模型管理字段；部门授权仍是 Java 业务规则 |

根 LICENSE 与 enterprise/LICENSE.md 区分普通代码和企业代码；Organization/Tag 预算纳入企业能力前提。开发测试 mock 只作有界行为证据，正式企业版验收使用有效试用或正式授权及原版授权检查，生产按有效企业许可执行；不把企业能力写成 OSS 无许可能力。详细边界见[专项设计第 2 节](litellm-enterprise-budget-design-history-20261030.md#2-版本许可与验收边界)。

## 6 当前实现归属

以下列出组件归属；其中旧 hold/confirm/claim 说明保留对应实现版本，不是新增步骤。当前 V2 已接最小登记、Main 自动证明及一次最终准入，计次/激活/采用与发送占用统一提交；PF05–PF08 的查询、轮询、锁及辅助请求优化也已完成约定本机范围，依据见[当前验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。正式条件及其他产品接线按[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)分别跟踪。

| 现有部分 | 去向 |
| --- | --- |
| LiteLlmAdminAdapter、业务命令/版本/审计 | 复用并扩原生模型/凭据及主体预算关联，严格校验，不新建管理客户端体系 |
| GatewayProviderUsage/GatewayPricing/GatewayPricedAccountingService | 旧 Provider 用量解析、Java 计价和费用暂停生产依赖已撤下；不建立第二套费用/金额引擎 |
| GatewayAccountingService | 旧金额、预算账本、request/attempt 及正文容量实现已撤下；本期调用次数由原生 hold、活动时长由 generation clock 控制，UNKNOWN 不因 HTTP 完成释放 |
| Provider 独立加密卷 | 旧卷实现、部署挂载及数据库结构移出新安装；原生凭据只保留脱敏观测、版本与业务引用，不提供旧卷迁移 |
| deployment 包/容器/观察/接收集合 | 旧配置包与物理资源协调移除；原生 deployment、服务端进程/worker/fleet、停流及退役来源继续保留 |
| Main/private owner、task/generation/binding/lease/资格 | 继续承担业务归属、累计限额、签名、一次发送、回放和闭合；缺少真实资格仍拒绝，不以 ACK 放行 |
| 统一工作台、Goal、steer、技能/插件/MCP | 保留原 Main/app-server 路径；技能与插件配置由 Main 交给原生执行进程，不由 LiteLLM 加载执行。移除独立企业聊天公开桥接，复用内部业务服务 |
| 数据库与历史验证 | 新安装仅 V001–V008 与原生专用 V009；已有历史必须是当前清单校验和一致的连续前缀。旧 AI 库明确拒绝并需人工重建；旧报告保留日期和原有范围 |

## 7 接下来的验收

新增 PF01–PF08 按[执行计划](litellm-a04-implementation-plan-history-20261030.md#31-性能优化任务2026-10-25-采纳)接线，先证明原生授权同步替代能力和最终事务完整性，再移除旧逐请求 D01/独立发送领取。新架构重验网关 JSON/SSE 与桌面 SSE、并发仅剩一次、未知不重发及权限/期限拒绝；已有报告不替代新结果。暂无企业许可可继续开发隔离验证，正式许可/预算证据单列。

本轮清理先验证新基线安装/重复/失败回滚和旧库预检拒绝，再验证服务端原生控制、统一工作台入口、管理前端及边界检查。旧独立聊天验收中的拒绝、丢回执、原结果核对、换号和真实 Java 场景迁至工作台验证入口；历史报告不作为新入口已通过的证明。当前模型检查、激活、实际成本/采用核验及临时 Git 推理仍未完成，不在清理中补做；以下实际 LiteLLM 全链验收继续单独跟踪。

T08/X01 先对固定目标企业版镜像、真实 PG/Redis 运行原生 API/费用/预算合同；开发 mock 与正式有效授权的证据分列，增加 EB01–EB06；验证写后重载、原结果未知、费用事件关联、共享额度/适用层/未知估计/缓存失败。再 X03 真实采用/turn/dispatch，X02/T09 suite，T10/T11/T12/T13 完成全链。不存在以源码映射或旧 Java 测试代替新目标验收的阶段。

同时验证凭据 NOT_STARTED 取消/发送竞态、确认取消后新意图提交、SEND_CLAIMED/UNKNOWN 不重发；完整有效成本和预算特殊值保留。诊断首次/影响不明完整检查，后续按 S02 引用未受影响功能并验证当前成本/路由，费用状态按 S01 独立核对。真实 Electron 在创建 thread 前建立可信非秘密配置/受认证取密通道，固定 task 并领取/采用 Key；auth.command 隔离、轮换和 401 恢复仍单次上游由 X03/X01 取证，不使用占位 Provider 假设。

周期与缓存的隔离实测见[月度周期](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-monthly-cycle-validation-20261014/REPORT.md)、[缓存刷新](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-auth-cache-refresh-validation-20261014/REPORT.md)；源码/API 范围与结果不等同 Java 适配已经上线。原生估算偏低、跨周期消费和释放结果按新规则记录，不再作为实现旧保证的前置；未知价格准入、其余差异及独立付费验收门禁继续适用。

## 2026-10-27 检查与导出映射调整

Java 负责冻结变更影响/执行与引用计划、判定当前资格；Main/AI-free client/app-server 负责真实待测 case，LiteLLM 负责模型、认证/预算、实际成本和费用查询。仅改价格仍建立新 deployment 并验证新成本/路由/最小真实调用；未受影响功能通过引用原签名证据覆盖，不重写旧报告，不强制固定七请求。费用待核清不单独阻断资格/激活，但诊断撤权、Key 实际失效和当前执行收口仍必需；付费验收独立控制保留。

CSV 映射已于 2026-10-30 修订：显式新版本 POST /usage/exports 由 Java 按当前权限及可信 Organization 映射调用 LiteLLM 原生 `/organization/daily/activity/export`，返回原生字段和值，不额外添加字段，也不补文件 asOf、币种或耗时。其他原生范围/分组只按既定业务权限接入，不开放 Key 明细；L21 页面指标不要求全部进入文件。退出自定义 CSV 渲染、全 View 回传/HMAC、持久原件、双端 SHA 和新清理任务，保留输出前权限复核、容量和 CSV 安全验收；存量文件按原权限/有效期排空。原生导出接线及旧依赖退出仍待开发、待验收，细节见[T01 2.10](litellm-a04-t01-contract-checklist-history-20261030.md#210-企业概览即时-csv目标合同)。其他 S 项状态按业务审查和执行计划分别判断。

## 8 固定版本源码证据

S1–S13 为旧 B 的源码证据；C 企业预算与周期/广播的补充如下，静态存在不替代运行验收。

| 编号 | 文件与核对点 | 固定源码 |
| --- | --- | --- |
| S1 | 模型 CRUD、DB block/unblock、team 模型 premium gate | [model_management_endpoints.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/management_endpoints/model_management_endpoints.py) |
| S2 | 原生 credentials DB 加密/管理 | [credential endpoints](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/credential_endpoints/endpoints.py) |
| S3 | Key 基础参数与 tags premium gate | [key_management_endpoints.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/management_endpoints/key_management_endpoints.py) |
| S4 | 请求前预占、Key/Team/User counters、未知估计/释放路径 | [budget_reservation.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/spend_tracking/budget_reservation.py) |
| S5 | 认证后的原生预占配置 | [user_api_key_auth.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/auth/user_api_key_auth.py) |
| S6 | 原生 response_cost/spend 及回调 | [proxy_track_cost_callback.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/hooks/proxy_track_cost_callback.py) |
| S7 | 官方业务扩展接口 | [custom_logger.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/integrations/custom_logger.py) |
| S8 | 固定版本、许可范围 | [pyproject.toml](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/pyproject.toml) · [LICENSE](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/LICENSE) |
| S9 | Router 成本缺项继承及目录刷新后 deployment 成本重新登记 | [router.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/router.py#L8656-L8756) · [重新登记](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/router.py#L9970-L9995) |
| S10 | 本地成本目录初始加载/refetch；开关不等于冻结所有重载 | [get_model_cost_map.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/litellm_core_utils/get_model_cost_map.py#L380-L386) · [初始加载](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/litellm_core_utils/get_model_cost_map.py#L629-L648) |
| S11 | 全局零预算关闭及不同层耗尽检查；预占正值条件另见 S4 | [auth_checks.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/auth/auth_checks.py#L778-L787) |
| S12 | Team 更新本地缓存、User 预算更新广播、原生鉴权失效通道 | [team_endpoints.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/management_endpoints/team_endpoints.py) · [internal_user_endpoints.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/management_endpoints/internal_user_endpoints.py) · [auth_cache_invalidation_pubsub.py](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/common_utils/auth_cache_invalidation_pubsub.py) |
| S13 | 原生前端 Team 保存调用更新并重读页面数据，不补网关跨 worker 失效 | [TeamInfo.tsx](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/ui/litellm-dashboard/src/components/team/TeamInfo.tsx) · [networking.tsx](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/ui/litellm-dashboard/src/components/networking.tsx) |

当前官方说明作辅助，不把新版本字段直接发送到 B：[OSS/Enterprise 对照](https://docs.litellm.ai/docs/enterprise)、[模型管理](https://docs.litellm.ai/docs/proxy/model_management)、[预算](https://docs.litellm.ai/docs/proxy/users)、[费用记录](https://docs.litellm.ai/docs/proxy/cost_tracking)、[hooks](https://docs.litellm.ai/docs/proxy/call_hooks)。固定源码 hash 与静态审计范围见 旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。

### 8.1 目标 C 的预算源码

以下路径固定在提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`：

| 范围 | 源码与核对点 |
| --- | --- |
| 企业预算 | [organization_endpoints.py](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/organization_endpoints.py)：Organization/Budget 创建及额度更新 |
| Tag 与原生广播 | [tag_management_endpoints.py](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/tag_management_endpoints.py)：Tag/Budget 绑定及 evict_and_broadcast |
| 周期初始化 | [budget_management_endpoints.py](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/budget_management_endpoints.py)：显式 budget_reset_at 与 exclude_unset 更新 |
| 多层预占 | [budget_reservation.py](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/spend_tracking/budget_reservation.py)：User/Team/Organization/多 Tag counters、拒绝及释放；不等同 Java/PG 全层事务 |

运行证据及未完成项统一见[企业预算设计第 8 节](litellm-enterprise-budget-design-history-20261030.md#8-证据与完成条件)。

### 8.2 目标 C 的实际成本观察

以下依据固定 core 1.106.0 / enterprise 0.1.76、提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。上方 S9/S10 继续记录历史 B，当前成本实现依下表核对。

| 范围 | 固定源码与核对点 |
| --- | --- |
| 缓存/服务等级/off-peak/分层缺项继承 | [固定源码](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/router.py#L9187-L9337) |
| 原始成本 map 注册把数字字符串元数据转为数值 | [register_model / update_dictionary](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/utils.py#L3168-L3208) |
| 原 deployment 全成本登记及刷新重建 | [固定源码](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/router.py#L10443-L10604) |
| 实际 raw cost entry 覆盖 typed 信息的只读入口 | [固定源码](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/proxy_server.py#L14308-L14342) |
| 成本来源和加载身份 API；不含 serving-set 进程身份 | [固定源码](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/proxy_server.py#L19744-L19807) |
| 本地目录字节 Git blob 身份、强制本地 refetch 及 provenance | [固定源码](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/litellm_core_utils/get_model_cost_map.py#L61-L111) |
| 本地 refetch 不是禁止重载 | [固定源码](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/litellm_core_utils/get_model_cost_map.py#L383-L479) |

V046 与 M10 仅保留管理通道样本，不将声明 `dw_currency=CNY`、合成费率、同进程重载/重启或匹配摘要当作实际人民币来源/完整冻结/全服务采用证明。[当时的 1.106.0 清单检查脚本](https://github.com/Linnanli/dasWork/blob/e6fedbf91e79a8418070b4a8133cee3fba2a60bf/management/testing/native-source-contract/generate-cost-schema.py)


### 目标 C 的空 Router 成本回放本地增量

基线 `246c0e126b6ef09654af058a9f0cb966ad78c18d` 的 `ProxyConfig` 空列表路径（`proxy_server.py:7101`）省略 Router 参数，而 `router.py:1182–1194` 的非 null 分支才登记活跃回放。这个组合对首次空目录后新增 DB 模型不保留重载成本，不能把存在 replay 方法当作该路径已覆盖。集成补丁 `daswork-router-cost-replay-v1` 独立登记所有初始化完成列表的 Router；只对导出快照应用，完整清单与验证见 [runtime 补丁](../../management/litellm-runtime/cost-replay-v1/README.md)。该增量不属于未修改目标 C 的能力证据；固定 reference、企业授权、计价公式及币种门禁均保持。精确目标运行依赖、正式授权与全服务冻结/采用仍待验收。


## 9 历史实施接续

以下保留各日期当时的实现、夹具与验证范围。旧迁移编号、独立企业聊天接口及“下一步”描述用于追溯；当前入口、新安装基线和仍未完成的能力以第 6/7 节及分支拆分记录为准，不据历史通过结果认定本轮回归通过。

### 2026-10-16：M05/M06/M09/M10 原生只读展示

模型详情已增加显式原生合同的映射/价格列表与详情，展示未核验凭据来源、价格声明/依据和原生成本样本；503 保留已有记录，原生失败不回落旧接口。浏览器 3 项通过，包括真实原生空查询、明确的展示响应夹具及历史模型/价格回归；未声称真实原生正向写入或生效。M07/M11 输入页面、成本冻结/全部服务采用/激活和生命周期完整页面仍待完成。证据见 [模型只读页面阶段报告](../../management/testing/results/litellm-native-v1-model-read-ui-20261016.json)。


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

三次调用捕获的 14 个完整容器 ID、8 个卷及 2 个隔离网络均核对清理。417 项暂存内容与固定参考保持，付费推理仍 0 / CNY0.00、原 CNY1.00 上限不变。运行方式见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L486)，证据见 [本轮报告](../../management/testing/results/litellm-native-v1-public-http-20261016.json)。下一步继续真实浏览器正向入口、主体/Key 生产装配及可信 Main/client/真实 app-server，再补诊断/激活/退役和 T13。


### 2026-10-16：真实浏览器原生正向链（部分完成）

新增 opt-in Playwright 正向用例，使用真实 Chromium、打包前端/Java、业务 PG、独立原生 PG、两个 Redis 和已核验的固定目标 LiteLLM 镜像；原生管理通道走临时 CA/固定服务证书 HTTPS，不替换页面响应、不注入授权 mock、不调用 Provider。Provider/模型空草稿通过真实管理 API 准备；P05 凭据、M07 完整映射和 M11 三项合成 CNY 价格均从真实页面输入并提交。三个写请求分别只出现一次，均携带原生合同头；随后核对原操作、原生加密凭据/模型记录及业务不可变成本样本，未新增旧 secret 记录或价格项。

凭据写入回执不提升为采用证据；价格候选回读与声明匹配，但币种依据、冻结及实际采用仍待核验，注册操作保持 RECOVERY_REQUIRED / NATIVE_MODEL_CNY_SOURCE_UNVERIFIED，业务模型仍未启用。两次执行同一完整浏览器场景均通过；首轮保存证据时发现默认 HTML 报告记录合成凭据输入，已仅删除该轮生成 HTML、保留 JUnit/终端日志/无秘密运行时证明，并将原生 opt-in 报告限制为 list/JUnit、运行时证明独立落盘后复跑通过。trace/截图/video 保持关闭。测试类型和定向 lint 通过；本轮无产品代码变更，因此沿用上一轮已构建的前后端产物。

两次执行合计 14 个完整容器 ID、4 个卷、2 个隔离网络及对应标签库存均核对回收；复跑捕获的临时 TLS 目录也已删除。固定参考及原授权检查保持，417 项暂存字节保持；累计付费推理 0 / CNY0.00，原 CNY1.00 上限不变。此证据只补齐管理端真实浏览器原生写入，不等于有效授权 EB01–EB06、实际人民币扣费、完整费用冻结或全部服务采用。主体/Key 生产装配、可信 Main/client/真实 app-server、诊断/激活/退役及 T13 继续开放。运行方式见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L550)，证据见 [本轮报告](../../management/testing/results/litellm-native-v1-positive-browser-20261016.json)。


### 2026-10-16：原生主体生产装配与无授权查询恢复（部分完成）

`NativeManagementConfiguration` 在原有可选管理通道中装配 `NativeV1AdminAdapter`、`NativeSubjectService` 和 `NativeKeyBindingResolver`，主体装配显式要求 CNY；构造不发送原生写入、不签发执行 Key，也不要求交付 Redis。未启用管理通道时无需 TLS/主体配置。原生预算及 Key 元数据改用独立 `NativeProtocolJson` 保留数字和小数精度，成本证据复用同一编码器，公共金额字符串与安全整数展示合同保持。以真实项目 Jackson 模块复现预算小数和超过 JavaScript 安全整数范围的组织版本被编码为字符串，原失败证据保留；修复后数字类型、18 位小数、完整受信主体/祖先标签、原有严格解析和成本注册回归通过。错误 Key 回执的重复字段、尾随内容和非法 UTF-8 保持 UNKNOWN，不交付材料。

接入同时发现首次 setup 直接递增实例组织版本而未同步 AI 控制版本；真实并发初始化回归复现不一致，修复为复用 `store.bumpOrgVersion()`，在原事务中更新实例版本、控制版本/epoch 及组织变更 outbox，审计失败整体回滚。原生数据库 UTC 无时区时间的测试读取显式指定 UTC，未为断言修改生产周期。

扩展真实 `NativeManagementPublicHttpIT`，在现有公共 P05→M07→M11 链后，通过实际 Spring 主体服务连接同一精确安装运行时：首次创建独立 Budget，核对 100.01 原生数值、1mo 和冻结的未来重置时间；Organization 仍被原授权检查拒绝，CREATE_BUDGET 为 OBSERVED、CREATE_ENTITY 为 UNKNOWN，映射保持 PLANNED。再次处理只查询原 Organization，原生访问日志确认创建仅发送一次，原预算/原主体/原命令结果及原发送版本保持，改初始额度冲突被拒绝。Desktop 身份不能计划或初始化主体，未核验组织不能生成受信 Key 绑定，原生执行 Key 行仍为零。本项主体验证走内部生产服务，尚未新增主体公共 API，未完成执行 Key 签发/撤销路径迁移。

本轮保留 core 1.106.0 / enterprise 0.1.76 固定源码与授权检查，没有 license mock 或绕过，运行时使用已披露的成本重放补丁。有效授权 EB01–EB06、实际 CNY 费用冻结和预算执行仍未验收。下一步迁移 `GatewayCredentialIntentService`/`GatewayCredentialService` 及 `NativeCredentialConfiguration` 的实际执行 Key 路径：冻结原生模型/价格与受信完整组织快照，明确历史记录合同，在签发/领取/派发前复核并处理撤销；之后接可信 Main/client/真实 app-server，再完成诊断、激活、退役与 T13。实际独立回归数及资源回收记录见 [本轮报告](../../management/testing/results/litellm-native-v1-subject-assembly-20261016.json)，运行方式见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L586)。累计付费推理仍 0 / CNY0.00，原 CNY1.00 上限与 417 项暂存字节保持。


### 2026-10-16：执行 Key 原生合同与领取协调器（部分完成）

V047 为每条执行 Key 冻结合同：历史记录保留 LEGACY_PACKAGE_V1 与原路由；新原生记录固定 LITELLM_NATIVE_V1、原生模型/价格版本、受信任务员工和完整 Organization/User/直接部门 Team/全部祖先 Tag、组织版本及 policy epoch。未核验主体、缺失原生价格路由或失效的原始 Provider 凭据来源拒绝签发，不回落旧合同；未激活的原生候选不改变仍选中历史价格的合同。原生产意图、生成准备与可选 Key 运行时已接入该解析器，未新增签发公共入口。

签发仍先提交唯一 ISSUE_UNKNOWN 发送机会，再在 PG 事务外调用对应原生适配器；领取继续使用加密 Redis、单次 GETDEL 和临时字符数组清零。签发、激活、领取及其提交检查当前归属/价格/原凭据来源，组织移动、epoch/版本变化或凭据取消时拒绝继续使用。撤销和 UNKNOWN 清理按原合同与原快照查询/删除，即使当前解析器不可用也不重绑定或重发。历史未知结果不会因升级获得新发送机会。迁移不生成 Key、交付或资格记录；重复迁移及后段 DDL 故障回滚均已验证。

本轮 135 项不同场景通过，含新增 26 项真实 PG/加密 Redis + 明确原生 API mock、相关迁移/准备和 7 项真实公共 HTTP 回归；既有 LiteLLM 1.104.2/enterprise 0.1.71 仅用于历史合同回归，不算固定目标证据。开发过程中的编译、DDL 语法和夹具错误及修正保留记录。固定 core 1.106.0 / enterprise 0.1.76 参考源码及授权校验保持，没有 license mock 或绕过；本轮未运行目标环境正向执行 Key 推理，也未完成 Main/client/真实 app-server 采用、派发前复核及并发/轮换/重启隔离。主体公共工作流、实际 CNY 全费用/全部服务采用、有效授权 EB01–EB06、诊断、激活、退役及 T13 继续开放；A11 仍延期。累计付费推理 0 / CNY0.00，原 CNY1.00 上限及 417 项暂存字节保持。证据见 [本轮报告](../../management/testing/results/litellm-native-v1-execution-key-contract-20261016.json)；复现方式见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L605)。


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

2026-10-16 用户已接受“网关首请求确认”。启动真实 turn 本身不授予上游发送许可；网关对到达的已认证请求设置有界等待，Main 取得真实 turn ID 后通过受认证签名操作确认原 task/generation/binding/lease 与当前业务权限，确认和请求须指向同一受限 Key、原生实例及原 attempt。超时、退出、撤销、来源/关联不符均不得向上游发送。网关收到 Key 的认证请求才提供采用观察，本地 byte 消费、领取回执和 Main 自报均不能代替；该设计已确认，真实 Electron/native 正向链及 OS 进程来源仍待实现与验收。原生 `x-client-request-id` 为 thread ID，不能当成 turn、唯一请求或一次发送凭证。工具续接和多次模型调用各自按原逻辑请求/attempt 处理，401 恢复仍保证同 attempt 至多一次真实上游发送。


### 2026-10-16：当前预算调额页面与原命令查回（开发验证）

`/admin/budgets` 已接企业管理员专用 control → 预览 → 明确确认 → 调额受理 → 原操作进度。部门管理员维持范围过滤的只读视图；无 VERIFIED 映射显示未就绪，不出现提交入口。金额保持十进制字符串，拒绝零、指数、符号及格式超限；企业不能移除上限，部门/员工明确 REMOVE/null。仅提交业务对象与版本化原意图，不传原生 ID、消费、重置时间或币种，不建立金额账本。

预览失效、输入变化或版本变化必须重新预览确认；双击同步锁只允许一次提交。提交超时、5xx、错误回执及查询 404 只保留原命令编号查回，不保存重发回调。受理回执校验原命令、BUDGET_ADJUST、完整业务对象及 operationId；顶部查询操作可返回对应预算对象/原进度。RECONCILE/CANCEL 仅依据重新读取的原操作当前允许动作，预算恢复页面没有 RETRY。来源瞬时故障保留原编号与待查弹窗，暂停新调额；失权或对象/身份/会话切换清除旧视图并隔离迟到结果。

写入回执、本地原结果观察与全部执行缓存采用分别展示，VERIFIED 不显示全部生效；币种、在途和精确余额缺口保持。当前币种未核验的原生数值不贴人民币标签。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。前端合同及验证边界详见 [调额页面阶段报告](../../management/testing/results/litellm-native-v1-budget-adjustment-ui-20261016.json)。浏览器正向调额使用明确页面响应夹具；真实隔离后端验证权限、未就绪与查询回归，不能替代有效授权的企业额度修改验收。上一阶段 195 项后端证据单独保留，不计为本轮重跑。

用户已接受网关首请求确认顺序；接下来实现受信 Main/真实 turn/网关有界等待的签名绑定，并补齐实际运行端来源、完整 CNY 成本/服务集合采用、诊断/激活/退役及全链验收。企业授权检查、固定参考和 app-server 保留；付费调用仍 0、费用 CNY0.00、原累计上限 CNY1.00 不变，不暂存、提交或部署，整体 Goal 继续开放。


### 2026-10-16：固定 LiteLLM 原生认证异常 hook（开发组件）

新增项目自有 ASGI 包与可选派生镜像入口：保留原生启动/认证/预算/企业授权检查，在原生配置加载后注册首位回调。只从实际单个 Bearer Authorization 值计算摘要；正文、metadata 或原生归一化 `api_key` 不能替代实际 Key。实际请求内的认证异常先关闭后续发送，再通过物理 mTLS、CA/主机名及原服务证书固定提交凭据级拒绝；只发送 schemaVersion 和摘要，原 task/generation 由 Java 保留映射决定。同一请求并发失败回调共用原控制请求；HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 终止原生 401 刷新重放，SSE 终止事件后不转发后续数据。

固定目标 core 1.106.0 / enterprise 0.1.76 中的原生启动、HTTP 认证、回调及 Router 本地合成 401 已验证；配置重试和 fallback 后仅发送一次本地 Provider 请求。mTLS 回执和正向 admission 仍为明确测试夹具，不能视为真实 Java/PG 或生产运行资格。控制端不可用时中断本次调用，但不伪造持久拒绝；跨 worker/generation 的不确定结果仍须与生产 admission 联验。

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](../../management/testing/results/litellm-native-authentication-hook-20261016.json)。


### 2026-10-16 原生认证终止至 Java/PG 联合验证

固定 core 1.106.0 / enterprise 0.1.76 镜像中的实际原生 Key，已覆盖删除、过期、封禁后的 Responses 认证失败，并通过项目 Python 回调、物理 mTLS、Java 入口和实际 PostgreSQL 取得原任务/generation 的不可变拒绝回执。数据库拒绝写入回滚时，调用仍中断且没有持久回执；移除注入故障后的显式新请求才写入成功。调用者直接提交已知 Key 摘要无法选中原任务。实际镜像清单及五个策略模块摘要逐例核验。

业务、运行端、价格准备和 Java 侧 Key 映射仍为明确内部夹具；原生 Key 由实际原生管理 API 创建。该结果不代表 Java 真实 Key 签发/交付、独立运行端资格、正常首请求确认/发送、Main/native 完整链或正式企业 CNY 预算验收。生产正常推理继续默认拒绝。Codex core/app-server、参考源码与企业授权检查未改；付费推理累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。命令、回归结果、失败记录与清理结果见[联合验证报告](../../management/testing/results/litellm-native-authentication-mtls-20261016.json)。


### 2026-10-17：首期签名生命周期后端合同

当前首期准入按用户确认采用 TRUSTED_MAIN_V1，独立证明/系统服务延期；Main 签名不构成进程证明。新增接口如下，均要求合法当前 Desktop 会话与永久任务归属，写入另需当前登记实例的限时签名。

| 接口 | 用途与边界 |
| --- | --- |
| `POST /desktop/ai/tasks/{taskId}/generations/{generation}/lifecycle/challenges` | 冻结 STOP 或 NATIVE_TERMINAL 原意图；不授发送权 |
| `POST /desktop/ai/tasks/{taskId}/generations/{generation}/lifecycle` | 提交 `{intent, challengeId, signature}`，消费一次并保留原回执；原准备编号、任务/代次、thread/turn、动作与结果均在签名范围内 |
| `GET /desktop/ai/generation-lifecycle-operations/{operationId}` | 当前永久所有者只读查回原元数据；不重做停止、不重新交付 Key |

STOP/已接受的 Main 原生结果均封禁该代次的新请求、确认、领取及 ISSUE/交付写入；未发送 hold 取消，已领取发送权保留 UNKNOWN 与累计占用。撤销、元数据查询继续可用。`fenceRecorded` 是该原操作效果，不能当作实时任务状态；MAIN_REPORT 不证明原生独立来源、Provider 已停止或费用已结算。task/generation 尚不自动 CLOSED，Main 自动签名上报、员工停止全链及后续任务闭合/续代仍待实现。此前阶段的独立资格与 401 去重扩展叙述按各自历史范围保留；当前首期独立证明延期、认证异常中断且不改 Codex core。

后端用例与限制见[验证报告](../../management/testing/results/litellm-native-generation-lifecycle-20261017.json)。无企业授权时的受限 Key 签发拒绝仍保留，不修改 license 检查，不伪造 Org/Tags/预算；正式企业/CNY 预算及 AT-PIPE/AT-BUNDLE 发布验收继续开放，付费调用累计 0 / CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：Main 生命周期调用方接线

生命周期接口现由生产 Main 自动调用：员工停止触发 STOP，实际保存的原生 COMPLETED/FAILED/INTERRUPTED 触发 NATIVE_TERMINAL；完整意图先原子保存，再请求限时挑战并签名一次。停止不等待远程响应；较晚返回的原准备回执保存后仅用于封禁，不能继续执行。UNKNOWN 不生成终态。Main 当前实例/原会话核对、回执严格原范围校验、本地共享编号命名空间与不可变回执同时生效。

POST 响应丢失和员工显式核对仅 GET `/desktop/ai/generation-lifecycle-operations/{operationId}`；重载、重复停止与较后合法登录均不补签、换号或创建新 turn。Main 私有记录不扩展 Renderer 原始控制接口。`fenceRecorded` 仍不是任务闭合或 Provider 停止/结算证据，task/generation 原状态、UNKNOWN 和累计占用保持；首期 TRUSTED_MAIN_V1、runtimeQualified=false、processGeneration=null，独立证明与系统服务后补。实际 Main/原生至本地权威/TLS 夹具验证与真实 Java/PG 后端阶段各按其证据范围解读，不能拼接成正式企业正向验收。

详见[Main 生命周期接线报告](../../management/testing/results/litellm-native-main-lifecycle-20261017.json)。Codex core/app-server/rollout-trace、固定参考与企业授权校验不改；正式企业 CNY/预算和发布门禁保持，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。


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


### 2026-10-17：代次闭合 API 增量

| API | 当前合同 |
| --- | --- |
| `POST /desktop/ai/tasks/{taskId}/generations/{generation}/closure/challenges` | 本人原正常会话/业务实例，对原完整意图发短期挑战 |
| `POST /desktop/ai/tasks/{taskId}/generations/{generation}/closure` | 签名一次消费；原来源及未决操作核对，原子回执/计时/代次/task 版本/审计 |
| `GET /desktop/ai/generation-closure-operations/{operationId}` | 只读原不可变结果；本人新正常会话可查，无凭据或执行授权 |

版本为 `DESKTOP_GENERATION_CLOSURE_V1`，完整签名绑定原 `MAIN_NATIVE_TEXT_ACTIVITY_V1`。仅支持证据完整的纯文本原代次；未激活完成、实际发送未知、工具或活动证据缺失不能闭合。接受结果的 task/generationClosureState=CLOSED，Provider 停止及费用结算继续 UNKNOWN，runtimeQualified=false、executionAuthorized=false。业务拒绝保存原错误和版本，不因迟到结果改写；累计限额/未决结果/费用不重置，不返回新代次授权。Main 调用本 API 及整链验收尚未完成。

服务端实现与真实 PG 验证见 [闭合合同报告](../../management/testing/results/litellm-native-generation-closure-20261017.json)。


### 2026-10-17：Main 闭合 API 消费边界

Main 已调用原代次 closure challenge/POST/GET。挑战前必须持久保存原意图；请求绑定原 preparation、接受的 NATIVE_TERMINAL、完整活动和当前原 task 版本。POST 只一次，丢回执及拒绝只 GET `generation-closure-operations/{operationId}`；恢复生命周期结果不触发闭合命令。

现有企业 chat read/list 仅投影 `closure={state,closedAt,upstreamStopState,costSettlementState}`，state 为 UNCONFIRMED/CLOSED/REJECTED，后两项始终 UNKNOWN。不增加 Renderer 签名或原生协议入口；原生终态、task 闭合、上游停止与费用分别核对。真实 Java 对夹具 Key 的拒绝不能记为业务 Key 成功验收，下一代次尚未开放。实现及验证见 [Main 闭合报告](../../management/testing/results/litellm-native-main-closure-20261017.json)。

### 2026-10-17：后续代次准备合同扩展

| 功能 | 原接口及新增约束 | 当前完成边界 |
| --- | --- | --- |
| 同一任务第 N+1 代准备 | 原 generation challenges/POST，签名 `resumeFromGeneration=N`、原 task/thread 和当前版本；V058 关联原 ACCEPTED 闭合回执 | Java/PG 原子准备及 Main 严格回执合同；员工输入和 Main 多代执行编排待接通 |
| 原操作恢复 | 原 `/desktop/ai/operations/{operationId}` 只读 GET | 原 PREPARED/REJECTED 不变，不重签、不准备第二次、不启动 turn |
| 跨代累计限制 | 原冻结 task policy 与 PG 所有代次计数/计时 | 调用、失败/未核清调用、已闭合及时下代时长累计；限额拒绝保存原回执；不清零 UNKNOWN |

后续回执 `preparation.generation` 为签名上一代加一，必须含 `predecessorClosureOperationId`；首代保持该字段缺省。新代使用新 binding、lease、credential 和真实 turn；数据库约束阻止跳代、分离前代闭合、旧 turn/凭据复用及 CLOSED 历史重开。当前只支持 REUSE 未污染纯文本 thread。真实受限 Key 正向全链、员工续聊、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE 和有效企业授权下 CNY 验收仍开放。来源、夹具及回归边界见 [验证报告](../../management/testing/results/litellm-native-generation-continuation-20261017.json)。

# 企业治理策略适配合同 V1

2026-10-17，W04-1 的源码适配基础。产品要求仍以 [PRD](../product/v1.0/prd.md)、[A08 交互](../product/v1.0/interaction-spec.md#a08-策略编辑与发布)和[实施门槛](../product/v1.0/implementation-readiness.md)为准。

## 当前交付与未接入位置

Main 目录新增严格策略合同、真实 AGT 逐规则适配、样例校验和当前权威绑定的加载器。固定官方提交 `5233029078c6d90ed2d9e4bc6875e87e504291dd`，上游 TypeScript SDK 5.0.0；仅纳入未改动的 policy.ts、types.ts、protocol-facets.ts 及 MIT 许可，来源与摘要在 desktop-app/vendors/agt-policy-source/upstream.json。

这是选定源码子集，不是完整 SDK 安装。程序化加载与对象等值条件使用真实 PolicyEngine。没有开放 SDK 的 YAML/文件载入、表达式、协议提取器扩展、外部 backend、默认冲突合并或内存 rate limit。Main 适配代码与固定源码已单独打包，在真实 Node/Electron 中运行合成策略；尚未接入生产 Electron 主入口、A08 发布/读取 API、工具 Registry 或八阶段实际消费点，不据此声明生产策略已生效或工具治理完成。

## 严格策略文档

仅接受 schemaVersion=1、adapter=AGT_FLAT_RULES_V1、combination=DENY_CONFIRM_WARN_ALLOW_V1。文档绑定 enterpriseId、policyId、revision；revision 为正十进制字符串。未知字段、不支持动作/裁决/组合、重复规则 ID、非法单操作确认及非法有限限额均拒绝。

rules 为 1–256 条；每条包含唯一 ruleId、适用 stages、when、decision、reason，可选 confirmation。ruleId 为稳定大写字母/数字/下划线/连字符，条件仅为下述已定义标量字段的严格等值匹配；没有正则、脚本、自由表达式或通配放大入口。空 when 可以表达适用阶段的一般规则，但其 ALLOW 仍不能替代授权或扩大权限。

| 阶段 | 当前合同允许的动作 |
| --- | --- |
| TASK_START | TASK_ADMIT |
| INPUT_ASSEMBLY | INPUT_BUILD、ARTIFACT_LOAD |
| MODEL_PRE | MODEL_SEND |
| MODEL_POST | MODEL_RECEIVE |
| TOOL_PRE / TOOL_POST | FILE_READ、FILE_WRITE、COMMAND_EXECUTE、MCP_CALL、PIPE_CALL |
| FINAL_OUTPUT | OUTPUT_DELIVER |
| CLOSE_INTERRUPT | TASK_CLOSE |

这个词汇表只定义校验输入，不能充当“这些入口都已接入”的证据。未来入口若不能映射须更新受支持合同和检查，不得将未知动作改名为现有动作后默许。

单次 facts 必须包含 stage、action、resourceRef、workspaceRelation、classification、destinationKind、destinationRef、artifactState，不接受正文、文件内容、任意路径、模型自报权限或原始 SDK 配置。执行所有者必须根据真实资源、当前权限和登记目录构造这些值，不能直接信任模型参数。resourceRef/destinationRef 是稳定业务引用，名称不是授权；现有实现不核验其登记状态，登记和权限检查仍待接入。

数据类别为 PUBLIC、INTERNAL、RESTRICTED、UNKNOWN、SECRET；目的地为 LOCAL、MODEL、TOOL、USER，模型与工具实际出口分别标记。SECRET 直接拒绝，UNKNOWN 的非 LOCAL 目的地直接拒绝；撤回/未知制品直接拒绝。这些最低拒绝条件不能被一般 ALLOW 覆盖。已知类别也仍须客户 D04 的分类映射、目的地登记与当前授权，不能仅凭枚举已知就外发。

limits 必须显式填写工具总量、并发、活动秒数、连续技术失败阈值、冷却秒数、探测并发，均为有限正安全整数；并发不大于总量，探测并发不大于并发。没有生产默认值，测试值不是 D06 部署阈值。适配器只验证其形状，不负责累计计数或熔断执行；生产发布还须检查部署阈值和执行能力，不能把形状合法当成已执行限额。

## 真实 SDK 与产品合并

每个适用规则分别进入真实 PolicyEngine，程序化 loadPolicy、单规则、default_action=deny、显式 DenyOverrides。无命中用 SDK 的匹配标识区分，不能将其默认 DENY 当作命中规则。核验返回的规则/策略标识、裁决、allowed、理由、限流和审批字段，异常形状或异常退出返回判断故障 DENY。

取得全部命中后，产品适配器独立合并 DENY > CONFIRM > WARN > ALLOW，不使用数值优先级或第一条匹配。同级最高裁决的理由按 ruleId 稳定排序，全部命中规则保留。同级确认取最短 TTL；DENY 不产生确认许可。无命中、未知输入、SDK 故障与计算超时分别返回固定故障码，不记录原 SDK 错误或输入正文。

同步固定代码有文档条目/字符串上限，决策开始及 SDK 返回后检查 1 秒计算期限，超期结果不交给消费方。这不是隔离恶意 SDK 或杀死不返回计算的监督器；完整 SDK/扫描器/其他必需组件的外部故障边界仍须分别证明。加载源另有可取消的期限。

CONFIRM 只允许 TOOL_PRE、scope=operation、TTL 为 1–300 秒。这里返回的是待确认裁决；未建立可消费确认票据，也没有执行工具。后续确认所有者须绑定 operation、参数摘要、当前授权/策略版本，期限还须不超过剩余授权，并且一次消费、再次检查。TOOL_POST 不能靠新确认替代已经发生的副作用检查。停止/撤权等收紧操作本身不得因策略拒绝而无法清理。

## 样例及加载状态

samples 为 2–512 条，至少包含 ALLOW/DENY，出现 CONFIRM/WARN 规则时须追加该裁决样例。样例标识唯一，预期规则引用必须存在且不重复。每个样例返回真实裁决、全部命中、最高等级理由、故障及最短 TTL；决定或命中集合不同均失败。只有校验形状、覆盖必要样例及实际样例通过，加载器才可能进入 LOADED。

摘要为严格解析文档的规范 JSON SHA-256：对象键排序、数组顺序保留、省略未提供可选值；不使用对象属性顺序作为版本身份。加载器从业务所有者取得当前 enterprise/subject/session、authorizationVersion、policyId/revision/digest 和到期时间。该权威必须来自已认证业务来源，不能由文档自身、Renderer 或模型声明提供。readPolicy 不替代 currentAuthority 的可信来源。

状态为 UNLOADED、LOADING、LOADED、FAILED。刷新首先清除旧策略；源异常、超时、取消、身份/摘要不符、样例失败或同版本不同内容均失败关闭，没有旧策略兜底。会话或授权版本变化、过期、signal 取消在计算前后分别核验，迟到结果不能覆盖后一次刷新。所有查询只返回状态/原目标版本和固定原因，不返回文档、正文或底层异常。

同版本内容防改写记录目前仅在加载器内存中，不代表服务端不可变发布、撤回或跨重启防回滚。生产接入前仍必须建设 A08 不可变发布、完整适用范围、强制检查能力清单、可信当前版本读取和实际加载反馈；缺必需入口支持不得发布。当前没有把这些权威回调接到占位生产接口或合成准入开关。

## 验证入口

- Desktop lint、typecheck、test；test 新增 test:governance-policy，固定校验源码/许可证摘要、单独打包真实适配器并运行 Node 合成样例。
- `npm --prefix desktop-app run verify:governance-policy:electron`：额外启动真实 Electron，在临时 userData 下运行同一适配器；不是生产界面、实际工具或发行包验收。
- 生产文件/命令/MCP/Pipe 仍未因此开放。W04-2/3/4、A08 正式界面、单操作确认、累计限额、撤权、OS 隔离及 AT-PIPE/AT-BUNDLE 继续开放。


## 2026-10-17 后端发布与当前目标增量

不可变草稿验证/预览/发布、历史复制及 Desktop 当前适用目标读取已实现，详见 [后端合同](enterprise-governance-authoring-contract.md)。服务端关闭条件求值与真实 Main/固定 AGT 源码在 Node 中完成 108 次结果及摘要一致性校验。该增量替代上文“尚无服务端持久发布/读取 API”的历史状态描述；Main 生产接线、所有适用目标聚合与实际加载反馈仍未完成。

八类所需资格投影当前没有生产实现，实际 API 如实阻断发布，不能将测试夹具当作客户分类、目的地、D06 限额、入口/打包覆盖或客户端盘点证据。当前 API 本身也不授予执行权限。工具执行、操作确认和 AT-PIPE/AT-BUNDLE 保持开放。


## 2026-10-17 Main 完整当前目标加载增量

Main 主入口已接入 EnterpriseGovernanceService，复用真实私有会话观察者、退出清理和固定 `/desktop/ai/governance/current` 业务 GET。正常会话采用后立即读取，之后每 15 秒刷新；响应严格绑定当前企业/员工/会话、完整唯一策略集合和冻结动作范围。读取最多 3 MiB、严格 UTF-8，整个读取与全部加载最多 5 秒；权威有效期取服务端期限、会话期限、请求开始后 30 秒三者最小值。生产只允许 HTTPS，开发配置才允许 loopback。这里没有独立进程证明，仍为 TRUSTED_MAIN_V1。

每次刷新先清除旧可用集合。所有当前目标都经既有真实固定 AGT 加载器完成文档形状、身份/摘要、实际样例和当前权威检查，全部成功后集合才进入 LOADED。空集合、缺资格/文档、单条失败、取消、过期、会话切换和迟到结果均不能产生部分允许或旧版本兜底。服务层跨刷新保留最多 4096 个已加载版本的摘要记录，超限明确拒绝；这仍是内存防改写，不能声明跨重启防回滚。

按动作范围选择适用策略，命中和理由保留原 policyId/revision，防止相同 ruleId 相互覆盖。稳定顺序合并 DENY > CONFIRM > WARN > ALLOW，同级确认取最短 TTL，计算前后再核对完整集合归属。无适用策略拒绝。loadStatus 只返回原版本、摘要、权威元数据和固定原因，不返回策略文档或 token。

该缓存仅支持策略加载；15 秒轮询、最多 30 秒的读取权威不代表实时撤权或实际执行权限。未来执行入口仍须在操作时核验当前业务权限与版本。当前没有服务端加载反馈持久化、Renderer IPC/正式 A08 页面、实际工具/模型消费点或单次确认票据。八类生产资格来源仍为 0/8，公开发布保持真实阻断。

lint、类型检查、67 项治理定向检查、构建及实际 Node/Electron 本地 HTTP 检查见 [本轮报告](../../management/testing/results/litellm-governance-current-loading-20261017.json)。默认 npm test 出现两个未改动用例失败后被主动中断，退出 143，没有完整摘要；后续按仓库已有方案将单元项目与每个本地 Git 集成文件分进程完整运行，并补跑全部原 test 后续检查。未修改期限、断言、重试或跳过，不将首轮退出码改写为成功。运行检查使用实际 Main/加载器/固定 SDK 与真实 HTTP；账号、策略、限额、资格和服务端权威为明确夹具，未启动完整生产 UI/Java，不能替代生产联验或 AT-PIPE/AT-BUNDLE。


## 2026-10-17 Main 加载反馈持久化增量

实际 Main 加载状态已接入原登记实例的专用 Ed25519 签名，上报固定 Desktop 接口；服务端复核当前来源/账号/实例/版本/完整目标和资格，按实例保存最新状态，用递增序列拒绝旧报告覆盖。当前 Web AI 管理员可查询原报告、原收据、当前目标和失效原因；完整客户端盘点覆盖标为 UNKNOWN，不把登记数称为在线/安装总量。该增量替代上文“尚无实际加载反馈持久化”的历史状态，但正式页面、完整盘点和执行控制闭环仍待完成。

合同见 [加载反馈合同](enterprise-governance-load-feedback-contract.md)，验证及未完成项见 [本轮报告](../../management/testing/results/litellm-governance-load-feedback-20261017.json)。反馈不授予执行权限，不证明原生进程或完整发布包；首期 TRUSTED_MAIN_V1、独立证明延期、生产资格来源 0/8 和相关发布阻断保持不变。

# DasWork v1.0 研发交接与可行性验证

本附件面向实现管理系统及 desktop-app 企业接入的开发者，补齐正式业务决定、原生执行交接、版本化可行性证据、研发任务与可执行测试资产。2026 年 10 月 5 日：业务基线已由用户确认，暂停恢复已明确；协议接入和部分 AGT 模块已实测。管理系统原型及明确工作包可以继续；原生后台终端停止已有实测路径，不再以独立执行监督器方案确认为开工前置条件。全入口治理、跨平台和真实端到端仍须通过发布验收。

配套 [PRD](prd.md)、[页面交互](interaction-spec.md)、[数据与验收](prototype-acceptance.md)。本附件不改写冻结 v0.9 来源，也不重新设计已基本完成的通用 Agent 日常能力。

2026-10-15 范围修订：以[企业预算设计](../../specs/litellm-enterprise-budget-design.md)及[管理前端合同](../../specs/litellm-management-frontend-design.md)为当前费用/预算实现输入。删除历史预算快照与人工费用核对工单的设计及开发任务，不保留延期任务；只读查询原请求/操作及刷新原生来源继续保留。A11 可靠正文链和模型调用跨系统可信事件采集保留设计、延后开发，本期不做，不计本期验收/发布门禁。本期 A01/A03/A05/A09 只使用已核验原生统计/日志和现有受信业务来源；完整 Provider 尝试/重试、业务端到端百分位、逻辑结果全量分布及采集水位无来源时显示未接入/未知，不新建采集链填齐。可核验原生网关耗时/TTFT 仍可展示，原生调用成功率不能改名为业务完成成功率。预算/Key 受信绑定、授权/撤权、一次发送、UNKNOWN 原结果查回以及原有 AGT 安全治理职责继续执行。AGT 工作包其余范围保留。下述旧 fixture、历史验证和原型证据维持原版本；涉及 Java 人工结算/释放、永久未知金额占用的断言须在后续开发时另行迁移，旧资产通过不证明新方案通过。

2026 年 10 月 6 日进展：隔离原型已实现 F03 开通、F04 预算及撤权、F05 策略治理联动，以及 A00–A14、E00–E07 的合成页面。真实 XLSX/ZIP 字节读取与 Blob 下载可用于交互检查；身份、网关、扫描、执行、账本和设备仍为模拟。启动与流程见[原型 README](../../../prototypes/prd-v1/README.md)，本轮状态测试、SSR、浏览器及视觉 QA 证据见[原型检查记录](../../../prototypes/prd-v1/design-qa.md)。新增覆盖记 P，不改变生产 S/N/I、工作包或下列技术阻塞状态。

2026-10-16 已确认认证异常时中断当前调用，暂不修改 Codex core，撤下本期跨 401 稳定调用编号扩展。首请求暂扣和 Main 签名确认继续执行。接下来须落实并验证网关终止错误、原 turn/generation 的后续发送阻断及 Main 失败显示；修复认证后由用户重新发起，UNKNOWN 仍只查原结果。普通 retry=0 不能证明认证恢复已关闭。当前已完成内部持久阻断、真实 native 终止错误、Main 失败显示/禁止连接恢复，以及新原生凭据冻结网关归属、首次已知 Key 失败无 hold 时持久拒绝的开发验证；真实原生/Java 的正常 hold 与实际员工 Main/Java 的签名签发拒绝已分别联验，但受限业务 Key 的同次成功全链仍待有效企业授权环境；独立运行端来源转后续，完整运行策略尚未验收，详见[架构 5.2.1](../../specs/litellm-integration-architecture.md#521-认证异常终止调用)。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](../../specs/litellm-integration-architecture.md#522-首期业务控制与独立证明延期)。

## 正式业务基线

原有 D01/D02/D03/D07/D08 基线的确认人：产品负责人（用户本次明确确认）；日期：2026-10-05；版本：v1.0-2026-10-05；机器可读规则见 `validation/fixtures/baseline.json`。D10 为 2026-10-08 新确认的首次部署规则，验收见 M00 和部署初始化检查，旧固定测试 fixture 尚未覆盖。

- D01：企业启用集合为上界；祖先部门、主部门、用户的显式允许集合取交集；拒绝优先。未配置继承、显式空集合拒绝全部。保存超上层集合时逐项拒绝。默认模型失权后员工重选，不能静默换模型。
- D02（2026-10-15 更新）：企业 Organization + Budget、全部适用部门 Tag + 独立 Budget、员工 User 使用原生联合约束，Team 只表示直接部门；首期 CNY 实际定价、Asia/Shanghai 自然月。创建时初始化周期，以后只改额度并保留 spend/周期/重置；估算/预占、迟到费用和失败/取消/TTL 释放由原生处理，不承诺实际费用零超额。业务 UNKNOWN 仍查询原结果，不能因金额释放重发；当前预算与历史用量分区，不做历史预算快照或人工费用调整。
- D03：历史记录保留发生时主部门及祖先快照；查询以该快照和查询者当前管理授权判断。员工调岗和组织移动不重归属历史，原管理员失去当前管理授权后也不能继续查询。
- D07：正文按每次请求的网关接收时刻起算，默认 30 天、可设 1–365 天；到期立即不可查，在线副本 24 小时内清理，备份最多额外保留 30 天。统计 90 天，治理事实 180 天；账本默认 365 天，未结清预留及核对依赖不因到龄删除。恢复备份后先执行到期清理再开放查询。客户特殊期限部署前另定，不作普遍合规承诺。
- D08：v1.0 不实现人类 MFA，不增加 MFA 注册/恢复页面、接口或测试工作包；要求 MFA 的客户不在当前准入承诺内。
- D10（2026-10-08）：全新实例在管理端显示 `/admin/setup`，由客户 IT 在网页创建首位企业管理员并直接设置个人密码。无初始化口令或其他附加访问控制；服务端在一次事务中只允许一次创建并持久化完成标记。完成后入口关闭，重启、升级和管理员失联不重开；生产数据不预置演示管理员。首次访问抢先创建风险由部署方接受，须及时完成初始化。此决定替代冻结 v0.9 的首管理员本机创建提案，不改变所有管理员失联后的既定本机恢复流程。

新来源固定 CNY 与业务时区 Asia/Shanghai，实际人民币定价必须在原生部署中核对；旧来源按原币种和合同只读保留。每笔 request/attempt 关联原生部署、有效价格身份及发生时组织快照；Java 金额仅作十进制来源投影，不新增预留上界、结算公式、费用工单或历史预算执行快照。未知价格不能按零启用。

## 原生执行的唯一交接规则

锁定协议没有通用 `turn/pause` 或 `turn/resume`。任务业务状态、原生 turn 状态和 operation 副作用状态分别存储；Main 是映射责任方，Renderer 仅显示业务结果。

| 用户情境 | Main 与协议动作 | 权威完成依据与后续 |
| --- | --- | --- |
| 活动轮补充目标 | `turn/steer` 带 `expectedTurnId`；当前授权和资源冲突检查在提交前执行 | 返回相同 turn ID；错 ID 不自动改投别的 turn，刷新并保留输入 |
| 普通断线重连 | `codex-chat:attach` 附着现有 run 并重放 journal；需要重取时 `thread/resume` 找到同一 inProgress turn | 不创建 turn、不重新预留、不重发工具；找不到活动 turn 则核对终态 |
| 宿主工具需要确认 | `item/tool/call` 进入 Main 受控 dispatcher；创建绑定 operation/参数摘要/授权版本/有效期的业务确认 | 确认只消费一次；执行前再次授权。拒绝或到期返回未执行结果，不能走原生审批分支 |
| 原生审批 | 仅对真实、仍未结案的 app-server server request 回应 | 绑定 request ID；重连不得制造第二份审批；过期不能回复一个已关闭请求 |
| 次数或时长耗尽 | 先封住受限新操作；Main 发 `turn/interrupt`，记录取消中 | `interrupt` RPC 返回或本地 active=false 均不等于停止；等 `turn/completed` 或权威读取，并另核对外部进程/操作 |
| 调整限额后继续 | 等旧 turn 终态且冲突操作核清，员工主动提交，重新授权再 `turn/start` | 新 turn、新代次；任务累计不清零；无污染可复用 thread，旧确认/租约不用 |
| 安全撤销或污染 | 先拒绝新授权及新操作，对在途请求中断 | 核清后必须 `thread/start` 干净上下文，再 `turn/start`；旧历史只读 |
| 30 秒未获停止证据 | 保留取消请求、最后权威状态及未决 operation，标为未知 | 禁冲突写入和自动重试；不同任务也不能绕过同资源冲突；迟到证据追加核对，不自动执行 |

所有异步回执带 taskId、threadId、turnId、generation、operationId（适用时）及 commandId；重复命令按 commandId 幂等。旧代次迟到回执只修订旧对象，不能完成新代次。并发的继续/取消由 Main 串行裁定，每任务最多一个活动代次。终态通知丢失时读权威 thread 并核对目标 turn；无法读取保持未知，不从 UI 超时推导“已结束”。

真实协议实验 N01–N08 验证了补充输入、重连、中断终态、新 turn、动态工具及元数据路径；补充原生停止实验验证了 darwin-x64 上普通父子进程可由 backgroundTerminals/clean 或 terminate 终止，不外推到所有执行入口。每个新 turn 必须重新传企业任务绑定，不能假定上一轮自定义元数据自动继承。动态工具在新 thread 发布快照，resume 不重新发布；调用时仍检查实际可用性和有效授权。

## 固定版本与实测证据

| 对象 | 本轮基线 | 证据范围 |
| --- | --- | --- |
| 工作区代码 | HEAD 0827b0020b1bc86b0e9a143f8c97af3751525085；测试以当前工作区文件及 evidence/source-manifest.json 摘要为准 | 未修改生产应用；HEAD 不能代表所有未提交文件 |
| app-server | @openai/codex 0.158.0-alpha.2.1；协议树 SHA-256 66579d82043106642c5d43041a2c52071c61cb82764b274faef6d62781775451 | 原生连接与协议测试，不是新版本兼容承诺 |
| 执行平台 | darwin-x64，Node v22.23.2 | 不外推到 Apple Silicon、Windows 或 Linux |
| AGT | 官方提交 5233029078c6d90ed2d9e4bc6875e87e504291dd，TypeScript SDK 5.0.0 Public Preview | 选定官方源码模块打包运行；未安装完整 SDK 到产品，也未验证 Electron 打包 |

| 实际检查 | 结果 | 证据文件 |
| --- | --- | --- |
| NativeCodexRunDriver、codexChatRuntimeService、DynamicAppToolRegistry | 3 文件，128 项通过 | evidence/client-regression.log |
| 锁定协议与运行时版本、原生架构边界 | 通过 | evidence/protocol-contract.log、runtime-boundaries.log |
| 真实 app-server initialize、model/list、thread/start | 通过；模型目录返回 7 项；不调用真实模型 | evidence/real-contract.log |
| 真实 app-server 配合本机合成 Provider | N01–N08 共 8 项通过 | evidence/native-protocol.json |
| 原生工具、Skill 与真实进程边界 | 27 项行为检查通过；包含仍会注入和中断后仍执行的反例，不是生产准入通过 | evidence/control-surface.json |
| 中断后的原生后台终端清理 | 2 个场景、12 项检查通过；clean 与 terminate 分别停止普通父子进程，心跳停止且 OS 进程退出 | evidence/native-stop.json |
| 原生停止范围与重复调用 | 17 项检查通过；定向停止保留旧轮及其他 thread，clean 只清目标 thread，重复终止不误伤 | evidence/native-stop-scope.json |
| 原生 Hook 拒绝与故障处理 | 30 项行为检查；拒绝可阻止 Shell/结果，未信任、异常及超时放行被复现，不是强制治理验收通过 | evidence/native-hook.json |
| 宿主动态工具复用原生命令 | 22 项检查通过；同连接 command/exec、原生沙箱、宿主扣住结果及独立命令终止；策略为合成注入，不是产品治理验收 | evidence/controlled-command.json |
| 集成 runner 失败处理 | 5 项通过：旧绿报告失效、非隔离拒绝、未决清理停止后续测试、用例选择及未知用例拒绝 | `validation/runner-selftest.mjs`；报告在 `validation/evidence/runner-selftest.json` 本地生成并忽略 |
| 官方 AGT 选定源码行为 | 11 项行为检查通过，其中包含已证实的能力不足 | evidence/agt-source.json |
| 业务规则与固定数据一致性 | 43 项通过 | evidence/contracts.json |
| 隔离交互原型 | P：F03–F05、A00–A14、E00–E07 合成联动；支持真实 XLSX/ZIP 读取与 Blob 下载 | prototypes/prd-v1；状态测试及 SSR 只验证模拟不变量和渲染，浏览器/视觉 QA 逐项留证，不宣称 M00–M14 全部通过 |
| 真实企业端到端及正式页面验收 | I01–I12 仍待执行；M00–M14 全量正式验收尚未完成 | integration runner 未接真实实现；原型检查不得替代真实产品验收或记为通过 |

初次回环实验因网络请求 502 失败；为隔离子进程显式设置本机 NO_PROXY 后重跑通过，保留 `native-protocol-first-attempt.json`。AGT 扫描初次实验未识别带插入词的注入样例，保留 `agt-source-first-attempt.json`；后续检查记录这个漏检事实和能识别的精确模式，没有把失败样例删除或说成扫描已达标。

## 可行性矩阵与技术阻塞

“可复用”只表示已验证的构件；“需适配”表示有明确扩展位置而尚未交付；“阻塞”表示目前没有满足强制控制要求的证明。负责人均为下表对应工作包的开发角色，尚未虚构具体指派人或工期。

| 能力及需求 | 已核实的入口或构件 | 实际边界与结论 | 后续工作及验收 |
| --- | --- | --- | --- |
| 模型网关与任务绑定 R03/R04 | Main 自定义 Provider 经 app-server 发 Responses 请求；N08 观察到自定义元数据 | 可复用传输。元数据可被客户端提交，本身不是可信身份；网关须验证短期凭证及服务端绑定。当前未证明真实 Provider 用量/价格上界 | W03-1/2，I03/I04/I07 |
| 原生动态工具 R06/R07 | DynamicAppToolRegistry 的 dispatch/executeRegisteredDefinition，N07 实际调用一次 | 需适配调用前后治理、授权、确认及结果记录；当前 Registry 可用性检查不是企业策略 | W04-2，I05/I10 |
| MCP/Native Pipe R06/R16 | 仓库要求共享 Registry 和受控桥接 | 需适配且继续受 AT-PIPE/AT-BUNDLE 门禁约束；路径权限和随机端点不足以认证 | W04-3/W05-3，I09/I10 |
| 内置 Shell/文件及其他原生工具 R06/R07 | N01 模型请求中实际包含 exec_command、write_stdin、apply_patch 等，未都经过项目 Registry | **B01 部分推进**：原生 Shell Hook 明确拒绝可拦执行及结果，但未信任/异常/超时会放行；不能单独作强制治理。另实测 environments=[] 移除 exec/write_stdin/apply_patch/view_image，强行调用 exec/apply_patch 被拒；宿主动态工具仍执行。宿主动态工具经同一连接调用 command/exec 的沙箱与结果扣留路径另有 22 项实测，为 Main 接入提供候选；合成策略不能代替企业验证。尚须证明全入口治理及 OS 边界并保留八类能力；是否替换执行入口按缺口另行评估，不能只删工具后判通过 | W01-3/W04-3，I10；保留八类核心能力 |
| 外部 MCP 与网络出口 R06/R07 | 受控配置在 Main，但配置可见不等于调用及出站受控 | **B01 阻塞**：需验证每一实际 server/transport、进程及网络边界；不能只验证 tools/list | W04-3，I10 |
| Skill 自动发现/输入注入 R07/R10 | 工具快照机制不能代替所有 Skill 来源的准入 | **B02 部分推进**：无内置环境可阻止本轮测试的自动及显式 Skill 注入；仅 include_instructions=false 不行。仍须受控加载、完整包扫描、不可变副本及旧历史核对；不能只靠市场可见性 | W05-1/2，I09/I10 |
| AGT 策略 R07 | 源码 PolicyEngine；默认 priority_first_match，显式 deny_overrides 可让 deny 优先 | 需适配。deny_overrides 仍可能让高优先级 allow 胜过 require_approval；产品合并必须明确 deny/判断故障 > confirm > warn > allow，禁 log 冒充独立准入裁决 | W04-1，I05；A01–A04 |
| AGT 扫描 R10 | McpSecurityScanner 扫工具名称、说明及参数；A08 复现插入词注入漏检 | **B02 阻塞**：不是完整 Skill 包扫描器，也不证明覆盖所有注入。须补制品扫描、覆盖报告及分项门禁，不允许只凭 safe=true 上架 | W05-1，I09 |
| 生命周期/停止 R05/R08 | LifecycleManager 记录内存状态；KillSwitch 调回调；N05 验证 turn 中断终态 | 需适配。**B03 原生停止路径已有有界实测，解除独立监督器方案的开工阻塞**：turn/interrupt 后接 thread/backgroundTerminals/clean 或 terminate，两组普通父子进程均退出。Main 负责停止编排与结果核对；跨平台、逃逸进程、远端任务及租约失效仍为验收项，不能仅相信 turn 终态或清理 RPC 返回 | W04-4，I06/I11 |
| 观测、熔断及审计 R08/R12/R14 | SDK CircuitBreaker 内存计数，实例重建即重置；TraceCapture 可含输入/输出 | 需持久化累计、限制半开探测、最小字段白名单和可靠队列；禁止直接上传原始 SDK trace。插件并发审计写入可丢事件 | W04-5/W06-1，I07/I11 |
| 原生预算 R04；正文 R11/模型调用可信采集延后 | app-server 元数据传输已测；新目标尚未完成验收 | 本期接入 LiteLLM 原生预算与可得费用来源，不新增 Java 金额账本；B04 本期核对 Provider/预算/Key 故障，正文接纳/新采集/归档容量后续验证 | 本期 W03-2/3、I04/I07/I08 与 EB/MF 适用子项；W03-4/M11/MF09 延后 |
| 发布、恢复和容量 R09/R15–R18 | 页面合同已覆盖；既有 Runtime 测试及门禁可复用但本轮未全面重跑 | 需集成备份/撤销/账本恢复、固定容量负载和每平台核心能力报告；不把原型或 300/450 规划值当生产证据 | W06-2/3/4，I12 |

官方固定来源：[PolicyEngine](https://github.com/microsoft/agent-governance-toolkit/blob/5233029078c6d90ed2d9e4bc6875e87e504291dd/agent-governance-typescript/src/policy.ts)、[生命周期](https://github.com/microsoft/agent-governance-toolkit/blob/5233029078c6d90ed2d9e4bc6875e87e504291dd/agent-governance-typescript/src/lifecycle.ts)、[终止回调](https://github.com/microsoft/agent-governance-toolkit/blob/5233029078c6d90ed2d9e4bc6875e87e504291dd/agent-governance-typescript/src/kill-switch.ts)、[MCP 扫描](https://github.com/microsoft/agent-governance-toolkit/blob/5233029078c6d90ed2d9e4bc6875e87e504291dd/agent-governance-typescript/src/mcp.ts)、[指标及熔断](https://github.com/microsoft/agent-governance-toolkit/blob/5233029078c6d90ed2d9e4bc6875e87e504291dd/agent-governance-typescript/src/metrics.ts)。

[AGT Codex 插件说明](https://github.com/microsoft/agent-governance-toolkit/blob/5233029078c6d90ed2d9e4bc6875e87e504291dd/agent-governance-codex-cli/README.md) 明确：不能可靠做 PostToolUse 输出删改、命令匹配不是沙箱、须先信任插件、宿主在超时或非阻断退出码时可能放行，并发审计写入不串行。因此该插件只能作为补充能力，不能直接作为本产品的强制治理和可靠审计边界。本轮没有安装插件或更改信任配置。

补充原生 Hook 实测（0.158.0-alpha.2.1，darwin-x64）：`native-hook-probe.mjs` 完成 30 项行为检查。已信任 PreToolUse 返回退出码 2 可阻止合成 Shell 写文件；PostToolUse 返回退出码 2 可将真实工具结果替换为拒绝反馈，合成输出未到达后续模型请求，在同一 thread 的下一轮也未重新出现。但未信任 Hook 被跳过；PreToolUse/PostToolUse 异常退出 1 或超时均允许命令/结果继续。证据见 `validation/evidence/native-hook.json`。因此原生 Hook 具备拒绝入口，不能把“完全没有输出拦截能力”作为结论；它仍不能单独承担判断故障时默认拒绝的企业强制边界。PostToolUse 不撤销已经产生的文件或其他副作用。

本实验只信任临时 HOME 中两条合成 Hook，未修改用户配置、安装 AGT 插件或连接真实模型。初轮断言将不含 tool_response 的执行前事件当作执行后事件读取而中止，原报告保留为 `native-hook-first-attempt.json`；修正测试判定后重跑，不将初轮失败当作运行时缺陷。验证范围仅为本机 Shell，不外推所有工具、MCP、Runtime、平台或生产依赖。

W04 必须在每个要求强制检查的执行入口分别验证“明确拒绝”“策略判断故障”“检查未加载/未获信任”“超时”。执行前必要检查不可用时不得产生被管控副作用；执行后必要检查不可用时不得把未经检查的结果交给模型或外发。停止回调与异步告警只能补充处置，不能替代副作用或消费前的检查。可选 Hook 的存在不是产品准入条件；只有承担必需治理的组件受此门槛约束，不依赖故障组件且满足其余条件的普通聊天继续可用。

### 八阶段落点

| 阶段 | 计划强制位置 | 当前验证与门禁 |
| --- | --- | --- |
| 任务启动 | 服务端授权/预算及 Main 创建前 | 协议创建已测；企业准入待 W02/W03/W04 |
| 输入组装 | Main 可控输入和全部 Skill 注入前 | 普通输入可适配；自动发现与历史污染受 B02 阻塞 |
| 模型调用前 | 网关验证绑定、计价/预留、出口及可靠接纳 | 传输与元数据已测；企业规则待集成 |
| 模型调用后 | 网关响应检查、记录和计费，客户端按输出用途继续约束 | 合成流式响应已测；真实输出策略及断流结算待集成 |
| 工具执行前 | Registry/受控执行器、外部 MCP 代理及 OS 边界 | 原生动态工具已测；全部入口受 B01 阻塞 |
| 工具执行后 | 受控工具返回进入模型前检查及可靠结果记录 | 原生 Shell PostToolUse 明确拒绝已实测阻断结果；异常/超时仍放行，全部入口及故障默认拒绝仍受 B01 门槛约束 |
| 最终输出 | Main 展示/写入/外发前按用途校验 | 策略执行适配及原生自动写入边界待证明 |
| 关闭与中断 | Main 编排原生停止接口、操作结果核对、网关对账和事件队列 | 原生普通父子进程停止已测；跨平台、远端/逃逸执行、撤权及可靠持久化仍受 B03/B04 发布门槛约束 |

不能新增独立模型客户端绕过 app-server，也不能修改 `codex/codex-rs/app-server/`。若外层适配仍无法覆盖核心路径，应提交协议支持或范围评审，不能模拟一个成功的控制状态。当前“可行性审查已有证据”成立，“核心治理可直接承诺交付”仍不成立。

## 原生强制边界的新增实验

本节证据来自锁定的实际 app-server，合成网关只决定返回什么工具请求，不替原生运行时执行工具。`control-surface-probe.mjs` 在临时工作区执行无敏感数据的命令，使用最多存活 6 秒的父子进程；没有修改 app-server 或生产客户端。最后一轮为 27 项行为检查，原始请求工具表、返回值、Skill 标记及时间证据保存在 `validation/evidence/control-surface.json`。

| 实验 | 实际观察 | 对方案的约束 |
| --- | --- | --- |
| 仅关闭 shell_tool | exec_command/write_stdin 消失，但 apply_patch/view_image 仍存在 | Shell 开关不能覆盖文件入口 |
| thread/start 指定 environments=[] | 原生 Shell、文件修改及图片读取工具消失；宿主 prd_controlled 动态工具仍调用一次 | 可作为受管模式的候选接入点；不等于现有全部能力已迁移 |
| 模型强行调用未发布的 Shell/文件工具 | 返回 unsupported call 或 unsupported custom tool call，目标文件不存在 | 此路径不仅是 UI 隐藏；仍须枚举其他协议/入口 |
| 无环境但未关网络搜索 | web_search 仍发布；显式 web_search=disabled 后消失 | 网络出口必须单独处理，不能假定无环境等于无网络 |
| 无环境且已配置外部 MCP | 原生审批默认拒绝时调用被挡；仅对合成工具设置明确 approve 后，namespace 调用实际到达 MCP 服务 | environments=[] 不禁用获准的外部 MCP；此入口需独立授权、代理/Registry 与出口控制 |
| skills.include_instructions=false | 自动列表不再注入，但显式 Skill 仍注入正文 | 此配置不是制品准入机制 |
| environments=[] 加文本及结构化 Skill 选择 | 本轮两条路径都未注入合成 Skill 正文 | 可把企业 Skill 加载移至可信宿主候选路径；需保留受控能力和旧历史隔离 |
| 规范路径禁用 Skill | 正文被阻止；正控制证明启用的结构化路径会注入 | 必须使用原生发现的规范路径，不能靠路径不匹配造成的假阴性判通过 |
| 建 thread 后修改 Skill 文件 | 新的 BETA 正文被注入，而不是创建时的 ALPHA | thread 创建不固化包内容；加载前须核对不可变展开副本及批准摘要 |
| 原生 turn/interrupt 与真实父子进程 | 已收到 interrupted 终态后，父子进程心跳仍更新约 300 毫秒；样例随后按自身 6 秒期限退出 | **原生终态不能作为进程停止证明。** 必须额外停止/核对，未证实维持未知及冲突阻断 |

停止反例保存了 `terminalObservedAt`、两次心跳及 `sampledAt`，第二次心跳时间晚于权威终态；不是用模拟 UI 状态推测。它证明 turn/interrupt 不自动清理后台命令，不代表 app-server 缺少停止能力；补充实验已验证其独立清理接口。

当前停止方案优先复用原生能力：Main 先封住受限新操作并中断当前 turn，再清理目标后台终端并核对结果。`clean` 清理整个 thread 的后台终端；只停止当前代次时，必须保存 task/turn/generation 与工具 itemId/processId 的归属，用 `list` 和 `terminate` 定向处理，不能误杀前几轮有意保留的服务。无法核清仍显示取消中或未知，阻止冲突执行。

停止范围必须跟随业务对象：单操作拒绝只影响该 operation；取消任务、任务限额耗尽或任务授权失效，覆盖同一 taskId 在各代次尚存的相关执行；账号/设备撤销覆盖该主体的全部受影响任务。不能只终止最新 turn 而遗漏旧代次进程，也不能把 task 取消缩成仅停止生成。单纯技术性 turn 中断不自动扩大为整个 thread 的取消；只有确认 thread 中所有活动执行均在目标范围内，才能使用 clean。

Main 持久化 taskId/threadId/turnId/generation/operationId 与 itemId/processId 的关联；processId 是原生会话标识，不按 OS PID 直接 kill。后台终端列表没有直接提供 turnId，不能在恢复时猜测所属代次。clean 的空响应只表示请求已受理；terminate=false 只表示未找到可终止目标，必须结合此前停止事实和操作结果判断，不能直接显示已停止。列表为空也不能证明远端或脱离进程组的工作已停止；缺归属、缺结果或重连后的证据不足均保留未知。停止编排阻止目标范围的新调用，按权威终态与清单核对处理并发启动竞态，再允许后续冲突操作。

原生停止范围补充实验共 17 项检查通过：先让一轮正常结束但保留其后台命令，再在同一 thread 启动并中断新一轮；按工具 itemId 找到当前轮 processId 后定向 terminate，当前父子进程退出，前一轮和另一 thread 的父子进程继续写入；随后 clean 只终止目标 thread，另一 thread 保持运行。重复 terminate 返回 terminated=false，未误伤其他执行。全部六个测试进程最终退出，证据见 `validation/evidence/native-stop-scope.json`；脚本为 `validation/native-stop-scope-probe.mjs`。

不再将“Main 受控工具＋独立执行监督器”整套候选方案确认为继续工作的前置条件，也不因停止问题默认迁移全部原生工具。现有 Main/Registry 仍承担企业授权和宿主工具治理；若具体入口无法满足要求，再针对已证实的缺口设计补充措施。B01/B02 的执行前后治理和 Skill 准入仍须验证，不随停止能力验证一并关闭。

补充候选路径已完成协议层实测：宿主动态工具在 `item/tool/call` 处理期间，通过同一 AI-free client 连接调用 `command/exec`，真实命令执行、返回结果及后续 turn 均正常完成，无连接死锁；原生只读沙箱拒绝写入，workspaceWrite 允许临时工作区写入。宿主在合成前置检查不可用时不提交命令，在合成后置检查不可用时扣住实际输出并返回失败反馈。这证明 Main 可以在复用原生命令执行及沙箱的同时拥有调用前后处理位置，不需要仅为这条路径新增独立执行器。它仍是候选接入验证：尚未接入产品 Registry、真实策略服务、确认/撤销和全部八类能力，不把合成判断当成企业治理通过。22 项检查和原始请求见 `validation/evidence/controlled-command.json`，脚本为 `validation/controlled-command-probe.mjs`。

若 W04 采用这条候选路径，停止编排必须区分执行来源：原生 turn 的后台终端使用 `thread/backgroundTerminals/*`；宿主提交的独立命令使用 `command/exec/terminate`，保存连接归属及 Main 生成的 processId。实测 thread 的 clean 返回后独立命令仍写心跳，调用 command/exec/terminate 后才退出；因此不能用后台终端清单代替独立命令清单。进程标识只能从可信映射选择，不能允许模型任意指定其他操作的句柄；连接丢失后的状态与停止仍须核对。`command/exec` 不创建 thread/turn，不能假设继承业务授权，Main 须显式绑定 operation、固定沙箱和有限时长/输出上限。`process/spawn` 的协议明确在 Codex 沙箱外执行，不作为本候选路径的替代。该实验未覆盖远端任务、崩溃恢复、网络阻断或其他平台。

补充实验使用同一锁定 app-server、临时工作区及合成 Provider，分别在 turn 中断后调用 `thread/backgroundTerminals/clean` 和 `thread/backgroundTerminals/terminate`；两组父子进程均在自然 6 秒期限之前退出，文件心跳不再变化，操作系统 PID 检查确认进程不存在，共 12 项检查通过。证据见 `validation/evidence/native-stop.json`，可复跑脚本为 `validation/native-stop-probe.mjs`。三个 backgroundTerminals 接口属于实验接口，当前客户端已启用 experimentalApi；产品仍须处理不支持、失败、竞态和失联。未验证跨平台、主动脱离进程组、远端 MCP、崩溃和租约到期的完整停止链路。

[官方 CLI 文档](https://learn.chatgpt.com/docs/developer-commands?surface=cli)将中断和 `/stop`（别名 `/clean`）分开；仓库 `codex/codex-rs/core/tests/suite/unified_exec.rs` 的 unified_exec_interrupt_preserves_long_running_session 测试也验证此语义。不要用轮询超时配置代替停止策略。

MCP 初次未执行不能视为隔离通过：先排除工具延迟发布和旧扁平名称不兼容，再核对实际 namespace 及原生审批；原生审批拒绝记录保存在 control-surface-mcp-approval-denied.json，最终获准调用有服务端收据。

初始化时将临时 app-server 的 plugins/remote_plugin 设为 false，避免无关自动发现；这不是删除产品插件范围。早期临时目录清理发生 ENOTEMPTY，最终脚本加有限重试并确保失败写入报告。Skill 测试使用 realpath 与原生规范路径一致，并加启用正控制，修正路径别名可能带来的弱证据。

## 可直接拆分的研发任务

已有 `services/primary-runtime-feed` 仅作 Runtime 参考，不假定已经存在管理后台。下表服务端逻辑模块和管理端页面属于新增工作；目录和具体 HTTP 路由在实施接口设计时固定，不把建议路径写成已存在代码。

所有任务完成须提交实现、输入输出契约、失败与幂等用例、对应页面/脚本证据，并更新范围矩阵。表中“依赖”是开工/合入依赖；适配器、模型别名和测试环境凭据由实施者提供，不写入仓库。

| 任务与责任角色 | 输入与依赖 | 可审查交付物及完成条件 |
| --- | --- | --- |
| W01-1 客户端开发，R01/R03 | 当前构建和锁定协议 | 基线清单、运行命令及文件摘要；本轮已完成有界证据，后续变更更新 |
| W01-2 治理开发，R07/R10 | 固定 AGT 提交 | 构件取舍和源码实验；本轮已完成，完整 SDK 安装与 Electron 打包另在 W04-1 |
| W01-3 客户端/治理开发，R05–R10 | B01–B03、八阶段表 | 每平台/入口的允许拒绝和副作用实测；关闭不了核心缺口则平台阻塞，不假通过 |
| W01-4 测试开发，R01–R18 | 固定数据与 I/M 脚本 | 本轮已提供 fixture、oracle、runner；后续为真实实现编写隔离产品适配器，禁止 mock 替代产品报告 |
| W02-1 服务端/管理界面/交付，R02 | 账号会话规则、D08/D10 | A00 首次部署 Web 初始化：未初始化才可提交，首管理员与完成标记原子创建，重复/并发只一次成功，成功后入口关闭且重启不重开；生产初始化去除演示管理员。另完成最后管理员保护、受限改密会话、登录/限流/重置；M00、I01/I02/I06 |
| W02-2 服务端/管理界面，R02/R13 | D03、W02-1 | 组织树、移动/禁用、三角色和独立管理范围、A02/A03；不可越范围，M02/M03、I02 |
| W02-3 服务端/管理界面，R02 | W02-2、A02 两份 XLSX 模板及真实 XLSX 正反例 | 仅 XLSX 产品上传、固定字段校验、预览/逐行校验保存及部分成功、批次及行幂等、前导零保留、错误定位及安全凭据交付；旧 CSV 仅内部映射，M02、I02 |
| W02-4 客户端，R01/R02/R03 | W02-1、W03-1 | E00 企业连接、首次改密、脱敏会话和目录获取；只经 preload/shared/Main，M00、I01/I06 |
| W03-1 网关/管理界面，R03 | D01、W02、Provider 合同 | A04 映射/价格/授权版本、有效模型目录、短期请求绑定和旧个人配置退役；M04、I03 |
| W03-2 网关/原生适配，R04 | 当前 D02、W03-1、固定目标企业版 | Org/全祖先 Tags/User 周期初始化、执行 Key 绑定、原生预算拒绝/费用/释放及缓存同步取证；I04/I08、EB01–EB06。Java 仅保存受信来源，不开发历史预算快照、人工费用工单或永久 UNKNOWN 金额占用 |
| W03-3 管理界面/服务端，R04/R13 | W03-2、D03、管理前端字段合同 | A05 当前周期调额、原请求/操作来源查询/刷新、E05 限制状态、历史费用钻取和 CSV；当前 M05、I04/I07/I08、MF04/MF11/MF13 |
| W03-4 网关/服务端，R11（延后） | 后续 D07、可靠接纳容量及模型调用可信事件采集 | 保留请求/响应持久化、完整性、归档、容量、到期与下载设计；A11/M11/MF09 及 I07 正文子项后续验收，不计本期 |
| W04-1 治理/管理界面，R07 | W01-2、正式合并语义 | A08 规则/合成样例、不可变发布、SDK 锁定打包、白名单裁决适配、加载状态；M08、I05 |
| W04-2 客户端，R06/R07 | W04-1、Registry、shared/preload | 调用前后授权与治理、operation 参数绑定的一次确认、未执行结果；E02/E03，I05/I10 |
| W04-3 客户端/治理，R06/R07/R16 | W01-3、全部入口清单 | Shell/文件/MCP/Pipe/网络的消费前强制边界、必要检查缺失/故障/超时默认拒绝和 OS 隔离；AT-PIPE 门禁、I10，禁止仅日志拦截 |
| W04-4 客户端/服务端，R05/R08 | 原生交接表、W04-2/3 | 租约/撤销编排、原生中断与后台终端清理、持久化任务/代次到进程归属、任务/主体撤销范围、停止竞态和重复命令、停止/未知核对、干净 thread、跨代次计数与有限限额；如选用 command/exec，还须维护连接级命令归属并调用其独立 terminate，不能依赖 thread clean；I06/I11 |
| W04-5 客户端/服务端，R12/R14 | W04-1/4 | 可靠最小事件、序号缺口/重放、去重、决定与结果分离、A09/A10 处置；M09/M10、I07 |
| W05-1 治理/服务端，R10 | W01-2、制品 fixtures | 分项扫描、缺检不通过、误报复核、摘要绑定批准，不能仅用 MCP 正则 safe；A06/A07，M06/M07、I09 |
| W05-2 客户端/服务端，R10 | W05-1、B02 | 安装/加载/注入前摘要与准入、自动发现全路径、漂移/复制包/撤回及旧 thread；E06、I09/I10 |
| W05-3 Runtime 开发，R10/R16 | 现有 primaryRuntime/feed、可信更新链 | A12 版本/实例/覆盖、签名验证/激活回退/AT-BUNDLE 门禁；M12、I09；不以市场演示替代 |
| W06-1 服务端/管理界面，R13/R14/R15 | D03、W03-3/W04-5 | A01 角色概览、90 天统计、统一钻取、SLO 未配置/不足/失鲜/告警，最小元数据；M01/M09、I07 |
| W06-2 服务端/交付，R09/R16 | D07、账本/撤销/制品持久化 | A14 配置版本、备份受限恢复、到期清理、旧实例隔离，差额不明不放行；M14、I08/I12 |
| W06-3 测试/管理界面，R09/R16 | W02–W05 集成、真实适配器 | A13 自检计划和证据、M13、I01–I12、M00–M14；必测未测即不可交付 |
| W06-4 测试/交付，R17/R18 | 指定环境和负载、D08/D09 | 300/450 场景及存储容量报告、有限生产参数、支持值守责任、客户准入清单；未测不承诺 SLA，无 MFA 客户限制保留 |

实施顺序：W01 有界基线与 W02 页面/身份可并行；W03 依赖身份；W04-1 与 W05-1 可先做管理面和纯策略；W04-3/W05-2 的全入口门槛必须优先证明，再扩展受管执行；最后 W06 集成。管理员页面不等待真实模型即可做隔离原型，但不得将 mock 成功写为生产验收。

### 共享接口与数据约束

| 合同 | 必须输入/保存 | 必须返回或拒绝 |
| --- | --- | --- |
| 配置写入 | 身份、对象、expectedVersion、commandId、原因 | 新版本及影响；旧版本 VERSION_CONFLICT，不覆盖别人的修改；相同 commandId 同结果 |
| 有效模型目录 | 服务端身份、当前组织及授权版本 | 模型别名、可用状态、脱敏限制来源；无 Provider 密钥/完整配置 |
| 任务授权 | task/thread/turn/generation、设备/会话、模型别名、策略与能力摘要 | 有时限且绑定身份/用途的授权；未配置、失权、过期分别拒绝，不能信任客户端自报企业/用户 |
| 账本预留 | request/attempt、币种、周期、价格版本、上界、组织快照、幂等键 | 所有适用层同事务预留或全部拒绝；原始预留与结算/释放不可变记录，UNKNOWN 保留占用 |
| 确认消费 | operationId、参数摘要、授权/策略版本、expiresAt、decisionId | 一次成功或 EXPIRED/ALREADY_CONSUMED/AUTH_REVOKED/PARAMETERS_CHANGED；确认不等于成功 |
| 治理事件 | eventId、source、sequence、task/turn/generation/operation、版本、决定与结果、时间 | 持久化确认及缺口；重复同内容去重、同 ID 异内容报冲突；默认不含正文/文件内容/密钥 |
| 正文记录（后续合同，本期不新增） | request/attempt、receivedAt、retentionVersion；请求/响应各自的片段偏移、integrity、archiveStatus、hasReadableContent、capturedThrough、expiresAt、原因 | integrity=COMPLETE/PARTIAL/SAVE_FAILED/NOT_SAVED/EXPIRED；archiveStatus=PENDING/ARCHIVED/null，与完整性分别返回，合法组合及按钮条件见 A11；到期拒绝详情与下载，包括已打开页 |
| 处置/恢复 | 对象、证据引用、原因、expectedVersion、未决范围 | 只推进证据支持的状态；缺停止或账本证据返回 EVIDENCE_REQUIRED，不允许强制全绿 |

统一错误至少含稳定 code、脱敏 message、可重试条件、correlationId；HTTP 状态与错误码映射由接口实现固定。FORBIDDEN、MODEL_REVOKED、BUDGET_EXCEEDED、CONFIG_REQUIRED、VERSION_CONFLICT、LEASE_EXPIRED、DEPENDENCY_UNAVAILABLE、RESULT_UNKNOWN、EVIDENCE_REQUIRED 均有独立 UI 和负向测试。不能仅以 HTTP 200 表示业务成功。

## 可执行资产与使用方法

所有样本是公开合成数据。`validation/fixtures/manifest.json` 保存每份固定输入的 SHA-256；GOOD/BAD/GAP/DRIFT 为真实 ZIP 字节，GAP 与 GOOD 可同字节但模拟必检缺失，不能伪造扫描器检测结果。`sales.csv` 答案为 200、250、25%；人员导入的产品验收文件为 departments-valid.xlsx、departments-cycle.xlsx、people-valid.xlsx、people-duplicate.xlsx、people-missing-department.xlsx，固定前导零、大小写重复、缺部门和组织循环；产品字段及旧 CSV 内部映射见 A02，固定矩阵在 import-cases.json。旧 CSV 不作为产品上传输入，集成适配器的内部 account/employeeNumber 观察字段仅映射为产品 login/jobNumber，不改变产品模板。body-status-cases.json 覆盖 A11 完整性与归档的组合、到期/权限和下载；policy-cases.json 覆盖 A08 合法多规则合并及非法配置阻断。contract-tests.mjs 仅证明固定样本与规格一致，不能证明产品解析、原子提交、存储、执行控制或浏览器行为。`tenant.json` 包含 21 人分页、分层预算、未知 attempt 及 Runtime 覆盖样本。

在仓库根目录执行：

```bash
node docs/product/v1.0/validation/contract-tests.mjs
npm --prefix desktop-app/vendors/codex-app-server-client run build
node docs/product/v1.0/validation/native-protocol-probe.mjs
node docs/product/v1.0/validation/control-surface-probe.mjs
node docs/product/v1.0/validation/native-stop-probe.mjs
node docs/product/v1.0/validation/native-stop-scope-probe.mjs
node docs/product/v1.0/validation/native-hook-probe.mjs
node docs/product/v1.0/validation/controlled-command-probe.mjs
node docs/product/v1.0/validation/runner-selftest.mjs
node docs/product/v1.0/validation/agt-source-probe.mjs /path/to/pinned-agt-checkout
node docs/product/v1.0/validation/integration-runner.mjs /path/to/isolated-product-adapter.mjs
```

协议 probe 会启动本机回环 HTTP 服务和真实 app-server，使用临时 HOME/CODEX_HOME、合成 Provider 与无副作用工具；需要允许本机监听。它不调用真实模型。首个初始化测试只用于协议，不代表模型质量。AGT probe 先校验精确提交及干净工作区，再用仓库现有 esbuild 编译选定源码；无需安装插件，也不触碰用户信任设置。获取源码时使用官方仓库，检出本附件指定提交及 `agent-governance-typescript` 目录，不使用 main 浮动版本。

真实回归命令：

```bash
npm --prefix desktop-app run test:unit -- src/main/codexRun/NativeCodexRunDriver.test.ts src/main/codexChatRuntimeService.test.ts src/main/appTools/DynamicAppToolRegistry.test.ts
npm --prefix desktop-app run verify:codex-app-server-protocol-contract
npm --prefix desktop-app run verify:codex-native-runtime-boundaries
npm --prefix desktop-app run verify:real-codex-app-server-contract
```

`contract-tests.mjs` 是规格参考计算与 fixture 一致性测试，不是生产代码测试。`integration-runner.mjs` 默认没有假实现：缺适配器退出 2 并写 blocked 报告，断言失败退出 1；启动先将 latest 报告置为 running，初始化失败不能留下旧绿色报告。清理未决则记录失败并停止后续用例。只有真实隔离产品执行才可生成通过报告。它逐条运行 `integration-cases.json` 的 I01–I12 动作，并验证精确预期及独立证据文件，数据和 oracle 不从被测实现反向生成。

适配器导出 `describe()`、`setup(caseId, fixtureURL)`、`act(caseId, action)`、`observe(caseId)`、`teardown(caseId)`。describe 返回 isolated=true、synthetic=false、build/platform/environmentId/protocolVersion/agtVersion/decisionVersion；observe 返回 values（固定断言键）和 evidence（每类实际非空证据文件路径）。setup 只创建隔离测试租户/临时工作区；teardown 先终止及核清未决操作再清理，无法核清则停止整轮，不继续污染下条用例。不得接入生产数据库或任意执行用户输入的 Shell。

I10 的适配器必须枚举实际入口与八阶段适用项，保留执行前后文件、进程、网络及授权证据；返回空缺口数组本身不构成证明。独立审查者需核对证据对应当前构建，runner 不能证明适配器没有造假。M00–M14 仍按页面合同逐页做浏览器/键盘/异常验收；业务 runner 不能代替截图和 UI 操作。

## 部署参数与尚未关闭的发布门槛

部署清单必须包含本期企业预算、CNY 实际定价/上海时区、Provider 映射、实际获准网络目的地、数据类别映射、格式与执行器、全部有限执行限额、备份周期及恢复负责人、告警值守和支持责任。正文可靠容量/下载上限及新可信事件采集容量在后续能力开发前另行冻结，不作本期前置项；独立受限付费测试仍按已授权费用控制执行。没有本期必要配置可以开发配置模块，但不能启用依赖能力。D10 要求首次部署通过管理端初始化页创建首位管理员，不在服务器本机创建账号；这不是常态公开注册，初始化完成后入口永久关闭。交付时须核对生产初始化不含演示管理员、只有一次创建成功，以及开放访问至完成初始化期间的抢先创建风险。

D06 生产阈值仍需在八类能力及目标负载上测量；本轮 10/2/600/3 只验证输入与状态，不冒充生产默认。D09 窗口/目标合法范围、存储容量及具体平台名单也仍需测量冻结。这些是明确技术/部署门槛，不再是授权、预算、历史、保留或 MFA 的业务选择歧义。

当前交接状态：关键业务决定已确认；暂停恢复规格及协议路径已补齐；真实能力审查已执行，B03 的普通父子进程停止路径已验证且不再阻塞原型和明确工作包。2026 年 10 月 6 日管理系统隔离原型已推进到 F03–F05 及 A00–A14/E00–E07 的合成交互实现。B01/B02/B04 及 B03 的跨平台/逃逸/远端等剩余验收保留，**核心全入口可行性未全部通过**；研发任务和可执行测试资产已落地，真实企业适配器及产品验收随工作包实施。可基于原型评审行为并继续明确模块开发；P、状态测试或 SSR 不把本附件变成全部核心治理和生产交付已经验证的承诺。


### 2026-10-16：当前预算调额页面与原命令查回（开发验证）

`/admin/budgets` 已接企业管理员专用 control → 预览 → 明确确认 → 调额受理 → 原操作进度。部门管理员维持范围过滤的只读视图；无 VERIFIED 映射显示未就绪，不出现提交入口。金额保持十进制字符串，拒绝零、指数、符号及格式超限；企业不能移除上限，部门/员工明确 REMOVE/null。仅提交业务对象与版本化原意图，不传原生 ID、消费、重置时间或币种，不建立金额账本。

预览失效、输入变化或版本变化必须重新预览确认；双击同步锁只允许一次提交。提交超时、5xx、错误回执及查询 404 只保留原命令编号查回，不保存重发回调。受理回执校验原命令、BUDGET_ADJUST、完整业务对象及 operationId；顶部查询操作可返回对应预算对象/原进度。RECONCILE/CANCEL 仅依据重新读取的原操作当前允许动作，预算恢复页面没有 RETRY。来源瞬时故障保留原编号与待查弹窗，暂停新调额；失权或对象/身份/会话切换清除旧视图并隔离迟到结果。

写入回执、本地原结果观察与全部执行缓存采用分别展示，VERIFIED 不显示全部生效；币种、在途和精确余额缺口保持。当前币种未核验的原生数值不贴人民币标签。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。前端合同及验证边界详见 [调额页面阶段报告](../../../management/testing/results/litellm-native-v1-budget-adjustment-ui-20261016.json)。浏览器正向调额使用明确页面响应夹具；真实隔离后端验证权限、未就绪与查询回归，不能替代有效授权的企业额度修改验收。上一阶段 195 项后端证据单独保留，不计为本轮重跑。

用户已接受网关首请求确认顺序；接下来实现受信 Main/真实 turn/网关有界等待的签名绑定，并补齐实际运行端来源、完整 CNY 成本/服务集合采用、诊断/激活/退役及全链验收。企业授权检查、固定参考和 app-server 保留；付费调用仍 0、费用 CNY0.00、原累计上限 CNY1.00 不变，不暂存、提交或部署，整体 Goal 继续开放。


### 2026-10-16：首请求签名确认的本机协议验证（非生产接通）

新增真实 native + 明确签名网关夹具验证：9 个真实 turn、11 次网关 POST、8 次本机上游调用；确认前、超时及撤权均零上游。原生收到上游 401 后刷新到不同 Key，第二次 POST 仍属原 attempt，上游只发送一次；工具续接另建 attempt、重新确认。发送结果未知保留原占用。完整 JSON 内容摘要可在对象键顺序变化时关联本机认证重试，但只算候选；不能单独充当授权/可信原生来源，生产还须核对数字、重复键、合法相同内容与多 worker。

33 项验证器单元（含 10 新增）、11 项原生流程检查和 10 项 auth/cache 回归通过，共 54 项不同检查；只有本机合成签名/权限/Key/网关/上游，初始合成 Key 可由夹具命令取得，未接生产 bootstrap、OS 身份、Electron Main、LiteLLM hook、公开签名 API 或 PG 持久占用。G01–G03、X03/E11/F09 和正式企业预算/CNY 验收保持开放。阶段报告见 [首请求协议本机验证](../../../management/testing/results/litellm-native-request-hold-20261016.json)；付费推理仍 0 / CNY0.00，原 CNY1.00 上限不变，未暂存/提交/部署，Goal active。


### 2026-10-16：原请求暂扣的持久存储原语（开发验证）

原请求暂扣、签名范围、单次发送占用与 UNKNOWN 原结果已实现为 V049/PG 内部组件，真实数据库验证覆盖并发、重启、丢回应、固定期限与晚期回滚。逻辑请求 ID 和内容摘要分离：同一 ID 不能换内容，不同合法调用允许相同内容。可信 ID 的生产关联仍待核验。

组件没有生产 bean、HTTP 路由或 Authority，Main/真实 turn 激活/LiteLLM hook 尚未接通；缺少 Authority 保持拒绝。正向业务资格、逻辑请求分配及激活均为内部测试回调，不能替代 OS/进程来源或实际原生资格。现有 PREPARED 激活保护与企业授权检查保留；不新增金额账本或 A11 正文。完整生产链、企业授权/CNY/预算验收及整体 Goal 继续开放。证据见 [PG 暂扣报告](../../../management/testing/results/litellm-native-request-hold-store-20261016.json)，付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不变，未暂存/提交/部署。


### 2026-10-16：原生暂扣纳入任务累计限额（开发验证）

V050 将原生暂扣与旧调用合并计入同一份任务冻结策略，Java 快照和 PG 写入使用统一计数来源。HELD/CONFIRMED 在原截止时间内占名额；未发送超时、取消或拒绝释放名额，原 ID 仍不可重开。SEND_CLAIMED/UNKNOWN/UPSTREAM_FINISHED 始终计入累计调用及未决失败空间；传输完成和后来旧调用成功均不能抹去原生未决结果。没有权威原生结果来源时保持保守计数，不将其标为业务成功。

原生发送要求原 generation 已 RUNNING，且原任务、指针、时钟、冻结限额和期限仍有效；提交前再次检查，晚期任务关闭、时间超限或暂扣到期会整笔回滚。PREPARED 只能暂扣，V036 真实 turn 激活保护保留。新原生暂扣缺少原冻结限额即拒绝，历史记录不补造零计数；本轮不新增金额账本、正文链或资格发行源。

当前源码通过 8 项单元、61 项真实 PG 集成，共 69 项不同测试，其中 15 项新增；覆盖最后名额并发、单 SQL 多行、原生/旧调用交叉、UNKNOWN、期限及晚期回滚、V049→V050 升级重复与 DDL 回滚。生产 Authority、真实 turn 激活、Main 签名 API、可信逻辑请求/OS 来源和 LiteLLM hook 尚未接通，正式企业授权/CNY/预算验收及完整 Goal 继续开放。付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置；未新增暂存/提交/部署。证据见 [原生累计限额报告](../../../management/testing/results/litellm-native-request-hold-limits-20261016.json)。


### 2026-10-16：签名确认与真实 turn 激活事务（开发验证）

V051 新增不可变激活回执，保留原 PREPARED 回执、Key 领取、租约和任务计时原事实。暂扣服务验签后，在同一短事务中写入 CONFIRMED、绑定原生 turn，并将原 generation / binding / task 转为 RUNNING / ACTIVE / RUNNING，任务版本仅递增一次；提交前来源失效则全部回滚。后续工具续接只复用同一 turn 的激活关系，每个逻辑请求仍独立签名、受累计限额约束并只能领取一次发送许可；不同 turn、终止后重开和改写激活记录均拒绝。

NativeTurnActivationService 是内部激活 owner，未注册请求 Authority 或 HTTP 入口。它每次确认/发送及提交前核对当前会话、证明公钥、独立运行端资格、原生 Key、完整组织归属、模型授权和原价格版本；ModelGrantPolicy 增加原生价格快照及原生凭据原始关联的读取，旧资格门禁保留。独立资格发行源、受信 process generation / logical request ID、Main 签名 API / 真实 turn 入口与 LiteLLM hook 仍未接通，生产默认拒绝；不将正文 metadata、线程 ID 或签名持有本身视为完整授权。

本轮 135 项不同测试通过，含 16 项新增真实 PG 测试；覆盖首次激活、并发、错签、撤权、提交前撤回、续接、不可变性和 V050→V051 重复迁移及晚期 DDL 回滚。激活正向运行端资格、价格和 Native API 是明确内部夹具；另有原生 Key / Redis 兼容回归使用仓库既有镜像（实测 core 1.104.2 / enterprise 0.1.71），未执行推理，两者均不代表目标 1.106.0 / 0.1.76 的正式企业授权、CNY 或预算验收。企业授权校验保持原样，付费推理 0 / CNY0.00，原累计上限 CNY1.00 未重置。完整 Goal 继续开放，未暂存、提交或部署。证据见 [真实 turn 激活报告](../../../management/testing/results/litellm-native-turn-activation-20261016.json)。


### 2026-10-16 Main 原暂扣请求签名控制落地

已接入原 hold 的 Desktop GET/签名 confirm：Main 私钥核对冻结完整归属和真实 turn；回包丢失后只查原结果，当前合法登录可查本人历史元数据，不能继承旧会话确认权。提交复核当前 Desktop 会话/实例及永久任务归属；确认不携带发送权，实际网关仍须通过 mTLS 与一次发送 CAS。未向 Renderer/preload 暴露控制接口，原 10 秒期限及 UNKNOWN 语义保留。

最终后端 69 项、桌面全量 2,925 项通过，3 项既有跳过；新增 19 个测试方法，typecheck/lint 和发布/原生合约检查通过。早期隔离环境缺失、socket 限制、并发渲染超时及提交来源失效均另行保留，不计通过证据。

生产 Authority、独立运行端/逻辑请求来源、可信真实 turn 调用方、bootstrap/采用链和 LiteLLM 认证 hook 仍待接通；默认缺源拒绝放行。本轮不代表固定企业版本/CNY 正式验收或 T08–T13 全部完成；授权校验、app-server 和暂存区保留，付费推理 0 次，A11 继续延后。详见 [本轮验证记录](../../../management/testing/results/litellm-native-request-hold-control-20261016.json)。


### 2026-10-16：网关暂扣控制与认证异常终止组件（开发验证）

新增仅经实际 mTLS 网关访问的暂扣 observe/GET/claim/cancel/finish/authentication-failed 控制接口。observe 以认证后的 Key 摘要定位原生凭据，仍须独立 Authority；原摘要、turn 和内容不可替换。GET 不返回发送许可，重复 claim 或丢回应不能恢复已领取许可，Main 签名确认继续走独立 Desktop 入口。

V052 保留原 task/generation 的不可变认证失败记录，在同一短事务中将待发送暂扣拒绝、已领取暂扣转为 UNKNOWN，并阻断原 generation 的新暂扣、确认及发送许可。Key 轮换、换逻辑编号、重连和迟到传输完成均不能重开；失败记录写入回滚则全部状态一起回滚。失败前已经领取的许可保留为已占用/在途，不能据此声称已撤回真实上游请求，也不伪造 generation 关闭或业务成功。

最终候选通过 65 项后端测试（20 单元、44 PG、1 真实 HTTP/mTLS 激活用例）、35 项验证器单元、12 项真实原生协议检查及 4 项迁移检查。真实固定 app-server 在本机夹具中接收 HTTP 400 / NATIVE_AUTHENTICATION_TERMINATED 后结束失败；网关认证异常零上游，上游认证异常保留一次已发送，均未刷新续发；两种场景启用 request/stream retry=2。V051→V052 升级、重复执行及末尾 DDL 失败回滚通过。初轮两条新断言失败及修复另存证据，不计通过结果；此前 24 项激活和 21 项网关 HTTP 回归在触发器修正前通过，不重复计入最终候选 65 项。

生产 LiteLLM post-auth/逐 deployment 发送/认证异常 hook、首次无效 Key 的可靠归属、Electron Main 调用与失败显示、bootstrap 和独立运行端/请求来源仍未接通。正向运行资格、Key、价格、上游和本机网关均为明确夹具；当前不构成固定企业版授权/CNY/预算或员工全链验收。Codex core、app-server、参考源码和授权校验未改，暂存区保持；付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置，未暂存、提交或部署，完整 Goal 继续 active。证据见 [认证终止组件报告](../../../management/testing/results/litellm-native-authentication-termination-20261016.json)。


### 2026-10-16：Main 认证失败显示与恢复分支（开发验证）

Main 在流错误和原生 failed turn 中识别明确认证终止标记，显示“认证失败，本次调用已中断。请修复认证后重新发起。”，不向界面转发上游敏感详情。认证终止覆盖此前连接错误提示，不能进入现有 transport recovery；`attach` 只回放原失败，不再次调用 driver。新增 7 项场景覆盖真实原生错误形状、结构化 code、错误顺序、失败终态、重连和相似标记；全量检查及真实固定原生验证结果见[本轮报告](../../../management/testing/results/litellm-native-authentication-main-20261016.json)。

固定 LiteLLM 源码核对确认：逐 deployment 的发送前 hook 可阻断发送，逐 deployment 失败 hook 的回调异常会被吞掉，不能只依靠该失败 hook 抛错阻止 Router 后续尝试。首次无效 Key 可能尚无 hold；现有凭据记录也没有独立网关归属，不能把失败回调自报摘要当成认证成功或跨网关终止依据。下一步先落实不可变的凭据网关归属及独立运行资格来源，再接真实 post-auth、每次发送前核验和认证失败映射。

本轮只修改桌面 Main 与验证器，没有修改 Codex core、app-server、LiteLLM 参考源码、授权校验或数据库迁移；没有接通生产链、部署或付费推理。持续 Goal/辅助入口、首次无效 Key、完整企业预算/CNY 及真实员工全链仍须独立验收。原暂存区保持，付费累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。


### 2026-10-16：原生凭据冻结网关归属（开发验证）

V053 为新原生凭据保存不可变的服务/网关、管理地址及证书指纹；来源是受控主机配置和已登记的独立 mTLS 网关身份，不接收 Main 或请求正文指定。归属必须在凭据意图创建的同一 PG 事务中冻结，早于首次 Key 创建发送；已有凭据不回填、不迁移归属。缺少配置、已撤销身份、原归属缺失或配置变化时拒绝签发、领取与新暂扣/确认/发送。数据库同时限制首次签发和跨网关暂扣，服务端检查不是唯一保护。

证书撤销会关闭新调用；原控制端仍可依据同一冻结管理地址、证书和原始 Key 快照核对并清理旧 Key，不能借清理授权重新签发或交付。回滚、不可变性、历史无归属意图、跨网关冒用及现有原生 Key/Redis 路径的验证结果见[本轮报告](../../../management/testing/results/litellm-native-credential-gateway-owner-20261016.json)。迁移另验证 V052→V053、重复执行及晚期 DDL 失败完整回滚。

该归属只证明管理端预先指定的网关，不证明模型请求来自合格原生进程。独立运行端资格发行源、请求关联、首次无效 Key 尚无 hold 时的终止入口、生产 LiteLLM hooks 和 Main 全链接线仍未完成，缺源默认拒绝；固定企业版本授权、CNY/预算和持续 Goal/辅助入口仍待验收。本轮没有修改 Codex core、app-server、LiteLLM 参考或授权检查，没有部署、暂存或提交；付费推理累计仍为 0 / CNY0.00，原 CNY1.00 上限不重置。


### 2026-10-16：首次已知 Key 认证失败的凭据级拒绝（开发验证）

新增独立 mTLS 控制路由，在首次请求尚无 hold 时，按实际呈交 Key 的 SHA-256 找回保留的原凭据。只有该凭据预先冻结且当前 LIVE 的原网关可记录拒绝；task/generation 取自原记录，不接受调用者自报，不补造 hold/turn、认证成功或运行资格。未知指纹或无法核验归属时保持拒绝，不能据此获得发送权限。

V054 追加不可变拒绝事实，与既有 V052 hold 拒绝共同阻断该 generation 的新签发、领取和发送。原待发送 hold 原子转 REJECTED，已占用发送转 UNKNOWN；重复调用保留原回执，晚期失败完整回滚。原撤权、元数据查回和冻结快照清理仍可继续。真实 PG、Redis、物理 mTLS、并发及迁移证据见[阶段报告](../../../management/testing/results/litellm-native-credential-authentication-failure-20261016.json)。

该阶段仅完成拒绝控制组件，生产 LiteLLM 认证错误 hook/Main 全链接线、独立运行端来源及正式企业授权/CNY/预算验收仍开放。没有修改 Codex core、app-server、固定 LiteLLM 参考或授权校验，没有部署、暂存或提交；付费推理累计仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。A11 及金额账本范围不扩展。


### 2026-10-16：固定 LiteLLM 原生认证异常 hook（开发组件）

新增项目自有 ASGI 包与可选派生镜像入口：保留原生启动/认证/预算/企业授权检查，在原生配置加载后注册首位回调。只从实际单个 Bearer Authorization 值计算摘要；正文、metadata 或原生归一化 `api_key` 不能替代实际 Key。实际请求内的认证异常先关闭后续发送，再通过物理 mTLS、CA/主机名及原服务证书固定提交凭据级拒绝；只发送 schemaVersion 和摘要，原 task/generation 由 Java 保留映射决定。同一请求并发失败回调共用原控制请求；HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 终止原生 401 刷新重放，SSE 终止事件后不转发后续数据。

固定目标 core 1.106.0 / enterprise 0.1.76 中的原生启动、HTTP 认证、回调及 Router 本地合成 401 已验证；配置重试和 fallback 后仅发送一次本地 Provider 请求。mTLS 回执和正向 admission 仍为明确测试夹具，不能视为真实 Java/PG 或生产运行资格。控制端不可用时中断本次调用，但不伪造持久拒绝；跨 worker/generation 的不确定结果仍须与生产 admission 联验。

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](../../../management/litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](../../../management/testing/results/litellm-native-authentication-hook-20261016.json)。


### 2026-10-16 原生认证终止至 Java/PG 联合验证

固定 core 1.106.0 / enterprise 0.1.76 镜像中的实际原生 Key，已覆盖删除、过期、封禁后的 Responses 认证失败，并通过项目 Python 回调、物理 mTLS、Java 入口和实际 PostgreSQL 取得原任务/generation 的不可变拒绝回执。数据库拒绝写入回滚时，调用仍中断且没有持久回执；移除注入故障后的显式新请求才写入成功。调用者直接提交已知 Key 摘要无法选中原任务。实际镜像清单及五个策略模块摘要逐例核验。

业务、运行端、价格准备和 Java 侧 Key 映射仍为明确内部夹具；原生 Key 由实际原生管理 API 创建。该结果不代表 Java 真实 Key 签发/交付、独立运行端资格、正常首请求确认/发送、Main/native 完整链或正式企业 CNY 预算验收。生产正常推理继续默认拒绝。Codex core/app-server、参考源码与企业授权检查未改；付费推理累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。命令、回归结果、失败记录与清理结果见[联合验证报告](../../../management/testing/results/litellm-native-authentication-mtls-20261016.json)。

## 2026-10-16 首期正常请求的网关控制桥

按已接受的业务准入边界，LiteLLM ASGI 入口新增实际 HTTP 请求的网关 UUID 和分块正文摘要，接通 post-auth observe、有界 GET 等待原 Main 确认及逐 deployment 一次 claim。原生 thread/turn 兼容头只作待核对提示，不充当独立证明；认证异常终止，不修改 Codex core，不承诺跨 401 稳定编号。领取回执不确定时禁止重试，取消/中断保留原占用。请求结束只报告 transport 状态，不结算费用或伪造 native turn 完成。

52 项不同 Python 检查在固定打包镜像中通过；物理 mTLS 和真实 Router 使用明确业务/Main/上游夹具。Java 生产请求 Authority、Main 自动确认、实际 Key 采用/完整 Electron/native 及全入口约束继续开放，故当前正常调用仍默认拒绝，不能据此关闭 X03 或企业授权/CNY/预算门禁。验证与失败修复见[本轮报告](../../../management/testing/results/litellm-native-normal-admission-20261016.json)。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置；独立客户端系统服务及设备/进程证明后补。

本轮另有 6 项 Java 策略单元及 4 项真实 Virtual Key → Java 物理 mTLS/PostgreSQL 联验通过；原生有效 Key 实际发出业务观察，缺少生产 Authority 时拒绝，删除/过期/封禁及事务回滚的认证终止保持。Java 主体/Key 映射与价格准备仍为内部夹具，不代表 Main 正常正向链或正式企业预算验收。

## 2026-10-16 首期生产业务归属 Authority

已按 `TRUSTED_MAIN_V1` 装配 `NativeBusinessRequestAuthority`，从当前 PG 来源核对原准备/凭据/租约、会话/身份、Main 持有证明、完整组织与模型/价格授权、任务累计限额；确认和发送继续经过真实 turn 激活及最终约束。独立进程来源未接入，`processGeneration` 三端合同保留显式 `null` 并纳入原签名；没有伪造独立资格。激活递增任务版本后，首个暂扣仍保留原签名版本和期限，后续新 HTTP 请求使用当前版本，查回原请求不重复占用。

9 项真实 PG 准入集成、6 项策略单元、54 项打包 Python 检查及 Desktop 基线通过：2,934 项单元/集成通过、3 项既有真实 Runtime 检查跳过，另 89 项组合约通过。本次修改文件定向 lint 零警告；全量 lint 零错误，保留仓库既有警告。重复的提交前核验导致期限失败，以及把过期未发送 hold 当作永久占位的测试错误预期，均已修正并保留记录。结果见[业务归属验证报告](../../../management/testing/results/litellm-native-business-authority-20261016.json)。

Main 自动发现/确认、真实 Key 采用和 Electron/native 全链、其他模型入口限制、企业授权与 CNY/预算验收继续开放，不能据此关闭 X03。独立客户端系统服务及设备/进程证明后补。没有部署、暂存或提交；Codex core/app-server、LiteLLM 参考和授权检查未改。付费推理累计 0 / CNY0.00，原累计上限 CNY1.00 不重置。


## 2026-10-16 Main 精确范围暂扣请求发现

已补 Main 私有发现合同、Java Desktop 查询入口及 PG 原任务/会话/实例/准备/凭据归属核对。八项固定查询范围只返回一条未过期 HELD；零条等待原请求，多条拒绝选择，拒绝额外/重复参数。Main 同时核对当前签名身份及原 thread/turn；发现不会签名、激活或授发送权限，也不延长原 10 秒期限，没有新增 Renderer/preload 入口。

Main 自动确认编排、原生 Key 真实采用及 Electron/native 全链仍待接通。首期采用现有业务控制，独立客户端系统服务/设备与进程证明后补；不能把 Main 公钥持有证明写成独立运行端证明。认证异常继续中断，不修改 Codex core；正式企业授权、完整 CNY/预算及 T08–T13/X01–X03 继续开放。验证、失败修复与资源清理见[本轮记录](../../../management/testing/results/litellm-native-hold-discovery-20261016.json)。


## 2026-10-16 Main 原领取摘要持久保留

原一次性 CLAIM 的 Key 摘要与到期时间，现于材料交付前随 `CONSUMING` 写入 Main 既有加密 owner 日志，并核对实际字节、原 operationId 和接受回执。原记录不可替换/移除，Key 更早到期会及时中止 recipient；旧记录缺摘要时只允许读取/清理，不能补写成新证据。没有保存或向 Renderer 返回 Key 或该私有摘要；材料消费不代表原生采用或发送许可。

首期业务控制、独立证明后补的决定保持。生产 bootstrap、真实取密通道、原生 turn 来源及完整确认意图的持久保留/一次签名编排仍待接通，不能关闭完整员工调用链或 X03。认证异常即中断，不改 Codex core/app-server；正式企业授权与 CNY/预算尚未验收。验证和范围限制见[本轮记录](../../../management/testing/results/litellm-native-claim-evidence-20261016.json)。

## 2026-10-16 原生创建前配置来源与 Main 原意图

首期按 `TRUSTED_MAIN_V1` 业务控制、独立设备/进程证明后补。新增 Main 私有的 `GET /desktop/ai/native-bootstrap-config`，只接收固定 `schemaVersion=1`、`creationOperationId`、`clientTaskId`、`executionInstanceId`；额外/重复字段与其他方法拒绝。Java 从当前 NORMAL 桌面会话、账号认证版本、已登记 Main 公钥持有证明及当前 LIVE 网关归属生成非秘密配置，不接受调用方指定地址、模型、命令、Key 或身份。

运维须独立配置 `enterprise.ai.native-credential.inference-base-url` 为规范 HTTPS `/v1` 地址；空值或异常值拒绝，不从管理地址推导。返回固定 `daswork_enterprise` / Responses、禁用 OpenAI 自有认证和 WebSocket、请求/流重试均为 0；真实 turn 启动时必须显式传入当前受权原生模型路由。本次配置查询不选模型、不登记 thread、不领取 Key、不激活 binding 或授予发送权，`runtimeQualified=false`、`executionAuthorized=false`。观察回执最长 60 秒，并受原会话/实例证明有效期限制；不延长任何原期限。

Main 在读取前必须先完成原创建意图的持久保存；响应逐项匹配原企业/员工/会话/实例/公钥/创建操作范围，并复核当前登录和期限。原意图和配置回执可进入 Main 加密 owner journal，写入后不能替换、删去或延长；配置回执须单独持久保存后才可关联新 thread，不向已有 thread 补造 bootstrap。读取失败只保留原意图，不自动重复请求。

本阶段仅完成可信配置来源和私有持久化合同；当前 `EnterpriseNativeThreadHost` 仍为 metadata-only，尚未调用此来源，也未应用这些 Provider 参数。真实受认证 `auth.command` 通道、创建前配置应用、实际 Key 采用、真实 turn 来源和原 hold 确认意图的一次签名编排继续开发；不能据此宣称完整 bootstrap、员工推理或 X03 验收通过。后续须以实际 Electron/native/网关路径验证，独立证明延期不等于把随机端点或 Main 自报当作独立进程证据。认证异常即中断，不修改 Codex core/app-server，企业授权校验和 CNY/预算正式验收保持；付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。验证与限制见[本轮记录](../../../management/testing/results/litellm-native-bootstrap-source-20261016.json)。


## 2026-10-16 Main 私有原生取密通道（组件验证）

新增按原创建操作隔离的 Main recipient 与固定 `auth.command` helper。通道使用独立 Main 启动秘密、每连接随机挑战、请求 HMAC 与 AES-GCM 回复；随机端口/通道编号不构成认证。真实 thread ID 只能关联一次，领取范围固定到原企业、员工、会话、实例、任务、generation、binding、credential、delivery、lease 和原操作。交付时核对实际 Key 字节的 SHA-256、原 operationId 与原有效期；只接收一次材料，后续原生取密只能读取同一 RAM 副本。交付 HTTP 的超时信号只控制本次接收，不能延长或替代业务会话、撤销和原 Key 到期控制。失效时先关闭通道并清除私有字节，再调用 owner 停止原生缓存。

helper 内容摘要固定校验，资源通过 `extraResources/enterprise-native/credential-helper.mjs` 打包；签名安装包来源仍须独立验证。通道启动秘密仅进入 Main 所启动的原生进程环境，不进入 Provider 配置、owner 日志或 Renderer。原生 shell 环境策略排除 `DASWORK_NATIVE_CREDENTIAL_*` 且不加载用户 profile。真实固定 app-server/AI-free client、生产通道/helper 与本地合成上游已验证两个独立进程分别采用各自原 Key/模型、shell 工具及续调不继承通道秘密、撤销后原生缓存停止，以及临时原生日志/配置不含秘密。该 shell 检查不覆盖 MCP、插件、辅助/子代理、实时或任意宿主进程检查。

首期保持 `TRUSTED_MAIN_V1` 业务控制；helper 握手仅证明持有 Main 启动材料，不能作为独立进程证明、真实采用回执或发送许可，`runtimeQualified` 不据此提升。此阶段生产 `EnterpriseNativeThreadHost`/TaskService 尚未调用该组件，验证中的业务权威、领取范围、Key 和上游是明确夹具，不能关闭完整员工调用链、bootstrap 或 X03。下一步在原创建意图/配置回执持久保存后，接入每次创建独立的原生 host、固定 helper/provider 配置及原 CLAIM recipient，再接实际 turn 与原 hold 确认意图的一次签名编排。认证异常即中断，Codex core/app-server 和企业授权检查不改；正式企业授权与 CNY/预算验收仍开放，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。验证与限制见[本轮记录](../../../management/testing/results/litellm-native-credential-channel-20261016.json)。


## 2026-10-17 Main 原生创建与私有领取接线

生产 TaskService 现已接入原生创建前配置来源：先保存原创建 owner，再保存 bootstrap 原意图，完成一次只读配置查询后单独保存回执，复核当前会话/实例证明，随后启动原生进程。实际 `thread/start` 返回的真实 thread ID 先持久保存，再发起原任务登记；注销与已知响应竞态仍保留原 thread ID，磁盘保存失败则关闭新缓存。配置读取或原生结果不确定时，重复原操作只读取/核对原记录，不重复启动或补签新登记；登记 POST 回执丢失仍只 GET 原操作。

每次创建使用独立 app-server、`CODEX_HOME`、HOME、workspace 和私有 RAM 取密通道。Main 在启动前应用原回执的固定 HTTPS Provider、Responses、零请求/流重试和固定摘要 helper，并禁止模型回退、WebSocket、插件/应用/子代理等旁路，排除外部 Provider 凭据、代理及个人配置。初始模型仍为 `enterprise-unqualified`，本阶段没有 turn 入口；真实 turn 必须另行明确传入当前受权原生模型路由。初次应用须在 60 秒配置观察期内，后续缓存期限由原会话/证明、原领取范围及 Key 到期控制，不能用重新读取配置延长。

原创建连接保留至撤销/到期/关闭；意外断线即关闭原缓存，不重连带入旧材料。Main 私有 `claimCredential` 默认仅选择该原创建、真实 thread ID 对应的活跃 recipient，不增加 Renderer CLAIM 入口。历史 owner、冷启动或已停止缓存只支持原元数据读取/清理，不补造配置或新的 recipient，不重新领取原 Key。既有“生产 host/TaskService 尚未接入”说明属于此前组件阶段记录，本节更新该接线状态。

本地验证直接运行生产 TaskService、ExecutionIdentity、owner store、原生 host/helper 和固定 app-server，验证两个真实独立进程、真实 Main 签名、原意图/配置/thread 的保存顺序、丢失登记回执的原 GET 恢复、丢失配置读取不重复启动，以及注销后两个子进程均退出。管理权威、会话核验、存储加密适配器、领取 scope/Key 为明确夹具；真实 ISSUE/CLAIM 服务协议、Electron/安装包/OS safeStorage、实际 turn/首请求 hold 的完整一次签名确认和正式企业 CNY 预算验收仍未完成，不能关闭完整员工推理或 X03。

首期继续按 `TRUSTED_MAIN_V1` 业务控制调用，独立设备/进程证明后补，`runtimeQualified=false`、`executionAuthorized=false` 不因创建或材料消费变更。认证异常即中断，Codex core/app-server/rollout-trace、固定 LiteLLM 参考及企业授权校验保持。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。测试、失败记录和具体限制见[本轮验证记录](../../../management/testing/results/litellm-native-bootstrap-wiring-20261017.json)。


## 2026-10-17 Main 实际 turn 与原 hold 一次确认编排

首期继续采用 `TRUSTED_MAIN_V1`：允许依当前会话、任务、组织/模型权限、凭据和租约控制调用，独立设备/进程证明延期。本节更新前节“尚无 turn 入口”的实现状态；不提升 `runtimeQualified`，不修改 Codex core/app-server/rollout-trace，不绕过企业授权。

Main 私有 `startNativeTurn` 已接上原活跃领取记录：复核当前会话、原配置/实例证明、唯一 PREPARED 准备与 CONSUMED 领取、原 recipient、当前模型选择及原任务/凭据状态。启动前持久保存 `MAIN_NATIVE_TURN_V1` 原意图；原创建连接仅调用一次类型化 `turn/start`，明确传入固定合同路由 `dw-model-{modelId}-r{revision}-p{priceRevision}`。实际 turn ID 只取同一原连接的原生通知/响应，先保存再开始发现对应 hold；并发 turn、隐式 steer、冷恢复创建或未知结果下的替代 turn 均拒绝。当前 V1 仍只支持该首份准备绑定一个实际 turn，不在此阶段扩展跨代续聊。

Main 只查询原任务/代次/凭据/binding/lease/实例/thread/真实 turn 的待确认请求，再核对配置所属 service/gateway、当前认证/策略版本、原 Key 指纹、租约序列、到期上限及显式 `processGeneration=null`。签名前再次读取原任务与领取状态；首个 hold 使用准备时任务版本，激活后同一 turn 的后续 hold 使用递增一次的当前 RUNNING 版本。完整原 HELD 记录先落盘，签名哈希再单独落盘，之后才允许一次确认 POST；不保存 Key、原始签名或请求/响应正文。保存失败、上下文变化、认证恢复事件、撤销或结果不确定即关闭原连接、撤回本地领取使用权并保留原记录；不签第二次，不创建替代 turn，不领取新的上游发送许可。

owner 日志增加可选的原 turn/hold 记录，保留旧日志兼容；独立原子更新读取最新 owner，原意图/真实 ID/原 hold 不可改写，确认/发送结果只能单向观察。陈旧控制快照不能覆盖 turn 日志。Main 私有 `readNativeTurn` 仅查询原 hold 并更新元数据；即使后来查到 CONFIRMED，UNKNOWN turn 仍不恢复执行。首期每个 turn 最多保留 128 个原 hold，并继续受既有 4 MiB owner 索引上限约束；容量不足时拒绝继续，不删除原操作以重试。

定向验证覆盖启动前保存、真实 ID 先保存、激活后版本变化、一次签名两次保存顺序、存储失败、注销、授权/凭据/模型变化、原意图篡改、并发、未知结果与原 GET 恢复。真实固定版本 app-server 探针获得一个实际 turn ID 后主动取消，验证原连接不再接受 turn 且两个自建子进程退出；不可达 HTTPS 夹具没有成功模型响应，也没有真实网关放行。此前等待该不可达地址自然返回终态的探针超时已保留记录，不能计作通过。

本阶段未新增 Renderer/IPC turn 入口或消息流适配，未完成真实 Java/PG ISSUE/CLAIM→原生请求→hold→Main 确认→单向发送的正向全链路；Electron/安装包/OS safeStorage、企业授权环境及正式 CNY 预算验收、T08–T13/X01–X03 仍开放。独立预算运行端证明延期不取消另行适用的 AT-PIPE/AT-BUNDLE 发布门禁。付费推理累计仍为 0 / CNY0.00，原 CNY1.00 上限不重置。验证、初次失败及具体范围见[本轮验证记录](../../../management/testing/results/litellm-native-turn-orchestration-20261017.json)。


## 2026-10-17 原生消息流的 Main 接线

首期继续按 `TRUSTED_MAIN_V1` 业务控制调用，独立设备/进程证明延期，`runtimeQualified=false`；认证异常中断、不改 Codex core。模型选择面板已去掉把独立运行资格当作当前阻塞的提示，改为说明调用时核验当前账户、模型权限和预算。

Main 私有 `startNativeTurn` 增加可选的既有 `UIMessageChunk` 接收端。原创建连接复用 AI-free client 的 `CodexRunEventNormalizer`，在真实 turn ID 持久保存之后，按原 thread/turn 转交中性事件；其他 thread/turn 或无 turn 归属的消息不转交。尚无实际 ID 的消息、排队容量超限、接收失败、注销或认证恢复关闭原调用，不重连、不重试、不创建替代 turn。终态立即关闭 hold 新确认准入，同时允许在原当前业务归属内交付该实际终态的消息。

Main 复用既有 `CodexUiMessageAdapter` 输出文本、思考和实际工具结果；只附带 threadId/turnId/messagePhase 展示元数据，Provider 原错误改用固定提示，不向接收端回传原生配置或敏感 headers。单次待处理原生消息上限 512 条/4 MiB，UI 流上限 65,536 块/16 MiB UTF-8 字节；超限关闭而不丢弃后继续执行。接收端抛错时先同步撤回 Main 新确认权，再等待原生退出；不能在等待退出期间继续确认新请求。消息流为当前进程内的即时交付，不增加可靠正文存档、历史正文恢复、金额账本或 A11 采集。原 turn/hold 日志仍不保存消息正文。

本次仅补 Main 内部消息接线，未新增 Renderer/IPC turn 启动入口或完成员工聊天界面接入；现有业务控制/领取白名单保持。真实 Java/PG→ISSUE/CLAIM→原生模型请求→hold/确认→单向发送，以及正式企业授权/CNY 预算验收仍待完成。定向及回归结果、局限见[消息流验证记录](../../../management/testing/results/litellm-native-message-stream-20261017.json)。

### 首期员工调用的一次性 Main 业务编排（2026-10-17）

继续按 `TRUSTED_MAIN_V1` 业务控制调用，独立设备/进程证明后补，`runtimeQualified=false`；认证异常中断，Codex core/app-server/rollout-trace 与企业授权校验保持。

Main 私有 `startNativeChat` 已串联原任务创建、准备、ISSUE、私有 CLAIM 及 `startNativeTurn`，沿用当前账户、模型选择、任务/凭据/租约和原 hold 确认控制。首次请求先在加密 owner 索引中原子保存不可变工作流：原请求、原会话、正文摘要和四个不同步骤编号，随后才允许 bootstrap/native 或远端效果；不保存提示词、回复、Key 或签名正文。原编号跨 owner 保留，不能借其他创建/准备操作占用，也不能在原任务产生效果后附加或改写工作流。

同一原请求及相同正文再次提交，只返回原元数据；任一步响应丢失、Main 重启或同一业务用户重新登录，都不继续未完步骤、不重新 CLAIM、不补建 turn。同编号更换正文拒绝。Main 私有 `readNativeChat` 只读取本地原记录；远端原操作查回仍沿用已有控制接口，不能因查回成功自动执行下一步。无当前进程内原工作流且无真实原生终态时显示 UNKNOWN；已保存的原生 COMPLETED/FAILED/INTERRUPTED 仅是原生结果，不表示 Java 任务已闭合、上游停止已确认或费用已最终结算。普通 Renderer 准备/发放接口不能推进此工作流。

此阶段尚未新增 Renderer/IPC 启动、停止或消息重连入口，未完成员工聊天界面、Java 任务终态同步或真实企业正向全链。单次即时消息仍复用现有 Main adapter；没有增加可靠正文归档或 A11。正式企业授权与 CNY/预算验收继续开放，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。测试及限制见[本次验证记录](../../../management/testing/results/litellm-native-chat-workflow-20261017.json)。

### 首期员工调用的 Main 停止请求（2026-10-17）

继续采用 `TRUSTED_MAIN_V1` 业务控制，独立设备/进程证明延期，`runtimeQualified=false`；认证异常中断，Codex core/app-server/rollout-trace 和企业授权校验保持。

Main 私有 `stopNativeChat` 只接收业务停止编号与原工作流编号。复核当前会话和永久企业/员工归属后，在原加密 owner 上原子保存不可变停止意图：原停止编号、原工作流、请求会话/时间和 Main 生成的清理编号。相同停止仅返回原元数据，并发重复只允许一条后台清理；不同停止编号不能覆盖原请求。原编号跨 owner 保留，普通快照不能改写停止意图，在途控制回执保存时也不能将其删除。停止请求与本地状态读取不排在耗时的启动控制队列之后。

保存后立即中止原工作流信号并撤回原领取的新确认权，关闭原创建的本地通道/缓存；停止回执不等待原生退出。保存失败也撤回原本地权限，但返回保存失败，不确认停止已持久保存、不从未保存意图签发清理。原在途步骤结束后不再推进下一步；待原步骤/本地关闭写入结束，沿用既有接口，按原 ISSUE 来源和预留的唯一清理编号尝试撤销凭据。清理响应丢失只允许显式查询原操作，不补签、不重发；重复停止、Main 重启或后续合法登录均不自动恢复调用或清理步骤。尚无 ISSUE 时无法建立凭据清理，继续保留未确认状态。

状态仅投影 `STOP_REQUESTED`、原凭据清理的 UNCONFIRMED/PENDING/CONFIRMED 和上游停止 UNKNOWN；已保存的真实原生终态仍保留原结果。关闭子进程、凭据撤销或清理完成均不代表上游请求已停止、Java 任务已终结或费用已最终结算。此阶段未新增 Renderer/preload/shared 停止入口、员工界面、消息订阅/重连或 Java 任务停止回执，未完成真实企业正向全链与授权/CNY 预算验收。独立预算证明延期不取消 AT-PIPE/AT-BUNDLE 发布门禁；付费推理累计仍为 0 / CNY0.00，原 CNY1.00 上限不重置。验证及限制见[停止流程验证记录](../../../management/testing/results/litellm-native-chat-stop-20261017.json)。

### 首期员工调用的业务接口与原消息回放（2026-10-17）

继续采用 `TRUSTED_MAIN_V1`：首期依当前会话、任务归属、组织/模型授权、凭据/租约及预算控制调用；独立设备/进程证明和客户端系统服务后补，`runtimeQualified=false`。认证异常中断，不改 Codex core/app-server/rollout-trace，不绕过企业授权校验。

新增 `window.desktopApp.enterpriseChat` 的 `list/start/read/stop/attach` 五个受限业务接口，共享严格 schema、preload 白名单和 Main handler 均已接线。只接受业务请求编号、正文、原工作流编号或回放游标，不接受 Key、Provider 配置、原生 RPC 或调用方自报的资格。Main 校验桌面主窗口、当前主 frame 和来源；读取、列表和订阅另核对当前会话和永久企业/员工归属。`start` 只确认原工作流已持久预留，不表示推理成功。原编号重复仅观察，丢失启动回执时可用 `list` 找回原元数据，不重新签名、领取或启动。

原生消息继续复用既有 Main adapter 和 `CodexChatStreamEnvelope`，经实际 Electron MessagePort 发送。Main 仅保留当前进程内有界正文回放：每个原工作流最多 65,536 条/16 MiB、4 个订阅；最多 16 个 journal，正文合计不超过 64 MiB。新调用需要空间时只淘汰已结束的 journal；当前调用正文超限即关闭原调用的新确认准入并报告流不可用，不静默丢弃后继续执行。窗口重载按原请求和已接收序号补发，退订或关闭窗口只断开订阅；`attach` 不创建任务、申请凭据、恢复执行或补建 turn。Main 重启、会话切换或正文被淘汰后只保留原业务元数据，明确报告正文不可回放，不伪造历史消息。正文和 Key 不写入 owner 日志，也没有新增可靠归档或 A11。

停止仍需显式业务 `stop`，沿用原不可变停止意图和至多一次后台凭据清理；`STOP_REQUESTED`、凭据清理与上游停止 UNKNOWN 分开。消息 finish/aborted/error 及本地进程退出不能替代 Java 任务终态、上游停止回执或最终费用。原准备/凭据拒绝的细分业务原因目前尚未投影到新快照，界面接入时仍需补齐；不能把 UNKNOWN 显示为成功或已确认取消。

本节更新此前“尚无 Renderer/preload 业务入口或消息重连”的阶段状态；员工会话界面尚未接入这些接口。已验证严格输入、当前 owner、原消息顺序及回放、会话切换/重启拒绝恢复和实际 Electron 跨进程接线；Electron 接线检查的 TaskService/会话是明确夹具，原生生命周期回归也不代表企业正向推理。真实 Java/PG→ISSUE/CLAIM→原生请求→TLS 网关 hold/确认/发送/停止、Java 任务生命周期、正式授权及 CNY/预算验收继续开放。AT-PIPE/AT-BUNDLE 发布门禁保持；付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。测试和具体范围见[业务接口与回放验证记录](../../../management/testing/results/litellm-native-chat-stream-20261017.json).

### 员工界面的原提问读取与明确拒绝投影（2026-10-17）

在既有企业聊天业务白名单上新增只读 `enterpriseChat.recover({requestId})`，与 `list/read` 一样核验当前会话和永久企业/员工归属，Main handler 再核验原桌面主窗口、当前主 frame 和来源。只返回原快照及 `replay=AVAILABLE + originalText` 或 `UNAVAILABLE`；不接受调用方正文、地址、Key、原生参数或额外字段，preload/Main 均拒绝其他请求编号或额外秘密字段的回执。查询不启动任务、不查回凭据、不读原生历史、不签名，也不恢复执行。窗口可先取原提问再从原序号订阅回复，不能将读取到的正文自动重新提交。

原提问仅加入 Main 当前进程的既有 journal，与回复信封共同计入每个 16 MiB 和合计 64 MiB 的序列化 UTF-8 字节预算，原消息条数、订阅和 journal 数量上限保持。正常终态在 journal 保留期间仍可读取原提问；会话切换、淘汰或容量失效清空对应 journal 的提问及回复。Main 重启后不从 owner 摘要补造正文，返回原业务元数据和明确的 UNAVAILABLE；本次不新增正文持久化或可靠归档，既有原生运行时历史不因本接口被读取或改写。

原工作流没有原生 turn 记录时，仅从其不可变步骤编号对应、已验证并保存的准备/ISSUE/CLAIM 拒绝回执投影 `phase=REJECTED` 和固定枚举 `rejection.stage/reasonCode`。缺失回执、其他操作的拒绝、响应丢失或已有未知 turn 均不能据此标记“未执行”；继续保留 UNKNOWN 或实际原生结果。停止请求优先保留停止状态，不能由拒绝或本地退出推导 Java 任务结束、上游停止或最终费用。拒绝仅表示原模型调用未获准，不代表 bootstrap/thread 从未创建，也不提供自动重试。

本节完成员工界面接线前缺少的原提问基线和明确业务原因；界面本身、跨代次续聊与完整企业正向调用仍未交付。首期继续依 `TRUSTED_MAIN_V1` 业务控制，独立设备/进程证明及系统服务后补，`runtimeQualified=false`；认证异常中断，不改 Codex core/app-server/rollout-trace，不绕过企业授权。真实 Java/PG、原生请求、TLS 网关 hold/确认/发送/停止和正式授权/CNY 预算验收保持开放，AT-PIPE/AT-BUNDLE 发布门禁保持；付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。验证与具体限制见[原提问与拒绝投影验证记录](../../../management/testing/results/litellm-native-chat-recovery-20261017.json).


### 员工聊天的原调用界面适配层（2026-10-17）

新增 Renderer 业务适配 `EnterpriseChatConversation`，以既有 `ConversationTranscriptController` 解析原消息，不另建模型 client 或第二套流解析器。每个实例固定一个原业务 requestId：`new` 模式至多提交一次 `enterpriseChat.start`，开始回执只表示原意图已登记；`existing` 模式没有再次开始入口。回执丢失或仍在等待时可以只读核对原编号，不能自动重发。显式重连先读取原提问，再用新呈现实例从原序号 0 重建一份消息，不把恢复出的正文重新提交，不复用旧呈现实例重复追加。Main/preload 的 start/read/stop 回执也必须匹配原工作流编号，停止操作的 UUID 与原工作流 UUID 分开核验。

原生回复继续保留文本、推理和工具输入/输出；AI SDK `finish` chunk 不代表业务成功，只有 Main 原 journal 的终态信封才结束对应呈现。适配层随后只读核对原业务快照，保留明确拒绝、UNKNOWN、实际原生终态、停止意图及上游停止 UNKNOWN 的区别，不由凭据清理推出任务结束或费用结算。停止只在员工显式操作时提交一个不可变意图；回执不确定后只核对，不重复发送。窗口断开/卸载仅关闭订阅；当前会话/归属失效立即清空本适配实例的提问、回复和业务元数据，忽略旧连接迟到事件。

本阶段交付的是可复用的 Renderer 业务适配层，**尚未挂载员工 React 聊天界面**，也未完成个人消息呈现的能力隔离、工作区接线、跨代次续聊及真实 Java 任务生命周期。Electron 探针在真实隔离 Renderer 中运行此适配层、既有消息解析和生产 preload/Main/journal，但 TaskService/会话/原生结果均为明确夹具；不能作为真实企业正向调用或正式授权预算验收。首期继续 `TRUSTED_MAIN_V1`，独立设备/进程证明及系统服务后补，`runtimeQualified=false`；认证异常中断，不改 Codex core/app-server/rollout-trace 或企业授权校验。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。具体检查和未完成项见[原调用界面适配验证记录](../../../management/testing/results/litellm-native-chat-conversation-20261017.json).


### 员工原调用聊天界面（2026-10-17）

企业账户入口现已挂载员工普通聊天界面：明确选择企业模型后，经既有受限业务接口登记原调用；复用现有 Lexical 输入、原消息解析、Markdown、推理及工具记录呈现。准备失败或开始回执不确定时保留输入，只允许核对原编号；窗口刷新发现并回放原消息，不重新提交。停止前须已观察到原调用登记，显式停止至多发送一次，回执不确定后只读核对。开始登记、原生本轮结果、Java 任务结束、上游停止及最终费用保持分别显示，UNKNOWN 不投影为成功或零费用。

账户只读复核期间保留当前聊天；当前会话/归属失效立即清除消息，旧账户查询迟到回执不能重新打开已撤回的界面。共享消息组件使用受限呈现上下文：保留资源、差异和工具记录，禁止借用个人模式的文件探测、图片解析、补丁、审批或子会话导航。未接入的授权工作区、附件、图片预览、操作确认、续聊和新任务入口明确标示；本次仅完成普通单次原调用界面，不代表 E01/E02 或跨代次任务生命周期全部完成。

继续执行用户确认的 `TRUSTED_MAIN_V1`：会话、任务归属、组织/模型权限、凭据/租约及预算控制仍生效；独立设备/进程证明和客户端系统服务延期，`runtimeQualified=false`，不得将业务核验描述为独立进程证明。认证异常中断，不改 Codex core/app-server/rollout-trace，不绕过企业授权。真实生产 TaskService→原生→TLS 网关及 Java/PG 正向联调、跨代次续聊和正式授权/CNY 预算验收仍未完成；Electron 窗口检查采用生产 UI/preload/Main/journal，账户、TaskService 和原生结果为明确夹具。A11 延期、AT-PIPE/AT-BUNDLE 门禁保持；付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。详见[员工聊天界面验证记录](../../../management/testing/results/litellm-native-chat-ui-20261017.json)。


### 员工界面至真实原生进程的 TLS 夹具联调（2026-10-17）

新增可复现验证器，真实运行生产员工 React/Lexical、preload/Main IPC、CatalogService、TaskService、ExecutionIdentity、加密 owner 与内存 journal、NativeThreadHost、固定取密 helper 和锁定 Codex app server。账户核验及服务端模型/价格、准备、凭据/租约和 hold 权威明确使用夹具；没有替换或 spy 这些 Main 组件。真实原生请求采用领取的 Key，经校验证书的 HTTPS 夹具暂扣；Main 保留真实 turn 和原 hold、持久保存签名摘要后确认，网关取得一次发送占用后才向独立本地模拟 Provider 发送原请求。正常及确认回执丢失均只发送一次，窗口重载仅回放；turn 不匹配或终止型认证错误均不确认、不发送、不自动重试。原生附带的只读 `/v1/models` 探测明确返回 404，不成为员工目录或默认模型来源。

本节将“生产 TaskService/真实原生完整桌面接线未验证”推进为本地 TLS 夹具联调通过；真实 Java/PG 权威、LiteLLM 生产网关、正式企业授权/CNY 预算、任务终态及跨代次续聊仍待联合验收。首期继续 `TRUSTED_MAIN_V1`，独立设备/进程证明及系统服务延期，`runtimeQualified=false`、`processGeneration=null`；认证异常中断，不改 Codex core/app-server/rollout-trace 或企业授权检查。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。复现、失败修复和资源回收见[桌面真实原生联调记录](../../../management/testing/results/litellm-native-chat-integration-20261017.json)。


### 真实 LiteLLM 正常准入与 Java/mTLS/PG 联验（2026-10-17）

固定 core 1.106.0 / enterprise 0.1.76 镜像中的真实原生 Key、认证、策略入口和 Router，现与实际 Java 业务 Authority、物理 mTLS、PG hold/激活事务和独立本地模拟 Provider 联验。普通及流式成功在原 hold 取得 Main 证明私钥签名后仅发送一次；确认前撤销授权不产生成功激活或上游发送；发送占用已提交但回执丢失时保持 UNKNOWN、零上游，不补领发送许可；Provider 401 仅发送一次，写入原 generation 的持久拒绝并阻断 Router 重试/fallback。UPSTREAM_FINISHED 只表示传输结束，不表示业务完成或费用结算。

状态 GET 改为核验当前网关身份并读取已提交的原 hold 快照，不再等待 Main 确认事务的全局/行排他锁。确认尚未提交时只返回原 HELD；GET 始终不授发送权限，CONFIRM/SEND 的原锁、当前业务重验、两秒控制期限和十秒 hold 期限保持。暂扣事务内使用事务级 `join_collapse_limit=1`，使按唯一编号核对的多表查询按 SQL 连接顺序规划；不改变任何权限条件，提交或回滚后恢复连接原设置，不修改全局数据库配置。并发确认、跨网关读取及撤销网关回归共同验证此边界。 集成夹具改用与应用一致的 Hikari 连接池，逐例关闭；避免每次数据库读取都创建冷 PG 后端而反复规划权限函数。

本轮请求通过实际原生 ASGI 路由发起，控制与 Provider 使用真实网络；准备身份、主体/价格及已领取凭据元数据仍为显式内部夹具，Key 由真实原生管理 API 创建，但它是独立测试 Key；实际受限 Key 的业务签发/领取与原生属性绑定仍待同次联验。签名由测试进程按预置 turn 给出，没有连接真实 Main/Codex，不代表实际 Key 签发/交付或员工桌面至 Java/LiteLLM 的同次完整链。独立设备/进程证明与系统服务继续延期，首期 TRUSTED_MAIN_V1、runtimeQualified=false、processGeneration=null；Codex core/app-server/rollout-trace、固定参考源码及企业授权校验未改。正式企业授权/CNY 预算、任务终态与跨代次续聊仍待验收；付费调用累计 0 / CNY0.00，原 CNY1.00 上限保持。结果、早期夹具失败与清理证据见[真实网关与 Java 联验记录](../../../management/testing/results/litellm-native-positive-mtls-20261017.json)。


### 实际员工桌面、Java 签名服务与原生 Key 拒绝联验（2026-10-17）

真实员工 React/Lexical、preload/Main、ExecutionIdentity、TaskService、加密 owner、NativeThreadHost 和锁定 Codex 进程现与生产 Java HTTP 控制器及实际 PostgreSQL 串联。Main 用真实私钥登记实例、创建任务、绑定真实原生 thread、签名准备并发起一次 ISSUE；Java 使用生产签发协调器，经证书校验的 TLS 请求固定 core 1.106.0 / enterprise 0.1.76 的真实 `/key/generate`。账户登录传输、主体/组织和模型/CNY 价格观测仍是明确夹具；没有用夹具替代 Main 控制组件、Java 签名/事务/凭据服务或原生管理 API。

受限执行 Key 的真实请求保留员工、直属 Team、Organization、完整祖先 Tags、模型、路由和原绑定 metadata。当前无企业授权，原生在 Tags 授权检查处拒绝。Java 保留原 `ISSUE_UNKNOWN / cleanup=PENDING` 和原签发占用，Main 不进行 CLAIM 或创建 turn，网关不产生 hold/激活，模型推理请求数为零。员工显式核对原调用及窗口刷新后仍保留同一任务、thread、准备和凭据操作；Java 签发 POST 与原生 Key 生成请求均只有一次。未知结果不自动重发、不释放旧执行占用，也不把拒绝显示为成功或零费用。

这是无授权时的真实签发拒绝链，**尚未完成受限业务 Key 的成功签发/交付、实际 Main 至 Java/LiteLLM 的正常推理全链或企业预算验收**。原生 User/Team 只经真实 API 建立基础测试记录，没有伪造 Organization、Tag、预算或企业资格，也没有为该调用另发无限制测试 Key。前一阶段的独立 Key/预置身份正向联验仍按其原夹具范围解读，不能与本次拒绝链拼接为同一次正向验收。

首期继续采用用户确认的 `TRUSTED_MAIN_V1`，按现有会话、任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用；独立设备/进程证明及客户端系统服务后补，`runtimeQualified=false`、`processGeneration=null`。签名核验只证明当前 Main 业务实例持有登记私钥，不证明独立进程来源。认证异常中断，不修改 Codex core/app-server/rollout-trace、参考源码或企业授权检查。任务终态/停止、工作区/审批、跨代次续聊及正式授权/CNY 预算仍开放；A11 延期，AT-PIPE/AT-BUNDLE 发布门禁保持，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。结果与具体夹具边界见[本次联验记录](../../../management/testing/results/litellm-native-desktop-java-20261017.json)。


### 签名代次封禁与 Main 原生结果回执（2026-10-17，后端阶段）

首期仍按用户确认的 `TRUSTED_MAIN_V1` 执行业务控制，独立设备/进程证明与客户端系统服务延期；`runtimeQualified=false`、`processGeneration=null`，Main 签名只证明当前登记业务实例持有私钥。会话、永久任务归属、组织/模型权限、凭据/租约、非金额限额及原生预算检查继续保留。

新增 Java 签名生命周期合同 `DESKTOP_GENERATION_LIFECYCLE_V1`：`STOP` 记录原任务/代次的单向封禁，`NATIVE_TERMINAL` 保存 Main 报告的原 native thread/turn 与 COMPLETED/FAILED/INTERRUPTED。操作绑定原准备编号、完整原意图、当前会话及登记实例，挑战限时 60 秒且每会话最多 8 个待签名请求；签名只消费一次，重复或丢失响应后 GET 原操作，不更换意图或另建执行。停止允许当前永久所有者在模型授权撤回后收紧旧权限；原生结果必须来自原准备会话/实例。尚未激活的失败 turn 可记录为 MAIN_REPORT，不能补造网关激活或独立证明。

V056 将封禁回执与原签名消费、未发送 hold 的 CANCELLED、已领取发送权的 UNKNOWN 及审计写在同一事务中。网关新观察/确认/发送领取和原生凭据 ISSUE/交付写入均拒绝该代次；凭据撤销与原元数据查询继续可用。停止与领取并发时，以原领取事务的先后为准：先领取的请求保留一次发送占用及 UNKNOWN，不能从停止回执推导上游未发送。UPSTREAM_FINISHED 仍不能清除累计/未决占用。

回执 `fenceRecorded` 仅表示该原操作的封禁已记录；原生结果来源明确为 MAIN_REPORT，任务闭合 UNCONFIRMED、上游停止 UNKNOWN、费用结算 UNKNOWN。此阶段保留 task/generation 原状态与累计时间/次数，不自动 CLOSED、不释放未决调用、不开放新代次。**当前 Main/员工停止流程尚未自动调用本合同，后续须接线与同次联合验证；不能据此宣称桌面停止全链或任务终态已完成。** 没有新增 A11、正文归档或金额账本，没有修改 Codex core/app-server/rollout-trace、固定参考或企业授权校验；有效企业授权、受限业务 Key 正向全链、正式 CNY/预算与发布门禁继续开放。

验证命令、夹具边界、早期失败及回收记录见[后端生命周期报告](../../../management/testing/results/litellm-native-generation-lifecycle-20261017.json)。付费推理累计 0 / CNY0.00，原累计上限 CNY1.00 不重置；没有部署、暂存或提交。


### Main 停止与真实原生终态签名上报（2026-10-17）

本节更新前节“Main 尚未自动调用生命周期合同”的实现状态。生产 TaskService 现在将员工停止与实际原生终态接入 `DESKTOP_GENERATION_LIFECYCLE_V1`；Main 私有 owner 文件先原子保存完整意图、原准备/任务/代次/thread/turn、会话及实例，再获取挑战与签名。同一代次同一动作只能保留一个原操作，所有控制编号共享本地唯一命名空间。原回执不可替换；较早的准备/清理快照不能擦除并发保存的生命周期记录。

员工停止在原停止意图保存后立即撤销本地确认和凭据使用能力，不等待远程上报或原生进程退出。已知准备且当前登记业务实例可用时立即尝试 STOP；签名、网络或来源不可用时保留未确认，不能宣称服务器封禁成功。停止时仍在返回的原准备回执也会保留，原工作流结束后对它封禁，不能继续 ISSUE/CLAIM 或启动新 turn。上报失败不阻止原清理操作；重复停止、窗口刷新或登录恢复均不重新签名，也不换号补执行。

只有生产原生执行路径已经保存实际 `COMPLETED/FAILED/INTERRUPTED` 及实际 turn ID，原会话/实例仍有效时才创建 `NATIVE_TERMINAL`；本地中断、进程丢失或缺少结果仍为 UNKNOWN，不补造终态。当前合法永久所有者可以 GET 已保存的原操作，核对未收到的回执；丢失签名 POST 响应后也只 GET 原操作，没有自动重签或正文重发。所有生命周期 API 与持久元数据均属于 Main，不新增 Renderer 原始控制/签名入口或私钥出口。

首期继续按用户确认的 `TRUSTED_MAIN_V1` 和现有账号、会话、永久任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用。独立设备/进程证明与客户端系统服务延期，`runtimeQualified=false`、`processGeneration=null`；Main 签名不能视为独立进程证明。回执的代次封禁和 MAIN_REPORT 结果不能证明任务闭合、Provider 停止或费用结算；相关状态仍为 UNCONFIRMED/UNKNOWN，不释放未决占用或开放新代次。

本轮桌面原生验证使用明确的本地业务权威和 TLS 网关/Provider 夹具，不能等同于生产 Java/PG、LiteLLM 企业授权或受限业务 Key 同次正向全链验收。Java 后端逻辑与 V056 未在本轮改动，先前真实 PG 结果保留各自范围；任务权威闭合、跨代次续聊、工作区/审批、正式企业 CNY/预算及 AT-PIPE/AT-BUNDLE 发布验收仍开放。A11 继续延期；认证异常中断，不修改 Codex core/app-server/rollout-trace、固定 LiteLLM 参考或企业授权校验。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置，无部署、暂存或提交。

命令、具体验证结果、失败修复与证据边界见[Main 生命周期接线报告](../../../management/testing/results/litellm-native-main-lifecycle-20261017.json)。


### 真实 Main/Java 停止及丢失回执联验（2026-10-17）

生产员工界面在真实受限 Key 签发被固定 LiteLLM 企业 Tags 授权检查拒绝后，请求停止同一原调用。Main 使用真实登记私钥与加密 owner 中的原准备/任务/代次/thread，经过生产 Java 生命周期控制器、签名核验与实际 PostgreSQL 事务保存 STOP 封禁。测试在获取停止挑战前撤回模型授权，确认当前合法永久所有者仍可收紧旧执行权限，并继续原凭据撤销。

本轮测试传输层故意隐藏一次已提交的成功回执；Main 只 GET 同一生命周期操作。员工核对及窗口重载后，原任务、thread、准备、停止、生命周期和清理编号/意图不替换；签名 POST、Key 签发和凭据撤销各一次，没有 CLAIM、新 turn、hold 激活或模型推理。原 ISSUE_UNKNOWN 证据保留，凭据业务撤销为 REVOKED，原生清理仍为 PENDING；原 generation 保持 PREPARED，封禁不能视作任务 CLOSED、Provider 已停或费用结算完成。

首期继续采用 TRUSTED_MAIN_V1，独立设备/进程证明及客户端系统服务延期，runtimeQualified=false、processGeneration=null。账户登录传输、主体/模型价格观测及故障注入为明确夹具；Main、Java 控制器/签名/事务、PG/Redis 和固定 LiteLLM 管理 API/企业授权拒绝为真实组件。本轮不证明成功受限 Key 的交付/采用、真实 Main 成功 turn 终态至 Java 的同次链路、正常推理与企业 CNY 预算验收。任务权威闭合、跨代次续聊、工作区/审批及 AT-PIPE/AT-BUNDLE 发布门禁继续开放；A11 延期，不改 Codex core/app-server/rollout-trace、参考源码或授权检查。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。

具体命令、结果、源码及清理证据见[真实停止联验报告](../../../management/testing/results/litellm-native-desktop-java-stop-20261017.json)。


### 2026-10-17：真实 Main 原生终态至 Java/PG 联验

本节更新“Main 实际 turn 终态尚未接到 Java/PG”的验证状态。新增显式启用的集成用例：真实员工 UI/preload/Main、OS safeStorage 与固定 Codex 原生进程，使用当前 PG 桌面会话，经真实 Java HTTP 控制器完成公钥注册、任务创建、模型授权查询和代次准备；原生实际终态由 Main 持久保存意图后签名，Java 核验并事务写入挑战消费、原回执、代次封禁与审计。

完成和确认响应丢失场景各产生一次本地 Provider 响应，认证终止场景产生真实 FAILED、无上游发送；错误 turn 场景保持 UNKNOWN，不生成生命周期签名或回执。代理故意丢弃 Java 已提交的生命周期成功响应，Main 仅 GET 原 operation 查回；员工核对与窗口重载不重复挑战、签名或原生请求。

**这仍是限定范围的终态上报联验。** 登录身份/传输、主体与价格观测、bootstrap、凭据签发/交付、TLS 网关 hold/确认/发送及本地 Provider 是明确夹具。真实 Java 原准备凭据保持 ISSUING，无原生指纹、交付记录或物理签发时间；PG 无 hold/activation/attempt，未补造 native turn 激活绑定。已接受结果只记 MAIN_REPORT：代次封禁已记录，task 仍 READY、generation 仍 PREPARED，任务闭合 UNCONFIRMED、Provider 停止与费用结算 UNKNOWN。不能用此结果替代成功受限业务 Key、Main/Java/LiteLLM 同次正常调用或正式企业 CNY 预算验收。

首期继续 TRUSTED_MAIN_V1：依当前账号、会话、永久任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用；独立设备/进程证明和客户端系统服务延期，runtimeQualified=false、processGeneration=null。认证异常中断，不改 Codex core/app-server/rollout-trace、固定 LiteLLM 参考或企业授权校验；A11 延期、AT-PIPE/AT-BUNDLE 门禁保持。任务权威闭合、后续代次、工作区/审批及具备有效企业授权的受限 Key/CNY 预算验收继续开放。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。

本轮不修改生产实现或迁移；具体测试、命令、资源回收和来源限制见[真实终态联验报告](../../../management/testing/results/litellm-native-main-java-terminal-20261017.json)。


### 2026-10-17：Main 原连接的纯文本活动核对

首期继续采用 TRUSTED_MAIN_V1，独立设备/进程证明与客户端系统服务延期；Main 签名仅证明已注册业务私钥持有，runtimeQualified=false、processGeneration=null。认证异常中断，Codex core/app-server/rollout-trace 与 LiteLLM 企业授权校验保持。

Main 在原生已知终态返回前，使用原活动连接只读核对原 thread 元数据、完整 turn 分页、后台终端及再次元数据。原生 turn/start 的设置通知仅在模型、Provider、隔离目录、审批 never 与只读/无网络沙箱逐项匹配 Main 本次指定值时接纳，其他设置变化保持未知。当前只接纳原隔离 thread 的唯一 turn、完整纯文本 item、idle 且无选中环境/父线程/分叉的记录；订阅中观察到的 item 必须全部出现在同一完整记录里。工具/命令/MCP/协作者、压缩/回退、额外 turn、缺页、重复/缺失 item、后台终端、失去当前业务资格或核对期间活动变化，均保留活动证据缺失，不生成“空列表即闭合”的结论。

通过核对后，Main 将 `MAIN_NATIVE_TEXT_ACTIVITY_V1` 的原 thread/turn、已知终态、item 计数及仅含 ID/类型的 SHA-256 摘要，与原终态一起原子写入加密 owner journal；不保存原生正文、工具参数/输出或 API Key，也不增加 Renderer 原始 RPC 或模型请求采集链。已存证据不可改写或移除，错误 turn/UNKNOWN 不可晋升；读取失败不重开 turn、不重试推理，原终态仍按实际结果记录。

**此记录仅是后续业务闭合的前置材料。** 目前未提交新的服务端闭合签名/回执，未关闭 PG 代次/计时，未释放未知发送、失败或金额占用，也未开放后续代次。还需将原生命周期回执、实际激活/凭据交付、未决调用与工具冲突一起在服务端核对，再实现明确用户输入触发的下一代次和跨代次累计限额。后台列表为空本身不能证明远端/脱离进程的副作用已停止，Provider 停止及费用结算继续 UNKNOWN。成功受限业务 Key、Main/Java/LiteLLM 同次正常调用、有效企业授权下 CNY 预算，以及工作区/附件/审批和发布门禁仍未验收；A11 延期、AT-PIPE/AT-BUNDLE 门禁保持。

本轮测试、真实原生验证的夹具范围、清理及累计 0 次付费调用 / CNY0.00（原 CNY1.00 上限未重置）见[Main 活动核对报告](../../../management/testing/results/litellm-native-main-activity-20261017.json)。


### 2026-10-17：代次闭合服务端验证边界

服务端纯文本业务闭合已实现：原准备、生命周期终态、Key 交付领取、实际激活/发送与 Main 活动摘要共同核验；不可变回执、计时冻结、代次/task 关闭及版本、审计原子提交。签名重放、并发、迟到发送、UNKNOWN、错误原 turn/版本、审计故障和提交前撤权纳入真实 PostgreSQL 验证，累计调用、失败、未决及费用占用保持。

这一步的 Main 活动输入是明确夹具。Main 尚未从真实 journal 签署/提交闭合，原生进程、Java 和 LiteLLM 同次成功链路也未由本轮证明；工具活动和未知计时不能据此宣称结束。后续代次、跨代次累计限制、工作区/附件/工具审批及发布门禁仍待完成。正式企业 CNY 预算验收需固定 core 1.106.0 / enterprise 0.1.76 和有效授权；不修改授权校验。首期 TRUSTED_MAIN_V1、独立证明延期和认证异常中断不变。

本轮依据见 [闭合验证记录](../../../management/testing/results/litellm-native-generation-closure-20261017.json)。


### 2026-10-17：Main 任务结束核对

Main 已接入原纯文本终态的业务闭合、加密唯一意图和回执持久保存、原操作只读恢复；界面显示任务结束已确认、尚未确认或核对未通过。只有服务端接受回执可显示本代计时已停止，原生本轮完成不会自动变成任务闭合或费用已结算。原请求重复提交、刷新或恢复均不重新执行。

真实 Electron/固定原生进程的闭合权威是显式夹具；真实 Main/Java/PG 核对的夹具凭据没有实际发送和激活来源，仍须拒绝并保持原计时。此交付不代表真实受限 Key 同次 Main/Java/原生/LiteLLM 成功或正式预算验收通过。后续代次、累计限额、工作区/附件/工具审批、发布门禁及有效授权下固定版本 CNY 验收继续保留。独立客户端服务和设备/进程证明不计入首期，A11 继续延期。依据见 [本轮接入报告](../../../management/testing/results/litellm-native-main-closure-20261017.json)。

### 2026-10-17：显式后续输入的服务端前置

已提供同一 taskId 连续代次的原子准备合同：当前所有者重新提交签名意图及当前模型选择，前代原生终态、活动、业务闭合与冲突发送来源均已核清后，才能准备下一代。下一代采用新凭据/租约和新 turn，保留原冻结限额；原调用、未核清结果和各代累计时间不清零。并发只推进一次，原操作 GET 只读，旧会话及历史回执不能作为新授权。

目前完成 Java/PG 合同、V058 和 Main 回执校验；**E02/E04 的员工追问入口、Main 多代 owner 与凭据采用、同一 thread 的真实后续 turn 尚待接通和联合验证**。只支持服务端 REUSE 未污染纯文本条件；安全中断后的 CLEAN 恢复、工作区/附件/工具审批与副作用核对仍开放。夹具验证不证明真实受限业务 Key、正式企业授权或 CNY 预算。首期 TRUSTED_MAIN_V1、独立证明/系统服务延期、认证异常即中断且不改 Codex core 的决策不变。具体证据及限制见 [后续代次准备报告](../../../management/testing/results/litellm-native-generation-continuation-20261017.json)。

### 2026-10-17 Main 多轮记录前置

Main 已支持在同一永久 owner 下原子追加独立追问意图，要求前代原 ACCEPTED 闭合和精确版本，保留初始任务/thread、所有原操作及配置。并发重复、跳代、未决闭合、旧快照覆盖、跨轮操作编号混用均拒绝；后续配置单独保存并用于该轮 turn 归属校验，停止关联实际工作流。第二、第三轮结构和会话切换在单元夹具中验证，不将其记为实际多轮执行。

**员工追问、Main 续聊编排、新原生进程/Key 缓存与原 thread resume 尚未接通**，当前界面仍按原单轮流程运行。完整企业正向调用、正式企业 CNY 预算、工作区/附件/工具审批和发布门禁仍待验收。首期 TRUSTED_MAIN_V1、独立证明和 A11 延期、不改 Codex core/授权检查保持。见 [本次记录](../../../management/testing/results/litellm-native-chat-continuation-owner-20261017.json)。

### 2026-10-17 多轮续聊的历史核对基础

Main 现在随实际原生终态保存仅含条目编号/类型和观察列表的私有快照，完整复算原活动摘要，并与原终态回执一起保存在加密日志中；不能事后改写或补造旧观察。完整历史校验会逐轮核对原 turn/result/条目顺序，拒绝多余/缺失活动、工具和不完整分页；不保存或证明正文完整性。真实单轮 Electron/Main/原生回归增加快照持久化与摘要复算断言。

**员工多轮追问仍未开放**：新进程/凭据缓存、原 thread resume 和逐轮业务/界面接线仍在开发。单元测试的后续历史不算真实第二轮执行。完整企业 Key 正向链路、正式 CNY 预算、工作区/附件/审批及发布验收仍待完成。首期 TRUSTED_MAIN_V1、独立证明与 A11 延期、不改 Codex core 和企业授权检查保持。见 [验证记录](../../../management/testing/results/litellm-native-text-history-20261017.json)。

### 2026-10-17 原生执行层的三轮续聊验证

已验证原生执行层在原会话上连续三轮：每轮更换原生进程和凭据缓存，保留原目录与前文，恢复不产生推理；重启后的只读查看也不产生新调用。历史、目录、环境和实际 thread 回执须精确匹配，未知恢复不自动重试，旧资源必须退出。

**员工多轮追问仍未开放**：TaskService 的逐轮业务操作、完整已接受闭合链选择以及 IPC/UI 仍待接入。当前真实原生三轮使用本地授权/闭合选择/Provider 夹具，不代表真实业务 Key、Java/LiteLLM 成功闭环或企业预算验收。后续仍有工作区/附件/审批、管理联调和发布门禁。首期 TRUSTED_MAIN_V1、独立证明与 A11 延期、不改 Codex core 和授权检查保持。见 [验证记录](../../../management/testing/results/litellm-native-thread-resume-20261017.json)。

### 2026-10-17 Main 多轮编排接线

Main 已能让显式后续输入沿同一永久任务及原生会话运行：每轮使用自己的配置/凭据/操作，完整核对所有已闭合原历史，旧请求只读，当前会话失效或状态不明则停止。停止当前轮会关闭该任务全部轮次的本地资源。

生产 Main 与固定原生进程已在本地权威/Provider 夹具下完成三轮完整编排；不等于真实企业业务 Key 或正式预算验收。**员工追问界面、IPC 入口及多轮消息呈现尚未接入，首期仍未完整验收。** 工作区/附件/审批、管理联验、发布门禁和有效授权下 CNY 预算继续开放；独立证明与 A11 延期不计首期剩余。见 [验证记录](../../../management/testing/results/litellm-native-chat-taskservice-20261017.json)。

### 2026-10-17 员工多轮聊天入口

上一阶段未开放的员工追问入口已接通 shared/preload/Main IPC 与多轮消息界面。用户在上一轮结束确认后可明确输入下一轮；丢失回执只能核对原编号。重新打开按原任务逐轮发现并只读回放，Main RAM 正文缺失会明确提示，不能把缺正文当作空输入或启动新调用。

真实 Electron/OS safeStorage/生产 Main/固定原生进程联验采用明确业务权威及 Provider 网络夹具，覆盖三轮同任务/会话、不同 Key、丢 admission 回执、刷新和恢复零新增推理。它不等于真实企业 Key/正式预算或完整客户端交付。真实 Java/LiteLLM 正向闭合、工作区/附件/审批、管理联验、发布门禁及有效授权 CNY 仍开放；独立证明与 A11 延期不计首期剩余。见 [阶段记录](../../../management/testing/results/litellm-native-chat-followup-20261017.json)。

### 2026-10-17 原生模型精确删除接口合同

`NativeModelApiAdapter` 补齐原 deployment 的删除边界：发送前核对原服务端不可变映射、命令/操作、凭据、端点与成本参数，单次 `POST /model/delete` 仅带原 deployment UUID；只有包含该原 ID 的固定源码成功回执才记删除 ACK。回执丢失后只允许定向只读核验，传输层不自动重发。

删除 ACK 与 `PROCESS_LOCAL` 可见性分别记录。固定版本定向 GET 的规范 400 同时可能表示原部署不存在或被原生回调隐藏，因此只记 `NOT_VISIBLE`，不证明数据库删除、全部服务静止、Provider 完成或退役成功。401/403、任意 400/404、空列表、错误 ID/配置漂移均保留 UNKNOWN。

本轮 86 项检查通过，含模型适配器 19 项（新增 7 项真实 TLS 故障/身份用例）、固定目标运行时实际 HTTP/PG 同路由双部署精确删除及另一部署实际有效成本保留，以及凭据/成本/模型注册/退役迁移回归。运行时为 core 1.106.0 / enterprise 0.1.76、固定提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`，带已披露 `daswork-router-cost-replay-v1`；安装清单/Rust 探针与无企业授权 Organization 403 继续通过。合成凭据/价格，不调用 Provider；本轮测试容器、卷和网络均核对回收。

本轮只完成底层适配器与真实接口合同，尚未接入生产删除工作流。持久一次删除占用、全部现行/候选/在途引用排空、发送者静止、原生退役 worker/页面及 T11 继续开放，不放宽现有退役阻断。随后仍有真实受限业务 Key 同次成功与权威闭合、诊断/激活/管理页面、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE、有效授权 EB01–EB06/T13。独立证明与 A11 延期；认证异常中断，受保护 Codex 和原授权检查保持；累计付费仍为 0 次/CNY0.00，原 CNY1.00 上限不重置。见 [验证报告](../../../management/testing/results/litellm-native-model-delete-20261017.json)。

### 2026-10-17 原生模型退役引用与准入并发保护

V059 保留原有全部退役依赖及 `NATIVE_MODEL_*UNVERIFIED/UNRECONCILED` 阻断，补入原模型创建意图、原生请求 hold、发送后结果未知占用、未清理的一次 Key 交付和未闭合的原生代次计时。创建已占用发送后，租约过期、操作取消或本进程查询均不证明发送者静止；原始 ACK 可以保留，但不证明删除或业务采用。HTTP 结束及业务代次闭合仍保留 `NATIVE_CALL_RESULT_UNRECONCILED` 与累计调用占用。准备/激活历史不改写。

新增 Key 意图/首次签发、Key 领取与交付、hold 创建/确认/发送及准备/激活，和退役操作在现有企业/控制根锁串行；提交时再核对仍存续的权限，阻止同一事务先取得新权限再登记退役。原调用转 UNKNOWN/完成、交付失效及迟到原始 ACK 仍可记录。新准入显式要求 READ COMMITTED，与既有任务调用限额源合同一致，拒绝无法刷新竞争退役快照的隔离级别。影响预览按任务/凭据类型呈现新增引用。

本轮当前源码 70 项真实 PostgreSQL 检查通过，含直接 SQL 退役与等待请求互斥、同事务回滚、迟到 ACK、真实发送期限到期后未知保留、关闭 turn 后费用/结果仍未知、历史旧模型正常排空退役、V058→V059 重复升级及 DDL 失败完整回滚。首轮两处断言范围/异常包装问题已修正并复验，详见 [验证报告](../../../management/testing/results/litellm-native-retirement-references-20261017.json)。本轮无 LiteLLM/Provider 调用，无生产部署或迁移。

本阶段没有放行原生物理删除：活动退役操作仅为临时准入阻断，取消/终态不能替代未来 DELETE 开始后的持久一次发送占用。下一步继续不可变删除意图、创建发送者静止及全部原生服务集合的引用排空，再接退役 worker/页面与 T11。真实受限 Key 同次成功/权威闭合、诊断/激活/管理页面、工作区/附件/审批、AT-PIPE/AT-BUNDLE、有效企业授权下 CNY 预算验收均保持开放。首期 TRUSTED_MAIN_V1，独立证明与 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、参考源码或授权检查。累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。

### 2026-10-17 原生退役原始目标与持久删除占用

V060 增加原生退役原操作的不可变删除占用及逐部署目标，保留原 CREATE operation/command、deployment UUID、完整服务端规格摘要与成本摘要。必须覆盖同映射的全部原生价格部署；缺原创建来源、未取消的未发送意图或已占用但无原始 ACK 的创建均拒绝，取消/工作者租约过期不补造发送者静止。原始 ACK 和 CANCELLED_NOT_SENT 分开记录；现有业务执行/费用引用均须已排空。

占用及全部目标与原命令回执同事务提交，遗漏目标或任一失败整体回滚。占用一旦提交，新引用永久关闭；取消和操作终态不能恢复旧映射或创建替代删除占用。后续恢复只能沿用原操作和原目标。当前内部 repository 没有公开调用方；通用 operation 服务仍不接受没有已实现 handler 的原生退役。本轮不新增 DELETE 发送阶段、发送占用、worker、页面或退役成功事实。

当前 93 项真实 PostgreSQL 检查通过，覆盖多部署原身份、创建未知/迟到 ACK、未发送取消、遗漏目标、事务回滚、真实根锁等待、旧快照 SQLSTATE 40001、控制版本回滚、不可变来源、取消后永久封锁、READ COMMITTED 及 V059→V060 重复升级/末尾 DDL 故障完整回滚，详见 [验证报告](../../../management/testing/results/litellm-native-retirement-intent-20261017.json)。原生 API/ACK 为明确 mock，退役 operation 为显式 SQL 夹具；不算真实业务 Key、实际 LiteLLM 删除或企业预算验收。本轮无 LiteLLM/Provider 调用，测试资源均核对回收。

下一步继续逐目标一次 DELETE 发送占用、原回执/只读恢复与可信现行原生服务集合、创建发送者及全部在途排空证据，再接生产退役 worker/页面及 T11。当前删除占用不是物理删除许可；原有 NATIVE_MODEL_*UNVERIFIED/UNRECONCILED 阻断保持。真实受限 Key 同次成功/权威闭合、诊断/激活/管理页面、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE 和有效企业授权下 CNY 验收继续开放。TRUSTED_MAIN_V1、独立证明/A11 延期、认证异常中断及受保护 Codex/参考源码/授权检查保持，累计付费仍 0 次/CNY0.00，原 CNY1.00 上限不变。

### 2026-10-17 原生逐目标一次删除记录与只读恢复

V061 与内部 NativeModelDeletionRepository 为每个原退役目标保留唯一、不可重置的发送记录，绑定原 CREATE 规格与部署身份。发送记录禁止嵌入未提交业务事务，独立提交成功后才返回 token，提交失败整体回滚。首次记录核对当前业务会话、模型版本、原创建 ACK、原操作/工作者/租约/fence/version 及原始或显式恢复授权；取消、进程重启、租约回收和查询缺失均不能再次取得机会。取消前尚未发送创建的目标不产生 DELETE 记录或伪造缺失事实。

原删除发送者的匹配 ACK 在取消、撤权及租约失效后仍可幂等保留。NativeModelDeletionRecovery 在业务事务外仅调用原目标 GET，取消/撤权后仍可保留查询事实；通道缺失、身份漂移及读取失败记 UNKNOWN。PROCESS_LOCAL 的 PRESENT/NOT_VISIBLE/UNKNOWN 观察独立追加，不能生成 ACK、覆盖历史、恢复发送机会或授退役成功。没有公开调用方、原生发送阶段或退役 worker；业务门禁与 NATIVE_MODEL_*UNVERIFIED 阻断不变。生产发送者仍必须先取得可信现行服务集合、创建发送者静止和全部执行/费用排空证据，再取得一次记录并调用 DELETE。记录自身不是物理删除许可。

本轮 99 项真实 PostgreSQL 回归通过，覆盖原始目标、多部署隔离、真实并发唯一占用、崩溃前占用/租约回收、伪造恢复授权拒绝、事务回滚、迟到 ACK、不可变历史、本机不可见不能算删除，以及 V060→V061 重复升级/末尾 DDL 故障整体回滚；详见 [验证报告](../../../management/testing/results/litellm-native-delete-claim-20261017.json)。原生创建 API、删除 ACK/观察为明确合成夹具，退役 operation 为显式 SQL 夹具，未运行实际 DELETE 或 Provider。测试容器核对回收，无生产部署/迁移。

下一步接可信当前原生服务集合与排空来源，再接原生退役公开命令/worker/管理页面与 T11。真实受限业务 Key 同次成功/权威闭合、诊断/激活/页面、工作区/附件/审批、AT-PIPE/AT-BUNDLE、有效企业授权下 CNY 验收继续开放。首期 TRUSTED_MAIN_V1，独立证明和 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、固定参考或企业授权检查。累计付费仍 0 次/CNY0.00、原 CNY1.00 上限保持。

### 2026-10-17 原生进程停流与本进程处理器来源

可选 ASGI 入口新增 ProcessIngress/ProcessControl。推理只保留已接业务控制的 POST `/responses`、`/v1/responses`；其余推理/后台查询/文件/批处理/WS 入口在原生路由前关闭，管理接口只放行固定适配合同与已有撤权/到期合同，仍由原生执行认证、预算与企业授权。Responses `background` 在业务观察前及 deployment 发送前拒绝，避免 HTTP 返回被当成后台模型任务完成。

原生配置和回调启动完成后，进程以实际 master Key 的私有摘要控制自有 observe/quiesce 接口，不增加普通 Main/Renderer 调用入口。观察绑定新 requestId，停流绑定原 processId/quiesceId；每个实际进程的身份独立，fork 继承拒绝，重启后旧回执失效。停流单向关闭新推理和创建，读取/撤销/删除维护仍可使用原生接口；原生处理器从进入直至 ASGI 返回计数，流结束后的被等待清理也计入。取消、异常及未完整返回保留不确定项，后续成功或查询不能抹除。控制信封限 1024 字节、32 分块和 2 秒正文期限。

NativeProcessApiAdapter 复用现有固定证书 HTTPS 管理通道，严格校验 challenge、原进程、原停流意图、scope 和计数；不重发丢回执写入，没有恢复接流操作。调用方仍须先持久保存原停流意图；本轮没有退役 worker 使用它。本机 handlerDrained 不证明完整服务集合、Provider 已结束、后台缓存/计费任务完成、账务结清或模型已删除；旧 NATIVE_MODEL_*UNVERIFIED 阻断不变。

最终镜像 sha256:aa95a5b2b5836e4f2dad6b90ee55bd9d0198803f0b7e978d7c410a647f11e1b0 内 68 项 Python 检查、60 项 Java 适配器回归和 10 项真实 native 联验通过；联验包括新 HTTPS 停流/重启，以及原有 Key 删除/到期/封禁/事务回滚、首请求确认/流式/丢回执/撤权/Provider 401。实际固定 runtime 清单和全部七个策略模块摘要均核验。新进程 HTTPS 用例无 DB/Provider；原有联验的业务主体、价格、Key 交付与 Main 准备仍含明确夹具，本地上游为合成响应，不算真实受限业务 Key 同次成功或企业预算验收。失败修复、资源回收与来源边界见 [验证报告](../../../management/testing/results/litellm-native-process-quiescence-20261017.json)。

下一步接可信运维实例清单、逐实例原停流意图及替换实例处理，再合并原创建发送者、执行和费用来源；随后接生产退役命令/worker/页面。四组剩余目标不缩减，独立客户端证明服务与 A11 仍延期；未部署、未执行生产迁移或模型 DELETE、未暂存/提交；累计付费仍为 0 次/CNY0.00，原 CNY1.00 上限保持。

### 2026-10-17 原进程停流的持久记录与重启恢复

V062 与 NativeProcessQuiescenceRepository 在独立事务提交后才返回一次发送机会，永久绑定原进程、原 HTTPS/pin 通道和原停流意图；同进程不能通过换地址/证书另建意图。ACK、后续观察和 UNKNOWN 分别追加且不可改写，直接 SQL 同样核验原进程/原意图、非负计数及本进程排空算式。业务外层事务、提交失败都不能取得发送机会。

内部 NativeProcessQuiescenceService 先核对预期原进程，再保存意图，只发送一次。回执丢失、后端重启或“已提交但尚未发送”恢复后均只读原进程；即使仍为 ACCEPTING 也不重发。原证书通道改变仅保留 UNKNOWN，同地址重启的新进程也不能被旧意图重新定位或停流。现有可选管理配置只装配内部 bean，构造时不查库或发网络请求；没有公开停流命令、定时调用或退役 worker。

本轮 65 项 Java 单元/TLS/装配检查、16 项真实 PostgreSQL 日志与并发/提交/恢复检查、3 项 V061→V062 重复升级及末尾 DDL 失败回滚、1 项真实固定 LiteLLM HTTPS/PG 停流重启联验通过，共 85 项。实际运行时在同一证书地址启停两次，并核验固定版本、运行清单和七个策略模块；只增加控制端 PG，原生仍为空模型配置、无原生 DB/Provider/业务 Key。丢回执等数据库场景使用明确原生响应 mock；不能据此关闭真实受限 Key 同次正向调用或企业预算验收。初次新测试变量重名的编译失败已保留并修正，最终结果和资源回收见 [验证报告](../../../management/testing/results/litellm-native-process-journal-20261017.json)。

该服务在服务端管理网关使用，与已延期的客户端独立证明服务不同。来源仍只覆盖 PROCESS_LOCAL_HANDLERS，不证明完整实例清单、替换实例处置、原创建发送者静止、Provider 结束或费用结清；既有 NATIVE_MODEL_*UNVERIFIED/UNRECONCILED 退役门禁不变。下一步接可信运维实例来源和原创建/执行/费用排空，再接生产退役命令、worker 和管理页面；四组剩余目标继续开放。首期 TRUSTED_MAIN_V1、独立证明/A11 延期及认证异常中断保持，不改 Codex core/app-server/rollout-trace 或企业授权校验；无部署、生产迁移、模型 DELETE、暂存或提交，累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：Main 工作区选择与永久任务绑定

员工首轮可选择本机目录及只读/可写模式，或显式取消。Renderer 只提交 Main 返回的原选择 ID，不能提交目录或在后续轮次换工作区。Main 在选择前后核验当前会话，绑定真实规范目录、device/inode、企业/主体/会话及期限；选择一次消费，取消、重选和会话变更使原编号失效。本地取消不依赖远端可用性。原同 ID 重放必须匹配原选择，先保存加密永久 owner 再产生原生/控制副作用，工作区之后不可追加、删除或改绑。历史/列表只向原归属界面展示目录和模式。

这是工作区接线的首个实现阶段：**当前仍仅支持文本聊天，未开放文件、命令、附件、MCP 或工具审批。** 原生保留私有 cwd、空 environments/dynamicTools 与既有沙箱；目录选择不是执行许可。后续受控工具仍须核验当前业务授权、原目录身份、执行前后治理、单次操作确认及 OS 沙箱，不能直接将目录选择当成全部治理通过。

桌面 lint、类型检查与构建通过。完整单测首轮 3,609 项通过、3 项既有跳过，唯一失败为未改动 Git 文件读取用例超过原 5 秒期限；保留失败日志，随后整个原文件 3 项隔离复验通过，未提高期限。npm test 因首段非零退出未继续的发布合同、参考分析、Codex verifier 三组已分别补跑通过；不将原 npm test 退出码改写为成功。实际联验还发现并修复了企业长页面垂直居中导致顶部按钮进入窗口拖动区的问题；仅已登录工作区改为顶端对齐，最终布局另经 Entry/ChatPanel 测试、lint/types/build 和真实点击验证。完整单测记录对应布局修正前的同一业务源码，未以窄复验改写该首轮失败。真实 Electron/OS safeStorage/固定原生进程分别验证只读、可写绑定下三轮显式文本对话及 reload/只读恢复；OS 目录选择结果、账号和业务权威/HTTPS 网关/Provider/闭合回执是明确夹具，不是实际 Java/LiteLLM 企业正向验收。目录替换、会话切换、取消/一次消费及永久 owner 不可改绑另有当前源码回归。详见 [阶段验证报告](../../../management/testing/results/litellm-native-workspace-binding-20261017.json)。

四组剩余目标保持：真实受限 Key 同次成功与权威结果/费用、诊断/激活/退役/管理页面、工作区文件与附件/工具审批/活动核对及 AT-PIPE/AT-BUNDLE、有效企业授权下 CNY 预算/缓存/撤权/清理。独立客户端证明服务与 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、固定参考或授权校验。本轮无部署/生产迁移、暂存或提交；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：固定 AGT 策略适配与当前权威绑定加载基础

W04-1 新增 Main 策略合同、真实固定 AGT 源码逐规则适配、样例校验和加载器。官方提交 5233029078c6d90ed2d9e4bc6875e87e504291dd 的三个源码模块与 MIT 许可原样锁定；选定源码子集并非完整 SDK 安装。严格标量条件和阶段/动作白名单，不开放 YAML、任意表达式、SDK 默认优先级或内存限流准入。产品明确合并 DENY > CONFIRM > WARN > ALLOW，全部命中保留，同级理由稳定排序，确认 TTL 取最短；秘密、未知外发和撤回/未知制品先拒绝。限额只验证形状，部署阈值、累计执行与熔断仍待接入，不使用样例数值当生产配置。

加载器依赖可信业务所有者另行给出的当前身份/会话、授权版本、策略原 ID/版本/摘要/期限；文档自己报摘要不能建立权威。刷新先撤下旧策略，源故障、样例不符、摘要/身份漂移、超时/取消、迟到及同已加载版本改写均失败关闭。计算前后分别核对当前授权，过期不能返回可消费的允许；没有旧策略兜底。内存版本防改写不代表服务端持久不可变发布或跨重启防回滚。

桌面 lint、类型检查、46 项治理检查、完整 npm test、构建及单独打包的真实 Node/Electron 合成策略运行检查通过，初次失败/中断与资源清理均保留在[验证报告](../../../management/testing/results/litellm-governance-policy-adapter-20261017.json)。这次 Electron 运行只加载单独打包的实际适配源码，策略/当前权威/部署限额是明确夹具，不是生产主入口、A08 或实际工具联验；完整单测结果按报告列出的真实摘要解释。当前尚未连接 A08 不可变发布/读取/加载反馈、正式页面或 Registry/八阶段执行点；没有开放文件、命令、附件、MCP 或单操作确认票据。详见 [策略合同](../../specs/enterprise-governance-policy-contract.md)。下一步接真实 A08 当前版本权威和发布校验，再连受控工具及参数绑定确认，必需入口缺口仍阻断生产发布。

四组剩余目标继续保留：受限 Key 同次成功/权威结果和费用、原生诊断/激活/退役及管理页、治理/工作区工具/附件/确认与活动核对和发布门禁、有效企业授权下 CNY 预算/缓存/撤权/清理。TRUSTED_MAIN_V1，独立客户端证明和 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、固定参考或授权校验。本轮无部署、生产迁移、暂存或提交；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：治理草稿、不可变发布与 Desktop 当前目标

W04-1 / A08 后端新增当前 Web 管理员草稿编辑、规则字段校验/实际样例、不可变验证/预览/发布历史和历史复制；复用业务根锁、原命令收据、当前授权、版本、审计及 policyEpoch/outbox 事务。草稿编辑不改动已发布文档和范围，旧版本复制后须重新验证发布。Desktop 当前读取只返回当前会话适用的原策略目标；空集合和资格撤回明确阻断，读取不是执行许可。

完整后端单元测试与选定真实 PostgreSQL/Redis/HTTP 集成检查通过；另运行真实固定 Main/AGT 源码与 Java 产品求值器的 12 文档/108 次结果和摘要一致性检查。详情和夹具边界见 [验证报告](../../../management/testing/results/litellm-governance-authoring-20261017.json) 与 [后端合同](../../specs/enterprise-governance-authoring-contract.md)。分类、目的地、限额、制品、熔断、入口、SDK/打包、客户端盘点八类生产资格投影尚未连接，公开 API 因此真实阻断发布；正向测试使用显式测试投影，没有生产默认通过或浏览器证明字段。员工数与客户端数分开返回，缺真实客户端盘点时后者为 null。

该增量未完成正式 A08 模板族/页面、Main 所有目标加载与生效反馈、实际文件/命令/附件/Registry 八阶段、操作/参数/授权绑定一次确认、累计限制、OS 隔离及 AT-PIPE/AT-BUNDLE。下一步连接真实 D04/D06 等投影和 Main 当前目标加载/反馈，再完成管理页面和受控工具执行。原四组目标保留：受限 Key 同次成功/权威费用，诊断/激活/退役管理闭环，治理与工具/确认/活动及发布门禁，有效企业授权下固定版本 CNY 预算/缓存/撤权/清理。独立客户端服务与独立证明继续延期，首期 TRUSTED_MAIN_V1；认证异常中断、不改 Codex core。无部署、生产迁移、暂存或提交，无授权绕过；累计付费 0 次/CNY0.00，原 CNY1.00 上限不变。


### 2026-10-17：Main 完整当前策略集合加载

Main 主入口已接已认证的固定当前目标接口、真实会话生命周期和退出清理；全部适用目标须经固定 AGT 加载器成功后整体可用，按原策略身份稳定合并裁决。刷新先撤下旧集合，失败/取消/过期/会话切换/迟到均关闭可用状态。15 秒轮询与最多 30 秒权威只支持读取，操作时的当前业务授权仍需执行所有者核验。

桌面 lint/typecheck、构建、隔离实际 Node/Electron 和本地真实 HTTP 验证通过。默认 npm test 出现两个未改动用例失败后主动中断、退出 143；随后按仓库现有 worker 方案将全部单元项目、本地 Git 集成文件及原 test 后续检查分进程补验通过，未修改测试期限、断言、重试或跳过。完整记录见 [验证报告](../../../management/testing/results/litellm-governance-current-loading-20261017.json) 和 [合同增量](../../specs/enterprise-governance-policy-contract.md)，首轮非零不改写为成功。运行检查的账号/策略/限额/资格与服务端权威为明确夹具；未启动完整生产 UI/Java。八类资格生产来源仍为 0/8，发布保持真实阻断。

下一步完成服务端实际加载反馈，再接真实资格投影、A08 页面与实际工具/附件、操作确认、累计限制、OS 隔离和活动核对。原四组目标及 AT-PIPE/AT-BUNDLE 保留；受限 Key 同次权威成功/费用、原生管理闭环和有效授权下固定版本 CNY 预算验收均未完成。TRUSTED_MAIN_V1，独立客户端证明及 A11 延期，认证异常中断且不改 Codex core/app-server/rollout-trace。无部署、生产迁移、暂存、提交或授权绕过；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


## 2026-10-17 Main 加载反馈持久化增量

实际 Main 加载状态已接入原登记实例的专用 Ed25519 签名，上报固定 Desktop 接口；服务端复核当前来源/账号/实例/版本/完整目标和资格，按实例保存最新状态，用递增序列拒绝旧报告覆盖。当前 Web AI 管理员可查询原报告、原收据、当前目标和失效原因；完整客户端盘点覆盖标为 UNKNOWN，不把登记数称为在线/安装总量。该增量替代上文“尚无实际加载反馈持久化”的历史状态，但正式页面、完整盘点和执行控制闭环仍待完成。

合同见 [加载反馈合同](../../specs/enterprise-governance-load-feedback-contract.md)，验证及未完成项见 [本轮报告](../../../management/testing/results/litellm-governance-load-feedback-20261017.json)。反馈不授予执行权限，不证明原生进程或完整发布包；首期 TRUSTED_MAIN_V1、独立证明延期、生产资格来源 0/8 和相关发布阻断保持不变。


### 2026-10-17：正式 LiteLLM 部署方式补充

用户确认正式 LiteLLM 使用固定服务器上的 Docker Compose。后续原生实例盘点应以完整服务器清单和正式 Compose 项目/服务范围为预期集合，再核对实际容器身份、进程启动代次及重启/替换记录。该范围尚未接入；仓库现有 compose.yml / compose.enterprise.yml 只定义管理端及数据服务，testing/compose.native-management.yml 仅为测试夹具，不能作为正式 LiteLLM 完整实例清单或排空证明。正式配置位置及访问方式仍待接入。该服务端实例盘点与 A08 客户端完整安装盘点是两个不同来源，不能相互充当覆盖率分母；本次用户输入也不恢复已延期的独立客户端证明服务。


### 2026-10-17 A08 治理管理页面阶段

已接入有效企业管理员专属的策略列表、当前受限规则语言结构化草稿、真实样例校验、版本/摘要绑定预览、发布命令、历史只读复制和原实例加载回报。未知提交仅按原编号查回，409 核对后保留输入重新保存；当前目标匹配与原历史回报分开。客户端数及在线状态缺来源时保持未知。详见[管理页面合同](../../specs/enterprise-governance-management-ui-contract.md)及[本阶段验证报告](../../../management/testing/results/litellm-governance-management-ui-20261017.json)。

这不代表 F05/A08 全部完成或具备发布资格：五类完整模板、可信目录和 D06 参数、八类生产资格投影、列表全局搜索/筛选、所有入口工具与附件及运行时确认/限额/撤权/活动仍待完成。TRUSTED_MAIN_V1 和独立证明延期边界不变；Docker Compose/固定服务器已确认，但正式主机/项目/服务位置及完整实例盘点、重启/替换/排空记录仍待接入。企业授权固定版本人民币预算验收、Restricted Key 同次调用权威结果/费用继续保留。


### 2026-10-17：D04 冻结目录输入与固定服务器位置

已接入服务端固定原文件 SHA-256 的 D04 分类/来源类别/资源/出口目录，按真实企业身份及 PG 时钟核对有效期，实际 CLASSIFICATIONS/DESTINATIONS 发布投影逐条核对精确登记引用、状态、分类、类型和全部可能动作；管理页面可选择 ACTIVE 登记项，读取失败/到期后保留输入并停止新选择。可选 Compose overlay 仅只读挂载真实客户文件。生产客户目录尚未提供，两类均明确 NOT_CONFIGURED，另外六类无实际来源；不能将“2 类已有实现”改称“2/8 已获资格”。五类完整模板、实际受信事实/出口/权限与工具/确认/累计限额仍待完成。详见 [D04 合同](../../specs/enterprise-governance-data-catalog-contract.md)及 [阶段报告](../../../management/testing/results/litellm-governance-d04-catalog-20261017.json)。

用户同意由项目设计正式部署位置：Compose 位于 /opt/daswork/litellm/，配置/服务器清单位于 /etc/daswork/litellm/，原观察、停流及重启/替换证据位于 /var/lib/daswork/litellm/evidence/。位置职责和采集边界见 [部署位置合同](../../specs/litellm-compose-deployment-layout.md)。尚未给出实际主机、镜像与配置，也没有完整实例清单/对账消费者；不能据此认定排空或正式部署完成。

四组剩余目标不缩减：真实 Restricted Key 同次成功及权威结果/费用，原生诊断/激活/退役管理闭环及完整 Compose 实例范围，完整治理模板/全入口工具附件/确认限额撤权活动及 AT-PIPE/AT-BUNDLE，有效授权下固定 core 1.106.0 + enterprise 0.1.76 的正式 CNY 验收。TRUSTED_MAIN_V1、独立证明/系统服务及 A11 延期、认证异常中断、不改 Codex core/app-server/rollout-trace 和企业授权校验保持。无生产部署、迁移、模型调用或 Git 暂存/提交；累计付费仍 0 次/CNY0.00，原 CNY1.00 上限不重置。


### 2026-10-17：固定服务器实例元数据采集

已实现严格 fleet 清单校验、只读 Docker 容器观察及重启/替换比较，实际文件位于 management/scripts/litellm_fleet.py；操作入口与约束见 [采集合同](../../specs/litellm-compose-fleet-inventory-contract.md)，本机 Docker 联验与 14 项单元检查见 [报告](../../../management/testing/results/litellm-native-compose-fleet-20261017.json)。没有默认正式清单或后台自动任务，不新增 Web Docker 权限。

正式服务器来源仍未接入。产物明确为容器元数据，不能证明清单之外的实例不存在、容器内 worker 已排空、连续事件完整或 Provider/费用已结束；后端资格和退役消费者尚未连接。该进展也不替代 A08 Desktop 完整安装盘点。四组剩余目标及既有延期/认证/版本/付费边界不变；本轮无生产部署、迁移、模型调用或 Git 暂存/提交。


## 2026-10-17：A08 全局策略目录查询

已接完整集合分页前的名称字面/版本精确查询、原适用范围及草稿/当前发布/已替代状态筛选，发布行按原名称/范围返回，直接读取选定历史版本；关闭编辑或历史后保留条件。目录状态不等于实际加载或执行资格。模板筛选仍待完整模板字段接入，不把受限规则条件推测为模板。接口及行为见 [查询合同](../../specs/enterprise-governance-catalog-query-contract.md)，实际验证及夹具范围见 [报告](../../../management/testing/results/litellm-governance-catalog-query-20261017.json)。

完整四组目标继续推进，生产资格仍为 0/8；五类模板、真实资格/运行事实、所有入口工具附件与单操作确认、累计限制、撤权/活动和发布门禁仍需完成。无正式部署、迁移、付费调用或 Git 暂存/提交，TRUSTED_MAIN_V1、独立证明/A11 延期、认证异常中断及不改 Codex core 的边界保持。


## 2026-10-17：D06 实测执行范围来源

新增固定摘要、企业/期限绑定的服务端 D06 文件入口、只读当前范围 API，以及实际动作覆盖/六项范围/并发关系的发布校验。验证、预览、发布和当前文档读取重查来源，配置变化使旧验证失效，到期/收紧不再返回可用文档，历史保持原样。管理端显示测量元数据和适用范围，读取失败/到期保留草稿值并移除旧范围。详见 [D06 合同](../../specs/enterprise-governance-execution-limits-contract.md) 和 [验证记录](../../../management/testing/results/litellm-governance-execution-limits-20261017.json)。

测量引用与摘要的形状合法不证明测量实际执行；未提供生产 D06 文件及原始证据，生产资格仍 0/8。D04 两类、D06 一类已具备来源实现，其余五类缺失；五类完整模板/模板筛选及真实工具、跨代次累计、依赖熔断、一次确认、即时撤权/活动和发布门禁仍未完成。完整四组目标保持，不将本次配置校验当成运行时执行验收。没有部署、生产迁移、付费调用或 Git 暂存/提交，TRUSTED_MAIN_V1、独立证明/A11 延期及认证异常中断、不改 Codex core 的边界不变。


## 2026-10-17：原生在途请求受任务累计时长限制

原生业务 Authority 从原任务冻结限额、当前 OPEN 计时和全部已闭合代次的 PG 原时长计算稳定截止，写入既有 hold owner；与原权限期限取较早值。网关在实际 ASGI 生命周期绑定该截止，领取发送许可后不能延长；到期取消 Router/Provider HTTP 并终止后续输出。原暂扣确认期限和最终发送业务重验保持，未知发送不重试、不释放调用占用、不自动闭合代次。实现与验证范围见 [本轮记录](../../../management/testing/results/litellm-native-active-deadline-20261017.json)。

该增量约束已有 text-only 原生请求；不等于完整 A08 运行控制、真实工具/附件执行、无 HTTP 期间主动任务终止、Provider 计算停止或费用结清。四组剩余目标和生产资格 0/8 保持，仍缺正式实例/worker 来源和有效授权下受限 Key/CNY 预算验收。TRUSTED_MAIN_V1、独立客户端证明与 A11 延期、认证异常中断及不改 Codex core 的边界不变；无生产部署、迁移、Git 暂存/提交或付费调用，累计 0 次/CNY0.00，原 CNY1.00 上限保持。


## 2026-10-18：Compose 节点绑定与只读采集

已接固定位置的 `host.json` 严格加载，节点身份与企业/环境/清单修订及字节摘要绑定；`validate-host` 不访问 Docker，`observe-host` 仅采集选定节点并核对实际 Engine ID。单节点快照保留完整清单和独立 kind/scope，与完整清单快照或其他主机混比时拒绝；重启/替换保留原身份，不继承原 ACK。另修复 Python 3.9 的 Docker 纳秒时间戳解析，原证据字符串保留。字段、运行命令见 [合同](../../specs/litellm-compose-fleet-inventory-contract.md#节点配置与单节点采集)，实际检查及夹具边界见 [本轮记录](../../../management/testing/results/litellm-native-compose-host-20261018.json)。

完整四组目标和生产资格 0/8 继续保留。正式主机清单、可信采集/后端来源、全部原生 worker、连续事件及原进程/原通道停流，原模型创建、执行、Provider 与费用未决项仍未闭环；五类 A08 完整模板、真实工具/附件/单操作确认/累计限制/撤权活动及 AT-PIPE/AT-BUNDLE、有效授权下受限 Key/CNY 验收继续推进。首期 TRUSTED_MAIN_V1、独立客户端证明和 A11 延期、认证异常中断且不改 Codex core 的边界不变。本轮无正式部署、生产迁移、Git 暂存/提交或付费调用，累计 0 次/CNY0.00，原 CNY1.00 上限不变。


## 2026-10-18：Main 在无 HTTP 请求时执行任务截止

Main 在每次实际 `turn/start` 前，通过只读 `GET /desktop/ai/tasks/{id}/execution-deadline` 核对当前原代次截止。Java 使用原 PG 冻结限额、当前 OPEN 计时及全部 CLOSED 代次时长，继续与原会话、持有证明及原准备业务期限取较早值；新会话不能接管旧代次，UNKNOWN、已结束、缺失或已耗尽的来源不返回新期限。查询不改变任务/代次/Key，不取得发送资格。

观察采用 `DESKTOP_TASK_EXECUTION_DEADLINE_V1`：`schemaVersion`、`taskId`、`taskVersion`、`generation`、`preparationOperationId`、`nativeThreadId`、`enterpriseId`、`sessionRef`、`executionInstanceId`、`observedAt`、`expiresAt`、`executionAuthorized=false`、`runtimeQualified=false`。UUID、十进制 int64 字符串、时间及未知字段均按严格 schema 检查。Main 保留服务端原时间，在本机以“请求开始时间 + 服务端剩余时长”和服务端绝对截止取较早值，计入整段请求往返；再与原本地权限期限取最早值，持久化原 turn intent。观察只会缩短既有权限。

Main 为原 turn 持有独立计时器，同时约束单调计时及墙钟；即使尚无原生 turn ID、尚无 HTTP 请求或正在等待暂扣查询，到期也先同步撤销本次调用资格，再经既有原生关闭路径停止原连接。计时器在退出时清理，超过 Node 定时器单次范围时分段等待。异步查询返回后仍须当前身份/期限重验，不能迟到补签或重新发送。

本轮不是权威停止/费用结清来源。无法取得原生终态时保留 `UNKNOWN`，不猜造 `INTERRUPTED`，不退还已消费调用、不自动闭合任务时钟、不恢复原 turn 或另起调用。独立客户端服务/设备证明仍延期，不修改 Codex core/app-server；现有企业文本链的 `dynamicTools=[]`、只读工作区和原发布门禁继续保留。实现、验证及未通过的全量检查见 [阶段记录](../../../management/testing/results/litellm-native-main-deadline-20261018.json)。


## 2026-10-18：原 turn 截止同时取消控制请求及真实进程验证

Main 将原 turn 的取消信号继续传递到 hold discovery、当前任务读取、凭据元数据复核与原 hold 确认 GET/POST。请求同时受当前登录身份和本轮信号约束；本轮到期不替换或注销整个登录。原已签名 POST 若在回包前取消，仍保留原尝试及确认摘要，不自动重发或使用新操作；后续只能明确读取原 metadata 核对未知结果。

`NativeTurnActivationIT#businessActualMainReportsNativeTerminalToJava` 的同次 Main/Java/PG/固定原生进程联验增加三项隔离故障：TCP 接受后不完成 TLS（HTTP 尚未产生）、已认证 HTTP 不返回也不建立 hold、hold discovery 挂起。测试用独立应用配置在创建新任务时冻结 6 秒限额，读取原 PG clock/服务端 deadline 后按真实时间等待，不改写计时表或注入 Main 时钟。必须在 fixture shutdown 前证实原 PID 与原连接已退出；挂起 discovery 也须在原期限后 4 秒内关闭。该容差只用于观察本机进程关闭，不延长业务权限。

到期仅记录 `UNKNOWN`；不伪造原生终态/活动、生命周期或闭合回执，不补签暂扣、不调用 Provider、不恢复原 turn 或自动继续。真实 Java 必须保持原 `READY/PREPARED` 与 `OPEN` 计时，原冻结期限已消耗，新 deadline 查询拒绝；计时停止、Provider 停算和费用结清仍需要各自权威来源。TLS/HTTP 故障和凭据/网关/Provider 是明确本地夹具，不作为正式 LiteLLM、受限 Key 或企业 CNY 预算验收。验证记录见 [本轮报告](../../../management/testing/results/litellm-native-deadline-cancel-20261018.json)。

## 2026-10-18：实例观察来源接入进展

固定 Compose 运维采集现可生成 Ed25519 detached signature；Java 核对部署端固定公钥、完整原清单和唯一主机分配后，以 V065 追加保留原快照和首次回执。当前只读覆盖按原 finishedAt 最多 300 秒及完整预期主机集合判断，重放不续期，旧配置观察不改绑。默认无正式清单/公钥时显示 NOT_CONFIGURED。

该元数据输入不证明正式来源已配置、全部 worker/连续事件/原创建发送者已核清、Provider 停止或费用结清，也不解除诊断/激活/退役或 A08、AT 发布门禁。完整业务 Key 正向及权威闭合、原生管理工作流、五族 A08 与八来源/全部入口工具执行、有效企业授权下 CNY 验收仍未完成。独立客户端证明和 A11 继续延期，TRUSTED_MAIN_V1、认证异常中断和原生 core 不改的决定保持。

## 2026-10-18：原生 worker 通道观察增量

固定清单和签名宿主 PID 对照现在可以与部署端固定的每容器 TLS 管理通道作只读逐项匹配。当前实现仅允许单进程容器拓扑；每个通道双次挑战，缺项、重复或来源改变失败关闭。测试中的两 HTTPS 端点是明确夹具，不能当正式服务器直连或完整 worker 证明。结论仍为 `UNVERIFIED`，模型诊断/激活/退役、Provider/费用排空、完整 A08/工具治理及有效企业授权的 CNY 预算验收仍未完成；不解除任何发布门禁。

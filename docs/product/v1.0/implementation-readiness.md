# dasCowork v1.0 研发交接与可行性验证

本附件面向实现管理系统及 desktop-app 企业接入的开发者，补齐正式业务决定、原生执行交接、版本化可行性证据、研发任务与可执行测试资产。2026 年 10 月 5 日：业务基线已由用户确认，暂停恢复已明确；协议接入和部分 AGT 模块已实测。管理系统原型及明确工作包可以继续；原生后台终端停止已有实测路径，不再以独立执行监督器方案确认为开工前置条件。全入口治理、跨平台和真实端到端仍须通过发布验收。

配套 [PRD](prd.md)、[页面交互](interaction-spec.md)、[数据与验收](prototype-acceptance.md)。本附件不改写冻结 v0.9 来源，也不重新设计已基本完成的通用 Agent 日常能力。

2026 年 10 月 6 日进展：隔离原型已实现 F03 开通、F04 预算及撤权、F05 策略治理联动，以及 A00–A14、E00–E07 的合成页面。真实 XLSX/ZIP 字节读取与 Blob 下载可用于交互检查；身份、网关、扫描、执行、账本和设备仍为模拟。启动与流程见[原型 README](../../../prototypes/prd-v1/README.md)，本轮状态测试、SSR、浏览器及视觉 QA 证据见[原型检查记录](../../../prototypes/prd-v1/design-qa.md)。新增覆盖记 P，不改变生产 S/N/I、工作包或下列技术阻塞状态。

## 正式业务基线

原有 D01/D02/D03/D07/D08 基线的确认人：产品负责人（用户本次明确确认）；日期：2026-10-05；版本：v1.0-2026-10-05；机器可读规则见 `validation/fixtures/baseline.json`。D10 为 2026-10-08 新确认的首次部署规则，验收见 M00 和部署初始化检查，旧固定测试 fixture 尚未覆盖。

- D01：企业启用集合为上界；祖先部门、主部门、用户的显式允许集合取交集；拒绝优先。未配置继承、显式空集合拒绝全部。保存超上层集合时逐项拒绝。默认模型失权后员工重选，不能静默换模型。
- D02：企业预算必配，部门及用户可选；所有适用层原子地约束同一预留。实例单币种、自然月；默认 CNY 与 Asia/Shanghai。调低不得小于已结算加有效预留，未知预留已经包含在其中，不重复相加。仅企业管理员凭证据按 attempt 核对；迟到 usage 与重复提交去重。
- D03：历史记录保留发生时主部门及祖先快照；查询以该快照和查询者当前管理授权判断。员工调岗和组织移动不重归属历史，原管理员失去当前管理授权后也不能继续查询。
- D07：正文按每次请求的网关接收时刻起算，默认 30 天、可设 1–365 天；到期立即不可查，在线副本 24 小时内清理，备份最多额外保留 30 天。统计 90 天，治理事实 180 天；账本默认 365 天，未结清预留及核对依赖不因到龄删除。恢复备份后先执行到期清理再开放查询。客户特殊期限部署前另定，不作普遍合规承诺。
- D08：v1.0 不实现人类 MFA，不增加 MFA 注册/恢复页面、接口或测试工作包；要求 MFA 的客户不在当前准入承诺内。
- D10（2026-10-08）：全新实例在管理端显示 `/admin/setup`，由客户 IT 在网页创建首位企业管理员并直接设置个人密码。无初始化口令或其他附加访问控制；服务端在一次事务中只允许一次创建并持久化完成标记。完成后入口关闭，重启、升级和管理员失联不重开；生产数据不预置演示管理员。首次访问抢先创建风险由部署方接受，须及时完成初始化。此决定替代冻结 v0.9 的首管理员本机创建提案，不改变所有管理员失联后的既定本机恢复流程。

币种、时区在实例产生第一笔业务账本前设置；有账本后不提供普通设置页原地切换，须独立迁移方案。每笔 attempt 固化币种、计价版本、发生周期及组织快照。金额使用精确十进制或最小计价单位整数，禁止二进制浮点累计；预留上界向上取整，实际结算精度/舍入按已验证 Provider 合同固定，未知价格不可按零启用。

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
| 网关正文保存及预算 R04/R11 | app-server 元数据传输已测；原子账本不是 AGT 职责 | 需新增网关服务端账本、可靠正文接纳、去重和到期控制；**B04** 是真实 Provider/容量/故障集成门槛 | W03-2/3/4，I04/I07/I08 |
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
| W03-2 网关/账本，R04 | D02、W03-1 | 原子分层预留、attempt 结算/释放、唯一幂等键、并发拒绝、未知保留及跨期核对；I04/I08，两个并发请求不得同时超额 |
| W03-3 管理界面/服务端，R04/R13 | W03-2、D03 | A05 调额/核对、E05 限制状态、费用钻取和 CSV；M05、I04/I07/I08 |
| W03-4 网关/服务端，R11 | D07、可靠接纳容量 | 请求/响应片段持久化、完整性、容量不足拒绝、到期查询/在线/备份删除；A11，M11、I07/I08 |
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
| 正文记录 | request/attempt、receivedAt、retentionVersion；请求/响应各自的片段偏移、integrity、archiveStatus、hasReadableContent、capturedThrough、expiresAt、原因 | integrity=COMPLETE/PARTIAL/SAVE_FAILED/NOT_SAVED/EXPIRED；archiveStatus=PENDING/ARCHIVED/null，与完整性分别返回，合法组合及按钮条件见 A11；到期拒绝详情与下载，包括已打开页 |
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

部署清单必须包含企业预算、实例币种/时区、Provider 映射与费用上界、实际获准网络目的地、数据类别映射、格式与执行器、全部有限限额、正文可靠容量/下载上限、备份周期及恢复负责人、告警值守和支持责任。没有这些值可以开发配置模块，但不能启用依赖能力。D10 要求首次部署通过管理端初始化页创建首位管理员，不在服务器本机创建账号；这不是常态公开注册，初始化完成后入口永久关闭。交付时须核对生产初始化不含演示管理员、只有一次创建成功，以及开放访问至完成初始化期间的抢先创建风险。

D06 生产阈值仍需在八类能力及目标负载上测量；本轮 10/2/600/3 只验证输入与状态，不冒充生产默认。D09 窗口/目标合法范围、存储容量及具体平台名单也仍需测量冻结。这些是明确技术/部署门槛，不再是授权、预算、历史、保留或 MFA 的业务选择歧义。

当前交接状态：关键业务决定已确认；暂停恢复规格及协议路径已补齐；真实能力审查已执行，B03 的普通父子进程停止路径已验证且不再阻塞原型和明确工作包。2026 年 10 月 6 日管理系统隔离原型已推进到 F03–F05 及 A00–A14/E00–E07 的合成交互实现。B01/B02/B04 及 B03 的跨平台/逃逸/远端等剩余验收保留，**核心全入口可行性未全部通过**；研发任务和可执行测试资产已落地，真实企业适配器及产品验收随工作包实施。可基于原型评审行为并继续明确模块开发；P、状态测试或 SSR 不把本附件变成全部核心治理和生产交付已经验证的承诺。

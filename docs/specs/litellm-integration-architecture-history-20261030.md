# LiteLLM 接入架构设计

> 历史快照范围（2026-10-30）：保存本次统一前的方案、阶段状态和证据，正文中的“当前/本轮/下一步”仅适用于其记录日期；不作为新业务目标或新链通过结论。现行内容见[litellm-integration-architecture](litellm-integration-architecture.md)；替代关系见[统一 ADR](../adr/2026-10-30-litellm-confirmed-business-alignment.md)。本快照只增加范围说明并将同批文档链接指向历史版本，原正文与证据结论保留。

> 2026-10-30 S04 最新决定（已确认）：使用 LiteLLM 原生统计导出，不额外添加字段。Java 仅做当前权限、可信组织映射和下载接线，不继续维护自定义 CSV 渲染，不补 asOf、币种、耗时或来源列；L21 页面范围保持原决定。旧持久文件按原权限和有效期排空后退出。原生导出仍待开发、待验收，详见[业务审查第 10 节](litellm-integration-business-logic-review-20261028.md#10-s04-原生-csv-导出与旧文件退出2026-10-30)。本条替代旧文中要求自定义 CSV 字段的目标，历史实现和报告保持原范围。

> 2026-10-27 四项简化：费用核清与模型资格分开，兼容检查按变更影响选择，未发送凭据意图取消后重新提交，CSV 改为受权即时导出。以[本轮 ADR](../adr/2026-10-27-litellm-diagnostics-recovery-export-simplification.md)及计划 S01–S05 为准；设计已采纳，代码迁移与新验收待完成。

> 2026-10-27 聊天历史决策：按[恢复位置核对 ADR](../adr/2026-10-27-litellm-resume-without-full-history-validation.md)保留归属、恢复配置、当前执行/未决操作检查，恢复时只核对最近已确认 turn；取消全部已闭合历史逐项比对及完整旧快照带来的累计轮数限制。设计已采纳，代码迁移和新验收见[计划 H01–H04](litellm-a04-implementation-plan-history-20261030.md#33-聊天历史验证简化2026-10-27-采纳)，尚未完成；下方历史快照合同与 64 轮记录不再作为目标要求。

> 2026-10-27 任务 Key 决策：任务 Key 与持续容器/PID/采集签名解耦，含短时认证观察及模型资格的间接门禁；以[新 ADR](../adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)为准。变化时同步/核验原生权限，实际请求由 LiteLLM 认证；Main 请求签名、任务业务检查和撤权保护保留。设计已采纳，代码迁移及新验收见[计划 3.2](litellm-a04-implementation-plan-history-20261030.md#32-任务-key-门禁简化2026-10-27-采纳)，尚未完成。

> 2026-10-27：PF01–PF08 已完成约定的本机单 worker、Docker Compose/mock 开发与验收，见[当前源码验收记录](../adr/2026-10-26-litellm-final-source-validation.md)。Java 在变化时计算并同步 D01，LiteLLM 执行请求时模型权限；业务控制采用一次最终原子准入，无独立发送许可。目标合同见[性能设计](litellm-native-performance-design-history-20261030.md)，产品剩余任务与正式验收条件见[执行计划](litellm-a04-implementation-plan-history-20261030.md#3-剩余任务总表)。以下按日期保留的旧记录仅表示当时状态。

> 2026-10-21 当前范围以[第二版分支范围](litellm-native-current-scope-history-20261030.md)为准：保留完整企业桌面及必要授权控制；AGT、治理产品、可靠正文/完整采集与独立进程证明不属本期。本文后部按日期追加的旧方案、迁移编号和验证记录只作历史证据。

状态：2026-10-15 企业及祖先部门额度改用 LiteLLM 企业版 Organization/Tag 原生预算；实现迁移与真实验收待完成。本文替代旧设计中“Java 自建通用计费/预算、配置包驱动日常模型发布”的要求，决策见 [ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)。历史实现与报告保留，不能据此认定新方案通过。

2026-10-20 原生专用清理决定：保留完整企业工作台、Goal、steer、技能、插件与审批，移除旧计价/秘密卷/配置包及重复企业聊天公开入口。数据库采用通用 V001–V008 加原生专用 V009 的新安装基线，不提供旧 AI 数据升级，不自动删库或删卷；旧迁移编号和下方日期记录只保留追溯含义。本轮不补模型检查、激活或资格来源，缺失能力继续明确拒绝；协议标识保持 `LITELLM_NATIVE_V1`。实际清理及验证范围见[分支拆分记录](litellm-native-branch-extraction.md)。

核心方案：LiteLLM 拥有 Provider 接入、模型及凭据管理、Virtual Key、费用计算及原生预算；企业额度使用企业版 Organization，任意深度部门额度使用完整祖先 Tag 集，员工额度使用 User。Java 拥有身份、组织、业务授权、受信预算映射与任务编排；Main 管理本机归属与私有凭据，Codex app-server 发起全部桌面推理。Java 不维护第二套通用计费、预算或模型部署引擎。完整规则见[企业预算设计](litellm-enterprise-budget-design-history-20261030.md)。

产品依据为 [PRD](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/docs/product/v1.0/prd.md)、[冻结规则](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/docs/product/v1.0/source-v0.9.md)、[研发交接](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/docs/product/v1.0/implementation-readiness.md)及[企业接口合同](../../management/enterprise-contract.md)。产品差异及用户已确认的五项调整在第 12.3 节逐项列出。自本次修订起，这五项按新规则实施，替代旧 D02 的对应要求；D01 和其余未决项保持。企业及任意祖先部门额度本次改用企业版原生联合约束，不再要求 Java/PG 全层同事务金额预留；原生估算不承诺实际费用绝不超额，接入及产品验收仍待完成。

2026-10-15 本期范围：A11 可靠正文链与模型调用跨系统可信事件采集保留设计，延后开发；正文可靠保存/容量接纳/归档/TTL/下载及完整重试、业务百分位、采集水位证明不计本期门禁。本期使用已核验原生查询和现有受信业务记录，缺项明确未接入；不新建采集链填满页面。预算/Key 受信绑定、业务授权/撤权、一次 dispatch、UNKNOWN 原结果查回保留。AGT 引擎及治理产品移出本期，必要授权与执行安全控制继续保留。历史预算快照和人工费用核对工单继续删除；历史实施记录不改写。分期与后续完整合同见[管理前端设计](litellm-management-frontend-design-history-20261030.md)。

2026-10-16 首期准入决定：用户已确认允许按现有业务控制调用，独立设备/进程证明及客户端系统服务延期，不再作为首期正常调用前置。仍校验可信 Main 签名、当前会话/身份、受限 Key、完整组织与模型授权、任务限额、首请求真实 turn 确认及原生预算；认证异常中断，不改 Codex core。`runtimeQualified` 不因此变为 `true`；独立证明字段保持未取得。正式企业授权和 CNY 验收继续执行，历史报告不改写。具体合同见[首期准入边界](litellm-integration-architecture-history-20261030.md#522-首期业务控制与独立证明延期)。

2026-10-19 客户端定位决定：当前客户端统一面向企业使用，不提供个人／企业模式切换。后台地址为必需配置，缺失时显示配置错误；正常登录后进入原有 `App` 工作台。登录、授权模型和任务控制应接入原聊天、工作区及审批链路，独立企业聊天页面在必要业务功能迁入后删除；不因企业身份统一禁止文件、补丁或审批。Main 源码按 `auth/`、`models/`、`taskExecution/` 分责；已有本地数据路径和后台 `enterpriseId` 等协议字段保留兼容。上述统一工作台迁移已完成本机开发验证，范围及证据见[迁移报告](../../management/testing/results/workbench-unification-20261019.json)；实际网关、授权和预算验收继续按后续门禁跟踪。下面的历史实施记录不作为双模式设计依据。

当前工作台入口已改为 `LoginGate → App`。Main 在返回正常登录结果前准备原工作台的业务接口，按后台实例、组织和用户隔离项目、后续输入队列及工作台配置；退出、换号和到期撤销接口。原模型选择器读取后台授权目录，聊天驱动连接既有任务工作流，侧栏历史通过 Main 的持久归属路由到原生线程。旧 `renderer/enterprise/` 页面已删除，共享 Lexical、Markdown 和渲染组件保留。

普通工作台请求现复用原输入适配器，将附件、当前目录与工作区根、审批策略、MCP 配置和新线程工具快照交给原生执行。命令、文件、用户输入、MCP elicitation 和权限请求复用 Main 审批路由；宿主工具调用仍走动态工具路由，退出或换号后不能交付旧审批结果。按企业身份统一只读的呈现层已删除，文件与补丁操作仍须有真实工作区及 Main 校验的目标。

Main 对已选择可写策略的当前目录，通过原生线程配置传入相同范围的项目信任设置，避免原生 `thread/start` 将信任偏好写入要求保持不变的私有模型配置；调用方不能提交其他目录的信任覆盖。完整生产界面在临时 Git 项目中已验证命令“允许一次”、真实补丁、撤销与重新应用，以及同一任务／线程三轮续聊和刷新零新增模型调用，见[工具界面报告](../../management/testing/results/workbench-native-tools-ui-20261019.json)、[审批截图](../../management/testing/results/workbench-native-tools-ui-20261019-approval.png)和[续聊截图](../../management/testing/results/workbench-native-tools-ui-20261019.png)。账号工作台配置只在文件不存在时初始化，重新登录保留已有插件、技能和 MCP 偏好；元数据进程的关闭模型入口由 Main 启动参数固定。

账号独立安装的技能现通过原生 `skills/extraRoots/set` 接入私有聊天进程；每次业务执行从当前账号的有效配置提取技能启停规则，再交给原生线程配置，不复制 Provider、凭据或完整配置。新建及恢复进程都注册当前账号技能目录；原输入适配器保留结构化技能引用，目录和正文由原生实现注入。完整生产 Main/preload/原 App 的三轮验证已覆盖技能引用、停用、重新启用和刷新零新增调用，见[技能报告](../../management/testing/results/workbench-native-skills-ui-20261019.json)与[截图](../../management/testing/results/workbench-native-skills-ui-20261019.png)。停用不删除既有对话中的目录或正文；验证核对新目录块的变化，不能宣称模型已忘记历史内容。已安装在当前账号本地缓存中的插件和手动 MCP 现已接入实际推理上下文。

Main 通过 `WorkbenchCapabilities` 只提取技能设置、插件启停及工具审批策略和 MCP 配置；私有进程的 `plugins/` 指向当前账号的插件目录，由原生加载器解析插件清单、技能及 MCP，不复制模型 Provider、模型凭据或账号完整配置。MCP 已保存秘密只在 Main 与原生进程间传递，不回传 Renderer。账号 MCP 与 Main 宿主桥配置合并时，禁止覆盖 Main 拥有的同名服务；`config/read` 返回的未设置 MCP 选项可能是 `null`，传入 TOML 线程配置前省略这些空选项。插件目录无法绑定时关闭插件能力，普通原生聊天和宿主工具保留。每次新业务执行重新读取设置；一次连续 Goal 内使用本次执行的能力快照。

完整生产 Main/preload/原 App 已验证本地插件技能进入模型上下文、插件 MCP 和账号手动 MCP 实际调用并回传结果、第二轮停用与第三轮重新启用，以及同一任务／线程三轮闭合和刷新零新增调用，见[插件及 MCP 报告](../../management/testing/results/workbench-native-plugins-ui-20261019.json)与[截图](../../management/testing/results/workbench-native-plugins-ui-20261019.png)。此项只验证已安装本地包与 stdio MCP；远程插件安装服务、MCP OAuth 凭据存储和跨平台目录链接未在本项联验中验收。

工作台现有 `MAIN_NATIVE_WORKBENCH_ACTIVITY_V2` 保存父线程条目编号、类型及后台终端编号元数据，V081 兼容原 V1 签名合同；这是待迁移的既有实现。新目标复用最近已接受闭合及原任务/最后实际 turn 关联，恢复时只核对当前末尾位置、线程状态和配置，闭合只处理当前执行及影响闭合的未决业务操作；不要求全部旧快照与原生历史逐项一致。新旧签名正文和回执的含义明确区分，不伪造快照或改写旧事实。这些记录均不证明子进程或上游停止，也不证明费用结清。

运行中追加输入现经原输入适配器和 Main 任务归属检查，调用原连接的 `turn/steer`，固定实际 thread/turn 和客户端消息编号；不创建另一个业务 generation。追加输入导致的后续模型请求仍须各自完成 hold 确认。RPC 回复与实际输入交付分开；队列须收到同一消息编号的原生 `userMessage` 完成事件，才确认交付，事件由 AI-free client 标准化并经 Main 转发。已结束、停止或授权变化的调用拒绝接收；回复丢失时保留未知结果，不自动重发。真实固定版本原生进程与明确本地网络夹具的三轮验证通过，见[报告](../../management/testing/results/workbench-native-steer-20261019.json)。完整生产 Main/preload/原 App 另经登录、原模型选择器、三轮聊天及原“引导”按钮验证，追加输入正常呈现和确认，刷新没有新增调用，见[界面报告](../../management/testing/results/workbench-native-steer-ui-20261019.json)与[截图](../../management/testing/results/workbench-native-steer-ui-20261019.png)。连续目标自动推进的实现与验证见 5.3.3；旧独立聊天脚本的拒绝、丢回执、原结果核对、换号及 Java 场景现以统一工作台为验收入口，命令与来源边界见[管理端测试说明](../../management/testing/README.md)，本轮结果单独记录；本机、隔离后台及原生夹具验证不能代替实际 LiteLLM 授权与预算验收。

## 1 现状与设计前提

### 1.1 当前代码和验证证据

| 范围 | 当前事实 | 本次调整 |
| --- | --- | --- |
| 管理底座与 A04 M1 | React、RuoYi Java、企业 PG；T02–T07 的草稿、授权、命令与页面有隔离验收 | 复用业务和交互；Provider 秘密、价格和发布的执行归属按新方案迁移 |
| LiteLLM | 原 1.104.2 OSS 的 Key/User/Team 周期及通知证据保留；core 1.106.0 + enterprise 0.1.76 已有 Organization、多 Tag 及共享预占开发测试 | 设计目标调整至企业版验证组合，固定镜像/配置后重新验收；本次未升级部署，许可及证据边界见[企业预算设计第 2/8 节](litellm-enterprise-budget-design-history-20261030.md#2-版本许可与验收边界) |
| T08 旧发布链 | 配置包、Docker 加载、观察和资源权威的历史实测保留日期范围 | 旧执行与物理资源协调移出当前代码及新基线；原生进程/worker/fleet 和退役来源保留 |
| X01 旧计费链 | Java 用量解析、PRICE_V1 计算与 PG 预留/账本只有历史局部证据 | 旧执行与数据库依赖已撤下；调用次数使用原生 hold，时长使用 generation clock，A11 继续延期 |
| Desktop | 实际员工 Electron/Main/Codex 至 Java/PG 的签名准备与原生 Key 签发拒绝已联验；正常 hold/发送另有真实原生/Java 分段证据 | 仍须用实际受限业务 Key 完成同一次正向链，分段证据不拼成全链验收 |
| 首期准入与在线费用 | TRUSTED_MAIN_V1 按现有业务控制准入；独立设备/进程证明延期，runtimeQualified=false；受限业务 Key 正向全链与正式企业/CNY 预算未验收 | 当前必要业务/原生授权缺失仍拒绝；累计付费 0 / CNY0.00，原 CNY1.00 上限不重置，无部署 |

当前剩余任务见[执行计划](litellm-a04-implementation-plan-history-20261030.md)；连续记录见[历史计划与实施记录](litellm-a04-implementation-history.md)、[T08 历史记录](litellm-a04-t08-implementation-record.md)、[X01 历史记录](litellm-x01-implementation-record.md)及旧方案验证记录（已随旧实现删除，可从 Git 历史恢复）。旧成功/失败均保留，M1 验收不自动转为新原生接口验收。

### 1.2 必须保持的产品规则

1. D01 的企业上界、全部祖先部门/主部门/用户交集、拒绝优先、继承与显式空集不变；Java 在变化时计算并同步原生限制，LiteLLM 执行模型请求权限。默认失权由用户重选，不改成最近部门覆盖。
2. D02 按第 12.3 节已确认调整：首期仅人民币；跨周期迟到费用、失败/取消预占释放及请求前费用估算采用 LiteLLM 原生语义；User、部门 Tag 和企业 Organization 从创建时建立自然月周期，以后只改额度；目标版本的缓存广播逐层核验，必要时 Java 仅补原生失效通知。Java 不另建计价、预占、永久 UNKNOWN 金额占用或首次回填引擎；企业及全部祖先额度的受信绑定和原生联合执行单独验收。
3. 组织历史按请求发生时快照，查询按当前范围过滤；调岗不改写已接受请求归属。
4. Desktop/Web 会话用途隔离。Virtual Key 固定五分钟，任务租约最长五分钟、每 60 秒尝试续租；Key 到期不证明活动流停止。
5. 一个 task 至多一个活动 generation；重连只回放，不创建新 turn；取消、原生停止、上游停止及费用分别记录。
6. 统计/审计保留及未知依赖按本期来源处理；A11 正文可靠链保留后续合同，本期不因其未建设阻断请求，正文不用于重新计费。
7. 禁止修改 `codex/codex-rs/app-server/`，禁止桌面直接调用模型 API 或新增 LLM client；全部 UI 能力经 preload/schema/Main。

## 2 组件职责与部署边界

```mermaid
flowchart LR
  Web[React 管理端] --> Java[Java 业务后台与管理适配]
  UI[桌面 Renderer] --> Bridge[白名单 preload]
  Bridge --> Main[Main 会话与任务编排]
  Main --> Java
  Main --> Client[AI-free client]
  Client --> Native[Codex app-server]
  Native --> Edge[受控请求入口（可靠正文链延后）]
  Edge --> Lite[LiteLLM Gateway（原生模型权限与企业预算）]
  Lite --> Provider[获准 Provider]
  Lite --> Hook[请求关联与最终业务准入 hooks]
  Hook --> Java
  Java --> Admin[LiteLLM 私网管理 API]
  Admin --> Lite
  Java --> BDB[(企业 PostgreSQL)]
  Lite --> LDB[(LiteLLM PostgreSQL)]
  Lite --> Cache[(LiteLLM Redis)]
  Java -->|部门额度失效通知| Cache
```

| 组件 | 权威职责 | 边界 |
| --- | --- | --- |
| Java | 业务身份/组织、D01 计算与同步/default、task/generation/binding/lease、最终原子业务准入、命令/审计及查询投影 | 不算 Provider token 费用、不扣原生预算、不保存第二份原生模型运行配置或 Provider 秘密 |
| LiteLlmAdminAdapter | 受控管理 API、Organization/Tag/Budget/User/Team 及 Key 映射、脱敏与原操作核对；核验原生缓存广播，必要时补失效通知 | Redis 仅作已验证的失效通知适配，不写预算 counters/spend；不直写 LiteLLM DB，不调用推理 SDK，不把完整上游响应转给浏览器 |
| LiteLLM | Provider 协议、路由、DB 模型、凭据加密、Key 认证、成本/spend、原生预算与限流 | 不拥有 RuoYi 登录或部门树/D01 计算；按 Java 同步的原生限制执行模型访问；本方案的 Organization/Tag 预算依赖企业版能力及相应授权 |
| 项目 hooks | 最小登记、Main 证明关联及一次最终业务准入；运行中轻量检查，费用读取已核验原生来源，完整观测采集延后 | 不复制 Provider 适配器、计费算法、余额或预算扣款 |
| 正文交付边界（延后） | 后续按审查合同捕获最终字节并可靠保存、容量限制及断流事实；不计本期门禁 | 不由 JSON/SSE 正文再次计算费用，不自造成功终态 |
| Main/client/app-server | 私有会话与凭据、本机 owner、生成协议、真实 thread/turn、sandbox/工具/停止 | Renderer 不获保存后秘密；app-server 是唯一桌面模型执行入口 |

### 2.1 网关公开面

首个推理范围仍为受控 `POST /v1/responses` JSON/SSE；别名必须经过相同边界。管理 API、原生 UI、数据库与原生内部监听口仅私网可达，员工无法直连。拒绝请求覆盖 `api_key`、`api_base`、Provider、路由配置、retry/fallback 和未经允许的参数；认证与内部身份不能来自客户端自报头。

首期关闭未验收 endpoints、可配置自动重试、fallback 与响应缓存。认证异常按第 5.2.1 节中断当前调用，暂不修改 Codex core 或支持跨 401 自动恢复；网关须终止原 turn 的后续发送。不能宣称关闭 retry 配置就关闭了原生认证恢复。真实 app-server 辅助/压缩入口按第 5.6 节逐项取证。关闭项不能通过另建 Java/桌面模型客户端替代。

### 2.2 数据库与模块落点

- 企业 PG 本期保存业务配置元数据、组织/任务快照、命令、现有业务结果和可核验原生来源投影；正文存储和新可信事件采集延后，已有历史记录保留；Java 写入自己的业务库。
- LiteLLM 使用独立逻辑 PG 数据库及服务账号，拥有原生模型、credentials、keys、预算与 spend；Java 只通过 API 写入。库、迁移与备份权限分开。
- LiteLLM Redis 服务于原生缓存/预算机制，持久化及故障语义必须实测。Java 可向其 coordination Redis 发布第 5.3.2 节的鉴权缓存失效消息，仅此适配不授予修改预算 counters/spend 的职责。企业会话及一次性交付 Redis 采用独立账号/namespace；不能用 Redis 临时交付代替 Provider 凭据存储。
- 后端复用 `enterprise/model`、`integration`、`execution`、`gateway` 的业务职责；网关只接官方 hooks 与必要交付边界。源码路径不是第二套 Provider 引擎的许可。
- LiteLLM 镜像/启动配置由部署脚本管理。日常模型 CRUD 不触发 Docker create/start 或 Java 全量包构建。

### 2.3 LiteLLM 管理适配与模型标识

确定使用 `STORE_MODEL_IN_DB=True`。稳定企业 `modelId/alias`、业务 revision/priceRevision、LiteLLM deployment ID/路由名、Provider model ID 分开；每个业务 `(modelId,revision,priceRevision)` 对应稳定且唯一的 DB deployment，例如路由 `dw-model-42-r3-p2`。已使用版本不原地覆盖推理参数或成本配置，新价或凭据变更建立候选资源，核对后切业务活动指针。

唯一 deployment 不等于价格已冻结：Router 会继承全局目录缺省费项，目录重载还会重新登记成本。必须记录完整有效原生成本及目录来源/版本/摘要、固定本地目录与每个服务进程的 `effectiveCostDigest`，验证两价并存、刷新及重启不改变旧价格；条件不满足保留 D02-GAP-03。具体原生配置与验收见[详细设计 2.3](litellm-a04-detailed-design-history-20261030.md#23-模型成本配置与默认)，不添加 Java 计价器。

使用 `/model/new`、定向查询、DB 模型 block/unblock/delete 及 `/credentials` 系列；查询响应必须字段白名单。`config.yaml` 不再定义这些业务模型，不混用文件包发布和在线 CRUD。Java 仅保存资源 ID、非秘密期望摘要、业务版本与同步事实；完整运行配置和原生加密秘密由 LiteLLM 拥有。

候选 deployment 即使已加载，也只能获得受限诊断 Key，普通 Key 不含该路由。DB 写成功不证明所有 worker 已采用；首轮单服务进程取证，再逐接收副本验证原生重载，未确认的副本不接收该候选新请求。使用既有基础设施入口摘除/检查即可，不恢复原 Java 容器发布体系。无法做到所需一致性则保留 G07 缺口。

API schema、许可边界及固定源码见 [功能映射](litellm-a04-feature-api-mapping-history-20261030.md)。API 结果不明先查询原 deployment/credential/operation，不能盲目重建。

## 3 身份、授权与凭据

### 3.1 身份和秘密

业务账号/角色/部门继续来自 RuoYi；服务身份独立于人类角色。Desktop 会话为 Main 私有 `audience=DESKTOP`，Web 管理会话不能代替。初始密码/重置码只授改密目的，改密换发保留 audience；退出/改密/禁用撤销旧授权。

执行实例继续采用后台挑战、Main Ed25519 持有证明和防重放。私钥留 Main，build/platform 自报不授资格。独立设备/进程证明按首期决定延期，`runtimeQualified=false`；模型检查、激活及生产模型资格来源仍未接通，缺少必需来源的操作继续拒绝，不新增默认放行实现。首期业务控制范围见 5.2.2。

Provider 凭据只由受控输入经服务端送往 LiteLLM 原生加密存储；`LITELLM_SALT_KEY` 由部署秘密提供并纳入恢复，不能随意更换。原 Java Provider 凭据卷实现及结构不进入当前原生专用基线，不提供旧卷迁移或恢复入口；本轮不操作真实历史卷。Main 会话秘密及短期 Key 交付属于不同用途，可继续使用各自受保护存储；不是第二份 Provider Key 库。

新秘密命令保留不可变原意图和 NOT_STARTED/SEND_CLAIMED 持久发送边界。丢失秘密内存后，只有原子取消已确认从未取得发送机会的原意图，才允许按当前权限、版本和预览创建新命令/凭据候选；取消与发送共用锁/CAS。退出 O08 同值重输及专用内容 HMAC 恢复流程，见[详细设计 3.2.1](litellm-a04-detailed-design-history-20261030.md#321-原生凭据意图与取消后重提)。普通 outbox 不存秘密，SEND_CLAIMED/UNKNOWN 仅核对和适用清理；掩码或一次 404 均不能证明原值或未发送。

### 3.2 有效模型计算

`effective = 企业已启用且完成准入的模型集合 ∩ 所有适用显式允许集 − 任一适用拒绝集`。

INHERIT 不加交集项，EXPLICIT `[]` 拒绝全部。Java 在组织、授权、模型启停/资格变化时计算并版本化保存有效集合，同步部门 Team 及员工/已有和候选 Key 的原生限制；LiteLLM 在模型请求到达时执行权限校验，不再每次回 Java 遍历组织、全部授权和模型目录。员工附加限制必须由经固定版本验证的成员或 Key 限制表达，不能只更新 Team 就视为覆盖。当前任务 Key 仍限单个已选模型/路由，不扩大为部门全部模型。空集不签 Key，并阻断/删除旧 Key，不能把空 `models` 当成拒绝全部。

检查用途来自受认证 check/binding，只有指定诊断身份可调用候选。组织/授权变化保存源版本、policyEpoch/outbox 和审计，覆盖受影响后代及已有/待领取 Key。业务保存与网关生效分开，撤权完成须有实际接流量范围内旧 Key 被原生拒绝的证据；不能凭 HTTP 200、PUBLISH 或等待 TTL 完成。同步失败、乱序、缓存失效及等待 Main 中撤权的处理见[性能设计第 3 节](litellm-native-performance-design-history-20261030.md#3-权限计算投影与生效)。失权清空选择并要求用户重选，不选列表第一项。

### 3.3 原生 Key 生命周期

任务 Key 生命周期不依赖持续容器/PID/采集签名或短时认证观察；目录/模型资格失效也不得将采集过期间接转成 Key 拒绝。使用已确认的业务与原生同步版本，授权/配置及已知部署变化时核验受影响范围。Main 请求签名、实际原生认证和撤权继续执行，详见[新 ADR](../adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)。本项为已采纳目标，现有代码待迁移。

Java 固定业务请求意图，再通过原生 `/key/generate` 创建有限模型/路由、固定 300 秒期限的 Key；服务端绑定受信 User、Team/Organization 及当前主部门和全部祖先的预算 Tags，生成后定向核对，客户端不能替换。普通 metadata/稳定 alias 用于业务关联，不启用 auto_rotate。缺主体、周期未就绪或组织版本不符不交付；结果不明先核对同一原关联，不重复创建。

企业库只存 Key ID/摘要、业务来源和状态；短期加密交付仅 Main 指定实例一次领取，普通查询/日志/审计无明文。Main 实际采用后才允许对应运行；领取成功不等于 app-server 采用。任务/会话撤销先提交必要业务拒绝；模型权限变更按版本同步原生限制，网关生效另行确认。原生 delete 与本机材料清理分别确认，Java 保存不等于模型撤权已完成。

Key 自然到期、租约续期、原生停止、Provider 停止和最终收费均是独立事实。协议和私有恢复沿 [执行控制合同](litellm-execution-proof-v1-history-20261030.md)；与旧计费相关字段按本设计迁移，不能据旧内部记录放行。

## 4 数据所有权与业务模型

### 4.1 模型与原生资源

Java 保留 provider/model 的稳定业务身份、展示信息、修订/配置期望摘要、检查报告、default/grant、policyEpoch、operation/outbox/审计；价格记录转为完整有效原生成本的来源/版本元数据，不再供 Java 运行时计费。记录 `nativeDeploymentId/nativeCredentialName/nativeConfigDigest/effectiveCostDigest/costCatalogRevision/syncState`，凭据名称只用于服务端。

LiteLLM DB 是部署参数、加密 Provider 值、Virtual Key、预算配置与 spend 的持久化权威；在途预占另受原生协调机制管理，不能从 DB 的额度减 spend 推出准确可用余额。Java 不保存可用 Provider Key，也不双写原生余额。当前企业 PG 使用原生专用新安装基线：通用 V001–V008 字节不变，新 V009 收录最终原生结构；锁内先核对全部历史，旧基线库在 DDL 前拒绝，需显式重建。此决定不授权修改已部署数据库的历史记录，后续已执行的新基线迁移仍保持不可变。初始化和拒绝条件见[数据库说明](../../management/database/enterprise/README.md)。

### 4.2 主体、任务与凭据

保留 service_principal、execution_instance、task、task_thread、generation、binding、lease、credential_delivery、task_event 和 operation。永久 task owner 不变，一个活动 generation，真实 thread 只属于一个 task/owner；新会话恢复产生新代次，不接管旧授权，不重置次数/时长/失败累计限额。

task/register 只建元数据；PREPARED、领取或 Key 管理成功不能授真实运行资格。业务 binding 与原生请求关联，不能自报 user/部门/金额来改变归属。

### 4.3 本机归属与账号切换

Main 的私有 owner 索引按企业实例、主体、真实 nativeThreadId 固定。list/search/read/attach/snapshot/订阅/修改/恢复及宿主工具入口统一校验；直接按 ID 读取也须校验。账号切换封闭旧 UI，清缓存/订阅并丢弃迟到响应，旧执行在原 owner 下收敛。

未知或损坏归属拒绝访问，不自动归给第一个登录者，也不删除用户文件。离线只读本人已建立身份上下文的历史不授模型权限。归属先可靠保存，再发布新 thread 和申请执行。

### 4.4 请求、费用与正文

Java request/attempt 记录最终原子准入、调用次数及发送占用、模型/组织快照、真实 native/Provider/LiteLLM 关联 ID 和发送/结果证据，不承担金额预留与扣账。费用投影记录 `source=LITELLM_NATIVE`、原金额/币种、完整有效成本身份/目录版本、来源事件/原生请求 ID、完整性与截至水位；旧记录明确 `source=LEGACY_JAVA`。

不再新增 Java budget_account/reservation/RESERVE-SETTLE-RELEASE 通用账本。旧表/金额只读保留，不能迁成原生事实。正文 manifest/chunk、可靠字节去重、容量与保留记录属于后续 A11 设计，本期不新增或作为请求门禁；已有记录按历史合同保留。后续正文去重也不能去重真实模型请求。

## 5 关键流程

### 5.1 配置到可用模型

保存业务草稿 → 通过原生 credentials/model API 建立候选 → 在本次变更中核对目标服务的非秘密配置/路由及对应配置版本生效 → 固定原生价格与预算配置、诊断次数/期限 → 受限真实检查 → 报告与候选配置一致 → Java CAS 启用活动 revision → 签业务 Key/刷新脱敏目录。后续复用已确认版本，不以持续容器/PID/签名采集续期作为沿用报告或签 Key 的条件。

功能 PASSED、配置同步 CONFIRMED、业务启用及执行资格分开。首次接入或影响不明执行完整套件；仅改价格时，当前候选仍须核对新成本/路由并经真实 Main/client/app-server 完成最小调用，可引用功能输入等价的旧中文/工具/多轮/流式等结果。当前报告绑定当前 deployment/配置/价格和冻结的检查计划，列明执行与引用证据，不能重绑旧报告或把未执行项伪造成通过。诊断取消先撤授权，再确认 Key 实际失效及必要引用清理；未决执行/未知写继续受阻。原生费用独立显示待核清/UNVERIFIED，日志晚到或缺失不单独阻断资格、激活、模型沿用或任务 Key；成本正确性、许可/授权和原生预算前置保留。

统计 CSV 按 2026-10-30 S04 使用 LiteLLM 原生导出，不额外添加字段。Java 复用当前权限、可信组织映射和下载接线，返回原生字段和值，不重算费用或补文件 asOf、币种、耗时等列；L21 页面范围保持原决定，文件可与页面较早查询不同。退出自定义 CSV 渲染、快照回传验签、新持久文件及新周期清理，保留输出前权限/范围复核、既有容量及 CSV 安全验收；存量按原权限/有效期排空后退出旧依赖，详见[T01 即时 CSV](litellm-a04-t01-contract-checklist-history-20261030.md#210-企业概览即时-csv目标合同)。

### 5.2 桌面登录与任务

Main 私有登录及实例证明 → 创建前受信 bootstrap（固定网关/Provider 非秘密配置和受认证取密通道）→ `thread/start` 创建真实 thread 并可靠固定本机 owner → 登记 task、按当前版本权限结果核对资格并建立 generation/binding/lease → 申请/领取受限 Key 并确认通道就绪 → `turn/start` → LiteLLM 原生认证/模型权限校验后最小登记暂扣请求 → Main 自动签名真实 thread/turn 与原请求关联 → 一次最终原子业务准入同时处理必要会话/任务/期限、计次、任务激活与轮换 Key 采用 → 原请求至多一次上游发送。登记/确认不重复完整准入，取消独立领取发送许可 RPC；固定 hook 与预算时序仍须验证。

bootstrap 是待实现的独立版本意图，固定企业/主体/实例、本机创建意图、目标模型配置及有效期；只建立原生配置和取密通道，不授运行、Key 或 dispatch。它不能依赖尚不存在的 nativeThreadId，后续真实 thread 归属/资格失败须封闭该意图并清理未采用材料，不能借 bootstrap 绕过 task/register 的元数据边界。创建前需要的是可信配置，不要求先取得 Key 明文；Key 可在真实 task 绑定后经已建立通道提供。

公开 `model_provider.auth.command` 可作为候选取密通道，但固定 command/args/cwd 不会自动携带 thread/turn 上下文。Main 必须建立受认证且能隔离创建意图/task/generation 的私有 broker 上下文，并核对受控 Main 通道与创建意图归属、并发任务不串 Key；独立 OS 进程证明后补；随机引用名本身不构成认证。无法证明隔离/协议采用则保留 G01。不能先用占位 Provider 创建 thread，再假设 settings/update 或零-turn resume 可换成受管配置；现有探测不支持这一假设，见[执行控制证据](litellm-execution-proof-v1-history-20261030.md)。不修改 app-server。

锁定 app-server 0.158.0-alpha.2.1 的本机合成探测确认，session 初始化即可调用 auth.command；取密命令暂时失败仍可返回真实 thread。若随后在始终无 Key 的情况下主动启动 turn，原生仍可能发出不含 Authorization 的 HTTP 请求，之后以失败终态结束。因此命令失败不是禁止发送的闸门，Main 的当前业务授权/领取/通道检查和网关对未认证请求的拒绝必须独立执行。该探测未提供创建后、turn 前的采用确认协议；本地 byte 消费不能冒充该确认，相关 G01 仍开放。详见[取密与 401 探测](../../management/testing/results/litellm-native-auth-cache-401-20261016.json)。

2026-10-16 用户已接受“网关首请求确认”。启动真实 turn 本身不授予上游发送许可；网关对到达的已认证请求设置有界等待，Main 取得真实 turn ID 后通过受认证签名操作确认原 task/generation/binding/lease 与当前业务权限，确认和请求须指向同一受限 Key、原生实例及原 attempt。超时、退出、撤销、来源/关联不符均不得向上游发送。网关收到 Key 的认证请求才提供采用观察，本地 byte 消费、领取回执和 Main 自报均不能代替；该设计已确认，真实 Electron/native 正向链及 OS 进程来源仍待实现与验收。原生 `x-client-request-id` 为 thread ID，不能当成 turn、唯一请求或一次发送凭证。工具续接和多次模型调用各自按原逻辑请求/attempt 处理；认证异常按[当前终止策略](#521-认证异常终止调用)中断调用，不继续 401 自动恢复。

PREPARED 窗口与请求先到竞态须实测，无真实 turn 绑定不 dispatch。metadata 仅用于关联：`responsesapiClientMetadata` 由协议放入 `client_metadata["x-codex-turn-metadata"]`，不能伪造认证或 native ID。恢复/new turn/follow-up 共用 Main 闸门。


本机首请求协议验证已覆盖真实 native turn、签名后放行、超时/撤权拒绝、401 换 Key 仍保持原 attempt、工具续接和 UNKNOWN；实际网关/授权仍是明确内存夹具。401 前后原始 body 哈希会因 JSON 对象字段顺序变化，不能单独用作发送去重。完整解析内容摘要仅是已测关联候选；生产需冻结编码/数字/重复键合同，逐请求核对签名与当前权限，并用持久原 attempt 的发送占用限制重发。此证据不关闭生产可信 bootstrap、OS 来源、Main/LiteLLM hook 或多 worker 门禁，见 [首请求本机验证报告](../../management/testing/results/litellm-native-request-hold-20261016.json)。

### 5.2.1 认证异常终止调用

2026-10-16 用户确认“接受认证异常时中断调用，暂时不改 Codex core”。此决定替代此前为跨 401 去重增加原生稳定逻辑请求 ID 的选择；本期不扩展 Codex core 请求编号，也不修改 app-server。网关首请求暂扣、Main 签名确认及一次发送约束继续执行。

认证异常包括网关 Key 认证失败和已派发上游返回认证失败。前者不得产生上游发送；后者保留已发生的原发送记录，不刷新 Key 后自动续发，不切换 deployment/fallback。认证失败须先在服务端关闭受影响原 turn/generation 的后续 dispatch，再向原生返回经过实际验证的终止错误，防止原生刷新、换编号或并发重放被当成新调用放行。不能只透传 401 并假设普通 retry=0 会阻止认证恢复；内部 PG 原 generation 阻断及真实 native 接收终止错误已完成开发验证；新原生凭据的网关归属已在创建意图时冻结并用于签发、领取和暂扣核对；首次认证失败、尚无 hold 的凭据级终止控制入口已实现并完成开发验证；固定运行镜像的实际认证失败 hook 与 mTLS/PG 持久拒绝已有隔离联验证据，员工桌面至 Java/LiteLLM 的同次端到端阻断仍待验收，当前凭据归属或必要业务授权不可核验时保持拒绝；独立证明按 5.2.2 延期。

Main 已在开发实现中识别明确的 `NATIVE_AUTHENTICATION_TERMINATED` 标记，将流错误和原生 failed turn 收敛为“认证失败，本次调用已中断”，认证终止优先于此前连接错误提示，重连只回放原失败。该结果尚未证明生产网关或持续 Goal/辅助入口已全部终止。认证修复后由用户重新发起，并重新经过当前会话、Key、turn/generation 及发送准入检查，不能沿用原许可自动续传。原发送结果不明时保留 UNKNOWN，只能查询原记录，不能借认证修复重发。控制端登录 API 的正常 401/403 合同不因此改写。

内部 hold 的逻辑请求 ID、内容绑定和原子发送占用继续保留；撤下的是“由 Codex core 提供跨 401 稳定编号”的本期方案。无认证异常的独立调用及工具续接仍须独立确认，不以正文摘要、thread ID 或客户端自报编号替代身份。独立运行端来源、请求归属、Main/bootstrap 与 LiteLLM hook 仍是待实现门禁，不能因取消自动恢复而标记已完成。此前 401 刷新成功的本机夹具报告保留为历史行为证据，不作为本期恢复功能承诺。

### 5.2.2 首期业务控制与独立证明延期

首期明确采用服务端策略 `TRUSTED_MAIN_V1`，信任经当前登录会话和持有证明核验的 Main 执行业务编排。Main 签名证明绑定私钥的控制方确认了请求；本期不承诺它能证明 HTTP 请求来自某个独立核验的原生进程。独立系统服务、设备凭据保管与 OS 进程证明留待后续，不阻塞首期正常调用。

独立证明仍延期；模型权限改由 LiteLLM 按 Java 同步结果执行，预算继续原生执行。Java 最终准入定向核对当前账号/authVersion、必要会话、executionInstance 公钥/期限、任务/thread/turn 所有权、受限 Key/原网关绑定、取消/期限及非金额限额，不重算部门关系或加载全模型目录。Main 自动确认每个实际 HTTP 请求而非只确认每个 turn；激活/轮换采用及调用次数与发送占用在最终事务提交。认证异常终止原调用，UNKNOWN 不退次、不重发，不修改 Codex core/app-server。

`ExecutionAdmissionPolicy` 当前只支持 `TRUSTED_MAIN_V1`，客户端不能提交模式或 `runtimeQualified=true`。准备记录冻结 `admission_profile` 与 `business_checked_at`，独立证明 `reference/version/qualifiedAt` 均为空；原 scope 到期不超过当前会话和持有证明有效期。独立证明接口与 Gate 已删除，旧配置键仅保留过时值启动拒绝，不再选择模式。已冻结 V009 不改字节；旧独立模式记录不重分类、不延长，也不能通过当前准备/凭据/确认复核。`runtime_expires_at` 对当前记录只表示业务身份范围有效期，不证明 OS 身份。

generation 准备、凭据 ISSUE/CLAIM、turn 确认/发送均按当前业务范围复核。准备回执继续 `runtimeQualified=false`、`executionAuthorized=false`，PREPARED 或 Key 领取本身不授上游发送。正常 admission/首请求 hook、Main 自动发现与确认分别已有真实运行时或 Java/mTLS/PG 的隔离证据；完整员工桌面至 Java/LiteLLM 的同次链及真实业务 Key 签发/领取仍待联验，不能把本次策略调整写成完整员工调用链已验收。G03 转后续；G01/G02/G04–G07、有效企业授权、CNY 定价/预算及付费验收累计 CNY1.00 上限继续独立跟踪。

### 5.2.3 Main 暂扣请求发现

本节记录已实现的发现合同；PF04/PF08 目标保留身份、精确范围和只读性质，合并必要状态读取，移除重复完整准入。响应扩展需版本化，不把现有查询测试记作优化通过。

Main 已知真实 thread/turn 和原任务、generation、binding、lease、credential、executionInstance 后，通过 `GET /desktop/ai/native-request-holds` 查询八个固定字段：`taskId`、`generation`、`credentialId`、`bindingId`、`leaseId`、`executionInstanceId`、`nativeThreadId`、`nativeTurnId`。禁止额外/重复参数、调用者选择企业/会话/逻辑请求号或分页；企业、actor、authVersion 和 NORMAL 会话由当前 Desktop bearer 的受信 PG 来源决定。服务端先核对当前会话与该实例的 Main 持有证明，再核对原准备、任务归属和凭据绑定。

响应为 `schemaVersion=1`、`profile=NATIVE_REQUEST_HOLD_DISCOVERY_V1` 和 `holds` 数组。仅查询该精确范围下尚未过期的 HELD；无请求时返回空数组，至多一条，多条匹配则返回 `REQUEST_HOLD_AMBIGUOUS`，不挑选或自动确认其中任意请求。查询不创建/延期/更新 hold，不激活 turn、不授发送机会，不能用已查到的完整 owner 代替 Main 保留的业务上下文。已知编号的原结果查回仍使用 `GET /{id}`；它和发现接口的用途不同。

Main 私有 `findNativeRequestHold` 仅执行一次有界 GET，严格核对响应、八项范围、当前企业/会话/实例及签名公钥、原期限和 HELD 状态；退出登录或身份到期后的在途响应作废。此方法不签名、不调用模型、没有 Renderer/preload 入口。后续自动编排须从原生事件保留实际 turn、从原领取保留 Key 摘要和原 generation/任务版本等信息，再按 5.2.2/原确认合同签名；不能把发现方法的测试夹具当作 Key 真实采用或完整员工调用链验收。

### 5.2.4 Main 原领取摘要的持久保留

原领取的一次性材料交给 Main 私有 recipient 前，`taskExecution/TaskService` 必须核对严格的 delivery 合同、原 CLAIM operationId 及实际 Key 字节的 SHA-256；然后将原 `fingerprint`、`expiresAt`、`operationId` 与 `executionAuthorized=false` 写入既有加密 owner 日志的该 CLAIM，并持久化 `CONSUMING`。日志沿原 intent、接受回执和 preparation 关联 task、generation、binding、lease、session、instance 与真实 thread；只有写入成功且当前权限、期限仍有效才交付材料。日志不保存 Key 字节，Renderer/preload 不返回该摘要。

delivery 只能随原 `UNCONFIRMED → CONSUMING` 写入一次，后续不能替换、移除或延长期限；清理与退出登录保留该原记录。Key 的实际到期时间若早于原 lease/session/proof 上界，recipient 定时失效和在途检查采用更早期限，不以领取或状态查回延长。旧版本没有 delivery 的记录可继续读取和清理，但不能补写摘要或恢复为当前可用材料。材料消费成功仍不证明原生采用，不授 turn 或上游发送；自动确认还须从原生取得真实 turn，并把完整原 hold 确认意图持久化后只发送一次签名确认。

首期继续采用现有业务控制，独立客户端服务和设备/进程证明后补；本记录不提供独立运行端身份。此阶段没有接通生产 bootstrap/取密通道和完整 Electron/native 调用链；验证来源与剩余项见[本轮记录](../../management/testing/results/litellm-native-claim-evidence-20261016.json)。

### 5.3 每次请求与原生预算

```mermaid
sequenceDiagram
  participant M as Main
  participant N as Codex app-server
  participant L as LiteLLM 与业务 hooks
  participant J as Java 业务后台
  participant P as Provider
  N->>L: 受限 Key 与实际 Responses 请求
  L->>L: 原生认证、模型权限及适用预算控制
  L->>J: 最小登记原请求并等待
  M->>J: 自动签名确认实际请求与 thread/turn
  L->>J: 一次最终原子业务准入
  J->>J: 定向检查、计次、激活/采用、发送占用
  J-->>L: 本次新鲜准入结果或拒绝
  L->>P: 原请求至多一次上游发送
  P-->>L: JSON 或 SSE
  L->>L: 原生费用与预算更新/释放
  L->>J: 原请求收尾及可查结果
  L-->>N: 原生响应交付
```

该图是目标逻辑责任顺序，固定版本认证/预算/暂扣/发送 hooks 的实际时序须重新取证。业务拒绝或等待超时不得上游发送，原生预占不得泄漏；Java 最终准入与 LiteLLM 预算不是跨库原子事务。

预算使用 Organization（企业）、完整部门链 Tags 和 User（员工）。Team 表示直接部门，可承载 Java 同步的部门模型限制，但不重复部门金额上限。设置并验证 `apply_user_budget_to_team_keys=true`；全部网关显式连接同一 `general_settings.coordination_redis`，仅有 `router_settings.redis_*` 不够。`disable_budget_reservation` 不得为 true，配置 `fail_closed_budget_enforcement=true` 并实测故障拒绝，未知价格/零估计仍需门禁。共享预占及费用更新由原生执行，不承诺实际费用绝不超额。

预算特殊值继续按[详细设计](litellm-a04-detailed-design-history-20261030.md#241-预算特殊值与原生映射)：新员工/部门创建月度周期及暂不限额，企业必填正额度；REMOVE 恢复可选主体 null 且保留消费/周期，数值 0 未决仍拒绝，不改作禁用或不限额。

目标不再有独立发送许可 RPC。最终事务保留原请求唯一执行权、调用次数和持久发送占用；重复准入/状态查询不能再取得发送机会。首期仍关闭可配置 retry/fallback/cache，认证异常终止。提交或回执未知时只查原记录，不退次数或自动重发；内部一次机会不等于跨 HTTP 的恰好一次。完整阶段职责、并发/崩溃语义、查询和锁改造见[性能设计第 4–7 节](litellm-native-performance-design-history-20261030.md#4-每个实际-http-请求的目标流程)。

### 5.3.1 月度主体与以后只改额度

员工映射 User，部门预算映射独立 Tag/Budget，企业映射 Organization/Budget；Team 表示直接部门，不重复部门金额上限，可承载 Java 同步的原生模型限制。所有金额主体在首次消费前配置并核对 Asia/Shanghai 自然月周期，以后只改 `max_budget`，不重发周期、不清 spend、不重建主体。原 User/Team 1.104.2 的周期实测仍保留，但不代替新版本 Organization/Tag 验收。

Organization/Tag 通过 `/budget/new` 显式初始化 `budget_duration="1mo"` 及下一次上海月初 00:00 对应的 UTC `budget_reset_at`，再创建实体并绑定 `budget_id`；User 通过 `/user/new` 配置 null+1mo。启用原生重置任务，设置 `litellm_settings.timezone: Asia/Shanghai` 和 `budget_reset_time: "00:00"`。查询确认未来重置时间后才签执行 Key，不能只凭 `/tag/new` 的成功回执放行。显式周期正额度 Tag 路径已通过开发测试；不限额 Tag/Organization 的持续记账、首次设限和后续重置仍需联合复验。

目标是已消费 60 后首次设额度 100 仍保留消费 60，Java 不汇总历史回填。部门/员工 REMOVE 恢复自身 null 并保留周期和消费，企业不允许 REMOVE；目标版本各层 null/缓存行为逐项验收。创建初始化、后续实体更新及已有无周期对象迁移详见[企业预算设计第 4 节](litellm-enterprise-budget-design-history-20261030.md#4-主体创建周期与额度更新)。

跨周期在途预占和迟到费用按 LiteLLM 原生处理，允许旧周期请求的迟到费用进入新周期计数；统计请求时间与预算更新周期可能不同。Java 保留请求时组织/Tag 快照，不重新分摊周期或补建旧周期余额，随官方修复升级复测，不承诺修复日期。

### 5.3.2 Java 补发部门额度缓存失效通知

缓存适配按目标版本和实体分别核验。1.106.0 的 Tag 管理源码已有 `evict_and_broadcast`；部门预算通过 `/tag/update` 使用原生广播，不直接修改 Budget 后假定实体缓存已同步。Organization/User/Tag 在多 worker 下的实际生效和故障路径仍须验收，必要时 Java 只补原生失效通知，不写 counters/spend。

旧 1.104.2 `/team/update` 的补测协议保留为历史证据：coordination Redis 通道 `litellm_proxy.auth_cache_invalidation`，消息 `{"cache_key":"team_id:<受信ID>"}`，namespace 只加通道前缀。这不能直接当作 Tag/Organization 的缓存键，也不能证明目标版本仍有相同缺口。完整旧报告见[缓存实测](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-auth-cache-refresh-validation-20261014/REPORT.md)。

额度写入与缓存同步状态分开；写入未知先核对，通知失败只恢复原通知，不重发推理。Pub/Sub 无全 worker ACK，页面重读、PUBLISH 返回值和固定等待均不构成全部生效证明；未确认新额度的实例由入口隔离并复测恢复。禁止用 `/cache/delete`/`flushall` 清模型响应缓存来代替预算鉴权缓存刷新。详细合同见[企业预算设计 4.3](litellm-enterprise-budget-design-history-20261030.md#43-缓存与生效状态)。

### 5.3.3 业务执行与原生 turn 的对应关系（2026-10-19 确认）

客户端只有登录后的原工作台，普通聊天和 Goal 是两种执行方式，不是个人/企业客户端模式。`generation` 是后台的业务执行单元，由 Main 和业务后台编排；LiteLLM 对每次实际模型请求核验 Key、授权和预算，不决定聊天轮次如何映射业务记录。

| 操作 | generation | 原生记录与凭据 |
| --- | --- | --- |
| 用户发起一次普通聊天执行 | 新建一个 | 一个原生 turn；工具续接、压缩产生的模型请求仍属于此执行 |
| 当前 turn 内追加输入（steer） | 沿用当前值 | 必须指向原 thread/turn；不重新准备或领取 Key |
| 启动一次连续 Goal 执行 | 新建一个，整个连续执行共用 | 自动 turn 分别保留实际编号和历史；不因自动开始下一 turn 创建 generation 或换 Key |
| Goal 已暂停、完成或终止后，由用户明确开始下一次执行 | 在原执行核清并闭合后新建 | 保留原 task/thread 与累计限制；不重开或覆盖旧 generation |
| attach、刷新、历史读取或未知结果查询 | 不新建 | 只重连、回放或 GET 原操作，不隐式启动 Goal |

准备意图增加可选、参与摘要和签名的 `executionMode: "GOAL"`；省略保持原普通聊天规范字节和单 turn 限制，不能在执行中把已签名的普通准备改成 Goal。首次请求仍原子激活原 generation/binding/task，首次 turn 与任务版本增量保持不可变。目标中，后续 Goal turn 的首个实际模型请求经 Main 自动签名后，在最终准入事务中登记其激活；当前账号/必要会话、Key/租约期限和累计调用限制定向核对，模型访问由 LiteLLM 原生执行，不再逐请求重算组织授权。它不发行新预算、Key 或任务版本，也不解除早前 UNKNOWN。

Main 在启用 Goal 前安装事件/审批监听器，并通过原生 `thread/settings/update` 写入本次已授权模型和执行策略。原生运行时负责自动推进，Main 不循环伪造 `turn/start`。中间 `turn/completed` 只记录本次执行必要的实际 turn 关联和状态，不关闭业务流或 generation；Goal 不再 active、最后实际 turn 已结束且影响闭合的业务操作核清后，才上报一次终态并申请一次闭合。不为此收集全部原生历史或要求收齐 `goalSnapshots`。闭合可指向已登记的最后 Goal turn，首次激活记录不改写。失败、退出、撤权、到期、当前来源冲突或实际资源不可用时保留原状态和未决事实，不能通过新 generation 掩盖旧结果。

自动 turn 的输入可能是原生 Goal 内部续推上下文，不一定包含 `userMessage`；其归属取自本次已签名 GOAL 执行、实际观察和原请求登记，不能把任意无用户消息的历史当作已授权 Goal。普通聊天仍由原输入/turn 意图关联核对，不为确认输入重读全部历史。`goalContinuation: true` 和 V2 快照保留旧记录的解释用途，不再作为新执行必须收齐的历史证明。取消累计 64 turn、完整旧快照及追加数组上限对整个会话轮数的绑定；单次读取、活动窗口和实际存储资源保护保留，任务调用/时长/失败限额不变。具体迁移见 [T01 4.5.30](litellm-a04-t01-contract-checklist-history-20261030.md#4530-聊天历史验证简化与恢复位置核对)。

当前固定原生版本已在原工作台验证[新聊天启动 Goal](../../management/testing/results/workbench-native-goal-ui-20261019.json)和[已有聊天启动 Goal](../../management/testing/results/workbench-native-goal-existing-ui-20261019.json)：Goal 的两个真实 turn、三次模型请求共用一个 generation 与一次凭据交付，闭合后可继续普通聊天，刷新不新增执行。另有真实 PG 的后续 turn 激活、撤权、未决请求阻断、普通执行隔离与 V082 迁移验证；范围及全量回归中的既有 Git 测试失败见[验证汇总](../../management/testing/results/litellm-goal-generation-20261019.json)。界面的授权/网关/上游使用明确本机夹具，不代表生产 LiteLLM 全链或长任务续期验收。

### 5.4 五分钟 Key 与长任务

下述 V020–V030 及测试报告记录旧分阶段实现。PF03/PF04 将任务激活、候选采用与旧 Key 业务撤权迁入最终准入，确认阶段只保存证明，不再随后独立领取发送许可；原生撤权/缓存生效按 PF02 单独确认。已有采用、清理及未知恢复功能不可因合并而遗漏，旧记录不改写。

凭据生命周期与 turn/generation 划分分开管理。同一次连续执行在原 Key、租约、正常会话与授权范围均有效时复用当前凭据；开始下一自动 turn 或收到 steer 不是轮换理由。普通聊天的新 generation 仍按现有准备/交付合同取得其绑定凭据，不能借用旧执行已消费的交付。

租约续期和新 Key 申请独立。仅当有效期或授权策略要求时，才可在同一业务执行内走明确的续租/换 Key 流程；Main 须通过公开协议确认新 Key 实际采用后再撤旧 Key，不启用付费 auto_rotate，也不延长同一 Key。Main 已接运行中首次自动续租/换 Key，候选交付成功后按当前凭据与不可变业务上限的最短期限关闭；旧记录没有业务上限来源时仍按原期限停止。不逐 turn 重签发，不以创建新 generation 代替续期，实际企业同次透明采用仍待验证。长于当前 Key/租约期限的连续执行与并发换 Key 仍属 G01 待验收范围；短时多 turn 自动推进通过不能关闭该门禁。

同代次换 Key 的 Java 首次替换控制已分步接入：V020 留存原 Key 与首次候选关系；V021 将 Main 签名续租、候选准备和原回执同事务提交；V022 增加独立签发/一次领取，复用原生创建和加密 Redis 短期交付；V023 留存可信 post-auth 的实际候选认证与受限 hold。准备、领取、发现和查询均不授予业务发送，原 ISSUE/CLAIM 的 adoptionState=UNCONFIRMED 是动作快照。各阶段合同见 [T01 2.13](litellm-a04-t01-contract-checklist-history-20261030.md#213-同代次首次换-key-内部准备)、[2.14](litellm-a04-t01-contract-checklist-history-20261030.md#214-main-签名续租与首次候选准备)、[2.15](litellm-a04-t01-contract-checklist-history-20261030.md#215-独立签名的候选签发与一次领取)和 [2.16](litellm-a04-t01-contract-checklist-history-20261030.md#216-实际原生认证与候选受限暂扣)。

V024 复用原实际请求的 Main 确认签名，在 Java 同一 PG 事务保存不可变首次候选采用、激活实际 turn 并撤销旧 Key 新请求权限；随后仍须取得原一次发送许可。并发只采用一次，晚期撤权或提交失败整体回滚。旧已发送请求保留原收尾，新 Key 后续请求不依赖旧 Key 存活或删除；原准备、generation 首次激活事实、任务版本和累计限额不改写。原生删除在事务外由既有显式核对确认，PENDING 不代表已删除，详见 [T01 2.17](litellm-a04-t01-contract-checklist-history-20261030.md#217-main-签名采用与旧-key-业务撤权)及[采用报告](../../management/testing/results/litellm-native-key-adoption-20261023.json)。原 V001–V023 不变。本轮仅实际 PG/Redis 与明确原生 API/登录夹具，不是 Electron/真实 LiteLLM 换 Key 联验。

V025 已将轮换 Key 接入现有独立签名清理入口：Java/PG 从本人已接受的 ISSUE/CLAIM 原回执确定精确目标，允许业务失权后或新合法会话清理；撤权/回执/审计先原子提交，再在事务外调用原生删除。无删除确认保持 PENDING，GET 不重试；采用事实与旧已发送请求保留，见 [T01 2.18](litellm-a04-t01-contract-checklist-history-20261030.md#218-轮换-key-的签名清理)及[清理报告](../../management/testing/results/litellm-native-key-cleanup-20261023.json)。原 V001–V024 不变，仅有隔离夹具证据。

Main 已补续租、独立 ISSUE/CLAIM 和原操作 GET 的签名客户端，先保存冻结意图，丢响应仅查原号，材料沿用受限字节消费者并清零。当前只是 Main 类与明确 HTTP/会话夹具验证，见 [T01 2.19](litellm-a04-t01-contract-checklist-history-20261030.md#219-main-轮换签名客户端)及[报告](../../management/testing/results/litellm-native-main-replacement-client-20261023.json)。续租、ISSUE/CLAIM 的原子持久日志现已接入 ThreadOwnerStore：冻结原意图和回执，领取先记 CONSUMING 再记 CONSUMED，未知/失败不可重领，普通任务保存保留并发进展。新动作需原已确认 ACTIVE turn，停止/终态只保留迟到原回执，不重写原准备或 turn；见 [T01 2.20](litellm-a04-t01-contract-checklist-history-20261030.md#220-main-轮换持久日志)与[日志报告](../../management/testing/results/litellm-native-main-rotation-journal-20261023.json)。日志不等于自动轮换或原生采用。私有通道已补同执行候选的 RAM 替换：校验接受续租、精确 CLAIM/CONSUMING 及原归属，更新完整材料后清零旧副本，受原创建授权上限约束；原执行者仍可关闭通道。下一次 helper 读取候选不证明已有 bearer 缓存切换，见 [T01 2.21](litellm-a04-t01-contract-checklist-history-20261030.md#221-main-候选私有通道交付)与[通道报告](../../management/testing/results/litellm-native-main-candidate-channel-20261023.json)。Main 现已接首次自动交接、有效期限/hold 与结束清理发起，详见 [T01 2.23](litellm-a04-t01-contract-checklist-history-20261030.md#223-main-自动候选交接与运行期限)。真实同次缓存采用/撤旧、多次链和自动清理收敛仍未完成，G01/G02 保持开放。

候选 auth.command 路径还须核对 app-server 的 bearer 缓存、刷新与 401 恢复：默认刷新间隔为 300 秒，`refresh_interval_ms=0` 只关闭主动刷新，不能当成每次请求重新取 Key。依据为[配置类型](../../codex/codex-rs/protocol/src/config_types.rs)和[命令调用/缓存实现](../../codex/codex-rs/login/src/auth/external_bearer.rs)。先建立受信 bootstrap，再分别证明首次、轮换、重启和并发上下文的真实采用；缺任一所需证据不放行长任务。

当前本机合成探测还确认：关闭普通 request/stream 重试后，同一真实 turn 的 401 仍会触发命令刷新及第二次模型 HTTP POST；持续 401 在这次刷新后失败。默认缓存与 refresh_interval_ms=0 在实测短窗口内跨 turn 复用原 Key，短周期配置能在下一请求采用新 Key。这里的实际计数来自合成 Responses 服务，未验证真实网关的一次发送边界；不得以探测通过关闭 X01/X03、G01 或正式企业预算门禁。

V026 补租约推进的待发送保护：V026 在原企业/AI 控制锁内拒绝推进仍有未过期 HELD/CONFIRMED 请求的租约序列，Java 签名入口将 BINDING_LEASE_REQUEST_PENDING 固定为原 REJECTED 回执，直接 SQL 续租也受守卫约束。原请求、Key、任务版本和累计用量不改写；请求取得一次发送权后，可用新的独立意图续租，原拒绝号仅查询且签名不可重放。已发送请求可继续收尾，过期/取消请求不阻塞，撤销不等待。该保护只约束续租，已接受续租下的候选 ISSUE/CLAIM 不被旧待发送请求阻塞。 原生 Key 五分钟时限与撤权规则不变。最终按不同用例去重为 8 项单元与 86 项集成通过，含 21 项完整迁移、9 项租约及签名续租/候选采用回归；并非一次整套通过。第二轮 86 项集成中 84 项通过，2 项新增夹具错误地要求串行签发/领取后的旧 10 秒请求仍可发送；第三轮仅修测试，分别在原新窗口内核对每种动作不被待发请求阻塞，两项复测通过，697 份生产 class 哈希完全相同。首轮另保留 1 项过期确认错误预期抛异常，最终按原 EXPIRED/禁止发送合同核对，生产期限不变。 见 [T01 2.22](litellm-a04-t01-contract-checklist-history-20261030.md#222-续租与待发送请求的事务保护)及[续租事务报告](../../management/testing/results/litellm-native-renewal-pending-hold-20261023.json)。这仍不是 Main 自动轮换或实际缓存采用，G01/G02 开放。

Main 已接同一执行内的首次自动续租、独立 ISSUE/CLAIM 和私有通道候选交接；先持久 CONSUMING、交付成功后持久 CONSUMED，再更新有效凭据计时。原准备、代次、任务版本和累计限额不重建，原任务/会话/证明的业务期限不可延长。hold 监听保留旧请求归属并接纳精确新候选；旧 CLAIM 的 REVOKED/到期观察不误停已安装的新候选。结束时撤回本机候选并发起精确 ISSUE 清理，丢回执只查原操作，PENDING 不作已删除。 生产 auth.command 已采用公开配置 refresh_interval_ms=1000；默认及 0 的历史缓存探测事实不变。本轮生产 Main/store 的自动交接使用明确 Java/原生回调夹具；固定真实 Codex 二进制另有本机合成模型/命令认证探测，不能拼作同次整链。Electron/Main→Java/PG/Redis→LiteLLM 的自动轮换、实际采用与撤旧竞态、多次候选链、重启/注销后的自动清理重试及通用清理 worker 仍未完成，L09/G01/G02/L23 保持开放。供应商调用与费用增量为零，原累计 CNY1.00 上限不重置。 见[自动交接报告](../../management/testing/results/litellm-native-main-auto-renewal-20261023.json)。

### 5.5 禁用、取消与恢复

Java 先提交业务拒绝/撤销，Main 原生 interrupt、Provider 取消及 Key 清理分别收敛。30 秒未获所需停止事实显示 UNKNOWN/失败，不凭断开流认定停止或无费用。Main 重启/attach 查询并回放原记录，不自动创建 turn。

继续原 task 需永久 owner、当前正常会话、合格实例、已核清旧执行、真实 owner thread、累计限额与版本 CAS；新 generation 不重写历史。REUSE/CLEAN 均不得借另一任务 thread。业务恢复不重置 LiteLLM 共享 Organization/Tag/User 消费，也不重新创建预算主体清零。

恢复的目标合同以[新 ADR](../adr/2026-10-27-litellm-resume-without-full-history-validation.md)为准：Main 复用最近已接受闭合的最后实际 turn/结果及任务版本，使用现有原生 API 有界读取末尾元数据；异常追加、回退、缺失、非预期活跃状态或恢复配置不符时拒绝本次恢复。读取失败不撤销既有闭合，不自动重发。账号/任务归属、模型/工作区/审批/sandbox 与当前执行/未决操作是各自模块的独立控制，不能随全量历史比对一起删除。更早已闭合条目变化、旧快照缺失或原生历史存在后续分页，不单独阻断准备、Key 交付、恢复或当前执行闭合。

### 5.6 全部模型入口

新建/终态续聊、steer、排队 follow-up、提交信息等辅助推理、工具续接、自动压缩、持续 Goal 自动 turn 都须列入 Main/app-server 请求矩阵，使用同一受管资格及 LiteLLM 链。attach/历史读取只回放本人历史。核心入口不支持时明确协议缺口，不静默禁用日常能力以通过验收。

Git 提交信息生成按[计划 L11 最小接线方案](litellm-a04-implementation-plan-history-20261030.md#l11-最小接线方案2026-10-27-已实施本机验收通过)接入：默认复用受管任务和可恢复的持久原生线程（`ephemeral:false`），临时业务用途与原生线程类型分开。普通聊天列表按业务用途过滤，保留真实归属、结果查询和收尾；不新增推理客户端或第二套准入/恢复机制。此方案为待实现设计，不表示已移除现有提前拒绝。

## 6 费用来源与状态

费用计算及预算余额由 LiteLLM 持有。Java 只接受经过服务身份认证、关联原生请求/部署的回调或管理查询，保存原生 usage/response_cost/spend 来源与配置版本；不相信客户端金额，不从正文重新提取 token 计算费用。

`KNOWN/UNKNOWN/CONFLICT` 表示投影证据完整性；未知不填 0，重复事件幂等，冲突隔离，迟到事件只补来源投影。原生 spend 是按配置价格计算的网关费用记录，不冒充 Provider 发票/最终扣款。首期只接入以人民币结算的国内模型，所有适用成本字段、预算、消费和统计均使用人民币数值；Java/React 对外币种固定 CNY，单位显示“元”。LiteLLM 内部字段/内置目录可能沿用 USD 命名，这不意味着人民币会自动生效：必须核对人民币自定义定价实际被采用，不能只改页面符号或混用内置美元缺省费项。首期不提供美元池、多币种预算、汇率换算或冻结汇率；历史外币/旧来源按原值保留，不重新贴人民币标签。

金额计算精度和预占执行采用 LiteLLM 原生能力，不要求 Java 复刻旧 PRICE_V1 舍入或人工差额分录。请求失败、取消/断流及预占租约到期后的释放由 LiteLLM 决定，取消不保证立即释放，也不证明 Provider 没收费；不为业务 UNKNOWN 建立永久金额占用。业务执行/停止、费用来源和原生占用状态分别显示。原请求核对、一次性 dispatch、未知凭据写入和资源删除依赖继续保留，不能因预算释放自动解除这些业务 UNKNOWN。企业及任意祖先部门额度按[企业预算设计](litellm-enterprise-budget-design-history-20261030.md)使用 Organization + 全祖先 Tags 原生联合约束，D02-GAP-01 跟踪接入和验收，不再跟踪 Java 全层金额事务实现。

## 7 正文、统计与保留

A11 后续合同保留：最终请求/响应字节由交付边界可靠保存；失败/超限停止继续交付，完整性、归档及期限独立记录。本期不建设此保存链、不开放 A11 正文/下载，也不以尚未建设的正文容量或保存状态阻断普通模型请求。原有授权、预算及执行保护仍适用，SSE 失败/取消不可伪造成功。认证头、Provider 配置、保存后秘密不进入页面或审计。

正文仅企业管理员读取，每次校验范围/期限；不主动上传本地文件或全量本机历史。后续事件与正文可靠保存独立于原生费用更新，不能宣称同一跨库事务。本期只读原生日志的安全元信息，正文由 Java 裁剪；没有完整来源或水位时显示不可核对，不建设新队列/重放补齐。

费用统计优先查询 LiteLLM 原生 spend/回调，Java 仅按受信业务快照过滤与关联，标明币种、来源、水位、延迟及未知。逻辑 request、上游 attempt、真实重试分开；调岗不转移历史。保留、导出限制与下载验权沿原产品合同，未具相应原生查询/保留证据不报全绿。

预算只读原生当前周期，历史日期只筛选用量。历史预算快照与人工费用核对工单已从当前设计、数据模型/API 和任务删除，不设独立快照或工单存储，也不用历史消费重建预算账。待核对只是原请求/操作的来源缺口筛选，只查看关联、查询原业务结果和刷新来源；业务 UNKNOWN 仍按原来源核对，不因金额释放而重发。A11 可靠正文链和模型调用可信事件采集保留本节及原产品设计，延后开发，不计本期验收。本管理端员工整体 User.spend 仅企业管理员可见，部门管理员返回 null+NOT_AUTHORIZED，额度/周期/限制解释独立验权；部门人员统计取当前授权与发生时组织快照的交集，无法证明范围则拒绝，不通过拆分原生计数器补页面。详细字段和验收见[管理前端设计](litellm-management-frontend-design-history-20261030.md)。

## 8 接口边界

### 8.1 公共约定

现有 `/enterprise/ai` Web DTO/命令/版本/预览/202/查询恢复继续复用；202 只表示受理。真实 LiteLLM 写在业务 PG 事务外，经受控工作者或秘密专用写入口执行；不存在 Java 与 LiteLLM DB 的分布式提交承诺。

### 8.2 Web 与 Java

Provider/模型/价格表单经 Java 权限与白名单映射到原生 credentials/model API；grants/default/业务启停由 Java 执行。价格页展示原生成本配置来源及缺口，不发布 PRICE_V1 自研结算器。预算页映射原生当前周期对象/config；费用核对仅查看已有证据、查询原结果和刷新来源，不新增人工备注/证据/结案写接口，取消原 Java 金额重算/余额调整的目标接口。详细路径、DTO 和验收见 [详细设计](litellm-a04-detailed-design-history-20261030.md)。

现有 A04 路径仍只允许正常 Web 企业管理员。新增 overview/usage/effective budget 的读取按部门已授权范围单独逐路径授权，不能放宽 `/enterprise/ai/*` 通配；祖先/兄弟部门越权的额度、消费及筛选项不泄漏。trace/content/执行 Key/导出/写入/来源核对仍仅企业管理员。新接口版本、六列字段来源和权限见[管理前端设计](litellm-management-frontend-design-history-20261030.md#3-公共-api权限与状态)，均未据本次文档实现。

### 8.3 Main 与 Java

沿已实现的 Desktop login/reset/change/logout、instances、目录、tasks/generations/lease、原 ISSUE/CLAIM/cleanup/operation 的固定签名与 audience 合同。Renderer 只看脱敏业务状态，Key 与原配置仅由 Main 持有。登记、领取、查询均不授推理；未知动作只查原 ID。

### 8.4 网关内部服务

内部服务身份/mTLS 与 Web/Desktop 认证分离。目标内部协议分为最小请求登记、Main 证明提交、一次最终原子业务准入、轻量执行检查和原请求收尾/查询；移除独立发送领取 RPC。业务限额/发送占用保留，原生模型权限和预算由 LiteLLM 执行。旧协议及未决记录需显式版本化迁移，UNKNOWN 只读核对、不重新授发送。正文和新可靠采集继续延后，费用优先受控查询，不提供 Java 余额/金额预留接口。接口版本与验收见 [T01](litellm-a04-t01-contract-checklist-history-20261030.md)。

### 8.5 IPC 与错误

shared/schema/preload/Main 白名单与本机 owner 检查继续适用。返回 `VERSION_CONFLICT/RESULT_UNKNOWN/MODEL_RESELECT_REQUIRED/REQUIREMENT_GAP/DEPENDENCY_UNAVAILABLE` 等稳定脱敏错误；原生预算拒绝映射业务提示并保留来源，不在 Java 再扣账。未测能力不能返回成功或零费用。

## 9 后台页面

A04 保留模型目录/Provider/授权页签，展示业务配置、原生同步、服务可用性及有效授权。原生 UI 限运维诊断，不能成为第二写入口。A05/A01/A03 使用原生费用/预算来源的受权投影；A09/A10 保留任务/撤销事实；A11 正文/下载与其 A14 保存配置留后续，本期隐藏相关入口；A14 其余接入/恢复配置按原合同。

固定目标 LiteLLM 前端/API 与当前工作树的[覆盖清单](litellm-management-frontend-design-history-20261030.md#2-页面功能与数据覆盖清单)区分真实业务存储、已设计、必补、首期不开放与待实测。当前 A04 配置 CRUD 不代表原生采用；检查/激活/设默认仍受阻，A03 仍 NOT_INTEGRATED，首页仍为 RuoYi 介绍页，A01/A05/A09/A11 完整真实链未交付。原设计已有 token、延迟/TTFT/趋势，不重新归为“没有设计”。

页面统一标来源、已采集水位、延迟及缺失字段。POST `/tag/info` 不返回 Tag 自身 spend，Budget 无 spend；部门当前周期消费暂缺可靠查询来源。全部在途预占也无已确认完整管理查询，预占/准确可用金额留 null，不以日汇总或额度减 spend 冒充。原生 spend 不等于供应商实扣，原生日志默认零也不证明已知零。字段映射与验收统一见[管理前端设计第 4–9 节](litellm-management-frontend-design-history-20261030.md#4-a04-字段映射)。

## 10 可靠性、迁移与恢复

Java 必要业务状态不可核对即拒绝最终准入；原生模型限制同步/缓存生效未确认时不签发或采用受影响新 Key，旧 Key 不能确认阻断时按经验证的网关拒绝或入口隔离处理。LiteLLM DB/预算缓存故障继续 fail closed，不能旁路。不能退回每次重算 D01 来代替未完成的原生同步闭环。业务准入与原生预算各自记录故障和恢复，不凭 Java 查询修改 spend。

确定性 deployment ID/credential name/Key 关联用于原操作核对；查询到资源存在只证明存在，不能仅凭掩码查询确认未知秘密值已正确写入。需核对同一原意图/已受信配置证据，无法证明保持 UNKNOWN。部分副本采用失败则候选不切，旧已确认业务版本保留。

当前分支只提供原生专用新安装：通用 V001–V008 加冻结 V009，DDL 前拒绝不兼容旧 AI 库。旧计价、秘密卷和配置包生产代码已删除，不提供导入/双写/回放兼容；旧证据从 Git 历史追溯。真实旧凭据/账本/容器的处置和既有部署升级需独立安排，开发脚本不自动删除数据或运行资源；不回写历史报告。

备份覆盖 LiteLLM DB、加密盐、企业业务来源与审计、必要 Redis 配置及原未决操作。恢复期间拒绝新调用，先核对原生 Key/预算/spend 与业务 binding、清到期正文，再开放；不把两个库恢复点不一致当零费用。本期容量实测原生预算锁/Redis 与业务授权 hooks，A11 正文 IO 和新事件采集的容量/恢复验收延后；不保留“Java 全局预算锁吞吐”作为新设计指标。

## 11 实施顺序与验收

先做 T08 原生模型/凭据 API 与 X01 原生预算/费用的最小真实互操作，再接 X03 真实配置采用/turn/binding/dispatch；T09/X02 诊断、T10 激活恢复、T11 原生资源退役、T12 页面、T13 全链按依赖完成。已有 M1 及历史分段结果保留，但与新目标对应的用例重新验收。完整任务与退出条件见 [实施计划](litellm-a04-implementation-plan-history-20261030.md)。

验收使用固定目标镜像、真实 PG/Redis/API；企业能力的正式验收使用有效授权与原版授权检查，开发 mock 结果单列。覆盖写后重载失败、响应丢失、Organization/User/全祖先 Tags 联合预算末笔竞争、未知成本、缓存失败、流断开/取消/迟到费用、重启与恢复；真实 Electron/native thread 证明桌面采用及全入口绑定。Node 中生产 Main 互操作不能替代 Electron，mock/旧报告不能替代当前正向链。

## 12 未关闭项与技术取舍

### 12.1 必须保留的资格缺口

| 编号 | 当前未关闭项 | 关闭条件 |
| --- | --- | --- |
| G01 | 活动 turn 五分钟新 Key 采用 | 锁定原生协议覆盖长工具、压缩、并发与旧 Key 到期；不改 app-server |
| G02 | 全入口、真实 turn 绑定与首请求竞态 | 真实 Electron/app-server 请求矩阵及一次 dispatch 上游计数 |
| G03 | 独立设备/进程资格来源（后续，不计首期门禁） | 首期采用 TRUSTED_MAIN_V1；后续独立来源真实核验，持有证明和测试证书不冒充独立证明 |
| G04 | 受限付费验收的真实收费与累计费用控制 | 官方价格及实际 Provider 证据，核对输入/输出/额外费项以遵守原累计 CNY 1.00 上限；这是付费验收约束，不要求 Java 为所有产品请求实现保守估算，非最终账单明确标记 |
| G05 | 快速停止与原生停止范围 | 原失败/未验证场景在当前代码真实复验，不因改计费职责关闭 |
| G06 | 本期原生预算/Key 与业务记录的跨库恢复、未知状态；正文/采集容量延后 | 本期实测原生数据所有权的恢复/故障；后续另验正文/事件链，不因延期部分阻塞本期 |
| G07 | 1.106.0 + enterprise 0.1.76 的 API/hooks/费用/预算及授权兼容 | 固定目标组合回归，企业能力用有效授权验收；开发 mock、旧 OSS 报告与接口 HTTP 200 均不足以证明完整资格 |

### 12.2 选择与代价

采用原生预算/费用和 DB 模型管理减少重复实现；代价是原产品规则与原生语义必须明确对照。Java 本期保留薄业务授权及可核验来源关联；正文与可信事件链后续仍有独立恢复合同，不能承诺跨库原子性。原生 DB 重载也不自动提供多副本同时生效。

<a id="123-开源版与产品规则差异"></a>

### 12.3 原生能力与产品规则差异

2026-10-14 用户已确认以下五项调整，作为本接入方案的当前实施规则，替代旧 D02 中相应的多币种/冻结汇率、旧周期迟到费用归属、永久 UNKNOWN 金额占用、普遍保守费用上界及首次后设预算回填要求。调整是产品选择，不能把原生行为写成满足旧保证，也不把隔离验证写成 Java 代码迁移完成。

| 编号 | 状态与已确认规则 | Java 职责、证据及剩余边界 |
| --- | --- | --- |
| D02-GAP-01 | **企业版方案已选定，接入与验收未完成**：Organization + 全部祖先/主部门 Tags + User 原生联合约束 | Java 配置稳定主体、周期和受信 Key 标签；LiteLLM 负责共享预占/费用更新，不要求旧 Java/PG 同事务金额预留或承诺实际费用零超额。开发测试已覆盖企业拒绝、多 Tag 防覆盖及两节点共享父 Tag 并发；许可、全层联合、周期/缓存和真实 Desktop 仍按[EB01–EB06](litellm-enterprise-budget-design-history-20261030.md#8-证据与完成条件)验收 |
| D02-GAP-02 | **已决定采用原生语义**：Asia/Shanghai 自然月配置；跨周期在途预占/迟到费用随 LiteLLM 处理，接受可能扣减新周期预算 | Java 保留业务请求归属及原生来源投影，不重分摊旧周期消费；原生时区/月度重置已有隔离证据，迟到行为见[原生验证](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-oss-validation-20261014/REPORT.md)，官方修复后复测 |
| D02-GAP-03 | **币种范围已决定**：首期仅国内人民币结算模型，成本、预算和展示统一 CNY；删除多币种和冻结汇率要求 | 通过原生自定义价格配置并核对人民币费项，不能只改 USD 显示文字。金额精度采用原生计算；完整有效成本版本/目录身份及历史价格冻结仍按 2.3 节单独验收，人民币真实 Provider 计价未由模拟测试证明 |
| D02-GAP-04 | **已决定采用原生失败/租约规则**：不要求 UNKNOWN 永久占用金额 | LiteLLM 处理失败、取消/断流、TTL 和费用更新；Java 不增加 reservation 或人工释放。业务执行 UNKNOWN、来源未知、凭据/资源未决继续独立核对，失败释放不等于供应商未收费 |
| D02-GAP-05 | **规则保持，企业版新增主体待复验**：创建时建立自然月周期，以后仅改额度；可选主体暂不限额 | 旧 User/Team 周期及通知证据保留；新 Organization/Tag 用显式 Budget 初始化并先核对未来重置时间，正额度 Tag 首笔保留已测。不限额 Tag/Organization 持续记账、首次设限/REMOVE、缓存及跨月按 EB04 复验；Java 不回填、不清消费，已有无周期对象迁移另验 |
| D02-GAP-06 | **已决定采用原生估算**：请求前估算/预算预占和请求后原生费用更新，不承诺所有费用的保守上界或绝不超额 | Java 不再开发第二套费用估算器；收费模型启用前核对完整价格配置，未知成本不当免费。原生估算可能偏低，产品接受该边界；已授权付费验收的累计 CNY 1.00 上限和独立运行资格门禁仍保留，不因产品侧采用估算自动开放测试 |

五项决定继续执行，不再要求 Java 补齐相应旧算法。本次新增企业版预算方案，替代此前仅 OSS 的能力前提；新目标为固定 core 1.106.0 + enterprise 0.1.76，尚未升级部署。人民币价格采用、缓存故障、已有对象迁移、历史成本冻结及企业/祖先额度的接入逐项验收；开发授权 mock 的测试不代表官方许可激活或全部 D02、真实 Desktop 全链通过。

## 13 本次文档交付范围

本次在 docs/specs 增加企业预算专项设计，并同步架构、详细设计、接口映射、T01 与实施计划：企业用 Organization，部门及全部祖先用 Tags，员工用 User，Java 只做业务映射与适配。原五项产品决定保持，旧 ADR/实施记录/报告原文保留。只更新设计，未实现 Java 适配或迁移，未修改源码、数据库、部署或累计费用；正式授权环境及真实 Desktop 全链仍待验收。

管理前端接续补充[页面覆盖与字段合同](litellm-management-frontend-design-history-20261030.md)，并修正[交互规格](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/docs/product/v1.0/interaction-spec.md)和 management/AGENTS 的旧 OSS/Java 金额执行表述。本文及这批设计完成不表示产品实施 Goal 或任何待验收能力完成；本轮只做当前代码/固定源码静态核对与文档修改。

## 历史实施接续（保留原文，不作为新方案通过依据）

以下记录对应变更前的实现和当时验收范围。涉及 Java 计价/金额账本、秘密卷、配置包及容器协调的内容仅供历史追溯，不表示当前提供旧库升级或旧合同执行；当前目标以本文上方原生方案为准。原签名、业务身份及操作结果的核对规则不能由新基线决定改写。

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


### 2026-10-16：原请求暂扣的 PG 内部存储组件（未接生产入口）

V049 与 `GatewayRequestHoldStore` 已实现 metadata-only 持久暂扣、Ed25519 原范围确认、PG 时钟最多 10 秒且不超来源期限、不可重开的单次发送占用，以及原结果/UNKNOWN 查询。`Claim.maySend` 只由成功提交占用的该次调用临时返回；GET、已持久 SEND_CLAIMED、超时或丢回应不能恢复许可。上游传输结束与业务成功、费用结算、真实 turn 关闭分别处理。组件不创建金额账本、旧 Java 费用预留或 A11 正文。

原身份使用 binding + 可信逻辑请求 ID；该 ID 必须由后续受信控制实现独立分配和核验，不能直接使用请求摘要、thread ID、客户端标签或未经核验的网关随机编号。摘要绑定原 ID 的完整请求内容，原 ID 的 turn/内容不可更换；独立调用即便内容相同也可持有不同 ID。生产关联和跨语言摘要合同仍待冻结。

当前只有内部存储组件，没有 Spring bean、HTTP 路由、Main 或 LiteLLM hook 接线；缺少 Authority 时拒绝观察/确认/发送。测试中的正向资格、逻辑 ID 和真实 turn 激活回调为明确内部夹具；没有新增资格发行源，也未解除 V036 的 PREPARED 激活保护。下一步实现受信逻辑请求来源、版本化真实 turn 激活与公开 Main 签名操作，再连接网关和原生请求；不能以内部存储通过替代生产一次上游发送验收。结果见 [PG 暂扣阶段报告](../../management/testing/results/litellm-native-request-hold-store-20261016.json)。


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

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](../../management/testing/results/litellm-native-authentication-hook-20261016.json)。


### 2026-10-16 原生认证终止至 Java/PG 联合验证

固定 core 1.106.0 / enterprise 0.1.76 镜像中的实际原生 Key，已覆盖删除、过期、封禁后的 Responses 认证失败，并通过项目 Python 回调、物理 mTLS、Java 入口和实际 PostgreSQL 取得原任务/generation 的不可变拒绝回执。数据库拒绝写入回滚时，调用仍中断且没有持久回执；移除注入故障后的显式新请求才写入成功。调用者直接提交已知 Key 摘要无法选中原任务。实际镜像清单及五个策略模块摘要逐例核验。

业务、运行端、价格准备和 Java 侧 Key 映射仍为明确内部夹具；原生 Key 由实际原生管理 API 创建。该结果不代表 Java 真实 Key 签发/交付、独立运行端资格、正常首请求确认/发送、Main/native 完整链或正式企业 CNY 预算验收。生产正常推理继续默认拒绝。Codex core/app-server、参考源码与企业授权检查未改；付费推理累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。命令、回归结果、失败记录与清理结果见[联合验证报告](../../management/testing/results/litellm-native-authentication-mtls-20261016.json)。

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


### 2026-10-17：纯文本代次业务闭合服务端合同

新增 `DESKTOP_GENERATION_CLOSURE_V1`：Main 在原生已知终态和原连接活动核对之后，可用原注册业务密钥签署闭合意图。签名绑定 task/generation/expectedVersion、原 preparation/lifecycle 操作、执行实例、原生 thread/turn/result 及 `MAIN_NATIVE_TEXT_ACTIVITY_V1` 的计数和摘要；挑战 60 秒、一次消费、原意图不可改写。此签名仍仅代表 TRUSTED_MAIN_V1 业务控制，runtimeQualified=false、processGeneration=null，独立设备/进程证明继续延期。

服务端同时核验当前正常账户/session/authVersion、原业务实例密钥和永久任务所有者；原准备、已接受 NATIVE_TERMINAL 生命周期回执、实际 Key 发起及原交付领取；成功结果还必须有原真实 turn 激活和实际发送记录。无激活的 FAILED/INTERRUPTED 仅可在交付已领取、没有实际发送的原准备上闭合；此前 Java 联验中 credential=ISSUING、无激活的完成夹具不能晋升为成功闭合。待确认、已确认未发送、发送占有或 UNKNOWN 均阻断闭合；当前代次 legacy 请求、其他代次未闭合计时也会阻断。工具、副作用或不完整活动没有本合同的 Main 证据来源，不能用空数据库工具列表代替。

接受时，在同一 PG 事务中保存不可变回执、冻结原 OPEN 计时、关闭原代次和 task、按 expectedVersion 增一并记录审计。计时先冻结，避免旧代次跟踪将其改为 UNKNOWN；提交时延迟约束重新核验原来源、未决操作和完整闭合效果。审计失败、提交前撤权或缺少任一效果全部回滚。CLOSED 的 opened_at/closed_at/闭合操作不可改写，UNKNOWN 不可折扣、补填关闭或重新打开。

已知业务拒绝也保存不可变 REJECTED 回执；迟到发送结果不会改写旧拒绝。签名重放不重复生效，GET 原操作只读恢复元数据；本人新正常会话可读旧回执，不能获得旧凭据、新发送权或下一代次。Provider 停止和费用结算仍为 UNKNOWN。累计调用、失败、未决逻辑结果和费用占用均不重置；只把有完整闭合来源的计时固定到 PG 原回执时间。

当前交付为 Java/PG 服务端合同和真实数据库验证，Main 尚未签署/提交闭合，也尚未开放下一代次。接下来接入 Main journal 和只读恢复，再实现显式用户输入触发的新代次及跨代次累计限额。完整受限 Key 正向 Main/Java/原生/LiteLLM 同次调用、工作区/附件/工具审批、AT-PIPE/AT-BUNDLE 和有效授权下固定版本 CNY 预算仍未验收。认证异常中断、不改 Codex core/app-server/rollout-trace、不改授权校验、不自建金额账本，A11 继续延期。

来源、夹具范围、回归及资源回收见 [服务端闭合验证报告](../../management/testing/results/litellm-native-generation-closure-20261017.json)。


### 2026-10-17：Main 原终态到业务闭合回执

Main 已接入 `DESKTOP_GENERATION_CLOSURE_V1`。仅原始实时终态上报路径，在原终态和 `MAIN_NATIVE_TEXT_ACTIVITY_V1` 已原子落盘、原 NATIVE_TERMINAL 生命周期回执已接受后，读取原任务当前版本，以相同原 session/业务执行实例保留唯一闭合意图，再取得挑战并签名。READY 只允许原准备版本，RUNNING 只允许原准备版本加一；模型撤权不被当成新的模型准入或闭合授权来源。服务端继续核验真实 Key、交付、激活、发送和未决操作，不由 Main 推导服务端成功。

加密 owner journal 每代至多一个不可变闭合意图；签名前必须持久保存。签名 POST 不重复，丢回执或业务拒绝只 GET 原操作。重新打开、刷新或新正常会话可查原元数据，但不会创建闭合意图、重签、重开 turn 或新建代次；通过 GET 补回生命周期回执也不会自动签署闭合。原活动、准备、终态、会话与操作命名空间均交叉校验，旧 owner 更新不能擦除后来原子保存的意图/回执。已知拒绝不能因迟到事实被覆盖。

Renderer 只接收闭合状态、关闭时间和仍为 UNKNOWN 的上游停止/费用状态。原生结果和任务结束分别显示：CLOSED 才显示本代计时已停止，待确认及拒绝均不宣称计时结束。不回传完整活动证据、签名、业务密钥、session 或原始协议。

验证区分两条边界：真实 Electron/Main/固定原生进程到显式本地闭合权威夹具，验证原活动、签名、丢回执、原 GET、UI 与刷新不重复执行；真实 Main 到 Java/PG，原推理仍采用夹具凭据，服务端必须保存 `CLOSURE_SOURCE_UNAVAILABLE` 拒绝并保持原计时 OPEN、task READY、generation PREPARED，不把夹具晋升为成功闭合。真实受限业务 Key 的同次 Main/Java/原生/LiteLLM 成功全链及正式企业 CNY 验收仍待完成。

后续为用户显式输入的新代次、跨代次累计限制，及工作区/附件/工具审批与发布门禁。首期 TRUSTED_MAIN_V1、runtimeQualified=false、processGeneration=null、独立证明/系统服务延期、认证异常中断且不改 Codex core、授权校验和金额账本边界不变。证据见 [Main 闭合接入报告](../../management/testing/results/litellm-native-main-closure-20261017.json)。

### 2026-10-17：同一任务后续代次的服务端准备合同

V058 扩展原 `DESKTOP_GENERATION_CREATE_V1`：首代保持 `resumeFromGeneration=null`；后续代次要求当前任务 CLOSED、原指针指向签名中的上一代、所有先前代次均有原 ACCEPTED 闭合回执和 CLOSED 计时，且没有冲突的未决发送。当前阶段只接受 REUSE 原未污染纯文本 thread；CLEAN 及工作区/工具上下文恢复仍待实现。原 taskId、永久员工归属、冻结限额及历史证据不变；准备下一代不会复用旧凭据、租约或真实 turn。

每次后续准备重新核验当前正常会话、登记业务实例、组织及模型/价格授权。事务将任务版本加一，创建下一连续代次、新 binding/lease/credential 意图，并在原不可变准备回执中保存上一代 `predecessorClosureOperationId`。并发请求只有一个能推进原指针；签名消费、准备及审计一起提交。原 POST 丢回执只查原 operation；GET、刷新及登录恢复均不自动执行。Main 校验回执代次必须为签名中的上一代加一，并要求后续回执含原闭合关联。

所有代次共享最初冻结的调用、连续失败/未核清调用及时长限制。已闭合计时固定到原闭合回执时刻，当前代继续计时；旧 UNKNOWN 逻辑结果仍保守计入失败/未核清额度，不能由传输结束或本轮文本完成清零。数据库提交约束保留前代链、当前权限和完整准备来源；旧 turn 不能跨代复用，旧 CLOSED 历史和限额不可重开或重置。

**本阶段完成服务端准备与 Main 签名回执合同，员工界面和 Main 的显式后续输入编排尚未接通。** 数据库用例中的 Key、定价及原生活动来源为明确夹具，不能算真实受限业务 Key 的同次 Main/Java/原生/LiteLLM 成功链。工作区/附件/工具审批、AT-PIPE/AT-BUNDLE、正式企业授权及 CNY 预算验收继续开放。首期 TRUSTED_MAIN_V1、runtimeQualified=false、processGeneration=null、独立证明/系统服务延期、认证异常中断、不改 Codex core 与授权校验的边界不变。证据及未完成项见 [后续代次准备验证报告](../../management/testing/results/litellm-native-generation-continuation-20261017.json)。

### 2026-10-17 增量：Main 多轮原记录

同一永久 owner 可追加 Main 私有 `chatContinuations`。每次明确追问预留独立 request/prepare/ISSUE/CLAIM/turn 编号，并固定前一工作流、连续 generation、原 ACCEPTED 闭合编号及闭合后的 task version；缺失、拒绝或未知闭合不能追加。同一 Main store 的并发追加仅一项成功；同编号同内容只读取原记录，异内容拒绝。原 task/thread、初始工作流与创建配置不改写，旧控制快照不能删除后续输入或配置。

后续 bootstrap 意图与配置分两步原子保存，绑定该次追问及当前会话/实例；原生同 thread 的 service/gateway/Provider 地址须与原创建配置一致。准备、凭据及 turn 按各自工作流关联，后续 PREPARED 回执必须匹配原签名的前代、版本和闭合编号，每轮 binding/credential/delivery/lease 标识独立。turn 校验选择本轮配置的 authVersion，不能回退到第一轮。任务停止关联实际工作流，已停止任务不接受新追问。

本增量是多轮持久化和校验前置，**生产 TaskService 后续轮次编排、全新原生缓存/通道及同 thread resume、完整历史活动核对、员工追问入口仍未接通**。这些 Main 私有存储入口不授执行权限，不会自行读取 bootstrap、签名、领取 Key 或创建 turn；读回、刷新与重启也不推进执行。单元夹具的第二、第三轮记录不算原生多轮或真实企业全链验收。首期 TRUSTED_MAIN_V1、独立证明延期、认证异常中断、不修改 Codex core/授权检查和原累计 CNY1.00 上限保持。见 [本轮验证记录](../../management/testing/results/litellm-native-chat-continuation-owner-20261017.json)。

### 2026-10-17 增量：原生纯文本活动的 Main 私有历史基线

原生终态采集现在同步产生 `MAIN_NATIVE_TEXT_SNAPSHOT_V1`，只含原 V1 活动回执、完整条目编号/类型及排序后的实际观察条目列表，不保存提问、回答正文或凭据。schema 重算原 `MAIN_NATIVE_TEXT_ACTIVITY_V1` 摘要并核对计数、唯一编号、输入条目及观察子集。Execution 将快照与同一真实终态的活动回执一起写入加密 owner journal；后续状态不能删除或改写快照。旧终态可继续只读，但禁止事后补写观察列表来伪造历史基线。

新增 Main 私有历史校验器：调用者须从永久 owner 的原 ACCEPTED 闭合链选择准确快照；校验器本身不授执行权。它读取原 thread 的前后 idle 元数据、完整升序历史与空后台活动，严格比较每轮 turn/result 和条目编号、类型、顺序，拒绝额外/缺失轮次、重复编号、工具、compaction、partial/itemsView、分页游标、未知背景活动或失效上下文。最多验证 64 轮，后续实时采集最多带 63 轮原快照；容量不足拒绝，不截断历史。该基线覆盖活动身份和类型，不声称验证消息正文完整性、Provider 停止或费用结算。

本阶段完成快照的实际单轮采集/持久化及历史校验基础，仍未接入生产同 thread resume、独立新凭据缓存/进程、Main 后续编排与员工追问。两轮历史校验目前是明确单元夹具，真实 Electron/原生回归仍为单轮、后端和 TLS 网关/Provider 为本地夹具。首期 TRUSTED_MAIN_V1、独立证明延期、认证异常中断、Codex core/授权检查保持。见 [验证记录](../../management/testing/results/litellm-native-text-history-20261017.json)。

### 2026-10-17 增量：新凭据缓存恢复原 thread

Main 私有 native host 新增显式 resume 入口：新 bootstrap 只提供本轮业务授权和全新凭据通道，目录与配置始终取原始不可变布局。先验证本轮配置、同任务/企业/用户/网关以及完整原快照，再串行等待读取、关闭旧原生进程/缓存和同布局冷读连接，仅发一次 typed `thread/resume`。实际 thread/settings 回执与恢复后完整历史全部核对通过，才返回新的 recipient；失效、未知回执、历史不符或并发冲突不能自动重试，原尝试保留 tombstone。每个缓存只允许一次 turn 尝试，认证异常仍中断。

固定原生恢复时自动选择原私有工作目录为 `local` 环境；恢复检查精确要求该环境及唯一同目录 workspace root，拒绝其他 ID/cwd/root 或额外字段。实际 turn 仍显式传空 environments、never 审批及只读/无网络 sandbox，终态按原空环境规则核对。没有发布新的工具或扩大工作区能力。原 source 可过期，但仅作布局，不能代替当前授权。

已用生产 Main native host/helper 和固定原生二进制实际完成同一 thread 三轮，覆盖旧进程仍在的恢复，以及 registry 重启后冷读再显式恢复；每轮不同测试 Key/cache，原回答历史进入后续请求，旧进程和冷读连接均退出。业务授权、闭合链选择和 HTTPS Provider 是明确本地夹具；本结果不等于员工 IPC/UI、Main TaskService、Java/PG、真实 LiteLLM 业务 Key 或企业预算全链验收。调用者仍须从永久 owner 的 ACCEPTED 闭合链选取全部原快照。首期 TRUSTED_MAIN_V1、独立证明延期、不改 Codex core 和企业授权检查保持。见 [验证记录](../../management/testing/results/litellm-native-thread-resume-20261017.json)。

### 2026-10-17 增量：Main 按轮次编排显式续聊

TaskService 新增 Main 私有 `continueNativeChat`：新输入明确指定上一 workflow，只有永久 owner 中连续、唯一且已 ACCEPTED 的原闭合链与原始终态快照齐全时，才原子追加新 workflow。任务、thread、原创建配置和已闭合历史不变；每轮分别使用自己的 bootstrap、准备、ISSUE、CLAIM 和 turn 操作。新配置恢复同一原 thread，逐轮校验当前任务 CLOSED/版本、会话、权限、模型和凭据，不能沿用第一轮的准备或 recipient。

重复原输入只返回该轮原元数据；文本/前驱变化、过时前驱、并发分叉、缺快照、未确认闭合和未知 bootstrap/resume 均不能自动推进。停止须指向当前轮次，关闭永久任务下全部轮次的凭据接收者和原生缓存；保留实际已知终态。列表投影当前轮，按 requestId 查看仍返回所选原轮。

追加前预检各有界 journal 数组和 64 轮历史容量；4MiB 索引上限继续在每次保存时执行，计数预检不等于未来字节空间预留。生产 Main/identity/catalog/journal/host/helper 与固定原生进程已完成三轮同次联验，每轮不同夹具 Key、真实暂扣及 Main 签名，原回答进入后续请求，未知的生命周期/闭合 POST 回执仅原 GET 恢复。业务权威和 Provider 是明确本地网络夹具，codec 不是 OS 加密；真实 Electron safeStorage/单轮界面另做回归。员工追问 IPC/UI、真实 Java/LiteLLM 受限业务 Key 和正式 CNY 验收仍未完成。见 [验证报告](../../management/testing/results/litellm-native-chat-taskservice-20261017.json)。

### 2026-10-17 增量：员工显式追问与多轮只读回放

在上一阶段 Main 私有多轮编排上，员工入口新增严格 `enterprise-chat:continue` 与 `enterprise-chat:history` 白名单。追问仅提交新的业务 requestId、明确的上一 workflow 与原输入，不接受模型、Key、原生配置或控制证明。Main 返回本轮持久 reservation 后即可响应 IPC，实际推理由原 TaskService 继续；回执不确定时只查原编号，不重发或换 ID。历史接口经当前身份/owner 校验，只按永久任务中原追加顺序返回最多 64 轮安全元数据，必要时只 GET 原生命周期/闭合回执。

界面复用现有输入、TranscriptController 和消息渲染单元展示各轮；上一轮实际终态、CLOSED 回执且无 STOP/未决提交时，才开放用户明确输入下一轮。完整业务准入仍由 Main/服务端复核。刷新、列表、恢复及卸载不会创建或停止 turn；历史正文仅回放 Main 原 RAM journal，不可用时如实标明，无空正文伪造或新增 A11 持久正文链。所选历史与恢复正文均绑定原 task/workflow/实际 turn，失权清除所有轮次及草稿。

新增真实 Electron/原生三轮界面联验，含明确夹具模拟追问 admission 回包丢失、三轮正文展示和刷新/恢复零新副作用。业务权威/Provider 仍是本地网络夹具；不替代真实 Java/PG/LiteLLM 受限业务 Key、正式 CNY 或发布门禁。见 [阶段报告](../../management/testing/results/litellm-native-chat-followup-20261017.json)。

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


## 2026-10-17：原生在途请求受任务累计时长限制

原生业务 Authority 从原任务冻结限额、当前 OPEN 计时和全部已闭合代次的 PG 原时长计算稳定截止，写入既有 hold owner；与原权限期限取较早值。网关在实际 ASGI 生命周期绑定该截止，领取发送许可后不能延长；到期取消 Router/Provider HTTP 并终止后续输出。原暂扣确认期限和最终发送业务重验保持，未知发送不重试、不释放调用占用、不自动闭合代次。实现与验证范围见 [本轮记录](../../management/testing/results/litellm-native-active-deadline-20261017.json)。

该增量约束已有 text-only 原生请求；不等于完整 A08 运行控制、真实工具/附件执行、无 HTTP 期间主动任务终止、Provider 计算停止或费用结清。四组剩余目标和生产资格 0/8 保持，仍缺正式实例/worker 来源和有效授权下受限 Key/CNY 预算验收。TRUSTED_MAIN_V1、独立客户端证明与 A11 延期、认证异常中断及不改 Codex core 的边界不变；无生产部署、迁移、Git 暂存/提交或付费调用，累计 0 次/CNY0.00，原 CNY1.00 上限保持。


## 2026-10-18：诊断请求原生费用日志只读核对

固定 LiteLLM 版本的公开 `GET /spend/logs/v2` 支持日期窗口、`api_key`、`request_id`、`model_id` 和 `model_group` 同时筛选；`request_id` 在该版本匹配原生 `request_id` 或 `litellm_call_id`。管理适配器现按原诊断 Key 到期时间构造有界 UTC 窗口，并用原 Key 指纹、部署 UUID、路由及调用 ID 精确读取最多一条。返回后要求原生 `request_id` 精确等于查询号，再核对其余身份、分页唯一性、原生金额类型与非负值、时间及可见的诊断主体字段；客户端可设置的 `litellm_call_id` 即使匹配查询号也不能代替原生请求身份。当前受管 `/responses` 请求的包装层在进入固定 core 前，将客户端 `x-litellm-call-id` 全部覆盖为本请求生成、随后用于 Java 暂扣请求的 `logicalRequestId`；该调用号因此可作为本受管入口的候选关联线索，但仍需原生回执、费用行及诊断占用逐项核对，不能直接授予检查资格。管理适配器另支持用已独立确认的此 UUID 查询原生费用日志：要求返回行的 `litellm_call_id` 精确相等，并继续核对 Key 指纹、部署、路由、分页及时间；保留不同的原生 `request_id` 与币种未核验状态。没有同次可信调用占用时不得使用此查询结果形成诊断报告。缺行只表示本次观察未找到，重复或漂移返回未知。查询仅使用管理服务的 HTTPS 连接，不签发 Key、不发送模型调用。

管理员可对已有诊断调用占用显式执行 `POST /enterprise/ai/native-model-checks/{operationId}/calls/{caseId}/spend:refresh`，须携带 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`。服务先读取原操作并核对原 Key ACK、占用的调用 UUID、Key 指纹及序号，然后用固定管理连接查询原生日志；网络返回后重新核对同一管理员会话和原操作。结果仅为本次即时 `PRESENT`、`MISSING` 或 `UNKNOWN` 读数，展示原生请求号与币种未核验的原始金额，不写入检查报告或结算。独立 Main/Gateway 调用确认权尚未接入占用日志时，此入口不会制造调用占用，因此无法单凭该入口完成 T09/X02 验收。

`spend` 保留为 `rawSpend`，`currencyEvidence=UNVERIFIED`。该日志没有独立币种证明，也不代表 Provider 发票或最终结算。当前 `MODEL_CHECK` 生产调用入口仍未接完整 Main/client/app-server 套件、可信调用回执和有效 CNY 来源；不能据此把诊断检查、模型激活或费用标为通过。企业授权尚未配置，继续推进无需授权的开发；正式受限 Key 和企业 CNY 预算验收待授权后按原门禁进行。

同一约束也适用于 `/key/list` 的诊断 Key 累计 `spend`：管理投影使用 `rawAmount` 与 `currencyEvidence=UNVERIFIED`，页面显示原生数值和观察时间，不加人民币符号。原定 `maxBudgetCny` 是本地诊断上限意图，不能把未经验证的消费读数自动贴为人民币。

原生进程入口的固定管理读取白名单现包含 `GET /spend/logs/v2`；须先匹配当前进程的私有管理主 Key，随后仍走 LiteLLM 原生认证。普通业务 Key、旧 `/spend/logs`、内部 `/spend/logs/ui`、写方法和路径别名继续拒绝；停流后可按原管理权限只读核账。这个入口变更只使精确读接口可达，不创建检查结果或费用结算证明。

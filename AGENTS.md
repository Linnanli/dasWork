# Agent Rules

## 协作偏好

- 使用简洁、易懂的中文，避免不必要的术语。
- 仅当歧义会改变交付目标、对外行为或授权范围，且无法从现有上下文确定时询问；普通实现细节自行判断并继续。

## 实现与收口

- **交付边界**：开始时简述本次任务的交付结果和验收条件；小改动无需单独制定计划。目标明确后，自主完成实现、必要验证和本次改动引起的问题修复，直到验收条件满足。与目标无关的优化另行记录，不扩大范围。
- **职责归属**：优先复用依赖的原生能力和项目已有实现；每条业务规则明确一个权威负责层。校验围绕信任边界和关键状态提交安排，同一操作内复用已验证的不可变事实；可能并发变化的状态仍在关键提交处核对。
- **复杂度约束**：新增跨层接口、持久化状态、数据库表、后台任务或重复校验时，说明必要性、现有机制的不足及能否通过合并、复用或删除解决。评审关注新增和消除的复杂度；普通局部实现无需逐项说明或审批。
- **代码质量**：同时评审正确性、性能和可维护性，检查重复查询、过大锁范围、多布尔参数控制多套流程和异常被统一吞掉等问题。错误保留脱敏分类、失败检查点及必要关联信息；兼容分支明确适用范围和退出条件。
- **进度与文档**：按已接通的功能、用户仍不能完成的操作、当前阻碍和下一步报告进度；测试及报告数量只作为证据，不凭感觉估算完成百分比。当前状态保持唯一明确结论，历史记录标明日期和范围，避免与当前结论混排。

## 项目定位与职责

本仓库是以 Codex app server 为执行基座的 Electron 协作应用。Main 通过项目自有、AI-free 的 `@daswork/codex-app-server-client` 持有 app-server 连接。

- `desktop-app/src/renderer/`：界面；只调用 preload 暴露的业务 API。
- `desktop-app/src/preload/`、`shared/`：白名单桥接、共享类型、schema 和 IPC 合约。
- `desktop-app/src/main/`：app-server 生命周期、业务编排、本机能力和安全边界。`appTools/` 管理宿主工具；`primaryRuntime/` 管理受控工具依赖；`bundledPlugins/` 管理内置插件。
- `desktop-app/vendors/codex-app-server-client/`：transport、共享连接、协议、事件标准化和动态工具分发。
- Codex app server 负责模型推理、thread/turn、sandbox、审批与工具协议。Primary Runtime 只提供宿主工具依赖和 bundled plugins，不能被当作 Codex app-server、模型 provider 或 Renderer 通用文件系统入口。

**禁止修改 `codex/codex-rs/app-server/` 的代码。**

## 架构边界

- 禁止在桌面聊天推理路径中绕过 Codex app server 直接调用 OpenAI-compatible API、Responses API、第三方 SDK、`fetch` 模型接口或新建独立 LLM client；不内置 AI SDK provider 兼容包，也不重新引入桌面侧 provider compatibility layer。
- Renderer 仅通过受控表单接收并提交用户输入的凭据；已保存凭据的解密和模型请求配置由 Main 管理，不向 Renderer 回传已保存的 API Key、敏感 provider headers 或完整运行配置。
- 原生运行时的协议状态、共享连接、`initialize`、version probe 与 server request routing 由 Main 和 AI-free client 共同拥有。
- Renderer 不能直接使用 Node/Electron、原始 app-server RPC、Native Pipe path、Primary Runtime root/下载源或宿主工具 schema。MCP 配置通过 preload 白名单管理：Main 校验提交内容并返回脱敏信息；Renderer 不直接执行 MCP 命令、访问原始配置文件或读取已保存凭据。新增桌面能力必须经过 preload 白名单、shared schema 和 Main handler。
- app-server 生成协议的唯一所有者是 `desktop-app/vendors/codex-app-server-client/src/protocol/app-server-protocol/`；Main 不维护第二份手写协议模型。
- 原生 `dynamicTools` 与 MCP/Native Pipe 的 `tools/list`、`tools/call`、`tools/cancel` 必须来自同一个 `DynamicAppToolRegistry`；Native Pipe/MCP 兼容链失败时应关闭该能力并保留原生聊天/工具链，不能隐式切换成另一套实现。
- 当前 TypeScript Native Pipe/MCP bridge 只算工程兼容实现；在 OS 级 peer identity、generation/ancestry 校验和 bundle provenance 独立审查完成前，它仍受 `AT-PIPE-*`、`AT-BUNDLE-01` 公开发布门禁约束。不得把路径权限或随机端点名当成完整认证。
- 涉及 `thread/start`、`thread/resume`、`turn/start`、approval、sandbox、cwd、MCP、dynamic tools、elicitation 或 recovery 的改动，优先确认应落在 AI-free client、Main runtime、Main appTools/primaryRuntime 还是 Renderer；由于本仓库禁止修改 app-server，若协议不支持所需能力，应先暴露并讨论边界，而不是在桌面端伪造语义。
- 工具或 Runtime 降级不得拖垮普通聊天。`codex-chat:attach` 只重连现有 run 并重放 journal，不创建新 turn。
- **内置 Skill 跟随定义其工具用法的组件发布。** 面向桌面功能的 Skill 放在 `desktop-app/resources/bundled-plugins/` 下的所属插件中。需要与 Primary Runtime 工具版本同步的 Skill 放在 `primary-runtime/skills/`，随工具一起升级和回退，例如 `officecli`。
- 原生 `dynamicTools` 在创建 thread 时按工具快照发布，恢复时不重新发布；已发布工具的实际可用性和 Runtime 依赖仍在调用时检查。MCP/Pipe 列表由同一注册表按查询上下文生成。`item/tool/call` 属于宿主工具调用，不进入审批分支。

## 按需查阅

只阅读当前任务相关的章节，无需在每次修改前通读文档。

| 任务 | 参考 |
| --- | --- |
| 分层定位、聊天/模型/工具排障、验证命令 | [开发链路与验证参考](docs/agent-development-guide.md) |
| app-server 协议、thread/turn、恢复 | [官方接口说明](docs/codex-app-server-official-notes.md)、[原生运行时 ADR](docs/adr/2026-09-03-codex-native-app-server-runtime.md) |
| App Tools、Primary Runtime、内置插件 | [Runtime ADR](docs/adr/2026-09-06-daswork-app-tools-primary-runtime-parity.md) |
| 本地 IPC、MCP/Native Pipe、安全或发布 | [IPC 安全 ADR](docs/adr/2026-09-07-app-tools-authenticated-local-ipc.md)、[Bridge 协议](docs/specs/daswork-app-tools-bridge-protocol.md) |
| 管理端 RuoYi-Vue-Plus 后端、React 页面及配套接口开发 | [管理项目边界](management/AGENTS.md)、[ruoyi-plus-ai-coding 技能](.agents/skills/ruoyi-plus-ai-coding/SKILL.md) |
| Java 管理端与 LiteLLM 网关业务流程 | [总体架构](docs/架构图/总体架构.md)、[管理配置](docs/架构图/管理配置流程.md)、[桌面会话与推理](docs/架构图/桌面会话与推理流程.md)、[预算与用量查询](docs/架构图/预算与用量查询流程.md) |

assistant-ui 组件接口不明确时，可使用可用的 assistant-ui MCP 获取文档和示例。

## 验证与完成

- 日常代码修改先运行覆盖改动行为的检查，再按影响范围补充类型检查、lint 或集成验证；无需每次运行完整基线。
- Desktop 跨模块、协议或发布相关代码修改运行完整基线：`npm --prefix desktop-app run lint`、`npm --prefix desktop-app run typecheck`、`npm --prefix desktop-app test`。AI-free client 改动运行 `npm --prefix desktop-app/vendors/codex-app-server-client run qa`。
- 协议、聊天或宿主工具链路改动，按[验证参考](docs/agent-development-guide.md#排障与验证)补充对应合约与端到端检查；发布仍需满足相关门禁。
- 检查失败后先缩小范围、定位原因，修复本次改动引起的问题并重跑受影响的检查，避免盲目重复整链测试。验收条件和必要检查满足后收口，仅在新改动、失败或未解决疑点出现时扩大或重复验证。
- 纯文档改动检查内容、链接和差异，无需运行应用测试。完成时说明改动、验证结果及未验证项。

## 参考项目分析

涉及 `reference-projects/` 下的 Electron 解包项目时，先读取并遵循 [reference-electron-analysis 技能](.agents/skills/reference-electron-analysis/SKILL.md)。索引校验、有界查询、原文件证据和新版本解包流程统一由该技能维护，不直接读取大 bundle。人工说明见[参考项目分析文档](docs/reference-electron-analysis.md)。

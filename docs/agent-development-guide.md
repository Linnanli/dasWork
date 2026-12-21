# 开发链路与验证参考

本文保存从根 AGENTS.md 移出的分层职责、数据流、排障与验证说明。修改相关链路或排障时查阅对应章节；一般任务无需通读。项目约束以 [AGENTS.md](../AGENTS.md) 为入口。

## 分层职责

- `desktop-app/src/renderer/`：React、assistant-ui、AI SDK UI runtime；负责聊天、模型与模式选择、审批、项目/会话列表和右侧工作区。Renderer 只能调用 preload 提供的业务 API。
- `desktop-app/src/preload/`：`contextBridge` 安全桥；统一暴露 `window.desktopApp`，其下按 `codex`、`chat`、`projects`、`conversations`、`followUps`、`composerContext`、`plugins`、`git`、`workspace` 等命名空间提供白名单 API。普通请求使用 `ipcRenderer.invoke`，聊天启动/重连使用 `ipcRenderer.postMessage` 与 `MessagePort`。
- `desktop-app/src/shared/`：Renderer、Preload、Main 共用的业务类型、Zod schema 与 IPC channel contract；不承载任意 app-server JSON-RPC 透传。
- `desktop-app/src/main/`：Electron Main；负责窗口和 IPC 校验、共享 app-server 连接、唯一 `initialize`/版本探测、thread/turn 与恢复、流式 journal/重连、模型目录与敏感 provider 配置、审批、项目/会话、follow-up、插件、本地 Git 和右侧工作区能力。
- `desktop-app/src/main/auth/`：账户登录、改密、退出及加密会话存储；`models/`：后台授权模型目录与选择校验；`taskExecution/`：企业执行准备、永久归属、受限凭据交付、私有连接资源与历史访问。原 `main/enterprise/` 已按这些职责拆分；现有存储路径和后台协议中的企业标识继续兼容。
- 登录后的唯一入口为 `LoginGate → App`；工作台输入、文件与审批能力以当前任务和工作区上下文为准。`TaskService.prepareNativeRun` 准备 Main 内部 `NativeRunContext`，由 `NativeCodexRunDriver` 统一执行聊天、Goal 和 Git 临时生成；已删除 `WorkbenchTaskRunDriver` 及企业侧重复执行循环、流缓存。旧 V1/V2 记录保留原归属和读取规则；原生闭合证据不能解释为上游停止或费用结算。
- `desktop-app/src/main/appTools/`：Main-owned 的宿主工具能力层。`DynamicAppToolRegistry` 是唯一工具真相源，分别投影为新 thread 的原生 `dynamicTools` 和 `daswork_app` MCP/Native Pipe 兼容入口；两条入口必须复用同一 handler。
- `desktop-app/src/main/primaryRuntime/`：Primary Runtime 的发现、诊断、可信安装、更新/修复、原子激活和依赖路径输出。本机、产品和 app-server 开关决定 `load_workspace_dependencies` 的发布，工具调用时验证当前 Runtime。
- `desktop-app/src/main/bundledPlugins/` 与 `desktop-app/resources/bundled-plugins/`：读取、校验并协调应用自带及 Primary Runtime 自带的 plugin marketplace；通过 app-server 的插件目录能力安装/升级/启用内部插件。
- `desktop-app/vendors/codex-app-server-client/`：项目自有、AI-free 的 app-server transport、共享连接、协议类型、各业务 client、中性事件 normalizer 和 dynamic tool dispatcher；生成的 app-server TypeScript 协议只在这里维护。它不是 Codex CLI 附带的 JavaScript 库。
- `codex/codex-rs/app-server/`：Codex 执行基座；负责 thread/turn 生命周期、cwd、sandbox、审批、MCP、工具调用、elicitation、模型 provider 配置和最终 LLM 请求。
- 企业桌面由 Main 的 [ModelCatalogService](../desktop-app/src/main/models/ModelCatalogService.ts) 获取当前账户获准使用的模型。模型目录不含可复用凭据；会话 Key 和运行配置留在 Main 的私有执行链路，不回传 Renderer。

## 核心数据流

- 应用启动：Main 创建 `PrimaryRuntimeService` 与 `DesktopHostCapabilityRuntime`，启动 App Tools bridge、协调 bundled plugins，再创建共享 `CodexAppServerConnection`/`HostCodexConnection`、history/context clients 和 `CodexChatRuntimeService`。工具或 Runtime 降级不得拖垮普通聊天。
- 模型列表：`window.desktopApp.codex.listModels()` → preload `codex:list-models` → Main `CodexChatRuntimeService.listModels()` → 授权目录服务 → 管理端 `GET /desktop/ai/models`。会话失效或目录不可用时不回退本地；企业桌面拒绝本地添加模型。服务类中未注入授权目录时的 `model/list` 和本地模型分支不是产品入口。
- 聊天流：assistant-ui → `ElectronIpcChatTransport` → preload `codex-chat:start` + `MessagePort` → Main 校验与运行时 → `NativeCodexRunDriver` → `HostCodexConnection` → AI-free client → stdio JSON-RPC → Codex app-server。企业运行配置让 app-server 经网关调用获准模型，不由 Renderer 或 Main 直接发起推理。中性事件经 `CodexRunEventNormalizer` 和 `CodexUiMessageAdapter` 转为 `UIMessageChunk`，由 Main journal 经 MessagePort 返回；`codex-chat:attach` 只重连现有 run 和重放 journal，不创建新 turn。
- 企业接入：聊天流在原生驱动前必须经过 `TaskService.prepareNativeRun`，核对账号、授权模型和原归属，准备原私有连接；驱动取得真实 thread 身份后先持久化并安装原共享 Key，再允许模型执行。准备失败不能切到缺少企业边界的驱动。
- Stop：Runtime 向原 session 提交停止意图；原生驱动在固定连接 generation 上对确切 thread/turn 发送一次 `turn/interrupt`，保留终态观察。ID 迟到时等待原 ID；10 秒仍无法确认则保留 UNKNOWN，不重发。可信终态和原生尾部闭合检查共同决定 CLOSED；Stop 意图独立保存，不能覆盖自然完成。历史和停止核对均按账号定位原目录，刷新和冷启动只读。
- 审批流：app-server 发出 command、file change、tool user input、permission 或 MCP elicitation server request -> `NativeCodexRunDriver` 穷举路由 -> `CodexChatRuntimeService`/`CodexApprovalBroker`（内部用 `ApprovalCoordinator` 保留上下文）-> Main 推送 `codex:approval-request` -> Renderer 审批面板 -> `codex:respond-approval` -> broker resolve -> app-server。`item/tool/call` 属于宿主动态工具调用，不得混进审批分支。
- 宿主工具流：Main 在新 thread 创建前取得不可变 capability snapshot -> `thread/start.dynamicTools` -> app-server `item/tool/call` -> `DynamicAppToolRegistry` -> 具体桌面 handler -> app-server。恢复已有 thread 不重新发布 `dynamicTools`；原生工具声明的更新需创建新 thread，已发布工具的实际可用性和 Runtime 依赖仍在调用时检查。MCP/Pipe 的工具列表按查询上下文生成。`daswork_app` MCP/Native Pipe 是同一注册表的兼容投影，不是原生工具主链的依赖或第二个工具真相源。
- app-server 启动：默认从应用进程的 `PATH` 执行 `codex app-server --listen stdio://`；`CODEX_APP_SERVER_BIN` 只用于测试替身。

## 排障与验证

模型列表为空或原模型不可用时，先查正常登录会话、管理端授权目录返回值及当前选择是否仍有效；不要通过编辑 `local-models.json` 绕过后台授权。能选模型但发送无回复时，再查 `codex-chat:start`、Main 的 schema 校验、`TaskService.prepareNativeRun` 的凭据就绪状态、原生连接初始化及 thread/turn 事件。已运行任务的界面重连走 `codex-chat:attach`，查原 run 的 journal 和 MessagePort，不重发模型请求。

如果 app-server 反复记录 `stream connection failed`，而网关没有对应的推理请求，先核对推理入口的 TLS 证书。源码开发版从 `desktop-app/.env` 读取 `DASWORK_ENTERPRISE_INFERENCE_BASE_URL`，进程环境变量优先。该值需与服务端 `ENTERPRISE_NATIVE_INFERENCE_BASE_URL` 完全一致，包含端口和 `/v1`，默认值见[客户端环境变量示例](../desktop-app/.env.example)。修改后重启客户端。

推理地址由管理端下发。仅当该地址是匹配的本机 HTTPS 回环地址时，开发版 Main 才会把本仓库的 `deployments/daswork/.local/tls/ca.crt` 通过 `CODEX_CA_CERTIFICATE` 传给执行推理的 app-server。可在该会话的 `codex_http_client::custom_ca` 日志中确认加载结果。打包版、未配置或地址不匹配时沿用系统信任。可在 `desktop-app/` 运行 `node scripts/verify-enterprise-session-task-service.mjs`，用临时证书和本地模拟上游验证对话及恢复。

遇到“桌面工具不可用”“Primary Runtime 未生效”“bundled plugin 缺失”时按能力链排查：Primary Runtime diagnose/active pointer -> bundled plugin descriptor 与 reconcile -> `DesktopHostCapabilityRuntime.snapshot()` -> 新 thread 的 `dynamicTools` 与 desktop thread config -> app-server `item/tool/call` -> `DynamicAppToolRegistry.dispatch()`。不要在恢复旧 thread 时期待工具目录热更新，也不要用 MCP/Pipe 兼容链代替原生 dynamic tools 证据。

账号技能、已安装本地插件或手动 MCP 在界面启用却未进入聊天时，检查 `WorkbenchCapabilities` 的当前账号投影、私有运行目录的插件绑定、`skills/extraRoots/set` 和线程配置。这里只提取能力相关字段，不复制模型 Provider 或完整配置；MCP 的空选项不能直接从 JSON `null` 传入 TOML。新业务执行刷新设置，同一连续 Goal 内保持本次能力快照。

按改动涉及的模块选择以下验证命令；无需每次全部运行。压力测试、真实服务和打包检查用于对应链路的变更或发布验证。运行前确认所需环境与外部访问条件，不将真实服务检查视为纯本地测试。

- AI-free client：`npm --prefix desktop-app/vendors/codex-app-server-client run qa`。
- Desktop 基线：`npm --prefix desktop-app run lint`、`npm --prefix desktop-app run typecheck`、`npm --prefix desktop-app test`。 默认 Vitest worker 上限为 2，真实 Git 项目继续串行文件执行；不放宽用例期限或自动重试。
- 原生运行时与协议边界：`npm --prefix desktop-app run verify:codex-native-runtime-boundaries`、`npm --prefix desktop-app run verify:codex-app-server-protocol-contract`、`npm --prefix desktop-app run verify:real-codex-app-server-contract`。
- App Tools / Primary Runtime / bundled plugins：`npm --prefix desktop-app run verify:bundled-plugins`、`npm --prefix desktop-app run verify:app-tools-release-gates`、`npm --prefix desktop-app run test:primary-runtime-real`、`npm --prefix desktop-app run test:primary-runtime:stress`、`npm --prefix desktop-app run smoke:packaged-app-tools`。
- 聊天、模型供应商或宿主工具全链路：`npm --prefix desktop-app run test:e2e -- --reporter=line`，并确保断言覆盖真实 Renderer -> IPC -> Main -> AI-free client -> Codex app server -> custom provider，以及需要时的 `item/tool/call` -> Main registry 路径。


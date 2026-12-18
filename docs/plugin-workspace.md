# 工作区与 Codex 插件接入

本页记录 2026-12-18 的实现和验收边界。交互参考 Codex 26.1007.30912。宿主界面沿用项目的 shadcn/ui、Radix UI、Lucide、Tailwind 和主题。插件 UI 使用原包提供的页面。

## 从安装到使用

1. 在左侧「插件」中选市场条目，或选「从本地目录安装」，指定含 `.codex-plugin/plugin.json` 的根目录。安装前核对来源、版本、程序、网络、凭据和钩子声明。确认后安装并启用。只有可信的本地程序才应获准运行，它们可能拥有系统用户的文件和网络权限。
2. 在详情中连接插件自己的 MCP 服务。登录通过系统浏览器打开，授权返回后重新检查服务归属和实际工具。重新授权会使旧页面失效。取消会停止客户端等待和任务续接，原生接口没有撤回已发出授权的操作，必要时在服务商处撤销。
3. 工作台按企业账号独立保存插件、设置和 MCP 授权。原生授权文件由 Main 保存在该账号的私有工作台中，对话通过原生凭据存储复用。禁止向页面和 Renderer 返回密钥。插件同时声明 App 和 MCP 时，独立服务可单独连接。仅支持 ChatGPT 连接的能力需要后续接入。
4. 本地安装使用副本。源目录改动后在详情点「从目录更新」并重选同名目录。取消保留旧版，更新会重新启用。支持管理 Git 市场，市场中公开 HTTPS 的 Git、仓库子目录及 npm 包先下载，再核对内容并确认。移除市场不会自动卸载其已安装的插件或钩子。需要停止执行时单独停用或卸载。
5. 在详情中可审阅钩子，信任只对原生记录的内容摘要生效。变更后需重新确认。模板仅显示当前身份可以取得的内容，受限应用会提示限制原因。

## 页面入口

| 用户操作 | 生效条件及结果 |
| --- | --- |
| 从对话使用卡片 | 工具结果带可解析的页面资源。可在消息内交互或在右侧展开，收回后复用同一文档。页面消息可填入草稿，发送前确认。上下文仅随当前对话后续请求提交。 |
| 从工作区「＋」或启动页打开 | 可用服务声明 `thread` 入口。主动打开时调用入口工具一次，恢复历史结果只读取原调用。 |
| 在左侧打开独立主页面 | 可用的 `global` 声明可附带快捷动作。没有可用声明的插件不会生成按钮。切到插件中心或独立主页面时保留同一对话中的浏览器、插件及未提交表单。 |
| 在插件详情打开设置 | 可使用 `settings` 页面，或按 `openai/settings` 声明读写表单。无对话时和全局页共享按需启动的只读临时线程，不发模型请求，也不写聊天记录。 |
| 从文件或产物预览选择「打开方式」 | `file` 入口按最长匹配后缀和用户偏好选择，可设为默认或切回内置查看器。默认偏好不代替访问授权。每次只为获准文件发放 `codex-resource://` 地址。支持只读或允许编辑、变更通知及版本冲突检测，冲突时重新打开后再编辑。沿用 40 MiB 预览限制。 |
| 在输入框搜索插件内容 | 选择声明了 `openai/mentions` 的只读搜索工具。在对话中可接受或拒绝可信来源的推荐，安装和必要授权成功后再续接。 |
| 点击 GitHub PR 链接 | 核验 Code Review 后，将 github.com 的 PR 链接和 `codex://review?pr=…` 转成插件参数。没有可用的专用入口时保留浏览器路径。普通网页继续由浏览器处理。 |

切换对话后按标签顺序、布局和原调用标识恢复。重启后若历史页面提示「恢复并打开」，需主动点击。不会重发原提问、重放原操作或自动重试结果未知的写入。关闭或重启后不保证保留未提交草稿。

在同一工作区切换标签时，已打开的本地文件和产物编辑器保留草稿。附件预览和定位跳转不会因此获得文件权限。

编辑、停用或删除 MCP 服务后，旧对话连接不能再打开该服务的页面。新配置要等对话用最新设置重新建立原生连接才会生效。缺少来源记录或服务已经被替换的历史结果仍可在对话中查看，无法恢复交互。若系统浏览器启动失败，同一服务需等原生授权完成或超时后才能重试。

## 开发边界

| 负责层 | 入口与职责 |
| --- | --- |
| 内置模块 | [静态列表](../desktop-app/src/renderer/src/modules/desktopModules.ts) 依次组合 Git 审阅、终端、浏览器、产物预览、文件管理和插件中心。增加内置功能时在模块目录声明面板、命令、快捷键、导航或生命周期，并把模块放在依赖之后。[组合规则](../desktop-app/src/renderer/src/modules/composeModules.ts) 在添加前检查冲突和依赖。现有工作区和命令注册表负责运行时行为。内置模块随应用启用。 |
| 安装 | [PluginCenterService](../desktop-app/src/main/pluginCenter/PluginCenterService.ts) 复用操作队列和原生安装协议。[受管副本](../desktop-app/src/main/pluginCenter/ManagedPluginPackages.ts) 使用工作台私有的 `daswork-local` 市场索引，确认前后核对受管包以及市场条目，拒绝符号链接。[远程来源](../desktop-app/src/main/pluginCenter/PluginRemoteSource.ts) 解包时禁用 npm 安装脚本并拒绝越界路径。 |
| 外部页面 | [页面宿主](../desktop-app/src/main/pluginPages/PluginPageHost.ts) 解析原调用或已授权入口，绑定账号、窗口、对话、服务与页面。只向 Renderer 提供业务接口和一次性文档地址。[页面容器](../desktop-app/src/renderer/src/components/plugin-pages/PageFrame.ts) 以独立沙箱 iframe 加载，校验消息来源。同一结果在卡片与右侧间移动时复用同一份文档。 |
| 工具与审批 | [原生页面服务](../desktop-app/src/main/codexRun/NativePluginPages.ts) 通过 [AI-free client](../desktop-app/vendors/codex-app-server-client/src/mcp-page-client.ts) 借用原生对话连接。Main 核对实时工具目录、策略、目标和参数。原生确认回复原请求。无法绑定账号或完成必要确认时阻止操作，结果未知不自动重试。宿主工具沿用 `DynamicAppToolRegistry`。 |
| 窗口生命周期 | [浏览器服务](../desktop-app/src/main/rightWorkspace/BrowserWorkspaceService.ts) 管理后台视图，软上限为每窗口 32 页，受保护的视图可暂时超限。30 分钟保护仅针对浏览器。隐藏工作区会中止浏览器自动操作并撤销临时站点授权。插件页面隐藏时停止处理新调用，切换对话、停用或退出账号后旧句柄失效。 |

[临时线程](../desktop-app/src/main/codexRun/WorkbenchPluginThread.ts) 只承担无对话页面的 MCP 调用。原生工具权限、页面身份和文件授权分别由 [原生策略](../desktop-app/src/main/codexRun/NativePluginPolicy.ts)、页面宿主和 [文件工作区](../desktop-app/src/main/rightWorkspace/PluginFileResource.ts) 负责。重新建连后仅在工作区和服务配置仍匹配时复用。停用、替换、卸载、登出和服务变更会撤销旧权限。按 `openai/widgetSessionId` 复用还要求同账号、来源、线程、资源及可见工具范围。

- 兼容 `_meta.ui.resourceUri`、`ui/resourceUri`、`openai/outputTemplate` 及 `openai/ui` 入口。支持工具与资源列表、资源模板列表、读取已声明资源、请求取消、显示模式、主题、语言和尺寸同步。链接和下载经宿主确认，下载上限 16 MiB。模板列表本身不授予任意 URI 读取权限。
- [页面消息](../desktop-app/src/renderer/src/components/plugin-pages/PageFrame.ts) 由受控容器处理。表单沿用原生请求面板。授权文件可订阅更新，原生事件只在当前连接提供对应能力且来源可核实时转发。锁定的原生协议没有通用远程资源订阅，不能据此承诺所有第三方服务的实时更新。
- [页面自动化](../desktop-app/src/main/pluginPages/pluginAutomation.ts) 经现有注册表发布 `daswork_app.mcpapps`，限当前对话中已展开且获准的页面，只能列出、查看、点击和填写。插件不能注册桌面 React 组件、直接调用 IPC 或自行发起模型请求。页面隔离不为本地 MCP 进程提供额外的系统级隔离。
- Code Review 的本地服务在该版本默认关闭。只对匹配已核对包摘要的版本，在安装确认中提示并使用原生插件级服务设置启用。启动依赖 `/bin/sh` 和可用的 Node.js。专用适配只为本页提供临时偏好、声明的 Blob 工作线程和 GitHub 来源选择。插件自行查询登录状态，客户端不读取个人 GitHub 或 Codex 凭据。包变化时需重验适配。
- 需要托管账号的连接器、云端分享、托管模板和设备注册验证跟踪于 [#35 支持 Codex 托管插件连接与多账号授权](https://github.com/Linnanli/dasWork/issues/35)，关联 [#7 企业连接器授权适配](https://github.com/Linnanli/dasWork/issues/7)。需托管服务签发的身份验证只允许拒绝或取消。定时任务不在此次范围内。

## 客户端对照与处理依据

2026-12-18 对照 `ccodex` 保存的 Codex 26.1007.30912 客户端。下表的行号来自格式化副本。原件位置见 `.analysis-local/rea-dascowork-plugin-parity-26.1007.30912/` 的 `evidence.md` 和 `positions.json`。A 指 `app-initial-6350d04672d0.js`，Q 指 `view-queries-737460e1928e.js`。静态证据能确认这些入口的行为，未覆盖的分支不推断为客户端缺少该能力。

| 问题 | 客户端证据与范围 | 本项目处理 |
| --- | --- | --- |
| 旧连接沿用已修改的服务 | E20、E04，A 109794–109799、109825–109874，Q 177–192。确认读取资源和调用工具时复核来源 | 沿用身份复核。原生重载仍保留线程启动参数，Main 在读配置前记录版本，变更后淘汰受影响的旧服务 |
| 同名服务接收历史结果 | E04、E20。确认当前身份检查，未确认跨重启的原始端点证明 | [来源记录](../desktop-app/src/main/codexRun/PluginPageSources.ts) 在调用成功时写入账号私有目录，只保存摘要。恢复时核对线程、轮次、调用、工作区和服务配置，拒绝从当前服务补录旧调用 |
| 页面绕过插件审批 | E04、E12。可见工具范围和审批界面不足以证明直接调用会执行模型审批 | 工具目录不含包内策略。[页面策略](../desktop-app/src/main/codexRun/NativePluginPolicy.ts) 按 [原生合并顺序](../codex/codex-rs/core-plugins/src/loader.rs#L777) 处理包内声明和用户设置。需确认的操作转到对话 |
| 安装确认漏报程序 | E11、E14。安装引导中未确认同类命令审查 | 按 [原生配置格式](../codex/codex-rs/codex-mcp/src/plugin_config.rs#L45) 逐项核对服务，安装确认和运行时共用解析逻辑 |
| 产物标签丢失草稿 | A 292135–292154、292359。确认文件标签按文件和服务定位，未确认原客户端保留 iframe | 查看器和标签存活判断共用工作区文件路径规则 |
| 浏览器启动失败后的迟到回调 | E11，A 499730–499761、499906–499948。确认回调按服务名匹配，未确认失败后保留请求 | 界面及时返回错误，AI-free client 继续持有原生请求，直到回调或超时 |
| 关闭插件后无法复用授权 | E11 未覆盖企业账号的隔离目录 | [工作台存储](../desktop-app/src/main/taskExecution/WorkbenchCapabilities.ts) 先绑定账号的 MCP 凭据，再按插件开关决定是否挂载插件目录 |

REA 索引与复核范围如下。原始应用包的 SHA-256 为 `c5b273322a833ce5165429d468021cc6289a11cc68d075b80ae773bd7fb6731f`。

- 插件索引 `ev_0b5e739db8ad191976d3c7b224402e2aeb952f49ccf911a157e9e9a0ea3f07f1` 仅覆盖选定文件。A 和 Q 的原件另按切片清单核对。
- 视图调用切片 `ev_fa065762d79f450a9db3a01e68a2ea23544805c7a52ca8f4932dd3953dbbd0ce` 对应 `source-ui/_analysis/semantic-slices/viewlaunch/source`。
- 文件标签索引 `ev_137ea7b8a0e860ac8e334755c607c8571f540c9371a2f8b7334fe53eb4bc328c` 见 `.analysis-local/rea-workspace-plugins-26.1007.30912-20261215/evidence.json`。

## 验证与限制

使用锁定的 App Server `0.158.0-alpha.2.1` 和隔离工作台。Creative Production、Figma 和 GitHub 原包来自 [OpenAI 插件仓库的固定版本](https://github.com/openai/plugins/tree/b81fd9eb0c96f5cfa06cab4479560bdec4c52592/plugins)。测试市场使用独立名称和官方原包，未接入个人 Codex 的远程市场。

| 样例 | 已核实 | 仍有限制 |
| --- | --- | --- |
| Creative Production 0.1.25 | 目录和测试市场安装、原生工具返回画板、页面请求展开、在右侧或收回的卡片中编辑 Logo 表单、重新展开和切换插件中心后保留草稿 | 使用模拟的企业身份与模型回复，真实 Electron、App Server 及本地插件服务。未生成作品或调用云端创作服务。 |
| Figma 2.0.20 | 两种来源安装、停用、启用、卸载。详情列出 12 个技能和 1 个 MCP 服务 | 原包声明 [Figma 远端 MCP](https://github.com/openai/plugins/blob/b81fd9eb0c96f5cfa06cab4479560bdec4c52592/plugins/figma/.mcp.json)。[Figma 要求客户端准入](https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/)，尚未验证准入、真实授权或云端设计读取。 |
| GitHub 0.1.12 | 两种来源安装、停用、启用、卸载。详情列出 1 个 MCP 服务 | 未验证真实账号授权、云端工具及其实际页面。普通 GitHub 网页不计入插件验证。 |
| Code Review 26.1007.30912 | 从指定版本的原包目录安装，在对话点击 PR 深链进入专用标签，核对原生打开工具和账号查询 | 隔离工作台未提供可用且已授权的 GitHub CLI，验证了未连接提示和重试入口。未验证真实 PR 数据、评论和合并。 |
| 可控测试插件 | 对话中直接保存、展开、保留输入、拒绝写入、确认一次写入、主动入口、重启恢复后再次保存。核对写入记录和模型请求数 | 同样验证了无对话的全局页和设置、文件保存与冲突、内容搜索、发送确认和跨轮次页面操作。OAuth 回调、推荐和远端下载使用可控响应，未进行真实第三方账号登录。 |

[原包安装测试](../desktop-app/src/main/pluginCenter/ManagedPluginPackages.test.ts) 可以复测 GitHub、Figma。将 `DASWORK_TEST_OPENAI_PLUGINS_DIR` 设为上述版本的公开仓库根目录，保留市场索引和两个插件目录。测试使用临时工作台，拒绝声明本地命令、钩子或账号同步的包。未设置变量时只运行本地样例。

[插件页面端到端测试](../desktop-app/tests/e2e/plugin-pages.e2e.ts) 默认运行可控服务。若本地有上述版本的官方原包，将 `DASWORK_TEST_CREATIVE_PLUGIN_DIR` 设为可信的 `plugins/creative-production` 目录再执行。测试核对包版本、命令与服务器文件摘要。Code Review 原包测试使用 `DASWORK_TEST_CODE_REVIEW_PLUGIN_DIR` 指定该版本的独立目录，不指向个人 Codex 安装树。

```sh
npm --prefix desktop-app run test:unit -- src/main/pluginCenter/ManagedPluginPackages.test.ts
npm --prefix desktop-app run test:e2e -- tests/e2e/plugin-pages.e2e.ts --reporter=line
```

安装版本更新、取消更新和重启恢复不等同于桌面应用跨版本升级与回退。后者尚未在旧安装包上实测。公开发布仍受 [本地 IPC 安全门禁](adr/2026-09-07-app-tools-authenticated-local-ipc.md) 和 `AT-BUNDLE-01` 约束。本次没有解除 `AT-PIPE-*` 或来源审查要求。

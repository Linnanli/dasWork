# DasWork 内置浏览器验收清单

[执行计划](<DasWork 内置浏览器执行计划.md>) · [Codex 行为依据和 OpenCode 复用位置](<DasWork 内置浏览器能力对照.md>)

## 当前验收范围（2026-12-16）

本轮覆盖客户端设置、站点许可和下载。基础能力沿用下方 12 月 15 日的记录。参考版本为 Codex 26.1007.30912，界面使用仓库的 shadcn/ui 组件。原版依据来自 REA 静态分析，本次客户端实测环境为 macOS、Electron 39.8.10。

| 场景 | 操作与预期结果 | 验证入口 |
| --- | --- | --- |
| 设置入口与通知、位置 | 在对话列表底部打开用户名菜单，进入「设置 → 集成 → 浏览器」。可在未打开网页时修改默认规则和来源例外。返回应用保留原有标签与编辑状态。 | [BROWSER-SETTINGS、P3-LOGIN、P3-CLIENT](../../../desktop-app/tests/e2e/browser-workspace.e2e.ts) |
| 常规与批注 | 网页默认交给系统浏览器，本地开发地址默认在 DasWork 打开。简洁地址在聚焦时展开。批注默认始终包含截图，也可选择仅拖选时附图，发送前可移除。 | [偏好与升级](../../../desktop-app/src/main/rightWorkspace/BrowserPermissionStore.test.ts)、[批注交互](../../../desktop-app/src/renderer/src/components/right-workspace/browser/BrowserWorkspace.test.tsx) |
| 数据范围 | 本窗口记录最近 100 或 500 次访问，支持检索、分页、选删、重开。AI 申请查询默认关闭，开启后每次确认。下载记录仅本窗口可见。清空记录保留文件和进行中的任务。同账号浏览器窗口共享网站数据和缓存，清除 Cookie 会退出网站。 | [BrowserActivity](../../../desktop-app/src/main/rightWorkspace/BrowserActivity.test.ts)、BROWSER-SETTINGS、P3-HISTORY |
| AI 控制与限制 | 关闭控制中止已启动的浏览器任务。浏览、下载、上传可独立询问、允许或阻止。精确来源含协议和端口，`*.` 匹配子域，`**.` 包含主域。账号保存的规则受强制策略约束。个人受限主机名即时生效，不覆盖部署限制。 | [工作区与子任务](../../../desktop-app/src/main/rightWorkspace/BrowserWorkspaceService.test.ts)、[站点判定](../../../desktop-app/src/main/browserUse/BrowserSiteStatus.test.ts)、BROWSER-P2-06a |
| 媒体下载 | 顶层、同源框架、跨进程和嵌套框架内的 HTTP(S) 链接逐来源核准，Blob 限顶层同源。AI 媒体直接保存到配置目录，同名避让，完成回执带实际路径。普通等待事件单独申请路径。手动下载跟随保存提示偏好。 | [BROWSER-P1-FILES](../../../desktop-app/tests/e2e/support/browserFileTransfers.ts)、[限时与取消](../../../desktop-app/src/main/browserUse/BrowserTabEvents.test.ts)、P3-EVENT |

账号浏览器偏好复用 `browser-permissions.json` 和 `browser.manage`。设置变动通知只用于让同账号其他窗口刷新。下载目录由 Main 的系统选择器指定，界面只读取目录名。浏览器视图、历史、下载和临时许可仍由既有服务管理。

管理端配置与下发另见 [#33](https://github.com/Linnanli/dasWork/issues/33)。跨重启历史与来源筛选、资料导入、联系信息、密码、扩展、更多系统权限及完整调试控制仍待对应服务接通。未提供的能力不显示入口。此处不推断 Windows、Linux、正式包或真实企业租户已通过本轮验收。

### 撤权、受限站点与下载复核（2026-12-16）

按 [Codex 能力对照](<DasWork 内置浏览器能力对照.md#证据范围与判定方法>) 的固定基线核对原文件摘要。下表的 B 是内置浏览器插件 `plugins/openai-bundled/plugins/browser/scripts/browser-service.mjs`（SHA-256 前缀 `d36256c1714e`），S 是桌面运行时的同名脚本（`8c83e93bdca1`），M 是 `main-CqEoQDOU.js`（`09d19386e1f2`）。每组位置先写 REA 可读副本的行号，括号内为原文件行列。原版行为按静态证据描述，运行验证使用 DasWork。

| 问题 | Codex 客户端依据 | DasWork 行为和验证 |
| --- | --- | --- |
| 撤销长期授权 | B 47948、48025（4432:9899、4432:11556）合并来源配置与受管要求。B 52128、52145（4451:19575、4451:19849）写入偏好时使对应快照失效并重读。没有证据表明原版会终止全部任务。 | [权限判定](../../../desktop-app/src/main/browserUse/BrowserSitePolicy.ts) 对本轮触及的来源比较实际浏览、上传和下载许可。全局长期授权被禁止时，撤销单站允许会中止受影响任务，新任务恢复询问，旧会话授权不会重新生效。[任务回归](../../../desktop-app/src/main/rightWorkspace/BrowserWorkspaceService.test.ts) 同时检查其他任务继续运行。 |
| 受限站点 | B 26358、34867、37420（1068:17607、1280:8512、1287:14293）及 S 37701、46049、48678（5499:17253、5675:7141、5682:15377）将列页和选中页查询排除在常规来源审批之外。选中页只返回 ID，列表在手动保存凭据时省略标题和网址。 | 沿用省略字段的做法，扩展到受限标签页的列举、选中和切换。AI 查询历史在分页前过滤受限页面，手动浏览和历史不变。进入每层 HTTP(S) 框架时先查站点限制。[BROWSER-P2-06a 和 06b](../../../desktop-app/tests/e2e/browser-workspace.e2e.ts) 验证隐藏信息、阻止页面写入和批注，以及全局允许下跨来源框架仍被拒绝。 |
| 同一来源的别名 | B 3454、47984（999:13384、4432:10669）规范化协议、主机和端口，匹配时拒绝优先。`browser-use-origin-state-queries-5b0748745b24.js` 260（1:4731）合并同键例外。 | [账号规则](../../../desktop-app/src/main/rightWorkspace/BrowserPermissionStore.test.ts) 覆盖旧文件、写入、覆盖及移除。规则接受一个域名尾点，拒绝双尾点。旧别名按来源和权限合并，有阻止就保留阻止，其余冲突回退默认。 |
| 同址下载 | B 46926、46965–46966（4422:10886、4422:12056）关联标签、框架、请求与重定向。M 81013、75443、81123–81129（1001:9915、999:135350、1001:12838）在原生接收时按 WebContents 和最终 URL 消费许可，未见此处核对请求 ID。 | 复用单次许可和请求链，在受控 HTTP(S) 最终响应的 Content-Disposition 中加本地一次性标识。顶层同源 Blob 使用临时片段。[BROWSER-P1-FILES](../../../desktop-app/tests/e2e/support/browserFileTransfers.ts) 让同一 WebContents 的两个真实 HTTP 下载项共享完整 URL 链，先将暂停的手动项送入判断，只有获批项拿到保存路径。Blob 正常下载做了实测，同址竞争由[单元测试](../../../desktop-app/src/main/browserUse/BrowserTabEvents.test.ts)覆盖。 |
| 设置锁定 | `browser-use-settings-dd15aad57b40.js` 4075–4077（91:8925）选择 iab。`settings-plugin-controls-4cbc53576c79.js` 932、498（1:15219、1:8212）连接权限表。`browser-use-policy-site-permissions-1f16c4b8c9f0.js` 1217、529、955、2043、2392（1:20819、1:8577、1:15456、1:33245、1:37801）按默认值、来源和能力决定展示值及锁定原因。 | 主进程复用运行时判定，经现有 `browser.manage` 返回生效值和原因。设置界面使用 [shadcn/ui 控件](../../../desktop-app/src/renderer/src/components/right-workspace/browser/BrowserRuleFields.tsx)。仅限制长期授权时禁用“始终允许”，浏览被阻止时其余能力显示“—”。网络配置、组织限制和用户受限站点分开提示。 |

**本轮验证**　macOS 上构建和类型检查通过。lint 为 0 个错误、498 个警告。全量单测首次运行通过 3572 项，跳过 2 项，有 1 条旧断言仍预期默认在内置浏览器打开网页。改为核对系统浏览器后，所在文件 130 项全部通过。发布合约、参考分析和插件校验分别通过 46、10、23 项。最终构建上 7 项 Electron 测试通过，覆盖设置、受限站点、框架、下载、历史、页面操作和聊天链接。本轮没有重跑全量端到端测试。

**12 月 16 日早前的设置首轮验收记录**

浏览器专项 Electron 测试通过 15 项。系统原生选择和保存面板的交互用例未运行，目录选择使用测试目录模拟，下载内容、重名处理和清除 Cookie 均核对实际结果。全量端到端测试中途停止，不作全量通过结论。两个旧用例改为聚焦后核对完整地址。工作区恢复用例在默认 60 秒超时，复测时限为 120 秒。这三项和设置入口、聊天链接路由共 5 项在新构建上复测通过。

## 基础验收（2026-12-15，相关条目按 12 月 16 日更新）

[补充任务](#补充任务与上轮缺口) · [按场景核对](#任务和证据) · [按接口核对](#按接口核对功能与缺口) · [37 项复核](#p1-09-和-p4-06-逐项复核) · [工程与平台](#本轮平台和工程结果) · [验证入口](#验证入口)

**当前结论　部分通过，尚未完整对齐。** 2026-12-15 在 macOS x64 开发版、Electron 39.8.10、公开版 Codex app-server `0.162.0` 上复测 [#30](https://github.com/Linnanli/dasWork/issues/30) 和 [#31](https://github.com/Linnanli/dasWork/issues/31)。本轮以 `fd7223b52` 为基线，锁定版本、启动配置及[生成协议](../../../desktop-app/vendors/codex-app-server-client/protocol-manifest.json)一起更新。模型响应、站点和账号使用本地测试数据。线上分类服务、其他操作系统、打包版与真实模型未在本轮复测。当前差异见下表及 P4-06。

**历史范围**　原三平台记录以 `8a4d2aa52` 为开发前基线，前序提交为 `782896ac8`，验收提交为 `33c4d3e8b`，内置插件 `0.6.0`，Codex app-server `0.158.0-alpha.2.1`。下文原平台和工程结果仅适用于当时版本。

### 补充任务与上轮缺口

[补充方案](<DasWork 内置浏览器执行计划.md#本轮补齐任务>)按下表逐项核对。下表沿用原任务编号，每个子任务独立验收。下文 A、C、S、M、R 见能力对照的证据范围。可从任务名称查阅对应的 Codex 行为依据，具体通过条件见执行计划。

| 子任务 | 能力对照 | 已有结果与待补内容 |
| --- | --- | --- |
| P1-03a | [页面只读查询](<DasWork 内置浏览器能力对照.md#页面操作>) | 已实测指定查询。C 3:279–7:264、8:8306，S 6120:1550–2530、6179–6183、8322–8331、8741–8809、8812:7。复用 OpenCode 定位与隔离世界，见 [query.ts](../../../desktop-app/vendors/browser-use/query.ts)、element.ts、index.ts。BROWSER-P1-OPERATIONS 先在 5 行随机价格和标识的本地表格复现旧 schema 拒绝，再实测读取、参数运算、空值、序列化、非法表达式、禁止改 DOM、点击、导航、存储、请求和加载模块。表格、点击标记、地址、存储不变，服务端意外请求为 0。追加核实 S 6120:1376、6367–6415、6655–6755、8082–8088、8298、8397、8741–8800。已实测元素投影、行内样式与计算样式、临时 Range 取文和测量。删除内容和取背景图被拒，用户选区未变。再查 S 6120:1376–1635、6121–6124、6664–6750、8003–8011、8306–8323、8741–8809。用 200016 字符复现 read_limit。修复后单字符串保留前 200000 字符，追加 `[Truncated]`，重复节点返回 `[Circular]`。另验空值链短路、顶层异步箭头函数等待本地值、按标签名计数，临时 Range 端点、偏移、相交、越界拒绝和选区不变。2026-12-15 补测 `document.getSelection()`、`getSelection().getRangeAt(0)`、拒绝修改选区及文本框保护。只读取通过子树检查的私有 Range 副本。BigInt 字面量按十进制字符串无损返回。同一真实表格上验证深度超过 8 返回 `[MaxDepth]`、数组保留前 2000 项、对象保留前 200 键、单字符串截到 200000 字符，三份长文本合并触发 `read_limit`。仍限制语法、样式、Range 可访问的子树和异步来源。解释器限制 50000 步，计算预算和序列化总长分别限 500000，可能早于基准拒绝。Linux 两版另验按名称与类查找、两个 Range 比较边界和位置，并核对移动起点后的文本与矩形，详见[Linux 补测](#linux-补测)。 |
| P1-03b | [单元素与集合求值](<DasWork 内置浏览器能力对照.md#页面操作>) | C 7:6500–6990，S 5706:229、6120:1634–3390。复用 element.ts 的组合定位和 query.ts，BROWSER-P1-OPERATIONS 实测同名分组、find + nth、顺序和汇总、空集合、单项歧义、找不到时超时、替换后重查、两种求值禁止删除。支持直接表达式、箭头函数、局部常量和返回值，未开放任意函数执行。集合即时求值，无跨调用的定位器对象。 |
| P1-03c | [跨源框架](<DasWork 内置浏览器能力对照.md#页面操作>) | **指定框架场景通过，原版运行边界待核实。** S 960–961、5675:17463、26435、5796:34、5815–5864、5903:1–1410、5926、6084 显示站点批准、框架所有者、进程路由与不支持的回退分支。沿用 OpenCode G child-targets 思路，[frameRoute.ts](../../../desktop-app/vendors/browser-use/frameRoute.ts) 与 BrowserTabControl 按来源检查许可，在原调试会话内按框架标识和加载文档选取隔离上下文。macOS Electron BROWSER-P1-OPERATIONS 用 127.0.0.1 和 localhost，确认子页进程号与主页面不同。授权前读写拒绝，批准后等待、读取、嵌套输入、点击、截图通过，同名主框值未变，子框输入恰一次。撤权、换源、沙箱不透明源、移除后不回退主框架。换源期间旧写入拒绝，新文档值未变。同源重载、重建后旧引用拒绝。跨源仅提供指定框架的定位操作，未扩展整页快照到异源，缺原版同页实机对照。 |
| P1-03d | [组件边界](<DasWork 内置浏览器能力对照.md#页面操作>) | **本机指定场景通过，截图保护更严格。** REA 静态片段 `ev_8338f1eb158cc2af80f2b69e927b22f4b16b58d97fdc1e16f1a9153c7c0f4f3a`，S 5433:133194–135155、5682:17917–21002、24514–30432、45235–47824，原版检查插槽归属，拒绝封闭根内点击和按键，过滤无障碍树中的内部节点与祖先派生名称。复用 OpenCode G chromium.ts 2536–2542、2915–2976 和 snapshot.ts，[element.ts](../../../desktop-app/vendors/browser-use/element.ts)、[componentBoundary.ts](../../../desktop-app/vendors/browser-use/componentBoundary.ts)、index.ts、frameRoute.ts、capture.ts 在原隔离上下文检查宿主类型，仅展开开放根。macOS Electron [BROWSER-P1-OPERATIONS](../../../desktop-app/tests/e2e/support/browserComponents.ts) 先复现插槽定位失败和快照泄露，修复后同名歧义、按位置及作用域定位同一输入框、切换焦点、原生输入、嵌套框架与两层开放组件通过。插槽密码、移入封闭根的旧引用、封闭子页、快照、文本等待、按键、点击、拖动与三种截图均通过保护检查。同页公开控件仍可操作。无法排除封闭根内敏感内容时，整页、标注、裁剪和页面资源读取均拒绝。原版同页截图未实机核验。 |
| P1-05a | [会话剪贴板](<DasWork 内置浏览器能力对照.md#页面操作>) | 与 P1-07a 共用 REA 静态片段 `ev_1e70b820d261c93b99fcffecd0a626d6cd145ce191de74913e8a221c8575e04e`，C 8:17776–19582、S 5682:15554–16594、8827:26617–8831:6251、8831:18659–22472 和 M 1001:35404–35856。原版按浏览器实例存放，逐页接入并在轮末恢复。参照 OpenCode G site-permissions.ts 152–157，复用 BrowserConversation、BrowserTabControl 的授权与释放，在 [BrowserTabData](../../../desktop-app/src/main/browserUse/BrowserTabData.ts) 和 [pageClipboard](../../../desktop-app/src/main/browserUse/pageClipboard.ts) 接通网页接口。macOS Electron [BROWSER-P1-ROUTES](../../../desktop-app/tests/e2e/support/browserRoutesClipboard.ts) 实测双向文本、HTML、多项二进制数据、并发顺序、粘贴、超限、重载、关闭、拒绝时回滚、正常结束和中断时恢复四个原方法、迟到写入失败。仅用合成数据，不读写系统剪贴板。范围差异为同轮同源、显式使用剪贴板的顶层页面共享，异源及独立对话隔离，限制 64 KiB。[页面桥测试](../../../desktop-app/src/main/browserUse/BrowserTabData.test.ts)补验安装期间撤权，迟到写入失败且页面桥释放。每次页面交换及工具读写均复核来源和轮次。未验证原版跨来源、子框架和跨轮数据寿命。 |
| P1-05b | [键鼠事件](<DasWork 内置浏览器能力对照.md#页面操作>) | **本机指定场景通过，组合键范围有差异。** 复核 C 7:3374，S 5437:500–846、2105–2755，5682:5450–7070，8817:5100–6090。复用 OpenCode G keys.ts、chromium.ts 和现有隔离世界，[input.ts](../../../desktop-app/vendors/browser-use/input.ts)、element.ts、frameRoute.ts、index.ts 在逐字输入前核对原节点及各级焦点，间隔 50 ms，总计至多 5 秒。macOS 隐藏 Electron 页 [BROWSER-P1-INPUT](../../../desktop-app/tests/e2e/support/browserInputEvents.ts) 实测保留原文，逐个核对 `a中🚲B` 的键盘和输入事件，中文与表情用插入文本。节点替换、父页抢焦点、超时和停止后均不补写。Shift 按下与释放顺序、手动输入、150% 缩放下点击与内层滚动、中断拖动和按下鼠标后无残留、重复调用被拒绝均通过。键盘仍限白名单，系统和剪贴板快捷键禁用，其他键盘布局未验证。 |
| P1-06a | [导航与网页弹窗](<DasWork 内置浏览器能力对照.md#页面操作>) | **导航与确认通过，输入型弹窗缺原生支持。** C 8:10361，S 5682:11573、12930–15030、16599–17600，5675:36517–37592。复用 OpenCode G dialog-machine.ts、page-prompts.ts 与现有 CDP 连接，[navigation.ts](../../../desktop-app/vendors/browser-use/navigation.ts)、[dialog.ts](../../../desktop-app/vendors/browser-use/dialog.ts) 和 BrowserTabEvents 先订阅再提交一次。macOS Electron BROWSER-P1-INPUT、BROWSER-P1-OPERATIONS 实测无跳转、同文档、跨文档、网址通配、提交、DOM 就绪、加载和网络空闲，超时、中断、关页无重放。键盘触发确认并拒绝、点击同意、旧标识失效、受控主框架离页自动放行均通过。[BROWSER-P1-ROUTES](../../../desktop-app/tests/e2e/support/browserRoutes.ts) 另经真实 Main 测试 Enter 链接触发离页确认，原标签切换至新文档，服务端仅收到一次请求。Electron 39.8.10 实测 `window.prompt()` 抛出不支持，未出现原生弹窗。仅 [协议单测](../../../desktop-app/src/main/browserUse/BrowserTabEvents.test.ts) 验证输入文本、关闭事件与响应中断，需支持原生 prompt 的宿主发出 Page.javascriptDialogOpening 后才能实测 Page.handleJavaScriptDialog。[Linux 补测](#linux-补测)实测跨进程子框架 confirm 交由用户处理、外部拒绝后未重放。非工具点击时 Electron 阻止离页，未见可供用户手动取消的持久对话框。 |
| P1-07a | [日志与诊断](<DasWork 内置浏览器能力对照.md#页面操作>) | 同 P1-05a 的 REA 静态证据，C 8:18829–19582、S 5687:24888–25139 和 8817:6342–8880。参照 OpenCode G diagnostics.ts 103–127 的页面上下文过滤，[readPageLogs](../../../desktop-app/src/main/browserUse/readPageLogs.ts) 在查询时通过现有调试连接读取 Runtime 的控制台和异常事件。macOS Electron BROWSER-P1-ROUTES 实测同文 `log/info/debug/warn/error` 可逐级区分，顺序、末两条、异常、敏感内容过滤、跨页、跨轮和独立对话隔离均通过。[单测](../../../desktop-app/src/main/browserUse/BrowserTabData.test.ts) 验证默认 100、上限 500、其他上下文排除与调试占用。限本次获准后顶层页面且 Chromium 仍保留的事件，清空控制台或缓存淘汰后的历史不能补读。 |
| P1-08a | [WebMCP](<DasWork 内置浏览器能力对照.md#可发现的附加能力>) | M 1001:4251，S 5499:13102、5540–5659、5675:3056、8827:14992、8846:26763，R browser-page-policy-v1 BPP-F07。沿用 OpenCode 的页面调试连接及 Main 的站点授权、轮次和标签归属。[BrowserFeaturePolicy](../../../desktop-app/src/main/browserUse/BrowserFeaturePolicy.ts) 要求构建信息、部署许可名单 `DASWORK_BROWSER_ALLOWED_FEATURES` 含 `webmcp`、`DASWORK_BROWSER_WEBMCP_ENABLED=1`，排除 `-luna`。默认从工具参数与能力文档隐藏。Main 另按 [BrowserSitePolicy](../../../desktop-app/src/main/browserUse/BrowserSitePolicy.ts) 读取受管策略，隔离工作区注入 allowWebmcp=false 后，仍可读 CDP 指标，WebMCP 不可发现且调用被拒绝。[BrowserWebMcp](../../../desktop-app/src/main/browserUse/BrowserWebMcp.ts) 在当前顶层页发现、描述、按名称和参数逐次确认调用。macOS Electron [BROWSER-P1-FEATURES](../../../desktop-app/tests/e2e/browser-features.e2e.ts) 和 [BROWSER-P1-ROUTES](../../../desktop-app/tests/e2e/support/browserRoutesFeatures.ts) 通过。合成注册页拒绝后计数为零，批准后输入 5 返回 35，计数为 1。撤销、同名重注册、刷新、切页和跨轮旧句柄均拒绝。常规用例使用测试回调，[Linux 补测](#linux-补测)另验开发版与目录包原生确认。Electron 39.8.10 回环页实测 document 和 navigator 均无原生 modelContext，仍缺原生提供方与子框架实测。 |
| P1-08b | [条件 CDP](<DasWork 内置浏览器能力对照.md#可发现的附加能力>) | S 5364–5389、5499:20925、5675:14890、5687:15936、8827:16890、8846:27330。沿用 OpenCode G cdp.ts 的连接管理和 Main 站点授权。[BrowserDiagnostics](../../../desktop-app/src/main/browserUse/BrowserDiagnostics.ts) 须许可名单含 `cdp` 且 `DASWORK_BROWSER_FULL_CDP_ACCESS_ENABLED=1`，再逐次确认。[策略单测](../../../desktop-app/src/main/browserUse/BrowserPageFeatures.test.ts) 和[事件单测](../../../desktop-app/src/main/browserUse/BrowserDiagnostics.test.ts) 覆盖默认隐藏、禁用、站点拒绝、权限变化、分页、截断、中断和调试连接被替换。BROWSER-P1-FEATURES 与 BROWSER-P1-ROUTES 通过，实测读取布局和性能指标、缩放事件游标不重复、刷新归零、切页与轮末断开。2026-12-15 增补 `Memory.getDOMCounters`，只返回文档、节点和事件监听器数量。另两条命令为 `Page.getLayoutMetrics` 和 `Performance.getMetrics`。支持的事件为 `Page.frameResized`、`Page.domContentEventFired` 和 `Page.loadEventFired`。确认框列出命令及用途，不接受调用方附加参数或子目标。另用独立工作区按 app-server 合约注入 browser_use_full_cdp_access=false 和当前来源 fullCdpAccess=deny，均隐藏 CDP 说明、拒绝操作且未附加调试器，仍可查询 WebMCP。初始工具参数按部署开关裁剪，企业和站点限制在当轮能力发现和调用时生效。[Linux 补测](#linux-补测)已验开发版与目录包原生确认，仍缺真实受管租户。 |
| P1-08c | [Tinysky AX](<DasWork 内置浏览器能力对照.md#页面操作>) | A 520–680，C 8:15147，S 5684:65、8846:6105、27453。基准 IAB 默认关闭，打开时禁用 cua 和 dom_cua。已校验基准 browser-accessibility.wasm.br 摘要前缀 `97d2773f`，DasWork 和所复用的 OpenCode 未提供该后端。BrowserPageFeatures.test.ts 验证默认参数未发布 AX 且拒绝 AX 请求。现有页面引用快照仅用于定位。缺少后端、开启入口与互斥实现，树、增量、操作和旧节点失效均无开启态实测。 |
| P1-08d | [资源与导出](<DasWork 内置浏览器能力对照.md#跨站导航授权与内容导出>) | M 1001:3304，S 5499:20391、8827:1500–6990、5687:21517–24930。复用 OpenCode G 视口、文件和页面连接分工。[BrowserPageFeatures](../../../desktop-app/src/main/browserUse/BrowserPageFeatures.ts)、[pageAssetInventory](../../../desktop-app/src/main/browserUse/pageAssetInventory.ts) 和 [pageContentExport](../../../desktop-app/src/main/browserUse/pageContentExport.ts) 的 BROWSER-P1-FEATURES 与 BROWSER-P1-ROUTES 通过。预设仅作用于首个新页，核对视口边界与重置，错页、跨轮、重载清单失效。缓存命中无新请求，拒绝打包不重取，空缓存获准后重取，混合样例 5 项中 4 项成功、1 项 MIME 不符，核对字节及清单。另用 127.0.0.1 与 localhost 验证跨站拒绝时无请求，许可后 CORS 重取 1 项成功、1 项遇 302 失败且未跟随。仅重取页面实际加载的文件。单测补充站点授权撤销、同来源只确认一次。隔离 HTTPS 样例验证 Google 文档 Markdown、字幕身份、恢复及无字幕，其他表格和演示格式以[单测](../../../desktop-app/src/main/browserUse/pageContentExport.test.ts)核对。尚无获准线上账号实测。 |
| P1-08e | [独立多页](<DasWork 内置浏览器能力对照.md#浏览器标签页与保留>) | M 1001:14907、16046、20687、34870。复用 OpenCode G 的 refs 与 pane 分工。[独立宿主](../../../desktop-app/tests/e2e/support/browserRoutesHost.ts) 直接使用 Main 的 browserNativeViews、BrowserWorkspaceService、BrowserConversation 和 browserTool。macOS Electron [BROWSER-P1-ROUTES](../../../desktop-app/tests/e2e/support/browserRoutes.ts) 通过。同名页按 ID 操作，另一对话和跨页、跨轮旧引用均被拒绝。随机弹出地址仅加载一次，关闭后不改投。末次标记为续办的页面在下一轮可读，再次正常收尾后回收。 |
| P2-02a | [会话与窗口路由](<DasWork 内置浏览器能力对照.md#浏览器标签页与保留>) | **部分通过。** C 9:10407，M 1001:21804、20687、163464、167874、169050，R `browser-session-routing-v1` BSR-F05、07。复用 G pane、P connection 的页面与会话分工。browserTool 校验名称，BrowserConversation 按路由发现和选页，能力说明见 BrowserFeaturePolicy。[浏览器原生视图](../../../desktop-app/src/main/rightWorkspace/browserNativeViews.ts) 将同一 WebContentsView 移到独立窗口，归属仍由原窗口 Main 持有。macOS Electron BROWSER-P1-ROUTES 实测拒绝空名、接受有效名称但不持久改名、同名页和独立对话隔离。隐藏、展示、移回及手动关闭分离窗口均保留文档和草稿。Linux 同一用例曾在分离窗口关闭时触发原生崩溃，修复和复测见[平台记录](#本轮平台和工程结果)。移窗、隐藏和移回时，Main 的通知权限提示均在 1.5 秒内撤回，旧响应无效。归档后分离窗口关闭，另一对话仍在。[工作区单测](../../../desktop-app/src/main/rightWorkspace/BrowserWorkspaceService.test.ts) 验证焦点不改投、父子独立路由并发、草稿绑定、归档及迟到确认。2026-12-15 [原生子任务用例](../../../desktop-app/tests/e2e/browser-children.e2e.ts)从聊天界面经真实 app-server 验证 V2 普通新建（`fork_turns=none`）及沿历史派生（`all`）。两种创建方式均通过。每次在父任务外并发创建两个子任务，三者在同一窗口操作同源同名页。子任务均收到原生 `browser_use`，各自申请站点许可，只列出自己的隐藏页。通过 `item/tool/call` 实测选父页、选兄弟页及展示面板均被拒，快照只含各自的正文标识。父页可继续读，结束后两个子页面均已销毁。测试代答本机站点授权。仅继承窗口及账号浏览会话，Cookie 仍共享。[连接层](../../../desktop-app/vendors/codex-app-server-client/src/client/child-turns.ts)核对父轮次、创建成功和子轮次活动，兼容 V1 乱序及 V2 重复通知。只分派原生 `browser_use`，子轮次或父轮次结束、断线均撤销。未修改 app-server。单测另验中断一个子任务后父任务和兄弟任务能继续操作、旧调用失效及错轮次拒绝。真实子任务中断、跨窗口恢复及付费模型未在本轮端到端实测。 |
| P2-04a | [结束授权](<DasWork 内置浏览器能力对照.md#关键生命周期与客户端差异>) | **DasWork 行为已实测，缺原版同名入口对照。** M 1001:14907、16046、35115、165666，R `browser-session-routing-v1` BSR-F08、09。复用 G pane 与现有轮次中断信号。BrowserTabControl 在释放前取消本轮导航，BrowserWorkspaceService 为加载停止后仍在的原页更新文档标识。工作区单测交叉验证用户页、临时页、续办页。正常收尾保留用户页，临时页回收，续办页再留一轮。结束授权、停止生成和撤销站点均结束本轮控制并保留已加载页供下一轮发现，只有撤销使同源许可失效。macOS Electron [BROWSER-P1-ROUTES](../../../desktop-app/tests/e2e/support/browserRoutes.ts) 复现中断后 20 秒请求仍在，修复后服务端确认请求关闭，下轮原稿可读。结束授权或撤销均取消在途输入，解除等待后写入计数不变。仅停止加载时本轮控制与站点许可保留，旧写入拒绝，重新快照后可继续。 |
| P2-06a | [站点策略与授权寿命](<DasWork 内置浏览器能力对照.md#跨站导航授权与内容导出>) | **已接通本机规则，管理端下发待办。** S 5430:10594、12641、22576，5499:22232，8827:9890–12850、14992、17214、18450–20448。复用 OpenCode G policy、site-permissions 分工。AI-free [上下文客户端](../../../desktop-app/vendors/codex-app-server-client/src/context-catalog-client.ts) 复用原连接及生成类型读取 configRequirements/read，已有 config/read 不能提供企业限制。[BrowserSitePolicy](../../../desktop-app/src/main/browserUse/BrowserSitePolicy.ts) 合并本地与受管限制，BrowserWorkspaceService 在本轮首个请求时加载策略，站点或条件能力获准及登录交还后重读，临时许可仅存内存，显式保存的规则按账号生效。显式引用也须等策略通过，登录期间策略变为拒绝后原许可失效，面板同步撤销状态，工作区单测通过。工作区单测覆盖显式后台地址被拒且未加载、端口、主域及子域、网络域名、配置失效、企业禁用、迟到批准、按轮或按对话授权、跨对话隔离、传输和历史限制。BROWSER-P1-ROUTES 用合成策略在真页核对两项可选能力被禁用、站点撤销、移窗和隐藏后撤回待批请求。[Linux 补测](#linux-补测)已验原生站点确认，未测真实企业租户或全局持续许可。[站点判定](../../../desktop-app/src/main/browserUse/BrowserSiteStatus.ts)在本机合并个人名单与部署限制。个人名单即时检查，部署可用 `DASWORK_BROWSER_RESTRICTED_HOSTS` 指定逗号分隔的精确主机名。只在本机匹配，子域须另列。工具和批注分开缓存 24 小时，同一入口合并并发请求，失败不缓存。命中时阻止当前页操作和批注，未命中或不可用仍受原有策略与授权约束。BROWSER-P2-06a 实测受限页面点击数保持 0，批注入口禁用。超时、无效响应、旧文档结果及重新判为受限时中止选区均由单测验证。未接入外部分类服务，未外发网址。 |
| P3-04a | [原生设置](<DasWork 内置浏览器能力对照.md#关键生命周期与客户端差异>) | **部分通过，缺原生提供方。** REA R `browser-settings-codex-retention-v1` BCR-E001、009～012（`browser-use-settings-dd15aad57b40.js` 字节 62744、75713、44064）区分下载、历史和四类原生设置，扩展另需开关。复用 G `site-permissions`、Main `BrowserActivity` 和 `BrowserWorkspaceService`。面板已明确通知和位置的文档范围。两组定向单测通过，含历史、下载入口、按实际许可撤销和失效响应。macOS x64 用本项目 Electron 39.8.10 重跑 R `raw/native-browser-settings-comparison/browser-native-settings-guest-01/probe_public_browser_settings_guest.cjs`（摘要 `5dbf9f740256`），隔离 WebView 对照页正常，联系信息 2、密码 2、扩展 1、站点设置 3 个地址均 `ERR_INVALID_URL (-300)`。2026-12-15 [自有设置面板](../../../desktop-app/src/renderer/src/components/right-workspace/browser/BrowserSettingsPanel.tsx)和[账号规则](../../../desktop-app/src/main/rightWorkspace/BrowserPermissionStore.ts)支持通知与定位的默认询问或阻止、来源例外和撤销。BROWSER-P3-CLIENT 验证通知提示与拒绝，BROWSER-P3-LOGIN 验证重启后规则保留。页面许可仍限当前文档，独立于 AI 站点许可。未实现联系人、密码填充、扩展安装管理和完整站点设置。 |
| P3-05a | [选择文件与下载结果](<DasWork 内置浏览器能力对照.md#页面操作>) | **受控传输通过，有范围差异。**复核 C 8:7140、9630，S 5682:495、1929–4280、10371，8817:11940、18892。复用 OpenCode 文件登记、定位与 `BrowserActivity`，在 `BrowserTabEvents`、`BrowserTabFiles`、`BrowserTabControl`、`browserNativeViews` 和 `element.ts` 接入 `isMultiple`、单次 `setFiles`、定位器 `downloadMedia` 与 `downloadPath`。独立 Electron `BROWSER-P1-FILES` 通过，服务端收到一次两份同名样本（各 36 字节），取消和失效后无补写。[传输用例](../../../desktop-app/tests/e2e/support/browserFileTransfers.ts)实测普通链接经一次同源跳转及顶层 Blob 分别保存 7、12 字节，逐字核对文件与完成回执。12 月 16 日在同一用例补验跨站与嵌套框架、跨站重定向和未获准的目的地，框架 Blob 仍被拒。媒体路径由主进程决定，测试只配置隔离的下载目录。三平台开发版与应用包另以 BROWSER-DIALOG 验证真实系统面板，详见[平台记录](#本轮平台和工程结果)。仅可提交用户所选文件，普通下载路径分享仍须另行确认。[下载等待](../../../desktop-app/src/main/browserUse/BrowserTabEvents.ts)在中断、超时或文档更换时取消已由当前操作接收且未结束的下载项，手动下载仍由用户管理。[媒体请求](../../../desktop-app/vendors/browser-use/media.ts)关联调试会话、发起框架和跳转链，下载开始后由主进程一次性匹配。 |
| P3-06a | [历史边界](<DasWork 内置浏览器能力对照.md#浏览器标签页与保留>) | **部分通过，有范围差异**。复核 C 9:10031、10710，S 5492:112721 和 M 1001:14197–14895。复用 `BrowserActivity` 与原生逐次授权，`browserTool` 拒绝空查询数组。窗口内默认保留 100 次访问，可显式选择 500 次。设置按 20 条分页，可按脱敏网址删除所有对应访问。AI 单次默认 100 条、最多 200 条，`offset` 在去重后生效。先按时间、词项筛选，再倒序按脱敏网址去重，修复同址重访遮蔽时间段内结果。窗口关闭或清除使待批请求失效。[历史单测](../../../desktop-app/src/main/rightWorkspace/BrowserActivity.test.ts)验证扩大保留范围后 132 个不同网址分两页返回 125 和 7 条、删除使待批查询失效，另含重复地址、时间边界、跨窗口隔离、关闭后重新创建和空结果。R `browser-settings-codex-retention-v1` 及 M 93:21826、999:41088、1021:12801 指向持久浏览器会话，原生历史保存期限与重启实机结果未知。DasWork 仍仅单窗口内存，账号跨窗口查询未启用，BROWSER-P3-LOGIN 在 macOS 两版均实测访问 /search，开启共享并验证该条记录，离开后重启同一测试账号。登录态仍有效，AI 查询默认为关，历史里可见新访问的 /draft，先前 /search 没有恢复。[Linux 补测](#linux-补测)另验同一轮两次原生历史确认分别拒绝与同意。 |
| P3-06b | [批注与恢复](<DasWork 内置浏览器能力对照.md#关键生命周期与客户端差异>) | **部分通过。** REA R `browser-page-annotation-v1` BPA-F01、05～10（M 字节 1579004、1592964、1601366）区分线程保存、直发、按 ID 删除和不保证回存的失败分支。复用 G `comment.ts` 28～72、`capture.ts` 和现有聊天链路。`BrowserWorkspace`、`ConversationChatRegistry` 将保存、加入聊天和直接发送分开，`browserAnnotation`、`BrowserWorkspaceService` 与 `BrowserTabControl` 只按本轮明确分享的选区 ID 返回截图。5 组定向单测通过，覆盖换对话、编辑、删除、取消、失败留稿、拒绝第 9 条和跨轮取图。macOS Electron 39.8.10 本机 HTTP 页复现 125% 错裁，修正 `vendors/browser-use/capture.ts` 后 80%、100%、125% 裁图首尾像素均命中绿色按钮，滚动 900 px 后回看对齐，按钮未触发，密码框和失效节点均无图。macOS 未签名包 `BROWSER-P3-NOTE` 另验暂存、编辑、删除均未发起模型请求，直接发送只交付当前批注，未提交的正文与其他勾选批注均保留。随后合并发送，模型只能取明确勾选的截图。批注依据截图偏好先预览，直接发送失败留稿，原版静态分支在保存或直发时再取图。未发送批注和页面引用只保存在原对话内存，可回看当前文档最近 32 处选区。[注册表单测](../../../desktop-app/src/renderer/src/runtime/ConversationChatRegistry.test.ts)验证带批注切走再返回及注册表重建。2026-12-15 [BROWSER-P3-06b](../../../desktop-app/tests/e2e/browser-workspace.e2e.ts) 正常关闭后用原账号重开线程，普通文字草稿保留，未发送的侧栏批注、加入输入框但未发送的批注及页面引用均未恢复。已发送批注由[原生输入适配器](../../../desktop-app/src/main/codexRun/CodexRunInputAdapter.ts)写入用户消息，直发文字仅写一次。重启后展示已发文字，不恢复批注选区、截图或控制权。旧消息中未保存的文字无法补回。未发送批注的行为与原包冷恢复离线回放一致，原版真实重启待验。 |

**沿用原编号的验收项**

- P0-05、P2-08、P3-03 共用[登录接管对照](#登录接管对照)。缺少有效的 Codex 原版会话时，保留现有保护，独立验证取消、隔离和迟到请求。
- P4-01～04 的[工程与平台结果](#本轮平台和工程结果)按同一代码提交列出 macOS、Windows 和 Linux 开发版、应用包及系统面板证据。
- P4-05、P4-06 保留[真实模型补测入口](#真实模型补测入口)。按约定暂缓付费运行，最终结论区分功能差异与缺少实测的项目。

**本轮静态复核**　对照固定版本 files.json 校验 A、C、S、M 的 SHA-256。另将原始 C、S 两个文件交由 REA JavaScript 分析器离线分析，证据 `ev_7c5d8afff37bc017c6233e2a544865f4d27a59368d96e4e58f47029d48a4a77e`。图覆盖不完整，表内行列来自原文件定向复查。该证据不包含原版运行结果。

### 任务和证据

表内「实测」指 DasWork 真实 Electron 页面或原生链路，模型按固定步骤响应。独立页面测试不启动模型。固定步骤能验证页面和工具结果，不能证明真实模型会自行规划。基准客户端以 `ccodex` 的 REA 静态证据为主，尚未完成同条件实机对照。

| 计划与旧编号 | 已接通的操作和证据 | 差异或未覆盖项 |
| --- | --- | --- |
| P0-01～04、06 | [能力对照](<DasWork 内置浏览器能力对照.md>)按 Codex `26.1007.30912` 的 IAB 分派与开关核对 22 个接口的 147 个成员，记录原文件位置、OpenCode 2.4.4 复用点、已有覆盖和验证条件。P1 独立入口检验页面驱动与 Main 分工。 | 成员数含父入口和条件能力。静态存在、默认可用、实机验证分开判断。 |
| P0-05、P2-08、P3-03 · 3.1 | `BROWSER-P3-LOGIN` 检查在原页等待用户、交还后快照、新标签以及重启后的测试登录态。等待交还时本轮不并发派发其他动作。 | Codex 对照环境未能建立可比的有效模型会话，见 `browser-session-routing-v1.json` 1058–1074。下表各格仍待对照。 |
| P1-01～05、P1-09 · 2.2 | [独立页面测试](../../../desktop-app/tests/e2e/browser-operations.e2e.ts)覆盖随机链接与价格、同名定位、组合条件、同源嵌套框架、两层开放式 Shadow DOM、替换节点、表单、中文、焦点、键鼠、滚动、拖动。通过 [BrowserPage](../../../desktop-app/vendors/browser-use/index.ts) 操作实际页面。 | P1-03a～d、05a～b 的实测见上表。只读解释器限受支持的语法及属性。跨源逐级授权，组件内部无法核验时截图拒绝。网页剪贴板限同轮同源顶层页，跨来源与跨轮未按原版实机核验。 |
| P1-06～07 · 2.3 | [页面事件](../../../desktop-app/src/main/browserUse/BrowserTabEvents.ts)先订阅再点击，关闭或取消后释放。实测网页 `alert`、`confirm` 和旧弹窗 ID 拒绝。覆盖视口、元素、整页、裁剪、坐标标注、后台画面与日志筛选。 | Electron 39.8.10 实测拒绝 `window.prompt()`，输入型弹窗只验协议。已测受控离页、键盘确认和五级日志。跨进程子页确认已测。缺手动取消离页入口和超出 Chromium 保留范围的日志。 |
| P1-08、P1-09 | [独立附加能力测试](../../../desktop-app/tests/e2e/browser-features.e2e.ts)核对视口边界和恢复、页面资源清单与打包、Google 文档类导出和 YouTube 字幕。无聊天的 BROWSER-P1-ROUTES 另验同名页、弹出页、跨页隔离和保留。 | 缓存未命中可在授权后重取，线上导出未实测。WebMCP 已测页面注册样例，CDP 仅验证有限只读命令和事件。Tinysky 未接入，详见 P1-08a～e。 |
| P2-01～03、07、09，P3-01、07 · 1.3、2.2、4.2 | [宿主测试](../../../desktop-app/tests/e2e/app-tools-host.e2e.ts)的 `BROWSER-P2-COMPARE` 仅给列表入口，读取两条随机详情，核对价格、前进后退、刷新、弹出页和关闭。`BROWSER-P2-REFS` 经真实宿主验证集合求值、修改被拒、控件重建与下轮重新发现。工作区单测检查越窗越对话，`APP-TOOLS-PROTOCOL` 检查真实动态工具请求和旧线程快照。 | 操作目标由当前对话显式选定。已验分离窗口移回和会话名称校验。真实 app-server 新建和沿历史派生子任务均可独立用页，见 P2-02a。 |
| P2-04～05、P3-02 · 1.5、2.1、2.3～2.5 | `BROWSER-P1` 检查指定 B、停止、编辑一次、重连不重放。`BROWSER-P2` 和 `BROWSER-P2-BACKGROUND` 解码实际图像，核对标签切换、收起、隐藏、最小化、首次后台加载及原页展示。`BROWSER-P2-COMPARE` 和 [工作区单测](../../../desktop-app/src/main/rightWorkspace/BrowserWorkspaceService.test.ts)覆盖收尾与续办。 | 正常结束时回收无标记临时页，续办页在下一次正常结束时重判。中断时保留已有内容，旧控制释放。子任务使用临时隐藏页，中断即回收，不影响父任务。 |
| P2-06、P3-04 · 3.2 | 策略允许时，引用标签或指定地址只授权对应来源。新来源需确认，端口不同另判。刷新、停止后迟到的批准无效。用户可分别撤销站点、通知和位置授权。`BROWSER-P3-EVENT` 验证撤销后拒绝读取、原页保留。 | 常规回归只对限定测试来源自动应答。Linux 两版另以原生窗口核对拒绝和允许。企业限制已用合成配置验证，缺真实租户、跨会话永久授权、第三方站点状态服务及四类原生设置提供方。 |
| P3-05 · 3.3 | `BROWSER-P3-CLIENT`、`BROWSER-P3-EVENT` 和事件单测核对选定文件、取消、下载内容与完成状态、超时和点击次数。AI 不能提供本机任意路径。 | 三平台两版的系统面板由独立用例验证。同名多文件与有条件的路径分享已测，跨站及框架媒体限制见 P3-05a。 |
| P3-06～07 · 3.4～3.5 | `BROWSER-P3-HISTORY`、`BROWSER-P3-CLIENT` 和 [历史单测](../../../desktop-app/src/main/rightWorkspace/BrowserActivity.test.ts)覆盖关闭、允许、拒绝、检索、时间界限、去重、清除。`BROWSER-P3-NOTE` 在一条消息发送元素和区域两条批注，分别回看，刷新后提示失效。占用调试器时普通聊天仍可用。 | 窗口历史默认保留最近 100 次访问，可改为 500 次，去掉查询串和片段。AI 查询默认关闭，开启后每次确认。批注每条消息限同页 8 处，回看依赖当前文档最近 32 处选区。可分享选区截图，缩放实测见 P3-06b。历史和共享开关重启后清空已实测。未发送批注重启后清空，已发送文字按普通消息恢复。 |

### 按接口核对功能与缺口

下表按 [Codex 基准 A](<DasWork 内置浏览器能力对照.md#证据范围与判定方法>) 的接口名和成员名索引。每个成员只列一次，同一组共享上方任务表的验收用例。已按原文件核对每个接口的成员集合，未遗漏或重复。受开关控制的能力以实际启用条件为准，只有操作入口或同名方法不能判定通过。工具动作见 [Main 定义](../../../desktop-app/src/main/browserUse/browserTool.ts) 和 [页面操作参数](../../../desktop-app/vendors/browser-use/operation.ts)。

<details>
<summary>展开全部 22 个接口、147 个成员的对应操作及差异</summary>

| Codex 接口 | 成员 | 任务 | DasWork 可执行的操作、限制和待验行为 |
| --- | --- | --- | --- |
| `Agent` | `browsers`、`documentation` | P2-07 | 当前对话的内置浏览器由宿主选定。指导随插件提供。 |
| `Browsers` | `get`、`getDefault`、`getForUrl`、`list` | P2-01 | 固定为本机内置浏览器，未实现多后端发现和偏好路由。 |
| `Documentation` | `get` | P2-07 | [插件指引](../../../desktop-app/resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/skills/browser-use/SKILL.md)和动态工具参数随版本发布。`capabilities.documentation` 返回当前调用说明，未另设通用文档检索。 |
| `Browser` | `browserId`、`documentation`、`nameSession` | P2-02a | 内置实例和指引随会话确定。`nameSession` 接受非空名称，不改变聊天或标签标题。 |
| `Browser` | `capabilities`、`tabs`、`history` | P2-02、P3-06a | `capabilities`、`list`、条件 `history`，分别查可用操作、当前对话标签和经用户批准的窗口历史。 |
| `Browser` | `user` | P0-02 | 基准 IAB 关闭，见下行。 |
| `BrowserUser` | `claimTab`、`getTabContext`、`openTabs` | P0-02 | 基准 IAB 不提供外部标签接管。 |
| `Tabs` | `get`、`list`、`new`、`selected` | P2-02 | `selectTab` 后用 `info`，其余同名。已测切换、指定目标、分离窗口焦点和续问。 |
| `Tabs` | `content` | P0-02 | 基准 IAB 关闭批量内容入口。 |
| `Tab` | `id`、`title`、`url`、`capabilities` | P2-02 | `list`、`info`、`capabilities`。标识只用于本对话。 |
| `Tab` | `back`、`close`、`forward`、`goto`、`reload`、`markDeliverable`、`markHandoff` | P2-03、05 | `goto` 用 `navigate`。标记用 `retain` 的 `deliverable` 和 `handoff`。其余同名。 |
| `Tab` | `ax`、`clipboard`、`content`、`cua`、`dev`、`dom_cua`、`playwright` | P1-03～08 | 对应各接口见下方。`ax` 指可选的操作后端，生成快照用的无障碍树不能证明该后端可用。 |
| `Tab` | `getJsDialog`、`screenshot` | P1-06、07 | 同名操作。网页弹窗响应为 `answerDialog`，限制见各类弹窗。 |
| `Tab` | `requestManualHandoff` | P0-05 | 基准 IAB 未开放此命令。DasWork `handoff` 等待用户交还的行为仍待实机对照。 |
| `AXAPI` | `click`、`drag`、`get`、`paste`、`performSecondaryAction`、`pressKey`、`scroll`、`selectText`、`setValue`、`typeText`、`write` | P1-08c | Tinysky 条件后端，默认关闭，未验证开启态。 |
| `ContentAPI` | `export` | P0-02 | 基准 IAB 关闭通用导出。 |
| `ContentAPI` | `exportGsuite`、`exportYouTubeTranscript` | P1-08d | 同名操作。内容和格式以隔离测试页验证，未登录第三方站点。 |
| `CUAAPI` | `click`、`double_click`、`drag`、`keypress`、`move`、`scroll`、`type` | P1-05b | 视口坐标、拖动路径、键盘与焦点操作。仅接受规定按键，未覆盖所有组合和缩放场景。 |
| `DomCUAAPI` | `click`、`double_click`、`get_visible_dom`、`keypress`、`scroll`、`type` | P1-05b | 以 `snapshot`、节点引用和 `locator` 操作。与基准 DOM 输出结构、全部滚动语义的等价性未证实。 |
| `CUAAPI` | `downloadMedia` | P0-02 | 基准关闭坐标下载入口。 |
| `DomCUAAPI` | `downloadMedia` | P0-02 | 基准关闭 DOM 节点下载入口。定位器另判。 |
| `PlaywrightAPI` | `domSnapshot`、`elementInfo`、`elementScreenshot` | P1-03、07 | `snapshot`、坐标 `read`、带标记的 `screenshot`。 |
| `PlaywrightAPI` | `evaluate` | P1-03a | `evaluate` 接受受限的 `expression` 和 JSON 参数 `arg`。范围与实测见 P1-03a。 |
| `PlaywrightAPI` | `frameLocator`、`getByLabel`、`getByPlaceholder`、`getByRole`、`getByTestId`、`getByText`、`locator` | P1-03c、P1-03d | `frame` 和 `locator`，实测同源、跨源、开放组件、槽位与封闭根保护。 |
| `PlaywrightFrameLocator` | `frameLocator`、`getByLabel`、`getByPlaceholder`、`getByRole`、`getByTestId`、`getByText`、`locator` | P1-03c | `frame` 由外到内选框架，再用 `locator`。实测独立进程子页、嵌套输入、换源与撤权。 |
| `PlaywrightAPI` | `expectNavigation`、`waitForEvent`、`waitForLoadState`、`waitForTimeout`、`waitForURL` | P1-06a | 等待使用 `wait`，`waitForEvent` 先订阅再点击。输入动作可带 `expectNavigation`，实测点击与按键触发的一次导航。 |
| `PlaywrightLocator` | `getByLabel`、`getByPlaceholder`、`getByRole`、`getByTestId`、`getByText`、`locator`、`filter`、`and`、`or`、`first`、`last`、`nth` | P1-03b | `locator`、`scope` 和组合步骤，首尾用 `nth` 的 0、-1。 |
| `PlaywrightLocator` | `all`、`allTextContents`、`count`、`getAttribute`、`innerText`、`isEnabled`、`isVisible`、`textContent` | P1-03b | 用 `read`。集合可计数、取文本和按下标定位，未返回全部定位器对象。 |
| `PlaywrightLocator` | `evaluate`、`evaluateAll` | P1-03b | `evaluate` 搭配 ref 或 locator 取单项，`evaluateAll` 搭配 locator 取集合。只读范围见 P1-03a。 |
| `PlaywrightLocator` | `check`、`click`、`dblclick`、`fill`、`press`、`pressSequentially`、`selectOption`、`setChecked`、`type`、`uncheck`、`waitFor` | P1-04、P1-05b、P1-06 | 双击、按键、选项和等待用 `double_click`、`keypress`、`select`、`wait`。按最终状态勾选。`pressSequentially` 已测逐键与中文事件，键位组合受限。 |
| `PlaywrightLocator` | `downloadMedia` | P3-05a | `downloadMedia` 支持框架内及跨来源 HTTP(S) 和顶层同源 Blob，完成后返回路径。 |
| `PlaywrightDownload` | `path` | P3-05a | 普通 `waitForEvent` 下载的 `downloadPath` 绑定当前文档的下载标识，用户另行批准才返回本机路径。 |
| `PlaywrightFileChooser` | `isMultiple`、`setFiles` | P3-05a | `waitForEvent` 返回多选标记和一次性句柄。`setFiles` 由用户选取，已验多文件。三平台两版另验系统选择、保存单文件。 |
| `TabClipboardAPI` | `read`、`readText`、`write`、`writeText` | P1-05a | `clipboardRead`、`clipboardWrite`、文本 `paste`。按同轮同源页接管网页剪贴板接口，结束时恢复，不访问系统内容。 |
| `TabDevAPI` | `logs` | P1-07a | `logs`，可按级别、内容和数量过滤。 |
| `AlertDialog` | `type`、`dismiss` | P1-06a | 实测识别和关闭。 |
| `BeforeUnloadDialog` | `type`、`dismiss` | P1-06a | 受控主框架触发离页和自动同意。非工具操作的原生视图实测阻止离开，未测用户手动取消。 |
| `ConfirmDialog` | `type`、`accept`、`dismiss` | P1-06a | 实测同意、拒绝和旧标识失效。 |
| `PromptDialog` | `type`、`accept`、`dismiss` | P1-06a | 仅有协议测试。此 Electron 版本的 `window.prompt()` 不可用。 |

</details>

### 登录接管对照

| 客户端和对象 | 接管前 | 等待交还时新请求与在途请求 | 交还后 |
| --- | --- | --- | --- |
| Codex 登录页 A | 未观测 | 未观测 | 未观测 |
| Codex 同源页 B | 未观测 | 未观测 | 未观测 |
| Codex 异站页 C | 未观测 | 未观测 | 未观测 |
| Codex 独立对话 D | 未观测 | 未观测 | 未观测 |
| DasWork 登录页 A | 原稿可读，用户控制前已选中 | 同一轮新建、列页、读取、输入、等待和导航返回 browser_busy。另测输入已经在途时，接管请求也被拒。结束授权或撤权取消等待，解除条件后无补写 | 测试端在页内完成无凭据登录，原交还标识生效一次，登录状态可读，原稿保留。中断或释放后迟到交还失败 |
| DasWork 同源页 B | 与 A 同源，原稿可读 | 切到 B 的新请求被拒，未向 B 提交后续操作 | 原稿未变。撤销 A 时同源授权失效 |
| DasWork 异站页 C | 另行授权，原稿可读 | 切到 C 的新请求被拒，未向 C 提交后续操作 | 原稿未变。撤销 A 不影响 C 的站点许可 |
| DasWork 独立对话 D | 可列页、读取 | A 等待交还时可列页、导航、等待、输入并读回 | A 中断后 D 仍能读回已追加的内容 |

同一条件下的 DasWork 请求由 [BROWSER-P1-ROUTES](../../../desktop-app/tests/e2e/support/browserRoutes.ts) 直接送达真实 Main，分别核对页面和服务端结果。`BROWSER-P3-LOGIN` 的本地模拟模型等待交还期间没有发起新动作，不能据此判断拒绝或排队。原版依据 R `browser-session-routing-v1.json` 1058–1074，指定版本缺少可用的模型授权会话，未把其他版本或静态片段当作实测。

取得可用的对照会话后，分别验证交还与中断，按列页、读取、输入、导航和等待，在相同版本和隔离页面下记录每次请求的发起时间、执行或拒绝、延迟或取消、页内计数和交还状态。不能把「未发起」解释为「已拒绝」。不保留登录内容。

### P1-09 和 P4-06 逐项复核

**P1-09 独立验收**　不启动聊天，运行 [OPERATIONS](../../../desktop-app/tests/e2e/browser-operations.e2e.ts)、[INPUT](../../../desktop-app/tests/e2e/support/browserInputEvents.ts)、[FILES](../../../desktop-app/tests/e2e/support/browserFileTransfers.ts)、[FEATURES](../../../desktop-app/tests/e2e/browser-features.e2e.ts) 和 [ROUTES](../../../desktop-app/tests/e2e/support/browserRoutes.ts)。五组均通过。复查发现首组原先只取一条详情，已补第二条和禁止提交断言，单独复测通过。INPUT、FILES 从 OPERATIONS 入口收集，ROUTES 从 FEATURES 入口收集。独立用例中，页面操作和 CDP 经过真实 Electron，路由及文件用例使用测试宿主，确认应答、允许来源、选择及保存位置、受管策略与第三方内容来自隔离样例。

**P4-06 核对方法**　原任务见下表。20 个补充子任务的分支证据、复用位置、断言和限制见[补充任务](#补充任务与上轮缺口)。A、C、S、M、R 以及 OpenCode 的 P、G 见[对照依据](<DasWork 内置浏览器能力对照.md#证据范围与判定方法>)和[复用定位](<DasWork 内置浏览器能力对照.md#三方复用定位>)。表中用例省略 `BROWSER-`。通过只指写明的版本、路径及断言。

<details>
<summary>展开 37 项原任务的结果与边界</summary>

| 原任务 | 依据、复用和实现 | 本轮核对结果 |
| --- | --- | --- |
| P0-01 | R 固定目录、文件清单和 A/C/S/M | 同版四份摘要匹配，按差异回查原文件，未用本机新版代替。 |
| P0-02 | A、S 999、8846、C 9、M 1001 | 已列分派、条件开关与关闭项，见接口表。 |
| P0-03 | P rpc、tools、connection，G chromium、pane、refs、capture 等 | 已按操作包、Main、工作区定位，沿用 2.4.4 MIT 来源和项目许可文件。 |
| P0-04 | A 与[接口表](#按接口核对功能与缺口)、旧编号及各分支断言 | 对照 22 个接口和 147 个成员。成员名已核对，条件能力的未验分支仍单列。 |
| P0-05 | R 路由报告、[登录对照](#登录接管对照) | 原版无可比会话，A～D 不作推断。与 P2-08、P3-03 共用缺证。 |
| P0-06 | P connection、G pane，BrowserWorkspaceService、BrowserTabControl、BrowserPage | P1-OPERATIONS 跳转返回，P1-INPUT 等待中关页，P1-ROUTES 取消和重新发现通过。 |
| P1-01 | P tools、G chromium，browserOperationsHost | P1-OPERATIONS 仅给列表和名称，页面链接、两价及服务端记录互相核对。 |
| P1-02 | A Tab、G refs，BrowserPage、Main 导航历史 | P1-OPERATIONS 按名称访问两条随机详情，核对第一条、第二条入口及 302 落地页的次序，返回、前进、刷新取价和旧引用拒绝通过。P1-INPUT 验同页导航及超时后次数。 |
| P1-03 | C/S 与 G 快照、引用和子目标，见 P1-03a～d | P1-OPERATIONS 读取和定位通过。只读表达式、异源和封闭根范围有差异。 |
| P1-04 | A PlaywrightLocator、G chromium，element、input | P1-OPERATIONS 核对中文、勾选、下拉、富文本和重建。隐藏和禁用超时，只读拒绝，遮挡未点穿，原值与事件计数均未变。 |
| P1-05 | G keys、cdp，见 P1-05a～b | P1-INPUT、P1-ROUTES、P1-OPERATIONS 核对输入、缩放、滚动、拖动和粘贴。保留按键及共享范围差异。 |
| P1-06 | G dialog-machine、file-choosers，见 P1-06a、P3-05a | P1-INPUT、P1-OPERATIONS、P1-FILES 核对事件、导航、确认和取消。prompt 仅验协议。Linux 另验异源子框架 confirm 和未接管时的离页阻止。 |
| P1-07 | G capture、diagnostics，见 P1-07a | P1-OPERATIONS 解码截图，P1-ROUTES 分级核对日志。历史限 Chromium 保留的本轮内容。 |
| P1-08 | S/M 清单、G 连接，见 P1-08a～e | P1-FEATURES、P1-ROUTES 开关、授权、资源和多页断言通过。CDP 限定，WebMCP 与导出用样例，AX 缺后端。 |
| P1-09 | 五组独立用例与 A 成员表 | 已核对，按上述差异和环境逐项保留缺口。 |
| P2-01 | C 浏览器分派、P rpc，browserTool 和 DynamicAppToolRegistry | APP-TOOLS-PROTOCOL 实际调用和 browserTool 单测通过，仅原生注册。 |
| P2-02 | M 路由、P connection、G pane，见 P2-02a | P1-ROUTES、P2-REFS 和工作区单测验证同名页、焦点变化、移窗与隔离。Linux 修复分离窗口关闭时的崩溃。P2-02a 通过真实 app-server 验证两个独立子任务。 |
| P2-03 | A Tabs 和 Tab、G refs，BrowserConversation | P1-ROUTES、P2-COMPARE、P2-REFS 切页、弹出、关闭、重查与换文档拒绝通过。 |
| P2-04 | M 轮次清理、G pane，见 P2-04a | P1、P1-ROUTES 验证中断、在途请求取消和手动编辑，attach 不重放写入。缺原版结束授权入口对照。 |
| P2-05 | M 保留标记、G pane，BrowserTabControl | P2-COMPARE、P2-BACKGROUND 和工作区单测核对用户页、交付、续办、临时页。父子隔离仅有宿主模拟路由。 |
| P2-06 | S 站点策略、G site-permissions，见 P2-06a | 工作区单测和 P1-ROUTES 核对拒绝优先、撤权及迟到响应。没有真实企业和外部站点状态服务结果。 |
| P2-07 | C 文档、P tools，内置 Skill、原生工具快照 | APP-TOOLS-PROTOCOL 核对旧线程快照，P3-NOTE 核对调试器占用后聊天可用，插件锁校验通过。 |
| P2-08 | R 路由、G pane，BrowserTabControl | P1-ROUTES 区分新请求、在途操作、交还和中断。没有改变现有暂停范围。 |
| P2-09 | M 会话和保留、P connection，真实 app-server 和 Main | P1、P2-REFS、P2-COMPARE 分别核对写入次数、求值、随机价格与续问，模型按脚本响应。 |
| P3-01 | 基准标签引用指引、G pane，App、ConversationChatRegistry | P1 定向 B、P2-REFS 次轮无引用、注册表单测通过。 |
| P3-02 | M 活动状态、G agent-rendering，BrowserWorkspace | P2、P2-BACKGROUND 和 P1 核对后台最新画面、展示同页、停止与手动编辑。Windows 和 Linux 由 BrowserTabControl 在后台输入和截图期间临时挂载原视图，结束后卸载仍隐藏的视图。P2-COMPARE 两版通过。 |
| P3-03 | P0-05、P2-08 同组，BrowserWorkspace 交还入口 | P3-LOGIN 验证用户交还前后模型请求数、原页登录态及同账号新页和重启。原版待验。 |
| P3-04 | R 设置与提示、G site-permissions，见 P3-04a | P3-CLIENT、P3-EVENT 和工作区单测核对设置、提示和撤销。自有设置覆盖通知和定位。联系人、密码、扩展和完整站点设置缺原生提供方。 |
| P3-05 | A 文件接口、G files，见 P3-05a | P1-FILES、P3-CLIENT、P3-EVENT 验证测试指定路径和服务端字节。DIALOG 在三平台两版核对原生面板与单次传输。 |
| P3-06 | M 历史、R 批注、G comment，见 P3-06a～b | P3-HISTORY、P3-LOGIN 和 P3-NOTE 分别检查授权、保留、发送和回看。历史与批注存在范围差异。 |
| P3-07 | M 展示与清理、G pane，聊天工作区 | 复用 P2-09 的同次运行，另核对画面、手动草稿、停止反馈和续办后的标签列表。 |
| P4-01 | 下方工程记录和用例发现 | 候选差异与产物分开识别，旧版仅留历史。 |
| P4-02 | macOS 两种构建、P1～P3 和 DIALOG | 独立 5 项、开发版 12 项、应用包 10 项通过，另在解锁桌面用手动模式操作两版原生面板通过。Swift 自动输入路径未成功。 |
| P4-03 | Windows 现有工作流及 --list | 核验 Windows 作业实际 SHA。独立 5 项、开发版与应用包各 11 项通过，均含原生面板。 |
| P4-04 | Linux 真桌面及原生文件面板 | Debian X11 桌面独立 5 项、开发版与应用包各 10 项通过，另各验原生 GTK 文件面板通过。 |
| P4-05 | LIVE-P1、LIVE-P2 | 仅检查发现，依约暂缓运行。 |
| P4-06 | 37 项、20 个子任务及接口表 | 尚未完整对齐。下方按原因列出缺口，补齐后逐格复测。 |

</details>

#### 仍需补齐的行为

- **缺少实现**　Tinysky AX 后端和启用时的互斥逻辑，原生联系信息、密码、扩展和完整站点设置提供方，管理端受限站点配置和下发。四类设置需原生接口支持，直接打开内部网址在本版 Electron 均失败。原版未证实的许可期限和恢复条件保持待核实。
- **行为有差异**　求值语法、样式和输出限额，集合对象、键位与 DOM 输出，封闭组件截图保护，同轮同源顶层剪贴板，日志缓存，有限 CDP，用户所选文件和仅顶层同源 Blob，窗口历史默认 100 次、可选 500 次，批注截图偏好、失败留稿与每条 8 处、每文档 32 处的上限。仅在真实页面和获准来源扩大覆盖，不能靠放开任意脚本、路径、调试命令或跨窗口数据解决。
- **仅协议、样例或缺实测**　原版登录 A～D、原版结束授权、原版跨进程与封闭组件边界、真实 WebMCP 提供方、原生 prompt 和手动取消离页、线上文档及字幕、真实企业租户、持久化寿命和真实模型。原生站点、历史、WebMCP 和 CDP 确认框的补测仅覆盖 Linux。
- **基准 IAB 关闭**　外部用户标签、批量取内容、通用导出、坐标及 DOM 节点下载、直接调用手动交还等见 A、S、M 和接口表。按定位器下载、条件 AX 和客户端登录流程另行判断。

### 本轮平台和工程结果

**2026-12-15 · #30 和 #31**　macOS x64 开发版。桌面运行环境需能找到 `codex 0.162.0`，旧版本会被启动检查拒绝。本机复用已缓存的 Electron 与公开版 Codex。npm 和 pnpm 锁文件的 CLI 及六个平台包版本、完整性摘要均一致。未做全新联网安装或应用打包。

- `npm test` 的 Vitest 3547 项通过，2 项跳过。发布合约、参考分析、验证脚本分别通过 46、10、23 项。最后调整批注文字与站点复核后，按影响范围重跑 29 个文件，576 项通过。
- `lint` 0 错误、498 条警告，类型检查与开发版构建通过。AI-free client 的 `qa` 62 项通过。已核对生成协议哈希、真实 app-server 合约、运行时边界及内置插件资源。
- 浏览器、宿主工具、审批及恢复的 Electron 用例 33 项通过，需操作系统对话框的 `BROWSER-DIALOG` 默认跳过。加强同名页互选和页面释放断言后重跑两种子任务、受限页、批注重启、页面操作共 5 项，全部通过。两组有重叠。

**历史验证 · 2026-12-14 及以前**

**P4-01 候选版本**　基于 `782896ac81391c3c65ef81b8ae3174fff9e32362` 的 [33c4d3e8b](https://github.com/Linnanli/dasWork/commit/33c4d3e8b10e8c4949167f6fd03a22bb6f0f3bed)，验收分支 `codex/daswork-browser-acceptance`。原分支未改写。71 个桌面改动文件的汇总 SHA-256 为 `44de084279d963cb4fbc19dc8f827e52f34436698c4d2ba369eb6ab7945b55e9`。对相对上轮变化的 desktop-app 文件按仓库路径字节排序，每项串接路径、零字节和文件内容 SHA-256 原始 32 字节，再取整体摘要。文档单独提交。

- `lint` 通过，0 错误，499 条警告。另查变更的浏览器包文件和新增端到端断言均通过。手动把检查扩到通常忽略的整个操作包时，未变更的 refs.ts、snapshot.ts 仍有 11 处缺少显式返回类型。
- `typecheck` 通过。`npm --prefix desktop-app test` 的 Vitest 320 个文件共 3526 项通过、2 项默认跳过，另有发布合约、参考分析和协议脚本 45、10、23 项通过。工作区和浏览器定向测试 210 项通过，计入前述覆盖。后台挂载改动后另复测 2 个文件 51 项通过。AI-free client 的 `qa` 通过 59 项。
- 内置插件 9 个文件、原生运行时边界、生成协议与本机 app-server 合约检查通过。未改 Rust app-server。复用了锁文件的 Acorn 8.17.0 解析只读查询，因主进程运行时需要，改列为生产依赖。首次检查缺本地表格模块，按锁文件补装后重跑通过。
- macOS 26.5.2 x64，Node 22.23.2、Electron 39.8.10，`electron-vite build` 和 `electron-builder --dir --mac --publish never` 通过。未签名应用包 `app.asar` 的 SHA-256 为 `c2233a29f47bdc961c799490a3996d87a185b2626db22dc5d595116767e137ac`。逐字节核对 503 个 out 构建文件（排除 Finder 元数据）、插件清单、锁文件与 browser-use 指引，一致。包内 Acorn 版本一致。
- `--list` 核对独立用例 5 项、开发版 12 项（含宿主协议 2 项）、Windows 每版 11 项（含系统面板 1 项）和真实模型 2 项。普通端到端使用本地模拟模型，真实 Electron、app-server 和隔离测试站点。开关与授权样例独立注入，正式默认不启用可选调试和 WebMCP。

| 平台与任务 | 独立页面 | 开发版 | 应用包 | 系统文件面板 |
| --- | --- | --- | --- | --- |
| P4-02 macOS | 5 项通过（31.7 秒） | 浏览器 10 项及宿主协议 2 项通过（4.5 分） | 未签名 DasWork.app 浏览器 10 项通过（3.9 分），工具冒烟通过 | 另跑两版，各 1 项通过（41.5 秒、1.3 分） |
| P4-03 Windows | 5 项通过（36.7 秒） | 11 项通过（2.7 分） | win-unpacked/daswork.exe 11 项通过（2.4 分） | 各含 1 项 Win32 面板，已计入各 11 项 |
| P4-04 Linux | 5 项通过（41.4 秒） | 浏览器 10 项通过（4.0 分） | linux-unpacked/daswork 10 项通过（3.4 分），工具冒烟通过 | 另跑两版，各 1 项通过（20.2 秒、19.6 秒） |

**共用断言**　两版均核对输入、焦点、缩放、切页、隐藏、实际最小化前后窗口状态及截图内容、登录和重启、权限、批注、跨页比价、中断和续办。独立页面不计入各版。六次 [BROWSER-DIALOG](../../../desktop-app/tests/e2e/browser-workspace.e2e.ts#L567) 均由测试页触发原生选择和保存面板。每次使用独立临时目录，选取 `selected.txt`，服务端恰收到一次 20 字节的 `browser-only-fixture`，`result.txt` 的实际目录、名称、完成状态、16 字节的 `browser-download` 及列表「已完成 · 16 / 16」均匹配。该用例没有模型请求，不代表 AI 能选择本机路径。

**macOS**　解锁桌面使用 `DASWORK_BROWSER_NATIVE_DIALOG=1`，在图形界面操作测试进程的系统面板，开发版及应用包分别通过。早期锁屏时 Swift 脚本失败，解锁且辅助功能已获授权后仍未能输入路径。手动模式最初也有操作超时，最终沿用同一用例和原超时通过。这里只确认真实选择与保存，Swift 自动化仍有问题。

**Windows**　仅触发 [windows-browser 作业](https://github.com/Linnanli/dasWork/actions/runs/49229894385/job/151451109595)，`windows_browser=true`。已核对实际 SHA 为 `33c4d3e8b10e8c4949167f6fd03a22bb6f0f3bed`。Windows 10.0.26100.0 交互会话 2，使用工作流构建的目录包与 `DASWORK_BROWSER_NATIVE_DIALOG=windows`。普通 desktop-test-plan 作业跳过。工作流入口和参数见[验证入口](#验证入口)。结果以构建作业、提交与执行路径追溯，未另存 Windows 包摘要。

**Linux**　隔离的 QEMU 虚拟机，Debian 12.15 x86_64，X11 会话，Xorg 21.1.7 虚拟显示器 1440×900，Openbox 3.6.1，独立会话 D-Bus，已解锁 GNOME Keyring 42.1。先前缺桌面标识时安全存储报错，参照项目桌面脚本设置 `XDG_CURRENT_DESKTOP=GNOME` 并验证密钥环可用，未降级到明文。未用 Xvfb。以 `git archive` 核对源提交，Node 22.23.2、Electron 39.8.10，按锁文件安装，校验固定 CLI 后构建，`electron-builder --dir --linux --publish never` 生成目录包。`app.asar` SHA-256 为 `ccb5286551791d62ffd822b89c00deadde17c1de295095b36d2bff677c88138a`，503 个构建文件和 3 份插件相关文件比对一致，包内 Acorn 8.17.0。原生面板用 `DASWORK_BROWSER_NATIVE_DIALOG=1`，临时 X11 驱动限定测试进程树和临时目录，在 GTK 窗口选择和保存。未覆盖 Wayland、门户选择器和物理显卡。

#### Linux 补测

下述为 `33c4d3e8b` 的独立补测，未改动候选代码，不计入上表常规用例。补测脚本在临时桌面运行，未加入默认 CI。复用 [本地测试站点](../../../desktop-app/tests/e2e/support/browserFixture.ts)、[真实窗口授权](../../../desktop-app/src/main/rightWorkspace/registerRightWorkspaceIpc.ts)和 [BrowserFeaturePolicy](../../../desktop-app/src/main/browserUse/BrowserFeaturePolicy.ts)。测试数据只来自回环页面，禁用截图和跟踪。

- **BROWSER-LOCAL-CONFIRM**　开发版 32.7 秒、目录包 31.4 秒通过。使用本地模拟模型、真实 app-server 和独立测试账号。仅为该测试进程设置 `DASWORK_BROWSER_ALLOWED_FEATURES=webmcp,cdp`、`DASWORK_BROWSER_WEBMCP_ENABLED=1`、`DASWORK_BROWSER_FULL_CDP_ACCESS_ENABLED=1`。X11 驱动核对测试进程树、活动窗口、标题和预期次序。两版各 8 次真实对话框，未替换 `showMessageBox`。
- **历史和站点**　打开两张同名测试页，移除引用，单独启用查询。同轮两次同词查历史，首次拒绝返回 `history_denied`，仅本次允许返回一条，核对标题、网址、时间。拒绝新页面站点访问后重试，同轮两次 `navigation_denied`，未再次弹窗，服务端仍只有最初两次加载。下一轮同源新页再请求，允许后成功打开并读到搜索页。
- **受限诊断和 WebMCP**　布局读取先拒绝返回 `permission_denied`，再允许得到正的视口宽度。测试页注册报价工具，同一注册句柄首次拒绝计数为 0，再允许输入 5 返回 35，页内计数为 1。首轮尝试读取非白名单属性 `data-calls` 返回 `readonly_violation`，改用页内可见文本复核计数。该页只模拟工具提供方。
- **只读求值**　页面放置相邻的 one 和 two，按名称和类均找到 2 项。临时 Range 起点移至第二项后，起点比较为 1，前一点与当前点分别为 -1、0，起始偏移 1，取文为 two，矩形非空。
- **弹窗和离页**　复用 [独立宿主](../../../desktop-app/tests/e2e/support/browserOperationsHost.ts) 另测 3 次。子框架与主页面进程不同，子页 confirm 触发 `user_required`，测试端通过 Playwright 拒绝后页面返回 no，点击计数 1，主页无待处理句柄。主页面非工具离页的混合测试中，Playwright 执行 dismiss 时提示 `No dialog is showing`，只监听不应答又出现导航等待超时。改用 [原生视图](../../../desktop-app/src/main/rightWorkspace/browserNativeViews.ts) 排除测试调试器，以 WebContents.sendInputEvent 发送一次鼠标点击，3 次均触发一次 beforeunload 和一次 will-prevent-unload，地址与原稿不变，目标请求为 0。这只证明阻止离页，没有验证用户手动点取消。

#### 本轮失败与修复（2026-12-14，旧候选）

- [6a414a3fde](https://github.com/Linnanli/dasWork/actions/runs/49220662310) 的 Windows 独立用例 4/5，未展示的跨进程框架截图不可用。两版各 10/11，P2-COMPARE 均在取得首个引用后失败。独立测试改用 `showInactive()` 让跨进程画面绘制，隐藏与最小化保留在 P2 场景。为输入和截图临时挂载原生隐藏视图，补充失败检查点和释放断言。未单独隔离首轮比价失败的唯一原因。[75e4598af](https://github.com/Linnanli/dasWork/actions/runs/49223656670) 和补充长文本与 Range 后的 [8df69ac50](https://github.com/Linnanli/dasWork/actions/runs/49225444677) 均复测 5、11、11 项通过。
- `8df69ac50` 的 Linux P1-ROUTES 在刚分离就移回页面时出现 Electron 原生崩溃，重跑 3 次失败 2 次。仅隐藏窗口仍会失败。[browserNativeViews.ts](../../../desktop-app/src/main/rightWorkspace/browserNativeViews.ts) 在 Linux 的 close 事件内同步移除视图和监听，再在下一轮事件循环销毁仍存活的空窗口。修复后定向重复 15 次均通过，提交 `33c4d3e8b` 再按上表重建和验收。

#### 最终判定

**P4-05 真实模型**　BROWSER-LIVE-P1 和 BROWSER-LIVE-P2 均被发现。按约定暂缓付费运行，待测试账号和费用授权具备后再核对 1.1、1.2、1.4，见[补测入口](#真实模型补测入口)。

**P4-06 交付判定**　见[逐项复核](#p1-09-和-p4-06-逐项复核)。未验签名、安装、升级及公开发布门禁。

**历史记录，2026-12-14 上轮 `782896ac8`**　macOS 开发版 14 项（含当时 2 项独立测试和 2 项协议）、未签名包 10 项通过。旧包摘要为 `6656264f97ceddb030281b9f153f81265182a6b45e2e50a59369c62972b308f3`。旧版在打包测试与全量单测并行时出现过 HELPER_PROBE_FAILED 和后台用例超时，串行复测两次通过，未确认根因。本轮沿用串行执行，不合并旧版计数。

### 历史编号的验收标准

原 18 个验收点共用 8 组操作。组内共用测试环境和证据，编号独立判定。下列标准保留原编号，出现语义变化时以本轮执行计划和上表为准。

#### 共用准备

准备同网址、同标题、草稿不同的 A 和 B。测试页能暂停第二步，显示版本标记并统计输入和加载次数。只用测试数据，登录期间关闭截图和敏感跟踪。

沿用 Codex `26.1007.30912` 的引用、显示、清理指引及 `browser-session-routing-v1.json`。必要时用相同页面、权限和步骤对照实测，注明版本差异。

#### 旧编号 P1　macOS 试用

| 流程 | 合并操作 | 通过条件 |
| --- | --- | --- |
| 真实对话 | **1.1** 新对话引用 B，读出独有标记。**1.2** 要求在 B 原稿末尾加“已核对”，发送后切到 A。**1.4** 在第二步等待期间点击聊天中的“停止”，手动编辑 B。 | 真实模型经 app-server 调用宿主工具。只在 B 点击并追加一次，A 不变，两页均未重载。用户能立即接手，手动输入保留。 |
| 自动回归 | 恢复原先没有浏览器工具的旧会话。**1.3** 分别在关闭 B、B 跳转到新文档、切换窗口或会话后使用旧引用。**1.5** 分别测试执行中重连和停止后重连。后者在等待期间点击“停止”，重连后解除等待。 | 旧会话不补发工具。过期和越权请求被拒绝，不读写替代页。重连不新增轮次，不重放操作。停止后无迟到的点击或输入。 |

#### 旧编号 P2　后台执行与标签管理

| 流程 | 合并操作 | 通过条件 |
| --- | --- | --- |
| 后台操作 | **2.1** 后台检查后在同一轮展示原页。**2.2** 等待异步表单，滚动、点击、输入后让控件重建。**2.3** 切走标签、收起面板、隐藏窗口后分别截图。 | 后台不抢焦点，展示时保留输入和滚动位置。重建后旧引用失效，不误点或重复提交。截图须包含目标页最新标记，不能是空白、旧帧或其他页。截图失败不重放编辑。 |
| 标签回收 | **2.4** 本轮改变一次标签保留标记，再结束任务。**2.5** 分别检查子任务结束、空闲和归档。 | 用户页保留，交付与续办以本轮最后标记为准，清理其余临时页，下一轮不沿用旧标记。子任务结束不影响父任务权限，空闲释放控制，归档后旧引用失效。 |

#### 旧编号 P3　常用客户端功能

| 流程 | 合并操作 | 通过条件 |
| --- | --- | --- |
| 登录与权限 | **3.1** 暂停操作让用户登录并交还，核对新标签和重启后的登录状态。**3.2** 允许、拒绝、撤销权限，再跨站或结束等待。 | 登录期间 AI 不操作、不采集凭据。交还后可继续原任务。登录范围与对照一致，越权或已撤销的操作被拦截。 |
| 文件传输 | **3.3** 选择文件上传，下载已知内容并检查下载列表，另测取消和失败。 | 仅上传已选文件，下载内容和状态一致。取消不提交，失败原因可定位。 |
| 历史与批注 | **3.4** 查看设置，检索、重开和清除历史。**3.5** 选中元素或区域，编辑批注发到聊天，更换文档后重开引用。 | 设置与保存范围一致，AI 不自动获得全部历史。批注关联正确页面和选区，目标失效时提示，不误指其他页面。 |

#### 旧编号 P4　跨平台交付

| 流程 | 合并操作 | 通过条件 |
| --- | --- | --- |
| 平台复验 | **4.1** 集中核对 macOS、Windows、Linux 下的输入、焦点、后台截图、登录和文件对话框。**4.2** 复用关闭页面和断连结果，补测工具不可用。 | 区分系统、开发版和安装包，核对真实桌面最小化表现。工具失效时明确报错，旧引用保持失效，不能绕过授权，普通聊天可继续。失败项修复后在当前版本复测。 |

## 验证入口

在 `desktop-app` 完成构建后，从该目录执行以下命令。用例使用隔离账号、本机网页、真实 Electron 和 Codex app-server，模型响应由测试服务提供。登录和文件用例关闭截图与跟踪。

```sh
npm run build
npx playwright test tests/e2e/browser-operations.e2e.ts tests/e2e/browser-features.e2e.ts --grep BROWSER-P1- --reporter=line
npx playwright test tests/e2e/app-tools-host.e2e.ts tests/e2e/browser-workspace.e2e.ts tests/e2e/browser-children.e2e.ts --grep 'BROWSER-P|APP-TOOLS-PROTOCOL' --reporter=line
```

- [宿主工具回归](../../../desktop-app/tests/e2e/app-tools-host.e2e.ts)覆盖 P1、P2 和归档。[浏览器客户端回归](../../../desktop-app/tests/e2e/browser-workspace.e2e.ts)覆盖 P3 和工具占用。两组共用[同名标签测试页](../../../desktop-app/tests/e2e/support/browserFixture.ts)。Linux 的 `xvfb-run` 环境只检验切换标签、收起面板和隐藏窗口，报告标注缺少真实最小化证据。桌面环境须额外断言窗口在截图前后保持最小化。
- 复验应用包时，把环境变量 `DASWORK_PACKAGED_APP_EXECUTABLE` 设为该平台应用的可执行文件绝对路径，再运行聊天和浏览器面板两组用例，筛选使用 `--grep BROWSER-P`。独立页面只测一次。测试会断言 `app.isPackaged`。macOS 本地未签名应用可用 `CSC_IDENTITY_AUTO_DISCOVERY=false ./node_modules/.bin/electron-builder --dir --mac -c.electronDist=node_modules/electron/dist` 生成，执行文件为 `dist/mac/DasWork.app/Contents/MacOS/DasWork`。
- Linux 在有窗口管理器、会话 D-Bus 和已解锁系统密钥环的桌面运行。用 `./node_modules/.bin/electron-builder --dir --linux -c.electronDist=node_modules/electron/dist` 生成测试包，执行文件为 `dist/linux-unpacked/daswork`。Openbox 会忽略全屏窗口的最小化请求，用例先退出全屏，再检查最小化和截图结果。
- Windows 可在仓库根目录用 `gh workflow run desktop-test-plan.yml --ref "$REF" -f windows_browser=true` 单独触发 [Windows 浏览器验收](../../../.github/workflows/desktop-test-plan.yml)。`REF` 选含目标代码和该工作流的已授权分支或标签，无需专用分支。作业使用本地模拟模型，依次运行开发版和 `dist/win-unpacked/daswork.exe`，各检查 10 项浏览器场景和 1 项原生对话框。独立页面用例只运行一次。默认的 Ubuntu 工作流仍按原条件运行。
- 原生窗口单独复验。设置 `DASWORK_BROWSER_NATIVE_DIALOG=1` 后运行 `npx playwright test tests/e2e/browser-workspace.e2e.ts --grep BROWSER-DIALOG --reporter=line`。在系统选择器选日志所示目录的 `selected.txt`，再将 `result.txt` 保存到同一目录。用例核对上传内容、下载字节和列表，并清理临时目录。未完成选择时不能把自动指定路径的用例算作原生窗口通过。
- macOS 在已解锁且有辅助功能授权的测试桌面下用 `DASWORK_BROWSER_NATIVE_DIALOG=macos` 运行原生面板用例。[辅助脚本](../../../desktop-app/tests/e2e/support/browser-file-dialog.swift)只操作测试进程的对话框。
- Windows 作业使用 `DASWORK_BROWSER_NATIVE_DIALOG=windows`。[Win32 脚本](../../../desktop-app/tests/e2e/support/browser-file-dialog.ps1)只操作归属测试 Electron 进程的可见原生对话框，不使用全局按键或剪贴板。找不到窗口、选错文件或不能保存时用例失败。
- 跨模块改动在仓库根目录运行 `npm --prefix desktop-app run lint`、`npm --prefix desktop-app run typecheck`、`npm --prefix desktop-app test`。改动 AI-free client 时另跑 `qa`。合约与发布检查按[验证参考](../../agent-development-guide.md#排障与验证)执行。全量桌面端到端入口为 `npm --prefix desktop-app run test:e2e -- --reporter=line`。
- 真实模型验收要求在测试页核对实际变化。模拟模型和通用 R01–R06 不替代浏览器实测。

## 历史验收记录（截至 2026-12-13，仅旧版）

**旧版结论（2026-12-13）**　macOS、Windows 和 Linux 的开发版及未签名应用包均通过 7 项浏览器场景和原生文件选择、保存检查。真实付费模型验收（1.1、1.2、1.4）按约定暂缓。DasWork 登录交还和重启验证通过，尚未与 Codex 实机对照（3.1）。公开发布条件未验证。

三端均使用 Electron 39.8.10 和 Codex app-server 0.158.0-alpha.2.1。宿主工具回归从 Renderer 经 preload、Main、AI-free client 到本机 app-server 和模拟模型，浏览器调用经原生动态工具返回。单测另行标明。

| 场景编号 | 结果 | 证据 | 未解决差异 |
| --- | --- | --- | --- |
| 1.1、1.2、1.4 | 自动回归通过，真实模型未验证 | BROWSER-P1 的首个模型请求不含网址，切到 A 后只读取 B 的随机标记和草稿。B 点击、追加各一次，两页各加载一次。等待中停止，手动输入保留。 | 真实模型还需自主选择工具、读出标记、执行并停止。 |
| 1.3 | 通过 | [页面生命周期单测](../../../desktop-app/src/main/rightWorkspace/BrowserWorkspaceService.test.ts)覆盖关闭、跳转、同址刷新、跨窗口和跨会话。[原生驱动单测](../../../desktop-app/src/main/codexRun/NativeCodexRunDriver.test.ts)和 APP-TOOLS-PROTOCOL 覆盖旧线程恢复时保留原工具快照。 | 旧线程缺少浏览器工具由协议测试验证。 |
| 1.5 | 通过 | BROWSER-P1 在执行中和停止后重连。仅一次 `turn/start` 和一次 `turn/interrupt`，解除等待后没有迟到输入。 | 无。 |
| 2.1 | 通过 | BROWSER-P2-BACKGROUND 在后台加载、同源导航、滚动、追加。记录原生焦点事件，确认 B 获得焦点后，后台操作期间没有失焦。展示时视口变为工作区宽度，页面 ID、滚动位置和文本不变。 | 后台查询需用户指定地址。同源限制覆盖主文档链接和重定向。 |
| 2.2 | 通过 | BROWSER-P2-REFS 等待异步表单，滚动到屏幕外的输入框，点击、追加各一次。控件重建后旧引用返回 `stale_ref`，下一轮未附页调用被拒。 | 使用原生文本域，未验证复杂编辑器。 |
| 2.3 | 通过，含首次后台截图 | BROWSER-P2 分别切走标签、收起面板、隐藏窗口和最小化窗口，每次改变目标页颜色，解码四次工具返回图像，核对尺寸、颜色和窗口状态。BROWSER-P2-BACKGROUND 还核对从未展示过的页面首张截图的颜色、尺寸和聊天窗口焦点。密码栏出现后拒绝截图。[工具单测](../../../desktop-app/src/main/browserUse/browserTool.test.ts)验证极小画面、恢复节流和不重放点击。 | macOS 首次操作设置有效视口。Windows 和 Linux 只在截图期间临时挂载未展示的页面，失败也会释放。超时或没有有效画面时返回失败。 |
| 2.4 | 通过 | BROWSER-P2-BACKGROUND 先展示交付页，再将另一个后台页从续办改为临时。结束后仅后者被销毁。第三轮保留后台交付页，当前标签不变。页面生命周期单测覆盖三种最终标记、展示不覆盖显式标记和用户页保留。[工作区单测](../../../desktop-app/src/renderer/src/components/workspace-container/workspaceReducer.test.ts)验证保留时不切换焦点。 | 标记仅在当轮有效，交付及续办页转为用户页，下一轮需重新授权。 |
| 2.5 | 通过，分层验证 | 页面生命周期单测验证子任务结束后父页仍可操作。[聊天超时单测](../../../desktop-app/src/main/codexChatRuntimeService.test.ts)触发空闲定时器，检查临时页立即销毁。BROWSER-P2-BACKGROUND 通过会话归档接口验证原生用户页、交付页都消失。 | 原用例使用独立授权模拟。2026-12-15 补测真实 app-server 和本地模拟模型，见 P2-02a。 |
| 3.1 | 本机流程通过，对照未验证 | BROWSER-P3-LOGIN 在用户操作期间没有下一次模型请求或调试器连接。同站点刷新进入新文档后仍等待用户交还，交还后读到登录结果。模型请求中没有测试密码。同账号新标签和重启后均可读取测试站点的持久 Cookie。单测拒绝跨站交还及过期操作。 | 未对照 Codex 实机登录和重启。本站模拟登录，不涵盖全部外部身份提供方。工具等待默认 30 秒，超时需重新引用。 |
| 3.2 | 通过，限支持的权限 | BROWSER-P3-CLIENT 在真实页面调用通知请求，验证拒绝、允许、撤销后再次询问、刷新时关闭请求。单测覆盖跨站、隐藏、过期和超时。 | 仅可见主页面支持通知、位置，按文档授权。未实测系统定位授权。 |
| 3.3 | 传输通过，系统对话框另列 | BROWSER-P3-CLIENT 用 Chromium 文件列表模拟空选和选择，测试站只收到指定文件一次。点击下载链接，验证 16 字节内容和完成状态，再实测取消、断流。[活动单测](../../../desktop-app/src/main/rightWorkspace/BrowserActivity.test.ts)核对取消对象和失败分类。 | 自动回归指定选择和保存路径。Electron 报告传输中断和字节数，未提供具体网络或磁盘错误码。 |
| 3.4 | 通过 | BROWSER-P3-CLIENT 在设置关闭历史，重开设置确认生效，按标题查找、重开和清除，无模型请求。活动单测验证停记、上限和去除查询串及片段。 | 历史开关、最近 100 或 500 次访问及 50 个下载项仅存于当前窗口内存。 |
| 3.5 | 通过 | BROWSER-P3-NOTE 实测拖选并取消、点选元素不触发按钮、编辑发送、快照带批注、从同名页回到原页、刷新后提示失效。 | 每份文档保留最近一个选区，消息入口仅在当前聊天运行期间有效。 |
| 4.2 | 通过 | BROWSER-P3-NOTE 占用页面调试器后，浏览器返回 `browser_unavailable`，后续普通聊天成功。关闭、重连和越权沿用 1.3、1.5、2.2。 | 工具不可用使用原生调试器占用复现。 |

### 4.3　旧版平台对照

2026-12-12 至 12-13 在 macOS 26.5.2 x64 和 Debian 12 x64 上验证 `4bdc64259` 工作树及本次改动，修复后按影响范围复测。[Windows CI](https://github.com/Linnanli/dasWork/actions/runs/49077645991) 验证独立分支提交 [`37808bec1`](https://github.com/Linnanli/dasWork/commit/37808bec1dd16cdeeb23caa4a468944eb49c19f6)，开发版和应用包各 8 项通过。该分支基于公开提交 `3feb0495e`，只带入浏览器相关改动和主线已有的演示文稿测试类型修复。

| 场景编号 | 结果 | 证据 | 未解决差异 |
| --- | --- | --- | --- |
| 4.1 · macOS 开发版 | 自动回归通过 | 7 项浏览器场景、2 项 APP-TOOLS-PROTOCOL、RW-E2E-01 和 IR-E2E-01 通过。焦点检查记录窗口内的原生事件。退出全屏后再运行隐藏和最小化场景，两项后台截图用例在开发版和应用包复测通过。 | 原生文件对话框另列。 |
| 4.1 · macOS 应用包 | 自动回归通过 | 未签名 `.app` 的 7 项浏览器场景均通过。核对主进程、preload、页面入口、内置 Skill 和插件锁文件与构建产物一致，不含端到端测试源码、测试结果或报告。 | 未签名、未公证，未验证安装分发。 |
| 4.1 · macOS 原生对话框 | 开发版和应用包通过 | 12 月 13 日通过系统辅助功能操作本次测试进程的“打开”和“保存”面板。两版 BROWSER-DIALOG 均只上传指定文件，下载内容与 16 字节完成记录一致。 | 局限于测试目录及站点。 |
| 4.1、4.2 · Linux 开发版 | 自动回归通过 | QEMU 虚拟机运行 Debian 12、Xorg 虚拟显示器、Openbox 和系统密钥环。7 项 BROWSER-P 全组通过，含输入、焦点、四种后台截图、登录重启和工具降级。 | 虚拟桌面实测，未覆盖 Wayland 或物理显卡。 |
| 4.1、4.2 · Linux 应用包 | 自动回归通过 | 同一环境中 `linux-unpacked/daswork` 的 7 项 BROWSER-P 全组通过。两版均在调整窗口时序后复测最小化，截图前后 `isMinimized()` 都为真。 | 未验证 AppImage、deb 或 snap 安装分发。 |
| 4.1 · Linux 原生对话框 | 开发版和应用包通过 | BROWSER-DIALOG 通过 X11 操作测试进程的 GTK 打开和保存窗口。两版均核对指定文件内容、下载结果和列表。 | 未测试桌面门户文件选择器。 |
| 4.1、4.2 · Windows 开发版 | 自动回归通过 | GitHub Actions 的 Windows Server 2025 x64 交互桌面通过 7 项 BROWSER-P。核对输入、原生焦点、首次后台截图、隐藏和最小化、登录重启、跨轮授权和工具不可用后的普通聊天。 | 云端虚拟桌面，未覆盖 Windows 10、11 物理设备。 |
| 4.1、4.2 · Windows 应用包 | 自动回归通过 | 同一环境运行 `win-unpacked/daswork.exe`，7 项 BROWSER-P 通过。两版在最小化截图前后均保持 `isMinimized()` 为真，返回图片的尺寸和颜色符合预期。 | 未签名，未验证 NSIS 安装或升级。 |
| 4.1 · Windows 原生对话框 | 开发版和应用包通过 | 在交互会话 2 中操作测试窗口的“打开”和“另存为”。两版只上传指定文件一次，确认保存目录、文件名、下载完成事件、16 字节文件内容和列表记录一致。 | 限本次 Windows Server 2025 系统对话框。新增的下载完成事件和路径断言仅在 Windows 复测。 |

**Windows 续聊修复（2026-12-13）**　[首次端到端运行](https://github.com/Linnanli/dasWork/actions/runs/49068864186)中两版均在第二轮中断。锁定版本在 Windows 未配置沙箱时会将工作区写入请求降为只读。[Main](../../../desktop-app/src/main/taskExecution/NativeCreation.ts) 现在为 Windows 的 `workspace-write` 会话在创建和恢复线程时指定 `windows.sandbox = "unelevated"`。这一设置也适用于该模式下的普通聊天。原审批策略、工作区和[恢复校验](../../../desktop-app/src/main/codexRun/NativeCodexRunDriver.ts)均保留。

Windows 两版均通过续聊和跨轮授权检查。另在本地按三平台及只读、工作区写入、完全访问三种模式检查配置生成，只有 Windows 工作区写入模式增加该设置。该模式使用受限令牌，网络隔离能力有限，适用范围见 [Codex Windows 沙箱说明](https://learn.chatgpt.com/docs/windows/windows-sandbox)。本次未验收命令执行隔离。

**参考范围**　沿用 `ccodex` 的 Codex `26.1007.30912` REA 报告，包含 `browser-session-routing-v1.json`、`browser-permission-prompt-v1.md`、页面策略和网页批注记录。静态报告确认参考端使用 `persist:codex-browser-app` 分区，无法据此判断跨账号隔离或重启时实际保留的数据。DasWork 复用窗口内的工作区视图和原生工具注册表，登录按工作台账号共享，页面授权按窗口、会话、文档和本轮隔离。原生权限提示、Cookie 寿命及平台表现仍需分别验证。

**工程结果**　桌面构建、类型检查、原生运行时边界、协议合约、本机 app-server 合约、内置插件与发布门禁规格检查通过。macOS 和 Linux 的 `smoke:packaged-app-tools` 均通过，验证启动器、插件清单及本地管道的模拟 echo 调用。Lint 0 错误，保留既有 499 条警告。完整 `npm test` 中 Vitest 通过 3403 项，按默认配置跳过 Primary Runtime 真实集成和安装压力两项。发布合约、参考项目分析与验证脚本另通过 78 项。未改 AI-free client 或 Rust app-server。未运行全部桌面端到端用例。

**公开发布受阻**　`verify:app-tools-release-gates` 缺少目标提交与证据目录，不能据此确认制品摘要、独立审查或签名。保留 `AT-PIPE-*`、`AT-BUNDLE-01` 等原有发布门禁。

## 真实模型补测入口

沿用 [开发环境配置](../../../desktop-app/README.md#optional-managed-real-model-smoke)。获得测试账号和费用授权并完成构建后，在 `desktop-app` 下单独运行 [BROWSER-LIVE-P1 和 BROWSER-LIVE-P2](../../../desktop-app/tests/e2e/release-llm.e2e.ts)。前者检查原页编辑与停止，后者验证模型从列表找到随机价格并在续问时读取保留页面的新标记。两项都关闭跟踪和截图，复用企业登录及退出流程。

```sh
DASWORK_REAL_LLM_RUNTIME=development DASWORK_DEV_LLM_SMOKE=1 DASWORK_DEV_BROWSER_SMOKE=1 npx playwright test tests/e2e/release-llm.e2e.ts --grep BROWSER-LIVE-P --reporter=line
```

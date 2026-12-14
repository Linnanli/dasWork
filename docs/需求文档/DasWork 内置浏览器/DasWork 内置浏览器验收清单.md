# DasWork 内置浏览器验收清单

[执行计划](<DasWork 内置浏览器执行计划.md>) · [Codex 行为依据和 OpenCode 复用位置](<DasWork 内置浏览器能力对照.md>)

## 本轮验收（2026-12-14）

[补充任务](#补充任务与上轮缺口) · [按场景核对](#任务和证据) · [按接口核对](#按接口核对功能与缺口) · [工程与平台](#本轮平台和工程结果) · [验证入口](#验证入口)

**当前结论**　已接通在当前对话发现多个标签、按指定页面操作、浏览详情比价、停止后接手、跨轮续办等流程。P0–P4 均有工作落地，仍有功能差异和未验证项，不能宣布完整对齐或跨平台验收完成。本次验收使用 `8a4d2aa52` 加本工作树的改动，内置工具插件 `0.5.0`，Codex app-server `0.158.0-alpha.2.1`。基线拆解与实际结果分开，旧版三平台记录不计入本轮。

### 补充任务与上轮缺口

[补充方案](<DasWork 内置浏览器执行计划.md#本轮补齐任务>)待审查。下表沿用原任务编号。每个子任务独立验收，表内记录的是补充开发前的差距。可从任务名称查阅对应的 Codex 行为依据，具体通过条件见执行计划。

| 子任务 | 能力对照 | 已有结果与待补内容 |
| --- | --- | --- |
| P1-03a | [页面只读查询](<DasWork 内置浏览器能力对照.md#页面操作>) | 已有固定属性读取。缺少页面级只读表达式求值及写入被拒绝的实测。 |
| P1-03b | [单元素与集合求值](<DasWork 内置浏览器能力对照.md#页面操作>) | 能计数和取文本。待补单元素与集合求值，核对空集合、顺序、多匹配和节点替换。 |
| P1-03c | [跨源框架](<DasWork 内置浏览器能力对照.md#页面操作>) | 已测同源嵌套框架。先核实跨源、跨进程与受沙箱限制时的允许和拒绝范围。 |
| P1-03d | [组件边界](<DasWork 内置浏览器能力对照.md#页面操作>) | 已测两层开放组件。封闭组件、插槽和框架内焦点切换仍缺对照。 |
| P1-05a | [会话剪贴板](<DasWork 内置浏览器能力对照.md#页面操作>) | 已有标签私有剪贴板。缺少与网页双向读写及控制结束后的恢复。 |
| P1-05b | [键鼠事件](<DasWork 内置浏览器能力对照.md#页面操作>) | 已有中文输入与拖动。待核对逐键事件、缩放、嵌套滚动和中断后的状态。 |
| P1-06a | [导航与网页弹窗](<DasWork 内置浏览器能力对照.md#页面操作>) | 待补动作关联导航、离页确认和非点击触发。输入型弹窗只有协议证据。 |
| P1-07a | [日志与诊断](<DasWork 内置浏览器能力对照.md#页面操作>) | 能筛选日志。当前 Electron 严重级别无法区分 `log` 与 `info`，待核实原始事件。 |
| P1-08a | [WebMCP](<DasWork 内置浏览器能力对照.md#可发现的附加能力>) | 尚未接入页面工具的发现、描述、调用与失效处理。 |
| P1-08b | [条件 CDP](<DasWork 内置浏览器能力对照.md#可发现的附加能力>) | 内部调试连接已存在。缺少受配置、企业策略和站点授权约束的命令与事件读取入口。 |
| P1-08c | [Tinysky AX](<DasWork 内置浏览器能力对照.md#页面操作>) | 现有无障碍快照用于生成引用。尚未接入可选操作后端，切换后的互斥行为待验。 |
| P1-08d | [资源与导出](<DasWork 内置浏览器能力对照.md#跨站导航授权与内容导出>) | 已测缓存资源与本地导出样例。待核对[资源清单](<DasWork 内置浏览器能力对照.md#可发现的附加能力>)的缓存缺失、部分失败和获准的线上结果。 |
| P1-08e | [独立多页](<DasWork 内置浏览器能力对照.md#浏览器标签页与保留>) | 聊天场景已测多页。还需在独立测试宿主核对同名页、弹出、关闭和旧引用隔离。 |
| P2-02a | [会话与窗口路由](<DasWork 内置浏览器能力对照.md#浏览器标签页与保留>) | 当前对话能操作多页。会话命名、分离窗口和父子任务并发待补。 |
| P2-04a | [结束授权](<DasWork 内置浏览器能力对照.md#关键生命周期与客户端差异>) | 已能释放本轮控制。待分别对照各类页面的保留、在途操作和下轮发现。 |
| P2-06a | [站点策略与授权寿命](<DasWork 内置浏览器能力对照.md#跨站导航授权与内容导出>) | 已测按来源授权和撤销。企业策略、站点状态服务与持续授权仍有差异。 |
| P3-04a | [原生设置](<DasWork 内置浏览器能力对照.md#关键生命周期与客户端差异>) | 已有下载、历史和部分权限面板。仍需按平台核对设置提供方、实际操作和重启结果。 |
| P3-05a | [选择文件与下载结果](<DasWork 内置浏览器能力对照.md#页面操作>) | 已验受控传输。待补多选、重名、上传句柄、媒体下载和下载结果，系统面板与 P4 共用证据。 |
| P3-06a | [历史边界](<DasWork 内置浏览器能力对照.md#浏览器标签页与保留>) | 已有窗口历史和 AI 查询授权。待核对跨窗口范围、上限、保留与重启。 |
| P3-06b | [批注与恢复](<DasWork 内置浏览器能力对照.md#关键生命周期与客户端差异>) | 已有当前文档的多条批注。选区截图、缩放定位、线程保存与重启恢复仍待核对。 |

**沿用原编号的验收项**

- P0-05、P2-08、P3-03 共用[登录接管对照](#登录接管对照)。缺少有效的 Codex 原版会话时，保留现有保护，独立验证取消、隔离和迟到请求。
- P4-01～04 按[工程与平台结果](#本轮平台和工程结果)补证。macOS 复查桌面状态和系统文件面板，Windows 核对实际提交和 CI 结果，Linux 核对真实桌面。
- P4-05、P4-06 保留[真实模型补测入口](#真实模型补测入口)。按约定暂缓付费运行，最终结论区分功能差异与缺少实测的项目。

### 任务和证据

表内「实测」指 DasWork 真实 Electron 页面或原生链路，模型按固定步骤响应。独立页面测试不启动模型。固定步骤能验证页面和工具结果，不能证明真实模型会自行规划。基准客户端以 `ccodex` 的 REA 静态证据为主，尚未完成同条件实机对照。

| 计划与旧编号 | 已接通的操作和证据 | 差异或未覆盖项 |
| --- | --- | --- |
| P0-01～04、06 | [能力对照](<DasWork 内置浏览器能力对照.md>)按 Codex `26.1007.30912` 的 IAB 分派与开关核对 22 个接口的 147 个成员，记录原文件位置、OpenCode 2.4.4 复用点、已有覆盖和验证条件。P1 独立入口检验页面驱动与 Main 分工。 | 成员数含父入口和条件能力。静态存在、默认可用、实机验证分开判断。 |
| P0-05、P2-08、P3-03 · 3.1 | `BROWSER-P3-LOGIN` 检查在原页等待用户、交还后快照、新标签以及重启后的测试登录态。等待交还时本轮不并发派发其他动作。 | Codex 对照环境未能建立可比的有效模型会话，见 `browser-session-routing-v1.json` 1058–1074。下表各格仍待对照。 |
| P1-01～05、P1-09 · 2.2 | [独立页面测试](../../../desktop-app/tests/e2e/browser-operations.e2e.ts)覆盖随机链接与价格、同名定位、组合条件、同源嵌套框架、两层开放式 Shadow DOM、替换节点、表单、中文、焦点、键鼠、滚动、拖动。通过 [BrowserPage](../../../desktop-app/vendors/browser-use/index.ts) 操作实际页面。 | 当前以受控属性、文本和集合查询代替通用只读表达式。开放组件实测中文输入、点击、敏感输入与截图拦截。跨源框架、封闭组件和全部定位组合仍缺证据。剪贴板为标签控制期内的私有数据，支持多种格式和文本粘贴，缺少网页系统剪贴板接口的完整接管与恢复。 |
| P1-06～07 · 2.3 | [页面事件](../../../desktop-app/src/main/browserUse/BrowserTabEvents.ts)先订阅再点击，关闭或取消后释放。实测网页 `alert`、`confirm` 和旧弹窗 ID 拒绝。覆盖视口、元素、整页、裁剪、坐标标注、后台画面与日志筛选。 | Electron 39.8.10 实测拒绝 `window.prompt()`，输入型弹窗只验协议。离开页面确认与非点击触发的弹窗未全面覆盖。控制台的 log 与 info 共享 Electron 严重级别。 |
| P1-08、P1-09 | [独立附加能力测试](../../../desktop-app/tests/e2e/browser-features.e2e.ts)核对视口边界和恢复、页面资源清单与打包、Google 文档类导出和 YouTube 字幕。多页由 Main 的真实工作区场景覆盖。 | 资源依赖已加载缓存。导出使用本机模拟网页，未实测第三方账号和线上内容。WebMCP、条件 CDP 和 Tinysky AX 尚未接入相应的可选入口，启用态也未验证。 |
| P2-01～03、07、09，P3-01、07 · 1.3、2.2、4.2 | [宿主测试](../../../desktop-app/tests/e2e/app-tools-host.e2e.ts)的 `BROWSER-P2-COMPARE` 仅给列表入口，读取两条随机详情，核对价格、前进后退、刷新、弹出页和关闭。`BROWSER-P2-REFS` 覆盖控件重建与下轮重新发现。工作区单测检查越窗越对话，`APP-TOOLS-PROTOCOL` 检查真实动态工具请求和旧线程快照。 | 操作目标由当前对话显式选定。跨独立窗口迁移、完整子路由和会话命名尚未对齐。 |
| P2-04～05、P3-02 · 1.5、2.1、2.3～2.5 | `BROWSER-P1` 检查指定 B、停止、编辑一次、重连不重放。`BROWSER-P2` 和 `BROWSER-P2-BACKGROUND` 解码实际图像，核对标签切换、收起、隐藏、最小化、首次后台加载及原页展示。`BROWSER-P2-COMPARE` 和 [工作区单测](../../../desktop-app/src/main/rightWorkspace/BrowserWorkspaceService.test.ts)覆盖收尾与续办。 | 正常结束时回收无标记临时页，续办页在下一次正常结束时重判。中断时保留已有内容，旧控制释放。完整父子任务并发路由仍待核实。 |
| P2-06、P3-04 · 3.2 | 引用标签或指定地址会允许本对话访问该来源。新来源需确认，端口不同另判。刷新、停止后迟到的批准无效。用户可分别撤销站点、通知和位置授权。`BROWSER-P3-EVENT` 验证撤销后拒绝读取、原页保留。 | 站点确认在自动化中使用限定测试来源的应答。企业禁用、跨会话永久授权、第三方站点状态服务及原生设置提供方仍有差异。 |
| P3-05 · 3.3 | `BROWSER-P3-CLIENT`、`BROWSER-P3-EVENT` 和事件单测核对选定文件、取消、下载内容与完成状态、超时和点击次数。AI 不能提供本机任意路径。 | 受控选择和保存不代替真实系统面板。多文件、重名、完整上传及下载结果接口仍待验证。 |
| P3-06～07 · 3.4～3.5 | `BROWSER-P3-HISTORY`、`BROWSER-P3-CLIENT` 和 [历史单测](../../../desktop-app/src/main/rightWorkspace/BrowserActivity.test.ts)覆盖关闭、允许、拒绝、检索、时间界限、去重、清除。`BROWSER-P3-NOTE` 在一条消息发送元素和区域两条批注，分别回看，刷新后提示失效。占用调试器时普通聊天仍可用。 | 历史为同窗口最多 100 个去掉查询串和片段的地址。AI 查询默认关闭，开启后每次确认。批注每条消息限同页 8 处，回看依赖当前文档最近 32 处选区。持久化线程批注、截图、复杂缩放和跨会话恢复仍有差异。 |

### 按接口核对功能与缺口

下表按 [Codex 基准 A](<DasWork 内置浏览器能力对照.md#证据范围与判定方法>) 的接口名和成员名索引。每个成员只列一次，同一组共享上方任务表的验收用例。已按原文件核对每个接口的成员集合，未遗漏或重复。受开关控制的能力以实际启用条件为准，只有操作入口或同名方法不能判定通过。工具动作见 [Main 定义](../../../desktop-app/src/main/browserUse/browserTool.ts) 和 [页面操作参数](../../../desktop-app/vendors/browser-use/operation.ts)。

<details>
<summary>展开全部 22 个接口、147 个成员的对应操作及差异</summary>

| Codex 接口 | 成员 | 任务 | DasWork 可执行的操作、限制和待验行为 |
| --- | --- | --- | --- |
| `Agent` | `browsers`、`documentation` | P2-07 | 当前对话的内置浏览器由宿主选定。指导随插件提供。 |
| `Browsers` | `get`、`getDefault`、`getForUrl`、`list` | P2-01 | 固定为本机内置浏览器，未实现多后端发现和偏好路由。 |
| `Documentation` | `get` | P2-07 | [插件指引](../../../desktop-app/resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/skills/browser-use/SKILL.md)和动态工具参数随版本发布，无单独查文档操作。 |
| `Browser` | `browserId`、`documentation`、`nameSession` | P2-02a | 内置实例和指引随会话确定，未提供自定义会话命名。 |
| `Browser` | `capabilities`、`tabs`、`history` | P2-02、P3-06a | `capabilities`、`list`、条件 `history`，分别查可用操作、当前对话标签和经用户批准的窗口历史。 |
| `Browser` | `user` | P0-02 | 基准 IAB 关闭，见下行。 |
| `BrowserUser` | `claimTab`、`getTabContext`、`openTabs` | P0-02 | 基准 IAB 不提供外部标签接管。 |
| `Tabs` | `get`、`list`、`new`、`selected` | P2-02 | `selectTab` 后用 `info`，其余同名。已测切换、指定目标和续问，独立窗口另验。 |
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
| `PlaywrightAPI` | `evaluate` | P1-03a | 仅支持受控 `read` 查询，缺少通用只读表达式。 |
| `PlaywrightAPI` | `frameLocator`、`getByLabel`、`getByPlaceholder`、`getByRole`、`getByTestId`、`getByText`、`locator` | P1-03c、P1-03d | `frame` 和 `locator`，同源框架与开放组件已测。 |
| `PlaywrightFrameLocator` | `frameLocator`、`getByLabel`、`getByPlaceholder`、`getByRole`、`getByTestId`、`getByText`、`locator` | P1-03c | `frame` 由外到内选框架，再用 `locator`。跨源框架未覆盖。 |
| `PlaywrightAPI` | `expectNavigation`、`waitForEvent`、`waitForLoadState`、`waitForTimeout`、`waitForURL` | P1-06a | 等待使用 `wait`，`waitForEvent` 先订阅再点击。未提供通用的动作和导航组合等待。 |
| `PlaywrightLocator` | `getByLabel`、`getByPlaceholder`、`getByRole`、`getByTestId`、`getByText`、`locator`、`filter`、`and`、`or`、`first`、`last`、`nth` | P1-03b | `locator`、`scope` 和组合步骤，首尾用 `nth` 的 0、-1。 |
| `PlaywrightLocator` | `all`、`allTextContents`、`count`、`getAttribute`、`innerText`、`isEnabled`、`isVisible`、`textContent` | P1-03b | 用 `read`。集合可计数、取文本和按下标定位，未返回全部定位器对象。 |
| `PlaywrightLocator` | `evaluate`、`evaluateAll` | P1-03b | 单个和集合读取有固定属性范围，未支持通用只读表达式。 |
| `PlaywrightLocator` | `check`、`click`、`dblclick`、`fill`、`press`、`pressSequentially`、`selectOption`、`setChecked`、`type`、`uncheck`、`waitFor` | P1-04、P1-05b、P1-06 | 双击、按键、选项和等待用 `double_click`、`keypress`、`select`、`wait`。按最终状态勾选。连续逐键事件及全部修饰键顺序未验全。 |
| `PlaywrightLocator` | `downloadMedia` | P3-05a | 可触发网页原有下载，未补定位器直接下载媒体。 |
| `PlaywrightDownload` | `path` | P3-05a | 能确认下载结果，未向工具提供本机文件路径。 |
| `PlaywrightFileChooser` | `isMultiple`、`setFiles` | P3-05a | 由用户在系统面板选择。缺少完整的多文件选择和上传句柄操作。 |
| `TabClipboardAPI` | `read`、`readText`、`write`、`writeText` | P1-05a | `clipboardRead`、`clipboardWrite`、文本 `paste`。仅限当前控制的标签，未接管页面系统剪贴板。 |
| `TabDevAPI` | `logs` | P1-07a | `logs`，可按级别、内容和数量过滤。 |
| `AlertDialog` | `type`、`dismiss` | P1-06a | 实测识别和关闭。 |
| `BeforeUnloadDialog` | `type`、`dismiss` | P1-06a | 支持弹窗类型，离页时的实际触发和取消待验。 |
| `ConfirmDialog` | `type`、`accept`、`dismiss` | P1-06a | 实测同意、拒绝和旧标识失效。 |
| `PromptDialog` | `type`、`accept`、`dismiss` | P1-06a | 仅有协议测试。此 Electron 版本的 `window.prompt()` 不可用。 |

</details>

### 登录接管对照

| 客户端和对象 | 接管前 | 等待交还时新请求与在途请求 | 交还后 |
| --- | --- | --- | --- |
| Codex 登录页 A | 未观测 | 未观测 | 未观测 |
| Codex 同源页 B | 未观测 | 未观测 | 未观测 |
| Codex 异站页 C | 未观测 | 未观测 | 未观测 |
| 独立对话 D（隔离对照） | 待同条件实测 | 单独观察其他对话的任务，不把本轮串行等同于全局暂停 | 待同条件实测 |
| DasWork 登录页 A | 已可操作 | 人工等待期间模型未发起下一步。未据此推断原版如何调度其他页 | 用户交还后读取原页 |
| DasWork 同源页 B、异站页 C | 能按对话列页 | 本轮控制串行。独立在途动作及三页同时请求待对照 | 已验同源新页共享登录态，异站访问另行授权 |

取得可用的对照会话后，分别验证交还与中断，按列页、读取、输入、导航和等待，在相同版本和隔离页面下记录每次请求的发起时间、执行或拒绝、延迟或取消、页内计数和交还状态。不能把「未发起」解释为「已拒绝」。不保留登录内容。

### 本轮平台和工程结果

- **P4-01 工程检查**　桌面构建、类型检查以及运行时边界、原生协议、本机 app-server 和内置插件合约通过。Lint 0 错误，保留 499 条现有警告。AI-free client 的 58 项测试通过，覆盖启动轮次时并发读取线程不得夺走工具调用归属。未修改 Rust app-server。桌面完整测试通过 3477 项，默认跳过 2 项，另有 78 项脚本测试通过。最后一处开放组件改动后重新构建，另查浏览器包中本次改动的 6 个文件，专项 lint 和 108 项相关测试通过。
- **P4-02 macOS**　macOS 26.5.2 x64、Electron 39.8.10、Node 22.23.2。开发版 10 项浏览器场景、2 项独立页面用例和 2 项宿主工具协议用例通过。未签名应用包的 10 项浏览器场景和 `smoke:packaged-app-tools` 通过。端到端使用真实 Electron、app-server、隔离测试站点和本地模拟模型。已核对未签名应用包的主进程、preload、界面入口文件与构建结果一致，内置 Skill 和锁文件与源目录一致。该包 `app.asar` 的 SHA-256 为 `6656264f97ceddb030281b9f153f81265182a6b45e2e50a59369c62972b308f3`，仅用于识别此次本地构建。
- **复测记录**　较早一次打包版和桌面完整测试并行运行时，`BROWSER-P2-COMPARE` 第一轮比价成功，续问前记录了 `HELPER_PROBE_FAILED`。`BROWSER-P2-BACKGROUND` 超过 60 秒。保留超时设置和原有断言，结束并行负载后连续两次串行跑完打包版 10 项，均通过。尚不能确认两次异常的根因，若高负载下再现，先区分启动凭据助手耗时与页面动作耗时。
- **系统文件面板**　macOS 锁屏，原生对话框无法取得焦点，待在解锁且具备辅助功能授权的隔离桌面复测两版 `BROWSER-DIALOG`。指定测试输入和保存位置的原生传输已验，不能视作系统选取和保存面板通过。
- **P4-03、04 Windows 与 Linux**　已解析 Windows 工作流配置、核对用例筛选。原作业可运行独立页面、开发版、应用包和原生面板。当前工作树未上传至远端，未运行此版 Windows 作业。本机没有可用的 Linux 验收桌面，待在带窗口管理器、D-Bus 和密钥环的会话复验。
- **P4-05 真实模型 · 1.1、1.2、1.4**　已扩展两项真实模型用例并核对用例发现，按约定暂缓付费运行。需要测试账号和费用授权，见[补测入口](#真实模型补测入口)。
- **P4-06 交付判定**　对照上表补齐待核实行为并按相同条件复测，仍需当前候选版本三平台结果。未验签名、安装、升级和公开发布门禁。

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
npx playwright test tests/e2e/app-tools-host.e2e.ts tests/e2e/browser-workspace.e2e.ts --grep BROWSER-P --reporter=line
```

- [宿主工具回归](../../../desktop-app/tests/e2e/app-tools-host.e2e.ts)覆盖 P1、P2 和归档。[浏览器客户端回归](../../../desktop-app/tests/e2e/browser-workspace.e2e.ts)覆盖 P3 和工具占用。两组共用[同名标签测试页](../../../desktop-app/tests/e2e/support/browserFixture.ts)。Linux 的 `xvfb-run` 环境只检验切换标签、收起面板和隐藏窗口，报告标注缺少真实最小化证据。桌面环境须额外断言窗口在截图前后保持最小化。
- 复验应用包时，把环境变量 `DASWORK_PACKAGED_APP_EXECUTABLE` 设为该平台应用的可执行文件绝对路径，再运行聊天和浏览器面板两组用例。独立页面只测一次。测试会断言 `app.isPackaged`。macOS 本地未签名应用可用 `CSC_IDENTITY_AUTO_DISCOVERY=false ./node_modules/.bin/electron-builder --dir --mac -c.electronDist=node_modules/electron/dist` 生成，执行文件为 `dist/mac/DasWork.app/Contents/MacOS/DasWork`。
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
| 2.5 | 通过，分层验证 | 页面生命周期单测验证子任务结束后父页仍可操作。[聊天超时单测](../../../desktop-app/src/main/codexChatRuntimeService.test.ts)触发空闲定时器，检查临时页立即销毁。BROWSER-P2-BACKGROUND 通过会话归档接口验证原生用户页、交付页都消失。 | 子任务使用独立授权模拟，未运行真实模型多代理任务。 |
| 3.1 | 本机流程通过，对照未验证 | BROWSER-P3-LOGIN 在用户操作期间没有下一次模型请求或调试器连接。同站点刷新进入新文档后仍等待用户交还，交还后读到登录结果。模型请求中没有测试密码。同账号新标签和重启后均可读取测试站点的持久 Cookie。单测拒绝跨站交还及过期操作。 | 未对照 Codex 实机登录和重启。本站模拟登录，不涵盖全部外部身份提供方。工具等待默认 30 秒，超时需重新引用。 |
| 3.2 | 通过，限支持的权限 | BROWSER-P3-CLIENT 在真实页面调用通知请求，验证拒绝、允许、撤销后再次询问、刷新时关闭请求。单测覆盖跨站、隐藏、过期和超时。 | 仅可见主页面支持通知、位置，按文档授权。未实测系统定位授权。 |
| 3.3 | 传输通过，系统对话框另列 | BROWSER-P3-CLIENT 用 Chromium 文件列表模拟空选和选择，测试站只收到指定文件一次。点击下载链接，验证 16 字节内容和完成状态，再实测取消、断流。[活动单测](../../../desktop-app/src/main/rightWorkspace/BrowserActivity.test.ts)核对取消对象和失败分类。 | 自动回归指定选择和保存路径。Electron 报告传输中断和字节数，未提供具体网络或磁盘错误码。 |
| 3.4 | 通过 | BROWSER-P3-CLIENT 在设置关闭历史，重开设置确认生效，按标题查找、重开和清除，无模型请求。活动单测验证停记、上限和去除查询串及片段。 | 历史开关、最近 100 个地址及 50 个下载项仅存于当前窗口内存。 |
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

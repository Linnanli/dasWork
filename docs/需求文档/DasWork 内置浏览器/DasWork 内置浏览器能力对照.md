# DasWork 内置浏览器能力对照

[本轮补充任务](<DasWork 内置浏览器执行计划.md#本轮补齐任务>) · [20 个子任务与上轮缺口](<DasWork 内置浏览器验收清单.md#补充任务与上轮缺口>) · [验收清单](<DasWork 内置浏览器验收清单.md>)

按主题查阅原始依据和适用条件，可从[页面操作](#页面操作)、[标签页与保留](#浏览器标签页与保留)、[跨站授权与导出](#跨站导航授权与内容导出)、[附加能力](#可发现的附加能力)或[控制权与客户端交互](#关键生命周期与客户端差异)进入。待核实的原版行为以实测或对应处理分支为准。

**P0 对照基线，2026-12-13**　比较 Codex 客户端的内置浏览器（`iab`）、OpenCode 2.4.4 与本轮开发前的 DasWork `8a4d2aa52`。下文“已有”均指该提交。开发进度、平台结果和剩余差距统一更新到验收清单，可[按接口和成员核对本轮结果](<DasWork 内置浏览器验收清单.md#按接口核对功能与缺口>)。

原实现已经能在用户指定的原页读写。它把一次工具调用绑定到本轮预选的一页，浏览器包只提供 7 种操作。Codex 允许发现当前对话内的多个标签页，明确引用只是指定其中一个目标。补齐的范围因此同时涉及页面操作、会话路由和客户端交互。判断对齐看同一初始状态、操作、可见结果及副作用，允许沿用 DasWork 的工具名和参数形式。

## 证据范围与判定方法

采用 `ccodex` 的 REA 固定基线 `codex-26.1007.30912-c5b273322a83`（macOS x64，build 20156）。使用 `analysis/<基线>/files.json` 核对原文件 SHA-256，再按接口名、分支和调用点有界读取。索引有截断，缺少搜索结果不能证明功能不存在。下文的行、列从 1 开始，列按 JavaScript 字符串的 UTF-16 单元计。路径相对于应用的 `Contents/Resources/`。

| 代号 | 原始依据 | 核对内容 |
| --- | --- | --- |
| A | `plugins/openai-bundled/plugins/browser/docs/api.json`（摘要前缀 `1b39225dfa05`）及同目录 `documents.json`、指引和 `capabilities/` | 接口、重载、参数、默认排除项与使用指引。下文 A 后数字是行号 |
| C | 同一插件的 `scripts/browser-client.mjs`（`ce253a7fdaaa`） | 调用如何转换成命令、对象如何返回、哪些成员会隐藏 |
| S | `cua_node/lib/node_modules/@oai/browser-desktop/scripts/browser-service.mjs`（`8c83e93bdca1`） | `codex-app` 清单、能力开关、站点策略与实际执行 |
| M | `app.asar` 解包后的 `.vite/build/main-CqEoQDOU.js`（`09d19386e1f2`） | 内置后端、窗口、标签页及轮次状态的实际分支 |
| R | `analysis/<基线>/browser-*-v1.md` 及同名 JSON 中的原文位置 | 已有 REA 路由、权限、设置和批注证据。隔离回放只证明对应分支，不代表产品实测 |

**先判定是否可用，再检查行为。** A 的 22 个接口共 147 个成员，包含属性、父入口和其他后端的成员。逐项对照 S 999 的 `codex-app` 内嵌清单，成员名和 `iab` 默认排除项一致。这个数量不能用作达成率。还要计算后端覆盖、父入口、能力集合和实际授权。

1. C 9:15051 和 S 8871:5320 选用环境清单。M 1001:13492 为本对话声明 `type=iab`、`discoveryScope=session` 和 Blob 下载支持，覆盖用户标签、历史和两项保留标记。
2. S 8846:26763–28023 按部署配置调整 CDP、WebMCP 和辅助功能。S 5430:9496、5433:4233–4332、8846:265 还可分别去掉浏览器能力、标签能力或具体接口成员。C 9:12195–14052 在全局禁用集基础上应用后端覆盖与清单默认值，返回受限对象。S 8833:605 的文档隐藏只影响指引展示。
3. 下表未另注明的成员属于常规 IAB 路径。**未列入文档**表示清单标有 `documented=false`。**条件**需要相应开关或前提。**关闭**表示这版 IAB 没有相应入口。操作时仍可能因站点策略、用户选择、导航或句柄失效被拒绝。验收要同时观察允许与拒绝路径。

## 浏览器、标签页与保留

| 能力与原文位置 | Codex 可观察行为和验收条件 | DasWork 已有实现与复用位置 |
| --- | --- | --- |
| `Agent.browsers`、`Agent.documentation`、`Documentation.get`、`Browsers.list/get`、`Browser.browserId/documentation/nameSession`。A 3–161、1721–1733，C 1:109482、9:9921–10407，M 1001:21913 | 按当前会话找到正确浏览器，取得该后端的指引和接口，命名拒绝空字符串。未列入文档的 `Browsers.getDefault/getForUrl` 按偏好或网址选择可用后端（S 8846:40092）。显式引用仍须精确匹配。命名成功的主进程分支只见校验，名称展示和持久化待验 | 已有内置 Skill 和本地动态工具。复用同一注册表与宿主上下文，说明本次实际可用的操作。不能用系统默认浏览器替代指定的 IAB |
| `Browser.tabs`、`Tabs.list/get/selected/new`、`Tab.id/title/url`。A 209–519，C 1:110450–110875、9:3300，M 1001:20687、162642–163520 | 无显式引用也能发现、选取、新建当前对话内的页。列表排除待关闭页和普通无网址的空白新标签，含 AI 临时页和该路由的分离窗口。无可选页时 `selected` 无值。切换焦点不能改变已有句柄指向 | 工作区已有视图列表、新建、草稿转对话。工具只收到一个预选目标。复用 Main 的记录和所属窗口，按对话筛选，验证同网址双页和跨窗口隔离 |
| `Tab.goto/back/forward/reload/close`。A 274–519，C 9:2063–2786，A 同目录 `api-use-behavior.md` 4–14 | 新建页可以导航。前进、后退及刷新后核对文档是否变化，关闭只影响目标。已有正确页面时避免重复导航丢草稿。文档变化后旧元素不可误用。C 8:8119 的 `playwright.goBack/goForward` 发送同一组导航命令，未在 A 另列 | 工作区已有导航栏、历史移动和关闭。工具 `navigate` 仅支持后台页同源导航。复用 OpenCode 的地址校验和导航等待，保留 Main 的站点判定 |
| `Tab.markDeliverable/markHandoff`。A 274–519，C 9:2277，M 1001:14907–15260、16335–17025，`tab-cleanup-iab.md` 2–5 | 用户页默认留存。AI 临时页无标记时关闭，交付后作为用户页保留，续办页只保留到后续轮次再判定。同轮最后一次标记生效。验证连续两轮、反复改标、旧轮清理迟到和显式关闭 | 已有 `retain`、`show`。原来将续办和交付都转成常驻页，需区分寿命与本轮标记。保留由 Main 统一处理 |
| **条件** `Browser.history`。A 76–161，C 9:10031，M 1001:14197–14895，A 1776–1783，S 8827:15300 附近 | 后端需启用 `inAppBrowserUseHistory`，策略允许并按需获批。按 `queries/from/to/limit` 检索，未传搜索词时查询全部，多个条件各自检索后合并，转成 ISO 时间并按访问时间倒序、网址去重，最后按数量截取，默认 100 条。测试开关关闭、拒绝、空结果和多条件。界面有历史记录不能推导 AI 可读 | `BrowserActivity` 已有内存历史、开启和清空，网址只保留来源与路径。需区分用户历史面板和授权查询接口 |
| **关闭** `Browser.user` 下的 `BrowserUser.openTabs/claimTab/getTabContext`、`Tabs.content`、`Tab.requestManualHandoff`。A 76–519，M 1001:13492，S 8846:265 | 不从外部浏览器接管任意用户页，不把批量 URL 取内容当 IAB 列页。手动移交命令只见于有对应能力的 CDP 后端。内置登录接管和跨轮续办分别验证 | 保持用户指定的内置浏览器范围。旧 `handoff` 为 DasWork 的人工等待流程，不凭名称判定等价 |

## 页面操作

下表中的“定位方法”指 `locator`、`getByRole`、`getByLabel`、`getByPlaceholder`、`getByTestId`、`getByText`。分别核对页面、嵌套 frame 和元素内查找。OpenCode 源码定位见后文。

| 能力与原文位置 | Codex 可观察行为和验收条件 | DasWork 已有实现与可复用部分 |
| --- | --- | --- |
| `Tab.playwright`、`PlaywrightAPI.domSnapshot`，`PlaywrightAPI` 和 `PlaywrightFrameLocator` 的定位方法与 `frameLocator`。A 920–1190，C 8:6478–7107、8481–8871、11031 | 通过可见状态定位页面、嵌套 frame 中的控件。测试同名元素、严格匹配、重建节点与 frame 导航。旧节点引用失效，按条件重新查询要落在正确 frame | 已有 `snapshot` 和主 frame 元素引用，尚缺作用域查询。复用 OpenCode 快照、按文档保存的引用以及子目标管理 |
| `PlaywrightLocator` 的定位方法及 `filter/and/or/first/last/nth/all/count`。A 1191–1532，C 7:4958、8:466–4493 | 组合条件支持包含或排除子项与文本、可见性。可取全部、计数、按序选择。不同标签页的定位器不能组合。多匹配时，要求唯一目标的操作不得误改第一项 | 已有 ref 精确选择。保留“找目标”和“提交动作”两步的分工，补充集合与组合语义 |
| `PlaywrightLocator.allTextContents/getAttribute/innerText/textContent/isEnabled/isVisible`，`PlaywrightAPI.evaluate`，`PlaywrightLocator.evaluate/evaluateAll`。A 920–1532，C 7:6157–6775、8:8306 | 区分显示文本、节点文本、属性、状态与空集合。页面、单元素及集合的表达式在只读范围求值。验证参数、返回值、唯一性、拒绝写入和超时 | 已有局部文本快照。OpenCode 的求值通道不能直接充当只读隔离。需要证明写入被拦截，不能向 Renderer 透传任意脚本 |
| `PlaywrightLocator.click/dblclick/fill/type/press/pressSequentially/check/uncheck/setChecked/selectOption`。A 1191–1532，C 7:1708–4574 | 验证按键、组合键、修饰键、逐字输入、中文、替换与保留原值。复选按最终状态幂等，选择支持值、标签或下标。检查禁用控件、事件顺序、取消及写入次数 | 已有 `click/fill/append`，直接改普通输入框并发出 input 事件。复用 OpenCode 按键、表单、选择和勾选逻辑。仅验证最终字符串不足以证明键盘行为 |
| `Tab.cua` 与 `CUAAPI.click/double_click/drag/keypress/move/scroll/type`，`Tab.dom_cua` 与 `DomCUAAPI.get_visible_dom/click/double_click/keypress/scroll/type`。A 719–919，C 8:11250–14563 | 坐标模式按视口坐标命中、移动、拖动路径、滚动和输入。DOM 模式按可见节点操作，滚动可指向容器。验证缩放、嵌套滚动、焦点、节点失效和拖动中止。两类 `downloadMedia` 在 IAB 默认关闭 | 已有 ref 点击及滚入视口。复用 OpenCode 的坐标、拖动、滚动与按键实现，区分 DOM 节点、元素引用和截图坐标 |
| **条件** `Tab.ax` 与 `AXAPI.get/click/drag/paste/performSecondaryAction/pressKey/scroll/selectText/setValue/typeText/write`。A 520–680，C 8:15147–16374，S 8846:27453 | IAB 的 Tinysky 默认关闭。启用后提供辅助功能树及上述操作，同时禁用 `Tab.cua` 和 `Tab.dom_cua`。按实际配置验证互斥、差量读取、文本选择、输入和次要操作 | 已有 AX 快照只用于生成引用。它不能证明整套 AX 控制已开放 |
| `PlaywrightAPI.expectNavigation/waitForURL/waitForLoadState/waitForTimeout/waitForEvent`、`PlaywrightLocator.waitFor`。A 920–1532，C 8:9039–10355 | 导航和事件先订阅再触发一次动作。检验 URL、提交、DOM 就绪、加载、网络空闲、固定时长及元素附着、脱离、可见、隐藏。事件只声明下载与文件选择。超时、取消或断连后不重放写入 | 已有 `wait` 轮询 AX 静态文本，其他操作可先等文字。复用 OpenCode 等待计划与超时控制。宿主工具超时和页面等待须分别记录 |
| `Tab.getJsDialog`，`AlertDialog/BeforeUnloadDialog/ConfirmDialog/PromptDialog` 的 `type/dismiss`，后两种另有 `accept`。A 1638–1720、1734 起，C 9:515–1081、3384 | 无弹窗返回空，有弹窗只响应当前实例。确认、取消和提示框输入分别验证。关闭页面或新弹窗覆盖后，旧响应不得提交给新弹窗 | 可复用 OpenCode 的弹窗状态与代次校验。网页 JS 对话框、原生权限提示和文件选择器分别处理 |
| `Tab.screenshot`，未列入文档的 `PlaywrightAPI.elementInfo/elementScreenshot`。A 274–519、920–1114，C 9:2887、8:10598 | 验证视口、裁剪、整页、按坐标返回元素候选及高亮图。前台、后台、收起面板和隐藏窗口都检查最新页标记、比例与内容。失败不重复编辑 | 已有视口截图和后台临时挂载。复用 OpenCode 截图协调、缩放、裁剪和唤醒绘制，另验真实最小化 |
| `Tab.clipboard`、`TabClipboardAPI.read/readText/write/writeText`，`Tab.dev`、`TabDevAPI.logs`。A 1572–1637，C 8:17875–18829，M 1001:35115 | 会话剪贴板支持文本及带 MIME 类型的多项内容，结束控制时恢复页面剪贴板。日志按内容、级别、数量筛选。检验跨会话隔离、恢复及敏感信息处理 | 原工具无对应动作。可参考 OpenCode 的日志和站点剪贴板权限，二者不能替代会话剪贴板 |
| `PlaywrightFileChooser.isMultiple/setFiles`、`PlaywrightDownload.path`、`PlaywrightLocator.downloadMedia`。A 1191–1571，C 8:156、7272–8119、9678，S 8831:23764，`file-uploads.md` 5–17 | 先监听 `filechooser` 或 `download`，再点击。按单选或多选提交获准文件，下载完成后取保存位置，定位器可下载匹配的媒体或文件链接。分别测普通下载、Blob、取消、失败、跨页旧句柄与文件内容 | 用户从系统选择器选取文件。普通 `waitForEvent` 的路径由 `downloadPath` 单独申请。获准的 `downloadMedia` 自动保存并返回实际路径，支持跨站 HTTP(S) 和嵌套框架，Blob 限顶层同源。详见[传输回归用例](../../../desktop-app/tests/e2e/support/browserFileTransfers.ts) |
| `Tab.content`、`ContentAPI.exportGsuite/exportYouTubeTranscript`。A 681–718，C 8:17531，S 5687:21517–24595 | Google Workspace 以页面类型限制格式。文档支持 PDF、MD、DOCX，表格支持 PDF、XLSX、CSV，演示支持 PDF、PPTX。YouTube 仅适用支持的 HTTPS watch 页，生成 UTF-8 文本前复核视频身份。测试无字幕、页面已变、不支持格式。通用 `ContentAPI.export` 关闭 | 原工具无对应动作。可复用已有文件落地与权限流程。先用本地样例验证，真实站点登录与服务结果另列 |

## 跨站导航、授权与内容导出

S 8846:6114 在执行命令前统一进入 `security.runCommand`。S 5499:17089–19062、22029–23380、27376 将常规 IAB 操作分成下列路径。应用仍先确认有效的会话和标签归属。

| 操作 | 用哪一页决定访问权限 | 核对场景 |
| --- | --- | --- |
| 列页、取页、选中页、新建、关闭、标记、会话命名、固定时长等待 | 不触发来源授权。历史另走查询授权 | 无站点许可仍能列出当前会话中的页，但不能据此读取其内容 |
| 显式 `goto` | 按目标地址做 URL 检查和来源授权。S 5430:160 接受 HTTP、HTTPS 及精确的 `about:blank`。HTTP(S) 来源按协议、主机和端口区分。M 1001:22787、30817 另核对当前页与目标的导航限制 | 从 A 到 B 可在获准后执行。拒绝时不提交导航。S 5675:41844 先监听主 frame 再导航一次，默认等待 10 秒。验证同文档跳转、跨文档、超时和移除监听 |
| 当前页上的内容读写、前进后退、刷新、两项内容导出 | 取真实标签当前 URL 进行检查。重定向到 C 后的下一次内容操作按 C 判断。下载、上传及 WebMCP 调用另有自己的判断 | A 已获准，B、C 分别拒绝或重新允许。切换焦点和中途导航不能让一次批准写到另一个标签。M 93:23090–24255 对子 frame 的本地空白或内嵌文档有单独分支 |

S 8827:9989、17550–20560、23255 合并企业要求与用户配置。来源被禁时上传、下载、开发者访问和自动审核也受限。已拒绝的来源不能因缓存有批准而放行。未决定时进入审批，按轮次、对话或全局范围复用。用户对来源的普通允许默认随对话，策略可收紧至本轮。全局记忆还要满足持久化策略。S 5430:2236、3314 和 5499:15522、22029 还对当前页做独立站点状态检查，显式导航目标的首次检查跳过这一项。本机回环站点可跳过状态查询，仍需判断来源权限。独立服务的真实策略结果待验证。

两项导出在 S 999:11492 的 `codex-app` 清单仅排除 `mcpapps`，S 5433:130611 注册处理器。除通用禁用集与访问检查，未见 IAB 导出专用开关。S 8831:23764 把等待下载、取得下载位置、定位器下载与坐标或 DOM 下载区分开。两项导出均走当前页访问检查，未列入该下载判断。处理器在目标页中取数据并写临时导出目录，返回文件路径。另存对话框或手动复制文本不能验证以下操作。

- **Google Workspace**　S 5687:21517–24112 根据当前 `docs.google.com` 路径读取文档类别和 `d` 后的 ID，排除发布页末段 `pub`。按上表支持的格式请求该文档的导出地址，保留 `tab` 参数及片段。检查成功且内容非空。Markdown 去掉内嵌数据的引用定义行。文件名使用清理后的标题、随机 ID 和扩展名。
- **YouTube**　S 5430:26941–5433:3500、5687:24113–24930 要求主机为 `youtube.com` 或 `www.youtube.com`，路径为 `/watch`，视频 ID 有 11 位且与播放器一致。观察当前播放器请求的字幕，临时改变字幕状态后在同一播放器上恢复。观察最多 4 秒，获取最多 8 秒。JSON 上限 5 MiB，输出按时间戳合并字幕，最多 5,000 项或 500,000 字节正文，截断时附提示。无有效行或视频身份变化时失败。核对文件头、时间、语言、自动字幕类型和 UTF-8 内容。

## 可发现的附加能力

`Browser.capabilities` 与 `Tab.capabilities` 分开提供 `list/get`，能力对象有 `id` 和 `documentation`。以实际返回的集合为准，缺失的能力不能取用。证据为 A 的 `BrowserCapabilityCollection`、`TabCapabilityCollection`，C 8:19691–20485，M 1001:4251。插件目录下还包含其他后端的说明文件，不能仅凭文件名将 `management`、`browserAuth` 或 `botDetection` 算入此 IAB 后端。

| 作用域 | 原文位置 | 行为、条件和复用 |
| --- | --- | --- |
| 浏览器 `visibility.get/set` | M 1001:2695、5029、24960、86692、167874–169726，`visibility.md` 2–5 | 默认后台查询。按请求展示或收起同一页。读取要求当前会话和目标页活动，已请求展示但等待布局的状态也可返回可见。分离窗口另核对窗口可见性。子任务路由拒绝设置显示状态。已有 `show` 和工作区显示、隐藏，验证草稿、滚动位置和焦点 |
| 浏览器 `viewport.set/reset` | M 713:24022、991:7804、1001:3304、5029、24960、170088，`capabilities/browser/viewport.md` 13–14 | 输入为正整数，实际宽度限制在 240–4096，高度限制在 160–4096。重置恢复默认布局。先设置视口或请求展示再创建页面，要验证对应路由只应用一次。原实现的后台初始尺寸不能代替这项操作，可复用 OpenCode 的视口写入协调 |
| 标签 `pageAssets.list/bundle` | M 1000:22720，`capabilities/tab/pageAssets.md` 8–9 | 枚举当前渲染页资源，用清单 ID 按资源 ID 或类型打包。验证资源变化、错页清单、部分失败与实际文件。可复用文件管理，原工具无清单 |
| **条件** 标签 `webmcp.fetchTools`，结果的 `description/call` | M 1001:4251，C 8:31588，S 5675:3056、8827:14992、8846:26763，`webmcp.md` 2–16，R `browser-page-policy-v1` | 构建信息存在、主进程启用 WebMCP 且服务配置未关闭。执行时另有针对 `-luna` 的排除分支。按轮次、标签与当前注册取工具，在导航、注册变化或过期后重新获取。页面声明与参数均不授予用户权限。原工具无对应入口 |
| **条件** 标签 `cdp.send/readEvents` | S 5433:128132、5497:10403、8827:14992、17032、8846:27330，M 711:145835 | 桌面配置 `full_cdp_access_enabled` 明确开启且企业策略允许才由服务添加，执行时仍受站点授权约束。默认关闭。验证禁止时不可发现、拒绝时无动作、允许时事件游标正确。包内调用 Electron debugger 不能证明支持该可选能力，Renderer 不接触底层命令 |

## 关键生命周期与客户端差异

1. **明确引用与自主发现。** `tab-mentions-iab.md` 2–7 要求将引用中的浏览器 ID 与 `metadata.codexSessionId` 对应，再在该浏览器核对 `providerTabId/title/url`，使用列表返回的操作 ID。标题或网址变化也会使显式引用失效，不能按焦点、相似 URL、同名页自动替换。DasWork 还已有文档代次用于识别同网址刷新。自主查询走当前会话的实时列表。M 1001:20687 选择顺序是未受 AI 控制的活动用户页、路由记住的页、活动页、首项。分离窗口有焦点时优先取其活动页。M 1001:34870 拒绝路由不匹配的标签。
2. **停止、结束授权、轮次清理与归档。** R `browser-session-routing-v1`，M 494:35846、1001:16046、35115、156512、1024:15577 显示中断开始和空闲可结束浏览器活动，解绑调试连接、恢复剪贴板、清理光标与待应用意图。只有临时子路由继续销毁，子任务结束不能撤掉父任务的控制。归档另行处置会话，轮次清理按匹配的本轮 ID 和标签标记执行。M 1001:165666–166770 释放页面时撤掉视口和捕获覆盖、清除导航限制，页面转为常驻。单独结束活动不能推出模型已停止、永久禁止再发现或用户页应被关闭。DasWork 的「结束授权」按钮对应的实际可见行为仍需对照，不能用站点权限撤销代替。
3. **登录接管。** S 8846:265 和 8871:5157 的手动移交和原生凭据代理分别受其他后端、部署条件约束。未据此认定本地 IAB 会暂停所有页面。对照时在接管页 A、同源页 B、异源页 C 和独立对话 D，用无凭据的模拟登录流分别观察接管前、等待中、交还后及中断后的发现、读取、导航、输入、等待和在途动作。区分未发起、阻止、排队、取消与实际执行。登录期间关闭截图、录屏和敏感跟踪，只记录状态与页面计数。另核对新页、重启、退出登录及清除站点数据。未实测前不把旧的同源交还、30 秒工具超时或全局暂停当 Codex 规则。
4. **站点与文件权限。** S 8827:14992 附近区分来源访问、上传、下载、历史和开发者权限。R `browser-permission-prompt-v1` 区分网页原生权限。响应校验当前窗口、页、线程、挂载代次和导航版本，隐藏提示不能推出原生请求已结束。验证允许、拒绝、撤销、跳转、跨窗口移动后迟到响应和原生关闭。使用 `browser-safety.md` 2–10 区分页面内容与用户授权。
5. **设置与数据。** R `browser-settings-codex-retention-v1` 追到六条设置路由。下载和历史有独立页，历史还需提供方。联系信息、扩展、密码管理和站点设置依赖原生 WebView，扩展另受开关控制。设置页可见与实际浏览器可操作分别判断。已有下载、历史与权限面板只能证明相应子集。原生提供方、数据保留和平台可用性须单列，不能把这些页归入外部 Chrome 或 Edge 操作。
6. **批注。** R `browser-page-policy-v1`、`browser-page-annotation-v1` 区分受信任顶层页面、站点开关、控制状态和批注模式。保存或编辑写入线程快照，直接发送在可选截图后复核页面、标签、会话和线程，删除按评论 ID 匹配，取消关闭本次编辑。验证截图失败、导航、忙碌和发送失败时草稿与消息的实际去向。旧的选区加入聊天流程不能覆盖全部分支。

## 三方复用定位

OpenCode 文件位于 `reference-projects/opencode-dev/packages/`。下表的 P 指 `plugin-browser/src/`，G 指 `gui-plugins/src/browser/`。两包的 `package.json` 均为 2.4.4、MIT。DasWork 已保留 [OpenCode 许可](../../../desktop-app/vendors/browser-use/LICENSE)。只将本轮前能在代码中确认的内容列为“已采用”，其余为可参考的来源。

| 负责层 | OpenCode 原始实现 | DasWork `8a4d2aa52` 已采用或已有的职责 |
| --- | --- | --- |
| 操作定义、校验和等待 | P `rpc.ts` 292–681 的 Operations、Action，`tools.ts` 16、298、387、482 的注册、规范化、等待计划与轮询 | `desktop-app/vendors/browser-use/index.ts` 1–48 用 Zod 实现 `snapshot/click/append/fill/wait/scroll/screenshot`。Main `browserUse/browserTool.ts` 11–74 另提供 `show/handoff/navigate/retain`，合并停止信号。无需再引入另一套插件注册、会话连接或模型执行链 |
| 元素与输入 | G `snapshot.ts` 102、`refs.ts` 8、`chromium.ts` 1763–1975、2717、2956–2976（按文档和组件根节点分段），`keys.ts` 11、`child-targets.ts` 8 | 已改造包内 `snapshot.ts` 和 `refs.ts`，`index.ts` 54–82、195–288 使用 Chromium 无障碍树与节点操作。保留文档变化清理引用、等待后复核和未知结果不重试 |
| 截图、显示与诊断 | G `agent-rendering.ts` 4、13，`capture.ts` 5–103，`chromium.ts` 1976、2051 起，`viewport-native.ts` 33 | 已改造包内 `index.ts` 82 起的截图，以及 Main `rightWorkspace/BrowserTabControl.ts` 169 的后台挂载。视口和控制台能力可继续复用同一目标页 |
| 对话、路由与标签页 | P `connection.ts` 47、79，G `pane.ts` 1184–1337、`chromium.ts` 1714 起 | Main `rightWorkspace/BrowserWorkspaceService.ts` 116–407 已管理用户视图、后台页、对话绑定和引用校验。`BrowserTabControl.ts` 49–169 为单页接管。沿用已有 WebContentsView、app-server 和 DynamicAppToolRegistry，路由与控制权归 Main |
| 弹窗、权限、文件与批注 | G `dialog-machine.ts` 114、235，`page-prompts.ts` 74，`site-permissions.ts` 112–216，`file-choosers.ts` 6，`files.ts` 9，`chromium.ts` 2000–2053，`comment.ts` 28–72 | Main `BrowserWorkspaceService.ts` 445–543、`BrowserActivity.ts` 11–79 与 `browserAnnotation.ts` 已有原生提示、传输、历史及选区流程。界面已有 `BrowserWorkspace.tsx` 和 `BrowserSettingsPanel.tsx`，继续通过 preload 白名单与共享 schema 操作 |

**证据边界**　这是静态对照。P1 可用受控页面独立核对浏览器包，P2–P3 通过实际宿主与工作区检查会话和交互，P4 记录各平台及应用包结果。本次对照没有启动参考客户端、登录真实站点或调用付费模型。没有运行证据的条件分支和原生行为保持待验。

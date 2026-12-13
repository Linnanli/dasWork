# DasWork 内置浏览器验收清单

[DasWork 内置浏览器执行计划](<DasWork 内置浏览器执行计划.md>)

18 个验收点共用 8 组操作。组内共用测试环境和证据，各编号独立判定。**4.3** 直接按平台汇总结果，未实测的项目保留缺口。

## 共用准备

准备同网址、同标题、草稿不同的 A 和 B。测试页能暂停第二步，显示版本标记并统计输入和加载次数。只用测试数据，登录期间关闭截图和敏感跟踪。

沿用 Codex `26.1007.30912` 的引用、显示、清理指引及 `browser-session-routing-v1.json`。必要时用相同页面、权限和步骤对照实测，注明版本差异。

## P1　macOS 试用

| 流程 | 合并操作 | 通过条件 |
| --- | --- | --- |
| 真实对话 | **1.1** 新对话引用 B，读出独有标记。**1.2** 要求在 B 原稿末尾加“已核对”，发送后切到 A。**1.4** 在第二步等待期间点击聊天中的“停止”，手动编辑 B。 | 真实模型经 app-server 调用宿主工具。只在 B 点击并追加一次，A 不变，两页均未重载。用户能立即接手，手动输入保留。 |
| 自动回归 | 恢复原先没有浏览器工具的旧会话。**1.3** 分别在关闭 B、B 跳转到新文档、切换窗口或会话后使用旧引用。**1.5** 分别测试执行中重连和停止后重连。后者在等待期间点击“停止”，重连后解除等待。 | 旧会话不补发工具。过期和越权请求被拒绝，不读写替代页。重连不新增轮次，不重放操作。停止后无迟到的点击或输入。 |

## P2　后台执行与标签管理

| 流程 | 合并操作 | 通过条件 |
| --- | --- | --- |
| 后台操作 | **2.1** 后台检查后在同一轮展示原页。**2.2** 等待异步表单，滚动、点击、输入后让控件重建。**2.3** 切走标签、收起面板、隐藏窗口后分别截图。 | 后台不抢焦点，展示时保留输入和滚动位置。重建后旧引用失效，不误点或重复提交。截图须包含目标页最新标记，不能是空白、旧帧或其他页。截图失败不重放编辑。 |
| 标签回收 | **2.4** 本轮改变一次标签保留标记，再结束任务。**2.5** 分别检查子任务结束、空闲和归档。 | 用户页保留，交付与续办以本轮最后标记为准，清理其余临时页，下一轮不沿用旧标记。子任务结束不影响父任务权限，空闲释放控制，归档后旧引用失效。 |

## P3　常用客户端功能

| 流程 | 合并操作 | 通过条件 |
| --- | --- | --- |
| 登录与权限 | **3.1** 暂停操作让用户登录并交还，核对新标签和重启后的登录状态。**3.2** 允许、拒绝、撤销权限，再跨站或结束等待。 | 登录期间 AI 不操作、不采集凭据。交还后可继续原任务。登录范围与对照一致，越权或已撤销的操作被拦截。 |
| 文件传输 | **3.3** 选择文件上传，下载已知内容并检查下载列表，另测取消和失败。 | 仅上传已选文件，下载内容和状态一致。取消不提交，失败原因可定位。 |
| 历史与批注 | **3.4** 查看设置，检索、重开和清除历史。**3.5** 选中元素或区域，编辑批注发到聊天，更换文档后重开引用。 | 设置与保存范围一致，AI 不自动获得全部历史。批注关联正确页面和选区，目标失效时提示，不误指其他页面。 |

## P4　跨平台交付

| 流程 | 合并操作 | 通过条件 |
| --- | --- | --- |
| 平台复验 | **4.1** 集中核对 macOS、Windows、Linux 下的输入、焦点、后台截图、登录和文件对话框。**4.2** 复用关闭页面和断连结果，补测工具不可用。 | 区分系统、开发版和安装包，核对真实桌面最小化表现。工具失效时明确报错，旧引用保持失效，不能绕过授权，普通聊天可继续。失败项修复后在当前版本复测。 |

## 验证入口

在 `desktop-app` 完成构建后，从该目录执行以下命令。用例使用隔离账号、本机网页、真实 Electron 和 Codex app-server，模型响应由测试服务提供。登录和文件用例关闭截图与跟踪。

```sh
npm run build
npx playwright test tests/e2e/app-tools-host.e2e.ts tests/e2e/browser-workspace.e2e.ts --grep BROWSER-P --reporter=line
```

- [宿主工具回归](../../../desktop-app/tests/e2e/app-tools-host.e2e.ts)覆盖 P1、P2 和归档。[浏览器客户端回归](../../../desktop-app/tests/e2e/browser-workspace.e2e.ts)覆盖 P3 和工具占用。两组共用[同名标签测试页](../../../desktop-app/tests/e2e/support/browserFixture.ts)。Linux 的 `xvfb-run` 环境只检验切换标签、收起面板和隐藏窗口，报告标注缺少真实最小化证据。桌面环境须额外断言窗口在截图前后保持最小化。
- 复验应用包时，把环境变量 `DASWORK_PACKAGED_APP_EXECUTABLE` 设为该平台应用的可执行文件绝对路径，再运行同一命令。测试会断言 `app.isPackaged`。macOS 本地未签名应用可用 `CSC_IDENTITY_AUTO_DISCOVERY=false ./node_modules/.bin/electron-builder --dir --mac -c.electronDist=node_modules/electron/dist` 生成，执行文件为 `dist/mac/DasWork.app/Contents/MacOS/DasWork`。
- Linux 在有窗口管理器、会话 D-Bus 和已解锁系统密钥环的桌面运行。用 `./node_modules/.bin/electron-builder --dir --linux -c.electronDist=node_modules/electron/dist` 生成测试包，执行文件为 `dist/linux-unpacked/daswork`。Openbox 会忽略全屏窗口的最小化请求，用例先退出全屏，再检查最小化和截图结果。
- Windows 可在仓库根目录用 `gh workflow run desktop-test-plan.yml --ref codex/browser-windows-ci -f windows_browser=true` 单独触发 [Windows 浏览器验收](../../../.github/workflows/desktop-test-plan.yml)。复测其他版本时将 `--ref` 换为含此工作流的分支。作业使用本地模拟模型，依次运行开发版和 `dist/win-unpacked/daswork.exe`，分别检查 7 项浏览器场景和 1 项原生对话框。默认的 Ubuntu 工作流仍按原条件运行。
- 原生窗口单独复验。设置 `DASWORK_BROWSER_NATIVE_DIALOG=1` 后运行 `npx playwright test tests/e2e/browser-workspace.e2e.ts --grep BROWSER-DIALOG --reporter=line`。在系统选择器选日志所示目录的 `selected.txt`，再将 `result.txt` 保存到同一目录。用例核对上传内容、下载字节和列表，并清理临时目录。未完成选择时不能把自动指定路径的用例算作原生窗口通过。
- Windows 作业使用 `DASWORK_BROWSER_NATIVE_DIALOG=windows`。[Win32 脚本](../../../desktop-app/tests/e2e/support/browser-file-dialog.ps1)只操作归属测试 Electron 进程的可见原生对话框，不使用全局按键或剪贴板。找不到窗口、选错文件或不能保存时用例失败。
- 跨模块改动在仓库根目录运行 `npm --prefix desktop-app run lint`、`npm --prefix desktop-app run typecheck`、`npm --prefix desktop-app test`。改动 AI-free client 时另跑 `qa`。合约与发布检查按[验证参考](../../agent-development-guide.md#排障与验证)执行。全量桌面端到端入口为 `npm --prefix desktop-app run test:e2e -- --reporter=line`。
- 真实模型验收要求在测试页核对实际变化。模拟模型和通用 R01–R06 不替代浏览器实测。

## 验收结果汇总

**当前结论（2026-12-13）**　macOS、Windows 和 Linux 的开发版及未签名应用包均通过 7 项浏览器场景和原生文件选择、保存检查。真实付费模型验收（1.1、1.2、1.4）按约定暂缓。DasWork 登录交还和重启验证通过，尚未与 Codex 实机对照（3.1）。公开发布条件未验证。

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

### 4.3　平台对照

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

**真实模型补测**　沿用 [开发环境配置](../../../desktop-app/README.md#optional-managed-real-model-smoke)。获得测试账号和费用授权并完成构建后，在 `desktop-app` 下单独运行 [BROWSER-LIVE-P1](../../../desktop-app/tests/e2e/release-llm.e2e.ts)。该用例关闭跟踪和截图，复用企业登录及退出流程。

```sh
DASWORK_REAL_LLM_RUNTIME=development DASWORK_DEV_LLM_SMOKE=1 DASWORK_DEV_BROWSER_SMOKE=1 npx playwright test tests/e2e/release-llm.e2e.ts --grep BROWSER-LIVE-P1 --reporter=line
```

# Codex 右侧工作区

右侧与底部面板复用[工作区标签容器](workspace-content-container.md)，可打开 Review、Files、Terminal、Browser 及产物预览。聊天推理仍通过 Codex app server。

## 结构与生命周期

- `desktop-app/src/renderer/src/components/workspace-container/` 管理标签状态、面板尺寸和跨面板移动；`right-workspace/` 提供内容组件和兼容入口。
- `desktop-app/src/shared/*WorkspaceApi.ts` 是跨进程请求、返回值和事件的唯一类型契约。
- `desktop-app/src/preload/index.ts` 只在 `window.desktopApp.workspace` 暴露白名单 API；renderer 不直接访问 Node 或 Electron。
- `desktop-app/src/main/rightWorkspace/` 负责文件根、PTY 和原生浏览器 view。

标签布局按会话保存。切换对话、收起面板或移动标签不等于关闭标签。显式关闭终端或浏览器标签时才执行该标签的关闭动作；终端还会在对话删除、归档或窗口关闭等生命周期事件中清理。

## 文件工作区

文件 API 使用 Main 持有的受限根 ID，而不是把任意绝对路径交给 renderer。目录、搜索、元数据、读取和“在系统中打开”均会重新校验相对路径、拒绝 `..` 与越界 symlink，并限制目录结果、搜索结果和读取大小。

- 文件树按目录展开时才读取，搜索结果可展开祖先目录并定位文件。
- Main 使用带去抖的文件监听，仅刷新当前已加载目录和正在预览的文件；工具栏提供手动刷新作为回退。
- 代码、文本和 JSON 由只读 CodeMirror 显示，Markdown 使用现有 Streamdown。
- 图片和 PDF 返回受控的 `app://fs/@fs/…` 本地媒体 URL，不返回 `file://` 或 data URL；其他二进制、超大文件和 Office 文件说明原因，并可用系统应用打开。

## 终端工作区

终端进程由 Main 的 `TerminalSessionManager` 持有。Renderer 按稳定的 session ID 重附着，找不到原会话才创建；本地终端使用 `node-pty`。切换任务或卸载视图只分离视图（`detach`），不会终止进程；显式关闭标签走 `close`。远端会话、回放和清理边界见[终端工作区架构](terminal-workspace-architecture.md#会话与生命周期)。

`node-pty` 已锁定为桌面端依赖，并在 `electron-builder.yml` 的 `asarUnpack` 中显式保留，避免打包后原生模块无法加载。仍需在发布流水线分别验证 macOS、Windows 和 Linux 的 packaged-app PTY smoke test。

## 浏览器工作区

Main 的 `BrowserWorkspaceService` 按窗口持有 `WebContentsView`。同一工作台账号使用独立的 Chromium 持久会话，标签间共享站点登录，持久 Cookie 的有效期由站点决定。远程页面启用 `sandbox`、`contextIsolation`、`webSecurity`，关闭 Node integration，不注入产品 preload。

- 网页地址只接受不含用户名和密码的 HTTP 或 HTTPS。空白标签无法授权。Main 拦截非网页导航、弹窗和证书异常。仅可见主页面可申请通知或位置权限。用户逐页授权，可撤销，换文档后清除。隐藏、关闭、导航或等待超时会拒绝挂起请求。
- 浏览器工具沿用 `@daswork/browser-use`，只操作用户在本轮引用的文档或为用户指定地址新建的后台页。后台导航限同源。交还控制权需要用户显式操作。停止、空闲超时或本轮结束即撤销控制，归档会话关闭关联页面。
- 为保留键盘焦点，新后台页先在窗口外加载，首次操作复用浏览器工具的调试连接设置视口。Windows 和 Linux 需要把视图挂到窗口才能绘制，Main 在截图时临时挂载已加载的隐藏视图，结束或失败时移除仍隐藏的临时视图。展示时沿用同一页，按工作区实际宽度排版。
- 上传由 Chromium 文件选择器交给用户。仅用户操作的可见页面可发起下载，沿用系统保存对话框。当前窗口的下载列表最多 50 条，不返回本机路径。历史开关和最多 100 个最近地址仅存于该窗口内存，去掉查询串和片段，跳过隐藏页和登录交接期间的访问。浏览器工具没有列表接口。
- Renderer 管理地址草稿和工具栏。Main 在标签非活动、面板收起或有覆盖层时隐藏原生视图，保留上一次有效尺寸。批注只关联当前文档的最近选区，用户加入消息后才可随本轮网页快照交给模型。重开需原文档和选区仍有效。

详见[操作入口](<需求文档/DasWork 内置浏览器/DasWork 内置浏览器执行计划.md>)及[平台验收记录](<需求文档/DasWork 内置浏览器/DasWork 内置浏览器验收清单.md>)。当前不提供 Chrome 数据导入或单独的 Cookie 管理界面。

## Review 与可访问性

Review 将所有变更堆叠为一条纵向 diff 流，文本差异使用 `@pierre/diffs`，变更文件树使用 `@pierre/trees`。`未提交` 只在 Renderer 并行组合 staged/unstaged 快照；每个 section 保留原始 source、generation 和 revision，所有写操作仍通过 Main 校验。

- 来源菜单支持上一轮、未提交、未暂存、已暂存、提交和分支；提交/分支列表可搜索，不能加载时可重试。
- 文件树在右侧，支持本地筛选、宽度拖动、窄屏自动折叠、右键复制路径和工作树文件能力校验后的预览/系统打开。
- 跳转到文件、树筛选、`Cmd/Ctrl+F` 内容搜索是三个独立状态。内容搜索经过带上限的 typed Git IPC，切换来源或 generation 后丢弃旧结果。
- 分支对比可将文件标为已查看；标记按仓库、来源、文件路径和完整 revision 集合隔离。
- 暂存、取消暂存、还原支持 section、file 和 hunk。还原首次要求确认；本地提交成功后刷新快照。真实 push/认证/PR 不在此范围。

### 富预览

Markdown、PNG、JPEG、GIF、WebP 和 PDF 可预览。内容经 shared schema、preload、Main 和 `LocalGitService` 校验 source、snapshot generation 和 file revision；历史来源与不支持二进制字节传输的远程 host 不会回退读取当前本地文件。工作树读取在 Main 限制为 5 MiB，并解析真实路径后拒绝仓库外目标，避免 symlink 越界读取。

PDF 固定版本为 `react-pdf` `10.4.1` 与 `pdfjs-dist` `5.4.296`。worker 从 `pdfjs-dist/build/pdf.worker.min.mjs` 经 Vite 的 `new URL(..., import.meta.url)` 打包为本地资源。生产构建必须通过 `npm --prefix desktop-app run verify:pdf-worker-bundle`；升级两者前需要重新确认 React-PDF/PDF.js 兼容性并运行 `npm --prefix desktop-app run test:e2e:packaged`，其中会启动打包应用并渲染真实的本地 PDF 审阅预览。

## 验证

日常验证可按改动范围运行：

```bash
npm --prefix desktop-app run typecheck:node
npm --prefix desktop-app run typecheck:web
npx --prefix desktop-app vitest run src/main/rightWorkspace src/renderer/src/components/right-workspace
npx --prefix desktop-app playwright test tests/e2e/right-workspace.e2e.ts --reporter=line
npm --prefix desktop-app exec electron-vite build
npm --prefix desktop-app run verify:pdf-worker-bundle
npm --prefix desktop-app run test:e2e:packaged
```

端到端用例创建临时本地 Git 项目，从真实会话依次打开 Files、Browser、Terminal 和 Review，并保存桌面与窄宽度截图作为回归证据。参考 Review 截图、裁剪信息和 SHA-256 保存在 `desktop-app/tests/e2e/fixtures/review/screenshots/`，不依赖临时剪贴板路径。

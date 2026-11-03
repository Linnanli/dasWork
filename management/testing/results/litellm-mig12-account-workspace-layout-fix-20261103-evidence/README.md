# 账户按钮避让工作区入口（2026-11-03）

当前结论：已修复。`LoginGate.tsx` 的账户按钮和弹出面板均从 `right-3` 改为 `right-40`，向左移动 148 CSS 像素。未修改 Main、preload、IPC 或工作区逻辑。

登录组件 14 项测试、文件 lint、Prettier、包含 Node/Web 类型检查的构建通过。完整 Electron 首轮在初始聊天收到原生服务 HTTP 400，未进入按钮点击；原因未确认，该轮及清理记录独立保留。第二轮只补充已有脱敏诊断，产品源码及构建与首轮相同，1 项实际回归通过（314.25 秒）。没有修改原有联验夹具、测试服务或镜像。

第二轮先通过真实 app-server 完成对话，再切换新对话、从侧栏重新打开保存的对话。1680×1050 窗口内，账户按钮为 `(1467.48,12,52.52,36.57)`，与底部工作区、右侧工作区、置顶摘要按钮不相交。普通鼠标点击底部按钮中心，命中“打开底部工作区”，实际打开面板，终端数从 0 变为 1；账户面板也能正常点击打开并关闭。右侧工作区展开、最大化时，账户仍与工作区控制按钮不相交；展开、最大化、恢复和关闭操作均正常鼠标完成。未使用强制点击或键盘替代。

使用完整 Electron/Main/preload/Renderer/app-server，隔离 Java/LiteLLM 服务、本地合成上游及显式测试许可证，没有付费模型请求。Electron 及其 app-server 已退出；本轮容器、网络和卷无残留，原有 28 个容器的身份、镜像、状态和端口保持。测试前后源码与构建摘要一致。

本次不重复完整 HOST_TOOLS 链路、其他窗口尺寸或正式生产验收；只收口账户按钮遮挡，未扩大到其他标题栏布局问题。

- [修改后已有对话](native-round2/actual/existing-conversation-poin-a317b-ears-all-workspace-controls-chromium/existing-conversation-before.png)
- [普通鼠标打开底部工作区](native-round2/actual/existing-conversation-poin-a317b-ears-all-workspace-controls-chromium/existing-conversation-bottom-open.png)
- [账户面板同步左移](native-round2/actual/existing-conversation-poin-a317b-ears-all-workspace-controls-chromium/existing-conversation-account-open.png)
- [右侧工作区最大化](native-round2/actual/existing-conversation-poin-a317b-ears-all-workspace-controls-chromium/existing-conversation-all-workspace-controls.png)

[鼠标记录](native-round2/actual/existing-conversation-poin-a317b-ears-all-workspace-controls-chromium/pointer-probe.json)、[第二轮清理](native-round2/closure.json)、[汇总](summary.json)。

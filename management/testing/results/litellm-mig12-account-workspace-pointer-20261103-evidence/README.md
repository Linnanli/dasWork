# 已有对话页鼠标实测（2026-11-03）

当前结论：在当前完整 Electron 构建的已有对话页，账户按钮仍遮挡“打开底部工作区”，已实际复现，尚未修复。

在独立测试账户、独立 Electron 用户目录及隔离服务中，先通过真实 app-server 完成一轮对话，再切到“新对话”，从侧栏重新打开已保存的对话；页面上仍显示已完成的 `session-chain-ok` 回复。服务使用本地合成上游及显式测试许可证，未调用付费模型。

在 1680×1050 的窗口中，底部工作区按钮为 `(1608,8,32,32)`，账户按钮为 `(1615.48,12,52.52,36.57)`。底部按钮中心 `(1624,24)` 的实际命中元素是“账户”。正常 locator 点击检查确认账户拦截；随后普通鼠标点击该中心，实际打开账户面板，底部工作区仍关闭。未使用强制点击或键盘替代，终端数量始终为 0。

第五次独立执行得到上述结果，定向测试 1 项通过。此前启动/临时脚本失败记录原样保留：首次模块类型缺失，第二次原生服务不健康，第三次定位到 Python 3.13 严格证书检查，第四次因复制脚本的一处相对资源路径未转换而停止。最后一次仅为运行器选择已通过严格证书校验的本机 OpenSSL 3.6.2，并修正临时脚本资源 URL；未修改产品、原有测试夹具、容器镜像或 TLS 校验策略。

实际截图均由完整 Electron 页面直接采集，未添加标注或修改像素：

- [已有对话完整页面](round5/actual/existing-conversation-poin-0db1d-nd-bottom-workspace-overlap-chromium/existing-conversation-before.png)
- [点击后账户面板（右上角局部）](round5/actual/existing-conversation-poin-0db1d-nd-bottom-workspace-overlap-chromium/existing-conversation-top-right-after.png)
- [点击后完整页面](round5/actual/existing-conversation-poin-0db1d-nd-bottom-workspace-overlap-chromium/existing-conversation-after-mouse-click.png)

证据： [点击记录](round5/actual/existing-conversation-poin-0db1d-nd-bottom-workspace-overlap-chromium/pointer-probe.json)、[运行日志](round5/actual.log)、[清理结果](round5/closure.json)、[机器可读结论](summary.json)。

Electron 和本次 app-server 子进程已退出，本轮容器、网络、卷均已清理；原有 28 个容器的身份、镜像、运行状态及端口保持一致。8 项生产源码/构建摘要未变。本次只验证已有对话页面鼠标遮挡，不重跑完整 HOST_TOOLS 验收，也不覆盖其他窗口尺寸。

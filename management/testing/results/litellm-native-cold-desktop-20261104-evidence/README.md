# 2026-11-04 实际 Electron 冷读取与续聊

本批第 1 轮为独立同次通过：340.97 秒、exit 0、9 检查点。实际 Java、原生服务/Hook、Electron、Main/preload/Renderer、原助手和 app-server；严格 OpenSSL 3/TLS、合成许可/上游/价格，零付费。完整新链及正式验收未完成。

- [实际原始日志](cold_history/native-round1.log)、[JUnit](cold_history/native-round1-junit.xml)、[运行命令及环境](cold_history/native-round1-meta.json)。原源码在 `cold_history/sources-native-round1/`，原证明在 `cold_history/native-round1/`。
- [单轮结论](actual-round1-summary.json)：刷新和冷重启读取均零新增推理，显式续聊仅一笔；原 Key、各自期限、原线程和旧表零写入。12 次助手快速退出、0 次超时，两个实际聊天入口均 Bearer/200；原生原始 `model/list` 不在此 Electron 场景范围内。
- [源码/构建边界](actual-build-preservation-check.json)：1835 个源码及 565 个产物封存；生产源码和全部产物不变。实际运行后仅给测试的早期失败清理增加单行空值保护，[差异](post-run-failure-guard.patch)及[范围](post-run-failure-guard.json)独立保留，随后静态通过，未把该失败分支记作实际联验。
- [运行中构建核对](cold_history/runtime-build-verification-native-round1.json)、[容器保留/清理核对](cold_history/native-round1-docker-preservation-check.json)、[工作区保留核对](worktree-preservation-check.json)。原 28 个容器/8 个运行实例保持，自有容器/网络/卷及 app-server 零残留。清理期间观察器查询一个已删除自有容器的 `CalledProcessError` 原件保留，未重试整链。
- `typecheck-round1.log`、`typecheck-round2.log`、`typecheck-final.log` 与对应 `lint-*.log` 均为各次编辑后的适用静态检查。没有重跑前批完整基线，其两项失败及定向复测保持原结论。
- [本批机器记录](../litellm-native-cold-desktop-20261104.json)、[开发及三阶段结论](../../../../docs/specs/litellm-native-cold-desktop-development-20261104.md)。最终摘要索引为 `evidence-sha256.json`，不包含自身。

保留初始工作区 4859 个文件的摘要、原暂存索引和 HEAD。当前源码仅测试夹具增量；未重置、清理、提交或改动旧证据。预算 failed/systemError、managed 凭据 DELETE、企业 web_search 原确认事项继续暂停；历史首聊天 400、双 Native 整组及正式验收未收口。

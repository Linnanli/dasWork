# 认证错误与原生请求阶段关联（2026-11-04）

当前：实际最小桌面第 1 轮、受控安装时序第 2 轮分别同次通过；受控第 1 轮失败完整保留。历史 400 的具体助手触发仍未证明，生产零改动，正式未验、零付费调用。

- `default/native-round1-meta.json`：单 worker/零重试的实际命令、开关、镜像、256.22 秒及 exit 0。
- `default/native-round1/**/native-session-chain-proof.json`：6 检查点、4 次助手退出全部早于建线程返回、唯一聊天 Bearer/200、进程退出及 13 条脱敏阶段观测。
- `default/seal-before-native-round1.json`、`default/sources-native-round1/`：实际轮源码/构建摘要及测试原文件。
- `default/runtime-build-verification-native-round1.json`、`default/native-round1-docker-preservation-check.json`：运行的实际产物及原 28 个容器保护；测试标签资源归零。
- `delayed-install-round1.json`、`.log`、`runners/delayed-install-round1.mjs`：原失败。HTTP400/安装后200已发生，但对最小配置建线程阶段的错误断言失败，不能记通过。
- `delayed-install-round2.json`、`.log`、`runners/delayed-install.mjs`：独立所选组通过；首 turn 缺 Key 的 6 次退出与一笔400，安装原 Key 后下一 turn 一笔200、零认证错误。
- `classifier-and-correlation-round2.log`、`test-typecheck-round1.log`、`test-lint-round2.log`、`test-format-round2.log`：最终 6 项测试、测试类型/lint/格式检查。
- `validation-summary.json`：机器核对结论；`initial-worktree.json`、`final-preservation.json`：原文件/索引与构建保护；`evidence-sha256.json`：最终封存。

从仓库根目录运行观测器检查：`node --test management/frontend/tests/fixtures/native-auth-correlation.node-test.mjs management/frontend/tests/fixtures/native-auth-diagnostics.node-test.mjs`。

不要在本目录重跑或覆盖结果。后续使用新证据目录；只连接自有合成 HTTPS 端点并固定 OpenSSL 3，不能以关闭 TLS 校验解决失败。阶段记录不含助手内部检查点或唯一执行编号，受控延迟安装不代表正常 Main 的请求顺序。

详见[开发记录](../../../../docs/specs/litellm-native-auth-correlation-development-20261104.md)。

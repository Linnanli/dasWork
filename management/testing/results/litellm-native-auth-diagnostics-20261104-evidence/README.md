# 原生认证诊断证据（2026-11-04）

本目录与先前 TLS/Goal/压缩、L16 证据独立，原日期及原失败保持。当前故障对照第 2 轮通过，最终夹具的实际桌面最小启动第 1 轮同次通过（1 项、6 检查点）；原事故的具体助手触发仍未证明。

- `probe-round1.log`、`runners/probe-round1.mjs`：原失败；清理错误遮住前置分类断言，没有机器通过报告。
- `round1-observations-and-cleanup.json`：原故障时已写出的固定元数据及事后确认子进程退出、删除自有临时目录的记录。
- `probe-round2.json` / `.log`：5 类对照同次结果，真实固定 app-server，两个失败分支执行真实打包助手；端点为本地合成 HTTPS，不是 Java/LiteLLM 整链。
- `round2-source-observation.json`：运行中捕获的源码摘要，随后三个新夹具只做格式化；差异另列在 `post-probe-round2-source-differences.json`。
- `classifier-tests-round1.log`、`classifier-tests-round2.log`：两个版本各自结果；第 1 次单测通过不代表第 1 轮原生故障探针通过。
- `default/`：最终格式化夹具的独立实际 Java/LiteLLM/Hook/Electron/app-server 最小启动链、源码/构建封存、失败或通过结果及资源保护记录。

单测入口：`node --test management/frontend/tests/fixtures/native-auth-diagnostics.node-test.mjs`。

实际探针由 `runners/probe.mjs` 执行，要求 `DASWORK_TEST_OPENSSL_BIN=/usr/local/opt/openssl@3/bin/openssl`，仅使用自有合成端点，不调用付费模型。不要在本目录重跑覆盖已有结果；后续另建证据目录。

实际成功链仍记录了 4 次助手退出，而唯一推理带 Bearer、HTTP 200；分类与请求失败不能直接画等号。正式验收、历史根因与其他实施包不在本轮通过范围。完整结论见[开发记录](../../../../docs/specs/litellm-native-auth-diagnostics-development-20261104.md)。

最终构建一致性见 `final-build-consistency.json`：1817 份源码及 565 份产物均保持；原文件和索引保护见 `final-worktree-preservation.json`。当前机器结论见 `final-validation.json`，目录摘要见 `evidence-sha256.json`。

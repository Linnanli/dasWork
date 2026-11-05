# 双对话 Stop 接续证据（2026-11-04）

日期：2026-11-04。当前：第 3 轮 7 检查点通过至真实双流并发，点击 Stop 后未发出原生 interrupt，目标未有 interrupted、界面未知，整组失败；相关生产修复待确认。第 1 轮预检查及第 2 轮后端就绪失败分别保留。原 28/8 容器身份/状态/端口保持，专属资源已清理。生产 profile 第 4 轮独立通过不替代本组，正式未验。

- `checks/gates-round1.*`：实际上游 gate 函数的 8 项离线检查，无 HTTP、Docker 或推理。
- `checks/typecheck-round1.*`：pnpm 启动 180 秒超时摘要，未取得编译诊断；不能记为类型检查通过。`typecheck-round2.*` 为改用本地 tsc 后的结果；活跃来源断言复核后的最终类型结果为 `typecheck-round3.*`。
- `checks/lint-round2.*`、`checks/format-round2.*`：最终测试源码的定向检查和摘要；`list-round1.*` 仅证明 Playwright 能发现独立 Stop 场景。
- `checks/current-build-check.json`：569 个产品构建文件与前批静态封存相同、Desktop 生产源码未变；不是运行中构建证明。
- `stop_isolation/native-round1-preflight-blocked.json`：首次 Stop 实际启动停在 Docker 只读预检查，Playwright 未启动，未创建容器。
- 生产 profile 第 2 次启动证据位于[原接线批次](../litellm-native-profile-wiring-20261104-evidence/native_profile/native-round2-preflight-blocked.json)，同样在 Docker 预检查 30 秒超时。额外只读探测见 `checks/docker-readonly-probe.json`，25 秒超时，与两次实际启动尝试分开记录。
- `runners/scenario.py` 为独立执行入口，固定 OpenSSL 3 和原生镜像，关闭不相关模式；原准备版保留为 `pre-continuation-scenario.py`，原封存脚本保留为 `pre-continuation-seal.py`。

启动命令：`python3 management/testing/results/litellm-native-stop-isolation-20261104-evidence/runners/scenario.py native <新轮次> <新的八位十六进制标签> STOP_ISOLATION`。历史第 1 次尝试使用 `7da20c6e`，第 3 轮使用 `5adc8721`，禁止覆盖旧轮次；Playwright 输出、测试日志及实际测试的源码封存在 Docker 预检查通过后才生成。生产 Stop 修复尚待确认，不盲目重复当前失败组。

`initial-worktree.json` 属于前批仅准备 runner 时的历史快照；本轮开始时的 6337 项原修改及暂存内容以[本轮快照](../litellm-native-profile-wiring-20261104-evidence/worktree-before-chat-continuation.json)为准。最终文件保持核对及证据摘要见机器记录，不将静态封存冒充实际整组通过。

第 2 轮实际证据：`stop_isolation/native-round2-meta.json`、`native-round2-junit.xml`、`native-round2-conclusion.json` 和原日志；`native-round2-runtime-verification.log`、本轮 seal/sources；`native-round2-docker-preservation-check.json`。1 项启动错误、351.84 秒，后端 502/120 秒就绪失败，尚未进入 Stop 测试体。`native-round2-host-load.json` 记录期间负载，`host-resource-after-round2.json` 是退出后匿名汇总；不能以负载采样认定唯一根因。旧 `evidence-sha256.json` 保留准备期范围，后续实际结果另列清单。

第 3 轮证据：`stop_isolation/native-round3-meta.json`、`native-round3-junit.xml`、`native-round3-conclusion.json`、原日志及 `native-round3/` 下原始 proof；运行中构建、资源保持和 sources/seal 各自独立保存。`native-round3-backend-stack-sanitized.log` 是第一后端的 Java 初始化采样，不能解释第 2 轮的唯一根因。原 runner 保留 `runners/scenario-before-round3.py`；脱敏离线检查见 `startup-diagnostics-offline-check.json`。`stop-production-source-review-20261104.json` 仅记录调用路径及待确认范围，未改生产。详细方案及未验边界见[开发记录](../../../../docs/specs/litellm-native-stop-isolation-development-20261104.md)。

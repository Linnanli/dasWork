# MIG-09 原生预算进程崩溃，2026-11-04

当前结论：第二轮两阶段组同次通过；首轮失败独立保留。只补原生进程崩溃，不代表跨 Java worker 租约、多实例、完整 EB/MF 或正式验收。生产零改动，沿用显式模拟许可，零模型／付费调用。

- [三阶段记录](../../../../docs/specs/litellm-mig09-native-crash-development-20261104.md)、[机器结果](../litellm-mig09-native-crash-20261104.json)。
- `budget_crash/native-round1*`：原日志、JUnit、部分 proof、错误上下文、同轮源文件快照和运行时核对；提交后核对状态断言失败，不记整组通过。
- `budget_crash/native-round2*`：等待新 worker 完成观察后，两阶段同次通过。提交前额度 100；已提交但无回执额度 30、原生内部 200；两笔均 UNKNOWN、保留原 claim、无 ACK、零重发。
- [首轮等待诊断](round1-test-wait-diagnosis.json)、`diagnostic-source/`：受理保留旧 UNKNOWN、后续 worker 执行的实际源码和摘要；没有修改生产异步合同。
- 每轮 `native-round*-docker-preservation-check.json` 保留原 28／8 容器身份、镜像、状态、端口及本轮标签无残留的核对。
- `initial-worktree.json`、`final-preservation.json`、`sha256-manifest.json`：已有修改／未跟踪文件、HEAD、暂存区、最后实际源码／产物及材料完整性。原始失败日志保留原字节。

复验入口为 `runners/scenario.py native <新轮次> <唯一8位十六进制标签> BUDGET_CRASH`；固定 OpenSSL 3 和完整镜像 ID 由脚本提供。测试主动 SIGKILL 本轮精确 Native 容器，必须使用独占项目和本机 Docker 权限；只清理当轮标签，禁止全局清理。提交前停点已经取得 Java 发送 claim 并进入 Native HTTP；提交后停点由真实原生处理器返回 200，再在回执交付前终止，未伪造成功响应或 PG 额度。

# MIG-09 两个实际 Java worker 的在途租约，2026-11-04

当前结论：第 2 轮两阶段及旧 scheduler 恢复证明同次通过；第 1 轮失败保留。单 Native、显式模拟许可、零模型／付费调用，生产无本批改动；不代表迟到成功 ACK、原生多实例、完整 EB/MF 或正式验收。

- [三阶段记录](../../../../docs/specs/litellm-mig09-worker-lease-development-20261104.md)、[机器结果](../litellm-mig09-worker-lease-20261104.json)。
- `budget_lease/native-round1*`：原日志、JUnit、部分 proof、错误上下文、源码快照和运行时核对。提交前阶段通过，重启 Java 的旧端口就绪检查失败，第二阶段未开始。
- `budget_lease/native-round2*`：完整单轮 proof 及同轮快照。两个真实 Java 进程自然等待 30 秒租约，同一个 outbox 更换 worker、fence／attempts 到 2，各故障主体原生写一次；旧进程恢复后完成独立调额，原未知操作未变。
- [重启端口诊断](round1-restart-endpoint-diagnosis.json)：首轮未记录端口变化，不能认定唯一根因；第二轮实际记录 56828→57030。只修测试，不追认首轮。
- `compose-contract-round1-failure.json` 和 `compose-contract-round2.json`：准备检查遗漏 profile 的失败及补齐后通过，均未启动容器；与实际轮次独立。
- `post-cleanup-observation.json`：补充只读观察在清理后得到空列表并失败；原执行句柄随后确认终止，未因观察失败重跑。
- 每轮 Docker preservation、[最终 Docker 保留](docker-final-preservation.json)、`initial-worktree.json`、[最终文件保留](final-preservation.json)、[静态与链接检查](batch-final-checks.json)和 `sha256-manifest.json`：已有文件、HEAD／暂存区、源码／构建、原 28／8 容器及材料完整性。原失败日志保留原字节。

复验入口为 `runners/scenario.py native <新轮次> <唯一8位十六进制标签> BUDGET_LEASE`。固定 OpenSSL 3 和完整镜像由脚本提供；peer 仅由专用 profile 显式启动。测试主动终止／暂停／恢复本轮精确 Java 容器，并切换本轮 Nginx 后端，要求独占项目和本机 Docker 权限；只清理本轮标签，禁止全局清理。

Native 屏障的提交前释放调用真实处理器，提交后释放遮断真实 200 为 503；PG 及 lease/fence 全部只读核对，不注入假额度或强制租约到期。真实成功 ACK 的跨 worker 迟到处理不在本批通过范围。

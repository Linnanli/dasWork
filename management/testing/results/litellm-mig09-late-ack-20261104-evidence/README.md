# MIG-09 真实迟到 ACK 与跨 Java worker，2026-11-04

当前结论：第 2 轮完整所选组同次通过，第 1 轮超时失败保留。生产无本批改动；模拟许可、单 Native、零模型／付费调用，不证明原生多实例或正式条件。

- [开发及三阶段记录](../../../../docs/specs/litellm-mig09-late-ack-development-20261104.md)、[机器结果](../litellm-mig09-late-ack-20261104.json)。
- `budget_late_ack/native-round1*`：真实原生 200、自然接管、迟到 ACK 保留后，整 JVM 第二停点下完成观察超时；原 proof、错误上下文、日志、JUnit、源码、构建及资源记录保留。见[失败边界](round1-failure-boundary.json)，未保存超时状态，不认定唯一根因。
- `budget_late_ack/native-round2*`：第二停点只暂停旧发送线程。peer 新 RECONCILE 完成、真实页面成功、旧 dispatcher 恢复独立证明及同主体再次明确调额同次通过。
- [Compose 检查](compose-debugger-contract.json)：配置／环境相同，调试端口为原进程随机回环端口，peer 不发布。
- [静态记录](static-checks.json)、[pnpm 观察](typecheck-wrapper-observation.json)：取消静默但存活的包装器，直接 tsc 的首个类型错误及修正通过分别保留。
- `live-round1*`、`live-round2*`：只读补充观察，不代替完整单轮 proof。首轮最后观察碰到拆除中的服务，不据此重启测试。
- `final-preservation.json`、`docker-final-preservation.json`、`final-batch-checks.json`、`sha256-manifest.json`：已有文件／HEAD／暂存区、源码／构建、原 28／8 容器、定向检查和材料摘要。

复验命令：`runners/scenario.py native <新轮次> <唯一8位十六进制标签> BUDGET_LATE_ACK`。固定 OpenSSL 3 及完整镜像；专用 peer profile、调试 Compose 仅本场景加载。测试会暂停本轮 JVM／发送线程及切换本轮 Nginx 后端，要求独占本轮项目及本机 Docker 权限；退出清除断点、恢复线程并只清理自有标签，禁止全局清理。

HTTP 仍为生产 10 秒超时；真实 HTTP 返回后才暂停 ACK 持久化。首停点暂停 ALL 等待真实 30 秒租约，次停点 EVENT_THREAD 只挡住旧 sender。没有 SQL 写业务／租约／fence 或伪造成功响应；不改变业务规则或放宽 TLS。

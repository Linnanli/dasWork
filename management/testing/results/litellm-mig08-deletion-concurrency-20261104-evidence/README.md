# MIG-08 删除竞态与回执丢失，2026-11-04

当前结论：模型/凭据整组第 1 轮失败；第 2 轮独立模型组选定实际通过；managed 凭据 DELETE 受控入口缺口待用户确认修复。正式未验，生产零改动，零模型/付费调用。

- [三阶段记录](../../../../docs/specs/litellm-mig08-deletion-concurrency-development-20261104.md)与[机器结果](../litellm-mig08-deletion-concurrency-20261104.json)。
- 第 1 轮 `deletion/native-round1*`：原日志、JUnit、部分 proof、错误上下文、源文件快照、构建核对及资源保留。实际模型 200、凭据受控入口 404，整组失败，后续未执行。
- 第 2 轮 `deletion_model/native-round2*`：独立模型组日志、JUnit、完整 proof 与同轮快照。实际模型删除 200/200，向 Java 交付 200/503；查询及重放无第三次发送，UNKNOWN 保留。
- [入口缺口](managed-credential-delete-ingress-finding.json)、[固定镜像探针](managed-credential-ingress-probe.json)、`finding-source/`：当前 Java/入口的原文件及 SHA256。探针下游仅为可达标记，不是原生删除或真实认证证据。
- `ingress-probe-local-attempt.json` 保留 macOS 缺 Linux 进程 namespace 导致的前置失败；容器对照使用固定镜像且禁网，没有放宽身份或 TLS。
- `initial-worktree.json`、`final-preservation.json` 及 `sha256-manifest.json`：已有文件、HEAD、暂存区、最后实际源码/产物以及材料完整性。

复验入口为 `runners/scenario.py native <新轮次> <唯一8位十六进制标签> DELETION_MODEL`；固定 OpenSSL 3 和完整镜像 ID 由脚本提供。`DELETION` 是完整模型/凭据组，当前不可作为已通过基线。待凭据修复获授权并实施后，使用新轮次、新标签和对应固定新镜像实际核对，保留此处原失败。测试需要本机 Docker 权限；仅清理当轮标签资源，禁止全局清理或付费调用。

# L16 独立本机联验（2026-11-04）

当前结论：第 4 轮选定整组同次通过，正式验收未执行。没有付费供应商调用。业务范围和限制见[开发记录](../../../../docs/specs/litellm-l16-provider-recovery-development-20261104.md)。

| 轮次 | 完整结果 | 原证据 |
| --- | --- | --- |
| native-round1 | exit 1，333.44 秒 | [日志](provider_recovery/native-round1.log)、[运行信息](provider_recovery/native-round1-meta.json)、[证明](provider_recovery/native-round1/e2e-desktop-native-session-26e61-odel-and-session-boundaries-chromium/native-session-chain-proof.json) |
| native-round2 | exit 1，272.75 秒 | [日志](provider_recovery/native-round2.log)、[运行信息](provider_recovery/native-round2-meta.json)、[证明](provider_recovery/native-round2/e2e-desktop-native-session-26e61-odel-and-session-boundaries-chromium/native-session-chain-proof.json) |
| native-round3 | exit 1，342.42 秒 | [日志](provider_recovery/native-round3.log)、[运行信息](provider_recovery/native-round3-meta.json)、[证明](provider_recovery/native-round3/e2e-desktop-native-session-26e61-odel-and-session-boundaries-chromium/native-session-chain-proof.json) |
| native-round4 | exit 0，289.25 秒 | [日志](provider_recovery/native-round4.log)、[运行信息](provider_recovery/native-round4-meta.json)、[证明](provider_recovery/native-round4/e2e-desktop-native-session-26e61-odel-and-session-boundaries-chromium/native-session-chain-proof.json) |

前三轮的失败和夹具修正范围见[原失败分析](rounds-1-3-analysis.md)，不合并其检查点。第 4 轮 11 个检查点、五个带 Bearer 的原生推理请求（四成功、一次权限同步后的受控拒绝）均来自该轮原证明。

- 每轮使用固定镜像、OpenSSL 3.6.2 和严格 TLS；容器内 JAR、管理端构建、原生代码与夹具校验在 `provider_recovery/runtime-build-verification-native-round*.json`。
- 五个同步阶段均为现有首次同步成功；管理员重试分支本轮没有触发，不转记其增量验证通过。业务停用、原生 Key 同步和后续拒绝分别确认；受控带 Key 的 400 与历史无 Key 的初始 400 分开。
- 每轮原有 28 个容器（8 个运行中）及其身份、镜像、状态、端口保持；本轮拥有的容器、网络和卷均无剩余。Electron 和本轮 app-server 已关闭。
- `sources-native-round*/` 与 `seal-before-native-round*.json` 各自封存该轮源码及构建 SHA。原始失败、日期及先前续接证据保持。
- 最终夹具类型/lint 为 `fixture-checks-round6.json`；Python 语法见 `python-fixture-syntax.json`；新增夹具格式通过。类型检查中的早期失败也保留。
- `initial-*` 保存本轮初始工作区和 Docker 观测；`final-worktree-preservation.json` 与 `final-build-consistency.json` 记录最终差异和构建范围。`evidence-sha256.json` 为本目录最终文件清单（不含清单自身）。没有 reset、clean、stage 或 commit。

源码与编译类的对应观察见 `backend-compiled-class-observation.json`；四个编译类与 JAR 一致，不将时间戳当成全量可复现构建证明。本轮没有重跑未受影响的 Goal/steer、压缩、Git 或桌面全基线。

未来明确复验可用本目录 `runners/scenario.py native <新轮次数字> <新的八位十六进制资源标签> PROVIDER_RECOVERY`。运行器拒绝覆盖现有轮次，沿用固定镜像与严格证书配置，校验并仅清理本轮资源。

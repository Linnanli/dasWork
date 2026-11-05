# 生产 profile 网关身份接线证据

日期：2026-11-04。开发配置修复及定向验证通过；最新第 4 轮实际生产 profile 正常聊天/注销 1 项、8 检查点同次通过，运行中构建和原资源保持通过。原生产 profile 三轮失败保留在原目录，未覆盖或拼接。

- [开发记录](../../../../docs/specs/litellm-mig11-profile-wiring-development-20261104.md)、[机器结果](../litellm-native-profile-wiring-20261104.json)。
- `initial-worktree.json`、`original-build.json`：修改前工作区、暂存区及 JAR/生产类摘要。
- `EnterpriseNativeProfileTest-round1.xml`、`backend-package-round1-meta.json`、`backend-package-round1.log`、`packaged-profile-check.json`：6 项配置测试、离线打包及源码/JAR/生产类核对。
- `compose-check.json`：4 项实际配置检查，含缺值和空值拒绝。`typecheck-round1-*`、`lint-round1-*`：修改测试夹具的类型和 lint 结果。
- `docker-preflight-blocked-round1.json`：停在第一条只读 Docker 基线查询；未启动 Playwright 或容器变更。`docker-readiness-and-owned-process-check.json`：自有进程退出及 Docker 的有界复查。
- `native_profile/seal-before-native-round1.json`、`native_profile/sources-native-round1/`：受阻启动尝试退出后静态封存的源码及构建输入，非实际运行容器的核验。原名称来自复用的封存 runner，边界以本说明为准。
- `runners/scenario-round1-original.py`：受阻尝试执行的原脚本。`runners/scenario.py`：后续基线采集增加 30 秒只读超时。复测须使用新轮次、新自有标签；不覆盖本批结果。
- `worktree-preservation-check.json`、`diff-check.log`、`link-check.json`、`evidence-sha256.json`：最终差异、链接、原修改保持和证据清单。

保留固定 OpenSSL 3.6.2 和严格 TLS 条件、原生镜像 `daswork/litellm-native-policy:mig09-private-statistics-20261102` / `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。第 1/2 轮启动前 Docker 预检查阻碍保留；第 3 轮创建资源后服务启动超时，未进入聊天；第 4 轮独立完成实际 TLS、原生聊天及注销。供应商和许可仍为隔离合成范围，付费调用为零。

后续独立轮次：

- `docker-access-recheck-20261104.json`：相同 context/socket，默认受限环境权限不足、获准查询 0.24 秒成功；不推定旧超时根因。
- `native_profile/native-round3-*`：1 项启动错误、431.02 秒；数据库同步后服务未就绪，原资源保持与专属资源清理通过。`sources-native-round3/` 保留增加诊断前的夹具及 runner。
- `native_profile/native-round4-*`：最终退出 0、542.80 秒，JUnit 与 `native-round4/**/native-session-chain-proof.json` 独立证明 8 个检查点、原 Key 注销清理、零新增注销推理和进程退出；运行中构建匹配封存，原 28/8 容器身份/状态/端口保持、专属资源为空。
- `native_profile/native-round4-native-startup-stalled-sanitized.log`、`native-round4-startup-process-observation.json`：受控启动阶段和无局部变量堆栈、资源采样；本轮 Pydantic 构建后启动成功，不证明旧轮唯一原因。
- `native_profile/worktree-before-native-round3.json`：本次接续前新工作区基线；外部已完成的暂存变化原样保留，未提交/重置/清理。

旧 `evidence-sha256.json` 保留原配置交付快照范围；后续实际轮次使用新增清单，不能据旧清单核对当前诊断源码。

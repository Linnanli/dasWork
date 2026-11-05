# 2026-11-04 当前企业会话手动 MCP 证据

当前结论：开发交付测试能力，实际第 3 轮 1 项/13 检查点同次通过，正式未验。生产业务及构建零改动、零付费；许可、上游、用量和价格为明确合成。前两轮 MCP 配置失败仍保留，具体下层原因未完全解释；第 3 轮通过不能追认其修复。

- [开发及三阶段范围](../../../../docs/specs/litellm-mig12-mcp-tools-development-20261104.md)、[机器结论](../litellm-native-mcp-tools-20261104.json)。
- 三轮分别见 [R1 元数据](mcp_tools/native-round1-meta.json)/[日志](mcp_tools/native-round1.log)、[R2 元数据](mcp_tools/native-round2-meta.json)/[日志](mcp_tools/native-round2.log)、[R3 元数据](mcp_tools/native-round3-meta.json)/[日志](mcp_tools/native-round3.log)。原始 proof、错误上下文及 JUnit 位于各自输出目录；不拼接不同轮次。
- R1：328.76 秒、5 检查点后配置失败；首次新增误传编辑 `serverId` 的夹具错误已修正，但原轮没有足够下层信息确定唯一原因。R2：203.11 秒、相同 5 检查点后配置失败。R3：346.28 秒、13 检查点同次通过，实际回显及受控错误各 1 次，刷新/冷重启读取零重放，MCP 不可用时原/新普通聊天均完成；原 Key、两端期限及旧表零写入保持。
- 各轮 `seal-before-*`/`sources-*` 各自封存 1911 份源文件及 565 份构建产物 SHA；`runtime-build-verification-*` 核对实际 JAR/前端/Native 安装源及挂载的合成上游。三轮原 28/8 容器及端口均保持，本轮 Docker 资源均为零；R3 观测 9 个 MCP 进程，退出后剩余零。
- `stdio-protocol-preflight.json` 只证明 stdio 服务的协议预检查。`catalog-probe.json`、`service-probe.json`、`metadata-probe.json`、`metadata-shared-probe.json`、`metadata-concurrent-probe.json` 为零模型请求的独立真实配置 API 定位，最后一组 8 次并发读取成功，不替代 Desktop 验收。`catalog-probe-attempt1-failed.json` 保留脚本目录计算失败，未创建临时资源或启动 app-server。
- `runtime-client-dependency-audit.json` 是运行后对实际 CJS 解析及 CJS/ESM 方法、SHA 的补充，不追认运行前封存；没有据此重建。
- `typecheck-round1` 原失败及 `typecheck-round2/3/4` 通过保留；对应 lint 通过。测试观察器只保留公开工具/配置请求阶段、固定分类和退出归属，不保留凭据/配置值/工具结果正文。现有 packet 日志未输出无方法 RPC 响应，因此本批响应分类无实际观测，前两轮原因保持未定。
- `initial-*`、`worktree-preservation-check.json`、`actual-build-preservation-check.json` 核对已有文件、暂存项、HEAD 及最终实际轮构建；`document-links-check.json`/`diff-check.log` 为文档和差异检查；`evidence-sha256.json` 为所有写入结束后的最终清单。

复测使用现有 `MCP_TOOLS` 独立场景、Browser/Health/Session/AuthCorrelation，关闭其他模式；固定 OpenSSL 3.6.2、Native 完整镜像 ID、单 worker、零重试。完整实际命令和环境见每轮元数据。必须使用新的轮次和自有标签，保留本批封存材料。

四项待确认生产部分、历史初始 HTTP 400 的具体助手触发、原完整基线失败、完整 AC-05/CNY/多实例/生产部署和正式 R01–R06 均不升级。

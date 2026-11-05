# 2026-11-05 接续核对证据

本目录是新批次，保留此前所有失败、原始证据和测试资源。当前结论见 [final-acceptance.json](final-acceptance.json) 与[开发记录](../../../../docs/specs/litellm-continuation-development-20261105.md)。独立轮次不能拼成一次整链通过。

- `workspace-before.json`、`git-*-before.bin`：开始时的既有文件摘要、原始工作区状态和暂存区。
- `multi_native/native-roundN-*`：原实际夹具的单次运行、JUnit、源码/产物封存、运行产物核对、就绪观察及归属资源保留检查。第 2 轮使用独立报告文件，未覆盖第 1 轮。
- `main-driver-budget-roundN.json`：当前统一驱动的受控本机诊断。第 1–3 轮使用 Electron 执行原助手，第 4 轮仅在临时诊断中使用 Node；所有轮次均使用同一原助手代码。第 4 轮未经过 Electron UI、Java 或 LiteLLM。
- `runners/snapshots/main-driver-budget-roundN.mjs`：按各轮结果中的 SHA 核对的实际诊断脚本版本。
- `production-build/`：第 1 轮原生产 Dockerfile/context 构建的完整日志、退出状态、输入摘要与原资源保留结果。
- `download-preflight.json`：宿主机对原失败公开下载地址的严格 HTTPS 对照，不证明 Docker 构建器已恢复。
- `download-builder-preflight/`：原 Maven tag 的 Docker Buildx registry 元数据查询及原错误，不是完整构建或镜像拉取通过。
- `local-exit-inventory.json`：本机 Docker context 的候选入口/PID/镜像核对，不证明正式 host 清单完整或旧存量排空。
- `statistics-source-audit.json`：固定镜像实际安装源码摘要、日期表达式和剩余来源边界，不是完整 writer 分支验收。
- `historical-http400-evidence-review.json`：旧现场证据摘要与缺失关联边界，不追认旧失败原因。
- `final-workspace-validation.json`：本批最后的文件、暂存区、脚本语法和文档链接检查。

`runners/` 仅用于本机诊断和证据封存，不加入生产运行路径。原生凭据、私有配置、状态机、TLS、模型调用入口与共享部署均不由这些脚本替换。真实供应商付费调用为零；测试助手和上游使用归属明确的临时本机资源。

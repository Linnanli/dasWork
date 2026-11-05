# 生产 Dockerfile 构建证据（2026-11-04）

本批 `094b1e72` 两轮均未生成生产镜像，未进入应用编译。原始失败分别保留；本机镜像构建和正式验收均未通过。详见[开发记录](../../../../docs/specs/litellm-mig11-production-build-development-20261104.md)及[机器报告](../litellm-native-production-build-20261104.json)。

- `backend-round{1,2}-meta.json`、`backend-round{1,2}.log`：生产后端构建均在获取 Dockerfile frontend 的 Docker Hub token 阶段超时。
- `frontend-round1-meta.json`、`frontend-round1.log`：npm 包下载 `ECONNRESET`，未编译应用。
- `frontend-round2-meta.json`、`frontend-round2.log`：原定 1200 秒截止时间到达而取消，非正常退出码；最后下载 981/1694 个依赖。
- `host-build-source-access.json`、`container-build-source-access.json`：短请求 200，仅表示各自检查，不替代构建通过。
- `dockerfile-frontend-daemon-pull-meta.json`、对应 `.log`：新标签未存在时的独立拉取失败，registry manifest TLS 握手超时。
- `docker-daemon-network-metadata.json`：修正后的 JSON 字段读取；`*-before-json-field-correction.json` 是无效初始诊断的原件，不能作为当前代理状态。
- `diagnostic-checkpoint.json`：第 2 轮前端仍在运行时的历史检查点，不能覆盖最终报告。
- `source-seal.json`、`sources/`、`source-check-before-round2.json`：9 份生产部署输入身份及原件，未改生产 Dockerfile/配置或依赖锁。
- `docker-before.json`、`docker-after.json`、`docker-*-round2.json`：只保存容器身份、镜像、状态和端口；不包含环境秘密。
- `docker-preservation-check-round2.json`：首次比较误将运行时端口与基线配置端口对照而失败；原件保留。`docker-after-round2-port-binding-recheck.json` 和 `docker-preservation-check-round2-correction.json` 按基线的 `HostConfig.PortBindings` 只读重核，作为最终资源结论。
- `worktree-before.json`、`worktree-check-before-documentation.json`、`worktree-preservation-final.json`：原有文件、Git HEAD/暂存区索引及本批允许的文档增量核对。
- `documentation-before/`、`final-state-snapshot/`：原文档版本与本批最终状态副本；历史证据清单不改写。
- `runners/`：第二轮原执行脚本及封存脚本；脚本包含第二轮标签和文件名，不能直接重用为新轮次。
- `documentation-and-runner-checks.json`、`evidence-sha256.json`：新增链接、脚本语法及该批文件摘要；不要求未来现行文档一直保持本批字节。

没有模型或付费调用、共享部署切换、代理/TLS 调整或已有资源删除。正常聊天/注销第 4 轮和双对话 Stop 第 3 轮各保留原批次结论，不能与本批拼接为生产镜像整链通过。

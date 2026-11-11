# LiteLLM 会话检查与内部管理扩展

## 当前会话 Hook（2026-11-10）

`create_app` 默认且仅接受 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE=LITELLM_SESSION_ADMISSION_V1`；旧 hold/V2 profile 显式拒绝启动，不自动降级。发布时将 Runtime、Java 和 Responses 推理入口作为同一组合验证。

LiteLLM 负责原生 Key 认证、模型权限、预算及限流。Responses 入口只接受单个 `Authorization: Bearer` 凭据头。`SessionPolicy` 从本次请求的原生 Virtual Key 认证结果读取 SHA-256 指纹，每次 Router deployment 发送前经单向 HTTPS 调用 `POST /enterprise/internal/ai/session-admission`。客户端用部署 CA 和主机名验证 Java，Java 在 Compose 的 `default` 网卡上监听 `9444`。唯一请求字段为 `contract`、`presentedKeyFingerprint`、`requestId`，合同固定为 `LITELLM_SESSION_ADMISSION_V1`。Java 从 V050 不可变关联读取用户与会话，核对真实 Sa-Token/Redis、当前账户及 PG 撤销状态。外部会话读取不持 PG 锁，返回前重核可变 PG 状态。每次上游重试都重新检查，检查失败即停止尝试。

固定版异步 Responses 在原生 HTTP 处理器发送前检查。转为 Chat Completions 的请求由 `acompletion` 部署回调检查。两条路径复用同一个异步 HTTPS 客户端。普通请求及桌面本地函数工具请求每次发送检查一次。带 MCP 或文件搜索工具的请求在原生处理前也检查会话，覆盖可能发生的工具发现和搜索。

成功信封 data 仅含 `{contract,requestId,checkedAt}`，描述同次观察，不授予后续可复用许可。失败、非 200、身份或回包错误和依赖不可用均拒绝。正常模型路径不发送旧认证失败任务命令；原生认证失败终止该 HTTP 请求。后台 Responses 仍未开放。推理认证失败保留原生 401。活动请求由 Uvicorn 和 Compose 的优雅退出等待处理。

旧网关的 Hold 和凭据认证失败写入口在 Java 服务身份校验后返回 410。原 Hold 查询和收尾、已有拒绝记录继续通过 `9443` 的 mTLS 用于历史处理。

本机 Compose 开发环境已验证实际桌面和两条 HTTPS 路由的真实模型推理。隔离验收还覆盖会话认证错误与续发、撤权和原 Key 恢复，以及两个客户端跨祖先部门调岗前后的预算归属与超限拒绝。正式企业许可和供应商实际账单仍待生产验收。[当前执行计划和验收范围](../../../docs/adr/2026-11-08-litellm-runtime-simplification-proposal.md#2026-11-09-实施进展)

## 内部管理入口（2026-11-11）

产品部署的外部推理入口由现有 Nginx 限定为两条 Responses 路径。内部管理请求交由 LiteLLM 原生路由和权限处理，包括原生成员操作以及 `managed`、`c数字` 凭据的删除。启动时仍校验 Master Key，ASGI 入口继续拒绝 WebSocket 请求。

固定镜像的内部 TLS 验收覆盖 `managed`、旧 `c7` 和原生管理员操作的普通名称凭据，均可创建、查询、更新和删除。员工会话 Key 调用原生凭据接口返回 403。

指定日期计价由[镜像构建](../README.md#构建和校验)验证。原生管理直接使用 LiteLLM API 保存模型与价格。旧 `POST /daswork/native-process:pricing-extensions` 返回 404。

## 原生模型健康检查

Java 管理页面通过内部管理连接调用原生 `GET /health?model_id=<UUID>`，探测单个部署并接收原生 HTTP 状态和回包。LiteLLM 校验原始调用方的身份和权限。探测进入发送前 Hook 时，Hook 在没有 Responses 请求上下文的情况下识别 LiteLLM 生成的内部健康身份，跳过 Java 员工会话校验。内部端口上，原生授权的批量 `GET /health` 和 `POST /health/test_connection` 同样适用。

当前部署关闭后台健康检查。将来开启时，进入同一 Hook 的定时探测也会按原生健康身份处理。

## 历史归档

旧 Hold/V2 及独立诊断的说明、命令和原有证据见[历史归档](history-hold-v2-20261110.md)。

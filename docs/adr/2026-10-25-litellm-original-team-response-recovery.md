# ADR：按原进程查回 Team 权限更新的成功回执

> 2026-10-30 当前适用范围：原写归属、未知先查及防止旧结果覆盖新授权的原则保留；同步改为原生更新优先、必要替换、失败管理员重试，旧队列/状态机不自动成为新方案前置。 详见[统一 ADR](2026-10-30-litellm-confirmed-business-alignment.md)及[现行计划](../specs/litellm-a04-implementation-plan.md)。以下原状态/结果保留其日期和环境，不代表新目标完成。

**Status:** Accepted for PF02 implementation; native effectiveness and complete UNKNOWN recovery remain open.
**Date:** 2026-10-25
**Deciders:** 按用户已采纳的权限同步、一次发送及 UNKNOWN 原结果查询合同实施。

## Context

[原写入顺序 ADR](2026-10-25-litellm-permission-sync-write-order.md)要求同一 Team 的前序原生更新取得原回执后，才能发送后续版本。读回匹配不能证明旧处理器已经结束；仅重建 Java worker 也不能获得再次发送的资格。

固定 core `1.106.0` 提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d` 的 Team 更新接口没有模型权限 CAS。原文件 `litellm/proxy/management_endpoints/team_endpoints.py` 的 SHA-256 为 `3c19872ef9458764893956cc2a56dd193f2f70f2cb19a3aee922c9bd3533b8be`；更新处理器等待原数据库更新完成后才返回成功对象。可以在项目已有 ASGI 入口内保留这次原处理器的结果，支持 Java 丢回执后的只读查回；该结果不证明其他 worker 的认证缓存已经失效。

## Decision

在现有受控 ASGI 入口增加私有 `DASWORK_NATIVE_TEAM_WRITE_V1` 合同，不修改 LiteLLM 上游源码，不创建另一套 Team 数据库写入实现。

1. Java 在永久占用发送权前调用 `:ready`，确认扩展可用并取得当前原生进程 UUID。生产入口仅在实际加载的 Team 原文件位于 `/app/.venv` 且摘要完全匹配时开放该能力；旧入口不支持时保持待处理，不降级调用旧 POST。
2. V034 将原生进程 UUID 与原意图、永久发送 token、通道及权限范围绑定。已发送记录不能更换进程；历史没有进程 UUID 的 UNKNOWN 记录也不能补填新进程冒充原发送者。
3. `:write` 在任何原生调用前占用进程内原意图。由同一进程调用原 `/team/update` ASGI 路径，保留原生认证、校验、数据库和缓存处理；仅提交管理范围内的 `team_id`、`blocked` 及非空 `models`。重复写入同一意图被拒绝。
4. 只有完整原生 ASGI 调用正常返回、响应完整、状态为 200 且正文为有效 JSON 对象，才记录 `SUCCEEDED`。发出最后一段正文但处理器尚未结束仍为 `RUNNING`；取消、异常、不完整或非法响应均保持 `UNKNOWN`。调用方连接不参与原结果的内部捕获。
5. `:observe` 必须匹配原进程、意图、token 和精确范围摘要。Java 仅凭原 `SUCCEEDED/200` 恢复原记录的写入 ACK，不重新发送更新，不将原生读回、状态查询或新进程的缺失记录当成原 ACK。

私有接口继续使用现有固定证书通道和管理凭据。每次观察绑定新 challenge 及观察时间；响应只含非秘密的身份、摘要、状态和原 HTTP 状态，不返回原生正文或 Key。

## Options Considered

| 方案 | 复杂度 | 恢复范围 | 判断 |
| --- | --- | --- | --- |
| 读回匹配或超时后重新发送 | 低 | 无法排除原更新仍在执行 | 不采用，迟到旧写可能覆盖新权限 |
| 原进程保留原处理器结果，Java 只查原结果 | 中 | 原处理器成功、Java 丢回执，且原进程仍在 | 采用，保持原生写入路径及同 Team 顺序 |
| 修改原生数据库加入权限 CAS 或持久执行账本 | 高 | 需另行证明跨进程、数据库提交和恢复语义 | 本次不引入，固定上游接口没有该合同 |

## Trade-off Analysis

该扩展消除“原处理器已成功、原进程仍在、Java 未收到回执”造成的持续等待。记录只存在原进程内，不提供原生进程重启后的历史查询，也不证明 NOT_FOUND 对应的旧请求从未到达。Java 重启后可以恢复查询；原生进程重启后仍按 UNKNOWN 处理。

原意图在进程生命周期内不删除、不按 TTL 淘汰，避免迟到重复请求重新获得写入机会。每进程最多保留 4096 个意图；容量用尽拒绝新写入，但保留查询。容量、进程路由和完整停流恢复需要在后续部署闭环中处理，不能把重启当成已完成旧写的证明。

## Consequences

- 原写入成功 ACK、当前 Team 读回、完整接流量范围及缓存生效仍分别记录。恢复 ACK 只解除同 Team 的前序写入等待，不授予新 Key 签发、采用或生产资格。
- `RUNNING`、`NOT_FOUND`、`UNKNOWN`、错误进程、通道变化和旧记录缺进程身份都不解除前序等待。
- 普通聊天继续使用原生 app-server/网关链；扩展不可用仅阻止需要该能力的新权限写入，不创建桌面模型客户端。
- 失败处理器、原生进程退出、全部服务实例的认证缓存及等待 Main 期间撤权仍需完整恢复和实际验证。

## Action Items

1. [x] 完成原进程回执合同、V034 迁移、Java 恢复及实际固定原生入口验证。141 项 Java 和 135 项 Python 按不同用例跨轮通过，实际入口前两轮夹具失败及 721 份生产 class 稳定性分别保留，见[原进程回执报告](../../management/testing/results/litellm-native-permission-original-response-20261025.json)。不是一次整套通过，不证明原生全实例生效。
2. [ ] 接入完整服务范围的权限生效与签发/采用门禁，覆盖旧 Key、缓存命中、新实例及等待 Main 中撤权。
3. [ ] 完成原进程不可用及失败处理器的完整停流恢复，保留历史 UNKNOWN 和原发送身份。
4. [ ] 对应闭环通过后，再删除逐请求 D01 重算及独立模型请求发送许可。

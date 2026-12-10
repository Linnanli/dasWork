# Desktop 会话 Key、准入与执行合同

本合同按 2026-11-29 的 LiteLLM 1.109.1 社区方案描述 L07–L11 的现行边界。部署状态和阶段证据见[接入架构](litellm-integration-architecture.md)及[社区版执行与验收](litellm-enterprise-license-free-execution-plan-20261127.md)。旧“执行实例持有证明 V1”全文见[历史快照](litellm-execution-proof-v1-history-20261030.md)，更早增量见[原历史记录](litellm-execution-proof-v1-history.md)。

## 1 登录、交付与隔离

- 正常 Desktop 登录时长默认 24 小时（86400 秒），不续期；`/desktop/auth/me` 和 Main `AuthService.refresh()` 只核对原会话，不延长有效期。改密受限会话不得派发模型使用凭据，转为 NORMAL 后执行正常登录交付流程；Web 管理会话和受限临时凭据期限仍按原负责合同执行。
- 登录成功后立即创建并向 Main 交付会话 Virtual Key；员工＋客户端登录会话一个 Key，多个对话及获授权模型复用，不依赖 task/generation 存在。会话与 Key 使用同一服务端时长配置，Java 在签发时、LiteLLM 在创建时分别计算到期；原生使用 duration，默认 `24h`。不要求两个 expiresAt 相等，不增加绝对到期补丁。时长调整只影响新会话，既有会话和 Key 保持原期限。
- Java 业务 Token 与 Virtual Key 分开；Main 私有保存，Renderer 只收到身份和就绪/失败/待核对状态。服务端关联 Key、用户、企业及会话，客户端声明的 user/team/tags 不授资格。
- 复用既有取密、加密存储及受认证本机助手；不得将随机端点、Main 私钥持有或 Key 持有表述为 OS/官方客户端认证。继续保留有真实用途的服务间和助手认证。
- 交付失败与登录结果分开；重试不延寿、不盲目再建有效 Key。重启仅恢复仍有效的本人会话及原 Key 关联，无法恢复时明确凭据未就绪，不重放未知模型执行。

Java 登录响应的 `expiresAt` 表示会话期限，Main 私有 `modelCredential.expiresAt` 表示原生 Key 实际期限。Main 分别保存并核对两者。交付重试取回原 Key 和原期限，保持原生 duration。仅在确认从未创建且原会话仍有效时完成首次创建。Main 根据两项期限判断是否继续受管执行，LiteLLM 根据原生 Key 的有效性处理推理请求。期限差异仍按原会话处理。

## 2 同次模型请求

Main 经 AI-free client 启动和控制 app-server。app-server 通过 Nginx 的 HTTPS Responses 入口调用 LiteLLM。LiteLLM 原生校验 Key、模型权限、预算和限流，以当前原生 Key 状态决定是否放行请求。

Java 在登录、组织授权变更和安全撤销时维护会话与 Key 的绑定及原生同步。Desktop V3 通过管理 API 读取配置，准入合同为 `LITELLM_SESSION_ADMISSION_V1`。原有逐请求 Java Hook 已退役。请求 ID、原生 thread/turn 与脱敏日志继续由各层记录。

旧 `NATIVE_REQUEST_REGISTRATION_V2`、`NATIVE_REQUEST_ATOMIC_ADMISSION_V2`、hold/confirm/send-claim 及任务 `TASK_LIMITS_V1` 不再是目标准入合同。旧回执保持原语义，只供原结果查询与必要收尾；不能将旧签名重新解释成新会话凭据。

## 3 组织变更和 Key 生命周期

普通调岗、组织路径及模型授权变化不递增 `auth_version`，不撤销或重签原会话；保留数据/组织版本，通过既有 D01 及会话 Key 同步服务更新全部受影响的有效客户端会话 Key。认证版本仍服务于既有安全撤销，管理角色/管理范围收窄等独立安全规则不变。不得通过修改旧会话的认证版本绕过失效检查。

通过原生接口原地更新现有 Key 的模型限制、Team/Tags 等属性，保持 Key 身份、会话归属和原到期时刻，Main/助手继续使用同一 Key。一个 Key 不改归另一员工，不建立默认五分钟轮换、候选周期交接或续期平台。

Team 成员关系清理必须晚于相关 Key 迁移确认：核对新 Team 映射及成员关系，调用 `/key/update` 更新原 Key 并读回，确认相关有效 Key 已迁出、失效 Key 已完成必要安全清理后，才按需移除旧成员。固定版 `/team/member_delete` 删除该用户在指定 Team 下的 Key；迁移失败/未知/部分成功不得提前调用，不自动生成替换 Key。更新省略 duration，Java 会话期限也保持不变；历史费用保留发生时归属。详细规则及固定源码见[业务审查第 5.8 节](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)。

2026-10-31 明确：本期不默认设计、开发或验收替换 Key 交付链。若实际核实发现原地更新不能满足具体场景，停止相关开发，说明证据并提交替换设计通知用户，待确认后再实施；不能把登录交付重试接口扩成未确认的替换入口。若触发设计，需说明新 Key 交付、Main/助手换用、旧 Key 撤销顺序和异常恢复，并保持原会话到期与秘密隔离；当前未认定存在此类缺口。

同步失败报错、管理员重试，接受期间旧权限可能有效，不使会话失效；超时/部分成功先查询，按最新业务授权补完。模型权限效果与原生写入 ACK 分开确认；零授权正确同步后由 LiteLLM 拒绝所有模型，不把空列表未经核实当作拒绝全部。

## 4 停止、失效与恢复

| 事件 | 会话与 Key | 执行 |
| --- | --- | --- |
| 到期 | 会话与 Key 按相同有效时长分别到期。Java 处理到期会话及关联 Key 撤销，LiteLLM 拒绝已到期或已撤销的 Key | Main 得知任一凭据失效后中断对应执行，由用户重新登录 |
| 退出 | 当前会话失效，撤销当前 Key | 中断该会话对应执行 |
| 禁用、密码重置、本机恢复 | 全部既有相关会话及 Key 失效 | Main 得知后中断受影响执行 |
| 单对话 Stop | 会话和共享 Key 保持 | 仅中断指定执行 |
| 普通调岗/组织授权变化 | 会话保持且不递增认证版本；原 Key 更新 Team/Tags/模型权限，各自原期限不变 | 更新生效后按新限制发送；不自动重试原执行 |
| 全部模型授权成功撤销 | 登录保持，原 Key 保留；LiteLLM 拒绝所有模型请求 | 不因零授权重签会话或 Key |
| 组织授权同步失败 | 会话保持，权限可能仍为旧值 | 按原执行事实处理，不用强制退出代替同步 |

Java 会话失效后，关联 Key 进入已有原生清理流程。撤销确认前，网关按原生 Key 当时的状态处理请求。已经获准或开始的请求通过 app-server 中断与实际结果收尾。Key 失效、原生 turn 终态、工具停止、Provider 停止和最终费用不互相代替，未知不自动补发。

恢复保留账号/task/thread 永久归属、工作区/模型/审批/sandbox、当前执行及未决操作检查。最近已确认 turn 与末尾状态只作有界核对，不恢复全量旧历史比对或 64 turn 限制。`codex-chat:attach` 只重连和重放 journal，不创建 turn。日志中旧限额/签名/凭据字段按版本读取，不抹去未知结果，也不为已取消规则继续限制新执行。

## 5 迁移及验收

所有受管入口，包括普通聊天、续聊、Goal、steer、压缩/辅助请求、工具后续请求和 Git 提交信息生成，统一使用会话 Key 和 LiteLLM 原生鉴权。适用入口清单和 13 个 V2 入口证据见[历史受管入口记录](litellm-managed-entry-acceptance-20261027.md)。

实施拆分、旧活动执行和历史 journal 的收尾条件见[退出方案](litellm-legacy-exit-plan-20261030.md)。历史请求查询与清理可通过私网 `9443` mTLS 保留。会话 Key 的验证范围包括并发交付、跨对话与模型复用、两项期限、撤销、异常、中断与恢复。现行结果按实际验证环境记录。[社区版执行与验收](litellm-enterprise-license-free-execution-plan-20261127.md)

# ADR：LiteLLM 权限同步保留原写入归属及顺序

> 2026-10-30 当前适用范围：原写归属、未知先查及防止旧结果覆盖新授权的原则保留；同步改为原生更新优先、必要替换、失败管理员重试，旧队列/状态机不自动成为新方案前置。 详见[统一 ADR](2026-10-30-litellm-confirmed-business-alignment.md)及[现行计划](../specs/litellm-a04-implementation-plan.md)。以下原状态/结果保留其日期和环境，不代表新目标完成。

**Status:** Accepted for PF02 implementation; full native effectiveness remains unverified.
**Date:** 2026-10-25
**Deciders:** 按用户已采纳的 PF01/PF02 职责与故障合同实施。

## Context

Java 在组织/授权变化时计算权限并同步原生 Team/Key，LiteLLM 在模型请求到达时校验权限。V031 已保存期望结果，V032 已接原 Key 的业务撤权和既有清理。Team 更新仍缺持久写入归属；这一管理变更流程不进入逐请求模型权限计算。

固定源码 `246c0e126b6ef09654af058a9f0cb966ad78c18d` 中，`UpdateTeamRequest` 没有模型权限版本或调用方预期版本字段；`update_team` 等待 `_write_team_update` 完成后继续。仅修改 models/blocked 时，写入按 Team ID 执行；金额专用 guard 不构成模型权限 CAS。证据见本地原文件 [请求类型](../../reference-projects/litellm/litellm/proxy/_types.py#L1923)、[写入函数](../../reference-projects/litellm/litellm/proxy/management_endpoints/team_endpoints.py#L1321)和[更新调用](../../reference-projects/litellm/litellm/proxy/management_endpoints/team_endpoints.py#L2663)。本轮核对这两个文件无本地修改。线上源码抓取未成功，判断依据是固定提交的本地源码及已有单 worker 行为测试。

当旧 POST 超时但服务端仍可能执行时，读回恰好符合旧期望，不证明旧请求已经结束。如果此时发送新权限，迟到旧写入可能覆盖新值。租约到期和 Java 进程重启同样不能证明原生写入没有发生。

## Decision

新增 V033 原生 Team 权限写入记录，冻结 batch、部门映射、Team/Organization、通道摘要和精确路由。每条记录最多取得一次永久发送 token；后台观察租约允许其他 worker 接管查询，不能重新取得 POST 机会。

同一 Team 有未取得原生写入回执的原发送时，后续写入保持待处理；数据库唯一约束和事务条件共同约束。发送 ACK、当前查询结果、完整服务范围/缓存生效分别记录。原 sender 的迟到 ACK 可以提交到原记录，不因观察租约或期望版本变化而丢失；它不会修改新期望头或授予模型请求发送资格。

当前原生值已匹配、没有前序未知写入时，仅记录本次观察，无需重复 POST。未发送的过期计划标为 SUPERSEDED；已发送的原意图不取消、不复用、不改目标。通道变更不重定向原写入。空模型集合使用 blocked=true，省略 models，保持原生空数组不限模型的边界。

原生 HTTP I/O 全部在短数据库事务之外。该流程不写预算、消费或周期；不改变桌面 app-server 推理边界，也不删除现有逐请求保护。

## Options Considered

| 方案 | 复杂度 | 可恢复性 | 取舍 |
| --- | --- | --- | --- |
| 超时自动重发，读回匹配即允许下一版本 | 低 | 表面较高 | 无法排除迟到旧写入覆盖新授权，不采用 |
| 永久原发送归属，ACK/观察分开，同 Team 顺序推进 | 中 | 查询与迟到 ACK 可自动收敛 | 采用；无法取得原 ACK 时阻止后续写入，等待更强的恢复证据 |
| 原生模型权限版本 CAS | 原生支持时较低 | 可防旧版本覆盖 | 固定接口未提供该模型权限合同，不假造版本语义或修改上游源码 |

## Consequences

确定 ACK 后的查询失败不丢失 ACK；原生响应丢失后不会再发送同一意图。观察恢复、版本过期和新计划不会清除旧发送归属。无关权限版本变化仅需观察相同原生范围。

永久丢失 ACK 可能使受影响 Team 同步持续 UNKNOWN；读回匹配不能解除该状态。完整目标仍需将受影响主体/入口的拒绝措施、原发送结束证明或经核验的完整停流恢复接入。当前组件不把这一缺口改成成功，也不声称跨系统原子撤权或多副本缓存已生效。

## Action Items

1. [x] 实现并验证原 Team 写入记录、后台消费者 tick、单发送、顺序、迟到 ACK 和只读恢复。组件与相关回归共 116 个不同用例跨三轮通过，范围及失败记录见[Team 同步报告](../../management/testing/results/litellm-native-permission-team-sync-20261025.json)；未验证部署后的 Spring worker 启动或原生完整生效。
2. [x] 接管理端同步状态只读接口及页面；原写入、读回和生效资格分别展示，见[同步状态报告](../../management/testing/results/litellm-native-permission-status-20261025.json)。当前版本签发/采用门禁仍待接入。
3. [ ] 完成完整接流量范围的缓存/旧 Key/等待 Main 中撤权验证，以及无 ACK 的原发送结束恢复。原进程仍在时的成功回执查回采用[后续 ADR](2026-10-25-litellm-original-team-response-recovery.md)，不将进程退出或 NOT_FOUND 当成完成证明。
4. [ ] 替代闭环通过后，再移除旧逐请求 D01 与独立模型请求发送许可。

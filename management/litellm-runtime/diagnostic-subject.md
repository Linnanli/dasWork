# 独立诊断主体来源

模型诊断使用部署端预先建立的 LiteLLM 原生用户与团队。它们不能复用业务用户或部门团队。管理服务仅在 `enterprise.ai.native-management.enabled=true` 时加载这份来源；未配置时，诊断主体核验不可用，检查执行入口继续关闭。

将以下 JSON 放在管理服务可读的绝对路径，作为只读部署文件，并在服务配置中设置 `enterprise.ai.native-diagnostic-subject.path` 和 `enterprise.ai.native-diagnostic-subject.sha256`。后者是**文件原始字节**的 SHA-256 小写十六进制值。文件或摘要只给一项、文件是符号链接、内容字段错误或摘要不符，管理服务启动失败。变更来源必须重新计算摘要并重启服务；前端和诊断请求没有修改这些值的入口。

```json
{
  "schemaVersion": 1,
  "kind": "DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",
  "departmentId": 42,
  "organizationId": "dw-organization-REPLACE-WITH-VERIFIED-ID",
  "userId": "dw-diagnostic-user-REPLACE-WITH-DEDICATED-ID",
  "teamId": "dw-diagnostic-team-REPLACE-WITH-DEDICATED-ID",
  "maxCheckBudgetCny": 1.00
}
```

部署前在固定版本 LiteLLM 中建立独立原生团队和 `internal_user` 用户，并把二者绑定到**已核验的业务原生 Organization**。用户的 `team_id` 必须是该团队；若 `teams` 非空，只能包含该团队。用户和团队不得设置各自的 `max_budget`，诊断的单次费用上界由每个检查的独立 Key 提供。`departmentId` 必须是当前企业中有效的业务部门；服务每次按当前根部门到该部门的完整路径读取已核验原生 Tag 与预算，并核对用户、团队、组织和映射没有被业务主体复用。原生读取发生在业务事务外，完成后服务再次读取业务版本和路径，变化即拒绝使用该绑定。

`maxCheckBudgetCny` 是后续检查 Key 的部署端上界来源，不能由页面提交覆盖。原始检查意图保存来源文件摘要，以及企业和完整祖先部门预算映射的摘要；Key 发送占用前重新核验原生主体和预算，并在占用事务中复核业务路径。来源变更、预算路径变化或超过部署上界都会拒绝占用。V075 以前缺少预算路径摘要的历史意图仍可读，但不能在迁移后首次占用 Key。当前代码**没有**实际签发诊断 Key、执行诊断调用、证明原生预算缓存与人民币结算资格，或解除诊断预检中的 `NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED`、`CHECK_EXECUTOR_NOT_CONNECTED` 阻断。上线前还必须完成检查日志和执行器接线、费用/清理证据，以及有效企业授权下的固定版本验收。

已有签发占用的原始诊断操作可由企业管理员 Web 会话显式调用 `POST /enterprise/ai/native-model-checks/{operationId}/key:refresh`，携带 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`。此入口只读取原生 `/key/list` 并追加 `PRESENT`、`MISSING` 或 `UNKNOWN` 事实，不签发、重试签发、调用模型或删除 Key。请求在原生读取前登记当前 AI 会话来源，读取后重新核验同一来源；追加事实的事务再次核验来源未被登出撤销。页面仅在查回 Key 指纹与原始签发 ACK 相符时展示其消费读数，未登记 ACK 或指纹冲突均不把读数归到原 Key。该读数不是最终人民币费用，也不产生检查报告或合格资格。

价格详情中的诊断前置核对现返回当前声明清单/信任摘要、相关 PID 映射与签名进程样本编号，以及独立诊断主体原文件摘要、业务预算路径摘要和单次 Key 原定上限。业务映射或价格在网络观察期间变化时，逐进程来源清空并显示阻断。管理员可用这些标识核对本次只读观察对应的来源；它们不证明正式服务器全集、原生预算实际扣款、诊断执行或模型资格，`BLOCKED` 不变。

import type { Decision, Draft, Preview, Validation } from '@/api/enterprise/governanceTypes';
export const decisions: Record<Decision, string> = {
  ALLOW: '允许',
  WARN: '警告',
  CONFIRM: '单次确认',
  DENY: '拒绝'
};
export const stageActions: Record<string, string[]> = {
  TASK_START: ['TASK_ADMIT'],
  INPUT_ASSEMBLY: ['INPUT_BUILD', 'ARTIFACT_LOAD'],
  MODEL_PRE: ['MODEL_SEND'],
  MODEL_POST: ['MODEL_RECEIVE'],
  TOOL_PRE: ['FILE_READ', 'FILE_WRITE', 'COMMAND_EXECUTE', 'MCP_CALL', 'PIPE_CALL'],
  TOOL_POST: ['FILE_READ', 'FILE_WRITE', 'COMMAND_EXECUTE', 'MCP_CALL', 'PIPE_CALL'],
  FINAL_OUTPUT: ['OUTPUT_DELIVER'],
  CLOSE_INTERRUPT: ['TASK_CLOSE']
};
export const stageLabels: Record<string, string> = {
  TASK_START: '任务开始',
  INPUT_ASSEMBLY: '输入组装',
  MODEL_PRE: '模型发送前',
  MODEL_POST: '模型返回后',
  TOOL_PRE: '工具执行前',
  TOOL_POST: '工具返回后',
  FINAL_OUTPUT: '最终输出',
  CLOSE_INTERRUPT: '关闭 / 中断'
};
export const actionLabels: Record<string, string> = {
  TASK_ADMIT: '任务准入',
  INPUT_BUILD: '构建输入',
  ARTIFACT_LOAD: '加载产物',
  MODEL_SEND: '发送模型',
  MODEL_RECEIVE: '接收模型',
  FILE_READ: '读取文件',
  FILE_WRITE: '写入文件',
  COMMAND_EXECUTE: '执行命令',
  MCP_CALL: 'MCP 调用',
  PIPE_CALL: 'Pipe 调用',
  OUTPUT_DELIVER: '交付输出',
  TASK_CLOSE: '关闭任务'
};
export const factOptions: Record<string, string[]> = {
  stage: Object.keys(stageActions),
  action: Object.keys(actionLabels),
  workspaceRelation: ['INSIDE', 'OUTSIDE', 'NONE'],
  classification: ['PUBLIC', 'INTERNAL', 'RESTRICTED', 'UNKNOWN', 'SECRET'],
  destinationKind: ['LOCAL', 'MODEL', 'TOOL', 'USER'],
  artifactState: ['APPROVED', 'REVOKED', 'UNKNOWN', 'NONE']
};
export const factLabels: Record<string, string> = {
  stage: '阶段',
  action: '动作 / 能力',
  workspaceRelation: '与工作区的关系',
  classification: '分类标识',
  destinationKind: '目的地类型',
  artifactState: '产物准入状态',
  resourceRef: '资源引用',
  destinationRef: '目的地引用'
};
export const limitLabels = {
  totalToolCalls: '工具调用总数',
  concurrentToolCalls: '工具并发数',
  activeSeconds: '活动秒数',
  consecutiveTechnicalFailures: '连续技术失败次数',
  cooldownSeconds: '冷却秒数',
  probeConcurrency: '探针并发数'
};
export const options = (values: string[], labels: Record<string, string> = {}) =>
  values.map(value => ({ value, label: labels[value] ?? value }));
export const newRuleId = () => `RULE_${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`;
export const newSampleId = () => `sample-${crypto.randomUUID()}`;
export const scopeText = (scope: Draft['scope']) =>
  `${{ ENTERPRISE: '企业', DEPARTMENT: '部门（含下级）', USER: '用户' }[scope.subjectType]} ${scope.subjectId}`;
export const version = (value: unknown): value is string =>
  typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value);
export const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === 'string');
const stringMap = (value: unknown) => record(value) && Object.values(value).every(item => typeof item === 'string');
export const isDraft = (value: unknown, policyId?: string): value is Draft =>
  record(value) &&
  typeof value.policyId === 'string' &&
  (!policyId || value.policyId === policyId) &&
  version(value.version) &&
  typeof value.name === 'string' &&
  typeof value.description === 'string' &&
  record(value.scope) &&
  ['ENTERPRISE', 'DEPARTMENT', 'USER'].includes(String(value.scope.subjectType)) &&
  typeof value.scope.subjectId === 'string' &&
  strings(value.scope.actions) &&
  record(value.content) &&
  value.content.schemaVersion === 1 &&
  value.content.adapter === 'AGT_FLAT_RULES_V1' &&
  value.content.combination === 'DENY_CONFIRM_WARN_ALLOW_V1' &&
  record(value.content.limits) &&
  Array.isArray(value.content.rules) &&
  value.content.rules.every(
    rule =>
      record(rule) &&
      typeof rule.ruleId === 'string' &&
      strings(rule.stages) &&
      stringMap(rule.when) &&
      typeof rule.decision === 'string' &&
      typeof rule.reason === 'string' &&
      (rule.confirmation === null || record(rule.confirmation))
  ) &&
  Array.isArray(value.content.samples) &&
  value.content.samples.every(
    sample =>
      record(sample) &&
      typeof sample.sampleId === 'string' &&
      stringMap(sample.facts) &&
      typeof sample.expectedDecision === 'string' &&
      strings(sample.expectedRuleIds)
  );
export const isValidation = (value: unknown, draft: Draft): value is Validation =>
  record(value) &&
  value.policyId === draft.policyId &&
  value.draftVersion === draft.version &&
  typeof value.validationId === 'string' &&
  Array.isArray(value.issues) &&
  Array.isArray(value.samples) &&
  Array.isArray(value.blockedReasons);
export function canPublish(
  draft: Draft | undefined,
  validation: Validation | undefined,
  preview: Preview | undefined,
  dirty: boolean,
  now: number
) {
  return (
    !!draft &&
    !dirty &&
    !!validation &&
    !!preview &&
    validation.policyId === draft.policyId &&
    validation.draftVersion === draft.version &&
    preview.policyId === draft.policyId &&
    preview.draftVersion === draft.version &&
    preview.validationId === validation.validationId &&
    preview.digest === validation.digest &&
    preview.controlVersion === validation.controlVersion &&
    preview.organizationVersion === validation.organizationVersion &&
    !validation.issues.length &&
    validation.samples.length >= 2 &&
    validation.samples.every(item => item.passed) &&
    !validation.blockedReasons.length &&
    !preview.blockedReasons.length &&
    Number.isFinite(Date.parse(preview.expiresAt)) &&
    Date.parse(preview.expiresAt) > now
  );
}

import type {
  EnterpriseChatSnapshot,
  EnterpriseChatError,
  EnterpriseChatRejection
} from '../../../shared/enterpriseChatApi'

const phases: Record<EnterpriseChatSnapshot['phase'], string> = {
  CREATING: '调用已登记，正在创建任务',
  PREPARING: '正在核验调用条件',
  ISSUING: '正在申请执行凭据',
  CLAIMING: '正在领取执行凭据',
  STARTING: '正在启动原生调用',
  ACTIVE: '原生本轮执行中',
  COMPLETED: '原生本轮已完成',
  FAILED: '原生本轮失败',
  INTERRUPTED: '原生本轮已中断',
  UNKNOWN: '原调用结果未知',
  REJECTED: '原调用未获准',
  STOP_REQUESTED: '已请求停止，等待核对结果'
}
const reasons: Record<EnterpriseChatRejection['reasonCode'], string> = {
  RUNTIME_NOT_QUALIFIED: '当前运行条件未获准。',
  RUNTIME_QUALIFICATION_UNAVAILABLE: '当前运行条件暂时无法核验。',
  TASK_VERSION_CONFLICT: '任务状态已变更，请核对原调用。',
  TASK_NOT_READY: '任务尚未满足执行条件。',
  GENERATION_ACTIVE: '已有执行尚未结束，请核对原调用。',
  MODEL_RESELECT_REQUIRED: '模型权限或配置已变更，需要重新选择。',
  GENERATION_RECOVERY_UNAVAILABLE: '原执行状态暂时无法核验。',
  GENERATION_PREPARATION_UNAVAILABLE: '调用准备暂时不可用。',
  TASK_LIMITS_NOT_CONFIGURED: '任务限制尚未配置，请联系管理员。',
  TASK_COUNTERS_UNAVAILABLE: '任务限制暂时无法核验。',
  TASK_PRIOR_EXECUTION_UNRESOLVED: '旧执行尚未核清，请先核对原调用。',
  TASK_CALL_LIMIT_EXCEEDED: '该任务的累计调用次数已达上限。',
  TASK_FAILURE_LIMIT_EXCEEDED: '该任务的连续失败或未核清调用已达上限。',
  TASK_ACTIVE_TIME_LIMIT_EXCEEDED: '该任务的累计活动时长已达上限。',
  CREDENTIAL_PREPARATION_UNAVAILABLE: '执行凭据暂时无法准备。',
  CREDENTIAL_SOURCE_UNAVAILABLE: '凭据来源暂时无法核验。',
  CREDENTIAL_OPERATION_EXISTS: '已有凭据操作，请核对原调用。',
  MODEL_CATALOG_UNAVAILABLE: '企业模型目录暂时无法核验。',
  NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE: '模型执行服务暂时不可用。'
}
const errors: Record<EnterpriseChatError, string> = {
  INVALID_REQUEST: '请求内容无效。',
  AUTH_UNAVAILABLE: '当前会话暂时无法核验，请重新核验账户。',
  AUTH_CHANGED: '当前会话已变更，请重新核验账户。',
  OWNER_UNAVAILABLE: '原调用归属暂时无法核验，请重新核验账户。',
  NOT_FOUND: '未找到原调用记录，不能据此确认未执行。',
  NATIVE_UNAVAILABLE: '原调用状态暂时无法核验，请核对原调用。',
  STREAM_UNAVAILABLE: '原消息暂时无法恢复，请核对原调用。',
  WORKSPACE_UNAVAILABLE: '工作区选择已失效或目录已变化，请重新选择。'
}
export const enterpriseChatPhaseText = (snapshot: EnterpriseChatSnapshot): string =>
  phases[snapshot.phase]
export const enterpriseChatRejectionText = (rejection: EnterpriseChatRejection): string =>
  reasons[rejection.reasonCode]
export const enterpriseChatErrorText = (error: EnterpriseChatError): string => errors[error]
export const enterpriseChatAuthFailed = (code: EnterpriseChatError): boolean =>
  ['AUTH_UNAVAILABLE', 'AUTH_CHANGED', 'OWNER_UNAVAILABLE'].includes(code)

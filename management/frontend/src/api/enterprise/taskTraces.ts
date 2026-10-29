import type { AiPage } from './aiTypes';
import { EnterpriseError, enterpriseRequest } from './request';
import type { TaskGenerationTrace, TaskRequestNativeLog, TaskRequestTrace, TaskTrace } from './taskTraceTypes';

const read = <T>(path: string, params?: object) => enterpriseRequest<T>({
  url: '/enterprise/ai/traces' + path, method: 'get', params, headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
});
const task = (id: string) => '/tasks/' + encodeURIComponent(id);
const conflict = () => new EnterpriseError('追踪响应与所选任务或请求不符，已隐藏', 'TASK_TRACE_RESPONSE_CONFLICT', 409);
type Pagination = { page: number; pageSize: 20 | 50 | 100 };
export async function getTaskTrace(taskId: string) {
  const value = await read<TaskTrace>(task(taskId));
  if (value?.taskId !== taskId || value.contractVersion !== 'LITELLM_NATIVE_V1' || value.executionBackend !== 'LITELLM_DB_API') throw conflict();
  return value;
}
export async function listTaskGenerations(taskId: string, params: Pagination) {
  const value = await read<AiPage<TaskGenerationTrace>>(task(taskId) + '/generations', params);
  if (value?.page !== params.page || value.pageSize !== params.pageSize || !Array.isArray(value.items) || !value.items.every(row => row.taskId === taskId)) throw conflict();
  return value;
}
export async function listTaskRequests(taskId: string, params: Pagination & { generation?: string }) {
  const value = await read<AiPage<TaskRequestTrace>>(task(taskId) + '/requests', params);
  if (value?.page !== params.page || value.pageSize !== params.pageSize || !Array.isArray(value.items) ||
    !value.items.every(row => row.taskId === taskId && (!params.generation || row.generation === params.generation))) throw conflict();
  return value;
}
export async function getTaskRequest(taskId: string, requestId: string, generation?: string) {
  const value = await read<TaskRequestTrace>('/requests/' + encodeURIComponent(requestId));
  if (value?.taskId !== taskId || value.requestId !== requestId || (generation && value.generation !== generation)) throw conflict();
  return value;
}
export async function getTaskRequestNativeLog(original: TaskRequestTrace) {
  const value = await read<TaskRequestNativeLog>('/requests/' + encodeURIComponent(original.requestId) + '/native-log');
  if (value?.contractVersion !== 'LITELLM_NATIVE_V1' || value.executionBackend !== 'LITELLM_DB_API' ||
    value.taskId !== original.taskId || value.requestId !== original.requestId || value.generation !== original.generation ||
    value.businessCredentialId !== original.businessCredentialId) throw conflict();
  const observation = value.nativeObservation;
  if (!observation || !['NOT_QUERIED', 'UNKNOWN', 'MISSING', 'PRESENT'].includes(observation.state)) throw conflict();
  if (observation.state === 'PRESENT' && (observation.nativeCallId !== original.logicalRequestId ||
    observation.currencyEvidence !== 'UNVERIFIED' || observation.source !== 'LITELLM_SPEND_LOGS_V2' ||
    !observation.nativeRequestId || typeof observation.rawAmount !== 'string' || !/^\d+(\.\d+)?$/.test(observation.rawAmount))) throw conflict();
  const { duration, timeToFirstToken: firstToken } = observation;
  const present = observation.state === 'PRESENT';
  if (!duration || !firstToken || firstToken.state !== 'UNKNOWN' || firstToken.milliseconds !== null || firstToken.source !== null ||
    firstToken.reasonCode !== (present ? 'STREAMING_MODE_NOT_VERIFIED' : 'NATIVE_LOG_NOT_PRESENT')) throw conflict();
  if (duration.state === 'OBSERVED') {
    if (!present || typeof duration.milliseconds !== 'string' || !/^(0|[1-9]\d{0,9})$/.test(duration.milliseconds) ||
      BigInt(duration.milliseconds) > 2147483647n || duration.source !== 'LITELLM_SPEND_LOGS_V2_REQUEST_DURATION_MS' || duration.reasonCode !== null) throw conflict();
  } else if (duration.state !== 'UNKNOWN' || duration.milliseconds !== null || duration.source !== null ||
    duration.reasonCode !== (present ? 'NATIVE_DURATION_UNAVAILABLE_OR_INVALID' : 'NATIVE_LOG_NOT_PRESENT')) throw conflict();
  return value;
}

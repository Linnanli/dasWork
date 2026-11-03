import type { SubjectType } from './aiTypes';
import type { SessionKeySyncView } from './sessionKeySyncTypes';
import { EnterpriseError, enterpriseRequest } from './request';

const counts = ['keyIdentityUnknown', 'nativeReadbackMatched', 'writeUnknown', 'retryRequired', 'pending'] as const;
async function request(subjectType: SubjectType, subjectId: string, reconcile: boolean) {
  const value = await enterpriseRequest<SessionKeySyncView>({
    url: `/enterprise/ai/grants/${encodeURIComponent(subjectType)}/${encodeURIComponent(subjectId)}/session-sync${reconcile ? ':reconcile' : ''}`,
    method: reconcile ? 'post' : 'get',
    ...(reconcile ? { data: {}, headers: { 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1', 'Content-Type': 'application/json' } }
      : { headers: { 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' } })
  });
  if (!value || value.contractVersion !== 'LITELLM_SESSION_V1' || value.schemaVersion !== 'NATIVE_SESSION_KEY_SYNC_V1'
    || value.subject?.type !== subjectType || value.subject.id !== subjectId
    || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value.batchId)
    || !Number.isSafeInteger(value.sessions) || value.sessions < 0
    || counts.some(key => !Number.isSafeInteger(value[key]) || value[key] < 0)
    || counts.reduce((total, key) => total + value[key], 0) !== value.sessions
    || value.effectivenessState !== 'UNVERIFIED' || !Number.isFinite(Date.parse(value.asOf))
    || !Array.isArray(value.failureCodes) || value.failureCodes.some(code => typeof code !== 'string' || !/^[A-Z][A-Z0-9_]{0,95}$/.test(code)))
    throw new EnterpriseError('会话 Key 同步结果的对象或合同不匹配，请核对后重试', 'SESSION_SYNC_CONTRACT_MISMATCH', 409);
  return value;
}

export const getSessionKeySync = (type: SubjectType, id: string) => request(type, id, false);
/** Explicit administrator action. No retry timer and no caller-selected Key, model list, expiry or sender. */
export const reconcileSessionKeySync = (type: SubjectType, id: string) => request(type, id, true);

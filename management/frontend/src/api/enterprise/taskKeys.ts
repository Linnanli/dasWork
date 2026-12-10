import type { AiPage } from './aiTypes';
import type { TaskKeyDiagnostic, TaskKeySubjects, TaskKeySummary } from './taskKeyTypes';
import { EnterpriseError, enterpriseRequest } from './request';

const headers = { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
const path = (taskId: string) => `/enterprise/ai/tasks/${encodeURIComponent(taskId)}/execution-keys`;
const conflict = () => new EnterpriseError('凭据响应与所选任务或代次不符，已隐藏', 'TASK_KEY_RESPONSE_CONFLICT', 409);
const version = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d*$/.test(value);
const subjectsValid = (value: TaskKeySubjects | null | undefined): value is TaskKeySubjects => !!value &&
  [value.organizationId, value.userId, value.teamId].every(item => typeof item === 'string' && !!item) &&
  Array.isArray(value.ancestorTags) && value.ancestorTags.length > 0 && value.ancestorTags.every(item => typeof item === 'string' && !!item) &&
  version(value.organizationVersion) && version(value.policyEpoch);
const sameSubjects = (a: TaskKeySubjects, b: TaskKeySubjects) => a.organizationId === b.organizationId &&
  a.userId === b.userId && a.teamId === b.teamId && a.ancestorTags.join('\0') === b.ancestorTags.join('\0') &&
  a.organizationVersion === b.organizationVersion && a.policyEpoch === b.policyEpoch;

/** A current policy allow and a current active revision are independent facts, not execution admission. */
function currentFactsValid(value: TaskKeyDiagnostic) {
  const subjects = value.currentSubjects, policy = value.currentModelAuthorization, mapping = value.currentModelMapping;
  if (!subjectsValid(value.issuedSubjects) || value.currentAuthorizationState !== 'NOT_CHECKED' ||
    !subjects || !['MATCHED', 'MISMATCH', 'UNKNOWN'].includes(subjects.state) ||
    !policy || !['ALLOWED', 'DENIED', 'UNKNOWN'].includes(policy.state) || policy.modelId !== value.issuedModel?.modelId ||
    !Array.isArray(policy.reasons) || !mapping || !['MATCHED', 'CHANGED', 'UNAVAILABLE'].includes(mapping.state) ||
    mapping.source !== 'TRUSTED_BUSINESS_PG') return false;
  if (subjects.state === 'UNKNOWN') {
    if (subjects.subjects !== null || subjects.source !== null) return false;
  } else if (!subjectsValid(subjects.subjects) || subjects.source !== 'TRUSTED_BUSINESS_PG' ||
    (subjects.state === 'MATCHED') !== sameSubjects(value.issuedSubjects, subjects.subjects)) return false;
  if (policy.state === 'UNKNOWN') {
    if (policy.source !== null || policy.policyEpoch !== null || policy.organizationVersion !== null || policy.controlVersion !== null) return false;
  } else if (policy.source !== 'CURRENT_D01_POLICY' || !version(policy.policyEpoch) || !version(policy.organizationVersion) || !version(policy.controlVersion) ||
    (policy.state === 'ALLOWED' ? policy.reasons.length !== 0 : policy.reasons.length === 0) ||
    (subjects.subjects && (subjects.subjects.organizationVersion !== policy.organizationVersion || subjects.subjects.policyEpoch !== policy.policyEpoch))) return false;
  if (mapping.state === 'UNAVAILABLE') return mapping.modelRevision === null && mapping.priceRevision === null && mapping.route === null;
  if (!version(mapping.modelRevision) || !version(mapping.priceRevision) || typeof mapping.route !== 'string' || !mapping.route) return false;
  return (mapping.state === 'MATCHED') === (mapping.modelRevision === value.issuedModel.modelRevision &&
    mapping.priceRevision === value.issuedModel.priceRevision && mapping.route === value.issuedModel.route);
}
export async function listTaskKeys(taskId: string, params: { generation?: string; page: number; pageSize: 20 | 50 | 100 }) {
  const result = await enterpriseRequest<AiPage<TaskKeySummary>>({ url: path(taskId), method: 'get', params, headers });
  if (result?.page !== params.page || result.pageSize !== params.pageSize || !Array.isArray(result.items) ||
    !result.items.every(item => item.taskId === taskId && (!params.generation || item.generation === params.generation)))
    throw conflict();
  return result;
}
export async function getTaskKey(taskId: string, credentialId: string, generation?: string) {
  const value = await enterpriseRequest<TaskKeyDiagnostic>({ url: `${path(taskId)}/${encodeURIComponent(credentialId)}`, method: 'get', headers });
  if (value?.contractVersion !== 'LITELLM_NATIVE_V1' || value.executionBackend !== 'LITELLM_DB_API' ||
    value.purpose !== 'BUSINESS' || value.credential?.taskId !== taskId ||
    value.credential.businessCredentialId !== credentialId || (generation && value.credential.generation !== generation) || !currentFactsValid(value))
    throw conflict();
  return value;
}

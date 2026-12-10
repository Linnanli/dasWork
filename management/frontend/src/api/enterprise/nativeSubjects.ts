import { enterpriseRequest, EnterpriseError } from '@/api/enterprise/request';
import { isNativeSubjectView } from './nativeSubjectTypes';
import type { NativeSubject, NativeSubjectAction, NativeSubjectPage, NativeSubjectPlan, NativeSubjectMapping, NativeSubjectMutation, NativeSubjectReceipt, NativeSubjectView } from './nativeSubjectTypes';

const headers = { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
export async function listNativeSubjects({ page, pageSize, subject, subjectId }: { page: number; pageSize: 20 | 50 | 100; subject?: NativeSubject; subjectId?: string }) {
  const result = await enterpriseRequest<NativeSubjectPage>({ url: '/enterprise/ai/native-subjects', method: 'get', params: { page, pageSize, subject, subjectId }, headers });
  if (result?.page !== page || result.pageSize !== pageSize || !Array.isArray(result.items) || !result.items.every(item => isNativeSubjectView(item) && (!subject || item.subject.subject === subject) && (!subjectId || item.subject.subjectId === subjectId)))
    throw new EnterpriseError('主体列表与当前查询不符，请重新读取', 'NATIVE_SUBJECT_RESPONSE_CONFLICT', 409);
  return result;
}
export async function getNativeSubject(id: string): Promise<NativeSubjectView> {
  const value = await enterpriseRequest<NativeSubjectView>({ url: '/enterprise/ai/native-subjects/' + encodeURIComponent(id), method: 'get', headers });
  if (!isNativeSubjectView(value) || value.subject.id !== id)
    throw new EnterpriseError('主体响应与原记录不符，请重新读取', 'NATIVE_SUBJECT_RESPONSE_CONFLICT', 409);
  return value;
}
export const createNativeSubject = ({ contractVersion, executionBackend, commandId, reason, subject, subjectId, initialBudgetAction, initialLimit }: NativeSubjectPlan) =>
  enterpriseRequest<NativeSubjectMapping>({ url: '/enterprise/ai/native-subjects', method: 'post', data: { contractVersion, executionBackend, commandId, reason, subject, subjectId, initialBudgetAction, initialLimit }, headers });
export const actOnNativeSubject = (id: string, action: NativeSubjectAction, { contractVersion, executionBackend, commandId, reason, expectedVersion }: NativeSubjectMutation) =>
  enterpriseRequest<NativeSubjectReceipt>({ url: '/enterprise/ai/native-subjects/' + encodeURIComponent(id) + (action === 'PROVISION' ? ':provision' : ':reconcile'), method: 'post', data: { contractVersion, executionBackend, commandId, reason, expectedVersion }, headers });

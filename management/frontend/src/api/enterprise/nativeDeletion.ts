import type {
  DeleteNativeCredential,
  DeleteNativeModel,
  NativeCredentialDeletionView,
  NativeDeletionView,
  NativeModelDeletionView
} from './nativeDeletionTypes';
import { EnterpriseError, enterpriseRequest } from './request';
export type {
  DeleteNativeCredential,
  DeleteNativeModel,
  NativeCredentialDeletionView,
  NativeDeletionView,
  NativeModelDeletionView,
  NativeDeletionState
} from './nativeDeletionTypes';

const headers = { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const version = (value: unknown) => typeof value === 'string' && /^[1-9][0-9]*$/.test(value);
const timestamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
function requireReceipt(value: NativeDeletionView, commandId?: string) {
  if (
    !value ||
    value.contractVersion !== 'LITELLM_NATIVE_V1' ||
    value.executionBackend !== 'LITELLM_DB_API' ||
    !['NOT_REQUESTED', 'SENDING', 'UNKNOWN', 'FAILED', 'DELETED'].includes(value.state) ||
    (commandId !== undefined && value.commandId !== commandId) ||
    (value.state === 'NOT_REQUESTED'
      ? value.commandId !== null
      : typeof value.commandId !== 'string' || !uuid.test(value.commandId)) ||
    !(value.acknowledgedAt === null || timestamp(value.acknowledgedAt)) ||
    !(value.observedAt === null || timestamp(value.observedAt)) ||
    !(value.errorCode === null || typeof value.errorCode === 'string') ||
    (value.state === 'FAILED' && value.acknowledgedAt !== null) ||
    (value.state === 'DELETED' &&
      (!timestamp(value.acknowledgedAt) ||
        !timestamp(value.observedAt) ||
        Date.parse(value.observedAt!) < Date.parse(value.acknowledgedAt!)))
  )
    mismatch();
}
function mismatch(): never {
  throw new EnterpriseError(
    '删除结果与目标或原命令不符，请保留编号查询原结果',
    'NATIVE_DELETION_CONTRACT_MISMATCH',
    503
  );
}
function modelReceipt(modelId: string, value: NativeModelDeletionView, commandId?: string): NativeModelDeletionView {
  requireReceipt(value, commandId);
  if (
    value.modelId !== modelId ||
    !version(value.modelVersion) ||
    value.scope !== 'PROCESS_LOCAL' ||
    !['NOT_CHECKED', 'PRESENT', 'NOT_VISIBLE', 'UNAVAILABLE'].includes(value.visibility) ||
    (value.state === 'DELETED' && value.visibility !== 'NOT_VISIBLE')
  )
    mismatch();
  const {
    contractVersion,
    executionBackend,
    commandId: original,
    modelVersion,
    state,
    visibility,
    acknowledgedAt,
    observedAt,
    errorCode,
    scope
  } = value;
  return {
    contractVersion,
    executionBackend,
    modelId,
    commandId: original,
    modelVersion,
    state,
    visibility,
    acknowledgedAt,
    observedAt,
    errorCode,
    scope
  };
}
function credentialReceipt(
  providerId: string,
  value: NativeCredentialDeletionView,
  commandId?: string
): NativeCredentialDeletionView {
  requireReceipt(value, commandId);
  if (
    value.providerId !== providerId ||
    !version(value.providerVersion) ||
    typeof value.credentialGeneration !== 'string' ||
    !/^(0|[1-9][0-9]*)$/.test(value.credentialGeneration) ||
    !/^[1-9][0-9]*$/.test(providerId) ||
    !new RegExp('^dw-provider-' + providerId + '-(managed|c[1-9][0-9]*)$').test(value.nativeCredentialName) ||
    value.scope !== 'WORKER_LOCAL' ||
    typeof value.currentTarget !== 'boolean' ||
    !['NOT_CHECKED', 'PRESENT', 'ABSENT', 'UNAVAILABLE'].includes(value.visibility) ||
    (value.state === 'DELETED' && value.visibility !== 'ABSENT')
  )
    mismatch();
  const {
    contractVersion,
    executionBackend,
    commandId: original,
    providerVersion,
    credentialGeneration,
    nativeCredentialName,
    state,
    visibility,
    acknowledgedAt,
    observedAt,
    errorCode,
    scope,
    currentTarget
  } = value;
  return {
    contractVersion,
    executionBackend,
    providerId,
    commandId: original,
    providerVersion,
    credentialGeneration,
    nativeCredentialName,
    state,
    visibility,
    acknowledgedAt,
    observedAt,
    errorCode,
    scope,
    currentTarget
  };
}
const modelPath = (modelId: string) => `/enterprise/ai/models/${encodeURIComponent(modelId)}/configuration/deletion`;
const credentialPath = (providerId: string) =>
  `/enterprise/ai/providers/${encodeURIComponent(providerId)}/credentials/deletion`;
export const getNativeModelDeletion = async (modelId: string, commandId?: string) =>
  modelReceipt(
    modelId,
    await enterpriseRequest<NativeModelDeletionView>({
      url: modelPath(modelId),
      method: 'get',
      params: { commandId },
      headers
    }),
    commandId
  );
export const deleteNativeModel = async (modelId: string, data: DeleteNativeModel) =>
  modelReceipt(
    modelId,
    await enterpriseRequest<NativeModelDeletionView>({ url: modelPath(modelId), method: 'delete', data, headers }),
    data.commandId
  );
export const getNativeCredentialDeletion = async (providerId: string, commandId?: string) =>
  credentialReceipt(
    providerId,
    await enterpriseRequest<NativeCredentialDeletionView>({
      url: credentialPath(providerId),
      method: 'get',
      params: { commandId },
      headers
    }),
    commandId
  );
export const deleteNativeCredential = async (providerId: string, data: DeleteNativeCredential) =>
  credentialReceipt(
    providerId,
    await enterpriseRequest<NativeCredentialDeletionView>({
      url: credentialPath(providerId),
      method: 'delete',
      data,
      headers
    }),
    data.commandId
  );

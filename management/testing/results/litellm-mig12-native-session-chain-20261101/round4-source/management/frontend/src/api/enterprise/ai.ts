import type {
  AiAccepted,
  AiCapabilities,
  AiCommand,
  AiConfirmedCommand,
  AiIntegrationStatus,
  AiPage,
  AiVersionCommand,
  ActivateNativeModel,
  CreateNativePrice,
  SaveNativeMapping,
  CurrentNativeMapping,
  NativeConfigurationView,
  NativeEffectiveCostView,
  NativeModelHealthView,
  NativeCurrentModelQualificationView,
  NativeCurrentModelActivationView,
  EnableNativeCurrentModel,
  CheckNativeModelHealth,
  NativePricingSchema,
  SaveNativeConfiguration,
  CreateNativeModelCheck,
  DefaultModelView,
  GrantFields,
  GrantPreview,
  GrantView,
  ImpactPreview,
  ImpactRequest,
  ModelFields,
  ModelView,
  NativeCredentialVersionView,
  NativeDiagnosticPreflight,
  NativeDiagnosticCallSpendObservation,
  NativeModelCheckFacts,
  NativeModelCheckKeyDiagnostic,
  NativeFleetCurrent,
  NativePriceView,
  NativeRevisionResult,
  NativeRevisionView,
  OperationKind,
  OperationState,
  OperationView,
  ProviderConfigView,
  ProviderFields,
  ProviderState,
  ProviderView,
  EnableNativeProvider,
  NativeProviderActivationView,
  RecoveryMode,
  SaveNativeCredential,
  SavedNativeCredential,
  CurrentNativeCredential,
  SubjectType
} from './aiTypes';
import type { NativePermissionAuthenticationFailuresView, NativePermissionSyncView } from './nativePermissionTypes';
import { EnterpriseError, enterpriseRequest } from './request';

const id = encodeURIComponent;
const get = <T>(path: string, params?: object) =>
  enterpriseRequest<T>({ url: `/enterprise/ai${path}`, method: 'get', params });
const write = <T>(path: string, data: unknown, method: 'post' | 'put' | 'delete' = 'post') =>
  enterpriseRequest<T>({ url: `/enterprise/ai${path}`, method, data });
export interface AiPagination {
  page?: number;
  pageSize?: 20 | 50 | 100;
}
export const getAiCapabilities = () => get<AiCapabilities>('/capabilities');
export const getAiIntegrationStatus = () => get<AiIntegrationStatus>('/integration-status');
export const listAiProviders = (
  params: AiPagination & { search?: string; state?: ProviderState; protocolProfileId?: string }
) => get<AiPage<ProviderView>>('/providers', params);
export const getAiProvider = (providerId: string) => get<ProviderView>(`/providers/${id(providerId)}`);
export const listAiProviderConfigs = (providerId: string, params: AiPagination) =>
  get<AiPage<ProviderConfigView>>(`/providers/${id(providerId)}/config-revisions`, params);
export const createAiProvider = (data: AiCommand & ProviderFields) => write<ProviderView>('/providers', data);
export const updateAiProvider = (
  providerId: string,
  data: AiVersionCommand & ProviderFields & { previewId?: string }
) => write<ProviderView>(`/providers/${id(providerId)}`, data, 'put');
export const deleteAiProvider = (providerId: string, data: AiConfirmedCommand) =>
  write<ProviderView>(`/providers/${id(providerId)}`, data, 'delete');
export const disableAiProvider = (providerId: string, data: AiConfirmedCommand) =>
  write<{ provider: ProviderView; policyEpoch: string; cleanupOperationId: string | null }>(
    `/providers/${id(providerId)}/disable`,
    data
  );
/** Explicit source contract; a native read never falls back to the historical secret volume. */
export const listAiNativeCredentialVersions = (providerId: string, params: AiPagination) =>
  enterpriseRequest<AiPage<NativeCredentialVersionView>>({
    url: `/enterprise/ai/providers/${id(providerId)}/credential-versions`,
    method: 'get',
    params,
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
export const listAiModels = (
  params: AiPagination & {
    search?: string;
    providerId?: string;
    enabled?: boolean;
    checkStatus?: string;
    sort?: 'displayName';
    order?: 'asc' | 'desc';
  }
) => get<AiPage<ModelView>>('/models', params);
export const getAiModel = (modelId: string, params?: { subjectType: SubjectType; subjectId: string }) =>
  get<ModelView>(`/models/${id(modelId)}`, params);
export const createAiModel = (data: AiCommand & ModelFields & { alias: string }) => write<ModelView>('/models', data);
export const updateAiModel = (modelId: string, data: AiVersionCommand & ModelFields) =>
  write<ModelView>(`/models/${id(modelId)}`, data, 'put');
export const disableAiModel = (modelId: string, data: AiConfirmedCommand) =>
  write<{ model: ModelView; policyEpoch: string; cleanupOperationId: string | null }>(
    `/models/${id(modelId)}/disable`,
    data
  );
export const previewAiImpact = (data: ImpactRequest) => write<ImpactPreview>('/impacts:preview', data);
export const getAiOperation = (operationId: string) => get<OperationView>(`/operations/${id(operationId)}`);
export const listAiOperations = (
  target: 'models' | 'providers',
  targetId: string,
  params: AiPagination & { state?: OperationState; kind?: OperationKind }
) => get<AiPage<OperationView>>(`/${target}/${id(targetId)}/operations`, params);
export const recoverAiOperation = (operationId: string, data: AiVersionCommand & { mode: RecoveryMode }) =>
  write<AiAccepted>(`/operations/${id(operationId)}/recover`, data);
export const cancelAiOperation = (operationId: string, data: AiVersionCommand) =>
  write<AiAccepted>(`/operations/${id(operationId)}/cancel`, data);
export const getAiGrant = (subjectType: SubjectType, subjectId: string) =>
  get<GrantView>(`/grants/${subjectType}/${id(subjectId)}`);
export const getNativePermissionSync = (subjectType: SubjectType, subjectId: string) =>
  enterpriseRequest<NativePermissionSyncView>({
    url: `/enterprise/ai/grants/${subjectType}/${id(subjectId)}/native-sync`,
    method: 'get',
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
export const getNativePermissionAuthenticationFailures = (page: number, pageSize: number) =>
  enterpriseRequest<NativePermissionAuthenticationFailuresView>({
    url: '/enterprise/ai/grants/native-sync/authentication-failures',
    method: 'get',
    params: { page, pageSize },
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
export const previewAiGrant = (
  data: GrantFields & { subjectType: SubjectType; subjectId: string; expectedVersion: string }
) => write<GrantPreview>('/grants:preview', data);
export const saveAiGrant = (subjectType: SubjectType, subjectId: string, data: AiConfirmedCommand & GrantFields) =>
  write<GrantView>(`/grants/${subjectType}/${id(subjectId)}`, data, 'put');
export const getAiDefaultModel = () => get<DefaultModelView>('/default-model');
export const saveAiDefaultModel = (data: AiConfirmedCommand & { modelId: string | null }) =>
  write<DefaultModelView>('/default-model', data, 'put');

function requireCredentialIdentity(providerId: string, value: SavedNativeCredential | CurrentNativeCredential) {
  if (
    !value ||
    value.contractVersion !== 'LITELLM_NATIVE_V1' ||
    value.executionBackend !== 'LITELLM_DB_API' ||
    value.providerId !== providerId ||
    !/^[1-9][0-9]{0,18}$/.test(providerId) ||
    typeof value.nativeCredentialName !== 'string' ||
    !new RegExp('^dw-provider-' + providerId + '-(managed|c[1-9][0-9]*)$').test(value.nativeCredentialName)
  )
    throw new EnterpriseError('凭据结果无法核验，请查询现状', 'NATIVE_CREDENTIAL_CONTRACT_MISMATCH', 503);
}
/** Serialize once. There is no payload cache, retry callback or legacy write fallback. */
export const saveAiNativeCredential = async (providerId: string, data: SaveNativeCredential) => {
  const value = await enterpriseRequest<SavedNativeCredential>({
    url: `/enterprise/ai/providers/${id(providerId)}/credentials`,
    method: 'put',
    data: JSON.stringify(data),
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1', 'Content-Type': 'application/json' }
  });
  requireCredentialIdentity(providerId, value);
  if (
    value.state !== 'SAVED' ||
    typeof value.acknowledgedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.acknowledgedAt))
  )
    throw new EnterpriseError('凭据保存回执无法核验', 'NATIVE_CREDENTIAL_CONTRACT_MISMATCH', 503);
  return {
    contractVersion: value.contractVersion,
    executionBackend: value.executionBackend,
    providerId,
    nativeCredentialName: value.nativeCredentialName,
    state: value.state,
    acknowledgedAt: value.acknowledgedAt
  };
};
export const getAiNativeCredential = async (providerId: string) => {
  const value = await enterpriseRequest<CurrentNativeCredential>({
    url: `/enterprise/ai/providers/${id(providerId)}/credentials`,
    method: 'get',
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
  requireCredentialIdentity(providerId, value);
  if (
    value.scope !== 'WORKER_LOCAL' ||
    value.submittedValueConfirmed !== false ||
    !['PRESENT', 'ABSENT'].includes(value.presence) ||
    !Array.isArray(value.fieldNames) ||
    JSON.stringify(value.fieldNames) !== JSON.stringify(value.presence === 'PRESENT' ? ['api_key'] : []) ||
    typeof value.observedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.observedAt))
  )
    throw new EnterpriseError('凭据现状无法核验', 'NATIVE_CREDENTIAL_CONTRACT_MISMATCH', 503);
  return {
    contractVersion: value.contractVersion,
    executionBackend: value.executionBackend,
    providerId,
    nativeCredentialName: value.nativeCredentialName,
    presence: value.presence,
    fieldNames: value.fieldNames,
    scope: value.scope,
    observedAt: value.observedAt,
    submittedValueConfirmed: false as const
  };
};

const nativeCatalog = <T>(path: string, method: 'get' | 'post' | 'put', params?: object, data?: object) =>
  enterpriseRequest<T>({
    url: `/enterprise/ai${path}`,
    method,
    params,
    data,
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
export const listAiNativeRevisions = (modelId: string, params: AiPagination) =>
  nativeCatalog<AiPage<NativeRevisionView>>(`/models/${id(modelId)}/revisions`, 'get', params);
export const getAiNativeRevision = (modelId: string, revision: string) =>
  nativeCatalog<NativeRevisionView>(`/models/${id(modelId)}/revisions/${id(revision)}`, 'get');
export const saveAiNativeMapping = (modelId: string, data: SaveNativeMapping) =>
  nativeCatalog<NativeRevisionResult>(`/models/${id(modelId)}/mapping`, 'put', undefined, data);
export const getAiCurrentNativeMapping = (modelId: string) =>
  nativeCatalog<CurrentNativeMapping>(`/models/${id(modelId)}/mapping`, 'get');
export const saveAiNativeConfiguration = (modelId: string, data: SaveNativeConfiguration) =>
  nativeCatalog<NativeConfigurationView>(`/models/${id(modelId)}/configuration`, 'put', undefined, data);
export const getAiNativeConfiguration = (modelId: string, commandId?: string) =>
  nativeCatalog<NativeConfigurationView>(`/models/${id(modelId)}/configuration`, 'get', { commandId });
export const getAiNativePricingSchema = (modelId: string) =>
  nativeCatalog<NativePricingSchema>(`/models/${id(modelId)}/configuration/pricing-schema`, 'get');
export const getAiNativeEffectiveCost = (modelId: string) =>
  nativeCatalog<NativeEffectiveCostView>(`/models/${id(modelId)}/configuration/effective-cost`, 'get');
export const checkAiNativeModelHealth = (modelId: string, data: CheckNativeModelHealth) =>
  nativeCatalog<NativeModelHealthView>(`/models/${id(modelId)}/configuration/health`, 'post', undefined, data);
export const getAiNativeModelHealth = (modelId: string, commandId?: string) =>
  nativeCatalog<NativeModelHealthView>(`/models/${id(modelId)}/configuration/health`, 'get', { commandId });
export const getAiNativeCurrentModelQualification = (modelId: string) =>
  nativeCatalog<NativeCurrentModelQualificationView>(`/models/${id(modelId)}/configuration/qualification`, 'get');
export const enableAiNativeProvider = async (providerId: string, data: EnableNativeProvider) => {
  const value = await nativeCatalog<NativeProviderActivationView>(
    `/providers/${id(providerId)}/enable`,
    'post',
    undefined,
    data
  );
  if (
    !value ||
    value.providerId !== providerId ||
    value.commandId !== data.commandId ||
    value.checkedModelId !== data.modelId ||
    value.configurationCommandId !== data.configurationCommandId ||
    value.state !== 'ENABLED' ||
    !/^[1-9][0-9]*$/.test(value.providerVersion)
  )
    throw new EnterpriseError(
      'Provider 启用回执与原命令不符，请查询原结果',
      'NATIVE_PROVIDER_ENABLE_CONTRACT_MISMATCH',
      503
    );
  return value;
};
const requireCurrentEnableReceipt = (modelId: string, commandId: string, value: NativeCurrentModelActivationView) => {
  if (
    !value ||
    value.contractVersion !== 'LITELLM_NATIVE_V1' ||
    value.executionBackend !== 'LITELLM_DB_API' ||
    value.modelId !== modelId ||
    value.commandId !== commandId ||
    !/^[0-9a-f-]{36}$/i.test(value.configurationCommandId) ||
    !/^[1-9][0-9]*$/.test(value.modelVersion) ||
    !['VERIFYING', 'CONFIRMED', 'UNVERIFIED'].includes(value.state) ||
    typeof value.current !== 'boolean' ||
    !(value.errorCode === null || typeof value.errorCode === 'string')
  )
    throw new EnterpriseError('启用回执与原命令不符，请查询原结果', 'NATIVE_CURRENT_ENABLE_CONTRACT_MISMATCH', 503);
  return value;
};
export const enableAiNativeCurrentModel = async (modelId: string, data: EnableNativeCurrentModel) => {
  const value = requireCurrentEnableReceipt(
    modelId,
    data.commandId,
    await nativeCatalog<NativeCurrentModelActivationView>(
      `/models/${id(modelId)}/configuration/enable`,
      'post',
      undefined,
      data
    )
  );
  if (value.configurationCommandId !== data.configurationCommandId)
    throw new EnterpriseError('启用回执与所选配置不符，请查询原结果', 'NATIVE_CURRENT_ENABLE_CONTRACT_MISMATCH', 503);
  return value;
};
export const getAiNativeCurrentModelActivation = async (modelId: string, commandId: string) =>
  requireCurrentEnableReceipt(
    modelId,
    commandId,
    await nativeCatalog<NativeCurrentModelActivationView>(`/models/${id(modelId)}/configuration/enable`, 'get', {
      commandId
    })
  );
export const listAiNativePrices = (modelId: string, params: AiPagination & { modelRevision?: string }) =>
  nativeCatalog<AiPage<NativePriceView>>(`/models/${id(modelId)}/prices`, 'get', params);
export const getAiNativePrice = (modelId: string, revision: string) =>
  nativeCatalog<NativePriceView>(`/models/${id(modelId)}/prices/${id(revision)}`, 'get');
export const getAiNativeDiagnosticPreflight = (modelId: string, priceRevision: string) =>
  nativeCatalog<NativeDiagnosticPreflight>(
    `/models/${id(modelId)}/prices/${id(priceRevision)}/diagnostic-preflight`,
    'get'
  );
export const createAiNativeModelCheck = (modelId: string, data: CreateNativeModelCheck) =>
  nativeCatalog<AiAccepted>(`/models/${id(modelId)}/checks`, 'post', undefined, data);
export const activateAiNativeModel = (modelId: string, data: ActivateNativeModel) =>
  nativeCatalog<AiAccepted>(`/models/${id(modelId)}/activate`, 'post', undefined, data);
export const rollbackAiNativeModel = (modelId: string, data: ActivateNativeModel) =>
  nativeCatalog<AiAccepted>(`/models/${id(modelId)}/rollback`, 'post', undefined, data);
export const getAiNativeModelCheckFacts = (operationId: string) =>
  nativeCatalog<NativeModelCheckFacts>(`/native-model-checks/${id(operationId)}`, 'get');
export const getAiNativeModelCheckKeyDiagnostic = (operationId: string) =>
  nativeCatalog<NativeModelCheckKeyDiagnostic>(`/native-model-checks/${id(operationId)}/execution-key`, 'get');
export const refreshAiNativeModelCheckKey = (operationId: string) =>
  nativeCatalog<NativeModelCheckFacts>(`/native-model-checks/${id(operationId)}/key:refresh`, 'post');
export const cleanupAiNativeModelCheckKey = (operationId: string) =>
  nativeCatalog<NativeModelCheckFacts>(`/native-model-checks/${id(operationId)}/key:cleanup`, 'post');
export const refreshAiNativeDiagnosticCallSpend = (operationId: string, caseId: string) =>
  nativeCatalog<NativeDiagnosticCallSpendObservation>(
    `/native-model-checks/${id(operationId)}/calls/${id(caseId)}/spend:refresh`,
    'post'
  );
export const listAiNativeModelChecks = (modelId: string, params: AiPagination) =>
  nativeCatalog<AiPage<NativeModelCheckFacts>>(`/native-model-checks/by-model/${id(modelId)}`, 'get', params);
export const createAiNativePrice = (modelId: string, data: CreateNativePrice) =>
  nativeCatalog<AiAccepted>(`/models/${id(modelId)}/prices`, 'post', undefined, data);

export const getAiNativeFleetCurrent = () => nativeCatalog<NativeFleetCurrent>('/native-fleet/current', 'get');

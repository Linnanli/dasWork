import type {
  AiAccepted,
  AiCapabilities,
  AiCommand,
  AiConfirmedCommand,
  AiIntegrationStatus,
  AiPage,
  AiVersionCommand,
  CreateNativePrice,
  CreateNativeRevision,
  CredentialVersionView,
  DefaultModelView,
  DeleteCredentials,
  GrantFields,
  GrantPreview,
  GrantView,
  ImpactItem,
  ImpactPreview,
  ImpactRequest,
  ModelFields,
  ModelView,
  NativeCredentialVersionView,
  NativeDiagnosticPreflight,
  NativeDiagnosticCallSpendObservation,
  NativeModelCheckFacts,
  NativeFleetCurrent,
  NativePriceView,
  NativeRevisionResult,
  NativeRevisionView,
  OperationKind,
  OperationState,
  OperationView,
  PriceFields,
  PriceView,
  ProviderConfigView,
  ProviderFields,
  ProviderState,
  ProviderView,
  RecoveryMode,
  ReplaceCredentials,
  ReplaceNativeCredentials,
  ResubmitNativeCredentials,
  RevisionFields,
  RevisionView,
  SubjectType
} from './aiTypes';
import { enterpriseRequest } from './request';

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
export const listAiCredentialVersions = (providerId: string, params: AiPagination) =>
  get<AiPage<CredentialVersionView>>(`/providers/${id(providerId)}/credential-versions`, params);
/** Explicit source contract; a native read never falls back to the historical secret volume. */
export const listAiNativeCredentialVersions = (providerId: string, params: AiPagination) =>
  enterpriseRequest<AiPage<NativeCredentialVersionView>>({
    url: `/enterprise/ai/providers/${id(providerId)}/credential-versions`,
    method: 'get',
    params,
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
/** Secret values are submitted only here and are never cached by this module. */
export const replaceAiCredentials = (providerId: string, data: ReplaceCredentials) =>
  write<AiAccepted | { changed: false; provider: ProviderView }>(
    `/providers/${id(providerId)}/credentials:replace`,
    data
  );
export const deleteAiCredentials = (providerId: string, data: DeleteCredentials) =>
  write<AiAccepted>(`/providers/${id(providerId)}/credentials:delete`, data);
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
export const listAiRevisions = (modelId: string, params: AiPagination) =>
  get<AiPage<RevisionView>>(`/models/${id(modelId)}/revisions`, params);
export const getAiRevision = (modelId: string, revision: string) =>
  get<RevisionView>(`/models/${id(modelId)}/revisions/${id(revision)}`);
export const retireAiRevision = (modelId: string, revision: string, data: AiConfirmedCommand) =>
  write<AiAccepted>(`/models/${id(modelId)}/revisions/${id(revision)}/retire`, data);
export const createAiRevision = (
  modelId: string,
  data: AiVersionCommand & RevisionFields & { baseRevision?: string }
) => write<{ model: ModelView; revision: RevisionView }>(`/models/${id(modelId)}/revisions`, data);
export const listAiPrices = (modelId: string, params: AiPagination & { modelRevision?: string }) =>
  get<AiPage<PriceView>>(`/models/${id(modelId)}/prices`, params);
export const getAiPrice = (modelId: string, revision: string) =>
  get<PriceView>(`/models/${id(modelId)}/prices/${id(revision)}`);
export const createAiPrice = (modelId: string, data: AiVersionCommand & PriceFields) =>
  write<{ model: ModelView; price: PriceView }>(`/models/${id(modelId)}/prices`, data);
export const previewAiImpact = (data: ImpactRequest) => write<ImpactPreview>('/impacts:preview', data);
export const listAiImpactItems = (previewId: string, params: AiPagination & { type?: string }) =>
  get<AiPage<ImpactItem>>(`/impact-previews/${id(previewId)}/items`, params);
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
export const previewAiGrant = (
  data: GrantFields & { subjectType: SubjectType; subjectId: string; expectedVersion: string }
) => write<GrantPreview>('/grants:preview', data);
export const saveAiGrant = (subjectType: SubjectType, subjectId: string, data: AiConfirmedCommand & GrantFields) =>
  write<GrantView>(`/grants/${subjectType}/${id(subjectId)}`, data, 'put');
export const getAiDefaultModel = () => get<DefaultModelView>('/default-model');
export const saveAiDefaultModel = (data: AiConfirmedCommand & { modelId: string | null }) =>
  write<DefaultModelView>('/default-model', data, 'put');

/** Serialize once at the input boundary. No retained payload, retry callback, or historical fallback. */
const nativeCredentialWrite = (path: string, data: ReplaceNativeCredentials | ResubmitNativeCredentials) =>
  enterpriseRequest<AiAccepted>({
    url: `/enterprise/ai${path}`,
    method: 'post',
    data: JSON.stringify(data),
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1', 'Content-Type': 'application/json' }
  });
export const replaceAiNativeCredentials = (providerId: string, data: ReplaceNativeCredentials) =>
  nativeCredentialWrite(`/providers/${id(providerId)}/credentials:replace`, data);
export const resubmitAiNativeCredentials = (operationId: string, data: ResubmitNativeCredentials) =>
  nativeCredentialWrite(`/operations/${id(operationId)}/credentials:resubmit`, data);

const nativeCatalog = <T>(path: string, method: 'get' | 'post', params?: object, data?: object) =>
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
export const createAiNativeRevision = (modelId: string, data: CreateNativeRevision) =>
  nativeCatalog<NativeRevisionResult>(`/models/${id(modelId)}/revisions`, 'post', undefined, data);
export const listAiNativePrices = (modelId: string, params: AiPagination & { modelRevision?: string }) =>
  nativeCatalog<AiPage<NativePriceView>>(`/models/${id(modelId)}/prices`, 'get', params);
export const getAiNativePrice = (modelId: string, revision: string) =>
  nativeCatalog<NativePriceView>(`/models/${id(modelId)}/prices/${id(revision)}`, 'get');
export const getAiNativeDiagnosticPreflight = (modelId: string, priceRevision: string) =>
  nativeCatalog<NativeDiagnosticPreflight>(
    `/models/${id(modelId)}/prices/${id(priceRevision)}/diagnostic-preflight`,
    'get'
  );
export const getAiNativeModelCheckFacts = (operationId: string) =>
  nativeCatalog<NativeModelCheckFacts>(`/native-model-checks/${id(operationId)}`, 'get');
export const refreshAiNativeModelCheckKey = (operationId: string) =>
  nativeCatalog<NativeModelCheckFacts>(`/native-model-checks/${id(operationId)}/key:refresh`, 'post');
export const cleanupAiNativeModelCheckKey = (operationId: string) =>
  nativeCatalog<NativeModelCheckFacts>(`/native-model-checks/${id(operationId)}/key:cleanup`, 'post');
export const refreshAiNativeDiagnosticCallSpend = (operationId: string, caseId: string) =>
  nativeCatalog<NativeDiagnosticCallSpendObservation>(
    `/native-model-checks/${id(operationId)}/calls/${id(caseId)}/spend:refresh`, 'post');
export const getAiNativeModelCheckById = (checkId: string) =>
  nativeCatalog<NativeModelCheckFacts>(`/native-model-checks/by-check-id/${id(checkId)}`, 'get');
export const listAiNativeModelChecks = (modelId: string, params: AiPagination) =>
  nativeCatalog<AiPage<NativeModelCheckFacts>>(`/native-model-checks/by-model/${id(modelId)}`, 'get', params);
export const createAiNativePrice = (modelId: string, data: CreateNativePrice) =>
  nativeCatalog<AiAccepted>(`/models/${id(modelId)}/prices`, 'post', undefined, data);

export const getAiNativeFleetCurrent = () =>
  nativeCatalog<NativeFleetCurrent>('/native-fleet/current', 'get');

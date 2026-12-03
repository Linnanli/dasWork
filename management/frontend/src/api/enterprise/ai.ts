import type {
  AiAccepted,
  AiConfirmedCommand,
  AiVersionCommand,
  DefaultModelView,
  ImpactPreview,
  ImpactRequest,
  NativeDiagnosticCallSpendObservation,
  NativeModelCheckFacts,
  NativeModelCheckKeyDiagnostic,
  OperationView,
  RecoveryMode
} from './aiTypes';
import { enterpriseRequest } from './request';

const id = encodeURIComponent;
const get = <T>(path: string, params?: object) =>
  enterpriseRequest<T>({ url: `/enterprise/ai${path}`, method: 'get', params });
const write = <T>(path: string, data: unknown, method: 'post' | 'put' = 'post') =>
  enterpriseRequest<T>({ url: `/enterprise/ai${path}`, method, data });
export const previewAiImpact = (data: ImpactRequest) => write<ImpactPreview>('/impacts:preview', data);
export const getAiOperation = (operationId: string) => get<OperationView>(`/operations/${id(operationId)}`);
export const recoverAiOperation = (operationId: string, data: AiVersionCommand & { mode: RecoveryMode }) =>
  write<AiAccepted>(`/operations/${id(operationId)}/recover`, data);
export const cancelAiOperation = (operationId: string, data: AiVersionCommand) =>
  write<AiAccepted>(`/operations/${id(operationId)}/cancel`, data);
export const getAiDefaultModel = () => get<DefaultModelView>('/default-model');
export const saveAiDefaultModel = (data: AiConfirmedCommand & { modelId: string | null }) =>
  write<DefaultModelView>('/default-model', data, 'put');

const nativeCatalog = <T>(path: string, method: 'get' | 'post') =>
  enterpriseRequest<T>({
    url: `/enterprise/ai${path}`,
    method,
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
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

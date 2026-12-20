import type { NativePriceChange } from './aiTypes';
import type { RetrySettings } from './modelCredentialCatalog';
import { enterpriseRequest } from './request';

export type CatalogOwner = 'JAVA' | 'FREEZING' | 'LITELLM';
export interface CatalogOwnership {
  owner: CatalogOwner;
  manageGateway: boolean;
  hasMigration: boolean;
}
export interface CatalogMigration {
  revision: string;
  owner: CatalogOwner;
  deployments: Array<Pick<NativeDeployment, 'id' | 'group' | 'source' | 'paused' | 'credential'>>;
  modelGroups: Record<string, string>;
  pause: string[];
  issues: string[];
  rules: Record<string, unknown>[];
  defaultModel: string | null;
  credentials: NativeCredential['credential'][];
  references: {
    teams: Array<{ department_id: string; team_id: string; state: string; routes: string }>;
    sessionRoutes: Array<{ routes: string | null; keys: number }>;
    historicalModels: Array<{ model_id: string; bindings: number }>;
  };
}
export interface NativeDeployment {
  id: string;
  group: string;
  enterpriseGroupId: string | null;
  upstream: string | null;
  endpoint: string | null;
  credential: string | null;
  source: 'DB' | 'CONFIG';
  paused: boolean;
  mode: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  useChatCompletions: boolean | null;
  pricing: Record<string, string>;
  currency?: 'CNY' | null;
  pendingRename?: string | null;
  provider: string | null;
  createdBy: string | null;
  updatedAt: string | null;
  teamId: string | null;
  accessGroups: string[];
}
export interface NativeHealthRecord {
  id: string;
  status: 'healthy' | 'unhealthy';
  checkedAt: string;
}
export interface NativeCredential {
  credential: {
    name: string;
    displayName: string | null;
    provider: string | null;
    source: 'DB' | 'CONFIG';
    fields: string[];
  };
  deployments: string[];
}
export interface NativeDeploymentInput {
  model_name?: string;
  litellm_params: Record<string, unknown>;
  model_info: Record<string, unknown>;
  price_edit?: { currency: 'CNY'; changes: Record<string, NativePriceChange> };
}
export interface NativeBatchResult {
  completed: string[];
  failure?: { index: number; deployment?: string; code: string; status: number; message?: string } | null;
}

export interface NativeProviderField {
  key: string;
  label: string;
  field_type?: 'text' | 'password' | 'select' | 'upload' | 'textarea';
  required?: boolean;
  placeholder?: string | null;
  tooltip?: string | null;
  options?: string[] | null;
  default_value?: string | null;
}
export interface NativeAddModelProvider {
  provider: string;
  provider_display_name: string;
  litellm_provider: string;
  default_model_placeholder?: string | null;
  credential_fields: NativeProviderField[];
}
interface NativeOption {
  value: string;
  label: string;
}
export interface NativeAddModelOptions {
  providers: NativeAddModelProvider[];
  models: Record<string, string>;
  teamByok: boolean;
  teams: NativeOption[];
  accessGroups: string[];
}
export interface NativeAddModelAdvanced {
  guardrails: string[];
  tags: string[];
  vectorStores: NativeOption[];
  ptuCostAttribution: boolean;
}
export interface NativeConnectionTest {
  success: boolean;
  message: string;
  nativeStatus: number;
}

export type GrantSubject = 'ENTERPRISE' | 'DEPARTMENT' | 'USER';
export interface NativeGrantRule {
  mode: 'EXPLICIT' | 'INHERIT';
  allow: string[];
  deny: string[];
}
export interface NativeGrantView {
  rules: NativeGrantRule & { version: string };
  effective: string[];
  operationId: string | null;
}

const headers = { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
const root = '/enterprise/ai/catalog/native';
const at = (id: string) => '/deployments/' + encodeURIComponent(id);
const send = <T>(path: string, method: string, data?: object, params?: object) =>
  enterpriseRequest<T>({ url: root + path, method, headers, data, params });

export const getCatalogOwner = () => send<CatalogOwnership>('/owner', 'get');
export const getCatalogMigration = () => send<CatalogMigration>('/migration', 'get');
export const changeCatalogOwner = (revision: string, reason: string, rollback: boolean) =>
  send<{ owner: CatalogOwner }>(rollback ? '/migration/rollback' : '/migration', 'post', { revision, reason });
export const listNativeDeployments = () => send<{ items: NativeDeployment[] }>('/deployments', 'get');
export const getNativeAddModelOptions = () => send<NativeAddModelOptions>('/add-model', 'get');
export const getNativeAddModelAdvanced = () => send<NativeAddModelAdvanced>('/add-model/advanced', 'get');
export const testNativeDeployment = ({ litellm_params, model_info }: NativeDeploymentInput) =>
  send<NativeConnectionTest>('/deployments/test-connection', 'post', { litellmParams: litellm_params, modelInfo: model_info });
export const createNativeDeployments = (deployments: NativeDeploymentInput[], reason?: string) =>
  send<NativeBatchResult>('/deployments', 'post', { deployments, reason });
export const editNativeDeployment = (id: string, input: NativeDeploymentInput, reason: string) =>
  send<void>(at(id), 'patch', { input, reason });
export const deleteNativeDeployment = (id: string, reason: string) => send<void>(at(id), 'delete', { reason });
export const cancelNativeRename = (id: string, destination: string, reason: string) =>
  send<void>(at(id) + '/pending-rename', 'delete', { reason, destination });
export const setNativeRouting = (id: string, paused: boolean, reason: string) =>
  send<void>(at(id) + '/routing', 'put', { paused, reason });
export const getNativeHealth = () => send<NativeHealthRecord[]>('/health/latest', 'get');
export const checkNativeDeployment = (id: string) =>
  send<{ healthy: number; unhealthy: number; errorCode?: string }>(at(id) + '/health', 'post');
export const listNativeCredentials = () => send<{ items: NativeCredential[] }>('/credentials', 'get');
export const saveNativeCredential = (name: string | undefined, input: object, reason?: string) =>
  send<void>('/credentials', name ? 'patch' : 'post', { input, reason }, name ? { name } : undefined);
export const deleteNativeCredential = (name: string, reason: string) =>
  send<void>('/credentials', 'delete', { reason }, { name });
export const getNativeRetrySettings = (id: string) => send<RetrySettings>(at(id) + '/retry-settings', 'get');
export const saveNativeRetrySettings = (
  id: string,
  data: { revision: string; custom: boolean; changes: Record<string, number | null> }
) => send<RetrySettings>(at(id) + '/retry-settings', 'put', data);

export const readNativeGrant = (type: GrantSubject, id: string) =>
  send<NativeGrantView>(`/grants/${type}/${encodeURIComponent(id)}`, 'get');
export const writeNativeGrant = (
  type: GrantSubject,
  id: string,
  data: NativeGrantRule & {
    commandId: string;
    expectedVersion: string;
    reason: string;
  }
) => send<NativeGrantView>(`/grants/${type}/${encodeURIComponent(id)}`, 'put', data);

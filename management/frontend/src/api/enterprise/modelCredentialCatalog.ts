import type { NativePricingSchema } from './aiTypes';
import { enterpriseRequest } from './request';

export interface CatalogProvider {
  id: string;
  name: string;
  nativeName: string;
  slug: string | null;
  available: boolean;
  reason: string | null;
  endpoint: string | null;
  modelPlaceholder: string | null;
  fields: Array<{
    key: string;
    label: string;
    inputType: string;
    required: boolean;
    placeholder: string | null;
    defaultValue: unknown;
  }>;
  models: Array<{ id: string; mode: string | null; maxInputTokens: number | null; maxOutputTokens: number | null }>;
}
export interface RetrySettings {
  modelGroup: string | null;
  deployments: number;
  defaultRetries: number;
  custom: boolean;
  policy: Record<string, number>;
  global: Record<string, number>;
  revision: string;
  editable: boolean;
}
export interface PriceSource {
  catalog: { source: string; localOnly: boolean; revision: string; loadedAt: string; count: number };
  canReload: boolean;
}
export interface PriceReceipt {
  revision: string;
  timestamp: string;
  modelsCount: number;
}
export interface ModelStorage {
  storedInDatabase: boolean;
  source: string;
  editable: boolean;
}

const headers = { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
const url = (path: string) => '/enterprise/ai/catalog' + path;
const get = <T>(path: string, params?: object) =>
  enterpriseRequest<T>({ url: url(path), method: 'get', params, headers });
const write = <T>(path: string, data: object, method = 'post') =>
  enterpriseRequest<T>({ url: url(path), method, data, headers });
export const listCatalogProviders = () => get<CatalogProvider[]>('/providers');
export const getCatalogPricingSchema = () => get<NativePricingSchema>('/pricing-schema');
export const getRetrySettings = () => get<RetrySettings>('/retry-settings');
export const saveRetrySettings = (data: { revision: string; custom: boolean; changes: Record<string, number | null> }) =>
  write<RetrySettings>('/retry-settings', data, 'put');
export const readPriceSource = () => get<PriceSource>('/prices/source');
export const reloadPriceSource = (revision: string) => write<PriceReceipt>('/prices/reload', { revision });

export const readModelStorage = () => get<ModelStorage>('/model-storage');
export const updateModelStorage = (storedInDatabase: boolean) =>
  write<ModelStorage>('/model-storage', { storedInDatabase }, 'put');

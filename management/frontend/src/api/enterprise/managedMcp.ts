import { enterpriseRequest } from './request';

export interface Scope {
  enabled: boolean;
  enterpriseWide: boolean;
  departments: string[];
  employees: string[];
  bindings: { marketplaceId: string; pluginId: string; appId: string }[];
}
export interface Publication {
  serverId: string;
  name: string;
  alias: string;
  icon?: string;
  oauth: boolean;
  scope: Scope;
  syncPending: boolean;
}
export interface Draft {
  serverId?: string;
  name: string;
  alias: string;
  icon?: string;
  url: string;
  description?: string;
  transport: 'http' | 'sse' | 'openapi';
  auth: 'none' | 'bearer_token' | 'oauth2';
  clientId?: string;
  secret?: string;
  issuer?: string;
  authorizationUrl?: string;
  tokenUrl?: string;
  scopes?: string[];
  tools?: string[];
}
export interface Row {
  publication: Publication;
  config: Omit<Draft, 'name' | 'alias' | 'secret'> | null;
}

function request<T>(method: string, path = '', data?: unknown) {
  return enterpriseRequest<T>({
    url: '/enterprise/ai/mcp' + path,
    method,
    data,
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
}
export const connectors = {
  list: () => request<Row[]>('GET'),
  save: (data: Draft) => request<Publication>('POST', '', data),
  test: (action: 'preview' | 'diagnose', data: Draft) => request<string[]>('POST', '/' + action, data),
  publish: (id: string, scope: Scope) => request<Publication>('POST', '/' + encodeURIComponent(id) + '/publish', scope),
  remove: (id: string) => request<void>('DELETE', '/' + encodeURIComponent(id))
};

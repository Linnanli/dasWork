import { useEnterpriseStore } from '@/stores/enterpriseStore';

const TokenKey = 'Admin-Token';

export function getToken() {
  if (useEnterpriseStore.getState().deploymentMode === 'ENTERPRISE') return useEnterpriseStore.getState().token;
  return localStorage.getItem(TokenKey);
}

export function setToken(token: string) {
  localStorage.setItem(TokenKey, token);
}

export function removeToken() {
  if (useEnterpriseStore.getState().deploymentMode === 'ENTERPRISE') { useEnterpriseStore.getState().clearSession(); return; }
  localStorage.removeItem(TokenKey);
}

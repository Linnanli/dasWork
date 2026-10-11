import { create } from 'zustand';

const tokenKey = 'DasWork-enterprise-session';
const legacyTokenKey = 'dasCowork-enterprise-session';

export type EnterpriseRole = 'ENTERPRISE_ADMIN' | 'DEPARTMENT_ADMIN' | 'EMPLOYEE';
export type AccountStatus = 'PENDING' | 'ACTIVE' | 'DISABLED';

export interface EnterpriseIdentity {
  id: string;
  login: string;
  name: string;
  role: EnterpriseRole;
  purpose: 'NORMAL' | 'PASSWORD_CHANGE';
  state: AccountStatus;
  version?: number;
  expiresAt?: string;
}

interface EnterpriseState {
  deploymentMode?: 'TEMPLATE' | 'ENTERPRISE';
  modules?: { workflow: boolean; ai: boolean; admin: boolean; job: boolean; demo: boolean };
  setDeploymentMode: (mode: 'TEMPLATE' | 'ENTERPRISE') => void;
  setModules: (modules: { workflow: boolean; ai: boolean; admin: boolean; job: boolean; demo: boolean }) => void;
  token?: string;
  identity?: EnterpriseIdentity;
  generation: number;
  setSession: (token: string, identity?: EnterpriseIdentity) => void;
  setIdentity: (identity: EnterpriseIdentity) => void;
  clearSession: () => void;
}

function readToken() {
  if (typeof window === 'undefined') return undefined;
  const current = sessionStorage.getItem(tokenKey);
  if (current) return current;
  const legacy = sessionStorage.getItem(legacyTokenKey);
  if (legacy) {
    try {
      sessionStorage.setItem(tokenKey, legacy);
      sessionStorage.removeItem(legacyTokenKey);
    } catch {
      // Keep the existing session usable when storage cannot be rewritten.
    }
  }
  return legacy || undefined;
}

export const useEnterpriseStore = create<EnterpriseState>(set => ({
  setDeploymentMode: deploymentMode => set({ deploymentMode }),
  setModules: modules => set({ modules }),
  token: readToken(),
  identity: undefined,
  generation: 0,
  setSession: (token, identity) => {
    sessionStorage.setItem(tokenKey, token);
    set(state => ({ token, identity, generation: state.generation + 1 }));
  },
  setIdentity: identity => set({ identity }),
  clearSession: () => {
    sessionStorage.removeItem(tokenKey);
    sessionStorage.removeItem(legacyTokenKey);
    set(state => ({ token: undefined, identity: undefined, modules: undefined, generation: state.generation + 1 }));
  }
}));

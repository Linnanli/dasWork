import { createContext, useContext } from 'react';
import { EnterpriseError } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';

export const AiAccessContext = createContext<() => void>(() => undefined);
export function useAiAccess() {
  return useContext(AiAccessContext);
}
export function aiSessionCurrent(generation: number) {
  const session = useEnterpriseStore.getState();
  return (
    session.generation === generation &&
    !!session.token &&
    session.identity?.role === 'ENTERPRISE_ADMIN' &&
    session.identity.purpose === 'NORMAL' &&
    session.identity.state === 'ACTIVE'
  );
}
export function denied(failure: unknown) {
  return failure instanceof EnterpriseError && (failure.status === 401 || failure.status === 403);
}

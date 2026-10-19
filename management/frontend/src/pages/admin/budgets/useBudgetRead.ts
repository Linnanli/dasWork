import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore, type EnterpriseIdentity } from '@/stores/enterpriseStore';
import { observeBudget, type BudgetFailure } from './budgetObservation';

export const canReadBudget = (identity?: EnterpriseIdentity) => !!identity &&
  ['ENTERPRISE_ADMIN', 'DEPARTMENT_ADMIN'].includes(identity.role) && identity.purpose === 'NORMAL' && identity.state === 'ACTIVE';
export const budgetIdentityKey = (identity?: EnterpriseIdentity) => JSON.stringify([
  identity?.id, identity?.version, identity?.role, identity?.purpose, identity?.state
]);

/** This read scope is narrower than the layout and independent of the administrator-only model editor. */
export function useBudgetRead<T>(key: string, read: () => Promise<T>, enabled = true,
  onClear: (kind: BudgetFailure) => void = () => {}) {
  const generation = useEnterpriseStore(state => state.generation);
  const identity = useEnterpriseStore(state => state.identity);
  const identityKey = budgetIdentityKey(identity);
  const active = enabled && canReadBudget(identity);
  const [state, setState] = useState<{
    key: string; generation: number; identityKey: string; data?: T; error?: string; failure?: BudgetFailure;
  }>();
  const observer = useRef<ReturnType<typeof observeBudget<T>> | undefined>(undefined);
  const load = useEffectEvent(read);
  const cleared = useEffectEvent(onClear);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const token = useEnterpriseStore.getState().token;
    const observation = observeBudget({
      read: () => load(),
      current: () => {
        const session = useEnterpriseStore.getState();
        return alive && !!token && session.token === token && session.generation === generation &&
          budgetIdentityKey(session.identity) === identityKey && canReadBudget(session.identity);
      },
      onValue: data => setState({ key, generation, identityKey, data }),
      onFailure: (failure, kind) => {
        setState(previous => ({
          key, generation, identityKey, error: errorText(failure), failure: kind,
          data: kind === 'TRANSIENT' && previous?.key === key && previous.generation === generation &&
            previous.identityKey === identityKey ? previous.data : undefined
        }));
        if (kind !== 'TRANSIENT') cleared(kind);
      }
    });
    observer.current = observation;
    return () => {
      alive = false;
      observation.stop();
      if (observer.current === observation) observer.current = undefined;
    };
  }, [key, generation, identityKey, active]);
  const refresh = useCallback(async () => { await observer.current?.refresh(); }, []);
  const current = active && state?.key === key && state.generation === generation && state.identityKey === identityKey ? state : undefined;
  return { data: current?.data, error: current?.error, failure: current?.failure, loading: active && !current, refresh };
}

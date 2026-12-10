import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { useAiAccess } from './access';
import { observeAi } from './aiObservation';

/** Late responses cannot populate a different object, session generation, or revoked administrator view. */
export function useAiRead<T>(key: string, read: () => Promise<T>, nextDelay: (value: T) => number = () => 60_000) {
  const generation = useEnterpriseStore(state => state.generation);
  const identity = useEnterpriseStore(state => state.identity);
  const enabled = identity?.role === 'ENTERPRISE_ADMIN' && identity.purpose === 'NORMAL' && identity.state === 'ACTIVE';
  const [state, setState] = useState<{
    key: string;
    generation: number;
    data?: T;
    error?: string;
    accessLost?: boolean;
  }>();
  const observer = useRef<ReturnType<typeof observeAi<T>> | undefined>(undefined);
  const invalidate = useEffectEvent(useAiAccess());
  const load = useEffectEvent(read);
  const delay = useEffectEvent(nextDelay);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const observation = observeAi({
      read: () => load(),
      current: () => {
        const session = useEnterpriseStore.getState();
        return (
          alive &&
          session.generation === generation &&
          !!session.token &&
          session.identity?.role === 'ENTERPRISE_ADMIN' &&
          session.identity.purpose === 'NORMAL' &&
          session.identity.state === 'ACTIVE'
        );
      },
      onValue: data => setState({ key, generation, data }),
      onFailure: (failure, accessLost) => {
        if (accessLost) invalidate();
        setState(previous => ({
          key,
          generation,
          error: errorText(failure),
          accessLost,
          data: accessLost
            ? undefined
            : previous?.key === key && previous.generation === generation
              ? previous.data
              : undefined
        }));
      },
      nextDelay: value => delay(value)
    });
    observer.current = observation;
    return () => {
      alive = false;
      observation.stop();
      if (observer.current === observation) observer.current = undefined;
    };
  }, [key, generation, enabled]);
  const refresh = useCallback(async () => {
    await observer.current?.refresh();
  }, []);
  const current = enabled && state?.key === key && state.generation === generation ? state : undefined;
  return {
    data: current?.data,
    error: current?.error,
    accessLost: current?.accessLost,
    loading: enabled && !current,
    refresh
  };
}

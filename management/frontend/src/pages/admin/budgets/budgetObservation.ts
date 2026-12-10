import { EnterpriseError } from '@/api/enterprise/request';
import { observeAi } from '../ai-catalog/aiObservation';

export type BudgetFailure = 'TRANSIENT' | 'SCOPE_CHANGED' | 'OBJECT_LOST' | 'ACCESS_LOST';

/** A scope conflict clears the previous value before retry; a lost object or permission ends observation. */
export function observeBudget<T>(options: {
  read: () => Promise<T>;
  current: () => boolean;
  onValue: (value: T) => void;
  onFailure: (failure: unknown, kind: BudgetFailure) => void;
}) {
  let unavailable = false;
  return observeAi({
    read: options.read,
    current: () => !unavailable && options.current(),
    onValue: options.onValue,
    onFailure: (failure, denied) => {
      const status = failure instanceof EnterpriseError ? failure.status : undefined;
      const kind: BudgetFailure = denied ? 'ACCESS_LOST' : status === 404 ? 'OBJECT_LOST' : status === 409 ? 'SCOPE_CHANGED' : 'TRANSIENT';
      unavailable = kind === 'ACCESS_LOST' || kind === 'OBJECT_LOST';
      options.onFailure(failure, kind);
    },
    nextDelay: () => 60_000
  });
}

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { queryCommand } from '@/api/enterprise';
import { budgetReceipt, resolveBudgetReceipt } from '@/api/enterprise/budgetManagement';
import type { BudgetScope } from '@/api/enterprise/budgetTypes';
import type { AiAccepted } from '@/api/enterprise/aiTypes';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { nativeSubjectCommand, subjectCommandInitial } from '../native-subjects/subjectCommand';
import { budgetIdentityKey } from './useBudgetRead';

/** Reuse the query-only command journal. No callback capable of replaying a mutation is retained. */
export function useBudgetCommand(scope: BudgetScope, onAccepted: (value: AiAccepted) => void, onDenied: () => void, operationId?: string) {
  const [state, setState] = useState(subjectCommandInitial);
  const alive = useRef(true);
  const token = useEnterpriseStore(state => state.token), generation = useEnterpriseStore(state => state.generation), identity = useEnterpriseStore(state => state.identity);
  const origin = useRef({ token, generation, identityKey: budgetIdentityKey(identity) });
  const current = useCallback(() => {
    const session = useEnterpriseStore.getState();
    return alive.current && !!session.token && session.token === origin.current.token && session.generation === origin.current.generation &&
      budgetIdentityKey(session.identity) === origin.current.identityKey && session.identity?.role === 'ENTERPRISE_ADMIN' &&
      session.identity.purpose === 'NORMAL' && session.identity.state === 'ACTIVE';
  }, []);
  const accepted = useEffectEvent(onAccepted), denied = useEffectEvent(onDenied);
  const command = useRef<ReturnType<typeof nativeSubjectCommand<AiAccepted>> | undefined>(undefined);
  const subjectType = scope.subjectType, subjectId = scope.subjectId;
  useEffect(() => {
    alive.current = true;
    command.current = nativeSubjectCommand<AiAccepted>({ current, nextId: () => crypto.randomUUID(), query: async id => {
      const response = await queryCommand(id);
      if (response.commandId !== id || !current()) return response;
      return { ...response, result: await resolveBudgetReceipt({ subjectType, subjectId }, id, response.result, operationId) };
    },
      valid: (id, value): value is AiAccepted => budgetReceipt({ subjectType, subjectId }, id, value, operationId),
      changed: setState, accepted: value => accepted(value), denied: () => denied() });
    return () => { alive.current = false; command.current?.stop(); };
  }, [subjectType, subjectId, operationId, current]);
  return { state, command, current };
}

import { useRef } from 'react';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { useCommand } from '../useCommand';
import { aiSessionCurrent, denied, useAiAccess } from './access';

/** Public mutations use explicit commands and cannot refill a different administrator session. */
export function useAiCommand<T>(onSuccess: (result: T) => void | Promise<void>) {
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const invalidate = useAiAccess();
  const command = useCommand<T>(
    async result => {
      if (aiSessionCurrent(generation.current)) await onSuccess(result);
    },
    failure => {
      if (denied(failure)) invalidate();
    }
  );
  return {
    ...command,
    execute: (operation: (id: string) => Promise<T>) => {
      if (!aiSessionCurrent(generation.current)) {
        invalidate();
        return Promise.resolve();
      }
      return command.execute(operation);
    }
  };
}

import { useRef } from 'react';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { useCommand, type CommandRecovery } from '../useCommand';
import { aiSessionCurrent, denied, useAiAccess } from './access';

/** Public mutations use explicit commands and cannot refill a different administrator session. */
export function useAiCommand<T>(onSuccess: (result: T) => void | Promise<void>, recovery?: CommandRecovery<T>) {
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const invalidate = useAiAccess();
  const command = useCommand<T>(
    async result => {
      if (aiSessionCurrent(generation.current)) await onSuccess(result);
    },
    failure => {
      if (denied(failure)) invalidate();
    },
    recovery && {
      ...recovery,
      read: commandId => {
        if (!aiSessionCurrent(generation.current)) throw new Error('管理员会话已变化，请重新登录核对。');
        return recovery.read(commandId);
      }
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

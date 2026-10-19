import type { AiAccepted } from '@/api/enterprise/aiTypes';
import { EnterpriseError, errorText, isUnknownResult } from '@/api/enterprise/request';

export interface NativeCommandState {
  commandId?: string;
  busy: boolean;
  pending: boolean;
  conflict: boolean;
  error?: string;
}
export const nativeCommandInitial: NativeCommandState = { busy: false, pending: false, conflict: false };

/** Owns public command metadata only. Secret inputs and POST callbacks cannot enter this controller. */
export function nativeCredentialCommand(options: {
  targetId: string;
  operationId?: string;
  current: () => boolean;
  nextId: () => string;
  query: (id: string) => Promise<{ commandId: string; result: unknown }>;
  changed: (state: NativeCommandState) => void;
  accepted: (value: AiAccepted) => void;
  denied: () => void;
}) {
  let state = { ...nativeCommandInitial };
  const publish = (next: NativeCommandState) => {
    state = next;
    if (options.current()) options.changed({ ...state });
  };
  const active = (id: string) => options.current() && state.commandId === id;
  const accept = (id: string, value: unknown) => {
    if (!active(id)) return;
    const receipt = value as Partial<AiAccepted> | null;
    if (
      !receipt ||
      receipt.commandId !== id ||
      receipt.targetId !== options.targetId ||
      receipt.kind !== 'CREDENTIAL_REPLACE' ||
      typeof receipt.operationId !== 'string' ||
      !receipt.operationId ||
      receipt.state !== 'ACCEPTED' ||
      (options.operationId && receipt.operationId !== options.operationId)
    ) {
      publish({ ...state, busy: false, pending: true, error: '回执与原命令不符，请继续查询原操作结果。' });
      return;
    }
    publish({ ...state, busy: false, pending: false, error: undefined });
    options.accepted(receipt as AiAccepted);
  };
  const fail = (id: string, failure: unknown) => {
    if (!active(id)) return;
    if (failure instanceof EnterpriseError && [401, 403].includes(failure.status ?? 0)) {
      state = { ...nativeCommandInitial };
      options.denied();
      return;
    }
    publish({
      ...state,
      busy: false,
      pending: isUnknownResult(failure),
      conflict: failure instanceof EnterpriseError && failure.status === 409,
      error: errorText(failure)
    });
  };
  return {
    begin() {
      if (!options.current() || state.busy || state.pending || state.conflict) return;
      const id = options.nextId();
      publish({ commandId: id, busy: true, pending: false, conflict: false });
      return id;
    },
    accept,
    fail,
    async check() {
      const id = state.commandId;
      if (!id || !state.pending || state.busy || !options.current()) return;
      publish({ ...state, busy: true });
      try {
        const response = await options.query(id);
        if (!active(id)) return;
        if (response.commandId !== id) {
          publish({ ...state, busy: false, error: '查询回执与原编号不符，请继续查询。' });
          return;
        }
        accept(id, response.result);
      } catch (failure) {
        if (!active(id)) return;
        if (failure instanceof EnterpriseError && [401, 403].includes(failure.status ?? 0)) {
          state = { ...nativeCommandInitial };
          options.denied();
          return;
        }
        publish({
          ...state,
          busy: false,
          pending: true,
          error:
            failure instanceof EnterpriseError && failure.status === 404
              ? '尚未查到原命令记录。请继续查询；不会自动或使用原输入重发。'
              : errorText(failure)
        });
      }
    },
    reset() {
      publish({ ...nativeCommandInitial });
    },
    stop() {
      state = { ...nativeCommandInitial };
    }
  };
}

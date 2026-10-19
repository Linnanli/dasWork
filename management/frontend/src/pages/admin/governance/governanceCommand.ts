import { EnterpriseError, errorText, isUnknownResult } from '@/api/enterprise/request';
export interface CommandState {
  busy: boolean;
  pending?: string;
  conflict: boolean;
  error?: string;
  retryAllowed: boolean;
}
interface Operation {
  request: (id: string) => Promise<unknown>;
  valid: (result: unknown) => boolean;
  accepted: (result: unknown) => void;
}
/** One immutable operation per ID. Unknown writes only recover via that ID; retry is always explicit. */
export function governanceCommand(options: {
  current: () => boolean;
  nextId: () => string;
  query: (id: string) => Promise<{ commandId: string; result: unknown }>;
  changed: (state: CommandState) => void;
  denied: () => void;
}) {
  let state: CommandState = { busy: false, conflict: false, retryAllowed: false };
  let original: (Operation & { id: string }) | undefined;
  let stopped = false;
  const current = () => !stopped && options.current();
  const changed = (next: CommandState) => {
    state = next;
    if (current()) options.changed(state);
  };
  const fail = (error: unknown) => {
    if (!current() || !original) return;
    if (error instanceof EnterpriseError && (error.status === 401 || error.status === 403)) {
      original = undefined;
      changed({ busy: false, conflict: false, retryAllowed: false });
      options.denied();
      return;
    }
    const pending = isUnknownResult(error) ? original.id : undefined;
    if (!pending) original = undefined;
    changed({
      busy: false,
      pending,
      conflict: error instanceof EnterpriseError && error.status === 409,
      retryAllowed: false,
      error: errorText(error)
    });
  };
  const accept = (result: unknown) => {
    if (!current() || !original) return;
    if (!original.valid(result)) throw new Error('操作结果与原策略或草稿版本不匹配；请查询原操作。');
    original.accepted(result);
    original = undefined;
    changed({ busy: false, conflict: false, retryAllowed: false });
  };
  const send = async () => {
    const operation = original;
    if (!operation || !current()) return;
    changed({ busy: true, pending: state.pending, conflict: false, retryAllowed: false });
    try {
      accept(await operation.request(operation.id));
    } catch (error) {
      fail(error);
    }
  };
  return {
    execute: async (operation: Operation) => {
      if (!current() || state.busy || state.pending || state.conflict) return;
      original = { ...operation, id: options.nextId() };
      await send();
    },
    check: async () => {
      if (!current() || state.busy || !state.pending || !original) return;
      const id = original.id;
      changed({ ...state, busy: true, retryAllowed: false, error: undefined });
      try {
        const result = await options.query(id);
        if (!current()) return;
        if (result.commandId !== id) throw new Error('原操作回执编号不匹配，请继续查询。');
        accept(result.result);
      } catch (error) {
        if (!current()) return;
        if (error instanceof EnterpriseError && (error.status === 401 || error.status === 403)) {
          fail(error);
          return;
        }
        const absent = error instanceof EnterpriseError && error.status === 404;
        changed({
          ...state,
          busy: false,
          retryAllowed: absent,
          error: absent ? '原操作尚无完成记录；可继续查询，或显式使用原编号及原内容重试。' : errorText(error)
        });
      }
    },
    retry: async () => {
      if (current() && !state.busy && state.retryAllowed && state.pending) await send();
    },
    reset: () => {
      if (!state.busy && !state.pending) {
        original = undefined;
        changed({ busy: false, conflict: false, retryAllowed: false });
      }
    },
    stop: () => {
      stopped = true;
      original = undefined;
    }
  };
}

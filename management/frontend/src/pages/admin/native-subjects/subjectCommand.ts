import { EnterpriseError, errorText } from '@/api/enterprise/request';

export interface SubjectCommandState { commandId?: string; busy: boolean; pending: boolean; conflict: boolean; error?: string }
export const subjectCommandInitial: SubjectCommandState = { busy: false, pending: false, conflict: false };

/** Keeps only original public command identity. It cannot retain a POST callback or replay submitted input. */
export function nativeSubjectCommand<T>(options: {
  current: () => boolean; nextId: () => string; query: (id: string) => Promise<{ commandId: string; result: unknown }>;
  valid: (id: string, value: unknown) => value is T;
  changed: (state: SubjectCommandState) => void; accepted: (value: T) => void; denied: () => void;
}) {
  let state = { ...subjectCommandInitial };
  const active = (id: string) => options.current() && state.commandId === id;
  const publish = (next: SubjectCommandState) => { state = next; if (options.current()) options.changed({ ...state }); };
  const deny = (failure: unknown) => failure instanceof EnterpriseError && [401, 403].includes(failure.status ?? 0);
  const accept = (id: string, value: unknown) => {
    if (!active(id)) return;
    if (!options.valid(id, value)) { publish({ ...state, busy: false, pending: true, error: '回执与原意图不符，请继续查询原编号。' }); return; }
    publish({ ...state, busy: false, pending: false, error: undefined }); options.accepted(value);
  };
  return {
    begin() {
      if (!options.current() || state.commandId) return;
      const id = options.nextId(); publish({ commandId: id, busy: true, pending: false, conflict: false }); return id;
    },
    accept,
    fail(id: string, failure: unknown) {
      if (!active(id)) return;
      if (deny(failure)) { state = { ...subjectCommandInitial }; options.denied(); return; }
      const conflict = failure instanceof EnterpriseError && failure.status === 409;
      publish({ ...state, busy: false, pending: !conflict, conflict, error: errorText(failure) });
    },
    async check() {
      const id = state.commandId;
      if (!id || !state.pending || state.busy || !options.current()) return;
      publish({ ...state, busy: true });
      try {
        const response = await options.query(id);
        if (!active(id)) return;
        if (response.commandId !== id) { publish({ ...state, busy: false, error: '查询返回的编号不符，请继续查询原编号。' }); return; }
        accept(id, response.result);
      } catch (failure) {
        if (!active(id)) return;
        if (deny(failure)) { state = { ...subjectCommandInitial }; options.denied(); return; }
        publish({ ...state, busy: false, pending: true, error: failure instanceof EnterpriseError && failure.status === 404 ? '尚未查到原命令。404 不证明没有提交，请继续查询；不会重发。' : errorText(failure) });
      }
    },
    reset() { if (!state.busy && !state.pending) publish({ ...subjectCommandInitial }); },
    stop() { state = { ...subjectCommandInitial }; }
  };
}

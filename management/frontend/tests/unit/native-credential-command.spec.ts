import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
interface NativeCommandState {
  commandId?: string;
  busy: boolean;
  pending: boolean;
  conflict: boolean;
  error?: string;
}
interface Controller {
  begin(): string | undefined;
  accept(id: string, value: unknown): void;
  fail(id: string, value: unknown): void;
  check(): Promise<void>;
  reset(): void;
  stop(): void;
}
import type { AiAccepted } from '../../src/api/enterprise/aiTypes.js';

const compiled = ts.transpileModule(
  readFileSync(new URL('../../src/pages/admin/ai-catalog/nativeCredentialCommand.ts', import.meta.url), 'utf8'),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }
).outputText;
class Failure extends Error {
  constructor(readonly status?: number) {
    super('Public failure');
  }
}
const receipt = (commandId: string, changes = {}) => ({
  commandId,
  operationId: 'operation',
  targetId: 'provider',
  kind: 'CREDENTIAL_REPLACE',
  state: 'ACCEPTED',
  acceptedAt: '2026-10-15T00:00:00Z',
  pollAfterSeconds: 2,
  ...changes
});
function harness(query: (id: string) => Promise<{ commandId: string; result: unknown }>, operationId?: string) {
  let state: NativeCommandState = { busy: false, pending: false, conflict: false },
    current = true,
    sequence = 0,
    denied = 0;
  const accepted: AiAccepted[] = [];
  const exports = {} as {
    nativeCredentialCommand(options: {
      targetId: string;
      operationId?: string;
      current(): boolean;
      nextId(): string;
      query(id: string): Promise<{ commandId: string; result: unknown }>;
      changed(state: NativeCommandState): void;
      accepted(value: AiAccepted): void;
      denied(): void;
    }): Controller;
  };
  runInNewContext(compiled, {
    exports,
    require: () => ({
      EnterpriseError: Failure,
      errorText: (value: Failure) => value.message,
      isUnknownResult: (value: Failure) => !value.status || value.status >= 500
    })
  });
  const command = exports.nativeCredentialCommand({
    targetId: 'provider',
    operationId,
    current: () => current,
    nextId: () => 'command-' + ++sequence,
    query,
    changed: value => {
      state = value;
    },
    accepted: value => accepted.push(value),
    denied: () => {
      denied++;
      current = false;
    }
  });
  return {
    command,
    accepted,
    state: () => state,
    denied: () => denied,
    invalidate: () => {
      current = false;
    }
  };
}

test('同一帧双击只能开始一次，控制器没有秘密载荷或重发入口', () => {
  const view = harness(async id => ({ commandId: id, result: receipt(id) }));
  expect(view.command.begin()).toBe('command-1');
  expect(view.command.begin()).toBeUndefined();
  expect(Object.keys(view.command).sort()).toEqual(['accept', 'begin', 'check', 'fail', 'reset', 'stop']);
  expect(Object.keys(view.state()).sort()).toEqual(['busy', 'commandId', 'conflict', 'pending']);
});
for (const status of [undefined, 500, 503])
  test(`写入 ${status ?? '超时'} 后 404 仅能查回，随后核对原回执`, async () => {
    let reads = 0;
    const view = harness(async id => {
      if (++reads === 1) throw new Failure(404);
      return { commandId: id, result: receipt(id) };
    });
    const id = view.command.begin()!;
    view.command.fail(id, new Failure(status));
    expect(view.state().pending).toBe(true);
    expect(view.command.begin()).toBeUndefined();
    await view.command.check();
    expect(view.state().error).toContain('不会自动');
    expect(view.state().pending).toBe(true);
    expect(view.command.begin()).toBeUndefined();
    await view.command.check();
    expect(reads).toBe(2);
    expect(view.accepted).toEqual([receipt(id)]);
  });
test('409 需要明确重新读取，重置使用新编号', () => {
  const view = harness(async id => ({ commandId: id, result: receipt(id) }));
  const id = view.command.begin()!;
  view.command.fail(id, new Failure(409));
  expect(view.state().conflict).toBe(true);
  expect(view.command.begin()).toBeUndefined();
  view.command.reset();
  expect(view.command.begin()).toBe('command-2');
  view.command.accept(id, receipt(id));
  expect(view.accepted).toEqual([]);
});
for (const status of [401, 403])
  test(`${status} 清除命令并失权，停止查询`, async () => {
    let reads = 0;
    const view = harness(async () => {
      reads++;
      throw new Failure(status);
    });
    const id = view.command.begin()!;
    view.command.fail(id, new Failure(503));
    await view.command.check();
    expect(view.denied()).toBe(1);
    expect(view.command.begin()).toBeUndefined();
    await view.command.check();
    expect(reads).toBe(1);
    expect(view.accepted).toEqual([]);
  });
for (const change of [
  { commandId: 'other' },
  { targetId: 'other' },
  { kind: 'CREDENTIAL_DELETE' },
  { operationId: 'other' },
  { state: 'SUCCEEDED' }
])
  test(`恢复回执身份不符保留待核对 ${JSON.stringify(change)}`, async () => {
    const view = harness(async id => ({ commandId: id, result: receipt(id, change) }), 'operation');
    const id = view.command.begin()!;
    view.command.fail(id, new Failure(503));
    await view.command.check();
    expect(view.state().pending).toBe(true);
    expect(view.accepted).toEqual([]);
    expect(view.command.begin()).toBeUndefined();
  });
for (const boundary of ['stop', 'session'] as const)
  test(`${boundary} 后丢弃迟到查询`, async () => {
    let resolve!: (value: { commandId: string; result: unknown }) => void;
    const view = harness(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    const id = view.command.begin()!;
    view.command.fail(id, new Failure(503));
    const pending = view.command.check();
    if (boundary === 'stop') view.command.stop();
    else view.invalidate();
    resolve({ commandId: id, result: receipt(id) });
    await pending;
    expect(view.accepted).toEqual([]);
  });

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const source = compile('../../src/pages/admin/budgets/budgetCommand.ts');
class AccessError extends Error { constructor(message: string, readonly code: string, readonly status?: number) { super(message); } }
const first = '11111111-1111-4111-8111-111111111111', ref = '22222222-2222-4222-8222-222222222222';
const receipt = { commandId: first, operationId: ref, kind: 'BUDGET_ADJUST' };
function harness(query: (id: string) => Promise<{ commandId: string; result: unknown }> = async id => ({ commandId: id, result: receipt })) {
  const exports = {} as { budgetCommand: (options: object) => { begin(): string | undefined; accept(id: string, value: unknown): void; fail(id: string, error: unknown): void; check(): Promise<void>; reset(): void; stop(): void } };
  runInNewContext(source, { exports, require: () => ({ EnterpriseError: AccessError, errorText: (error: Error) => error.message }) });
  let current = true, denied = 0, count = 0;
  let state = { busy: false, pending: false, conflict: false } as { commandId?: string; busy: boolean; pending: boolean; conflict: boolean; error?: string };
  const accepted: unknown[] = [], queries: string[] = [];
  const command = exports.budgetCommand({ current: () => current, nextId: () => ++count === 1 ? first : ref,
    query: async (id: string) => { queries.push(id); return query(id); },
    valid: (id: string, value: unknown) => (value as typeof receipt)?.commandId === id && (value as typeof receipt).operationId === ref && (value as typeof receipt).kind === 'BUDGET_ADJUST',
    changed: (value: typeof state) => { state = value; }, accepted: (value: unknown) => accepted.push(value), denied: () => { denied++; }
  });
  return { command, accepted, queries, state: () => state, denied: () => denied, invalidate: () => { current = false; } };
}

test('同步锁住双击，不持有或暴露重发回调', () => {
  const h = harness(); expect(h.command.begin()).toBe(first); expect(h.command.begin()).toBeUndefined();
  h.command.reset(); expect(h.command.begin()).toBeUndefined();
  expect(Object.keys(h.command).sort()).toEqual(['accept', 'begin', 'check', 'fail', 'reset', 'stop']);
});

for (const status of [400, 422, 503, undefined]) test(`提交 ${status ?? '网络超时'} 后只查原编号，404 不允许重发`, async () => {
  const h = harness(async () => { throw new AccessError('not found', 'NOT_FOUND', 404); });
  h.command.begin(); h.command.fail(first, new AccessError('unknown', 'UNKNOWN', status));
  expect(h.state().pending).toBe(true); h.command.reset(); expect(h.command.begin()).toBeUndefined();
  await h.command.check(); await h.command.check();
  expect(h.queries).toEqual([first, first]); expect(h.state().pending).toBe(true); expect(h.state().error).toContain('不会重发'); expect(h.accepted).toEqual([]);
});

test('409 需要明确读取后 reset，新动作使用新编号', () => {
  const h = harness(); h.command.begin(); h.command.fail(first, new AccessError('changed', 'VERSION_CONFLICT', 409));
  expect(h.state().conflict).toBe(true); expect(h.state().pending).toBe(false); expect(h.command.begin()).toBeUndefined();
  h.command.reset(); expect(h.command.begin()).toBe(ref);
});

for (const status of [401, 403]) test(`${status} 清除活动命令并通知权限边界`, async () => {
  const h = harness(); h.command.begin(); h.command.fail(first, new AccessError('denied', 'DENIED', status));
  expect(h.denied()).toBe(1); await h.command.check(); expect(h.queries).toEqual([]); expect(h.accepted).toEqual([]);
});

test('查询必须同时匹配信封、动作和原操作编号', async () => {
  let response: unknown = { ...receipt, kind: 'OTHER' };
  const h = harness(async () => ({ commandId: first, result: response }));
  h.command.begin(); h.command.accept(first, { ...receipt, operationId: first }); expect(h.state().pending).toBe(true);
  await h.command.check(); expect(h.state().pending).toBe(true);
  response = { ...receipt, commandId: ref }; await h.command.check(); expect(h.accepted).toEqual([]);
  response = receipt; await h.command.check(); expect(h.accepted).toEqual([receipt]); expect(h.state().pending).toBe(false);
});

test('错误命令信封不能接受原回执', async () => {
  const h = harness(async () => ({ commandId: ref, result: receipt }));
  h.command.begin(); h.command.fail(first, new Error('timeout')); await h.command.check();
  expect(h.state().pending).toBe(true); expect(h.accepted).toEqual([]);
});

test('关闭、会话切换后的迟到结果不会恢复页面', async () => {
  for (const invalidate of ['stop', 'session']) {
    let complete!: (value: { commandId: string; result: unknown }) => void;
    const h = harness(() => new Promise(resolve => { complete = resolve; }));
    h.command.begin(); h.command.fail(first, new Error('timeout')); const pending = h.command.check();
    if (invalidate === 'stop') h.command.stop(); else h.invalidate();
    complete({ commandId: first, result: receipt }); await pending; expect(h.accepted).toEqual([]);
  }
});

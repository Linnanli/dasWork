import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const types: typeof import('../../src/api/enterprise/nativeSubjectTypes.js') = {} as never;
runInNewContext(compile('../../src/api/enterprise/nativeSubjectTypes.ts'), { exports: types });
const source = compile('../../src/pages/admin/native-subjects/subjectCommand.ts');
class AccessError extends Error { constructor(message: string, readonly code: string, readonly status?: number) { super(message); } }
const first = '11111111-1111-4111-8111-111111111111', ref = '22222222-2222-4222-8222-222222222222';
const mapping = { contractVersion: 'LITELLM_NATIVE_V1' as const, id: ref, subject: 'ORGANIZATION' as const, subjectId: '1', nativeId: 'dw-original', organizationId: 'dw-original', budgetId: 'dw-budget', teamId: null, initialLimit: '1E-18', initialResetAt: '2026-10-31T16:00:00Z', createdAt: '2026-10-16T08:00:00Z', state: 'PLANNED' as const, version: '1' };
const receipt = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', commandId: first, subjectRef: ref, action: 'PROVISION', expectedVersion: '1', state: 'ACCEPTED' };
const view = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', currency: 'CNY', subject: mapping, steps: [{ action: 'CREATE_BUDGET', state: 'NOT_STARTED', version: '1', claimedAt: null, observedAt: null }] };

function harness(query: (id: string) => Promise<{ commandId: string; result: unknown }> = async id => ({ commandId: id, result: receipt })) {
  const exports = {} as { nativeSubjectCommand: (options: object) => { begin(): string | undefined; accept(id: string, value: unknown): void; fail(id: string, error: unknown): void; check(): Promise<void>; reset(): void; stop(): void } };
  runInNewContext(source, { exports, require: () => ({ EnterpriseError: AccessError, errorText: (error: Error) => error.message }) });
  let current = true, denied = 0, count = 0;
  let state = { busy: false, pending: false, conflict: false } as { commandId?: string; busy: boolean; pending: boolean; conflict: boolean; error?: string };
  const accepted: unknown[] = [], queries: string[] = [];
  const command = exports.nativeSubjectCommand({ current: () => current, nextId: () => ++count === 1 ? first : ref,
    query: async (id: string) => { queries.push(id); return query(id); },
    valid: (id: string, value: unknown) => types.isNativeSubjectReceipt(value) && value.commandId === id && value.subjectRef === ref && value.action === 'PROVISION' && value.expectedVersion === '1',
    changed: (value: typeof state) => { state = value; }, accepted: (value: unknown) => accepted.push(value), denied: () => { denied++; }
  });
  return { command, accepted, queries, state: () => state, denied: () => denied, invalidate: () => { current = false; } };
}

test('精确比较普通输入与 Jackson 科学计数法，拒绝非正数和超出输入合同的金额', () => {
  for (const amount of ['0.000000000000000001', '12345678901234567890.000000000000000001', '1.00']) expect(types.positiveInitialLimit(amount)).toBe(true);
  for (const amount of ['0', '0.000', '-1', '1e-18', '.1', '01', '1.', '1,000', '123456789012345678901', '0.0000000000000000001']) expect(types.positiveInitialLimit(amount)).toBe(false);
  expect(types.matchesNativePlan(mapping, { subject: 'ORGANIZATION', subjectId: '1', initialLimit: '0.000000000000000001' })).toBe(true);
  expect(types.nativeDecimalIdentity('12345678901234567890.000000000000000001')).not.toBe(types.nativeDecimalIdentity('12345678901234567890'));
  expect(types.nativeDecimalIdentity('1E999999')).toBeUndefined();
  expect(types.nativeDecimalIdentity(null)).not.toBe(types.nativeDecimalIdentity('0'));
});

test('原命令恢复只接受匹配的完整原生主体引用，拒绝旧合同和任意业务 ID', () => {
  expect(types.nativeSubjectResultReference(mapping)).toBe(ref);
  expect(types.nativeSubjectResultReference(receipt)).toBe(ref);
  expect(types.nativeSubjectResultReference({ ...receipt, contractVersion: 'LEGACY' })).toBeUndefined();
  expect(types.nativeSubjectResultReference({ ...mapping, id: '1' })).toBeUndefined();
  expect(types.nativeSubjectResultReference({ ...receipt, executionBackend: 'MOCK' })).toBeUndefined();
  expect(types.nativeSubjectResultReference({ id: ref, state: 'ACCEPTED' })).toBeUndefined();
});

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

test('查询必须同时匹配信封、动作、主体及原 expectedVersion', async () => {
  let response: unknown = { ...receipt, action: 'RECONCILE' };
  const h = harness(async () => ({ commandId: first, result: response }));
  h.command.begin(); h.command.accept(first, { ...receipt, subjectRef: first }); expect(h.state().pending).toBe(true);
  await h.command.check(); expect(h.state().pending).toBe(true);
  response = { ...receipt, expectedVersion: '2' }; await h.command.check(); expect(h.accepted).toEqual([]);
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

test('主体 API 只投影版本化业务字段，金额保持字符串且绝不提交原生 ID 或消费', async () => {
  const requests: Array<{ data?: object; headers?: object }> = [];
  const exports = {} as { createNativeSubject(input: object): Promise<unknown>; actOnNativeSubject(id: string, action: string, body: object): Promise<unknown>; getNativeSubject(id: string): Promise<unknown>; listNativeSubjects(input: object): Promise<unknown> };
  runInNewContext(compile('../../src/api/enterprise/nativeSubjects.ts'), { exports, require: (id: string) => id.includes('nativeSubjectTypes') ? types : { EnterpriseError: AccessError, enterpriseRequest: async (config: typeof requests[number]) => { requests.push(config); return view; } } });
  const base = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', commandId: first, reason: 'original' };
  await exports.createNativeSubject({ ...base, subject: 'ORGANIZATION', subjectId: '1', initialBudgetAction: 'LIMIT', initialLimit: '12345678901234567890.000000000000000001', nativeId: 'must-not-send', spend: '0' });
  await exports.actOnNativeSubject(ref, 'RECONCILE', { ...base, expectedVersion: '1', nativeId: 'must-not-send', spend: '0' });
  expect(requests[0].data).toEqual({ ...base, subject: 'ORGANIZATION', subjectId: '1', initialBudgetAction: 'LIMIT', initialLimit: '12345678901234567890.000000000000000001' });
  expect(requests[1].data).toEqual({ ...base, expectedVersion: '1' });
  expect(requests.every(request => JSON.stringify(request.headers) === JSON.stringify({ 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }))).toBe(true);
  await exports.getNativeSubject(ref);
  const failure = await Promise.resolve(exports.getNativeSubject(first)).then(() => undefined, error => error);
  expect(failure.status).toBe(409);
  const wrong = await Promise.resolve(exports.listNativeSubjects({ page: 1, pageSize: 20 })).then(() => undefined, error => error);
  expect(wrong.status).toBe(409);
});

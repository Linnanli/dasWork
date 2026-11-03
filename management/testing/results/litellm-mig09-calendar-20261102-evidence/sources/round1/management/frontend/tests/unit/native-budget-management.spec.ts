import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
class AccessError extends Error { constructor(message: string, readonly code: string, readonly status?: number) { super(message); } }
const types = {};
runInNewContext(compile('../../src/api/enterprise/nativeSubjectTypes.ts'), { exports: types });
const rejected = (value: Promise<unknown>) => Promise.resolve(value).then(() => undefined, error => error);
const scope = { subjectType: 'USER', subjectId: '23' };
const commandId = '11111111-1111-4111-8111-111111111111', operationId = '22222222-2222-4222-8222-222222222222';
const receipt = { commandId, operationId, kind: 'BUDGET_ADJUST', targetId: '23', targetType: 'USER', state: 'ACCEPTED', acceptedAt: '2026-10-16T08:00:00Z' };
const control = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', ...scope, version: '1', subjectRef: operationId, mappingVersion: '1', operationId: null, writeState: 'UNVERIFIED', cacheState: 'UNKNOWN', reasonCodes: [], observedAt: null };
function api(response: (config: Record<string, unknown>) => unknown) {
  const exports = {} as { getBudgetControl(scope: object): Promise<unknown>; previewBudget(scope: object, input: object): Promise<unknown>; adjustBudget(scope: object, input: object): Promise<unknown>; budgetReceipt(scope: object, id: string, value: unknown, operation?: string): boolean; getBudgetOperation(scope: object, id: string): Promise<unknown>; actOnBudgetOperation(scope: object, id: string, action: string, input: object): Promise<unknown>; resolveBudgetReceipt(scope: object | undefined, commandId: string, value: unknown, operationId?: string): Promise<unknown>; sameBudgetControl(a: object, b: object): boolean; validBudgetLimit(value: string): boolean };
  runInNewContext(compile('../../src/api/enterprise/budgetManagement.ts'), { exports, require: (id: string) => id.includes('nativeSubjectTypes') ? types : { EnterpriseError: AccessError, enterpriseRequest: async (config: Record<string, unknown>) => response(config) } });
  return exports;
}
test('调额 API 精确投影业务字段，金额保持字符串，拒绝夹带原生、消费及周期字段', async () => {
  const requests: Record<string, unknown>[] = [];
  const a = api(config => { requests.push(config); return receipt; });
  const proposal = { expectedVersion: '1', action: 'LIMIT', maxBudget: '12345678901234567890.000000000000000001' };
  await a.adjustBudget(scope, { ...proposal, commandId, reason: '调额原因', previewId: operationId, nativeId: 'forbidden', spend: '0', budgetResetAt: 'forbidden', currency: 'CNY' });
  await a.actOnBudgetOperation(scope, operationId, 'RECONCILE', { commandId, reason: '只核对', expectedVersion: '3', nativeId: 'forbidden' });
  expect(requests[0]).toEqual({ url: '/enterprise/ai/budgets/USER/23:adjust', method: 'post', headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }, data: { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', ...proposal, commandId, reason: '调额原因', previewId: operationId } });
  expect(requests[1].data).toEqual({ commandId, reason: '只核对', expectedVersion: '3', mode: 'RECONCILE' });
  for (const value of ['-1', '01', '1e3', '.1', '1.', ' 1', '1,000', '0.0000000000000000001']) expect(a.validBudgetLimit(value)).toBe(false);
  for (const value of ['0', '0.000', proposal.maxBudget]) expect(a.validBudgetLimit(value)).toBe(true);
});
for (const wrong of [{ subjectType: 'DEPARTMENT' }, { subjectId: '24' }, { contractVersion: 'LEGACY' }, { executionBackend: 'MOCK' }, { version: '0' }, { mappingVersion: '0' }, { subjectRef: '23' }, { operationId: '23' }]) test(`调额控制拒绝错误对象、版本或合同 ${JSON.stringify(wrong)}`, async () => {
  const a = api(() => ({ ...control, ...wrong }));
  expect((await rejected(a.getBudgetControl(scope))).status).toBe(409);
});
test('预览绑定原对象和 control 版本；共享 grant 字段不能误读为 control 字段', async () => {
  const preview = { previewId: operationId, action: 'BUDGET_ADJUST', targetId: 'USER:23', versions: { grant: '1', control: null }, expiresAt: '2030-01-01T00:00:00Z', warnings: [], blockedReasons: [] };
  expect(await api(() => preview).previewBudget(scope, { expectedVersion: '1' })).toEqual(preview);
  for (const wrong of [{ targetId: 'USER:24' }, { action: 'MODEL_ENABLE' }, { versions: { grant: '2', control: '1' } }, { expiresAt: 'invalid' }, { blockedReasons: null }])
    expect((await rejected(api(() => ({ ...preview, ...wrong })).previewBudget(scope, { expectedVersion: '1' }))).status).toBe(409);
  const a = api(() => control);
  for (const field of ['version', 'mappingVersion', 'subjectRef', 'subjectId', 'subjectType']) expect(a.sameBudgetControl(control, { ...control, [field]: 'changed' })).toBe(false);
});
test('受理回执必须匹配原命令、原操作、预算动作及完整业务对象', () => {
  const a = api(() => receipt);
  expect(a.budgetReceipt(scope, commandId, receipt, operationId)).toBe(true);
  for (const wrong of [{ commandId: operationId }, { operationId: '23' }, { kind: 'MODEL_REGISTER' }, { targetType: 'DEPARTMENT' }, { state: 'SUCCEEDED' }]) expect(a.budgetReceipt(scope, commandId, { ...receipt, ...wrong })).toBe(false);
  expect(a.budgetReceipt(scope, commandId, receipt, commandId)).toBe(false);
});
test('原操作查询拒绝其他预算对象、旧后端和缺失原命令编号', async () => {
  const value = { id: operationId, kind: 'BUDGET_ADJUST', targetId: '23', targetType: 'USER', executionBackend: 'LITELLM_DB_API', originCommandId: commandId, version: '2', state: 'RECOVERY_REQUIRED', allowedActions: ['RECONCILE'] };
  expect(await api(() => value).getBudgetOperation(scope, operationId)).toEqual(value);
  for (const wrong of [{ id: commandId }, { kind: 'MODEL_REGISTER' }, { targetId: '24' }, { targetType: 'DEPARTMENT' }, { executionBackend: 'LEGACY_PACKAGE' }, { originCommandId: null }, { allowedActions: null }])
    expect((await rejected(api(() => ({ ...value, ...wrong })).getBudgetOperation(scope, operationId))).status).toBe(409);
});
test('预算复用只查询命令状态机：500→404→错回执→原回执，始终没有重发入口', async () => {
  const exports = {} as { nativeSubjectCommand(options: object): { begin(): string | undefined; fail(id: string, error: unknown): void; check(): Promise<void>; reset(): void } };
  runInNewContext(compile('../../src/pages/admin/native-subjects/subjectCommand.ts'), { exports, require: () => ({ EnterpriseError: AccessError, errorText: (value: Error) => value.message }) });
  const accepted: unknown[] = [], queries: string[] = [];
  let attempt = 0, state = { pending: false, busy: false };
  const a = api(() => receipt);
  const command = exports.nativeSubjectCommand({ current: () => true, nextId: () => commandId, changed: (value: typeof state) => { state = value; }, denied: () => {}, accepted: (value: unknown) => accepted.push(value), valid: (id: string, value: unknown) => a.budgetReceipt(scope, id, value),
    query: async (id: string) => { queries.push(id); if (++attempt === 1) throw new AccessError('missing', 'NOT_FOUND', 404); return { commandId: id, result: attempt === 2 ? { ...receipt, targetType: 'DEPARTMENT' } : receipt }; } });
  expect(command.begin()).toBe(commandId); expect(command.begin()).toBeUndefined(); command.fail(commandId, new AccessError('unknown', 'UNKNOWN', 500));
  command.reset(); expect(command.begin()).toBeUndefined();
  await command.check(); expect(state.pending).toBe(true); await command.check(); expect(accepted).toEqual([]); await command.check();
  expect(queries).toEqual([commandId, commandId, commandId]); expect(accepted).toEqual([receipt]); expect('retry' in command).toBe(false);
});
test('旧纯 ID 回执只读查回原操作类型，不改历史且不接受同 ID 的另一类对象', async () => {
  const legacy = { ...receipt, targetType: undefined };
  const requests: any[] = [];
  const original = { id: operationId, kind: 'BUDGET_ADJUST', targetId: '23', targetType: 'USER',
    executionBackend: 'LITELLM_DB_API', originCommandId: commandId, version: '2', state: 'UNKNOWN', allowedActions: ['RECONCILE'] };
  const a = api(config => { requests.push(config); return original; });
  expect(await a.resolveBudgetReceipt(scope, commandId, legacy)).toEqual(receipt);
  expect(legacy.targetType).toBeUndefined();
  expect(await a.resolveBudgetReceipt(undefined, commandId, legacy)).toEqual(receipt);
  expect(requests.map(item => [item.method, item.url])).toEqual([['get', '/enterprise/ai/operations/' + operationId], ['get', '/enterprise/ai/operations/' + operationId]]);
  const wrong = api(() => ({ ...original, targetType: 'DEPARTMENT' }));
  const failure = await rejected(wrong.resolveBudgetReceipt(scope, commandId, legacy));
  expect(failure.code).toBe('BUDGET_RECEIPT_UNCONFIRMED');expect(failure.status).toBe(503);
  for (const response of [{ ...original, originCommandId: null }, null])
    expect((await rejected(api(() => response).resolveBudgetReceipt(scope, commandId, legacy))).status).toBe(503);
  const forbidden = api(() => { throw new AccessError('denied', 'ACCESS_DENIED', 403); });
  expect((await rejected(forbidden.resolveBudgetReceipt(scope, commandId, legacy))).status).toBe(403);
  requests.length = 0;
  expect(await a.resolveBudgetReceipt(scope, commandId, receipt)).toEqual(receipt);
  expect(await a.resolveBudgetReceipt(scope, commandId, { ...legacy, commandId: operationId })).toEqual({ ...legacy, commandId: operationId });
  expect(requests).toEqual([]);
});

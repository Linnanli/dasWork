import { nativeAmountModule } from './nativeAmountModule.js';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { DepartmentUsage } from '../../src/api/enterprise/departmentUsageTypes.js';
import type { UsageRange } from '../../src/api/enterprise/usageTypes.js';

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
const source = compile('../../src/api/enterprise/departmentUsage.ts'), usage = compile('../../src/api/enterprise/usage.ts');
class AccessError extends Error { constructor(message: string, readonly code: string, readonly status: number) { super(message); } }
const range = { startDate: '2026-10-01', endDate: '2026-10-22' };
function snapshot(): DepartmentUsage {
  const counters = { nativeCalls: '3', successfulCalls: '2', failedCalls: '1', inputTokens: '9007199254740992', outputTokens: '1', totalTokens: '9007199254740993', cacheReadInputTokens: '7', cacheCreationInputTokens: '2', rawSpend: '0.125' };
  return { contractVersion: 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1', snapshotId: '10000000-0000-0000-0000-000000000001', scope: { departmentId: '101', organizationVersion: '1' }, range,
    state: 'OBSERVED', nativeReference: { totals: counters, days: [{ nativeDate: '2026-10-22', counters: { ...counters } }], pages: 3, observedAt: '2026-10-22T00:00:00Z' },
    source: 'LITELLM_TAG_DAILY_ACTIVITY', dayBoundary: 'UNVERIFIED', currencyEvidence: 'UNVERIFIED', usagePresence: 'UNVERIFIED', completeness: 'UNCONFIRMED', paginationConsistency: 'UNCONFIRMED',
    historicalScope: 'ENTERPRISE_WIDE', diagnosticIsolation: 'SEPARATE_ORGANIZATION_MAPPING', asOf: '2026-10-22T00:00:00Z', reasonCodes: ['PAGINATION_NOT_ATOMIC'] };
}
function load(value: DepartmentUsage) {
  const requests: object[] = [], shared = {}, exports = {} as { getDepartmentUsage(id: string, range: UsageRange): Promise<DepartmentUsage> };
  const request = { EnterpriseError: AccessError, enterpriseRequest: async (config: object) => { requests.push(config); return value; } };
  runInNewContext(usage, { exports: shared, require: (id: string) => id.endsWith('/nativeAmount') ? nativeAmountModule : request });
  runInNewContext(source, { exports, require: (id: string) => id.endsWith('/nativeAmount') ? nativeAmountModule : id === './usage' ? shared : request });
  return { ...exports, requests };
}
async function denied(promise: Promise<unknown>, status: number) {
  const error = await Promise.resolve(promise).then(() => undefined, failure => failure);
  expect(error).toMatchObject({ status });
}
test('仅发送业务部门及日期，完整保留大 token 与缓存计数，不发送原生标识或分页覆盖', async () => {
  const value = snapshot(), api = load(value);
  expect(await api.getDepartmentUsage('101', { ...range, tags: 'foreign', page: 2 } as UsageRange)).toEqual(value);
  expect(api.requests).toEqual([{ url: '/enterprise/ai/usage/departments/101', method: 'get', params: range, headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1' } }]);
});
test('缺来源与不支持历史权限保持无数值状态，不接受伪造零或企业权限提升', async () => {
  const value = snapshot();Object.assign(value, { state: 'UNSUPPORTED', nativeReference: null, historicalScope: 'UNSUPPORTED', diagnosticIsolation: 'UNVERIFIED', reasonCodes: ['HISTORICAL_SCOPE_SOURCE_UNAVAILABLE'] });
  expect((await load(value).getDepartmentUsage('101', range)).nativeReference).toBeNull();
  value.historicalScope = 'ENTERPRISE_WIDE';await denied(load(value).getDepartmentUsage('101', range), 409);
  Object.assign(value, { state: 'UNKNOWN', reasonCodes: ['NATIVE_SOURCE_UNAVAILABLE'] });
  expect((await load(value).getDepartmentUsage('101', range)).state).toBe('UNKNOWN');
  value.nativeReference = snapshot().nativeReference;await denied(load(value).getDepartmentUsage('101', range), 409);
});
test('错部门、错日期、重复日、缓存漏项、分页超限和整数总计冲突均隐藏整份结果', async () => {
  const changes: ((value: DepartmentUsage) => void)[] = [
    value => { value.scope.departmentId = '102'; }, value => { value.range = { ...range, startDate: '2026-10-02' }; },
    value => { value.nativeReference!.days.push(value.nativeReference!.days[0]); },
    value => { value.nativeReference!.days[0].counters.cacheReadInputTokens = '-1'; },
    value => { value.nativeReference!.totals.cacheReadInputTokens = '8'; }, value => { value.nativeReference!.pages = 101; },
    value => { value.nativeReference!.days[0].nativeDate = '2026-09-30'; }, value => { value.nativeReference!.totals.rawSpend = 'NaN'; }
  ];
  for (const change of changes) { const value = snapshot();change(value);await denied(load(value).getDepartmentUsage('101', range), 409); }
});
test('无效业务 ID、伪造日期和过长日期范围在发送前拒绝', async () => {
  const api = load(snapshot());
  for (const id of ['dw-foreign', '101/other', '0']) await denied(api.getDepartmentUsage(id, range), 400);
  await denied(api.getDepartmentUsage('101', { ...range, endDate: '2026-02-30' }), 400);
  await denied(api.getDepartmentUsage('101', { startDate: '2026-09-01', endDate: '2026-10-22' }), 400);expect(api.requests).toEqual([]);
});

test('部门原生21位尾数通过只读校验且不新增金额总计绝对相等约束', async () => {
  const value = snapshot();value.nativeReference!.totals.rawSpend = '0.000060599999999999996';
  value.nativeReference!.days[0].counters.rawSpend = '0.0000606';
  expect((await load(value).getDepartmentUsage('101', range)).nativeReference!.totals.rawSpend).toBe('0.000060599999999999996');
});

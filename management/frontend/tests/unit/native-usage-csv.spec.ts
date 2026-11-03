import { nativeAmountModule } from './nativeAmountModule.js';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { UsageRange } from '../../src/api/enterprise/usageTypes.js';
import type { NativeUsageGrouping } from '../../src/api/enterprise/nativeUsageCsvTypes.js';

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
const source = compile('../../src/api/enterprise/nativeUsageCsv.ts'), usage = compile('../../src/api/enterprise/usage.ts');
class AccessError extends Error { constructor(message: string, readonly code: string, readonly status: number) { super(message); } }
const range = { startDate: '2026-10-01', endDate: '2026-10-22' };
function load(reply: unknown) {
  const requests: object[] = [], shared = {}, exports = {} as { exportNativeUsageCsv(range: UsageRange, group: NativeUsageGrouping): Promise<{ blob: Blob; filename: string }> };
  const request = { EnterpriseError: AccessError, enterpriseRequest: async (config: object) => { requests.push(config); return reply; } };
  runInNewContext(usage, { exports: shared, require: (id: string) => id.endsWith('/nativeAmount') ? nativeAmountModule : request });
  runInNewContext(source, { Blob, exports, require: (id: string) => id.endsWith('/nativeAmount') ? nativeAmountModule : id === './usage' ? shared : request });
  return { ...exports, requests };
}
async function refused(promise: Promise<unknown>, status: number) {
  const error = await Promise.resolve(promise).then(() => undefined, failure => failure);
  expect(error).toMatchObject({ status });
}
test('CSV 仅发已开放分组和业务日期，无 snapshot/HMAC/Key 或原生参数，原 Blob 不变', async () => {
  const blob = new Blob(['date,spend\r\n2026-10-22,12.500\r\n'], { type: 'text/csv;charset=utf-8' }), api = load(blob);
  const result = await api.exportNativeUsageCsv({ ...range, organization_ids: 'foreign', snapshot: {} } as UsageRange, 'daily_with_models');
  expect(result.blob).toBe(blob);expect(result.filename).toBe('organization-usage-2026-10-01-2026-10-22-daily_with_models.csv');
  expect(api.requests).toEqual([{ url: '/enterprise/ai/usage/exports', method: 'post', responseType: 'blob',
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_USAGE_V2' }, data: { contractVersion: 'LITELLM_NATIVE_USAGE_V2', ...range, grouping: 'daily_with_models' } }]);
});
test('Key/人员分组及错误日期在发送前拒绝', async () => {
  const api = load(new Blob(['fixture'], { type: 'text/csv' }));
  await refused(api.exportNativeUsageCsv(range, 'daily_with_keys' as NativeUsageGrouping), 400);
  await refused(api.exportNativeUsageCsv(range, 'daily_with_users' as NativeUsageGrouping), 400);
  await refused(api.exportNativeUsageCsv({ ...range, startDate: '2026-09-01' }, 'daily'), 400);
  expect(api.requests).toEqual([]);
});
test('错误 MIME、空文件及超过 4 MiB 均不触发下载', async () => {
  for (const blob of [new Blob(['error'], { type: 'application/json' }), new Blob([], { type: 'text/csv' }), new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: 'text/csv' })])
    await refused(load(blob).exportNativeUsageCsv(range, 'daily'), 502);
});
test('Blob 公共 JSON 错误可读且旧请求 401 不清除新会话', async () => {
  const requestSource = compile('../../src/api/enterprise/request.ts');
  let generation = 1, token = 'old', cleared = 0;
  let fail!: (error: object) => void;
  const axios = { create: () => ({ request: () => new Promise((_, reject) => { fail = reject; }) }), isAxiosError: () => true };
  const store = { getState: () => ({ generation, token, clearSession: () => { cleared++; } }) };
  const exports = {} as { enterpriseRequest(config: object): Promise<unknown> };
  runInNewContext(requestSource, { Blob, exports, require: (id: string) => id === 'axios' ? axios : id.includes('enterpriseStore') ? { useEnterpriseStore: store } : { appEnv: { baseApi: '/api' } } });
  const pending = exports.enterpriseRequest({ responseType: 'blob' }); generation = 2; token = 'new';
  fail({ response: { status: 401, data: new Blob([JSON.stringify({ code: 401, errorCode: 'SESSION_EXPIRED', message: '会话已过期' })], { type: 'application/json' }) } });
  const error = await Promise.resolve(pending).then(() => undefined, failure => failure);
  expect(error).toMatchObject({ code: 'SESSION_EXPIRED', status: 401, message: '会话已过期' });expect(cleared).toBe(0);
  const current = exports.enterpriseRequest({ responseType: 'blob' });
  fail({ response: { status: 401, data: new Blob(['<html>secret</html>'], { type: 'text/html' }) } });
  const currentError = await Promise.resolve(current).then(() => undefined, failure => failure);
  expect(currentError).toMatchObject({ status: 401 });expect(currentError.message).not.toContain('secret');expect(cleared).toBe(1);
});

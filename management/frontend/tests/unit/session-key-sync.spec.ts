import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

class AccessError extends Error { constructor(message: string, readonly code: string, readonly status?: number) { super(message); } }
const rejected = (value: Promise<unknown>) => Promise.resolve(value).then(() => undefined, error => error);
const valid = () => ({ contractVersion: 'LITELLM_SESSION_V1', schemaVersion: 'NATIVE_SESSION_KEY_SYNC_V1', subject: { type: 'USER', id: '23' },
  batchId: '11111111-1111-4111-8111-111111111111', sessions: 5, keyIdentityUnknown: 1, nativeReadbackMatched: 1,
  writeUnknown: 1, retryRequired: 1, pending: 1, effectivenessState: 'UNVERIFIED', failureCodes: ['NATIVE_KEY_UPDATE_REJECTED'], asOf: '2026-10-31T08:00:00Z' });
function api(response: (config: Record<string, unknown>) => unknown) {
  const exports = {} as { getSessionKeySync(type: string, id: string): Promise<unknown>; reconcileSessionKeySync(type: string, id: string): Promise<unknown> };
  const source = ts.transpileModule(readFileSync(new URL('../../src/api/enterprise/sessionKeySync.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  runInNewContext(source, { exports, require: () => ({ EnterpriseError: AccessError, enterpriseRequest: async (config: Record<string, unknown>) => response(config) }) });
  return exports;
}
test('会话授权核对只发送固定合同及空请求体，读取不会隐式写入', async () => {
  const requests: Record<string, unknown>[] = [];
  const a = api(config => { requests.push(config); return valid(); });
  await a.getSessionKeySync('USER', '23'); await a.reconcileSessionKeySync('USER', '23');
  expect(requests).toEqual([
    { url: '/enterprise/ai/grants/USER/23/session-sync', method: 'get', headers: { 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' } },
    { url: '/enterprise/ai/grants/USER/23/session-sync:reconcile', method: 'post', data: {}, headers: { 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1', 'Content-Type': 'application/json' } }
  ]);
});
for (const change of [{ contractVersion: 'LITELLM_NATIVE_V1' }, { subject: { type: 'USER', id: '24' } }, { schemaVersion: 'old' },
  { batchId: 'missing' }, { sessions: 4 }, { writeUnknown: -1 }, { pending: 0.5 }, { effectivenessState: 'EFFECTIVE' },
  { failureCodes: ['secret material'] }, { asOf: 'bad' }]) test(`拒绝错对象、错合同及不一致计数 ${JSON.stringify(change)}`, async () => {
  const failure = await rejected(api(() => ({ ...valid(), ...change })).getSessionKeySync('USER', '23'));
  expect(failure.code).toBe('SESSION_SYNC_CONTRACT_MISMATCH'); expect(failure.status).toBe(409);
});
test('丢响应和企业许可拒绝不会触发客户端自动重发或旧合同回退', async () => {
  let sends = 0;
  const a = api(() => { sends++; throw new AccessError('原写入结果未知', 'NATIVE_RESULT_UNKNOWN', 503); });
  expect((await rejected(a.reconcileSessionKeySync('USER', '23'))).code).toBe('NATIVE_RESULT_UNKNOWN');
  expect(sends).toBe(1);
});

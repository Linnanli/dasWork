import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { SaveNativeCredential } from '../../src/api/enterprise/aiTypes.js';

class Failure extends Error { constructor(message: string, readonly code: string, readonly status: number) { super(message); } }
const saved = () => ({ contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', providerId: '42',
  nativeCredentialName: 'dw-provider-42-managed', state: 'SAVED', acknowledgedAt: '2026-10-31T00:00:00Z' });
const current = () => ({ ...saved(), presence: 'PRESENT', fieldNames: ['api_key'], scope: 'WORKER_LOCAL',
  observedAt: '2026-10-31T00:00:00Z', submittedValueConfirmed: false });
const rejected = (value: Promise<unknown>): Promise<any> => Promise.resolve(value).then(() => { throw new Error('Expected rejection'); }, error => error);
const input: SaveNativeCredential = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', reason: '覆盖', apiKey: 'synthetic-only' };
function api(response: (request: Record<string, unknown>) => unknown) {
  const exports = {} as { saveAiNativeCredential(id: string, input: SaveNativeCredential): Promise<unknown>; getAiNativeCredential(id: string): Promise<unknown> };
  const compiled = ts.transpileModule(readFileSync(new URL('../../src/api/enterprise/ai.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  runInNewContext(compiled, { exports, require: () => ({ EnterpriseError: Failure, enterpriseRequest: async (request: Record<string, unknown>) => response(request) }) });
  return exports;
}
test('保存使用直接 PUT，无预登记/预览/版本；读取不发送秘密或恢复写入', async () => {
  const requests: Record<string, unknown>[] = [];
  const client = api(request => { requests.push(request); return request.method === 'put' ? saved() : current(); });
  await client.saveAiNativeCredential('42', input); const observed = await client.getAiNativeCredential('42');
  expect(requests).toEqual([
    { url: '/enterprise/ai/providers/42/credentials', method: 'put', data: JSON.stringify(input), headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1', 'Content-Type': 'application/json' } },
    { url: '/enterprise/ai/providers/42/credentials', method: 'get', headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' } }
  ]);
  expect(observed).not.toHaveProperty('state'); expect(observed).toHaveProperty('submittedValueConfirmed', false);
});
test('丢回执不重发；管理员主动再次保存可覆盖同一标识', async () => {
  let writes = 0;
  const client = api(() => { if (++writes === 1) throw new Failure('待确认', 'NATIVE_CREDENTIAL_SAVE_UNCONFIRMED', 503); return saved(); });
  expect((await rejected(client.saveAiNativeCredential('42', input))).code).toBe('NATIVE_CREDENTIAL_SAVE_UNCONFIRMED'); expect(writes).toBe(1);
  expect(await client.saveAiNativeCredential('42', input)).toHaveProperty('state', 'SAVED'); expect(writes).toBe(2);
});
for (const change of [{ providerId: '43' }, { contractVersion: 'old' }, { nativeCredentialName: 'dw-provider-43-managed' },
  { state: 'ACCEPTED' }, { acknowledgedAt: 'bad' }]) test(`拒绝不匹配的写回执 ${JSON.stringify(change)}`, async () => {
  expect((await rejected(api(() => ({ ...saved(), ...change })).saveAiNativeCredential('42', input))).code).toBe('NATIVE_CREDENTIAL_CONTRACT_MISMATCH');
});
for (const change of [{ submittedValueConfirmed: true }, { scope: 'ALL_WORKERS' }, { fieldNames: ['secret'] },
  { presence: 'UNKNOWN' }, { observedAt: null }]) test(`读取不能变成本次输入证明 ${JSON.stringify(change)}`, async () => {
  expect((await rejected(api(() => ({ ...current(), ...change })).getAiNativeCredential('42'))).code).toBe('NATIVE_CREDENTIAL_CONTRACT_MISMATCH');
});
test('回传只投影公开字段，不透传额外原生内容', async () => {
  const value = await api(() => ({ ...saved(), credential_values: { api_key: 'private' } })).saveAiNativeCredential('42', input);
  expect(value).not.toHaveProperty('credential_values');
});

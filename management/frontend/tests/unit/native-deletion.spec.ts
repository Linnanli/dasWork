import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type {
  DeleteNativeModel,
  DeleteNativeCredential,
  NativeModelDeletionView,
  NativeCredentialDeletionView
} from '../../src/api/enterprise/nativeDeletionTypes.js';
type Client = {
  deleteNativeModel(id: string, data: DeleteNativeModel): Promise<NativeModelDeletionView>;
  getNativeModelDeletion(id: string, commandId?: string): Promise<NativeModelDeletionView>;
  deleteNativeCredential(id: string, data: DeleteNativeCredential): Promise<NativeCredentialDeletionView>;
  getNativeCredentialDeletion(id: string, commandId?: string): Promise<NativeCredentialDeletionView>;
};
const rejected = (value: Promise<unknown>): Promise<any> =>
  Promise.resolve(value).then(
    () => {
      throw new Error('Expected rejection');
    },
    error => error
  );

class Failure extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number
  ) {
    super(message);
  }
}
const original = 'e52efb75-ea26-4a2c-999b-1d33941a32e7';
const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' } as const;
const model = () => ({
  ...contract,
  modelId: '90',
  modelVersion: '3',
  commandId: original,
  state: 'DELETED',
  visibility: 'NOT_VISIBLE',
  acknowledgedAt: '2026-11-01T00:00:00Z',
  observedAt: '2026-11-01T00:00:01Z',
  errorCode: null,
  scope: 'PROCESS_LOCAL'
});
const credential = () => {
  const { modelId: _, modelVersion: __, ...base } = model();
  return {
    ...base,
    providerId: '42',
    providerVersion: '4',
    credentialGeneration: '2',
    nativeCredentialName: 'dw-provider-42-managed',
    scope: 'WORKER_LOCAL',
    visibility: 'ABSENT',
    currentTarget: true
  };
};
const input: DeleteNativeModel = {
  ...contract,
  commandId: original,
  reason: '手动删除',
  expectedVersion: '2',
  confirmed: true
};
function api(response: (request: Record<string, any>) => unknown): Client {
  const exports = {};
  const compiled = ts.transpileModule(
    readFileSync(new URL('../../src/api/enterprise/nativeDeletion.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } }
  ).outputText;
  runInNewContext(compiled, {
    exports,
    require: () => ({
      EnterpriseError: Failure,
      enterpriseRequest: async (request: Record<string, any>) => response(request)
    })
  });
  return exports as Client;
}
test('精确业务资源 DELETE 与专用原结果 GET；查询不发送确认、秘密或通用命令', async () => {
  const requests: Record<string, any>[] = [];
  const client = api(request => {
    requests.push(request);
    return request.url.includes('/models/') ? model() : credential();
  });
  await client.deleteNativeModel('90', input);
  await client.getNativeModelDeletion('90', original);
  await client.deleteNativeCredential('42', { ...input, expectedCredentialGeneration: '1' });
  await client.getNativeCredentialDeletion('42');
  expect(requests.map(({ url, method, params, data, headers }) => ({ url, method, params, data, headers }))).toEqual([
    {
      url: '/enterprise/ai/models/90/configuration/deletion',
      method: 'delete',
      data: input,
      headers: { 'X-Daswork-AI-Contract': contract.contractVersion }
    },
    {
      url: '/enterprise/ai/models/90/configuration/deletion',
      method: 'get',
      params: { commandId: original },
      headers: { 'X-Daswork-AI-Contract': contract.contractVersion }
    },
    {
      url: '/enterprise/ai/providers/42/credentials/deletion',
      method: 'delete',
      data: { ...input, expectedCredentialGeneration: '1' },
      headers: { 'X-Daswork-AI-Contract': contract.contractVersion }
    },
    {
      url: '/enterprise/ai/providers/42/credentials/deletion',
      method: 'get',
      params: { commandId: undefined },
      headers: { 'X-Daswork-AI-Contract': contract.contractVersion }
    }
  ]);
});
test('丢失删除响应只抛未知，不重发；查无原命令也不改用通用查询', async () => {
  const writes: unknown[] = [];
  const client = api(request => {
    writes.push(request);
    throw new Failure('结果未知', 'UNKNOWN', request.method === 'delete' ? 503 : 404);
  });
  expect(await rejected(client.deleteNativeModel('90', input))).toMatchObject({ status: 503 });
  expect(await rejected(client.getNativeModelDeletion('90', original))).toMatchObject({ status: 404 });
  expect(writes).toHaveLength(2);
});
for (const change of [
  { modelId: '91' },
  { commandId: '7629651e-f7bb-44ad-9097-c0cbd56bd034' },
  { state: 'SUCCEEDED' },
  { contractVersion: 'legacy' },
  { modelVersion: '0' },
  { scope: 'ALL_WORKERS' },
  { visibility: 'PRESENT' },
  { acknowledgedAt: null },
  { observedAt: null },
  { observedAt: 'bad' },
  { observedAt: '2026-10-31T00:00:00Z' }
])
  test(`模型删除不接受错目标或虚假完成 ${JSON.stringify(change)}`, async () => {
    expect(await rejected(api(() => ({ ...model(), ...change })).getNativeModelDeletion('90', original))).toMatchObject(
      {
        code: 'NATIVE_DELETION_CONTRACT_MISMATCH'
      }
    );
  });
for (const change of [
  { providerId: '43' },
  { nativeCredentialName: 'dw-provider-43-managed' },
  { credentialGeneration: '-1' },
  { scope: 'PROCESS_LOCAL' },
  { currentTarget: undefined },
  { visibility: 'NOT_VISIBLE' }
])
  test(`凭据删除身份与当前代次可核对 ${JSON.stringify(change)}`, async () => {
    expect(
      await rejected(api(() => ({ ...credential(), ...change })).getNativeCredentialDeletion('42', original))
    ).toMatchObject({ code: 'NATIVE_DELETION_CONTRACT_MISMATCH' });
  });
test('未知、确定未发送与未请求不伪装成功；原命令查询不能接受未请求', async () => {
  for (const state of ['SENDING', 'UNKNOWN', 'FAILED']) {
    const value = { ...model(), state, acknowledgedAt: null, observedAt: null, visibility: 'NOT_CHECKED' };
    expect((await api(() => value).getNativeModelDeletion('90', original)).state).toBe(state);
  }
  const value = {
    ...credential(),
    commandId: null,
    state: 'NOT_REQUESTED',
    credentialGeneration: '0',
    acknowledgedAt: null,
    observedAt: null,
    visibility: 'NOT_CHECKED'
  };
  expect((await api(() => value).getNativeCredentialDeletion('42')).state).toBe('NOT_REQUESTED');
  expect(await rejected(api(() => value).getNativeCredentialDeletion('42', original))).toMatchObject({
    code: 'NATIVE_DELETION_CONTRACT_MISMATCH'
  });
});
test('额外原生运行内容不会透传页面，后续保存不改变原删除终态', async () => {
  const value = await api(() => ({
    ...credential(),
    currentTarget: false,
    apiKey: 'private',
    headers: { Authorization: 'private' }
  })).getNativeCredentialDeletion('42', original);
  expect(value.state).toBe('DELETED');
  expect(value.currentTarget).toBe(false);
  expect(value).not.toHaveProperty('apiKey');
  expect(value).not.toHaveProperty('headers');
});

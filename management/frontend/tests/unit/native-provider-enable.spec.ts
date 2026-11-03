import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { EnableNativeProvider } from '../../src/api/enterprise/aiTypes.js';

class AccessError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status?: number
  ) {
    super(message);
  }
}
const input: EnableNativeProvider = {
  contractVersion: 'LITELLM_NATIVE_V1',
  executionBackend: 'LITELLM_DB_API',
  commandId: '11111111-1111-4111-8111-111111111111',
  reason: '明确启用',
  expectedVersion: '1',
  modelId: '90',
  modelExpectedVersion: '3',
  configurationCommandId: '22222222-2222-4222-8222-222222222222'
};
const receipt = () => ({
  providerId: '42',
  commandId: input.commandId,
  providerVersion: '2',
  state: 'ENABLED',
  checkedModelId: '90',
  configurationCommandId: input.configurationCommandId
});
const rejected = (value: Promise<unknown>) =>
  value.then(
    () => undefined,
    error => error
  );
function api(response: (request: Record<string, any>) => unknown) {
  const exports = {} as { enableAiNativeProvider(id: string, data: EnableNativeProvider): Promise<unknown> };
  const source = ts.transpileModule(readFileSync(new URL('../../src/api/enterprise/ai.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }).outputText;
  runInNewContext(source, {
    exports,
    require: () => ({
      EnterpriseError: AccessError,
      enterpriseRequest: async (request: Record<string, any>) => response(request)
    })
  });
  return exports;
}
test('Provider 启用只提交显式对象和当前配置，不携带调用方价格证明或隐式模型激活', async () => {
  const requests: Record<string, any>[] = [];
  const value = await api(request => {
    requests.push(request);
    return receipt();
  }).enableAiNativeProvider('42', input);
  expect(value).toEqual(receipt());
  expect(requests).toEqual([
    {
      url: '/enterprise/ai/providers/42/enable',
      method: 'post',
      params: undefined,
      data: input,
      headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
    }
  ]);
});
test('错 Provider、原命令或所选配置的回执不能作为启用成功', async () => {
  for (const change of [
    { providerId: '43' },
    { commandId: 'other' },
    { checkedModelId: '91' },
    { configurationCommandId: 'other' },
    { state: 'DISABLED' },
    { providerVersion: '0' }
  ]) {
    expect(await rejected(api(() => ({ ...receipt(), ...change })).enableAiNativeProvider('42', input))).toMatchObject({
      code: 'NATIVE_PROVIDER_ENABLE_CONTRACT_MISMATCH',
      status: 503
    });
  }
});
test('启用响应丢失只保留未知结果，不自动重发', async () => {
  let sends = 0;
  expect(
    await rejected(
      api(() => {
        sends++;
        throw new AccessError('原结果未知', 'NATIVE_RESULT_UNKNOWN', 503);
      }).enableAiNativeProvider('42', input)
    )
  ).toMatchObject({ code: 'NATIVE_RESULT_UNKNOWN' });
  expect(sends).toBe(1);
});

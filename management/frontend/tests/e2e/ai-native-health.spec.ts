import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';

test.skip(
  process.env.MANAGEMENT_NATIVE_HEALTH !== 'true',
  'Requires explicit pinned policy runtime and local HTTPS synthetic provider'
);

test('当前基础检查贯通页面和原生健康接口，查询重放零补发，配置与凭据覆盖使原结果失效', async ({
  page,
  admin,
  deployment
}, testInfo) => {
  test.setTimeout(180_000);
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  const native = async (method: string, path: string, body?: object, expected = 200, token = admin.token) => {
    const response = await fetch(deployment.baseURL + '/api/enterprise/ai' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
        ...(token ? { Authorization: 'Bearer ' + token } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000)
    });
    expect(response.status, method + ' ' + path).toBe(expected);
    const payload = await response.json();
    return expected === 200 ? payload.data : payload;
  };
  const provider = await admin.post('/enterprise/ai/providers', {
    commandId: randomUUID(),
    reason: '本地健康联验',
    name: '健康检查来源',
    protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
    endpoint: 'https://api.provider.test/v1'
  });
  const credential = { ...contract, reason: '本地合成凭据', apiKey: 'native-price-fixture' };
  await native('PUT', '/providers/' + provider.id + '/credentials', credential);
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '健康联验',
    alias: 'health-' + randomUUID().slice(0, 8),
    displayName: '基础检查模型'
  });
  const path = '/models/' + model.id + '/configuration';
  let saved: any;
  const save = async (upstreamModel: string) => {
    saved = await native('PUT', path, {
      ...contract,
      commandId: randomUUID(),
      reason: '本地配置修改',
      expectedVersion: saved?.modelVersion ?? model.version,
      mapping: {
        providerId: provider.id,
        providerConfigVersion: '1',
        upstreamModel,
        inputTypes: ['TEXT'],
        requiredCapabilities: []
      },
      pricing: {
        currency: 'CNY',
        changes: {
          input_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '0' },
          output_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '0' }
        }
      },
      priceSource: '合成报价，不证明供应商人民币费用'
    });
    expect(saved.state).toBe('SAVED');
  };
  await save('health-healthy');
  await native('GET', path + '/health', undefined, 401, '');
  await native('POST', path + '/health', { ...contract }, 401, '');
  expect((await native('GET', path + '/health')).state).toBe('NOT_CHECKED');
  let posts = 0;
  let original: any;
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith(path + '/health')) {
      posts++;
      original = request.postDataJSON();
    }
  });
  const calls = async () => {
    const logs = await deployment.compose(['logs', '--no-color', 'litellm']);
    return {
      healthy: (logs.match(/DASWORK_SYNTHETIC_USAGE_MODEL "health-healthy"/g) ?? []).length,
      failed: (logs.match(/DASWORK_SYNTHETIC_USAGE_MODEL "health-reject"/g) ?? []).length
    };
  };
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  const card = page.getByTestId('native-model-health');
  await expect(card.getByText('尚未检查', { exact: true })).toBeVisible();
  expect(posts).toBe(0);
  expect(await calls()).toEqual({ healthy: 0, failed: 0 });
  const probe = async (state: string) => {
    await card.getByLabel('检查原因').fill('本次明确提交基础检查');
    await card.getByRole('button', { name: '检查当前端点', exact: true }).click();
    await expect(card.getByText(state, { exact: true })).toBeVisible({ timeout: 60_000 });
  };
  await probe('当前端点基础检查通过');
  expect(posts).toBe(1);
  expect(await calls()).toEqual({ healthy: 1, failed: 0 });
  for (let index = 0; index < 2; index++) {
    await card.getByRole('button', { name: /查询基础检查结果$/ }).click();
    await expect(card.getByText('当前端点基础检查通过', { exact: true })).toBeVisible();
  }
  expect((await native('POST', path + '/health', original)).state).toBe('PASSED');
  const qualification = await native('GET', path + '/qualification');
  expect(qualification.state).toBe('BLOCKED');
  expect(qualification.healthState).toBe('PASSED');
  expect(qualification.blockedReasons).toContain('PROVIDER_NOT_ENABLED');
  await native('GET', path + '/qualification?checkId=caller', undefined, 400);
  await native('GET', path + '/qualification', undefined, 401, '');
  const qualificationCard = page.getByTestId('native-current-qualification');
  await qualificationCard.getByRole('button', { name: /查询当前配置资格$/ }).click();
  await expect(qualificationCard.getByText('当前配置条件尚未满足', { exact: true })).toBeVisible();
  await expect(qualificationCard.getByText(/PROVIDER_NOT_ENABLED/)).toBeVisible();
  await native('GET', path + '/health?model_id=caller', undefined, 400);
  expect(await calls()).toEqual({ healthy: 1, failed: 0 });
  await save('health-reject');
  expect((await native('GET', path + '/health')).state).toBe('SUPERSEDED');
  await page.reload();
  await expect(card.getByText('配置或凭据已变化，原检查不再适用', { exact: true })).toBeVisible();
  await probe('当前端点基础检查失败');
  expect(await calls()).toEqual({ healthy: 1, failed: 1 });
  await save('health-healthy');
  await page.reload();
  await probe('当前端点基础检查通过');
  expect(await calls()).toEqual({ healthy: 2, failed: 1 });
  await native('PUT', '/providers/' + provider.id + '/credentials', credential);
  expect((await native('GET', path + '/health')).state).toBe('SUPERSEDED');
  await card.getByRole('button', { name: /查询基础检查结果$/ }).click();
  await expect(card.getByText('配置或凭据已变化，原检查不再适用', { exact: true })).toBeVisible();
  expect(await calls()).toEqual({ healthy: 2, failed: 1 });
  expect(posts).toBe(3);
  const detail = await admin.get('/enterprise/ai/models/' + model.id);
  expect(detail.enabled).toBe(false);
  const routeStatuses = JSON.parse(await deployment.compose(['exec', '-T', 'litellm', 'python', '-c', `
import http.client, json, ssl

context = ssl.create_default_context(cafile="/test-native/ca.crt")
statuses = {}
for path in ("/responses", "/v1/responses"):
    connection = http.client.HTTPSConnection("localhost", 4000, context=context, timeout=5)
    try:
        connection.request("POST", path, b"{}", {"Content-Type": "application/json"})
        response = connection.getresponse()
        statuses[path] = response.status
        response.read()
    finally:
        connection.close()
print(json.dumps(statuses))
`]));
  expect(routeStatuses).toEqual({ '/responses': 401, '/v1/responses': 401 });
  expect(await calls()).toEqual({ healthy: 2, failed: 1 });
  await writeFile(
    testInfo.outputPath('native-health-proof.json'),
    JSON.stringify(
      {
        formalAcceptance: false,
        paidSupplierCalls: 0,
        syntheticNativeProbes: 3,
        originalCommandReplayProbes: 0,
        states: ['PASSED', 'FAILED', 'PASSED'],
        credentialOverwriteInvalidates: true,
        modelEnabled: false,
        currentQualificationCurrencyUnverified: true,
        qualificationReadProbes: 0,
        unauthenticatedResponsesStatuses: routeStatuses,
        imageId: process.env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID
      },
      null,
      2
    )
  );
});

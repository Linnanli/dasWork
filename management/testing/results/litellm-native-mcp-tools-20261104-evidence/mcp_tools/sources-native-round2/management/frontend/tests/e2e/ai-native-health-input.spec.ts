import { randomUUID } from 'node:crypto';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('显式检查响应夹具：查询失败隐藏旧通过，未知提交只查询原命令且不自动补发', async ({ page, admin }) => {
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '检查交互夹具',
    alias: 'health-input-' + randomUUID().slice(0, 8),
    displayName: '检查交互模型'
  });
  const configuration = randomUUID();
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  const base = {
    ...contract,
    modelId: model.id,
    commandId: randomUUID(),
    configurationCommandId: configuration,
    state: 'PASSED',
    current: true,
    observedAt: '2026-10-31T00:00:00Z',
    errorCode: null,
    scope: 'MANAGEMENT_CHANNEL_ENDPOINT_CHECK'
  };
  const path = '/api/enterprise/ai/models/' + model.id + '/configuration';
  await page.route('**' + path, route =>
    route.fulfill({
      json: {
        code: 200,
        data: {
          ...contract,
          modelId: model.id,
          modelVersion: model.version,
          commandId: configuration,
          mappingRevision: '1',
          state: 'SAVED',
          current: true,
          readState: 'MATCHED',
          observedAt: base.observedAt,
          overrides: {},
          priceSource: '合成夹具',
          errorCode: null
        }
      }
    })
  );
  let state = 'PASSED',
    posts = 0,
    reads = 0;
  let original: any;
  await page.route('**' + path + '/health*', async route => {
    const request = route.request();
    expect(request.headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    if (request.method() === 'POST') {
      posts++;
      original = request.postDataJSON();
      expect(Object.keys(original).sort()).toEqual([
        'commandId',
        'configurationCommandId',
        'contractVersion',
        'executionBackend',
        'expectedVersion',
        'reason'
      ]);
      expect(original.configurationCommandId).toBe(configuration);
      expect(original.expectedVersion).toBe(model.version);
      await route.fulfill({ status: 503, json: { code: 503, errorCode: 'TEST_LOST_REPLY', msg: '本次合成丢响应' } });
    } else {
      reads++;
      if (state === 'HTTP_FAILURE')
        await route.fulfill({
          status: 503,
          json: { code: 503, errorCode: 'TEST_READ_FAILURE', msg: '本次合成查询失败' }
        });
      else
        await route.fulfill({
          json: {
            code: 200,
            data: {
              ...base,
              state,
              current: state !== 'SUPERSEDED',
              commandId: original?.commandId ?? base.commandId,
              observedAt: state === 'PASSED' ? base.observedAt : null
            }
          }
        });
    }
  });
  await page.route('**/api/enterprise/commands/*', route => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({
      json: {
        code: 200,
        data: { commandId: original.commandId, result: { ...base, commandId: original.commandId, state: 'SENDING' } }
      }
    });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  const card = page.getByTestId('native-model-health');
  await expect(card.getByText('当前端点基础检查通过', { exact: true })).toBeVisible();
  expect(posts).toBe(0);
  const query = card.getByRole('button', { name: /查询基础检查结果$/ });
  for (const [next, label] of [
    ['HTTP_FAILURE', '本次查询失败，旧检查结果已隐藏。'],
    ['SUPERSEDED', '配置或凭据已变化，原检查不再适用'],
    ['FAILED', '当前端点基础检查失败'],
    ['UNVERIFIED', '原检查结果无法确认'],
    ['SENDING', '原检查发送结果尚未确认']
  ]) {
    state = next;
    const before = reads;
    await expect(query).toHaveAttribute('aria-busy', 'false');
    await query.click();
    await expect.poll(() => reads).toBeGreaterThan(before);
    await expect(card.getByText(label, { exact: true })).toBeVisible();
    await expect(card.getByText('当前端点基础检查通过', { exact: true })).toHaveCount(0);
  }
  await expect(card.getByLabel('检查原因')).toHaveAttribute('maxlength', '500');
  await card.getByLabel('检查原因').fill('未知交互测试');
  await card.getByRole('button', { name: /检查当前端点$/ }).click();
  await expect(card.getByText('本次合成丢响应', { exact: true })).toBeVisible();
  expect(posts).toBe(1);
  await expect(card.getByRole('button', { name: /检查当前端点$/ })).toBeDisabled();
  await card.getByRole('button', { name: '查询原操作结果', exact: true }).click();
  await expect(card.getByText('原检查发送结果尚未确认', { exact: true })).toBeVisible();
  expect(posts).toBe(1);
});

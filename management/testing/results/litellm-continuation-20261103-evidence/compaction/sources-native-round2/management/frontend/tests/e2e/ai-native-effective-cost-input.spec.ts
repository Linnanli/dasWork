import { randomUUID } from 'node:crypto';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('显式费用响应夹具：保留十进制及高级块，读取失败和配置变化均隐藏旧采样', async ({ page, admin }) => {
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '费用展示夹具',
    alias: 'cost-ui-' + randomUUID().slice(0, 8),
    displayName: '费用显示模型'
  });
  const base = {
    contractVersion: 'LITELLM_NATIVE_V1',
    executionBackend: 'LITELLM_DB_API',
    modelId: model.id,
    commandId: randomUUID(),
    mappingRevision: '1',
    observedAt: '2026-10-31T00:00:00Z',
    currencyEvidence: 'UNVERIFIED',
    scope: 'MANAGEMENT_CHANNEL_SAMPLE',
    state: 'AVAILABLE',
    errorCode: null,
    pricing: {
      input_cost_per_token: '0.000002000000000001',
      output_cost_per_token: '0',
      cache_read_input_token_cost: '0.0000001',
      tiered_pricing: [{ range: ['0', '128000'], input_cost_per_token: '0.000003000000000001' }]
    },
    sources: {
      input_cost_per_token: 'EXPLICIT_OVERRIDE',
      output_cost_per_token: 'EXPLICIT_OVERRIDE',
      cache_read_input_token_cost: 'NATIVE_FALLBACK',
      tiered_pricing: 'EXPLICIT_OVERRIDE'
    }
  };
  let state = 'AVAILABLE';
  let reads = 0;
  await page.route('**/api/enterprise/ai/models/' + model.id + '/configuration/effective-cost', async route => {
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    reads++;
    if (state === 'HTTP_FAILURE')
      await route.fulfill({
        status: 503,
        json: { code: 503, errorCode: 'NATIVE_MANAGEMENT_UNAVAILABLE', message: '测试读取失败' }
      });
    else
      await route.fulfill({
        json: {
          code: 200,
          data:
            state === 'AVAILABLE'
              ? base
              : { ...base, state, pricing: {}, sources: {}, observedAt: null, errorCode: 'MODEL_CONFIGURATION_CHANGED' }
        }
      });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  const card = page.getByTestId('native-effective-cost');
  await expect(card.getByText('0.000002000000000001', { exact: true })).toBeVisible();
  await expect(card.getByText(/0.000003000000000001/)).toBeVisible();
  await expect(
    card
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: '输出', exact: true }) })
      .getByRole('cell', { name: '0', exact: true })
  ).toBeVisible();
  await expect(card.getByText('未提供（不能按零价）', { exact: true }).first()).toBeVisible();
  await expect(card.getByText('原生回退', { exact: true })).toBeVisible();
  expect(await card.innerText()).not.toContain('¥');
  for (const next of ['HTTP_FAILURE', 'AVAILABLE', 'SUPERSEDED', 'AVAILABLE', 'UNAVAILABLE']) {
    state = next;
    const previous = reads;
    const refresh = card.getByRole('button', { name: '重新读取当前费用', exact: true });
    await expect(refresh).toHaveAttribute('aria-busy', 'false');
    await refresh.click({ timeout: 10_000 });
    await expect.poll(() => reads).toBeGreaterThan(previous);
    if (next === 'AVAILABLE') await expect(card.getByText('0.000002000000000001', { exact: true })).toBeVisible();
    else await expect(card.getByText('0.000002000000000001', { exact: true })).toHaveCount(0);
    if (next === 'HTTP_FAILURE')
      await expect(card.getByText('本次读取失败，旧采样已隐藏。', { exact: true })).toBeVisible();
    if (next === 'SUPERSEDED') await expect(card.getByText(/配置或供应商关联已变化/)).toBeVisible();
  }
});

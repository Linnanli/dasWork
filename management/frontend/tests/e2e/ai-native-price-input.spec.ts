import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { NativeRevisionView, OperationView } from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const contract = 'LITELLM_NATIVE_V1';
const mutation = (values: object) => ({ commandId: randomUUID(), reason: '原生价格输入页面测试', ...values });
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
async function open(page: Page, modelId: string): Promise<Locator> {
  await page.goto('/admin/models?modelId=' + modelId);
  await page.getByRole('tab', { name: 'LiteLLM 价格', exact: true }).click();
  await page.getByRole('button', { name: '登记 LiteLLM 价格候选', exact: true }).click();
  return page.getByRole('dialog', { name: '登记 LiteLLM 价格候选', exact: true });
}

test('原生价格输入使用真实空映射来源，无原生映射时不创建候选或操作', async ({ page, admin, deployment }) => {
  const model = await admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'price-' + randomUUID().slice(0, 8), displayName: '原生空价格来源' })
  );
  await loginPage(page, 'test.admin');
  const response = page.waitForResponse(
    r =>
      r.url().includes('/models/' + model.id + '/revisions') &&
      r.request().headers()['x-daswork-ai-contract'] === contract
  );
  const dialog = await open(page, model.id);
  expect((await response).status()).toBe(200);
  await expect(dialog.getByText('本页没有可登记价格的原生映射', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '保存价格并受理注册', exact: true })).toBeDisabled();
  await expect(dialog.getByLabel('声明币种', { exact: true })).toHaveValue('CNY');
  await expect(dialog.getByLabel('声明币种', { exact: true })).toHaveAttribute('readonly', '');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_model_intent')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  expect(
    await deployment.sql("select count(*) from enterprise_command where command_type='AI_NATIVE_MODEL_PRICE_CREATE'")
  ).toBe('0');
});

for (const offPeak of [false, true]) {
  test(`响应夹具：${offPeak ? '分时' : '固定'}价格保留原文，409 重读及未知结果恢复保持原内容`, async ({
    page,
    admin,
    deployment
  }) => {
    const model = await admin.post(
      '/enterprise/ai/models',
      mutation({ alias: 'price-' + randomUUID().slice(0, 8), displayName: '原生价格响应夹具' })
    );
    const at = '2026-10-16T00:00:00Z',
      operationId = randomUUID();
    const mapping: NativeRevisionView = {
      contractVersion: contract,
      executionBackend: 'LITELLM_DB_API',
      modelId: model.id,
      revision: '201',
      providerId: '901',
      providerConfigVersion: '2',
      credentialVersion: '903',
      upstreamModel: 'synthetic-native',
      upstreamVersionOrAlias: 'fixture-1',
      inputTypes: ['TEXT'],
      contextTokens: 8192,
      maxOutputTokens: 128,
      requiredCapabilities: [],
      configDigest: 'a'.repeat(64),
      missingFields: [],
      retiredAt: null,
      credentialSourceState: 'ACKNOWLEDGED_ADOPTION_UNVERIFIED'
    };
    const mappings = [
      mapping,
      { ...mapping, revision: '202', missingFields: ['maxOutputTokens'] },
      { ...mapping, revision: '203', credentialSourceState: 'CLOSED' as const }
    ];
    const operation: OperationView = {
      id: operationId,
      executionBackend: 'LITELLM_DB_API',
      originCommandId: operationId,
      kind: 'MODEL_REGISTER',
      targetId: model.id,
      version: '1',
      state: 'ACCEPTED',
      phase: 'APPLYING_NATIVE',
      desiredRevision: '201',
      previousRevision: null,
      result: null,
      error: null,
      cleanupState: 'NOT_REQUIRED',
      updatedAt: at,
      retryAfterSeconds: 10,
      allowedActions: []
    };
    let currentVersion = '1',
      queries = 0,
      legacyWrites = 0;
    const bodies: Array<Record<string, unknown>> = [];
    await page.route(new RegExp('/api/enterprise/ai/models/' + model.id + '(?:\\?.*)?$'), route =>
      route.fulfill({ json: { code: 200, data: { ...model, version: currentVersion } } })
    );
    await page.route('**/api/enterprise/ai/models/' + model.id + '/revisions*', route => {
      if (route.request().headers()['x-daswork-ai-contract'] !== contract) return route.continue();
      expect(route.request().method()).toBe('GET');
      return route.fulfill({
        json: { code: 200, data: { items: mappings, total: 3, page: 1, pageSize: 20, asOf: at } }
      });
    });
    await page.route('**/api/enterprise/ai/models/' + model.id + '/prices*', async route => {
      const request = route.request();
      if (request.headers()['x-daswork-ai-contract'] !== contract) {
        if (request.method() !== 'GET') legacyWrites++;
        return route.continue();
      }
      if (request.method() === 'GET')
        return route.fulfill({ json: { code: 200, data: { items: [], total: 0, page: 1, pageSize: 20, asOf: at } } });
      expect(request.method()).toBe('POST');
      const body = request.postDataJSON() as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        currentVersion = '2';
        return route.fulfill({ status: 409, json: { code: 409, message: '价格模型版本已经变化' } });
      }
      if (bodies.length === 2) return route.fulfill({ status: 503, json: { code: 503, message: '价格受理结果未知' } });
      currentVersion = '3';
      return route.fulfill({
        status: 202,
        json: {
          code: 200,
          data: {
            commandId: body.commandId,
            operationId,
            kind: 'MODEL_REGISTER',
            targetId: model.id,
            state: 'ACCEPTED',
            acceptedAt: at,
            pollAfterSeconds: 2
          }
        }
      });
    });
    await page.route('**/api/enterprise/commands/*', route => {
      queries++;
      expect(route.request().method()).toBe('GET');
      expect(route.request().url().endsWith(String(bodies[1].commandId))).toBe(true);
      return route.fulfill({ status: 404, json: { code: 404, message: '尚未查到原价格命令' } });
    });
    await page.route('**/api/enterprise/ai/operations/' + operationId, route =>
      route.fulfill({ json: { code: 200, data: operation } })
    );
    await loginPage(page, 'test.admin');
    const dialog = await open(page, model.id);
    await dialog.getByLabel('固定原生映射版本', { exact: true }).click();
    await expect(page.locator('.ant-select-item-option-disabled').filter({ hasText: '映射 202' })).toBeVisible();
    await expect(page.locator('.ant-select-item-option-disabled').filter({ hasText: '映射 203' })).toBeVisible();
    await page.getByRole('option', { name: '映射 201', exact: true }).click();
    await dialog.getByLabel('输入 token成本（CNY / token）', { exact: true }).fill('0.000000123456789123');
    await dialog.getByLabel('输出 token成本（CNY / token）', { exact: true }).fill('0.000002000000000000');
    // Missing cache cost must not silently become zero or reach the write route.
    await dialog.getByRole('button', { name: '保存价格并受理注册', exact: true }).click();
    await expect(dialog.locator('.ant-form-item-explain-error').first()).toBeVisible();
    expect(bodies).toHaveLength(0);
    await dialog.getByLabel('缓存读取 token成本（CNY / token）', { exact: true }).fill('0.000');
    await dialog.getByLabel('成本目录标识', { exact: true }).fill('synthetic-catalog');
    await dialog.getByLabel('成本目录版本', { exact: true }).fill('fixture-1');
    await dialog.getByLabel('成本目录内容摘要（SHA256）', { exact: true }).fill('b'.repeat(64));
    await dialog.getByLabel('成本及分时窗口的共同依据标题', { exact: true }).fill('合成价格依据');
    await dialog.getByLabel('冻结的价格依据原文', { exact: true }).fill('仅用于页面合同测试，不证明真实人民币计价。');
    await dialog.getByLabel('价格依据链接', { exact: true }).fill('https://offline-contract.invalid/pricing');
    await dialog.getByLabel('依据采集时间（UTC）', { exact: true }).fill(at);
    await dialog.getByLabel('最早可激活时间（UTC）', { exact: true }).fill(at);
    await dialog.getByLabel('原因', { exact: true }).fill('价格原命令恢复夹具');
    if (offPeak) {
      await dialog.getByRole('checkbox', { name: '登记分时价格', exact: true }).check();
      await expect(dialog.getByText(/不会自动推断节假日或调休/)).toBeVisible();
      await dialog.getByLabel('分时星期和日期的时区', { exact: true }).click();
      await page.getByRole('option', { name: '北京时间（Asia/Shanghai）', exact: true }).click();
      await dialog.getByLabel('分时输入 token成本（CNY / token）', { exact: true }).fill('0.000000000000000001');
      await dialog.getByLabel('分时输出 token成本（CNY / token）', { exact: true }).fill('0.000001000000000000');
      await dialog.getByLabel('分时缓存读取 token成本（CNY / token）', { exact: true }).fill('0.000000020');
      await dialog.getByRole('button', { name: '添加分时窗口', exact: true }).click();
      await dialog.getByRole('button', { name: '保存价格并受理注册', exact: true }).click();
      await expect(dialog.locator('.ant-form-item-explain-error').first()).toBeVisible();
      expect(bodies).toHaveLength(0);
      const hours = dialog.getByLabel('分时窗口 1 的 UTC 时段', { exact: true });
      await hours.fill('00:00-06:00');
      await hours.press('Enter');
      await hours.press('Escape');
      await dialog.getByLabel('分时窗口 1 的星期', { exact: true }).click();
      await page.getByRole('option', { name: '周一（1）', exact: true }).click();
      await page.getByRole('option', { name: '周日（7）', exact: true }).click();
      await dialog.getByLabel('分时窗口 1 的星期', { exact: true }).press('Escape');
      const dates = dialog.getByLabel('全天使用分时价格的日期', { exact: true });
      await dates.fill('2026-02-30');
      await dates.press('Enter');
      await dates.press('Escape');
      await dialog.getByRole('button', { name: '保存价格并受理注册', exact: true }).click();
      await expect(dialog.getByText('请填写有效的 YYYY-MM-DD 日期，最多 366 个', { exact: true })).toBeVisible();
      expect(bodies).toHaveLength(0);
      await dialog.locator('.ant-select-selection-item').filter({ hasText: '2026-02-30' })
        .locator('.ant-select-selection-item-remove').click();
      await dates.fill('2026-10-01');
      await dates.press('Enter');
      await dates.press('Escape');
    }

    // An explicitly declared zero requires its own explanation.
    await dialog.getByRole('button', { name: '保存价格并受理注册', exact: true }).click();
    await expect(dialog.getByLabel('缓存读取 token零价依据', { exact: true })).toBeVisible();
    await expect(dialog.getByText('请填写零价依据', { exact: true })).toBeVisible();
    expect(bodies).toHaveLength(0);
    await dialog.getByLabel('缓存读取 token零价依据', { exact: true }).fill('合成来源声明免费，实际费用仍待核验');
    await dialog.getByRole('button', { name: '保存价格并受理注册', exact: true }).click();
    await expect(dialog.getByText('价格模型版本已经变化', { exact: true }).first()).toBeVisible();
    await dialog.getByRole('button', { name: '读取当前模型后重新确认价格', exact: true }).click();
    await expect(dialog.getByText(/已读取模型版本 2/)).toBeVisible();
    await expect(dialog.getByLabel('输入 token成本（CNY / token）', { exact: true })).toHaveValue(
      '0.000000123456789123'
    );
    expect(bodies).toHaveLength(1);
    const saveAfterReread = dialog.getByRole('button', { name: /保存价格并受理注册$/ });
    await expect(saveAfterReread).toBeEnabled();
    await saveAfterReread.click();
    await expect.poll(() => bodies.length).toBe(2);
    await expect(dialog.getByLabel('冻结的价格依据原文', { exact: true })).toBeDisabled();
    await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
    await dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp('operationId=' + operationId));
    await expect(page.getByText('已受理', { exact: true })).toBeVisible();
    await expect(page.getByText('尚未确认', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('已完成', { exact: true })).toHaveCount(0);
    expect(bodies).toHaveLength(3);
    expect(bodies[0].expectedVersion).toBe('1');
    expect(bodies[1]).toEqual({
      contractVersion: contract,
      executionBackend: 'LITELLM_DB_API',
      commandId: expect.any(String),
      reason: '价格原命令恢复夹具',
      expectedVersion: '2',
      modelRevision: '201',
      currency: 'CNY',
      costCatalogId: 'synthetic-catalog',
      costCatalogVersion: 'fixture-1',
      costCatalogDigest: 'b'.repeat(64),
      fields: [
        {
          name: 'input_cost_per_token',
          unit: 'CNY_PER_TOKEN',
          amount: '0.000000123456789123',
          sourceIndex: 0,
          zeroPriceReason: null
        },
        {
          name: 'output_cost_per_token',
          unit: 'CNY_PER_TOKEN',
          amount: '0.000002000000000000',
          sourceIndex: 0,
          zeroPriceReason: null
        },
        {
          name: 'cache_read_input_token_cost',
          unit: 'CNY_PER_TOKEN',
          amount: '0.000',
          sourceIndex: 0,
          zeroPriceReason: '合成来源声明免费，实际费用仍待核验'
        }
      ],
      sourceRefs: [
        {
          title: '合成价格依据',
          text: '仅用于页面合同测试，不证明真实人民币计价。',
          sourceUrl: 'https://offline-contract.invalid/pricing',
          capturedAt: at
        }
      ],
      effectiveAt: at,
      ...(offPeak
        ? {
            offPeakPricing: {
              weekdayTimezone: 'Asia/Shanghai',
              offPeakDates: ['2026-10-01'],
              fields: [
                {
                  name: 'input_cost_per_token',
                  unit: 'CNY_PER_TOKEN',
                  amount: '0.000000000000000001',
                  sourceIndex: 0,
                  zeroPriceReason: null
                },
                {
                  name: 'output_cost_per_token',
                  unit: 'CNY_PER_TOKEN',
                  amount: '0.000001000000000000',
                  sourceIndex: 0,
                  zeroPriceReason: null
                },
                {
                  name: 'cache_read_input_token_cost',
                  unit: 'CNY_PER_TOKEN',
                  amount: '0.000000020',
                  sourceIndex: 0,
                  zeroPriceReason: null
                }
              ],
              windows: [{ hoursUtc: ['00:00-06:00'], weekdays: [1, 7] }],
              sourceIndex: 0
            }
          }
        : {})
    });
    expect(bodies[0].commandId).not.toBe(bodies[1].commandId);
    expect(bodies[2]).toEqual(bodies[1]);
    expect(legacyWrites).toBe(0);
    expect(queries).toBe(1);
    // Substituted transport responses cannot prove a real native price/registration write.
    expect(await deployment.sql('select count(*) from enterprise_ai_native_model_intent')).toBe('0');
    expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  });
}

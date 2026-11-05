import { randomUUID } from 'node:crypto';
import type { NativePriceView, NativeRevisionView } from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const nativeHeader = 'LITELLM_NATIVE_V1';
const mutation = (fields: object) => ({ commandId: randomUUID(), reason: '原生目录页面验收', ...fields });

test('LiteLLM 模型和价格页使用真实独立空查询，仅展示原生查询入口', async ({ page, admin, deployment }) => {
  const model = await admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'native-' + randomUUID().slice(0, 8), displayName: '原生只读模型' })
  );
  await loginPage(page, 'test.admin');
  const firstMapping = page.waitForResponse(r => r.url().includes('/models/' + model.id + '/revisions') && r.request().headers()['x-daswork-ai-contract'] === nativeHeader);
  await page.goto('/admin/models?modelId=' + model.id);
  for (const [name, suffix] of [
    ['LiteLLM 映射', 'revisions'],
    ['LiteLLM 价格', 'prices']
  ]) {
    const response = suffix === 'revisions' ? firstMapping : page.waitForResponse(
      r =>
        r.url().includes('/models/' + model.id + '/' + suffix) &&
        r.request().headers()['x-daswork-ai-contract'] === nativeHeader
    );
    await page.getByRole('tab', { name, exact: true }).click();
    expect((await response).status()).toBe(200);
    const pane = page.getByRole('tabpanel', { name, exact: true });
    await expect(pane.getByText('暂无记录', { exact: true })).toBeVisible();
    await expect(pane.getByRole('button', { name: /激活|删除|追加/ })).toHaveCount(0);
  }
  await expect(page.getByRole('tab', { name: '历史映射版本', exact: true })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: '历史价格版本', exact: true })).toHaveCount(0);
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  expect(
    await deployment.sql("select count(*) from enterprise_command where command_type like 'AI_NATIVE_MODEL_%'")
  ).toBe('0');
});

test('目录响应夹具：原生详情保留精度和未核验状态，503 保留原记录且不回落旧合同', async ({
  page,
  admin,
  deployment
}) => {
  const model = await admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'native-' + randomUUID().slice(0, 8), displayName: '原生状态模型' })
  );
  const at = '2026-10-15T12:00:00Z';
  const mapping: NativeRevisionView = {
    contractVersion: nativeHeader,
    executionBackend: 'LITELLM_DB_API',
    modelId: model.id,
    revision: '201',
    providerId: '901',
    providerConfigVersion: '7',
    credentialVersion: '903',
    upstreamModel: 'synthetic-native-model',
    upstreamVersionOrAlias: 'v1',
    inputTypes: ['TEXT'],
    contextTokens: 8192,
    maxOutputTokens: 128,
    requiredCapabilities: ['TOOLS'],
    configDigest: 'a'.repeat(64),
    missingFields: [],
    retiredAt: null,
    credentialSourceState: 'ACKNOWLEDGED_ADOPTION_UNVERIFIED'
  };
  const price: NativePriceView = {
    contractVersion: nativeHeader,
    executionBackend: 'LITELLM_DB_API',
    id: 'price-fixture',
    modelId: model.id,
    revision: '101',
    modelRevision: '201',
    currency: 'CNY',
    costCatalogId: 'litellm-local-cost-map',
    costCatalogVersion: 'fixture-catalog',
    costCatalogDigest: 'b'.repeat(64),
    costCatalogState: 'DECLARED_UNVERIFIED',
    effectiveCostDigest: 'c'.repeat(64),
    fields: [
      { name: 'input_cost_per_token', unit: 'CNY_PER_TOKEN', amount: '0.000000000000000001', sourceId: 'source-1' }
    ],
    sourceRefs: [
      {
        sourceId: 'source-1',
        title: '合成价格依据',
        text: '供页面验证，不代表人民币原生定价。',
        capturedAt: at,
        digest: 'd'.repeat(64)
      }
    ],
    effectiveAt: at,
    evidenceStatus: 'PROVIDED_UNVERIFIED',
    missingFields: ['NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED', 'NATIVE_CNY_SOURCE_UNVERIFIED'],
    nativeCostObservation: {
      schemaVersion: 'LITELLM_NATIVE_COST_SAMPLE_V1',
      scope: 'MANAGEMENT_CHANNEL_SAMPLE',
      catalogId: 'litellm-local-cost-map',
      catalogVersion: 'fixture-catalog',
      catalogSha256: 'b'.repeat(64),
      catalogLoadedAt: at,
      pricing: {
        input_cost_per_token: '0.000000000000000001',
        input_cost_per_token_flex: '0.000000000000000002',
        tiered_pricing: [{ threshold: '100000000000000001', input_cost_per_token: '0.000000000000000003' }]
      },
      pricingDigest: 'e'.repeat(64),
      catalogDeclarationMatches: true,
      declaredRatesMatch: true,
      undeclaredFields: ['input_cost_per_token_flex', 'tiered_pricing'],
      currencyEvidence: 'UNVERIFIED',
      freezeState: 'UNVERIFIED',
      observedAt: at,
      recordedAt: at
    }
  };
  const unsampled: NativePriceView = { ...price, revision: '102', nativeCostObservation: null };
  let failDetail = false,
    failList = false,
    legacyReads = 0,
    nativeReads = 0,
    writes = 0;
  for (const suffix of ['revisions', 'prices']) {
    await page.route('**/api/enterprise/ai/models/' + model.id + '/' + suffix + '**', async route => {
      const req = route.request();
      if (req.headers()['x-daswork-ai-contract'] !== nativeHeader) {
        legacyReads++;
        return route.continue();
      }
      nativeReads++;
      if (req.method() !== 'GET') {
        writes++;
        return route.abort();
      }
      const url = new URL(req.url()),
        detail = url.pathname.match(/\/(revisions|prices)\/(\d+)$/);
      if (suffix === 'prices' && ((detail && failDetail) || (!detail && failList))) {
        return route.fulfill({ status: 503, json: { code: 503, message: '原生目录查询暂不可用' } });
      }
      const items = suffix === 'revisions' ? [mapping] : [price, unsampled];
      const value = detail
        ? items.find(x => x.revision === detail[2])
        : { items, total: items.length, page: 1, pageSize: 20, asOf: at };
      await route.fulfill({ json: { code: 200, data: value } });
    });
  }
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  await page.getByRole('tab', { name: 'LiteLLM 映射', exact: true }).click();
  const mappings = page.getByRole('tabpanel', { name: 'LiteLLM 映射', exact: true });
  await mappings.getByRole('button', { name: '201', exact: true }).click();
  await expect(mappings.getByText('synthetic-native-model', { exact: true })).toHaveCount(2);
  await expect(mappings.getByText('已收到凭据写入回执，采用情况待核验', { exact: true })).toHaveCount(2);
  await page.getByRole('tab', { name: 'LiteLLM 价格', exact: true }).click();
  const pane = page.getByRole('tabpanel', { name: 'LiteLLM 价格', exact: true });
  await pane.getByRole('button', { name: '101', exact: true }).click();
  await expect(pane.getByText('原生费用币种和费用冻结尚未核验', { exact: true })).toBeVisible();
  await expect(pane.getByText('与声明费率一致', { exact: true })).toBeVisible();
  await expect(pane.getByText('0.000000000000000001', { exact: true })).toBeVisible();
  await expect(pane.locator('pre').filter({ hasText: '100000000000000001' })).toBeVisible();
  await expect(pane.getByText('已提供，待核验', { exact: true })).toBeVisible();
  const beforeFailure = legacyReads;
  failDetail = true;
  await pane.getByRole('button', { name: '刷新价格详情', exact: true }).click();
  await expect(pane.getByText('原生目录查询暂不可用', { exact: true })).toBeVisible();
  await expect(pane.getByText('0.000000000000000001', { exact: true })).toBeVisible();
  expect(legacyReads).toBe(beforeFailure);
  failDetail = false;
  await pane.getByRole('button', { name: '102', exact: true }).click();
  await expect(pane.getByText('暂无原生成本样本', { exact: true })).toBeVisible();
  await expect(pane.getByText('原生费用币种和费用冻结尚未核验', { exact: true })).toHaveCount(0);
  failList = true;
  await pane.getByRole('button', { name: '刷新原生价格', exact: true }).click();
  await expect(pane.getByText('原生目录查询暂不可用', { exact: true })).toBeVisible();
  await expect(pane.getByRole('button', { name: '101', exact: true })).toBeVisible();
  expect(legacyReads).toBe(beforeFailure);
  expect(nativeReads).toBe(7);
  expect(writes).toBe(0);
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
});

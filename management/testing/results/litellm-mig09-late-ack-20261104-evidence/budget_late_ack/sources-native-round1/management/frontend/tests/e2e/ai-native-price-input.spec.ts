import { randomUUID } from 'node:crypto';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const contract = 'LITELLM_NATIVE_V1';
const mutation = (values: object) => ({ commandId: randomUUID(), reason: '当前价格表单测试', ...values });
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('当前价格合并到模型配置，无可用供应商时不发送保存，旧价格登记入口退出', async ({ page, admin, deployment }) => {
  const model = await admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'price-' + randomUUID().slice(0, 8), displayName: '当前价格空来源' })
  );
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  await page.getByRole('tab', { name: 'LiteLLM 价格', exact: true }).click();
  await expect(page.getByRole('button', { name: '登记 LiteLLM 价格候选', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: 'LiteLLM 映射', exact: true }).click();
  await page.getByRole('button', { name: '新增 LiteLLM 配置与价格', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增 LiteLLM 配置与价格', exact: true });
  await expect(dialog.getByRole('button', { name: '保存原生配置与价格', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('combobox', { name: '输入价格操作', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false'
  );
  const offPeak = dialog.getByRole('combobox', { name: '分时价格操作', exact: true });
  await offPeak.click();
  const popupId = await offPeak.getAttribute('aria-controls');
  expect(popupId).toBeTruthy();
  await page
    .locator('[id="' + popupId + '"]')
    .getByRole('option', { name: '设置时窗与价格', exact: true })
    .click();
  await expect(
    dialog.getByRole('combobox', { name: '全天使用分时价格的日期（项目扩展）', exact: true })
  ).toBeDisabled();
  await expect(dialog.getByText('尚未确认目标运行时支持日期扩展，当前不可录入日期；普通时窗仍可使用。')).toBeVisible();
  expect(
    await deployment.sql(
      'select count(*) from enterprise_ai_native_model_configuration; select count(*) from enterprise_ai_price_revision; select count(*) from enterprise_ai_operation;'
    )
  ).toBe('0\n0\n0');
});

test('显式响应夹具：原生结果未知保留十进制输入，查询原命令只读且不自动重发', async ({ page, admin, deployment }) => {
  const model = await admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'price-' + randomUUID().slice(0, 8), displayName: '未知结果表单夹具' })
  );
  const provider = await admin.post(
    '/enterprise/ai/providers',
    mutation({
      name: '价格表单夹具来源',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  const path = '/api/enterprise/ai/models/' + model.id + '/configuration';
  const bodies: Array<Record<string, any>> = [];
  let queries = 0;
  await page.route('**/api/enterprise/ai/providers/' + provider.id, route =>
    route.fulfill({
      json: { code: 200, data: { ...provider, nativeCredentialName: 'dw-provider-' + provider.id + '-managed' } }
    })
  );
  const view = () => ({
    contractVersion: contract,
    executionBackend: 'LITELLM_DB_API',
    modelId: model.id,
    modelVersion: '3',
    mappingRevision: '1',
    commandId: bodies[0]?.commandId,
    state: 'UNKNOWN',
    current: true,
    readState: 'UNAVAILABLE',
    observedAt: null,
    overrides: {},
    priceSource: '合成报价',
    errorCode: 'NATIVE_WRITE_UNCONFIRMED'
  });
  await page.route('**' + path + '*', async route => {
    const request = route.request();
    expect(request.headers()['x-daswork-ai-contract']).toBe(contract);
    if (request.method() === 'PUT') bodies.push(request.postDataJSON());
    else if (new URL(request.url()).searchParams.has('commandId')) queries++;
    await route.fulfill({ json: { code: 200, data: bodies.length ? view() : { ...view(), state: 'NOT_SAVED' } } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  await page.getByRole('tab', { name: 'LiteLLM 映射', exact: true }).click();
  await page.getByRole('button', { name: '新增 LiteLLM 配置与价格', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增 LiteLLM 配置与价格', exact: true });
  await dialog.getByLabel('Provider', { exact: true }).click();
  await page.getByRole('option', { name: provider.name, exact: true }).click();
  await dialog.getByLabel('固定 Provider 配置版本', { exact: true }).click();
  await page.getByRole('option', { name: /配置 1 · https:\/\/api.provider.test\/v1/ }).click();
  await dialog.getByLabel('上游模型标识', { exact: true }).fill('synthetic-current-model');
  await dialog.getByRole('combobox', { name: '输入价格操作', exact: true }).click();
  await page.getByRole('option', { name: '设置明确价格', exact: true }).click();
  await dialog.getByRole('textbox', { name: '输入价格金额', exact: true }).fill('2.000000000001');
  await dialog.getByLabel('人民币价格来源及适用范围', { exact: true }).fill('合成报价');
  await dialog.getByLabel('原因', { exact: true }).fill('原生未知结果只读核对');
  await dialog.getByRole('button', { name: '保存原生配置与价格', exact: true }).click();
  await expect(dialog.getByText(/原生保存：UNKNOWN/)).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: '输入价格金额', exact: true })).toHaveValue('2.000000000001');
  await dialog.getByRole('button', { name: '查询本次原生保存', exact: true }).click();
  await expect.poll(() => queries).toBe(1);
  expect(bodies).toHaveLength(1);
  expect(bodies[0].pricing.changes.input_cost_per_token).toEqual({
    action: 'SET',
    unit: 'CNY_PER_MILLION_TOKENS',
    amount: '2.000000000001'
  });
  expect(bodies[0]).not.toHaveProperty('priceRevision');
  expect(bodies[0]).not.toHaveProperty('deploymentId');
  expect(
    await deployment.sql(
      'select count(*) from enterprise_ai_native_model_configuration; select count(*) from enterprise_ai_operation;'
    )
  ).toBe('0\n0');
});

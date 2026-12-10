import { randomUUID } from 'node:crypto';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-session.js';

const catalog = '/api/enterprise/ai/catalog/native';
const contract = 'LITELLM_NATIVE_V1';

test.skip(
  process.env.MANAGEMENT_NATIVE_BROWSER !== 'true',
  'Requires the explicitly pinned LiteLLM browser deployment'
);

test('空目录直接通过管理页保存原生凭证和部署，并暂停、恢复同一部署', async ({ page, admin, deployment }) => {
  test.setTimeout(180_000);
  const credential = 'browser-credential-' + randomUUID().slice(0, 8);
  const group = 'browser-model-' + randomUUID().slice(0, 8);
  const syntheticSecret = 'browser-synthetic-' + randomUUID();
  const writes: string[] = [];
  const retiredReads: string[] = [];

  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith(catalog) && request.method() !== 'GET') writes.push(request.method() + ' ' + path);
    if (/\/enterprise\/ai\/(models|providers|catalog\/credentials)(\/|$)/.test(path)) retiredReads.push(path);
  });
  const observe = (method: string, path: string) =>
    page.waitForResponse(
      response => response.request().method() === method && new URL(response.url()).pathname === path,
      { timeout: 30_000 }
    );
  const nativeResult = async (observed: ReturnType<typeof observe>) => {
    const response = await observed;
    expect(response.request().headers()['x-daswork-ai-contract']).toBe(contract);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.code).toBe(200);
    return body.data;
  };

  expect(await deployment.sql('select catalog_owner, catalog_migration is null from enterprise_ai_control_state where instance_id=1'))
    .toBe('LITELLM|t');
  expect(await deployment.nativeSql('select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable";'))
    .toBe('0\n0');
  await loginPage(page, 'test.admin');
  const owner = observe('GET', catalog + '/owner');
  await page.goto('/admin/models');
  expect(await nativeResult(owner)).toEqual({ owner: 'LITELLM', manageGateway: true, hasMigration: false });
  await expect(page.getByRole('heading', { name: '模型与凭证' })).toBeVisible();
  await expect(page.getByRole('button', { name: '添加部署', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '核对并切换目录', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '目录切换记录', exact: true })).toHaveCount(0);

  await page.getByRole('tab', { name: '凭证', exact: true }).click();
  await page.getByRole('button', { name: '添加凭证', exact: true }).click();
  const keyEditor = page.getByRole('dialog', { name: '添加凭证', exact: true });
  await keyEditor.getByLabel('凭证名称', { exact: true }).fill(credential);
  await keyEditor.getByRole('combobox', { name: '供应商', exact: true }).click();
  await page.getByText('OpenAI 兼容端点', { exact: true }).filter({ visible: true }).click();
  await keyEditor.getByLabel('服务地址', { exact: true }).fill('https://api.provider.test/v1');
  await keyEditor.getByLabel('上游 API Key', { exact: true }).fill(syntheticSecret);
  await keyEditor.getByLabel('原因', { exact: true }).fill('保存空实例第一份具名凭证');
  const savingKey = observe('POST', catalog + '/credentials');
  await keyEditor.getByRole('button', { name: /^保\s*存$/ }).click();
  await nativeResult(savingKey);
  await expect(keyEditor).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: credential })).toBeVisible();
  expect(await deployment.nativeSql(`
    select credential_name, credential_values->>'api_key' <> '${syntheticSecret}'
    from "LiteLLM_CredentialsTable"`)).toBe(credential + '|t');

  await page.getByRole('tab', { name: '模型', exact: true }).click();
  await page.getByRole('button', { name: '添加部署', exact: true }).click();
  const deploymentEditor = page.getByRole('dialog', { name: '添加部署', exact: true });
  await deploymentEditor.getByLabel('模型组名', { exact: true }).fill(group);
  await deploymentEditor.getByLabel('上游模型', { exact: true }).fill('openai/gpt-4o-mini');
  const credentialField = deploymentEditor.getByRole('combobox', { name: '具名凭证', exact: true });
  await credentialField.click();
  await page.getByText(credential, { exact: true }).filter({ visible: true }).last().click();
  await deploymentEditor.getByText('部署价格', { exact: true }).click();
  await deploymentEditor.getByRole('combobox', { name: '输入价格操作', exact: true }).click();
  await page.getByRole('option', { name: '设置明确价格', exact: true }).click();
  await deploymentEditor.getByRole('textbox', { name: '输入价格金额', exact: true }).fill('2');
  await deploymentEditor.getByRole('textbox', { name: /人民币价格来源及适用范围$/ })
    .fill('隔离浏览器验证报价，仅适用于本测试部署', { timeout: 12_000 });
  await deploymentEditor.getByLabel('原因', { exact: true }).fill('引用具名凭证新建部署');
  const savingDeployment = observe('POST', catalog + '/deployments');
  await deploymentEditor.getByRole('button', { name: /^保\s*存$/ }).click();
  const created = await nativeResult(savingDeployment);
  expect(created).toEqual({ completed: [expect.stringMatching(/^[0-9a-f-]{36}$/)], failure: null });
  const [id] = created.completed;
  await expect(deploymentEditor).toBeHidden();
  const row = page.getByRole('row').filter({ hasText: id });
  await expect(row).toContainText(group);
  await expect(row).toContainText(credential);
  await expect(row).toContainText('输入 2');
  await expect(row).toContainText('可路由');
  expect(await deployment.nativeSql(`
    select model_id, model_name, litellm_params->>'input_cost_per_token',
      nullif(litellm_params->>'litellm_credential_name', '') <> '${credential}'
    from "LiteLLM_ProxyModelTable"`)).toBe([id, group, '0.000002', 't'].join('|'));
  const binding = await page.request.get(deployment.baseURL + catalog + '/credentials/observation', {
    params: { name: credential },
    headers: { Authorization: 'Bearer ' + admin.token, clientid: 'enterprise-web', 'X-Daswork-AI-Contract': contract }
  });
  expect(binding.status()).toBe(200);
  const observedCredential = await binding.json();
  expect(observedCredential).toMatchObject({ code: 200, data: { credential: { name: credential }, deployments: [id] } });
  expect(JSON.stringify(observedCredential)).not.toContain(syntheticSecret);

  const routing = catalog + '/deployments/' + id + '/routing';
  for (const { button, action, status } of [
    { button: /^暂\s*停$/, action: '暂停部署', status: '已暂停' },
    { button: /^恢\s*复$/, action: '恢复部署', status: '可路由' }
  ]) {
    await row.getByRole('button', { name: button }).click();
    const dialog = page.getByRole('dialog', { name: action, exact: true });
    await dialog.getByLabel('原因', { exact: true }).fill(action + '验收');
    const saving = observe('PUT', routing);
    await dialog.getByRole('button', { name: action, exact: true }).click();
    await nativeResult(saving);
    await expect(dialog).toBeHidden();
    await expect(row).toContainText(status);
  }
  expect(await admin.get('/enterprise/ai/models', 404)).toHaveProperty('code', 404);
  expect(await deployment.sql(`
    select count(*) from enterprise_ai_provider;
    select count(*) from enterprise_ai_named_credential;
    select count(*) from enterprise_ai_model;
    select count(*) from enterprise_ai_native_model_configuration;`)).toBe('0\n0\n0\n0');
  expect(retiredReads).toEqual([]);
  expect(writes).toEqual([
    'POST ' + catalog + '/credentials',
    'POST ' + catalog + '/deployments',
    'PUT ' + routing,
    'PUT ' + routing
  ]);
});

test('模型组全暂停时仍能通过管理页撤权', async ({ page, admin, deployment }) => {
  test.setTimeout(180_000);
  const group = 'browser-paused-' + randomUUID().slice(0, 8);
  const grant = catalog + '/grants/ENTERPRISE/1';
  const send = async (method: string, path: string, data?: object) => {
    const response = await page.request.fetch(deployment.baseURL + path, {
      method,
      data,
      headers: { Authorization: 'Bearer ' + admin.token, clientid: 'enterprise-web', 'X-Daswork-AI-Contract': contract }
    });
    expect(response.ok()).toBe(true);
    const result = await response.json();
    expect(result.code).toBe(200);
    return result.data;
  };
  const created = await send('POST', catalog + '/deployments', {
    reason: '准备待暂停模型组',
    deployments: [{ model_name: group, litellm_params: { model: 'openai/gpt-4o-mini', api_base: 'https://api.provider.test/v1',
      api_key: 'browser-synthetic-' + randomUUID() }, model_info: { mode: 'chat' } }]
  });
  expect(created).toEqual({ completed: [expect.stringMatching(/^[0-9a-f-]{36}$/)], failure: null });
  const id = created.completed[0];
  const { items } = await send('GET', catalog + '/deployments');
  const modelGroup = items.find((item: { id: string }) => item.id === id)?.enterpriseGroupId;
  expect(modelGroup).toMatch(/^\d+$/);
  const original = await send('GET', grant);
  await send('PUT', grant, { mode: 'EXPLICIT', allow: [modelGroup], deny: [], commandId: randomUUID(),
    expectedVersion: original.rules.version, reason: '授权待暂停模型组' });
  await expect.poll(async () => (await send('GET', grant)).rules.allow).toEqual([modelGroup]);
  await send('PUT', catalog + '/deployments/' + id + '/routing', { paused: true, reason: '暂停授权模型组全部部署' });

  await loginPage(page, 'test.admin');
  await page.goto('/admin/models');
  await expect(page.getByRole('row').filter({ hasText: id })).toContainText('已暂停');
  await page.getByRole('button', { name: '模型授权', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '模型授权', exact: true });
  const selected = dialog.getByText(group, { exact: true });
  await expect(selected).toBeVisible();
  await dialog.getByRole('combobox', { name: '允许模型组', exact: true }).press('Backspace');
  await expect(selected).toBeHidden();
  await dialog.getByLabel('原因', { exact: true }).fill('撤销已暂停模型组的授权');
  await dialog.getByRole('button', { name: '保存授权', exact: true }).click();
  await expect.poll(async () => (await send('GET', grant)).rules.allow).toEqual([]);
});

import type { APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Enterprise, loginPage } from '../fixtures/enterprise.js';
import { test as nativeTest, expect } from '../fixtures/native-session.js';

const catalog = '/api/enterprise/ai/catalog/native';
const contract = 'LITELLM_NATIVE_V1';

const test = nativeTest.extend<{}, { catalogAdmin: Enterprise }>({
  catalogAdmin: [
    async ({ deployment }, use) => {
      await deployment.reset();
      await use(await new Enterprise(deployment).initialize());
    },
    { scope: 'worker' }
  ]
});

async function requestCatalog(
  request: APIRequestContext,
  admin: Enterprise,
  method: string,
  path: string,
  data?: object
) {
  const response = await request.fetch(admin.deployment.baseURL + path, {
    method,
    data,
    headers: { Authorization: 'Bearer ' + admin.token, clientid: 'enterprise-web', 'X-Daswork-AI-Contract': contract }
  });
  expect(response.status()).toBe(200);
  const result = await response.json();
  expect(result.code).toBe(200);
  return result.data;
}

test.skip(
  process.env.MANAGEMENT_NATIVE_BROWSER !== 'true',
  'Requires the explicitly pinned LiteLLM browser deployment'
);

test('空目录直接通过管理页保存原生凭证和部署，并暂停、恢复同一部署', async ({ page, catalogAdmin, deployment }) => {
  test.setTimeout(180_000);
  const credential = 'browser-credential-' + randomUUID().slice(0, 8);
  const group = 'browser-model-' + randomUUID().slice(0, 8);
  const syntheticSecret = 'native-price-fixture';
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

  expect(
    await deployment.sql(
      'select catalog_owner, catalog_migration is null from enterprise_ai_control_state where instance_id=1'
    )
  ).toBe('LITELLM|t');
  expect(
    await deployment.nativeSql(
      'select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable";'
    )
  ).toBe('0\n0');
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
  expect(
    await deployment.nativeSql(`
    select credential_name, credential_values->>'api_key' <> '${syntheticSecret}'
    from "LiteLLM_CredentialsTable"`)
  ).toBe(credential + '|t');

  await page.getByRole('tab', { name: '模型', exact: true }).click();
  await page.getByRole('button', { name: '添加部署', exact: true }).click();
  const deploymentEditor = page.getByRole('dialog', { name: '添加部署', exact: true });
  const providerField = deploymentEditor.getByRole('combobox', { name: '供应商', exact: true });
  await providerField.fill('OpenAI-Compatible Endpoints');
  await page
    .getByText('OpenAI-Compatible Endpoints (Together AI, etc.)', { exact: true })
    .filter({ visible: true })
    .click();
  await deploymentEditor.getByLabel('LiteLLM 模型名', { exact: true }).fill('openai/gpt-4o-mini');
  await deploymentEditor.getByLabel('公开模型名 openai/gpt-4o-mini', { exact: true }).fill(group);
  const credentialField = deploymentEditor.getByRole('combobox', { name: '已有凭证', exact: true });
  await credentialField.click();
  await page.getByText(credential, { exact: true }).filter({ visible: true }).last().click();
  await expect(deploymentEditor.getByLabel('OpenAI API Key', { exact: true })).toHaveCount(0);
  const testing = observe('POST', catalog + '/deployments/test-connection');
  await deploymentEditor.getByRole('button', { name: '测试连接', exact: true }).click();
  expect(await nativeResult(testing)).toMatchObject({ success: true, nativeStatus: 200 });
  const report = page.getByRole('dialog', { name: '连接测试结果', exact: true });
  await expect(report).toContainText('连接测试成功');
  await report.getByRole('button', { name: /^关\s*闭$/ }).click();
  expect(await deployment.nativeSql('select count(*) from "LiteLLM_ProxyModelTable"')).toBe('0');

  await deploymentEditor.getByRole('button', { name: '显示高级设置', exact: true }).click();
  await deploymentEditor.getByRole('switch', { name: '自定义报价', exact: true }).click();
  await deploymentEditor.getByRole('spinbutton', { name: '输入价格（每百万 token）', exact: true }).fill('2');
  await expect(deploymentEditor.getByLabel('原因', { exact: true })).toHaveCount(0);
  await expect(deploymentEditor.getByLabel(/价格来源及适用范围/)).toHaveCount(0);
  const savingDeployment = observe('POST', catalog + '/deployments');
  await deploymentEditor.getByRole('button', { name: '添加部署', exact: true }).click();
  const created = await nativeResult(savingDeployment);
  expect((await savingDeployment).request().postDataJSON()).toEqual({
    deployments: [
      expect.objectContaining({
        model_name: group,
        litellm_params: expect.objectContaining({
          model: 'openai/gpt-4o-mini',
          litellm_credential_name: credential,
          input_cost_per_token: 0.000002
        })
      })
    ]
  });
  expect(created).toEqual({ completed: [expect.stringMatching(/^[0-9a-f-]{36}$/)], failure: null });
  const [id] = created.completed;
  await expect(deploymentEditor).toBeHidden();
  const row = page.getByRole('row').filter({ hasText: id });
  await expect(row).toContainText(group);
  await expect(row).toContainText(credential);
  await expect(row).toContainText('输入 2');
  await expect(row).toContainText('可路由');
  expect(
    await deployment.nativeSql(`
    select model_id, model_name, litellm_params->>'input_cost_per_token',
      nullif(litellm_params->>'litellm_credential_name', '') <> '${credential}'
    from "LiteLLM_ProxyModelTable"`)
  ).toBe([id, group, '0.000002', 't'].join('|'));
  expect(
    await deployment.sql(`select actor_login, object_id from enterprise_audit
    where action = 'AI_NATIVE_DEPLOYMENT_CREATE' and object_id = '${id}'`)
  ).toBe(`test.admin|${id}`);
  await expect
    .poll(() =>
      deployment.nativeSql(`select count(*) from "LiteLLM_AuditLog"
    where object_id = '${id}' and action = 'created' and nullif(changed_by, '') <> 'test.admin'`)
    )
    .toBe('1');
  const observedCredential = await requestCatalog(
    page.request,
    catalogAdmin,
    'GET',
    `${catalog}/credentials/observation?name=${encodeURIComponent(credential)}`
  );
  expect(observedCredential).toMatchObject({ credential: { name: credential }, deployments: [id] });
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
  expect(await catalogAdmin.get('/enterprise/ai/models', 404)).toHaveProperty('code', 404);
  expect(
    await deployment.sql(`
    select count(*) from enterprise_ai_provider;
    select count(*) from enterprise_ai_named_credential;
    select count(*) from enterprise_ai_model;
    select count(*) from enterprise_ai_native_model_configuration;`)
  ).toBe('0\n0\n0\n0');
  expect(retiredReads).toEqual([]);
  expect(writes).toEqual([
    'POST ' + catalog + '/credentials',
    'POST ' + catalog + '/deployments/test-connection',
    'POST ' + catalog + '/deployments',
    'PUT ' + routing,
    'PUT ' + routing
  ]);
});

test('添加部署可独立保存凭证，批量首错后仅提交剩余映射', async ({ page, catalogAdmin, deployment }) => {
  test.setTimeout(180_000);
  const credentialName = `inline-${randomUUID().slice(0, 8)}`;
  const firstGroup = `batch-first-${randomUUID().slice(0, 8)}`;
  const secondGroup = `batch-second-${randomUUID().slice(0, 8)}`;
  const sharedId = randomUUID();
  expect((await catalogAdmin.get('/enterprise/ai/default-model')).modelId).toBeNull();
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models');
  const begin = () => page.getByRole('button', { name: '添加部署', exact: true }).click();
  const editor = page.getByRole('dialog', { name: '添加部署', exact: true });
  await begin();
  await editor.getByRole('button', { name: '使用工作负载身份联合', exact: true }).click();
  const credential = page.getByRole('dialog', { name: '新建凭证', exact: true });
  await credential.getByLabel('凭证名称', { exact: false }).fill(credentialName);
  await credential.getByRole('combobox', { name: '认证方式', exact: true }).click();
  await page.locator('.ant-select-dropdown').getByText('API Key', { exact: true }).click();
  await credential.getByLabel('API Key', { exact: true }).fill('isolated-inline-credential');
  await credential.getByRole('button', { name: '保存凭证', exact: true }).click();
  await expect(credential).toBeHidden();
  await expect(editor.getByText(credentialName, { exact: true })).toBeVisible();
  await editor.getByRole('button', { name: '取消', exact: true }).click();
  await expect(editor).toBeHidden();
  expect(
    await deployment.nativeSql(
      `select credential_name from "LiteLLM_CredentialsTable" where credential_name = '${credentialName}'`
    )
  ).toBe(credentialName);

  await begin();
  await editor.getByRole('combobox', { name: '供应商', exact: true }).fill('Deepseek');
  await page.getByText('Deepseek', { exact: true }).filter({ visible: true }).click();
  const catalogModels = editor.getByRole('combobox', { name: 'LiteLLM 模型名', exact: true });
  for (const [model, group] of [
    ['deepseek/deepseek-chat', firstGroup],
    ['deepseek/deepseek-reasoner', secondGroup]
  ]) {
    await catalogModels.fill(model);
    await page.getByText(model, { exact: true }).filter({ visible: true }).click();
    await editor.getByLabel(`公开模型名 ${model}`, { exact: true }).fill(group);
  }
  await editor.getByLabel('API Key', { exact: true }).fill('isolated-direct-credential');
  await editor.getByRole('button', { name: '显示高级设置', exact: true }).click();
  const metadata = editor.getByLabel('模型信息', { exact: true });
  await metadata.fill(JSON.stringify({ id: sharedId }));
  await editor.getByRole('button', { name: '添加部署', exact: true }).click();
  await expect(editor.getByText(/第 2 项停止/)).toBeVisible();
  await expect(editor.getByText('已添加 1 项', { exact: true })).toBeVisible();
  const matchingGroups = () =>
    deployment.nativeSql(`select model_name from "LiteLLM_ProxyModelTable"
    where model_name in ('${firstGroup}', '${secondGroup}') order by model_name`);
  expect(await matchingGroups()).toBe(firstGroup);
  await metadata.clear();
  const createPath = `**${catalog}/deployments`;
  await page.route(createPath, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    expect(route.request().postDataJSON().deployments).toEqual([expect.objectContaining({ model_name: secondGroup })]);
    const response = await route.fetch();
    expect(await response.json()).toMatchObject({
      code: 200,
      data: { completed: [expect.any(String)], failure: null }
    });
    await route.abort('failed');
  });
  const add = editor.getByRole('button', { name: '添加部署', exact: true });
  await add.click();
  const readBack = editor.getByRole('button', { name: '读取网关状态', exact: true });
  await expect(readBack).toBeVisible();
  await expect(add).toBeDisabled();
  await page.unroute(createPath);
  await readBack.click();
  await expect(editor.getByText('本批已确认添加 2 项', { exact: true })).toBeVisible();
  await add.click();
  await expect(editor).toBeHidden();
  expect(await matchingGroups()).toBe([firstGroup, secondGroup].join('\n'));
});

test('账号读取被拒绝后，后续 503 不重新开放页面，恢复权限后不恢复未提交输入', async ({ page, catalogAdmin }) => {
  expect((await catalogAdmin.get('/enterprise/ai/default-model')).modelId).toBeNull();
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models');
  const begin = page.getByRole('button', { name: '添加部署', exact: true });
  const dialog = page.getByRole('dialog', { name: '添加部署', exact: true });
  const modelName = dialog.getByRole('textbox', { name: 'LiteLLM 模型名', exact: true });
  await begin.click();
  await modelName.fill('待清除的部署草稿');
  let status = 403;
  await page.route('**/enterprise/auth/me', route =>
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify({
        code: status,
        errorCode: status === 403 ? 'FORBIDDEN' : 'SERVICE_UNAVAILABLE',
        msg: status === 403 ? '权限已撤销' : '账号服务暂不可用'
      })
    })
  );
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('读取账号信息失败', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  status = 503;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('账号服务暂不可用', { exact: true })).toBeVisible();
  await expect(page.getByText('读取账号信息失败', { exact: true })).toBeVisible();
  await expect(begin).toHaveCount(0);
  await page.unroute('**/enterprise/auth/me');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await begin.click();
  await expect(modelName).toHaveValue('');
});

test('模型组全暂停时仍能通过管理页撤权', async ({ page, catalogAdmin }) => {
  test.setTimeout(180_000);
  const group = 'browser-paused-' + randomUUID().slice(0, 8);
  const grant = catalog + '/grants/ENTERPRISE/1';
  const send = (method: string, path: string, data?: object) =>
    requestCatalog(page.request, catalogAdmin, method, path, data);
  const created = await send('POST', catalog + '/deployments', {
    reason: '准备待暂停模型组',
    deployments: [
      {
        model_name: group,
        litellm_params: {
          model: 'openai/gpt-4o-mini',
          api_base: 'https://api.provider.test/v1',
          api_key: 'browser-synthetic-' + randomUUID()
        },
        model_info: { mode: 'chat' }
      }
    ]
  });
  expect(created).toEqual({ completed: [expect.stringMatching(/^[0-9a-f-]{36}$/)], failure: null });
  const id = created.completed[0];
  const { items } = await send('GET', catalog + '/deployments');
  const modelGroup = items.find((item: { id: string }) => item.id === id)?.enterpriseGroupId;
  expect(modelGroup).toMatch(/^\d+$/);
  const original = await send('GET', grant);
  await send('PUT', grant, {
    mode: 'EXPLICIT',
    allow: [modelGroup],
    deny: [],
    commandId: randomUUID(),
    expectedVersion: original.rules.version,
    reason: '授权待暂停模型组'
  });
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

test('部署详情、只读存储、按部署检查和凭证字段变更使用原生目录', async ({ page, catalogAdmin }) => {
  test.setTimeout(180_000);
  const suffix = randomUUID().slice(0, 8);
  const alias = 'inspect-' + suffix;
  const name = 'key-' + suffix;
  const send = (method: string, path: string, data?: object) =>
    requestCatalog(page.request, catalogAdmin, method, catalog + path, data);
  await send('POST', '/credentials', {
    reason: '验证可复用凭证',
    input: {
      credential_name: name,
      credential_info: { custom_llm_provider: 'OpenAI_Compatible' },
      credential_values: { api_base: 'https://api.provider.test/v1', api_key: 'native-price-fixture' }
    }
  });
  const {
    completed: [id]
  } = await send('POST', '/deployments', {
    deployments: [
      {
        model_name: alias,
        litellm_params: { model: 'openai/gpt-4o-mini', litellm_credential_name: name },
        model_info: { mode: 'chat', access_groups: ['access-' + suffix] }
      }
    ]
  });
  expect(id).toBeTruthy();
  const {
    completed: [badId]
  } = await send('POST', '/deployments', {
    deployments: [
      {
        model_name: alias,
        litellm_params: {
          model: 'openai/gpt-4o-mini',
          api_base: 'https://api.provider.test/v1',
          api_key: 'isolated-inspect-key'
        },
        model_info: { mode: 'chat' }
      }
    ]
  });
  expect(badId).toBeTruthy();
  await loginPage(page, 'test.admin');
  const probes: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/health')) probes.push(path);
  });
  const latest = page.waitForResponse(response => response.url().endsWith('/native/health/latest'));
  await page.goto('/admin/models');
  expect((await (await latest).json()).code).toBe(200);
  await page.getByRole('button', { name: '模型存储设置' }).click();
  const dialog = page.getByRole('dialog');
  const close = () => dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(dialog.getByRole('switch')).toBeDisabled();
  await close();
  await page.getByRole('row').filter({ hasText: id }).getByRole('button', { name: alias, exact: true }).click();
  await expect(dialog).toContainText('access-' + suffix);
  await expect(dialog).not.toContainText('native-price-fixture');
  await close();
  const row = page.getByRole('row').filter({ hasText: id });
  await row.getByRole('button', { name: '健康检查', exact: true }).click();
  expect(probes).toEqual([]);
  await dialog.getByRole('button', { name: '执行检查' }).click();
  await expect(dialog).toContainText('本次已检查 1 / 1');
  await expect(dialog).toContainText('健康 1 · 异常 0');
  expect(probes).toEqual([catalog + '/deployments/' + id + '/health']);
  await close();
  const badRow = page.getByRole('row').filter({ hasText: badId });
  await badRow.getByRole('button', { name: '健康检查', exact: true }).click();
  await dialog.getByRole('button', { name: '执行检查' }).click();
  await expect(dialog).toContainText('健康 0 · 异常 1');
  await expect(dialog).not.toContainText('isolated-inspect-key');
  await close();
  await expect(row).toContainText('通过');
  await expect(badRow).toContainText('异常');
  await row.getByRole('button', { name, exact: true }).click();
  const keyRow = page.getByRole('row').filter({ hasText: name });
  await keyRow.getByRole('button', { name: /编\s*辑/ }).click();
  await expect(dialog.getByLabel('上游 API Key')).toHaveValue('');
  await dialog.getByLabel('显示名称').fill('更新显示名称');
  await dialog.getByLabel('原因').fill('保留密钥');
  await dialog.getByRole('button', { name: /保\s*存/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(keyRow).toContainText('更新显示名称');
  const observed = await send('GET', '/credentials/observation?name=' + name);
  expect(observed.credential.fields).toEqual(expect.arrayContaining(['api_base', 'api_key']));
  expect(JSON.stringify(observed)).not.toContain('native-price-fixture');
  await keyRow.getByRole('button', { name: /删\s*除/ }).click();
  await expect(dialog).toContainText(id);
  await dialog.getByLabel('输入凭证名称确认删除').fill(name + '-other');
  await dialog.getByLabel('原因').fill('核对确认门槛');
  await dialog.getByRole('button', { name: '删除凭证' }).click();
  await expect(dialog).toContainText('凭证名称不一致');
  await close();
  await keyRow.getByRole('button', { name: '1 个' }).click();
  await expect(row).toContainText(alias);
  await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(1);
  expect(probes).toEqual([id, badId].map(value => catalog + '/deployments/' + value + '/health'));
});

test('切换凭证供应商按新字段提交，原密钥不会跟随到新供应商', async ({ page, catalogAdmin }) => {
  const name = 'provider-' + randomUUID().slice(0, 8);
  await requestCatalog(page.request, catalogAdmin, 'POST', catalog + '/credentials', {
    reason: '验证动态凭证字段',
    input: {
      credential_name: name,
      credential_info: { custom_llm_provider: 'Deepseek' },
      credential_values: { api_key: 'isolated-original' }
    }
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=credentials');
  const row = page.getByRole('row').filter({ hasText: name });
  await row.getByRole('button', { name: /编\s*辑/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('API Key', { exact: true })).toHaveValue('');
  await dialog.getByLabel('API Key', { exact: true }).fill('isolated-draft');
  await dialog.getByRole('combobox', { name: '供应商' }).fill('Azure');
  await page.locator('.ant-select-dropdown').getByText('Azure', { exact: true }).filter({ visible: true }).click();
  await expect(dialog.getByLabel('Azure API Key')).toHaveValue('');
  await dialog.getByLabel('API Base', { exact: true }).fill('https://api.provider.test/v1');
  await dialog.getByLabel('API Version', { exact: true }).fill('2024-10-21');
  await dialog.getByLabel('原因', { exact: true }).fill('切换凭证供应商');
  const patch = page.waitForRequest(
    request => request.method() === 'PATCH' && request.url().includes('/native/credentials')
  );
  await dialog.getByRole('button', { name: /保\s*存/ }).click();
  const input = (await patch).postDataJSON().input;
  expect(input.credential_values).toEqual({ api_base: 'https://api.provider.test/v1', api_version: '2024-10-21' });
  expect(input.credential_values_to_delete).toEqual(['api_key']);
  await expect(dialog).toHaveCount(0);
  const value = await requestCatalog(
    page.request,
    catalogAdmin,
    'GET',
    catalog + '/credentials/observation?name=' + name
  );
  expect(value.credential).toMatchObject({ provider: 'Azure', fields: ['api_base', 'api_version'] });
});

test('筛选和排序先于分页，跨页检查按部署区分结果，失权后停止', async ({ page, catalogAdmin }) => {
  await loginPage(page, 'test.admin');
  const items = Array.from({ length: 22 }, (_, i) => ({
    id: 'deployment-' + String(i + 1).padStart(2, '0'),
    group: 'same-group',
    upstream: 'openai/gpt-4o-mini',
    credential: i === 0 ? 'exact' : 'exact-more',
    source: 'DB',
    paused: i === 2,
    accessGroups: ['group-' + (i % 2)],
    pricing: {}
  }));
  const calls: string[] = [];
  await page.route('**/native/deployments', route => route.fulfill({ json: { code: 200, data: { items } } }));
  await page.route('**/native/health/latest', route =>
    route.fulfill({
      json: { code: 200, data: [{ id: 'deployment-01', status: 'healthy', checkedAt: '2026-01-10T10:00:00Z' }] }
    })
  );
  await page.route('**/native/deployments/*/health', route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!;
    calls.push(id);
    if (calls.length === 3) return route.fulfill({ status: 403, json: { code: 403 } });
    if (id === 'deployment-01') return route.fulfill({ status: 503, json: { msg: '未收到检查结果' } });
    return route.fulfill({ json: { code: 200, data: { healthy: 1, unhealthy: 0 } } });
  });
  await page.goto('/admin/models');
  const row = (id: string) => page.getByRole('row').filter({ hasText: 'deployment-' + id });
  await expect(row('01')).toContainText('通过');
  await page.getByRole('columnheader', { name: /部署 ID/ }).click();
  await page.getByRole('columnheader', { name: /部署 ID/ }).click();
  await expect(row('22')).toBeVisible();
  await row('22').getByRole('checkbox').check();
  await page.locator('.ant-pagination-item-2').click();
  await row('01').getByRole('checkbox').check();
  await page.getByRole('button', { name: '检查所选（2）' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('可能产生上游费用');
  expect(calls).toEqual([]);
  await dialog.getByRole('button', { name: '执行检查' }).click();
  await expect(dialog).toContainText('本次已检查 2 / 2');
  await expect(dialog).toContainText('未收到检查结果');
  await expect(dialog).toContainText('健康 1 · 异常 0');
  expect(calls).toEqual(['deployment-01', 'deployment-22']);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  const filter = page.getByRole('combobox', { name: '筛选凭证', exact: true });
  await filter.click();
  await page.locator('.ant-select-dropdown').getByText('exact', { exact: true }).click();
  await expect(row('01')).toBeVisible();
  await expect(page.getByRole('button', { name: '检查所选（0）' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '检查全部筛选结果（1）' })).toBeEnabled();
  await page.getByRole('button', { name: '清除筛选' }).click();
  await page.getByRole('button', { name: '检查全部筛选结果（22）' }).click();
  await dialog.getByRole('button', { name: '执行检查' }).click();
  await expect(page.getByText('模型管理权限或会话已失效')).toBeVisible();
  expect(calls).toHaveLength(3);
});

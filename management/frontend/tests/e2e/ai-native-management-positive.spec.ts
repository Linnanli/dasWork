import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import type { SavedNativeCredential } from '../../src/api/enterprise/aiTypes.js';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';

const contract = 'LITELLM_NATIVE_V1';
test.skip(
  process.env.MANAGEMENT_NATIVE_BROWSER !== 'true',
  'Requires an explicitly verified installed native runtime image'
);

// Current direct credential, mapping and price saves; zero inference and no activation.
test('真实浏览器保存凭据、当前映射及同一原生模型的配置价格，不提前启用模型', async ({
  page,
  admin,
  deployment
}, testInfo) => {
  test.setTimeout(180_000);
  const caps = await admin.get('/enterprise/ai/capabilities');
  expect(caps.nativeCredentials.writeConfigured).toBe(true);
  const provider = await admin.post('/enterprise/ai/providers', {
    commandId: randomUUID(),
    reason: '真实原生浏览器隔离联调',
    name: '原生浏览器来源',
    protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
    endpoint: 'https://api.provider.test/v1'
  });
  const path = '/api/enterprise/ai/providers/' + provider.id + '/credentials';
  const writes: string[] = [],
    legacy: string[] = [];
  // Observe actual requests only. No response substitution or replay of a write.
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'PUT' && pathname === path) {
      writes.push(pathname);
      expect(request.headers()['x-daswork-ai-contract']).toBe(contract);
    }
    if (/credentials:(replace|resubmit)|impacts:preview/.test(pathname)) legacy.push(pathname);
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers&providerId=' + provider.id);
  await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  await page.getByRole('button', { name: '保存凭据', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '保存 LiteLLM 凭据', exact: true });
  const secrets = ['synthetic-browser-' + randomUUID(), 'synthetic-browser-overwrite-' + randomUUID()];
  let name: string | undefined;
  for (const secret of secrets) {
    await dialog.getByLabel('新 API Key', { exact: true }).fill(secret);
    await dialog.getByLabel('原因', { exact: true }).fill('真实浏览器覆盖保存，不发送模型请求');
    const pending = page.waitForResponse(
      response => new URL(response.url()).pathname === path && response.request().method() === 'PUT'
    );
    await dialog.getByRole('button', { name: '保存凭据', exact: true }).click();
    const response = await pending;
    expect(response.status()).toBe(200);
    const receipt = (await response.json()).data as SavedNativeCredential;
    expect(receipt.state).toBe('SAVED');
    expect(receipt.nativeCredentialName).toBe('dw-provider-' + provider.id + '-managed');
    if (name) expect(receipt.nativeCredentialName).toBe(name);
    name = receipt.nativeCredentialName;
    expect(receipt).not.toHaveProperty('operationId');
    await expect(dialog.getByText('凭据已保存', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue('');
    expect(await page.evaluate(value => JSON.stringify({ ...localStorage }).includes(value), secret)).toBe(false);
  }
  await dialog.getByRole('button', { name: '查询当前凭据', exact: true }).click();
  await expect(dialog.getByText('当前进程发现凭据', { exact: true })).toBeVisible();
  expect(writes).toEqual([path, path]);
  expect(legacy).toEqual([]);
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_provider_credential')).toBe('0');
  expect(await deployment.sql('select current_credential_version is null from enterprise_ai_provider')).toBe('t');
  expect(await deployment.sql('select native_credential_name from enterprise_ai_provider')).toBe(name);
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '原生关联浏览器联调',
    alias: 'binding-' + randomUUID().slice(0, 8),
    displayName: '原生关联模型'
  });
  const mappingWrites: Array<Record<string, unknown>> = [];
  let oldCredentialReads = 0;
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'PUT' && pathname.endsWith('/models/' + model.id + '/mapping')) {
      expect(request.headers()['x-daswork-ai-contract']).toBe(contract);
      mappingWrites.push(request.postDataJSON() as Record<string, unknown>);
    }
    if (pathname.endsWith('/providers/' + provider.id + '/credential-versions')) oldCredentialReads++;
  });
  await page.goto('/admin/models?modelId=' + model.id);
  await page.getByRole('tab', { name: 'LiteLLM 映射', exact: true }).click();
  const pane = page.getByRole('tabpanel', { name: 'LiteLLM 映射', exact: true });
  await expect(pane.getByText('尚未保存当前业务映射；历史记录不作为当前关联。', { exact: true })).toBeVisible();
  await pane.getByRole('button', { name: '新增 LiteLLM 配置与价格', exact: true }).click();
  const mappingDialog = page.getByRole('dialog', { name: /^(新增|编辑) LiteLLM 配置与价格$/ });
  await mappingDialog.getByLabel('Provider', { exact: true }).click();
  await page.getByRole('option', { name: provider.name, exact: true }).click();
  await mappingDialog.getByLabel('固定 Provider 配置版本', { exact: true }).click();
  await page.getByRole('option', { name: /配置 1 · https:\/\/api.provider.test\/v1/ }).click();
  await expect(mappingDialog.getByLabel('固定 LiteLLM 凭据版本', { exact: true })).toHaveCount(0);
  for (const [index, upstream] of ['synthetic-binding', 'synthetic-binding-edited'].entries()) {
    if (index) {
      await pane.getByRole('button', { name: '1', exact: true }).click();
      await pane.getByRole('button', { name: '继续为新原生映射', exact: true }).click();
    }
    await mappingDialog.getByLabel('上游模型标识', { exact: true }).fill(upstream);
    await mappingDialog.getByLabel('原因', { exact: true }).fill('实际页面保存当前业务关联，不启用模型');
    const pending = page.waitForResponse(
      response =>
        new URL(response.url()).pathname.endsWith('/models/' + model.id + '/mapping') &&
        response.request().method() === 'PUT'
    );
    await mappingDialog.getByRole('button', { name: /仅保存业务映射草稿$/ }).click();
    expect((await pending).status()).toBe(200);
    await expect(mappingDialog).toHaveCount(0);
    await expect(pane.getByText(new RegExp('映射 ' + (index + 1) + ' · Provider'))).toBeVisible();
  }
  expect(mappingWrites).toHaveLength(2);
  for (const body of mappingWrites) {
    expect(body).not.toHaveProperty('credentialVersion');
    expect(body).not.toHaveProperty('nativeCredentialName');
    expect(body).not.toHaveProperty('apiKey');
  }
  expect(oldCredentialReads).toBe(0);
  expect(await deployment.sql('select current_native_mapping_revision from enterprise_ai_model')).toBe('2');
  expect(
    await deployment.sql(
      'select count(*) from enterprise_ai_native_model_mapping where native_credential_name is not null and credential_version is null and credential_operation_id is null'
    )
  ).toBe('2');
  expect(await deployment.sql('select enabled from enterprise_ai_model')).toBe('f');
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  await page.reload();
  await page.getByRole('tab', { name: 'LiteLLM 映射', exact: true }).click();
  await expect(pane.getByText(/映射 2 · Provider/)).toBeVisible();
  const nativeSql = (sql: string) =>
    deployment.compose(
      [
        'exec',
        '-T',
        'native-postgres',
        'psql',
        '-X',
        '-v',
        'ON_ERROR_STOP=1',
        '-U',
        'native_keys',
        '-d',
        'native_keys',
        '-At'
      ],
      sql
    );
  expect(
    await nativeSql('select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable";')
  ).toBe('1\n0');
  const configurationPath = '/api/enterprise/ai/models/' + model.id + '/configuration';
  const configurationWrites: Array<Record<string, any>> = [];
  page.on('request', request => {
    if (request.method() === 'PUT' && new URL(request.url()).pathname === configurationPath) {
      expect(request.headers()['x-daswork-ai-contract']).toBe(contract);
      configurationWrites.push(request.postDataJSON());
    }
  });
  let stableId: string | undefined;
  for (const editing of [false, true]) {
    await pane.getByRole('button', { name: '编辑 LiteLLM 配置与价格', exact: true }).click();
    const editor = page.getByRole('dialog', { name: '编辑 LiteLLM 配置与价格', exact: true });
    const selectPrice = async (label: string, action: string, amount?: string) => {
      const actionSelect = editor.getByRole('combobox', { name: label + '价格操作', exact: true });
      await actionSelect.click();
      const listId = await actionSelect.getAttribute('aria-controls');
      expect(listId).toBeTruthy();
      await page.locator(`[id="${listId}"]`).getByRole('option', { name: action, exact: true }).click();
      if (amount !== undefined)
        await editor.getByRole('textbox', { name: label + '价格金额', exact: true }).fill(amount);
    };
    await selectPrice('输入', '设置明确价格', editing ? '5' : '2');
    if (!editing) {
      await selectPrice('输出', '设置明确价格', '4');
      await selectPrice('缓存读取', '设置明确价格', '0');
      await selectPrice('缓存写入', '设置明确价格', '3');
      await selectPrice('按秒输入', '设置明确价格', '0.25');
      await editor.getByRole('combobox', { name: '分时价格操作', exact: true }).click();
      await page.getByRole('option', { name: '设置时窗与价格', exact: true }).click();
      await editor.getByLabel('分时输入（人民币/token）', { exact: true }).fill('0.000001');
      await editor.getByRole('button', { name: '添加分时窗口', exact: true }).click();
      const hours = editor.getByLabel('分时窗口 1 的 UTC 时段', { exact: true });
      await hours.fill('00:00-06:00');
      await hours.press('Enter');
      await hours.press('Escape');
      await editor.getByLabel('分时窗口 1 的星期', { exact: true }).click();
      await page.getByRole('option', { name: '周一（1）', exact: true }).click();
      await editor.getByLabel('分时窗口 1 的星期', { exact: true }).press('Escape');
    } else {
      await selectPrice('缓存读取', '继承明确输入价');
      await selectPrice('缓存写入', '清空覆盖值');
    }
    await editor
      .getByLabel('人民币价格来源及适用范围', { exact: true })
      .fill('合成报价，仅用于配置往返，不证明实际收费');
    await editor.getByLabel('原因', { exact: true }).fill('真实浏览器保存配置与价格，不调用供应商');
    const pending = page.waitForResponse(
      response => new URL(response.url()).pathname === configurationPath && response.request().method() === 'PUT'
    );
    await editor.getByRole('button', { name: '保存原生配置与价格', exact: true }).click();
    const response = await pending;
    expect(response.status()).toBe(200);
    const receipt = (await response.json()).data;
    expect(receipt.state).toBe('SAVED');
    expect(receipt.readState).toBe('MATCHED');
    expect(receipt.overrides.input_cost_per_token).toBe(editing ? '0.000005' : '0.000002');
    expect(receipt.overrides.output_cost_per_token).toBe('0.000004');
    expect(receipt.overrides.cache_read_input_token_cost).toBe(editing ? '0.000005' : '0');
    expect(receipt.overrides.input_cost_per_second).toBe('0.25');
    expect(receipt.overrides.off_peak_pricing.input_cost_per_token).toBe('0.000001');
    if (editing) expect(receipt.overrides).not.toHaveProperty('cache_creation_input_token_cost');
    for (const field of ['specification', 'deploymentId', 'apiBase', 'apiKey'])
      expect(receipt).not.toHaveProperty(field);
    await expect(editor).toHaveCount(0);
    const actualId = await nativeSql('select model_id from "LiteLLM_ProxyModelTable";');
    if (stableId) expect(actualId).toBe(stableId);
    stableId = actualId;
    expect(await nativeSql('select count(*) from "LiteLLM_ProxyModelTable";')).toBe('1');
  }
  expect(configurationWrites).toHaveLength(2);
  expect(configurationWrites[0].pricing.changes.input_cost_per_token).toEqual({
    action: 'SET',
    unit: 'CNY_PER_MILLION_TOKENS',
    amount: '2'
  });
  expect(configurationWrites[1].pricing.changes.output_cost_per_token).toEqual({ action: 'KEEP' });
  expect(configurationWrites[1].pricing.changes.cache_read_input_token_cost).toEqual({ action: 'INHERIT_INPUT' });
  expect(configurationWrites[1].pricing.changes.cache_creation_input_token_cost).toEqual({ action: 'CLEAR' });
  expect(
    await deployment.sql(
      'select count(*) from enterprise_ai_price_revision; select count(*) from enterprise_ai_operation; select enabled from enterprise_ai_model;'
    )
  ).toBe('0\n0\nf');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_model_configuration;')).toBe('2');
  const encrypted = await nativeSql('select credential_values::text from "LiteLLM_CredentialsTable";');
  for (const secret of secrets) expect(encrypted.includes(secret)).toBe(false);
  const nativeId = await deployment.compose(['ps', '-q', 'native-management']);
  const imageId = await deployment.docker(['container', 'inspect', '--format', '{{.Image}}', nativeId]);
  const manifest = JSON.parse(
    await deployment.compose(['exec', '-T', 'native-management', 'python', '/app/daswork/verify-runtime.py'])
  );
  const proofPath = testInfo.outputPath('native-runtime-proof.json');
  await writeFile(
    proofPath,
    JSON.stringify({
      containerId: nativeId,
      imageId,
      manifest,
      paidInferenceCalls: 0,
      scope:
        'MIG-05/06 direct credentials, current mapping, same-model configuration/price updates and readback; no activation or inference',
      formalLicensedEnterpriseAcceptance: false
    })
  );
  await testInfo.attach('native-runtime-proof.json', { path: proofPath, contentType: 'application/json' });
});

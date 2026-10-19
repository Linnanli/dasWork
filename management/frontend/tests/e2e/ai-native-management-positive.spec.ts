import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { NativeCredentialVersionView, NativePriceView, OperationView } from '../../src/api/enterprise/aiTypes.js';
import { type Enterprise, loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';

const contract = 'LITELLM_NATIVE_V1';
const mutation = (values: object) => ({ commandId: randomUUID(), reason: '真实原生浏览器隔离联调', ...values });
test.skip(
  process.env.MANAGEMENT_NATIVE_BROWSER !== 'true',
  'Requires an explicitly verified installed native runtime image'
);

async function nativeGet<T>(admin: Enterprise, path: string): Promise<T> {
  const response = await fetch(admin.deployment.baseURL + '/api' + path, {
    headers: { Authorization: 'Bearer ' + admin.token, clientid: 'enterprise-web', 'X-Daswork-AI-Contract': contract },
    signal: AbortSignal.timeout(30_000)
  });
  const body = await response.json();
  expect(response.status, path + ': ' + (body.errorCode ?? body.code)).toBe(200);
  expect(body.code).toBe(200);
  return body.data as T;
}

async function awaitRecovery(admin: Enterprise, id: string, code: string) {
  let latest: OperationView | undefined;
  await expect
    .poll(
      async () => {
        latest = (await admin.get('/enterprise/ai/operations/' + id)) as OperationView;
        return latest.state;
      },
      { timeout: 60_000 }
    )
    .toBe('RECOVERY_REQUIRED');
  expect(latest!.executionBackend).toBe('LITELLM_DB_API');
  expect(latest!.error?.code).toBe(code);
  expect(latest!.result).toBeNull();
  return latest!;
}

function submission(page: Page, path: string, expected: number) {
  return page
    .waitForResponse(response => {
      const request = response.request();
      return new URL(response.url()).pathname === '/api' + path && request.method() === 'POST';
    })
    .then(response => {
      expect(response.status(), path).toBe(expected);
      expect(response.request().headers()['x-daswork-ai-contract']).toBe(contract);
      return response.json();
    });
}

test('真实浏览器贯通凭据、原生映射和价格候选，保留未核验状态且不启用模型', async ({
  page,
  admin,
  deployment
}, testInfo) => {
  test.setTimeout(180_000);
  const caps = await admin.get('/enterprise/ai/capabilities');
  expect(caps.nativeCredentials.writeConfigured).toBe(true);
  const provider = await admin.post(
    '/enterprise/ai/providers',
    mutation({
      name: '原生浏览器来源',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  const model = await admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'browser-' + randomUUID().slice(0, 8), displayName: '原生浏览器候选' })
  );
  const providerPath = '/enterprise/ai/providers/' + provider.id,
    modelPath = '/enterprise/ai/models/' + model.id;
  const writes: Array<{ path: string; contract?: string }> = [];
  // Observe actual requests only. No page.route, response substitution or replay of a write.
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() === 'POST' &&
      [providerPath + '/credentials:replace', modelPath + '/revisions', modelPath + '/prices'].some(
        value => path === '/api' + value
      )
    ) {
      writes.push({ path, contract: request.headers()['x-daswork-ai-contract'] });
    }
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers&providerId=' + provider.id);
  await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  await page.getByRole('button', { name: '新建凭据版本', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: '新建 LiteLLM 凭据版本', exact: true });
  const secret = 'synthetic-browser-' + randomUUID();
  await dialog.getByLabel('新 API Key', { exact: true }).fill(secret);
  await dialog.getByLabel('原因', { exact: true }).fill('真实浏览器凭据输入，不发送模型请求');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByText(/预览有效至/)).toBeVisible();
  const credentialResponse = submission(page, providerPath + '/credentials:replace', 202);
  await dialog.getByRole('button', { name: /确认提交凭据$/ }).click();
  const acceptedCredential = (await credentialResponse).data;
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('operationId=' + acceptedCredential.operationId));
  await awaitRecovery(admin, acceptedCredential.operationId, 'NATIVE_ADOPTION_UNVERIFIED');
  const credentials = await nativeGet<{ items: NativeCredentialVersionView[]; total: number }>(
    admin,
    providerPath + '/credential-versions'
  );
  expect(credentials.total).toBe(1);
  const credential = credentials.items[0];
  expect(credential.writeAcknowledged).toBe(true);
  expect(credential.adoptionState).toBe('UNVERIFIED');
  expect(credential.nativeObservation?.presence).toBe('PRESENT');
  expect(await page.evaluate(value => JSON.stringify({ ...localStorage }).includes(value), secret)).toBe(false);

  await page.goto('/admin/models?modelId=' + model.id);
  await page.getByRole('tab', { name: 'LiteLLM 映射', exact: true }).click();
  await page.getByRole('button', { name: '新建 LiteLLM 映射', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '新建 LiteLLM 映射', exact: true });
  await dialog.getByLabel('Provider', { exact: true }).click();
  await page.getByRole('option', { name: provider.name, exact: true }).click();
  await dialog.getByLabel('固定 Provider 配置版本', { exact: true }).click();
  await page.getByRole('option', { name: /配置 1 · https:\/\/api.provider.test\/v1/ }).click();
  await dialog.getByLabel('固定 LiteLLM 凭据版本', { exact: true }).click();
  await page
    .getByRole('option', { name: '凭据 ' + credential.credentialVersion + ' · 已收到回执，采用待核验', exact: true })
    .click();
  await dialog.getByLabel('上游模型标识', { exact: true }).fill('offline-contract-fixture');
  await dialog.getByLabel('上游版本或别名', { exact: true }).fill('fixture-1');
  await dialog.getByLabel('输入类型', { exact: true }).click();
  await page.getByRole('option', { name: 'TEXT', exact: true }).click();
  await dialog.getByLabel('输入类型', { exact: true }).press('Escape');
  await dialog.getByLabel('上下文 token 上限', { exact: true }).fill('32768');
  await dialog.getByLabel('最大输出 token', { exact: true }).fill('4096');
  await dialog.getByLabel('原因', { exact: true }).fill('固定原生回执对应的完整映射');
  const mappingResponse = submission(page, modelPath + '/revisions', 200);
  await dialog.getByRole('button', { name: /保存为原生映射草稿$/ }).click();
  const mapping = (await mappingResponse).data;
  await expect(dialog).toHaveCount(0);
  expect(mapping.modelVersion).toBe('2');
  expect(mapping.revision.missingFields).toEqual([]);
  expect(mapping.revision.credentialSourceState).toBe('ACKNOWLEDGED_ADOPTION_UNVERIFIED');

  await page.getByRole('tab', { name: 'LiteLLM 价格', exact: true }).click();
  await page.getByRole('button', { name: '登记 LiteLLM 价格候选', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '登记 LiteLLM 价格候选', exact: true });
  await dialog.getByLabel('固定原生映射版本', { exact: true }).click();
  await page.getByRole('option', { name: '映射 ' + mapping.revision.revision, exact: true }).click();
  await expect(dialog.getByLabel('声明币种', { exact: true })).toHaveValue('CNY');
  for (const [label, amount] of [
    ['输入 token', '0.000001'],
    ['输出 token', '0.000002'],
    ['缓存读取 token', '0.0000001']
  ]) {
    await dialog.getByLabel(label + '成本（CNY / token）', { exact: true }).fill(amount);
  }
  const catalog = JSON.parse(
    await readFile(
      new URL('../../../backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json', import.meta.url),
      'utf8'
    )
  );
  await dialog.getByLabel('成本目录标识', { exact: true }).fill(catalog.catalogId);
  await dialog.getByLabel('成本目录版本', { exact: true }).fill(catalog.catalogVersion);
  await dialog.getByLabel('成本目录内容摘要（SHA256）', { exact: true }).fill(catalog.catalogSha256);
  await dialog.getByLabel('三项成本的共同依据标题', { exact: true }).fill('合成浏览器价格依据');
  await dialog.getByLabel('冻结的价格依据原文', { exact: true }).fill('仅用于隔离浏览器联调，不证明实际人民币定价。');
  await dialog.getByLabel('价格依据链接', { exact: true }).fill('https://offline-contract.invalid/pricing');
  await dialog.getByLabel('依据采集时间（UTC）', { exact: true }).fill('2026-10-01T00:00:00Z');
  await dialog.getByLabel('最早可激活时间（UTC）', { exact: true }).fill('2026-10-16T00:00:00Z');
  await dialog.getByLabel('原因', { exact: true }).fill('真实浏览器登记独立价格候选');
  const priceResponse = submission(page, modelPath + '/prices', 202);
  await dialog.getByRole('button', { name: /保存价格并受理注册$/ }).click();
  const acceptedPrice = (await priceResponse).data;
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('operationId=' + acceptedPrice.operationId));
  await awaitRecovery(admin, acceptedPrice.operationId, 'NATIVE_MODEL_CNY_SOURCE_UNVERIFIED');
  const price = await nativeGet<NativePriceView>(admin, modelPath + '/prices/1');
  expect(price.evidenceStatus).toBe('PROVIDED_UNVERIFIED');
  expect(price.costCatalogState).toBe('DECLARED_UNVERIFIED');
  expect(price.nativeCostObservation?.declaredRatesMatch).toBe(true);
  expect(price.nativeCostObservation?.catalogDeclarationMatches).toBe(true);
  expect(price.nativeCostObservation?.currencyEvidence).toBe('UNVERIFIED');
  expect(price.nativeCostObservation?.freezeState).toBe('UNVERIFIED');
  expect(price.nativeCostObservation?.pricing).toEqual({
    input_cost_per_token: '0.000001',
    output_cost_per_token: '0.000002',
    cache_read_input_token_cost: '0.0000001'
  });
  const current = await admin.get(modelPath);
  expect(current.enabled).toBe(false);
  expect(current.active).toBeNull();
  expect(writes).toEqual(
    [providerPath + '/credentials:replace', modelPath + '/revisions', modelPath + '/prices'].map(path => ({
      path: '/api' + path,
      contract
    }))
  );
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('2');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_model_cost_sample')).toBe('1');
  expect(await deployment.sql('select count(*) from enterprise_ai_price_item')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_provider_secret_version')).toBe('0');
  expect(await deployment.sql('select current_credential_version is null from enterprise_ai_provider')).toBe('t');
  const nativeRows = await deployment.compose(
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
    'select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable";'
  );
  expect(nativeRows).toBe('1\n1');
  const credentialsEncrypted = await deployment.compose(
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
    'select credential_values::text from "LiteLLM_CredentialsTable";'
  );
  expect(credentialsEncrypted.includes(secret)).toBe(false);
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
      formalLicensedEnterpriseAcceptance: false
    })
  );
  await testInfo.attach('native-runtime-proof.json', { path: proofPath, contentType: 'application/json' });
});

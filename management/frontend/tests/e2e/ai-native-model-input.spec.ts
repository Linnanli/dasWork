import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { NativeRevisionView } from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const contract = 'LITELLM_NATIVE_V1';
const mutation = (values: object) => ({ commandId: randomUUID(), reason: '原生映射输入页面测试', ...values });
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

async function open(page: Page, modelId: string): Promise<Locator> {
  await page.goto('/admin/models?modelId=' + modelId);
  await page.getByRole('tab', { name: 'LiteLLM 映射', exact: true }).click();
  await page.getByRole('button', { name: '新增 LiteLLM 配置与价格', exact: true }).click();
  return page.getByRole('dialog', { name: '新增 LiteLLM 配置与价格', exact: true });
}

test('原生映射真实提交在缺少 Provider 原生关联时拒绝且不产生旧意图', async ({ page, admin, deployment }) => {
  const provider = await admin.post(
    '/enterprise/ai/providers',
    mutation({
      name: '空原生来源',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  const model = await admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'native-' + randomUUID().slice(0, 8), displayName: '原生映射输入' })
  );
  await loginPage(page, 'test.admin');
  const dialog = await open(page, model.id);
  await dialog.getByLabel('Provider', { exact: true }).click();
  await page.getByRole('option', { name: '空原生来源', exact: true }).click();
  await dialog.getByLabel('固定 Provider 配置版本', { exact: true }).click();
  await page.getByRole('option', { name: /配置 1 · https:\/\/api.provider.test\/v1/ }).click();
  await expect(dialog.getByLabel('固定 LiteLLM 凭据版本', { exact: true })).toHaveCount(0);
  await dialog.getByLabel('原因', { exact: true }).fill('无原生关联不可提交');
  const pending = page.waitForResponse(
    r => new URL(r.url()).pathname.endsWith('/models/' + model.id + '/mapping') && r.request().method() === 'PUT'
  );
  await dialog.getByRole('button', { name: /仅保存业务映射草稿$/ }).click();
  expect((await pending).status()).toBe(409);
  await expect(
    dialog.getByText('原生凭据来源尚未确认或已关闭，不能使用旧卷凭据替代', { exact: true }).first()
  ).toBeVisible();
  expect(await deployment.sql('select count(*) from enterprise_ai_native_model_mapping')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  expect(
    await deployment.sql("select count(*) from enterprise_command where command_type='AI_NATIVE_MODEL_MAPPING_SAVE'")
  ).toBe('0');
});

test('响应夹具：原生关联、版本冲突重读及未知结果原编号恢复均使用原生映射合同', async ({ page, admin, deployment }) => {
  const provider = await admin.post(
    '/enterprise/ai/providers',
    mutation({
      name: '原生映射响应夹具',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  const model = await admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'native-' + randomUUID().slice(0, 8), displayName: '原生映射响应夹具' })
  );
  const at = '2026-10-15T12:00:00Z';
  let legacySourceReads = 0,
    legacyWrites = 0,
    queries = 0,
    currentVersion = '1';
  const bodies: Array<Record<string, unknown>> = [];
  let saved: NativeRevisionView | undefined;
  const pageResult = (items: unknown[]) => ({
    code: 200,
    data: { items, total: items.length, page: 1, pageSize: 20, asOf: at }
  });
  await page.route('**/api/enterprise/ai/providers/' + provider.id + '/config-revisions*', route =>
    route.fulfill({
      json: pageResult([
        {
          providerId: provider.id,
          revision: '1',
          protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
          endpoint: 'https://api.provider.test/v1',
          createdAt: at
        },
        {
          providerId: provider.id,
          revision: '2',
          protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
          endpoint: 'https://api.provider.test/v2',
          createdAt: at
        }
      ])
    })
  );
  await page.route('**/api/enterprise/ai/providers/' + provider.id + '/credential-versions*', route => {
    legacySourceReads++;
    return route.abort();
  });
  await page.route(new RegExp('/api/enterprise/ai/models/' + model.id + '(?:\\?.*)?$'), route =>
    route.fulfill({ json: { code: 200, data: { ...model, version: currentVersion } } })
  );
  await page.route('**/api/enterprise/ai/models/' + model.id + '/revisions*', async route => {
    const req = route.request();
    if (req.headers()['x-daswork-ai-contract'] !== contract) {
      if (req.method() !== 'GET') legacyWrites++;
      return route.continue();
    }
    expect(req.method()).toBe('GET');
    return route.fulfill({ json: pageResult(saved ? [saved] : []) });
  });
  await page.route('**/api/enterprise/ai/models/' + model.id + '/mapping', async route => {
    const req = route.request();
    expect(req.headers()['x-daswork-ai-contract']).toBe(contract);
    if (req.method() === 'GET')
      return route.fulfill({
        json: {
          code: 200,
          data: {
            contractVersion: contract,
            executionBackend: 'LITELLM_DB_API',
            modelId: model.id,
            modelVersion: currentVersion,
            mapping: saved ?? null
          }
        }
      });
    expect(req.method()).toBe('PUT');
    const body = req.postDataJSON() as Record<string, unknown>;
    bodies.push(body);
    if (bodies.length === 1) {
      currentVersion = '2';
      return route.fulfill({ status: 409, json: { code: 409, message: '模型版本已经变化' } });
    }
    if (bodies.length === 2) return route.fulfill({ status: 503, json: { code: 503, message: '映射提交结果未知' } });
    currentVersion = '3';
    saved = {
      contractVersion: contract,
      executionBackend: 'LITELLM_DB_API',
      modelId: model.id,
      revision: '201',
      providerId: provider.id,
      providerConfigVersion: '2',
      credentialVersion: null,
      nativeCredentialName: 'dw-provider-' + provider.id + '-managed',
      upstreamModel: 'synthetic-m07',
      upstreamVersionOrAlias: null,
      inputTypes: [],
      contextTokens: null,
      maxOutputTokens: null,
      requiredCapabilities: [],
      configDigest: 'a'.repeat(64),
      missingFields: ['upstreamVersionOrAlias', 'inputTypes', 'contextTokens', 'maxOutputTokens'],
      retiredAt: null,
      credentialSourceState: 'BOUND_CONFIGURATION_UNVERIFIED'
    };
    return route.fulfill({
      json: {
        code: 200,
        data: { contractVersion: contract, executionBackend: 'LITELLM_DB_API', modelVersion: '3', revision: saved }
      }
    });
  });
  await page.route('**/api/enterprise/commands/*', async route => {
    queries++;
    expect(route.request().method()).toBe('GET');
    expect(route.request().url().endsWith(String(bodies[1].commandId))).toBe(true);
    return route.fulfill({ status: 404, json: { code: 404, message: '尚未查到原命令' } });
  });
  await loginPage(page, 'test.admin');
  const dialog = await open(page, model.id);
  await dialog.getByLabel('Provider', { exact: true }).click();
  await page.getByRole('option', { name: '原生映射响应夹具', exact: true }).click();
  await dialog.getByLabel('固定 Provider 配置版本', { exact: true }).click();
  await page.getByRole('option', { name: /配置 1 · https:\/\/api.provider.test\/v1/ }).click();
  await dialog.getByLabel('固定 Provider 配置版本', { exact: true }).click();
  await page.getByRole('option', { name: /配置 2 · https:\/\/api.provider.test\/v2/ }).click();
  await expect(dialog.getByLabel('固定 LiteLLM 凭据版本', { exact: true })).toHaveCount(0);
  await dialog.getByLabel('上游模型标识', { exact: true }).fill('synthetic-m07');
  await dialog.getByLabel('原因', { exact: true }).fill('原生映射命令响应夹具');
  await dialog.getByRole('button', { name: /仅保存业务映射草稿$/ }).click();
  await expect(dialog.getByText('模型版本已经变化', { exact: true }).first()).toBeVisible();
  await dialog.getByRole('button', { name: '读取当前模型后重新确认', exact: true }).click();
  await expect(dialog.getByText(/已读取模型版本 2/)).toBeVisible();
  await expect(dialog.getByLabel('上游模型标识', { exact: true })).toHaveValue('synthetic-m07');
  await dialog.getByRole('button', { name: /仅保存业务映射草稿$/ }).click();
  await expect(dialog.getByLabel('上游模型标识', { exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const pane = page.getByRole('tabpanel', { name: 'LiteLLM 映射', exact: true });
  await expect(pane.getByRole('button', { name: '201', exact: true })).toBeVisible();
  expect(bodies).toHaveLength(3);
  expect(bodies[0].expectedVersion).toBe('1');
  expect(bodies[1]).toEqual({
    contractVersion: contract,
    executionBackend: 'LITELLM_DB_API',
    commandId: expect.any(String),
    reason: '原生映射命令响应夹具',
    expectedVersion: '2',
    baseRevision: null,
    providerId: provider.id,
    providerConfigVersion: '2',
    upstreamModel: 'synthetic-m07',
    upstreamVersionOrAlias: null,
    inputTypes: [],
    requiredCapabilities: [],
    contextTokens: null,
    maxOutputTokens: null
  });
  expect(bodies[1]).not.toHaveProperty('nativeCredentialName');
  expect(bodies[1]).not.toHaveProperty('credentialVersion');
  await expect(pane.getByText(/原生凭据关联 dw-provider-/)).toBeVisible();
  expect(bodies[0].commandId).not.toBe(bodies[1].commandId);
  expect(bodies[2]).toEqual(bodies[1]);
  expect(legacySourceReads).toBe(0);
  expect(legacyWrites).toBe(0);
  expect(queries).toBe(1);
  // Only UI/transport responses were substituted; no real native mapping write is claimed.
  expect(await deployment.sql('select count(*) from enterprise_ai_native_model_mapping')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
});

import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const contract = 'LITELLM_NATIVE_V1';
const key = '  synthetic-native-input-中文  ';
const mutation = (values: object) => ({ commandId: randomUUID(), reason: '原生输入页面测试', ...values });
/** Presentation/transport fixtures only. Actual command transactions and native HTTP have separate integration tests. */
async function configured(page: Page, base: Record<string, unknown>) {
  const data = {
    ...base,
    nativeCredentials: {
      contractVersion: contract,
      executionBackend: 'LITELLM_DB_API',
      writeConfigured: true,
      resubmitConfigured: true,
      adoptionReady: false,
      deleteReady: false,
      protocolProfiles: ['OPENAI_CHAT_COMPLETIONS_V1'],
      fieldNames: ['apiKey'],
      blockedReasons: []
    }
  };
  await page.route('**/api/enterprise/ai/capabilities', route => route.fulfill({ json: { code: 200, data } }));
}
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
async function openCreate(page: Page, providerId: string) {
  await page.goto('/admin/models?tab=providers&providerId=' + providerId);
  await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  await page.getByRole('button', { name: '新建凭据版本', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建 LiteLLM 凭据版本', exact: true });
  await expect(dialog.getByLabel('新 API Key', { exact: true })).toBeEnabled();
  return dialog;
}

test('输入夹具：P08 只发送一次，立即清空输入，404 后仅查询原编号', async ({ page, admin, deployment }) => {
  const provider = await admin.post(
    '/enterprise/ai/providers',
    mutation({
      name: '原生输入供应商',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  await configured(page, await admin.get('/enterprise/ai/capabilities'));
  await loginPage(page, 'test.admin');
  let writes = 0,
    identifier = '',
    legacy = 0,
    reads = 0;
  const operationId = randomUUID();
  let release!: () => void;
  const held = new Promise<void>(done => {
    release = done;
  });
  await page.route('**/api/enterprise/ai/providers/' + provider.id + '/credentials:replace', async route => {
    writes++;
    if (route.request().headers()['x-daswork-ai-contract'] !== contract) legacy++;
    const body = route.request().postDataJSON();
    identifier = body.commandId;
    expect(body.contractVersion).toBe(contract);
    expect(body.executionBackend).toBe('LITELLM_DB_API');
    expect(body.fields).toEqual([{ name: 'apiKey', action: 'REPLACE', value: key }]);
    expect(body.expectedVersion).toBe(provider.version);
    expect(body.baseCredentialVersion).toBeNull();
    await held;
    await route.fulfill({ status: 503, json: { code: 503, message: '测试响应丢失' } });
  });
  await page.route('**/api/enterprise/commands/*', async route => {
    reads++;
    expect(route.request().method()).toBe('GET');
    expect(route.request().url().endsWith(identifier)).toBe(true);
    if (reads === 1) return route.fulfill({ status: 404, json: { code: 404, message: '尚未查到' } });
    await route.fulfill({
      json: {
        code: 200,
        data: {
          commandId: identifier,
          result: {
            commandId: identifier,
            operationId,
            targetId: provider.id,
            kind: 'CREDENTIAL_REPLACE',
            state: 'ACCEPTED',
            acceptedAt: new Date().toISOString(),
            pollAfterSeconds: 2
          }
        }
      }
    });
  });
  const dialog = await openCreate(page, provider.id);
  await dialog.getByLabel('新 API Key', { exact: true }).fill(key);
  await dialog.getByLabel('原因', { exact: true }).fill('完整输入测试');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByText(/预览有效至/)).toBeVisible();
  await dialog.getByRole('button', { name: /确认提交凭据/ }).click();
  await expect.poll(() => writes).toBe(1);
  await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue('');
  await expect(dialog.getByLabel('原因', { exact: true })).toHaveValue('');
  release();
  await dialog.getByRole('button', { name: /查询原操作结果/ }).click();
  await expect(dialog.getByText(/尚未查到原命令记录/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: /重试|重发/ })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /确认提交凭据/ })).toBeDisabled();
  await dialog.getByRole('button', { name: /查询原操作结果/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('operationId=' + operationId));
  expect(writes).toBe(1);
  expect(legacy).toBe(0);
  expect(reads).toBe(2);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_provider_credential')).toBe('0');
  expect(await page.evaluate(value => JSON.stringify({ ...localStorage }).includes(value), key)).toBe(false);
});

for (const changed of [false, true])
  test(`输入夹具：O08 ${changed ? '版本变化清除并拒绝发送' : '重读后新编号绑定原操作'}`, async ({ page, admin }) => {
    expect((await admin.get('/enterprise/ai/capabilities')).nativeCredentials.writeConfigured).toBe(false);
    await configured(page, await admin.get('/enterprise/ai/capabilities'));
    await loginPage(page, 'test.admin');
    const operationId = randomUUID(),
      originCommandId = randomUUID(),
      providerId = '42';
    let reads = 0,
      writes = 0;
    await page.route('**/api/enterprise/ai/operations/' + operationId, async route => {
      reads++;
      await route.fulfill({
        json: {
          code: 200,
          data: {
            id: operationId,
            kind: 'CREDENTIAL_REPLACE',
            targetId: providerId,
            executionBackend: 'LITELLM_DB_API',
            originCommandId,
            version: changed && reads > 1 ? '8' : '7',
            state: 'RUNNING',
            phase: 'WAITING_FOR_SECRET',
            desiredRevision: '3',
            previousRevision: null,
            releaseId: null,
            result: null,
            error: null,
            cleanupState: 'NOT_REQUIRED',
            updatedAt: new Date().toISOString(),
            retryAfterSeconds: 10,
            allowedActions: ['RESUBMIT_SECRET']
          }
        }
      });
    });
    await page.route('**/api/enterprise/ai/operations/' + operationId + '/credentials:resubmit', async route => {
      writes++;
      expect(route.request().headers()['x-daswork-ai-contract']).toBe(contract);
      const body = route.request().postDataJSON();
      expect(body.originCommandId).toBe(originCommandId);
      expect(body.commandId).not.toBe(originCommandId);
      expect(body.expectedVersion).toBe('7');
      expect(body.fields).toEqual([{ name: 'apiKey', action: 'REPLACE', value: key }]);
      await route.fulfill({
        status: 202,
        json: {
          code: 200,
          data: {
            commandId: body.commandId,
            operationId,
            targetId: providerId,
            kind: 'CREDENTIAL_REPLACE',
            state: 'ACCEPTED',
            acceptedAt: new Date().toISOString(),
            pollAfterSeconds: 2
          }
        }
      });
    });
    await page.goto('/admin/models?operationId=' + operationId);
    await page.getByRole('button', { name: '同值重输凭据', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '同值重输 LiteLLM 凭据', exact: true });
    await expect(dialog.getByLabel('原 API Key', { exact: true })).toBeEnabled();
    await dialog.getByLabel('原 API Key', { exact: true }).fill(key);
    await dialog.getByLabel('原因', { exact: true }).fill('同值恢复');
    await dialog.getByRole('button', { name: /确认提交凭据/ }).click();
    if (changed) {
      await expect(
        dialog.getByText('原操作已变化，输入已清除。请核对当前进度后重新确认。', { exact: true })
      ).toBeVisible();
      await expect(dialog.getByLabel('原 API Key', { exact: true })).toHaveValue('');
      expect(writes).toBe(0);
    } else {
      await expect(dialog).toHaveCount(0);
      expect(writes).toBe(1);
    }
    expect(reads).toBeGreaterThanOrEqual(2);
  });

test('输入夹具：关闭需要放弃确认，重开不恢复秘密，空值无法提交', async ({ page, admin }) => {
  const provider = await admin.post(
    '/enterprise/ai/providers',
    mutation({
      name: '清除输入供应商',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  await configured(page, await admin.get('/enterprise/ai/capabilities'));
  await loginPage(page, 'test.admin');
  let writes = 0;
  page.on('request', request => {
    if (request.url().includes('/credentials:replace')) writes++;
  });
  let dialog = await openCreate(page, provider.id);
  await dialog.getByLabel('新 API Key', { exact: true }).fill(key);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '放弃并清除输入', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue(key);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await dialog.getByRole('button', { name: '放弃并清除输入', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '新建凭据版本', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '新建 LiteLLM 凭据版本', exact: true });
  await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue('');
  await dialog.getByLabel('原因', { exact: true }).fill('拒绝空值');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByText(/预览有效至/)).toBeVisible();
  await dialog.getByRole('button', { name: /确认提交凭据/ }).click();
  await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  expect(writes).toBe(0);
});

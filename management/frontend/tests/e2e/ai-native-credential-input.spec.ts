import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const key = '  synthetic-direct-input-中文  ';
const contract = 'LITELLM_NATIVE_V1';
/** UI/transport fixtures only; native HTTP/PG behavior has separate integration evidence. */
async function configured(page: Page, base: Record<string, unknown>) {
  await page.route('**/api/enterprise/ai/capabilities', route => route.fulfill({ json: { code: 200, data: {
    ...base, nativeCredentials: { contractVersion: contract, executionBackend: 'LITELLM_DB_API',
      writeConfigured: true, resubmitConfigured: false, adoptionReady: false, deleteReady: false,
      protocolProfiles: ['OPENAI_CHAT_COMPLETIONS_V1'], fieldNames: ['apiKey'], blockedReasons: [] }
  } } }));
}
async function open(page: Page, providerId: string) {
  await page.goto('/admin/models?tab=providers&providerId=' + providerId);
  await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  await page.getByRole('button', { name: '保存凭据', exact: true }).click();
  return page.getByRole('dialog', { name: '保存 LiteLLM 凭据', exact: true });
}
const provider = (admin: { post(path: string, body: object): Promise<any> }) => admin.post('/enterprise/ai/providers', {
  commandId: randomUUID(), reason: '直接保存页面测试', name: '输入供应商', protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1', endpoint: 'https://api.provider.test/v1'
});
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

test('直接保存：双击只发一次，清空输入；查询存在仍待确认，主动新保存可覆盖', async ({ page, admin }) => {
  const item = await provider(admin); await configured(page, await admin.get('/enterprise/ai/capabilities'));
  await loginPage(page, 'test.admin');
  let writes = 0, reads = 0, legacy = 0;
  let release!: () => void; const held = new Promise<void>(done => { release = done; });
  page.on('request', request => { if (/credentials:(replace|resubmit)/.test(request.url())) legacy++; });
  await page.route('**/api/enterprise/ai/providers/' + item.id + '/credentials', async route => {
    const request = route.request(); expect(request.headers()['x-daswork-ai-contract']).toBe(contract);
    if (request.method() === 'GET') {
      reads++; return route.fulfill({ json: { code: 200, data: { contractVersion: contract, executionBackend: 'LITELLM_DB_API',
        providerId: item.id, nativeCredentialName: 'dw-provider-' + item.id + '-managed', presence: 'PRESENT', fieldNames: ['api_key'],
        scope: 'WORKER_LOCAL', observedAt: new Date().toISOString(), submittedValueConfirmed: false } } });
    }
    expect(request.method()).toBe('PUT'); writes++;
    expect(request.postDataJSON()).toEqual({ contractVersion: contract, executionBackend: 'LITELLM_DB_API', reason: '覆盖测试', apiKey: key });
    if (writes === 1) { await held; return route.fulfill({ status: 503, json: { code: 503, errorCode: 'NATIVE_CREDENTIAL_SAVE_UNCONFIRMED', msg: '保存结果待确认' } }); }
    await route.fulfill({ json: { code: 200, data: { contractVersion: contract, executionBackend: 'LITELLM_DB_API', providerId: item.id,
      nativeCredentialName: 'dw-provider-' + item.id + '-managed', state: 'SAVED', acknowledgedAt: new Date().toISOString() } } });
  });
  const dialog = await open(page, item.id);
  await dialog.getByLabel('新 API Key', { exact: true }).fill(key); await dialog.getByLabel('原因', { exact: true }).fill('覆盖测试');
  await dialog.getByRole('button', { name: '保存凭据', exact: true }).dblclick();
  await expect.poll(() => writes).toBe(1); await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue('');
  release(); await expect(dialog.getByRole('button', { name: '重新输入后覆盖保存', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: '查询当前凭据', exact: true }).click();
  await expect(dialog.getByText('当前进程发现凭据', { exact: true })).toBeVisible();
  await expect(dialog.getByText('凭据已保存', { exact: true })).toHaveCount(0); expect(writes).toBe(1); expect(reads).toBe(1);
  await dialog.getByLabel('新 API Key', { exact: true }).fill(key); await dialog.getByLabel('原因', { exact: true }).fill('覆盖测试');
  await dialog.getByRole('button', { name: '重新输入后覆盖保存', exact: true }).click();
  await expect(dialog.getByText('凭据已保存', { exact: true })).toBeVisible(); expect(writes).toBe(2); expect(legacy).toBe(0);
});

test('直接保存：关闭清除输入，重开不恢复，旧保存及恢复接口返回 410', async ({ page, admin }) => {
  const item = await provider(admin); await configured(page, await admin.get('/enterprise/ai/capabilities')); await loginPage(page, 'test.admin');
  let dialog = await open(page, item.id); await dialog.getByLabel('新 API Key', { exact: true }).fill(key);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await dialog.getByRole('button', { name: '放弃并清除输入', exact: true }).click();
  await page.getByRole('button', { name: '保存凭据', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '保存 LiteLLM 凭据', exact: true });
  await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue('');
  for (const path of ['/providers/' + item.id + '/credentials:replace', '/operations/' + randomUUID() + '/credentials:resubmit']) {
    const response = await fetch(admin.deployment.baseURL + '/api/enterprise/ai' + path, {
      method: 'POST', headers: { Authorization: 'Bearer ' + admin.token, 'Content-Type': 'application/json', 'X-Daswork-AI-Contract': contract }, body: '{}'
    });
    expect(response.status).toBe(410);
  }
});

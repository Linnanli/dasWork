import { randomUUID } from 'node:crypto';
import type { SessionKeySyncView } from '../../src/api/enterprise/sessionKeySyncTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const path = '/enterprise/ai/grants/ENTERPRISE/1/session-sync';
const initial = (): SessionKeySyncView => ({ contractVersion: 'LITELLM_SESSION_V1', schemaVersion: 'NATIVE_SESSION_KEY_SYNC_V1',
  subject: { type: 'ENTERPRISE', id: '1' }, batchId: randomUUID(), sessions: 3, keyIdentityUnknown: 0, nativeReadbackMatched: 1,
  writeUnknown: 1, retryRequired: 1, pending: 0, effectivenessState: 'UNVERIFIED', failureCodes: ['NATIVE_KEY_UPDATE_RESULT_UNKNOWN'], asOf: new Date().toISOString() });

test('响应夹具：显示部分及未知结果，只在管理员点击时核对，刷新和等待不重发', async ({ page, admin }) => {
  let posts = 0; const value = initial();
  await page.route('**/api' + path + '*', async route => {
    const request = route.request();
    expect(request.headers()['x-daswork-ai-contract']).toBe('LITELLM_SESSION_V1');
    if (request.method() === 'POST') {
      posts++; expect(request.url().endsWith(':reconcile')).toBe(true); expect(request.postDataJSON()).toEqual({});
      value.nativeReadbackMatched = 3; value.writeUnknown = 0; value.retryRequired = 0; value.failureCodes = [];
    }
    await route.fulfill({ json: { code: 200, data: value } });
  });
  await loginPage(page, 'test.admin'); await page.goto('/admin/models?tab=grants');
  const panel = page.locator('.ant-card').filter({ has: page.getByText('会话 Key 授权同步', { exact: true }) }).last();
  await expect(panel.getByText('撤销未完成，请重试', { exact: true })).toBeVisible();
  await expect(panel.getByText('原写入结果未知', { exact: true })).toBeVisible(); expect(posts).toBe(0);
  await panel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click(); expect(posts).toBe(0);
  await panel.getByRole('button', { name: '核对并重试会话授权', exact: true }).click();
  await expect(panel.getByText('原生配置回读匹配；网关执行生效尚未验证', { exact: true })).toBeVisible();
  expect(posts).toBe(1); await panel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click(); expect(posts).toBe(1);
  await expect(page.getByText('旧 Team / 任务 Key 同步记录（原范围）', { exact: true })).toBeVisible();
});

test('响应夹具：手动核对丢响应保留原结果、不强退；再次点击才查询补齐', async ({ page, admin }) => {
  let posts = 0; const value = initial();
  await page.route('**/api' + path + '*', async route => {
    if (route.request().method() === 'POST') {
      posts++;
      if (posts === 1) { await route.fulfill({ status: 503, json: { code: 503, message: '原发送结果未知，请核对原进程' } }); return; }
    }
    await route.fulfill({ json: { code: 200, data: value } });
  });
  await loginPage(page, 'test.admin'); await page.goto('/admin/models?tab=grants');
  const button = page.getByRole('button', { name: '核对并重试会话授权', exact: true });
  await button.click(); await expect(page.getByText('原发送结果未知，请核对原进程', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/tab=grants/); expect(posts).toBe(1);
  await page.getByRole('button', { name: '刷新会话同步状态', exact: true }).click(); expect(posts).toBe(1);
  await button.click(); expect(posts).toBe(2);
});

import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { GrantView } from '../../src/api/enterprise/aiTypes.js';
import type { SessionKeySyncView } from '../../src/api/enterprise/sessionKeySyncTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const path = '/enterprise/ai/grants/ENTERPRISE/1/session-sync';
const grantPath = '/enterprise/ai/grants/ENTERPRISE/1';
const grantValue = (version: number): GrantView => ({
  subjectType: 'ENTERPRISE',
  subjectId: '1',
  version: String(version),
  allowMode: 'EXPLICIT',
  allowModelIds: [],
  denyModelIds: [],
  ancestors: [],
  denied: [],
  effectiveModelIds: [String(10000 + version)],
  policyEpoch: String(20000 + version),
  organizationVersion: String(30000 + version)
});
async function expectGrant(page: Page, version: number) {
  const value = grantValue(version);
  const row = (label: string) => page.getByRole('row').filter({ has: page.getByText(label, { exact: true }) });
  await expect(row('有效模型集合')).toContainText(value.effectiveModelIds[0]);
  await expect(row('policyEpoch')).toContainText(value.policyEpoch);
  await expect(row('组织版本')).toContainText(value.organizationVersion);
}
const initial = (): SessionKeySyncView => ({
  contractVersion: 'LITELLM_SESSION_V1',
  schemaVersion: 'NATIVE_SESSION_KEY_SYNC_V1',
  subject: { type: 'ENTERPRISE', id: '1' },
  batchId: randomUUID(),
  sessions: 3,
  keyIdentityUnknown: 0,
  nativeReadbackMatched: 1,
  writeUnknown: 1,
  retryRequired: 1,
  pending: 0,
  effectivenessState: 'UNVERIFIED',
  failureCodes: ['NATIVE_KEY_UPDATE_RESULT_UNKNOWN'],
  asOf: new Date().toISOString()
});

test('响应夹具：显示部分及未知结果，只在管理员点击时核对，刷新和等待不重发', async ({ page, admin }) => {
  let posts = 0;
  const value = initial();
  await page.route('**/api' + path + '*', async route => {
    const request = route.request();
    expect(request.headers()['x-daswork-ai-contract']).toBe('LITELLM_SESSION_V1');
    if (request.method() === 'POST') {
      posts++;
      expect(request.url().endsWith(':reconcile')).toBe(true);
      expect(request.postDataJSON()).toEqual({});
      value.nativeReadbackMatched = 3;
      value.writeUnknown = 0;
      value.retryRequired = 0;
      value.failureCodes = [];
    }
    await route.fulfill({ json: { code: 200, data: value } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants');
  const panel = page
    .locator('.ant-card')
    .filter({ has: page.getByText('会话 Key 授权同步', { exact: true }) })
    .last();
  await expect(panel.getByText('撤销未完成，请重试', { exact: true })).toBeVisible();
  await expect(panel.getByText('原写入结果未知', { exact: true })).toBeVisible();
  expect(posts).toBe(0);
  await panel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
  expect(posts).toBe(0);
  await panel.getByRole('button', { name: '核对并重试会话授权', exact: true }).click();
  await expect(panel.getByText('原生配置回读匹配；网关执行生效尚未验证', { exact: true })).toBeVisible();
  expect(posts).toBe(1);
  await panel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
  expect(posts).toBe(1);
  await expect(page.getByText('旧 Team / 任务 Key 同步记录（原范围）', { exact: true })).toBeVisible();
});

test('响应夹具：手动核对丢响应保留原结果、不强退；再次点击才查询补齐', async ({ page, admin }) => {
  let posts = 0;
  const value = initial();
  await page.route('**/api' + path + '*', async route => {
    if (route.request().method() === 'POST') {
      posts++;
      if (posts === 1) {
        await route.fulfill({ status: 503, json: { code: 503, message: '原发送结果未知，请核对原进程' } });
        return;
      }
    }
    await route.fulfill({ json: { code: 200, data: value } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants');
  const button = page.getByRole('button', { name: '核对并重试会话授权', exact: true });
  await button.click();
  await expect(page.getByText('原发送结果未知，请核对原进程', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/tab=grants/);
  expect(posts).toBe(1);
  await page.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
  expect(posts).toBe(1);
  await button.click();
  expect(posts).toBe(2);
});

test('响应夹具：页面重新读取、同步刷新和明确核对都更新当前授权，读取不重发', async ({ page, admin }) => {
  let version = 1,
    grantReads = 0,
    syncReads = 0,
    posts = 0;
  const value = initial();
  await page.route('**/api' + grantPath, async route => {
    expect(route.request().method()).toBe('GET');
    grantReads++;
    await route.fulfill({ json: { code: 200, data: grantValue(version) } });
  });
  await page.route('**/api' + path + '*', async route => {
    if (route.request().method() === 'POST') {
      posts++;
      version = 4;
      value.nativeReadbackMatched = 3;
      value.writeUnknown = 0;
      value.retryRequired = 0;
      value.failureCodes = [];
    } else syncReads++;
    await route.fulfill({ json: { code: 200, data: value } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants');
  await expectGrant(page, 1);
  expect([grantReads, syncReads, posts]).toEqual([1, 1, 0]);
  version = 2;
  await page.getByRole('button', { name: '重新读取', exact: true }).click();
  await expectGrant(page, 2);
  expect([grantReads, syncReads, posts]).toEqual([2, 2, 0]);
  version = 3;
  await page.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
  await expectGrant(page, 3);
  expect([grantReads, syncReads, posts]).toEqual([3, 3, 0]);
  await page.getByRole('button', { name: '核对并重试会话授权', exact: true }).click();
  await expectGrant(page, 4);
  await expect(page.getByText('原生配置回读匹配；网关执行生效尚未验证', { exact: true })).toBeVisible();
  expect([grantReads, syncReads, posts]).toEqual([4, 4, 1]);
});

test('响应夹具：迟到的成对读取不覆盖重新读取，失败清旧结果且可明确恢复', async ({ page, admin }) => {
  let version = 1,
    fail = false,
    hold = false,
    posts = 0;
  let release: (() => void) | undefined;
  let held = false;
  await page.route('**/api' + grantPath, async route => {
    if (fail) {
      await route.fulfill({ status: 503, json: { code: 503, message: '当前授权来源暂不可用' } });
      return;
    }
    await route.fulfill({ json: { code: 200, data: grantValue(version) } });
  });
  await page.route('**/api' + path + '*', async route => {
    if (route.request().method() === 'POST') posts++;
    const data = initial();
    if (hold) {
      hold = false;
      held = true;
      await new Promise<void>(resolve => {
        release = resolve;
      });
      data.nativeReadbackMatched = 0;
      data.pending = 1;
    }
    await route.fulfill({ json: { code: 200, data } });
  });
  try {
    await loginPage(page, 'test.admin');
    await page.goto('/admin/models?tab=grants');
    await expectGrant(page, 1);
    version = 2;
    hold = true;
    await page.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
    await expect.poll(() => held).toBe(true);
    await expect(page.getByText('有效模型集合', { exact: true })).toHaveCount(0);
    version = 3;
    await page.getByRole('button', { name: '重新读取', exact: true }).click();
    await expectGrant(page, 3);
    const lateResponse = page.waitForResponse(response => response.url().endsWith(path));
    release!();
    release = undefined;
    await (await lateResponse).finished();
    await page.evaluate(
      () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    );
    await expectGrant(page, 3);
    fail = true;
    await page.getByRole('button', { name: '重新读取', exact: true }).click();
    await expect(page.getByText('当前授权来源暂不可用', { exact: true })).toBeVisible();
    await expect(page.getByText('有效模型集合', { exact: true })).toHaveCount(0);
    await expect(page.getByText('本范围有效会话', { exact: true })).toHaveCount(0);
    fail = false;
    version = 4;
    await page.getByRole('button', { name: '重新读取', exact: true }).click();
    await expectGrant(page, 4);
    expect(posts).toBe(0);
  } finally {
    release?.();
  }
});

for (const boundary of ['grant', 'session'] as const) {
  test(`响应夹具：${boundary} 成对读取失权后清除授权及同步结果`, async ({ page, admin }) => {
    let denied = false,
      posts = 0;
    const reject = { status: 403, json: { code: 403, message: '授权管理范围已失效' } };
    await page.route('**/api' + grantPath, async route => {
      await route.fulfill(denied && boundary === 'grant' ? reject : { json: { code: 200, data: grantValue(1) } });
    });
    await page.route('**/api' + path + '*', async route => {
      if (route.request().method() === 'POST') posts++;
      await route.fulfill(denied && boundary === 'session' ? reject : { json: { code: 200, data: initial() } });
    });
    await loginPage(page, 'test.admin');
    await page.goto('/admin/models?tab=grants');
    await expectGrant(page, 1);
    denied = true;
    await page.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
    await expect(page.getByText('模型管理权限或会话已失效', { exact: true })).toBeVisible();
    await expect(page.getByText('有效模型集合', { exact: true })).toHaveCount(0);
    await expect(page.getByText('本范围有效会话', { exact: true })).toHaveCount(0);
    expect(posts).toBe(0);
  });
}

test('响应夹具：同步来源暂不可用仍可管理当前业务授权，重读保留表单输入', async ({ page, admin }) => {
  let version = 1,
    posts = 0;
  await page.route('**/api' + grantPath, route => route.fulfill({ json: { code: 200, data: grantValue(version) } }));
  await page.route('**/api' + path + '*', async route => {
    if (route.request().method() === 'POST') posts++;
    await route.fulfill({ status: 503, json: { code: 503, message: '会话同步来源暂不可用' } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants');
  await expectGrant(page, 1);
  await expect(page.getByText('会话同步来源暂不可用', { exact: true })).toBeVisible();
  await expect(page.getByText('本范围有效会话', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '编辑授权', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑模型授权', exact: true });
  await dialog.getByLabel('原因', { exact: true }).fill('保留未提交输入');
  version = 2;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expectGrant(page, 2);
  await expect(dialog.getByLabel('原因', { exact: true })).toHaveValue('保留未提交输入');
  expect(posts).toBe(0);
});

import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, loginPage, command, type Enterprise } from '../fixtures/enterprise.js';

const mutation = (fields: Record<string, unknown> = {}) => ({
  commandId: randomUUID(),
  reason: 'A04 浏览器验收',
  ...fields
});
async function provider(admin: Enterprise, name = '浏览器供应商') {
  return admin.post(
    '/enterprise/ai/providers',
    mutation({ name, protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1', endpoint: 'https://api.provider.test/v1' })
  );
}
async function model(admin: Enterprise) {
  return admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'browser-' + randomUUID().slice(0, 8), displayName: '浏览器草稿模型' })
  );
}
async function selectOption(page: Page, label: string, option: string) {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function openProvider(page: Page, id: string) {
  await page.goto('/admin/models?tab=providers&providerId=' + id);
  await expect(page.getByRole('button', { name: '编辑配置', exact: true })).toBeEnabled();
}
test('空目录显示真实接入门禁和唯一管理员入口', async ({ page, admin }) => {
  await loginPage(page, 'test.admin');
  await expect(page.getByRole('menuitem', { name: /模型与 Provider/ })).toHaveCount(1);
  await page.getByRole('menuitem', { name: /模型与 Provider/ }).click();
  await expect(page.getByRole('tab', { name: '模型目录', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Provider', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: '授权', exact: true })).toBeVisible();
  await expect(page.getByText('企业默认：无', { exact: false })).toBeVisible();
  await expect(page.getByText('在线资格尚未接入', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '新增模型', exact: true })).toBeEnabled();
  expect((await admin.get('/enterprise/ai/capabilities')).readiness.activationReady).toBe(false);
});

test('浏览器保存 Provider，配置地址校验和历史版本一致', async ({ page, admin }) => {
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers');
  await page.getByRole('button', { name: '新建 Provider', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建 Provider', exact: true });
  await dialog.getByLabel('名称', { exact: true }).fill('浏览器新 Provider');
  await selectOption(page, '协议', 'OpenAI Chat Completions 草稿');
  await dialog.getByLabel('服务地址', { exact: true }).fill('https://api.provider.test/v1?api_key=forbidden');
  await dialog.getByLabel('原因', { exact: true }).fill('创建供应商');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toBeVisible();
  expect((await admin.get('/enterprise/ai/providers')).total).toBe(0);
  await dialog.getByLabel('服务地址', { exact: true }).fill('https://api.provider.test/v1');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '浏览器新 Provider', exact: true }).click();
  await expect(page.getByRole('button', { name: '启用 Provider', exact: true })).toBeDisabled();
  await expect(page.getByText('https://api.provider.test/v1', { exact: true })).toHaveCount(2);
  const value = (await admin.get('/enterprise/ai/providers')).items[0];
  expect(value.state).toBe('DRAFT');
  expect(value.providerConfigVersion).toBe('1');
});

test('冲突保留非秘密输入，重读版本后重新预览而不覆盖其他管理员', async ({ page, admin }) => {
  const value = await provider(admin);
  await loginPage(page, 'test.admin');
  await openProvider(page, value.id);
  await page.getByRole('button', { name: '编辑配置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑 Provider 配置', exact: true });
  await dialog.getByLabel('名称', { exact: true }).fill('本窗口保留输入');
  await dialog.getByLabel('原因', { exact: true }).fill('冲突核对');
  await admin.api(
    'PUT',
    '/enterprise/ai/providers/' + value.id,
    mutation({
      expectedVersion: value.version,
      name: '其他管理员改名',
      description: '',
      protocolProfileId: value.protocolProfileId,
      endpoint: value.endpoint
    })
  );
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await dialog.getByRole('button', { name: '读取当前版本后重新确认', exact: true }).click();
  await expect(dialog.getByLabel('名称', { exact: true })).toHaveValue('本窗口保留输入');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await admin.get('/enterprise/ai/providers/' + value.id)).name).toBe('本窗口保留输入');
});

test('新增模型保留独立状态，旧映射与价格编辑入口已移除', async ({ page, admin, deployment }) => {
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models');
  await page.getByRole('button', { name: '新增模型', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增模型', exact: true });
  await dialog.getByLabel('模型别名（创建后不可改）', { exact: true }).fill('browser-model');
  await dialog.getByLabel('模型名称', { exact: true }).fill('浏览器完整草稿');
  await dialog.getByLabel('原因', { exact: true }).fill('新增草稿');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '浏览器完整草稿', exact: true }).click();
  for (const title of ['配置状态', '服务可用性', '有效授权'])
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '检查当前端点', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '执行检查', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '新建映射', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '追加价格', exact: true })).toHaveCount(0);
  const current = (await admin.get('/enterprise/ai/models')).items[0];
  expect(current.enabled).toBe(false);
  expect(current.active).toBeNull();
  for (const suffix of ['revisions', 'prices']) {
    const response = await page.request.get(`${deployment.baseURL}/api/enterprise/ai/models/${current.id}/${suffix}`, {
      headers: { Authorization: `Bearer ${admin.token}`, clientid: 'enterprise-web' }
    });
    expect((await response.json()).code).toBe(404);
  }
});

test('企业空集、部门继承、独立拒绝和失权预览使用现有组织', async ({ page, admin }) => {
  const d = await admin.department('GRANT-BROWSER', { name: '浏览器授权部门' });
  const m = await model(admin);
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants&subjectType=DEPARTMENT&subjectId=' + d.id);
  await expect(page.getByText('继承上层', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑授权', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑模型授权', exact: true });
  await selectOption(page, '显式拒绝模型', `${m.displayName} · ${m.id}（未启用或尚无资格）`);
  await dialog.getByLabel('原因', { exact: true }).fill('仅拒绝该模型');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByText('有效模型：保存前 0 个 → 保存后 0 个', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const grant = await admin.get('/enterprise/ai/grants/DEPARTMENT/' + d.id);
  expect(grant.allowMode).toBe('INHERIT');
  expect(grant.allowModelIds).toEqual([]);
  expect(grant.denyModelIds).toEqual([m.id]);
  await page.goto('/admin/models?tab=grants');
  await expect(page.getByText('显式允许', { exact: true })).toBeVisible();
  expect((await admin.get('/enterprise/ai/grants/ENTERPRISE/1')).effectiveModelIds).toEqual([]);
});

test('部门管理员无入口，直达也不请求 AI 数据', async ({ page, admin }) => {
  const d = await admin.department('AI-READER');
  let person = await admin.person('ai.reader', d.id);
  await admin.activate(person);
  person = await admin.get('/enterprise/people/' + person.id);
  await admin.api(
    'PUT',
    '/enterprise/people/' + person.id + '/role',
    command({
      expectedVersion: person.version,
      role: 'DEPARTMENT_ADMIN',
      managementScopes: [{ departmentId: d.id, includeChildren: true }]
    })
  );
  await loginPage(page, 'ai.reader');
  await expect(page.getByRole('menuitem', { name: /模型与 Provider/ })).toHaveCount(0);
  let aiReads = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/enterprise/ai/')) aiReads++;
  });
  await page.goto('/admin/models');
  await expect(page.getByText('仅企业管理员可以管理模型和 Provider', { exact: true })).toBeVisible();
  expect(aiReads).toBe(0);
});

test('账号读取被拒绝后，后续 503 不重新开放页面；成功核对后不恢复未提交输入', async ({ page, admin }) => {
  const value = await provider(admin);
  await loginPage(page, 'test.admin');
  await openProvider(page, value.id);
  await page.getByRole('button', { name: '编辑配置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑 Provider 配置', exact: true });
  await dialog.getByLabel('名称', { exact: true }).fill('待清除的显示名');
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
  await expect(page.getByRole('button', { name: '编辑配置', exact: true })).toHaveCount(0);
  await page.unroute('**/enterprise/auth/me');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('button', { name: '编辑配置', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑配置', exact: true }).click();
  const reopened = page.getByRole('dialog', { name: '编辑 Provider 配置', exact: true });
  await expect(reopened.getByLabel('名称', { exact: true })).toHaveValue(value.name);
});

test('会话撤销关闭编辑并停止页面读取', async ({ page, admin }) => {
  const value = await provider(admin);
  await loginPage(page, 'test.admin');
  await openProvider(page, value.id);
  await page.getByRole('button', { name: '编辑配置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑 Provider 配置', exact: true });
  const draftName = '未提交的显示名 ' + randomUUID();
  await dialog.getByLabel('名称', { exact: true }).fill(draftName);
  // Logout only the browser session through the real API; the fixture administrator remains available to verify no write.
  await page.evaluate(async () => {
    const token = sessionStorage.getItem('DasWork-enterprise-session');
    await fetch('/api/enterprise/auth/logout', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}'
    });
  });
  await dialog.getByLabel('原因', { exact: true }).fill('撤销后尝试提交');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/login$/);
  expect((await admin.get('/enterprise/ai/providers/' + value.id)).name).toBe(value.name);
  expect(
    await page.evaluate(value => Object.values(sessionStorage).some(item => String(item).includes(value)), draftName)
  ).toBe(false);
});

test('筛选返回保持 URL，窄屏和键盘不会产生异常或嵌套弹窗', async ({ page, admin }, testInfo) => {
  const value = await provider(admin, '筛选供应商');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.name));
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers&search=' + encodeURIComponent('筛选') + '&page=1&pageSize=50');
  await page.getByRole('button', { name: value.name, exact: true }).click();
  await page.getByRole('button', { name: '返回列表', exact: true }).click();
  expect(new URL(page.url()).searchParams.get('search')).toBe('筛选');
  expect(new URL(page.url()).searchParams.get('pageSize')).toBe('50');
  await page.setViewportSize({ width: 960, height: 800 });
  await page.getByRole('button', { name: value.name, exact: true }).click();
  await page.getByRole('button', { name: '编辑配置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑 Provider 配置', exact: true });
  await dialog.getByLabel('名称', { exact: true }).focus();
  for (let count = 0; count < 16; count++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
  await dialog.getByLabel('名称', { exact: true }).fill('未提交的编辑');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await dialog.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(dialog.getByLabel('名称', { exact: true })).toHaveValue('未提交的编辑');
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await dialog.getByRole('button', { name: '放弃并清除输入', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await testInfo.attach('A04 窄屏 Provider 详情', { body: await page.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
});

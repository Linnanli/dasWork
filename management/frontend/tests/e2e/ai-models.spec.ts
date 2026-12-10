import { test, expect, loginPage, command } from '../fixtures/enterprise.js';

test('空目录从模型页签打开，旧授权链接也进入现有目录', async ({ page, admin }) => {
  expect((await admin.get('/enterprise/ai/default-model')).modelId).toBeNull();
  await loginPage(page, 'test.admin');
  await page.getByRole('menuitem', { name: '模型与凭证', exact: true }).click();
  await expect(page.getByRole('heading', { name: '模型与凭证', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: '模型', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('button', { name: '添加部署', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: /核对并切换目录|目录切换记录/ })).toHaveCount(0);

  await page.goto('/admin/models?tab=grants&subjectType=DEPARTMENT&subjectId=1');
  await expect(page.getByRole('tab', { name: '模型', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize({ width: 680, height: 900 });
  await page.getByRole('tab', { name: '凭证', exact: true }).click();
  await expect(page.getByRole('button', { name: '添加凭证', exact: true })).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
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
  await expect(page.getByRole('menuitem', { name: /模型与凭证/ })).toHaveCount(0);
  let aiReads = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/enterprise/ai/')) aiReads++;
  });
  await page.goto('/admin/models');
  await expect(page.getByText('仅企业管理员可以管理模型和凭证', { exact: true })).toBeVisible();
  expect(aiReads).toBe(0);
});

test('账号读取被拒绝后，后续 503 不重新开放页面；成功核对后不恢复未提交输入', async ({ page, admin }) => {
  expect((await admin.get('/enterprise/ai/default-model')).modelId).toBeNull();
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models');
  await page.getByRole('button', { name: '添加部署', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '添加部署', exact: true });
  await dialog.getByLabel('模型组名', { exact: true }).fill('待清除的显示名');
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
  await expect(page.getByRole('button', { name: '添加部署', exact: true })).toHaveCount(0);
  await page.unroute('**/enterprise/auth/me');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('button', { name: '添加部署', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '添加部署', exact: true }).click();
  const reopened = page.getByRole('dialog', { name: '添加部署', exact: true });
  await expect(reopened.getByLabel('模型组名', { exact: true })).toHaveValue('');
});

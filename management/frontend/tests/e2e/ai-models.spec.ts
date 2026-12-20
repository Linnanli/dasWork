import { test, expect, loginPage, command } from '../fixtures/enterprise.js';

test('空目录从模型页签打开，旧授权链接也进入现有目录', async ({ page, admin }) => {
  expect((await admin.get('/enterprise/ai/default-model')).modelId).toBeNull();
  await loginPage(page, 'test.admin');
  await page.getByRole('menuitem').getByRole('button', { name: /模型与凭证/ }).click();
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
  await expect(page.getByRole('menuitem').getByRole('button', { name: /模型与凭证/ })).toHaveCount(0);
  let aiReads = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/enterprise/ai/')) aiReads++;
  });
  await page.goto('/admin/models');
  await expect(page.getByText('仅企业管理员可以管理模型和凭证', { exact: true })).toBeVisible();
  expect(aiReads).toBe(0);
});

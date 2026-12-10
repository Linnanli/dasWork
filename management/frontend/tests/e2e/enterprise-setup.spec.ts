import { test, expect, password, loginPage } from '../fixtures/enterprise.js';

test('初始化必填企业名称，根部门和管理员同时创建，根部门可以改名', async ({ page, enterprise, deployment }, testInfo) => {
  await page.goto('/admin/setup');
  await expect(page.getByLabel('企业名称', { exact: true })).toBeVisible();
  await page.getByLabel('登录账号', { exact: true }).fill('test.admin');
  await page.getByLabel('姓名', { exact: true }).fill('页面测试管理员');
  await page.getByLabel('个人密码', { exact: true }).fill(password);
  await page.getByLabel('确认密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '初始化企业', exact: true }).click();
  await expect(page.getByText('请输入1–80字的企业名称', { exact: true })).toBeVisible();
  expect((await enterprise.get('/enterprise/setup/status')).state).toBe('NOT_INITIALIZED');
  expect(await deployment.sql('select count(*) from sys_dept')).toBe('0');
  await testInfo.attach('企业名称必填', { body: await page.screenshot(), contentType: 'image/png' });

  await page.getByLabel('企业名称', { exact: true }).fill('页面初始化企业');
  await page.getByRole('button', { name: '初始化企业', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  const admin = await enterprise.login('test.admin');
  const departments = (await admin.get('/enterprise/departments')).items;
  expect(departments).toHaveLength(1);
  expect(departments[0]).toMatchObject({ name: '页面初始化企业', isRoot: true, parentId: null, status: 'ACTIVE' });
  expect((await admin.get('/enterprise/profile')).departmentId).toBe(departments[0].id);

  await loginPage(page, 'test.admin');
  await page.getByRole('menuitem', { name: '部门管理', exact: true }).click();
  const root = page.getByRole('row').filter({ hasText: '页面初始化企业' });
  await expect(root).toBeVisible();
  await expect(root.getByRole('button', { name: '删除', exact: true })).toHaveCount(0);
  await root.getByRole('button', { name: '修改', exact: true }).click();
  const edit = page.getByRole('dialog', { name: '修改部门' });
  await expect(edit.getByLabel('上级部门', { exact: true })).toBeDisabled();
  const radios = edit.getByRole('radio');
  expect(await radios.count()).toBe(2);
  for (const radio of await radios.all()) await expect(radio).toBeDisabled();
  await edit.getByPlaceholder('请输入部门名称', { exact: true }).fill('页面重命名企业');
  await edit.getByLabel('原因', { exact: true }).fill('验证企业名称可以修改');
  await expect(edit.getByRole('button', { name: /确\s*定/ })).toBeEnabled();
  await edit.getByRole('button', { name: /确\s*定/ }).click();
  await expect(edit).toBeHidden();
  expect((await admin.get('/enterprise/departments')).items[0]).toMatchObject({ name: '页面重命名企业', isRoot: true, parentId: null, status: 'ACTIVE' });
  await testInfo.attach('企业根部门', { body: await page.screenshot(), contentType: 'image/png' });
});

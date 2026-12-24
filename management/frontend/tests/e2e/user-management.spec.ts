import { test as enterpriseTest, expect, command, loginPage } from '../fixtures/enterprise.js';

const test = enterpriseTest.extend<{
  people: { visible: string; hidden: string };
}>({
  people: async ({ admin }, use) => {
    const inside = await admin.department('ENTRY-A');
    const child = await admin.department('ENTRY-A1', { parentId: inside.id });
    const outside = await admin.department('ENTRY-B');
    const visible = await admin.person('entry.visible', inside.id, { name: '范围内员工' });
    await admin.person('entry.child', child.id, { name: '下级员工' });
    const hidden = await admin.person('entry.hidden', outside.id, { name: '范围外员工' });
    let manager = await admin.person('entry.manager', outside.id, { name: '只读管理员' });
    await admin.activate(manager);
    manager = await admin.get('/enterprise/people/' + manager.id);
    await admin.api('PUT', `/enterprise/people/${manager.id}/role`, command({
      expectedVersion: manager.version, role: 'DEPARTMENT_ADMIN',
      managementScopes: [{ departmentId: inside.id, includeChildren: true }]
    }));
    await use({ visible: visible.id, hidden: hidden.id });
  }
});

test('管理员使用唯一的原用户菜单，保留监控入口并移除无用菜单和旧地址', async ({ page, admin }) => {
  await loginPage(page, 'test.admin');
  await expect(page.getByRole('menuitem', { name: /组织人员|PLUS官网|AI会话|测试菜单|系统工具/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Gitee' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: /用户管理/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /新\s*增/ })).toBeVisible();
  await page.getByRole('menuitem', { name: /系统监控/ }).click();
  await expect(page.getByRole('menuitem', { name: /在线用户/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /任务调度中心|AI控制台/ })).toHaveCount(0);
  for (const path of ['/aichat', '/demo/demo', '/demo/tree', '/tool/gen', '/tool/gen-edit/index/1', '/monitor/snailjob', '/monitor/snailai']) {
    await page.goto(path);
    await expect(page.getByText('页面不存在', { exact: true })).toBeVisible();
  }
  // Request the fixture explicitly so the administrator exists before browser login.
  expect(admin.token.length > 0).toBe(true);
});

test('列表打开人员详情，返回时保留筛选和分页', async ({ page, people }) => {
  await loginPage(page, 'test.admin');
  await page.goto('/system/user?userName=entry.visible&page=1&pageSize=10');
  await page.getByRole('button', { name: 'entry.visible', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/system/user/${people.visible}`));
  await expect(page.getByText('登录账号（不可变）', { exact: true })).toBeVisible();
  await expect(page.locator('#enterprise-person-action-BASIC')).toBeVisible();
  await page.getByRole('button', { name: /返回列表/ }).click();
  await expect(page.getByRole('button', { name: 'entry.visible', exact: true })).toBeVisible();
  const returned = new URL(page.url());
  expect(returned.pathname).toBe('/system/user');
  expect(returned.searchParams.get('userName')).toBe('entry.visible');
  expect(returned.searchParams.get('page')).toBe('1');
  expect(returned.searchParams.get('pageSize')).toBe('10');
});

test('删除的列表及详情路径显示 404，保持请求路径', async ({ page, people }) => {
  await loginPage(page, 'test.admin');
  for (const path of ['/admin/people', '/admin/people/' + people.visible]) {
    await page.goto(path);
    await expect(page.getByText('页面不存在', { exact: true })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(path);
  }
});

test('部门管理员只看到授权人员和用户菜单，管理操作不可用', async ({ page, people }) => {
  await loginPage(page, 'entry.manager');
  await expect(page.getByRole('button', { name: 'entry.visible', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'entry.child', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /用户管理/ })).toHaveCount(1);
  await expect(page.getByRole('menuitem', { name: /组织人员|部门管理|角色管理|系统监控/ })).toHaveCount(0);
  for (const login of ['entry.hidden', 'entry.manager']) {
    await expect(page.getByRole('button', { name: login, exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('button', { name: /新\s*增|修\s*改|删\s*除|解\s*锁|导入数据|导出数据|重置密码|分配角色/ })).toHaveCount(0);
  const switches = page.getByRole('switch');
  await expect.poll(() => switches.count()).toBeGreaterThan(0);
  for (const toggle of await switches.all()) await expect(toggle).toBeDisabled();
  expect(people.visible.length > 0).toBe(true);
});

test('授权人员详情只读，越权直达不暴露人员内容', async ({ page, people }) => {
  await loginPage(page, 'entry.manager');
  await page.getByRole('button', { name: 'entry.visible', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/system/user/${people.visible}`));
  await expect(page.getByText('登录账号（不可变）', { exact: true })).toBeVisible();
  await expect(page.locator('[id^="enterprise-person-action-"]')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: '管理操作历史', exact: true })).toHaveCount(0);
  await page.goto('/system/user/' + people.hidden);
  await expect(page.getByText('人员不存在或不在当前管理范围', { exact: true })).toBeVisible();
  await expect(page.getByText('范围外员工', { exact: true })).toHaveCount(0);
  await page.goto('/admin/people');
  await expect(page.getByText('页面不存在', { exact: true })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/admin/people');
});

test('窄窗口能打开只读详情，整个流程没有浏览器异常', async ({ page, people }, testInfo) => {
  const runtimeErrors: string[] = [];
  page.on('pageerror', error => runtimeErrors.push(error.name));
  await loginPage(page, 'entry.manager');
  await page.setViewportSize({ width: 960, height: 800 });
  await page.getByRole('button', { name: 'entry.visible', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/system/user/${people.visible}`));
  await expect(page.getByRole('button', { name: /返回列表/ })).toBeVisible();
  await testInfo.attach('只读人员详情', { body: await page.screenshot(), contentType: 'image/png' });
  expect(runtimeErrors).toEqual([]);
});

test('编辑时版本过期保留输入，重读确认后提交当前版本', async ({ page, people, admin }) => {
  await loginPage(page, 'test.admin');
  await page.goto('/system/user/' + people.visible);
  await page.locator('#enterprise-person-action-BASIC').click();
  const dialog = page.getByRole('dialog', { name: '修改用户' });
  await expect(dialog.getByLabel('用户昵称', { exact: true })).toBeEnabled();
  await dialog.getByLabel('用户昵称', { exact: true }).fill('浏览器保留的输入');
  await dialog.getByLabel('修改原因', { exact: true }).fill('版本冲突测试');
  const current = await admin.get('/enterprise/people/' + people.visible);
  const concurrent = await admin.api('PUT', '/enterprise/people/' + current.id,
    command({ expectedVersion: current.version, name: '并发修改', departmentId: current.departmentId }));
  await dialog.getByRole('button', { name: /确\s*定/ }).click();
  await expect(dialog.getByRole('button', { name: '重新读取当前版本（保留本次输入）' })).toBeVisible();
  expect((await admin.get('/enterprise/people/' + current.id)).name).toBe('并发修改');
  await expect(dialog.getByLabel('用户昵称', { exact: true })).toHaveValue('浏览器保留的输入');
  await dialog.getByRole('button', { name: '重新读取当前版本（保留本次输入）' }).click();
  await expect(dialog.getByRole('button', { name: /确\s*定/ })).toBeEnabled();
  await dialog.getByRole('button', { name: /确\s*定/ }).click();
  await expect(dialog).toBeHidden();
  expect(await admin.get('/enterprise/people/' + current.id)).toMatchObject({ name: '浏览器保留的输入', version: concurrent.version + 1 });
});

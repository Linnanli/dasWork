import type { PersonModelView } from '../../src/api/enterprise/personModelTypes.js';
import { test, expect, loginPage, command } from '../fixtures/enterprise.js';

test('真实后端：人员详情读取当前有效模型和逐层预算，缺失来源保持未知且刷新只读', async ({ page, admin, deployment }) => {
  const parent = await admin.department('PERSON-AI-PARENT', { name: '人员模型父部门' });
  const child = await admin.department('PERSON-AI-CHILD', { name: '人员模型子部门', parentId: parent.id });
  const person = await admin.person('person.ai.member', child.id, { name: '人员模型员工' });
  // Simulate missing source data after automatic creation in this isolated fixture.
  await deployment.sql('truncate enterprise_ai_native_subject cascade');
  await loginPage(page, 'test.admin');
  const writes: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'GET' && /\/api\/enterprise\/(ai\/|people\/[^/]+\/models)/.test(new URL(request.url()).pathname)) writes.push(request.url());
  });
  const response = page.waitForResponse(value => new URL(value.url()).pathname.endsWith(`/people/${person.id}/models`));
  await page.goto(`/system/user/${person.id}?tab=models`);
  const models = await response;
  expect(models.status()).toBe(200);
  expect(models.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
  const view = (await models.json()).data as PersonModelView;
  expect(view.personId).toBe(person.id);
  expect(view.items).toEqual([]);
  expect(view.authorizationPath.map(item => item.subjectType)).toEqual(['ENTERPRISE', 'DEPARTMENT', 'DEPARTMENT', 'DEPARTMENT', 'USER']);
  await expect(page.getByText('当前没有同时满足资格与授权的模型', { exact: true })).toBeVisible();
  await expect(page.locator('.budget-layer')).toHaveCount(5);
  await expect(page.getByText('未接入，无法确认', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /调整额度|保存预算/ })).toHaveCount(0);
  expect((await admin.get(`/enterprise/people/${person.id}`)).models.state).toBe('QUERY_AVAILABLE');
  await page.getByRole('button', { name: '刷新模型', exact: true }).click();
  await page.getByRole('button', { name: '刷新预算', exact: true }).click();
  await page.getByRole('tab', { name: '模型使用统计', exact: true }).click();
  await expect(page.getByRole('region', { name: '人员历史日志', exact: true })).toBeVisible();
  await expect(page.getByLabel('日志员工编号', { exact: true })).toHaveValue(person.id);
  await expect(page.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
  expect(writes).toEqual([]);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_subject')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
});

test('真实后端：部门管理员的人员模型隐藏上级明细，人员移出范围后清除原详情', async ({ page, admin }) => {
  const hidden = await admin.department('PERSON-HIDDEN', { name: '不能泄露的上级名称' });
  const visible = await admin.department('PERSON-VISIBLE', { name: '获准人员部门', parentId: hidden.id });
  const outside = await admin.department('PERSON-OUTSIDE');
  let manager = await admin.person('person.ai.manager', visible.id);
  await admin.activate(manager);
  manager = await admin.get(`/enterprise/people/${manager.id}`);
  await admin.api('PUT', `/enterprise/people/${manager.id}/role`, command({ expectedVersion: manager.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: visible.id, includeChildren: false }] }));
  const person = await admin.person('person.ai.scoped', visible.id, { name: '范围内模型员工' });
  await loginPage(page, 'person.ai.manager');
  const response = page.waitForResponse(value => new URL(value.url()).pathname.endsWith(`/people/${person.id}/models`));
  await page.goto(`/system/user/${person.id}?tab=models`);
  const view = (await (await response).json()).data as PersonModelView;
  const restricted = view.authorizationPath.filter(item => item.visibility === 'RESTRICTED');
  expect(restricted).toHaveLength(3);
  expect(restricted.every(item => item.subjectId === null && item.allowMode === null && item.version === null)).toBe(true);
  expect(JSON.stringify(view)).not.toContain('不能泄露的上级名称');
  await expect(page.getByText('上级授权限制 · 无权查看明细', { exact: true })).toHaveCount(3);
  await expect(page.locator('.budget-layer').last()).toContainText('无权查看');
  let logReads = 0;page.on('request', request => { if (request.url().includes('/enterprise/ai/native-logs')) logReads++; });
  await page.getByRole('tab', { name: '模型使用统计', exact: true }).click();
  await expect(page.getByText('仅显示发生时直属部门在当前管理授权内的日志', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '查询原生日志', exact: true })).toHaveCount(1);
  expect(logReads).toBe(0);
  const reloadedModels = page.waitForResponse(value => new URL(value.url()).pathname.endsWith(`/people/${person.id}/models`));
  const reloadedBudget = page.waitForResponse(value => new URL(value.url()).pathname.endsWith('/ai/budgets/effective'));
  await page.getByRole('tab', { name: '有效模型与预算', exact: true }).click();
  await Promise.all([reloadedModels, reloadedBudget].map(async response => { await (await response).finished(); }));
  await expect(page.getByText('上级授权限制 · 无权查看明细', { exact: true })).toHaveCount(3);
  await admin.api('PUT', `/enterprise/people/${person.id}`, command({ expectedVersion: person.version, name: person.name, departmentId: outside.id }));
  await page.getByRole('button', { name: '刷新预算', exact: true }).click();
  await expect(page.getByText('人员不存在或不在当前管理范围', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '人员有效模型', exact: true })).toHaveCount(0);
  await expect(page.locator('.budget-layer')).toHaveCount(0);
});

test('响应夹具：可用模型显示原读取时间，暂时失败标旧，失权清除，串人响应不能显示', async ({ page, admin }) => {
  const department = await admin.department('PERSON-UI');
  const person = await admin.person('person.ai.ui', department.id);
  const at = '2026-10-22T08:00:00Z';
  let mode = 200;
  const view: PersonModelView = {
    contractVersion: 'LITELLM_NATIVE_V1', personId: person.id,
    items: [{ id: '101', name: '响应夹具模型' }],
    authorizationPath: [{ subjectType: 'USER', subjectId: person.id, name: person.name, visibility: 'VISIBLE', allowMode: 'INHERIT', version: '3' }],
    policyEpoch: '4', organizationVersion: '5', asOf: at
  };
  await page.route(`**/api/enterprise/people/${person.id}/models`, route => mode === 200 || mode === 201 ?
    route.fulfill({ json: { code: 200, data: mode === 201 ? { ...view, personId: 'another-person' } : view } }) :
    route.fulfill({ status: mode, json: { code: mode, errorCode: 'PERSON_UI_FIXTURE', message: '人员查询故障夹具' } }));
  await loginPage(page, 'test.admin');
  await page.goto(`/system/user/${person.id}?tab=models`);
  const models = page.getByRole('region', { name: '人员有效模型', exact: true });
  await expect(models.getByText('响应夹具模型', { exact: true })).toBeVisible();
  mode = 503;
  await models.getByRole('button', { name: '刷新模型', exact: true }).click();
  await expect(models.getByText('以下是上次查询结果，当前授权尚未确认', { exact: true })).toBeVisible();
  await expect(models.getByText(at, { exact: true })).toBeVisible();
  mode = 201;
  await models.getByRole('button', { name: '刷新模型', exact: true }).click();
  await expect(models.getByText('响应夹具模型', { exact: true })).toHaveCount(0);
  await expect(models.getByText('人员模型范围或响应合同已变化，请重新查询', { exact: true })).toBeVisible();
  mode = 200;
  await page.locator('.user-detail-page').getByRole('button', { name: /刷新$/ }).click();
  await expect(models.getByText('响应夹具模型', { exact: true })).toBeVisible();
  mode = 403;
  await models.getByRole('button', { name: '刷新模型', exact: true }).click();
  await expect(models).toHaveCount(0);
  await expect(page.locator('.budget-layer')).toHaveCount(0);
  await expect(page.getByText('没有权限查看此人员', { exact: true })).toBeVisible();
});

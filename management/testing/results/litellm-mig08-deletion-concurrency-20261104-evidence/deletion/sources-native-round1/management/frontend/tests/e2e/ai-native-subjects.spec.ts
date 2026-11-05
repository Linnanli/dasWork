import type { Page } from '@playwright/test';
import type { NativeSubjectMapping, NativeSubjectReceipt, NativeSubjectView } from '../../src/api/enterprise/nativeSubjectTypes.js';
import { test, expect, loginPage, command } from '../fixtures/enterprise.js';

const root = '/api/enterprise/ai/native-subjects', ref = '22222222-2222-4222-8222-222222222222';
const decimal = '12345678901234567890.000000000000000001', at = '2026-10-16T08:00:00Z';
const mapping = (initialLimit = '100.01'): NativeSubjectMapping => ({ contractVersion: 'LITELLM_NATIVE_V1', id: ref, subject: 'ORGANIZATION', subjectId: '1', nativeId: 'dw-original-fixture', organizationId: 'dw-original-fixture', budgetId: 'dw-budget-fixture', teamId: null, initialLimit, initialResetAt: '2026-10-31T16:00:00Z', createdAt: at, state: 'PLANNED', version: '1' });
const view = (initialLimit = '100.01'): NativeSubjectView => ({ contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', currency: 'CNY', subject: mapping(initialLimit), steps: [
  { action: 'CREATE_BUDGET', state: 'NOT_STARTED', version: '1', claimedAt: null, observedAt: null },
  { action: 'CREATE_ENTITY', state: 'NOT_STARTED', version: '1', claimedAt: null, observedAt: null }
] });
const read = (page: Page, path: string, method = 'GET') => page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === method);
const openPlan = async (page: Page) => { await page.getByRole('button', { name: '创建初始化计划', exact: true }).click(); return page.getByRole('dialog', { name: '创建初始化计划', exact: true }); };
async function fixture(page: Page, current: () => NativeSubjectView) {
  await page.route('**/api/enterprise/ai/native-subjects**', route => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({ json: { code: 200, data: url.pathname === root ? { items: [current()], page: Number(url.searchParams.get('page') ?? 1), pageSize: Number(url.searchParams.get('pageSize') ?? 20), total: 1, asOf: at } : current() } });
  });
}

test('真实后端：未配置原生管理时可读空列表，503 与原命令 404 不会重发', async ({ page, admin, deployment }) => {
  void admin;
  const posts: string[] = [];
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === root) posts.push(request.postDataJSON().commandId); });
  await loginPage(page, 'test.admin');
  const listed = read(page, root); await page.getByText('原生主体初始化', { exact: true }).click();
  expect((await listed).status()).toBe(200);
  const dialog = await openPlan(page);
  await dialog.getByLabel(/^初始化额度声明/).fill('100.01'); await dialog.getByLabel('原因', { exact: true }).fill('隔离无通道测试');
  const failed = read(page, root, 'POST'); await dialog.getByRole('button', { name: '确认创建计划', exact: true }).dblclick();
  expect((await failed).status()).toBe(503);
  await expect.poll(() => posts.length).toBe(1);
  await expect(dialog.getByText(/原命令编号/)).toContainText(posts[0]);
  const checked = read(page, '/api/enterprise/commands/' + posts[0]);
  await dialog.getByRole('button', { name: '查询原命令结果', exact: true }).click(); expect((await checked).status()).toBe(404);
  await expect(dialog.getByText(/404 不证明没有提交/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '确认创建计划', exact: true })).toBeDisabled();
  expect(posts).toHaveLength(1);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_subject')).toBe('0');
  expect(await deployment.sql("select count(*) from enterprise_command where command_type='AI_NATIVE_SUBJECT_PLAN'")).toBe('0');
});

test('真实后端：部门管理员没有主体菜单和直接页面权限', async ({ page, admin }) => {
  const department = await admin.department('SUBJECT-SCOPE'); let manager = await admin.person('subject.manager', department.id);
  await admin.activate(manager); manager = await admin.get('/enterprise/people/' + manager.id);
  await admin.api('PUT', `/enterprise/people/${manager.id}/role`, command({ expectedVersion: manager.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: department.id, includeChildren: false }] }));
  await loginPage(page, 'subject.manager');
  await expect(page.getByText('原生主体初始化', { exact: true })).toHaveCount(0);
  let calls = 0; page.on('request', request => { if (new URL(request.url()).pathname.startsWith(root)) calls++; });
  await page.goto('/admin/native-subjects'); await expect(page.getByText('无原生主体管理权限', { exact: true })).toBeVisible(); expect(calls).toBe(0);
});

test('页面响应夹具：创建保留十进制精度，负值不提交，原生关联只读', async ({ page, admin }) => {
  void admin; let present = false; const current = view(decimal); const writes: object[] = [];
  page.on('pageerror', error => console.log('SUBJECT_UI_PAGEERROR: ' + error.message));
  await fixture(page, () => current);
  await page.route('**/api/enterprise/ai/native-subjects', route => {
    if (route.request().method() === 'POST') { writes.push(route.request().postDataJSON()); present = true; expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1'); return route.fulfill({ status: 201, json: { code: 200, data: current.subject } }); }
    if (!present) return route.fulfill({ json: { code: 200, data: { items: [], page: 1, pageSize: 20, total: 0, asOf: at } } });
    return route.fallback();
  });
  await loginPage(page, 'test.admin'); await page.goto('/admin/native-subjects'); const dialog = await openPlan(page);
  await dialog.getByLabel(/^初始化额度声明/).fill('-1'); await dialog.getByLabel('原因', { exact: true }).fill('精度页面夹具');
  await dialog.getByRole('button', { name: '确认创建计划', exact: true }).click(); await expect(dialog.getByText(/请输入非负普通十进制/)).toBeVisible(); expect(writes).toEqual([]);
  await expect(dialog.getByRole('button', { name: '确认创建计划', exact: true })).toBeVisible({ timeout: 10_000 });
  await dialog.getByLabel(/^初始化额度声明/).fill(decimal); await dialog.getByRole('button', { name: '确认创建计划', exact: true }).click();
  await expect(dialog).toHaveCount(0); await expect(page).toHaveURL(new RegExp('subjectRef=' + ref));
  expect(writes).toEqual([expect.objectContaining({ subject: 'ORGANIZATION', subjectId: '1', initialLimit: decimal, initialBudgetAction: 'LIMIT' })]);
  expect(Object.keys(writes[0]).sort()).toEqual(['commandId', 'contractVersion', 'executionBackend', 'initialBudgetAction', 'initialLimit', 'reason', 'subject', 'subjectId']);
  await expect(page.getByText(decimal, { exact: true })).toBeVisible();
  await page.getByText('原生关联参考（只读）', { exact: true }).click();
  await expect(page.getByText('dw-budget-fixture', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('页面响应夹具：步骤变化先清除输入，未知结果只查原编号，顶部查询可找回主体', async ({ page, admin }) => {
  void admin; let current = view(); const writes: NativeSubjectReceipt[] = [];
  await fixture(page, () => current);
  await page.route('**/api/enterprise/ai/native-subjects/*:provision', route => {
    const body = route.request().postDataJSON(); writes.push({ ...body, subjectRef: ref, action: 'PROVISION', state: 'ACCEPTED' });
    current = { ...current, steps: current.steps.map((step, index) => ({ ...step, state: index === 0 ? 'OBSERVED' : 'UNKNOWN', claimedAt: at, observedAt: index === 0 ? at : null })) };
    return route.fulfill({ status: 503, json: { code: 503, errorCode: 'SYNTHETIC_LOST_RECEIPT', message: '页面回执丢失夹具' } });
  });
  await page.route('**/api/enterprise/commands/*', route => route.fulfill({ json: { code: 200, data: { commandId: writes[0].commandId, result: writes[0] } } }));
  await loginPage(page, 'test.admin'); await page.goto('/admin/native-subjects?subjectRef=' + ref);
  await page.getByRole('button', { name: '初始化或推进未发送步骤', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '初始化或推进未发送步骤', exact: true });
  await dialog.getByLabel('原因', { exact: true }).fill('旧输入'); current = { ...current, steps: current.steps.map(step => ({ ...step, version: '2' })) };
  await dialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
  await expect(dialog.getByText(/当前主体或步骤已变化/)).toBeVisible(); expect(writes).toEqual([]);
  await dialog.getByRole('button', { name: '读取当前记录并清除输入', exact: true }).click(); await expect(dialog.getByLabel('原因', { exact: true })).toHaveValue('');
  await dialog.getByLabel('原因', { exact: true }).fill('核对新动作');
  await dialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '查询原命令结果', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '查询原命令结果', exact: true }).click(); await expect(dialog).toHaveCount(0); expect(writes).toHaveLength(1);
  await expect(page.getByRole('button', { name: '只核对原结果', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查询操作', exact: true }).click(); const lookup = page.getByRole('dialog', { name: '按原操作编号查询结果', exact: true });
  await lookup.getByLabel('原操作编号', { exact: true }).fill(writes[0].commandId); await lookup.getByRole('button', { name: '查询原结果', exact: true }).click();
  await lookup.getByRole('button', { name: '查看当前主体步骤', exact: true }).click(); await expect(lookup).toHaveCount(0); expect(writes).toHaveLength(1);
});

test('页面响应夹具：404 清除旧详情，403 清除页面及表单', async ({ page, admin }) => {
  void admin; let status = 200;
  await fixture(page, () => view());
  await page.route('**/api/enterprise/ai/native-subjects/' + ref, route => status === 200 ? route.fallback() : route.fulfill({ status, json: { code: status, errorCode: 'SYNTHETIC_SUBJECT_UNAVAILABLE', message: '页面对象夹具' } }));
  await loginPage(page, 'test.admin'); await page.goto('/admin/native-subjects?subjectRef=' + ref);
  await expect(page.getByRole('button', { name: '初始化或推进未发送步骤', exact: true })).toBeVisible();
  status = 404; await page.getByRole('button', { name: '刷新当前步骤', exact: true }).click(); await expect(page.getByText('原记录已不可见，旧主体数据已清除', { exact: true })).toBeVisible();
  await expect(page.getByText('100.01', { exact: true })).toHaveCount(0);
  status = 200; await page.getByRole('button', { name: '刷新当前步骤', exact: true }).click(); await page.getByRole('button', { name: '初始化或推进未发送步骤', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '初始化或推进未发送步骤', exact: true }); await dialog.getByLabel('原因', { exact: true }).fill('应清除输入');
  status = 403; await dialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
  await expect(page.getByText('原生主体管理权限已失效', { exact: true })).toBeVisible(); await expect(dialog).toHaveCount(0);
  await expect(page.getByText('100.01', { exact: true })).toHaveCount(0);
});

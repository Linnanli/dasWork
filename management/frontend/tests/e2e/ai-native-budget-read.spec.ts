import type { Page } from '@playwright/test';
import type { BudgetLayer, CurrentBudgetView } from '../../src/api/enterprise/budgetTypes.js';
import { test, expect, loginPage, command } from '../fixtures/enterprise.js';

const endpoint = '**/api/enterprise/ai/budgets/effective*';
const at = '2026-10-16T08:00:00Z';
const decimal = '12345678901234567890.000000000000000001';
const layer = (name: string, fields: Partial<BudgetLayer> = {}): BudgetLayer => ({
  subjectType: 'ENTERPRISE', subjectId: '1', name, relation: 'ENTERPRISE', visibility: 'FULL',
  bindingStatus: 'OBSERVED', organizationVersion: '1', limitMode: 'LIMIT', maxBudget: null, currency: null,
  nativeSpend: null, spendSource: 'ORGANIZATION_COUNTER', spendObservedAt: at, spendVisibility: 'FULL',
  nativeValues: { maxBudget: decimal, spend: '0', currency: null, currencyEvidence: 'UNVERIFIED', spendStatus: 'OBSERVED' },
  budgetDuration: '1mo', budgetResetAt: '2026-10-31T16:00:00Z',
  cycle: { timezone: 'Asia/Shanghai', start: null, end: '2026-10-31T16:00:00Z', readiness: 'BOUNDARY_MATCHED' },
  sync: { writeState: 'UNVERIFIED', cacheState: 'UNKNOWN', operationId: null, observedAt: at, reasonCodes: [] },
  reservationAmount: null, reservationStatus: 'UNAVAILABLE', availableAmount: null, source: 'LITELLM_NATIVE',
  evidenceStatus: 'PARTIAL', asOf: at, watermark: null, stale: false,
  missingFields: [{ field: 'currency', reason: 'CURRENCY_UNVERIFIED' }], reasonCodes: ['CURRENCY_UNVERIFIED'], ...fields
});
const view = (layers: BudgetLayer[], fields: Partial<CurrentBudgetView> = {}): CurrentBudgetView => ({
  contractVersion: 'LITELLM_NATIVE_V1', cycleMode: 'CURRENT', snapshotId: 'ui-fixture-only',
  scope: { subjectType: 'ENTERPRISE', subjectId: '1', organizationVersion: '1' }, timezone: 'Asia/Shanghai',
  layers, blockingSources: [], blockingSourcesStatus: 'NOT_INTEGRATED', reservationAmount: null,
  reservationStatus: 'UNAVAILABLE', availableAmount: null, source: 'LITELLM_NATIVE', evidenceStatus: 'PARTIAL',
  asOf: at, watermark: null, stale: false, missingFields: [], reasonCodes: [],
  coverage: { applicableLayers: layers.length, visibleLayers: layers.length, observedLayers: layers.length, completeness: 'UNCONFIRMED' }, ...fields
});
const select = async (page: Page, label: string, option: string) => {
  const input = page.getByRole('combobox', { name: label, exact: true });
  await input.click();
  if (label === '可见部门') await input.fill(option);
  await page.getByRole('option', { name: option, exact: true }).click();
};
const readBudget = (page: Page, id?: string) => page.waitForResponse(response => {
  const url = new URL(response.url());
  return url.pathname.endsWith('/enterprise/ai/budgets/effective') && (!id || url.searchParams.get('subjectId') === id);
});

test('真实后端：企业管理员可逐层查询当前业务对象，缺失来源保持未知且不写入原生主体', async ({ page, admin, deployment }) => {
  const parent = await admin.department('BUDGET-PARENT', { name: '预算父部门' });
  const child = await admin.department('BUDGET-CHILD', { name: '预算子部门', parentId: parent.id });
  const person = await admin.person('budget.member', child.id, { name: '预算员工' });
  // Simulate missing source data after automatic creation in this isolated fixture.
  await deployment.sql('truncate enterprise_ai_native_subject cascade');
  await loginPage(page, 'test.admin');
  const mutations: string[] = [];
  page.on('request', request => { if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/api/enterprise/ai/budgets/')) mutations.push(request.method()); });
  const first = readBudget(page);
  await page.getByText('当前预算', { exact: true }).click();
  const response = await first;
  expect(response.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
  expect([...new URL(response.url()).searchParams.keys()].sort()).toEqual(['subjectId', 'subjectType']);
  expect(response.status()).toBe(200);
  await expect(page.getByRole('heading', { name: '当前预算', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: '部门', exact: true }).check();
  await select(page, '可见部门', '预算子部门 · BUDGET-CHILD');
  await expect(page.locator('.budget-layer')).toHaveCount(4);
  await expect(page.locator('.budget-layer').last()).toContainText('预算子部门');
  await page.getByRole('radio', { name: '员工', exact: true }).check();
  const employeeRead = readBudget(page, person.id);
  await select(page, '可见员工', '预算员工 · budget.member');
  const data = (await (await employeeRead).json()).data as CurrentBudgetView;
  expect(data.layers.map(item => item.relation)).toEqual(['ENTERPRISE', 'ANCESTOR_DEPARTMENT', 'ANCESTOR_DEPARTMENT', 'DIRECT_DEPARTMENT', 'USER']);
  expect(data.layers.every(item => item.maxBudget === null && item.nativeSpend === null && item.nativeValues === null)).toBe(true);
  await expect(page.locator('.budget-layer')).toHaveCount(5);
  await expect(page.getByText('未接入，无法确认', { exact: true })).toBeVisible();
  await expect(page.getByText('未知', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('当前对象尚未完成原生主体关联核对，暂不能调额', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /调整额度|确认提交调额|保存预算/ })).toHaveCount(0);
  expect(mutations).toEqual([]);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_subject')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
});

test('真实后端：部门管理员仅选择授权对象，隐藏祖先保留限制占位，员工消费不可见', async ({ page, admin }) => {
  const hidden = await admin.department('HIDDEN-PARENT', { name: '隐藏的父级名称' });
  const visible = await admin.department('VISIBLE-BUDGET', { name: '可见预算部门', parentId: hidden.id });
  await admin.department('OTHER-BUDGET', { name: '范围外部门' });
  let manager = await admin.person('budget.manager', visible.id);
  await admin.activate(manager);
  manager = await admin.get('/enterprise/people/' + manager.id);
  await admin.api('PUT', `/enterprise/people/${manager.id}/role`, command({ expectedVersion: manager.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: visible.id, includeChildren: false }] }));
  const person = await admin.person('scoped.member', visible.id, { name: '可见员工' });
  await loginPage(page, 'budget.manager');
  const choices = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/enterprise/departments'));
  await page.goto('/admin/budgets');
  expect((await (await choices).json()).data.items.map((item: { id: string }) => item.id)).toEqual([visible.id]);
  await expect(page.getByRole('radio', { name: '企业', exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: '可见部门' }).click();
  await expect(page.getByRole('option', { name: /隐藏的父级名称|范围外部门/ })).toHaveCount(0);
  await page.getByRole('option', { name: '可见预算部门 · VISIBLE-BUDGET', exact: true }).click();
  await expect(page.getByText('上级预算限制', { exact: true })).toHaveCount(3);
  await expect(page.getByText('隐藏的父级名称', { exact: true })).toHaveCount(0);
  await page.getByRole('radio', { name: '员工', exact: true }).check();
  const pending = readBudget(page, person.id);
  await select(page, '可见员工', '可见员工 · scoped.member');
  const result = (await (await pending).json()).data as CurrentBudgetView;
  expect(result.layers.at(-1)?.spendVisibility).toBe('RESTRICTED');
  await expect(page.locator('.budget-layer').last()).toContainText('无权查看');
  expect(result.layers.filter(item => item.visibility === 'RESTRICTED').every(item => item.subjectId === null && item.nativeValues === null)).toBe(true);
});

test('页面响应夹具：精度、零、不限额和未知分别显示，手机宽度无横向溢出', async ({ page, admin }) => {
  void admin;
  const layers = [layer('精度来源'), layer('不限额来源', { limitMode: 'UNLIMITED', nativeValues: { maxBudget: null, spend: null, currency: null, currencyEvidence: 'UNVERIFIED', spendStatus: 'SOURCE_UNAVAILABLE' } }), layer('未知来源', { limitMode: 'UNKNOWN', nativeValues: null, evidenceStatus: 'UNKNOWN', bindingStatus: 'UNVERIFIED' })];
  await page.route(endpoint, route => route.fulfill({ json: { code: 200, data: view(layers) } }));
  await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  await expect(page.getByText(decimal, { exact: true })).toBeVisible();
  await expect(page.getByText('原生数值，币种未核验', { exact: true })).toHaveCount(2);
  await expect(page.locator('.budget-layer').first().getByText('0', { exact: true })).toBeVisible();
  await expect(page.locator('.budget-layer').nth(1)).toContainText('不限额（原生返回）');
  await expect(page.locator('.budget-layer').nth(2)).toContainText('未知');
  await expect(page.getByText('仅重置边界匹配，完整周期未核验', { exact: true })).toHaveCount(3);
  await expect(page.locator('.budget-layer').getByText(/CNY|¥|￥/)).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText(decimal, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('页面响应夹具：503 保留原时间，409 清除旧值后重查，404 清除对象且停止自动观察', async ({ page, admin }) => {
  void admin;
  let mode = 200, calls = 0;
  let held: (() => Promise<void>) | undefined;
  await page.route(endpoint, async route => {
    calls++;
    if (mode === 202) { held = () => route.fulfill({ json: { code: 200, data: view([layer('恢复来源')]) } }); return; }
    if (mode !== 200) return route.fulfill({ status: mode, json: { code: mode, errorCode: 'SYNTHETIC_UI_FAILURE', message: '页面故障夹具' } });
    await route.fulfill({ json: { code: 200, data: view([layer('原始来源')]) } });
  });
  await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  await expect(page.getByText('原始来源', { exact: true })).toBeVisible();
  mode = 503; await page.getByRole('button', { name: '刷新来源', exact: true }).click();
  await expect(page.getByText('原始来源', { exact: true })).toBeVisible();
  await expect(page.getByText(/保留上次读取结果和原读取时间/)).toBeVisible();
  await expect(page.getByText(at, { exact: true }).first()).toBeVisible();
  mode = 409; const conflict = readBudget(page); await page.getByRole('button', { name: '刷新来源', exact: true }).click();
  expect((await conflict).status()).toBe(409); mode = 202;
  await expect(page.locator('.budget-layer')).toHaveCount(0);
  await expect(page.getByText('组织或预算范围已变化，旧数据已清除，正在重新查询', { exact: true })).toBeVisible();
  await expect.poll(() => !!held).toBe(true); await held!();
  await expect(page.getByText('恢复来源', { exact: true })).toBeVisible();
  mode = 404; await page.getByRole('button', { name: '刷新来源', exact: true }).click();
  await expect(page.getByText('对象已不可见，请重新选择。旧预算数据已清除。', { exact: true })).toBeVisible();
  await expect(page.locator('.budget-layer')).toHaveCount(0);
  const stopped = calls; await page.getByRole('button', { name: '刷新来源', exact: true }).click();
  expect(calls).toBe(stopped);
  mode = 200; await page.getByRole('button', { name: '重新查询当前企业', exact: true }).click();
  await expect(page.getByText('原始来源', { exact: true })).toBeVisible();
});

test('页面响应夹具：切换对象时迟到响应不回填，403 清除预算及对象列表', async ({ page, admin }) => {
  const a = await admin.department('LATE-A', { name: '迟到对象甲' });
  const b = await admin.department('CURRENT-B', { name: '当前对象乙' });
  let resolveA: (() => Promise<void>) | undefined, denied = false;
  await page.route(endpoint, async route => {
    const id = new URL(route.request().url()).searchParams.get('subjectId')!;
    const type = new URL(route.request().url()).searchParams.get('subjectType')!;
    if (denied) return route.fulfill({ status: 403, json: { code: 403, errorCode: 'SYNTHETIC_DENIED', message: '页面失权夹具' } });
    const data = view([layer(id === a.id ? '迟到预算甲' : '当前预算乙')], { scope: { subjectType: type as 'DEPARTMENT', subjectId: id, organizationVersion: '1' } });
    if (id === a.id) { resolveA = () => route.fulfill({ json: { code: 200, data } }); return; }
    await route.fulfill({ json: { code: 200, data } });
  });
  await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  await page.getByRole('radio', { name: '部门', exact: true }).check();
  await select(page, '可见部门', '迟到对象甲 · LATE-A');
  await expect.poll(() => !!resolveA).toBe(true);
  await select(page, '可见部门', '当前对象乙 · CURRENT-B');
  await expect(page.getByText('当前预算乙', { exact: true })).toBeVisible();
  await resolveA!();
  await expect(page.getByText('迟到预算甲', { exact: true })).toHaveCount(0);
  denied = true; await page.getByRole('button', { name: '刷新来源', exact: true }).click();
  await expect(page.getByText('预算查看权限已失效', { exact: true })).toBeVisible();
  await expect(page.locator('.budget-layer')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: '可见部门' })).toHaveCount(0);
});

test('页面响应夹具：401 清除当前会话，迟到预算不能恢复页面', async ({ page, admin }) => {
  void admin;
  let denied = false;
  await page.route(endpoint, route => denied ? route.fulfill({ status: 401, json: { code: 401, errorCode: 'SESSION_EXPIRED', message: '页面会话夹具' } }) : route.fulfill({ json: { code: 200, data: view([layer('会话预算')]) } }));
  await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  await expect(page.getByText('会话预算', { exact: true })).toBeVisible();
  denied = true; await page.getByRole('button', { name: '刷新来源', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/login/);
  await expect(page.getByText('会话预算', { exact: true })).toHaveCount(0);
});

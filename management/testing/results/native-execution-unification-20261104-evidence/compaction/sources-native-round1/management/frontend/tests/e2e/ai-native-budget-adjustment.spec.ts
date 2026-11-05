import type { Page } from '@playwright/test';
import { test, expect, loginPage } from '../fixtures/enterprise.js';
const operationId = '22222222-2222-4222-8222-222222222222', previewId = '33333333-3333-4333-8333-333333333333';
const at = '2026-10-16T08:00:00Z', amount = '12345678901234567890.000000000000000001';
interface Harness { completed: boolean; writes: Record<string, unknown>[]; previews: Record<string, unknown>[]; version: string; mode: 'ACCEPT' | 'UNKNOWN' | 'CONFLICT' | 'WRONG'; query: 'ABSENT' | 'WRONG' | 'MATCH'; queries: string[] }
async function fixture(page: Page) {
  const h: Harness = { completed: false, writes: [], previews: [], version: '1', mode: 'ACCEPT', query: 'ABSENT', queries: [] };
  const receipt = (commandId: unknown) => ({ commandId, operationId, kind: 'BUDGET_ADJUST', targetId: '1', targetType: 'ENTERPRISE', state: 'ACCEPTED', acceptedAt: at, pollAfterSeconds: 2 });
  await page.route('**/api/enterprise/ai/budgets/effective*', route => route.fulfill({ json: { code: 200, data: {
    contractVersion: 'LITELLM_NATIVE_V1', cycleMode: 'CURRENT', snapshotId: 'explicit-ui-fixture', scope: { subjectType: 'ENTERPRISE', subjectId: '1', organizationVersion: '1' }, timezone: 'Asia/Shanghai',
    layers: [{ subjectType: 'ENTERPRISE', subjectId: '1', name: '夹具企业', relation: 'ENTERPRISE', visibility: 'FULL', bindingStatus: 'OBSERVED', limitMode: 'LIMIT', maxBudget: null, currency: null, nativeSpend: null, spendVisibility: 'FULL', spendSource: 'ORGANIZATION_COUNTER',
      nativeValues: { maxBudget: '10', spend: '20', currency: null, currencyEvidence: 'UNVERIFIED', spendStatus: 'OBSERVED' }, budgetResetAt: '2026-10-31T16:00:00Z', cycle: { timezone: 'Asia/Shanghai', start: null, readiness: 'CYCLE_UNVERIFIED' },
      sync: { writeState: 'UNVERIFIED', cacheState: 'UNKNOWN' }, evidenceStatus: 'PARTIAL', asOf: at, missingFields: [], stale: false }],
    blockingSourcesStatus: 'NOT_INTEGRATED', evidenceStatus: 'PARTIAL', asOf: at, watermark: null, stale: false, coverage: { completeness: 'UNCONFIRMED', observedLayers: 1, applicableLayers: 1 }
  } } }));
  await page.route('**/api/enterprise/ai/budgets/ENTERPRISE/1/control', route => route.fulfill({ json: { code: 200, data: {
    contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', subjectType: 'ENTERPRISE', subjectId: '1', version: h.version, subjectRef: previewId, mappingVersion: '1', operationId: h.writes.length && h.mode === 'ACCEPT' ? operationId : null,
    writeState: h.writes.length ? h.completed ? 'VERIFIED' : 'ACKNOWLEDGED' : 'UNVERIFIED', cacheState: 'UNKNOWN', observedAt: at, reasonCodes: ['NATIVE_CNY_SOURCE_UNVERIFIED', 'CACHE_ACK_UNAVAILABLE']
  } } }));
  await page.route('**/api/enterprise/ai/budgets/ENTERPRISE/1:preview', route => {
    expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    const input = route.request().postDataJSON(); h.previews.push(input);
    return route.fulfill({ json: { code: 200, data: { previewId, expiresAt: '2030-01-01T00:00:00Z', action: 'BUDGET_ADJUST', targetId: 'ENTERPRISE:1', versions: { grant: input.expectedVersion, organization: '1', ancestors: [] }, warnings: ['NATIVE_CNY_SOURCE_UNVERIFIED', 'CACHE_ACK_UNAVAILABLE'], blockedReasons: [] } } });
  });
  await page.route('**/api/enterprise/ai/budgets/ENTERPRISE/1:adjust', route => {
    const input = route.request().postDataJSON(); h.writes.push(input);
    if (h.mode === 'UNKNOWN') return route.fulfill({ status: 503, json: { code: 503, message: '显式页面故障夹具' } });
    if (h.mode === 'CONFLICT') { h.version = '2'; return route.fulfill({ status: 409, json: { code: 409, errorCode: 'VERSION_CONFLICT', message: '夹具版本变化' } }); }
    h.version = String(Number(h.version) + 1);
    return route.fulfill({ status: 202, json: { code: 200, data: h.mode === 'WRONG' ? { ...receipt(input.commandId), targetType: 'DEPARTMENT' } : receipt(input.commandId) } });
  });
  await page.route('**/api/enterprise/commands/*', route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1)!; h.queries.push(id);
    if (h.query === 'ABSENT') return route.fulfill({ status: 404, json: { code: 404, message: '显式夹具：尚无命令回执' } });
    return route.fulfill({ json: { code: 200, data: { commandId: id, result: h.query === 'WRONG' ? { ...receipt(id), targetType: 'DEPARTMENT' } : receipt(id) } } });
  });
  await page.route('**/api/enterprise/ai/operations/' + operationId, route => route.fulfill({ json: { code: 200, data: {
    id: operationId, originCommandId: h.writes[0]?.commandId ?? '11111111-1111-4111-8111-111111111111', kind: 'BUDGET_ADJUST', targetId: '1', targetType: 'ENTERPRISE', executionBackend: 'LITELLM_DB_API', version: '2', state: h.completed ? 'SUCCEEDED' : 'RECOVERY_REQUIRED', phase: 'VERIFYING_NATIVE', updatedAt: at, allowedActions: h.completed ? [] : ['RECONCILE'], error: null
  } } }));
  return h;
}
async function prepare(page: Page, value = amount) {
  await page.getByRole('button', { name: '调整额度', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('新上限（原生数值）').fill(value);
  await dialog.getByLabel('操作原因', { exact: true }).fill('显式页面响应夹具调额');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  return dialog;
}
test('页面响应夹具：写入完成后可再次调额，缓存未知不占用也不展示', async ({ page, admin }) => {
  void admin; const h = await fixture(page); h.completed = true; await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  const dialog = await prepare(page);
  await expect(dialog.getByRole('radio', { name: '移除此层上限' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '确认提交调额' })).toBeDisabled();
  await expect(dialog.getByText(/降低上限可能立即阻断/)).toBeVisible();
  await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: '确认提交调额' }).dblclick();
  await expect(page.getByText('原调额操作进度', { exact: true })).toBeVisible();
  expect(h.writes).toHaveLength(1); expect(h.previews).toHaveLength(1);
  expect(h.writes[0]).toMatchObject({ contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', action: 'LIMIT', maxBudget: amount, expectedVersion: '1', previewId });
  expect(Object.keys(h.writes[0]).sort()).toEqual(['action', 'commandId', 'contractVersion', 'executionBackend', 'expectedVersion', 'maxBudget', 'previewId', 'reason']);
  await expect(page.getByText('额度已更新', { exact: true })).toBeVisible();
  await expect(page.getByText(/全部执行缓存|执行缓存同步|缓存更改生效中|完整采用回执/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '只核对原调额结果', exact: true })).toHaveCount(0);
  const second = await prepare(page, '5');
  await expect(second.getByText(/执行缓存|缓存同步/)).toHaveCount(0);
  await second.getByRole('checkbox').check(); await second.getByRole('button', { name: '确认提交调额' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0); expect(h.writes).toHaveLength(2);
  expect(h.writes[1].expectedVersion).toBe('2'); expect(h.writes[1].commandId).not.toBe(h.writes[0].commandId);
  await page.setViewportSize({ width: 390, height: 844 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('页面响应夹具：负额度不进入预览，修改已预览金额必须重新确认', async ({ page, admin }) => {
  void admin; const h = await fixture(page); await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  const dialog = await prepare(page, '-1'); await expect(dialog.getByText(/非负普通十进制/)).toBeVisible(); expect(h.previews).toHaveLength(0);
  await dialog.getByLabel('新上限（原生数值）').fill('5'); await dialog.getByRole('button', { name: '预览影响', exact: true }).click(); await dialog.getByRole('checkbox').check();
  await dialog.getByLabel('新上限（原生数值）').fill('6'); await expect(dialog.getByRole('checkbox')).toHaveCount(0); await expect(dialog.getByRole('button', { name: '确认提交调额' })).toBeDisabled(); expect(h.writes).toHaveLength(0);
});
test('页面响应夹具：503 与连续 404 只查原编号，错误回执不能跳转或重发', async ({ page, admin }) => {
  void admin; const h = await fixture(page); h.mode = 'UNKNOWN'; await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  const dialog = await prepare(page); await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: '确认提交调额' }).click();
  await expect(dialog.getByText('提交结果待确认，只查询原编号', { exact: true })).toBeVisible();
  for (let i = 0; i < 2; i++) { await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click(); await expect(dialog.getByText(/404 不证明没有提交/)).toBeVisible(); }
  h.query = 'WRONG'; await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click(); await expect(dialog.getByText(/回执与原意图不符/)).toBeVisible();
  expect(h.writes).toHaveLength(1); expect(h.queries).toEqual(Array(3).fill(h.writes[0].commandId)); await expect(dialog.getByRole('button', { name: /重试|重发/ })).toHaveCount(0);
  h.query = 'MATCH'; await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click(); await expect(page.getByText('原调额操作进度', { exact: true })).toBeVisible(); expect(h.writes).toHaveLength(1);
});
test('页面响应夹具：409 读取新版本后必须重新预览、确认及显式提交', async ({ page, admin }) => {
  void admin; const h = await fixture(page); h.mode = 'CONFLICT'; await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  const dialog = await prepare(page, '5'); await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: '确认提交调额' }).click();
  await expect(dialog.getByRole('button', { name: '确认提交调额' })).toBeDisabled();
  await dialog.getByRole('button', { name: '重新读取并预览', exact: true }).click(); await expect(dialog.getByText(/预算或组织关联版本已变化/)).toBeVisible(); expect(h.previews).toHaveLength(1);
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click(); await dialog.getByRole('checkbox').check(); expect(h.writes).toHaveLength(1);
  h.mode = 'ACCEPT'; await dialog.getByRole('button', { name: '确认提交调额' }).click(); await expect(page.getByText('原调额操作进度', { exact: true })).toBeVisible();
  expect(h.writes).toHaveLength(2); expect(h.writes[1].expectedVersion).toBe('2'); expect(h.writes[1].commandId).not.toBe(h.writes[0].commandId);
});

test('页面响应夹具：原调额恢复只允许当前 RECONCILE，不重发调额、不出现 RETRY', async ({ page, admin }) => {
  void admin; const h = await fixture(page); const recovery: Record<string, unknown>[] = [];
  await page.route('**/api/enterprise/ai/operations/' + operationId + '/recover', route => {
    const input = route.request().postDataJSON(); recovery.push(input);
    return route.fulfill({ status: 202, json: { code: 200, data: { commandId: input.commandId, operationId, kind: 'BUDGET_ADJUST', targetId: '1', targetType: 'ENTERPRISE', state: 'ACCEPTED', acceptedAt: at } } });
  });
  await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  const dialog = await prepare(page, '5'); await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: '确认提交调额' }).click();
  await page.getByRole('button', { name: '只核对原调额结果', exact: true }).click();
  const recoveryDialog = page.getByRole('dialog'); await recoveryDialog.getByLabel('操作原因', { exact: true }).fill('显式核对原调额'); await recoveryDialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
  await expect(recoveryDialog).toHaveCount(0); expect(recovery).toHaveLength(1); expect(recovery[0]).toMatchObject({ mode: 'RECONCILE', expectedVersion: '2' });
  expect(h.writes).toHaveLength(1); await expect(page.getByRole('button', { name: /重发|重试|取消尚未发送/ })).toHaveCount(0);
});
test('页面响应夹具：来源 503 保留待查原编号，刷新恢复后仍只查询原命令', async ({ page, admin }) => {
  void admin; const h = await fixture(page); h.mode = 'UNKNOWN'; await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  const dialog = await prepare(page, '5'); await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: '确认提交调额' }).click();
  await expect(dialog.getByText('提交结果待确认，只查询原编号', { exact: true })).toBeVisible();
  await page.route('**/api/enterprise/ai/budgets/effective*', route => route.fulfill({ status: 503, json: { code: 503, message: '显式预算来源故障夹具' } }));
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await expect(dialog.getByText('当前预算来源读取失败，暂停新的调额提交；仍可查询原命令。', { exact: true })).toBeVisible();
  h.query = 'MATCH'; await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click(); await expect(page.getByText('原调额操作进度', { exact: true })).toBeVisible(); expect(h.writes).toHaveLength(1);
});
test('页面响应夹具：顶部原编号查询可返回预算对象及原进度，查询不执行调额', async ({ page, admin }) => {
  void admin; const h = await fixture(page); h.query = 'MATCH'; await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  await page.getByRole('button', { name: '查询操作', exact: true }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByLabel('原操作编号', { exact: true }).fill('11111111-1111-4111-8111-111111111111'); await dialog.getByRole('button', { name: '查询原结果', exact: true }).click();
  await dialog.getByRole('button', { name: '查看当前操作进度', exact: true }).click(); await expect(page).toHaveURL(/\/admin\/budgets\?operationId=/);
  await expect(page.getByText('原调额操作进度', { exact: true })).toBeVisible(); expect(h.writes).toHaveLength(0);
});
test('页面响应夹具：旧回执缺少类型时只读核对原操作后进入正确预算对象', async ({ page, admin }) => {
  void admin; const h = await fixture(page); await loginPage(page, 'test.admin'); await page.goto('/admin/budgets');
  let originalReads = 0;
  page.on('request', request => { if (new URL(request.url()).pathname.endsWith('/operations/' + operationId)) originalReads++; });
  await page.route('**/api/enterprise/commands/*', route => {
    const commandId = new URL(route.request().url()).pathname.split('/').at(-1)!;
    return route.fulfill({ json: { code: 200, data: { commandId, result: { commandId, operationId,
      kind: 'BUDGET_ADJUST', targetId: '1', state: 'ACCEPTED', acceptedAt: at, pollAfterSeconds: 2 } } } });
  });
  await page.getByRole('button', { name: '查询操作', exact: true }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByLabel('原操作编号', { exact: true }).fill('11111111-1111-4111-8111-111111111111');
  await dialog.getByRole('button', { name: '查询原结果', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '查看当前操作进度', exact: true })).toBeVisible();
  expect(originalReads).toBe(1);expect(h.writes).toHaveLength(0);
  await dialog.getByRole('button', { name: '查看当前操作进度', exact: true }).click();
  await expect(page).toHaveURL(/subjectType=ENTERPRISE&subjectId=1/);
  await expect(page.getByText('原调额操作进度', { exact: true })).toBeVisible();expect(h.writes).toHaveLength(0);
});

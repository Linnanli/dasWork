import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { DefaultModelView, ImpactPreview, ModelView } from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test.beforeEach(async ({ admin }) => {
  const value = await admin.get('/enterprise/ai/default-model');
  expect(value.modelId).toBeNull();
  expect(value.version).toBe('1');
});

const current = (): DefaultModelView => ({
  modelId: null,
  version: '1',
  policyEpoch: '1',
  asOf: new Date().toISOString()
});
function model(id: string, active = true): ModelView {
  return {
    id,
    alias: 'default-' + id,
    displayName: '默认候选 ' + id,
    description: '',
    enabled: true,
    version: '1',
    isDefault: false,
    active: active ? { revision: '201', priceRevision: '101' } : null,
    candidate: null,
    configuration: {
      businessState: 'ENABLED',
      candidateState: null,
      syncState: 'UNKNOWN',
      operationId: null,
      blockedReasons: []
    },
    availability: { state: 'UNKNOWN', observedAt: null, stale: true, reasonCodes: [] },
    authorization: {
      subjectType: 'ENTERPRISE',
      subjectId: '1',
      state: 'ALLOWED',
      policyEpoch: '1',
      reasons: [],
      asOf: new Date().toISOString()
    },
    updatedAt: new Date().toISOString()
  };
}
function preview(body: Record<string, unknown>): ImpactPreview {
  return {
    previewId: randomUUID(),
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    action: 'DEFAULT_SET',
    targetId: '1',
    versions: {
      model: null,
      provider: null,
      grant: String(body.expectedVersion),
      control: '1',
      organization: '1',
      ancestors: []
    },
    counts: {
      modelCount: 1,
      affectedUserCount: 0,
      lostUserCount: 0,
      gainedUserCount: 0,
      defaultLostUserCount: 0,
      runningTaskCount: null,
      unknownDependencyCount: null,
      asOf: new Date().toISOString()
    },
    samples: [],
    warnings: [],
    blockedReasons: []
  };
}
async function choices(page: Page, rows: ModelView[]) {
  await page.route('**/api/enterprise/ai/models?**', route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('enabled') !== 'true') return route.continue();
    const term = url.searchParams.get('search') ?? '';
    const items = rows.filter(item => item.displayName.includes(term) || item.alias.includes(term));
    return route.fulfill({
      json: { code: 200, data: { items, total: items.length, page: 1, pageSize: 20, asOf: new Date().toISOString() } }
    });
  });
}
async function open(page: Page) {
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models');
  await page.getByRole('button', { name: '设置企业默认', exact: true }).click();
  return page.getByRole('dialog', { name: '设置企业默认模型' });
}
async function select(page: Page, id: string) {
  await page.getByRole('combobox', { name: '企业默认模型', exact: true }).click();
  await page.getByText(`默认候选 ${id} · default-${id} · ${id}`, { exact: true }).click();
}

test('真实后台：未取得业务资格的候选不能设默认，清除经预览提交且刷新无新增写入', async ({
  page,
  admin,
  deployment
}) => {
  const draft = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '默认模型拒绝测试',
    alias: 'default-' + randomUUID().slice(0, 8),
    displayName: '未取得资格'
  });
  // Only the selectable list is synthetic; preview and commands use the actual Java/PG authority.
  await choices(page, [model(draft.id)]);
  let writes = 0;
  page.on('request', request => {
    if (request.url().endsWith('/enterprise/ai/default-model') && request.method() === 'PUT') writes++;
  });
  const dialog = await open(page);
  const confirm = dialog.getByRole('button', { name: /确认设置默认/ });
  await expect(confirm).toBeDisabled();
  await select(page, draft.id);
  await dialog.getByLabel('原因', { exact: true }).fill('仅选择模型不能授予资格');
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  await expect(dialog.getByText('默认模型必须已启用且具备真实业务资格', { exact: true })).toBeVisible();
  await expect(confirm).toBeDisabled();
  expect(writes).toBe(0);
  await dialog.getByLabel('清除默认模型', { exact: true }).check();
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  await expect(dialog.getByRole('button', { name: '确认清除默认', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: '确认清除默认', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toBe(1);
  expect(await deployment.sql('select model_id is null from enterprise_ai_model_default where instance_id=1')).toBe(
    't'
  );
  expect(await deployment.sql('select version from enterprise_ai_model_default where instance_id=1')).toBe('2');
  await page.getByRole('button', { name: '重新读取', exact: true }).click();
  await expect(page.getByText('企业默认：无', { exact: false })).toBeVisible();
  expect(writes).toBe(1);
});

test('响应夹具：选择搜索结果、修改后重新预览，回执丢失仅查询原命令且不重发', async ({ page }) => {
  await choices(page, [model('101', false), model('102'), model('103')]);
  let value = current();
  const bodies: Record<string, unknown>[] = [],
    previews: Record<string, unknown>[] = [];
  await page.route('**/api/enterprise/ai/default-model', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { code: 200, data: value } });
    const body = route.request().postDataJSON();
    bodies.push(body);
    value = { ...value, modelId: body.modelId, version: '2' };
    return route.fulfill({ status: 503, json: { code: 503, message: '默认配置回执丢失' } });
  });
  await page.route('**/api/enterprise/ai/impacts:preview', route => {
    const body = route.request().postDataJSON();
    previews.push(body);
    return route.fulfill({ json: { code: 200, data: preview(body) } });
  });
  let queries = 0;
  await page.route('**/api/enterprise/commands/*', route => {
    queries++;
    expect(route.request().url()).toContain(String(bodies[0].commandId));
    return route.fulfill({ json: { code: 200, data: { commandId: bodies[0].commandId, result: value } } });
  });
  const dialog = await open(page);
  await dialog.getByLabel('原因', { exact: true }).fill('默认不扩大员工权限');
  await select(page, '102');
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  const confirm = dialog.getByRole('button', { name: /确认设置默认/ });
  await expect(confirm).toBeEnabled();
  await dialog.getByLabel('搜索活动模型', { exact: true }).fill('103');
  await dialog.getByLabel('搜索活动模型', { exact: true }).press('Enter');
  await select(page, '103');
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog.getByText('默认配置回执丢失', { exact: true })).toBeVisible();
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByRole('combobox', { name: '企业默认模型', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(bodies).toHaveLength(1);
  expect(queries).toBe(1);
  expect(previews.map(body => body.proposed)).toEqual([{ modelId: '102' }, { modelId: '103' }]);
  expect(bodies[0]).toMatchObject({ expectedVersion: '1', modelId: '103', reason: '默认不扩大员工权限' });
  await page.getByRole('button', { name: '重新读取', exact: true }).click();
  expect(bodies).toHaveLength(1);
});

test('响应夹具：版本冲突必须重读重做预览，失权清除默认表单', async ({ page }) => {
  await choices(page, [model('102')]);
  let value = current(),
    deny = false;
  const versions: string[] = [];
  let writes = 0;
  await page.route('**/api/enterprise/ai/default-model', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { code: 200, data: value } });
    writes++;
    value = { ...value, version: '2' };
    return route.fulfill({ status: 409, json: { code: 409, message: '默认配置版本已变化' } });
  });
  await page.route('**/api/enterprise/ai/impacts:preview', route => {
    const body = route.request().postDataJSON();
    versions.push(body.expectedVersion);
    return deny
      ? route.fulfill({ status: 403, json: { code: 403, message: '权限已撤销' } })
      : route.fulfill({ json: { code: 200, data: preview(body) } });
  });
  const dialog = await open(page);
  await dialog.getByLabel('原因', { exact: true }).fill('冲突后重新核验');
  await select(page, '102');
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  await dialog.getByRole('button', { name: /确认设置默认/ }).click();
  await expect(dialog.getByText('默认配置版本已变化', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '读取当前版本后重新确认', exact: true }).click();
  await expect(dialog.getByText('已读取当前默认配置，请重新预览确认。', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /确认设置默认/ })).toBeDisabled();
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  await expect(dialog.getByRole('button', { name: /确认设置默认/ })).toBeEnabled();
  expect(versions).toEqual(['1', '2']);
  deny = true;
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  await expect(page.getByText('模型管理权限或会话已失效', { exact: true })).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(writes).toBe(1);
});

test('响应夹具：受阻或过期的影响预览不能提交默认配置', async ({ page }) => {
  await choices(page, [model('102')]);
  let reads = 0,
    writes = 0;
  await page.route('**/api/enterprise/ai/default-model', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { code: 200, data: current() } });
    writes++;
    return route.fulfill({ status: 500 });
  });
  await page.route('**/api/enterprise/ai/impacts:preview', route => {
    const result = preview(route.request().postDataJSON());
    reads++;
    return route.fulfill({
      json: {
        code: 200,
        data: {
          ...result,
          blockedReasons: reads === 1 ? ['NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE'] : [],
          expiresAt: reads === 1 ? result.expiresAt : new Date(Date.now() + 2000).toISOString()
        }
      }
    });
  });
  const dialog = await open(page);
  await select(page, '102');
  await dialog.getByLabel('原因', { exact: true }).fill('核对预览有效期');
  const confirm = dialog.getByRole('button', { name: /确认设置默认/ });
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  await expect(dialog.getByText('当前不能确认', { exact: true })).toBeVisible();
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('button', { name: /预览影响/ }).click();
  await expect(confirm).toBeEnabled();
  await expect(confirm).toBeDisabled();
  expect(writes).toBe(0);
});

import { randomUUID } from 'node:crypto';
import type {
  NativePermissionAuthenticationFailuresView,
  NativePermissionSyncView
} from '../../src/api/enterprise/nativePermissionTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const path = '/enterprise/ai/grants/ENTERPRISE/1/native-sync';
const at = '2026-10-25T04:00:00Z';
const status = (): NativePermissionSyncView => ({
  contractVersion: 'LITELLM_NATIVE_V1',
  schemaVersion: 'NATIVE_PERMISSION_SYNC_V1',
  subjectType: 'ENTERPRISE',
  subjectId: '1',
  source: { controlVersion: '7', policyEpoch: '6', organizationVersion: '5' },
  projection: {
    sourceState: 'CURRENT',
    batchId: randomUUID(),
    versions: { controlVersion: '7', policyEpoch: '6', organizationVersion: '5' },
    digest: 'a'.repeat(64),
    calculatedAt: at,
    subjectModelCount: 2,
    subjectCount: 12
  },
  enterpriseTeams: {
    total: 3,
    unplanned: 0,
    notStarted: 0,
    waitingForOriginalAck: 0,
    writeUnknown: 0,
    acknowledged: 3,
    observedOnly: 0,
    readMatched: 3,
    readMismatch: 0,
    readUnknown: 0,
    readUnobserved: 0,
    previousUnresolvedWrites: 0,
    lastCheckedAt: at
  },
  enterpriseKeys: { total: 2, pending: 1, terminatedBeforeSend: 1, deletionConfirmed: 0, other: 0 },
  fleetState: 'UNVERIFIED',
  confirmedVersions: null,
  confirmedDigest: null,
  qualificationState: 'UNVERIFIED',
  blockedReasons: ['PERMISSION_KEY_CLEANUP_PENDING', 'PERMISSION_FLEET_UNVERIFIED'],
  asOf: at
});

test('真实后端：原生权限状态只读查询保留生效未知，刷新不产生管理写入', async ({ page, admin, deployment }) => {
  await loginPage(page, 'test.admin');
  const response = page.waitForResponse(r => r.url().endsWith(path));
  await page.goto('/admin/models?tab=grants');
  const original = await response;
  expect(original.status()).toBe(200);
  expect(original.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
  const value = (await original.json()).data as NativePermissionSyncView;
  expect(value.schemaVersion).toBe('NATIVE_PERMISSION_SYNC_V1');
  expect(value.fleetState).toBe('UNVERIFIED');
  expect(value.confirmedVersions ?? null).toBeNull();
  expect(value.confirmedDigest ?? null).toBeNull();
  const pane = page;
  await expect(pane.getByText('网关生效尚未确认', { exact: true })).toBeVisible();
  await pane.getByRole('button', { name: '刷新同步状态', exact: true }).click();
  await expect(pane.getByText('全企业部门同步进度', { exact: true })).toBeVisible();
  await expect(pane.getByRole('region', { name: '全企业认证观察失败记录', exact: true })).toBeVisible();
  await expect(pane.getByText('尚无已记录的认证观察失败；不代表网关已生效', { exact: true })).toBeVisible();
  expect(await deployment.sql('select count(*) from enterprise_ai_native_permission_authentication_failure')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_permission_team_write')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_credential')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
});

test('响应夹具：认证观察失败保留原时间和阶段，历史失败不表示当前故障，刷新失败保留结果', async ({ page, admin }) => {
  const failurePath = '/enterprise/ai/grants/native-sync/authentication-failures';
  const nativeAt = '2026-10-25T03:59:58Z';
  let unavailable = false;
  const value: NativePermissionAuthenticationFailuresView = {
    contractVersion: 'LITELLM_NATIVE_V1',
    schemaVersion: 'NATIVE_PERMISSION_AUTHENTICATION_FAILURES_V1',
    scope: 'ENTERPRISE_HISTORY',
    failures: {
      items: [
        {
          attemptId: randomUUID(),
          sequence: '12',
          batchId: randomUUID(),
          departmentId: '102',
          departmentName: '研发部门',
          phase: 'SOURCE_COMMIT',
          startedAt: '2026-10-25T03:59:57Z',
          completedAt: at,
          nativeObservedAt: nativeAt,
          recordedAt: '2026-10-25T04:00:01Z',
          latestAttempt: false,
          currentBatch: true
        },
        {
          attemptId: randomUUID(),
          sequence: '11',
          batchId: randomUUID(),
          departmentId: '103',
          departmentName: null,
          phase: 'AUTH_OBJECT_READ',
          startedAt: '2026-10-25T03:58:57Z',
          completedAt: '2026-10-25T03:59:00Z',
          nativeObservedAt: null,
          recordedAt: '2026-10-25T03:59:01Z',
          latestAttempt: true,
          currentBatch: false
        }
      ],
      total: 2,
      page: 1,
      pageSize: 20,
      asOf: at
    }
  };
  await page.route('**/api' + failurePath + '*', async route => {
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    const url = new URL(route.request().url());
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('pageSize')).toBe('20');
    await route.fulfill(
      unavailable
        ? { status: 503, json: { code: 503, message: '失败历史暂不可读取' } }
        : { json: { code: 200, data: value } }
    );
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants');
  const pane = page.getByRole('region', { name: '全企业认证观察失败记录', exact: true });
  await expect(pane.getByText('发布观察前来源核验失败', { exact: true })).toBeVisible();
  await expect(pane.getByText(nativeAt, { exact: true })).toBeVisible();
  await expect(pane.getByText('未取得原生观察', { exact: true })).toBeVisible();
  await expect(pane.getByText('该计划已有后续尝试', { exact: true })).toBeVisible();
  await expect(page.getByText('网关生效尚未确认', { exact: true })).toBeVisible();
  unavailable = true;
  await pane.getByRole('button', { name: '刷新认证观察失败', exact: true }).click();
  await expect(pane.getByText('下方保留上次失败记录，本次查询尚未确认。', { exact: true })).toBeVisible();
  await expect(pane.getByText(nativeAt, { exact: true })).toBeVisible();
});

test('响应夹具：写入和读回匹配仍保留网关未确认，503 保留上次结果且刷新仅 GET', async ({ page, admin }) => {
  let failed = false,
    reads = 0,
    writes = 0;
  await page.route('**/api' + path, async route => {
    const req = route.request();
    expect(req.headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    if (req.method() !== 'GET') {
      writes++;
      return route.abort();
    }
    reads++;
    return route.fulfill(
      failed
        ? { status: 503, json: { code: 503, message: '权限状态暂不可读取' } }
        : { json: { code: 200, data: status() } }
    );
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants');
  const pane = page;
  await expect(pane.getByText('权限计算来源版本一致', { exact: true })).toBeVisible();
  await expect(pane.getByText('网关生效尚未确认', { exact: true })).toBeVisible();
  await expect(pane.getByText('全企业旧 Key 清理进度（含历史批次）', { exact: true })).toBeVisible();
  failed = true;
  await pane.getByRole('button', { name: '刷新同步状态', exact: true }).click();
  await expect(pane.getByText('下方保留上次查询结果，当前同步状态尚未确认。', { exact: true })).toBeVisible();
  await expect(pane.getByText('权限计算来源版本一致', { exact: true })).toBeVisible();
  failed = false;
  await pane.getByRole('button', { name: '刷新同步状态', exact: true }).click();
  await expect(pane.getByText('下方保留上次查询结果，当前同步状态尚未确认。', { exact: true })).toHaveCount(0);
  expect(reads).toBeGreaterThanOrEqual(3);
  expect(writes).toBe(0);
});

test('响应夹具：新配置保留旧计算版本，主体切换拒绝晚回包', async ({ page, admin }) => {
  const departments = await admin.get('/enterprise/departments');
  const department = departments.items.find((item: { isRoot: boolean }) => item.isRoot);
  expect(department).toBeDefined();
  let release: (() => void) | undefined;
  const waiting = new Promise<void>(resolve => {
    release = resolve;
  });
  let started = false;
  await page.route('**/api/enterprise/ai/grants/*/*/native-sync', async route => {
    const value = status();
    if (route.request().url().endsWith(path)) {
      started = true;
      await waiting;
      value.projection.sourceState = 'STALE';
      value.projection.subjectModelCount = 99;
    } else {
      value.subjectType = 'DEPARTMENT';
      value.subjectId = department.id;
      value.projection.sourceState = 'STALE';
      value.projection.versions = { controlVersion: '3', policyEpoch: '2', organizationVersion: '1' };
      value.blockedReasons = ['PERMISSION_PROJECTION_STALE', 'PERMISSION_FLEET_UNVERIFIED'];
    }
    await route.fulfill({ json: { code: 200, data: value } });
  });
  await loginPage(page, 'test.admin');
  const originalReply = page.waitForResponse(r => r.url().endsWith(path));
  void originalReply.catch(() => undefined);
  try {
    await page.goto('/admin/models?tab=grants');
    await expect.poll(() => started).toBe(true);
    await page.getByRole('combobox', { name: '授权主体类型', exact: true }).click();
    await page.getByRole('option', { name: '部门', exact: true }).click();
    await page.getByRole('combobox', { name: '授权部门', exact: true }).click();
    await page.getByRole('tree').getByText(department.name, { exact: true }).click();
    await expect(page.getByText('权限计算结果版本已过期', { exact: true })).toBeVisible();
  } finally {
    release!();
  }
  await (await originalReply).finished();
  await expect(page.getByText('配置 3 / 权限 2 / 组织 1', { exact: true })).toBeVisible();
  await expect(page.getByText('99', { exact: true })).toHaveCount(0);
});

test('响应夹具：管理员失权立即清除权限同步结果', async ({ page, admin }) => {
  let revoked = false;
  await page.route('**/api' + path, route =>
    route.fulfill(
      revoked
        ? { status: 403, json: { code: 403, errorCode: 'FORBIDDEN', message: '管理员权限已撤销' } }
        : { json: { code: 200, data: status() } }
    )
  );
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants');
  await expect(page.getByText('权限计算来源版本一致', { exact: true })).toBeVisible();
  revoked = true;
  await page.getByRole('button', { name: '刷新同步状态', exact: true }).click();
  await expect(page.getByText('权限计算来源版本一致', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '编辑授权', exact: true })).toHaveCount(0);
});
